import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { z } from "zod";
import { HttpError, notFound, unprocessable } from "../../errors.js";

const url = z
  .string()
  .url()
  .refine((value) => {
    const parsed = new URL(value);
    return (
      ["http:", "https:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.hash &&
      !parsed.search
    );
  });
const token = z.string().min(1);
const localPath = z.string().refine(isAbsolute);
const configSchema = z.object({
  openOutreach: z
    .object({ executable: localPath, database: localPath })
    .optional(),
  sau: z
    .object({
      executable: localPath,
      directory: localPath,
      timeZone: z
        .string()
        .default("Asia/Shanghai")
        .refine((value) => {
          try {
            new Intl.DateTimeFormat("en", { timeZone: value });
            return true;
          } catch {
            return false;
          }
        }),
      accounts: z
        .array(
          z.object({
            id: z.string().min(1).max(100),
            name: z.string().min(1).max(100),
            platform: z.enum(["douyin", "kuaishou", "xiaohongshu"]),
            account: z.string().min(1).max(100),
          }),
        )
        .max(12),
    })
    .optional(),
  trendRadar: z.object({ url, token: token.optional() }).optional(),
  maitian: z.object({ url, key: z.string().regex(/^[\x21-\x7e]+$/).refine((value) => !/[;,]/.test(value)).optional() }).optional(),
  chatwoot: z
    .object({ url, account: z.number().int().positive(), token })
    .optional(),
  twenty: z.object({ url, token }).optional(),
  infiniteCanvas: z.object({ url }).optional(),
  postiz: z
    .object({
      apiUrl: url,
      dashboardUrl: url.optional(),
      token,
      settings: z
        .record(z.string(), z.record(z.string(), z.unknown()))
        .optional(),
    })
    .optional(),
  comfy: z
    .object({
      url,
      token: token.optional(),
      workflows: z
        .array(
          z.object({
            id: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
            name: z.string().min(1).max(100),
            kind: z.enum(["image", "video"]),
            path: z.string().min(1),
            promptNode: z.string().min(1),
            promptInput: z.string().min(1).default("text"),
            seed: z
              .object({
                node: z.string().min(1),
                input: z.string().min(1).default("seed"),
              })
              .optional(),
            referenceImage: z
              .object({
                node: z.string().min(1),
                input: z.string().min(1).default("image"),
              })
              .optional(),
          }),
        )
        .max(20),
    })
    .optional(),
});
export type GrowthConfig = z.infer<typeof configSchema>;

export async function growthConfig(companyId: string): Promise<GrowthConfig> {
  const file = process.env.OPC_GROWTH_CONFIG;
  if (!file) return {};
  try {
    const raw = z
      .record(z.string(), z.unknown())
      .parse(JSON.parse(await readFile(file, "utf8")));
    return configSchema.parse(raw[companyId] ?? {});
  } catch {
    throw new HttpError(503, "营销增长连接配置无法读取，请检查服务器配置。");
  }
}

export function configured<T>(provider: T | undefined, name: string): T {
  if (!provider) throw new HttpError(503, name + " 尚未配置。");
  return provider;
}

export async function upstream(
  base: string,
  route: string,
  init?: RequestInit,
) {
  let result: Response;
  try {
    result = await fetch(base.replace(/\/+$/, "") + route, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new HttpError(502, "无法连接外部服务，请检查服务是否在线。");
  }
  if (!result.ok) {
    await result.body?.cancel().catch(() => {});
    throw new HttpError(
      502,
      "外部服务未接受请求（" + result.status + "）。请检查连接与请求内容。",
    );
  }
  return result;
}

export async function json<T>(
  base: string,
  route: string,
  init?: RequestInit,
): Promise<T> {
  try {
    return (await (await upstream(base, route, init)).json()) as T;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "外部服务返回了无法读取的数据。");
  }
}

const text = (value: unknown, max = 300) =>
  typeof value === "string" ? value.slice(0, max) : "";
export function safeLink(value: unknown) {
  if (typeof value !== "string") return "";
  const link = URL.parse(value);
  return link && ["http:", "https:"].includes(link.protocol) && !link.username && !link.password
    ? link.href
    : "";
}

export type TrendRadarConfig = NonNullable<GrowthConfig["trendRadar"]>;

export async function withTrendRadar<T>(
  config: TrendRadarConfig,
  timeout: number,
  operation: (client: Client, signal: AbortSignal) => Promise<T>,
) {
  const transport = new StreamableHTTPClientTransport(new URL(config.url), {
    requestInit: {
      headers: config.token ? { Authorization: "Bearer " + config.token } : {},
    },
  });
  const client = new Client({
    name: "chuangqing-opc-growth",
    version: "1.0.0",
  });
  const signal = AbortSignal.timeout(timeout);
  const close = () => void transport.close().catch(() => {});
  signal.addEventListener("abort", close, { once: true });
  try {
    await client.connect(transport, { signal, timeout: 10_000 });
    return await operation(client, signal);
  } finally {
    signal.removeEventListener("abort", close);
    await transport.terminateSession().catch(() => {});
    await client.close().catch(() => {});
  }
}

function trendRadarPayload(response: Awaited<ReturnType<Client["callTool"]>>): unknown {
  if (response.isError) throw new Error("TrendRadar tool returned an error");
  const result = response.structuredContent;
  if (result && typeof result === "object") {
    if ("data" in result) return result;
    if ("result" in result && typeof result.result === "string") return JSON.parse(result.result);
  }
  const content = Array.isArray(response.content)
    ? response.content.find((part) => part.type === "text")
    : undefined;
  return JSON.parse(String(content?.text ?? ""));
}

export async function radarTool(client: Client, signal: AbortSignal, name: string, args: Record<string, unknown>) {
  const response = await client.callTool({ name, arguments: args }, undefined, { signal, timeout: 15_000 });
  return z.record(z.string(), z.unknown()).parse(trendRadarPayload(response));
}

export function radarRows(payload: Record<string, unknown>) {
  if (payload.success === false) {
    const error = payload.error as { code?: string } | undefined;
    if (["DATA_NOT_FOUND", "NO_DATA_AVAILABLE"].includes(error?.code ?? "")) return [];
    throw new Error("TrendRadar could not read stored data");
  }
  // search_news returns results: [] for a successful search with zero hits.
  return z.array(z.record(z.string(), z.unknown())).parse(payload.data ?? payload.results);
}

export async function readTrends(config: TrendRadarConfig, keyword: string) {
  try {
    const body = await withTrendRadar(config, 15_000, async (client, signal) => {
      const supportsSearchNews = keyword && (await client.listTools(undefined, { signal }))
        .tools.some((tool) => tool.name === "search_news");
      const name = keyword
        ? supportsSearchNews ? "search_news" : "search_news_by_keyword"
        : "get_latest_news";
      const args = !keyword
        ? { limit: 32, include_url: true }
        : supportsSearchNews
          ? { query: keyword, limit: 32, include_url: true }
          : { keyword, limit: 32 };
      return radarRows(await radarTool(client, signal, name, args));
    });
    return body
      .slice(0, 32)
      .map((row) => ({
        title: text(row.title),
        source: text(
          row.platform_name ?? row.platform ?? row.source_name ?? row.source,
        ),
        url: safeLink(row.url) || safeLink(row.mobileUrl ?? row.mobile_url),
        rank:
          Number(row.rank ?? (Array.isArray(row.ranks) ? row.ranks[0] : 0)) ||
          0,
      }))
      .filter((item) => item.title);
  } catch {
    throw new HttpError(
      502,
      "TrendRadar 热点读取失败。请检查服务地址及其采集数据。",
    );
  }
}

export async function refreshTrends(config: TrendRadarConfig) {
  try {
    await withTrendRadar(config, 65_000, async (client, signal) => {
      const response = await client.callTool(
        { name: "trigger_crawl", arguments: { save_to_local: true } },
        undefined,
        { signal, timeout: 60_000 },
      );
      z.object({
        success: z.literal(true),
        summary: z.object({ saved_to_local: z.literal(true) }),
      }).parse(trendRadarPayload(response));
    });
  } catch {
    throw new HttpError(502, "热点更新失败，先前的采集结果仍可查看。");
  }
}

export async function readChatwoot(
  config: NonNullable<GrowthConfig["chatwoot"]>,
) {
  const payload = await json<{
    data?: {
      payload?: {
        id: number;
        status: string;
        meta?: { sender?: { name?: string }; channel?: string };
      }[];
    };
  }>(
    config.url,
    "/api/v1/accounts/" +
      config.account +
      "/conversations?status=open&assignee_type=all",
    {
      headers: { api_access_token: config.token },
    },
  );
  if (!Array.isArray(payload.data?.payload))
    throw new HttpError(502, "Chatwoot 会话格式无法识别。");
  return payload.data.payload.slice(0, 20).map((item) => ({
    id: item.id,
    name: text(item.meta?.sender?.name) || "未命名咨询",
    channel: text(item.meta?.channel).replace(/^Channel::/, ""),
    url:
      config.url.replace(/\/+$/, "") +
      "/app/accounts/" +
      config.account +
      "/conversations/" +
      item.id,
  }));
}

export async function readTwenty(config: NonNullable<GrowthConfig["twenty"]>) {
  const response = await json<{
    data?: { opportunities?: { stage?: string }[] };
    pageInfo?: { hasNextPage?: boolean };
  }>(config.url, "/rest/opportunities?fields=id,stage&limit=60", {
    headers: { Authorization: "Bearer " + config.token },
  });
  if (!Array.isArray(response.data?.opportunities))
    throw new HttpError(502, "Twenty 商机格式无法识别。");
  const stages = new Map<string, number>();
  for (const row of response.data.opportunities) {
    const stage = text(row.stage, 100) || "未分类";
    stages.set(stage, (stages.get(stage) ?? 0) + 1);
  }
  return {
    stages: Array.from(stages, ([name, count]) => ({ name, count })),
    partial: response.pageInfo?.hasNextPage === true,
  };
}

const fallbackSigningKey = randomBytes(32);
function sign(value: string) {
  return createHmac(
    "sha256",
    process.env.OPC_GROWTH_SIGNING_KEY || fallbackSigningKey,
  )
    .update(value)
    .digest();
}
const jobSchema = z.object({
  company: z.uuid(),
  job: z.uuid(),
  kind: z.enum(["image", "video"]),
});
type Job = z.infer<typeof jobSchema>;

export function encodeJob(job: Job) {
  const payload = Buffer.from(JSON.stringify(job)).toString("base64url");
  return payload + "." + sign(payload).toString("base64url");
}
export function decodeJob(value: string, company: string): Job {
  try {
    const parts = value.split(".");
    if (parts.length !== 2 || value.length > 500) throw new Error();
    const [payload, signature] = parts;
    const received = Buffer.from(signature, "base64url");
    const expected = sign(payload);
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    )
      throw new Error();
    const result = jobSchema.parse(
      JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
    );
    if (result.company !== company) throw new Error();
    return result;
  } catch {
    throw notFound("无法找到此生成任务。");
  }
}

const diagram = z.record(
  z.string(),
  z
    .object({
      class_type: z.string().min(1),
      inputs: z.record(z.string(), z.unknown()),
    })
    .passthrough(),
);
const mimeTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function comfyHeaders(
  config: NonNullable<GrowthConfig["comfy"]>,
): Record<string, string> {
  return config.token ? { Authorization: "Bearer " + config.token } : {};
}

export async function submitComfy(
  config: NonNullable<GrowthConfig["comfy"]>,
  company: string,
  model: string,
  prompt: string,
  reference?: Blob,
) {
  const workflow = config.workflows.find((flow) => flow.id === model);
  if (!workflow) throw notFound("所选工作流没有配置。");
  if (Boolean(workflow.referenceImage) !== Boolean(reference)) {
    throw unprocessable(
      workflow.referenceImage
        ? "请先在画布上选中一张参考图片。"
        : "此工作流只需要提示词。",
    );
  }
  let graph: z.infer<typeof diagram>;
  try {
    graph = diagram.parse(JSON.parse(await readFile(workflow.path, "utf8")));
    if (!(workflow.promptInput in graph[workflow.promptNode].inputs))
      throw new Error();
    graph[workflow.promptNode].inputs[workflow.promptInput] = prompt;
    if (workflow.seed) {
      const { node, input } = workflow.seed;
      if (!(input in graph[node].inputs)) throw new Error();
      graph[node].inputs[input] = randomInt(2 ** 32);
    }
    if (
      workflow.referenceImage &&
      !(
        workflow.referenceImage.input in
        graph[workflow.referenceImage.node].inputs
      )
    )
      throw new Error();
  } catch {
    throw unprocessable(
      "工作流无法读取。请检查 ComfyUI API 格式和提示词节点。",
    );
  }
  if (workflow.referenceImage && reference) {
    const ext = {
      "image/png": "png",
      "image/jpeg": "jpg",
      "image/webp": "webp",
    }[reference.type];
    if (!ext) throw unprocessable("参考图支持 PNG、JPEG 和 WebP。");
    const form = new FormData();
    form.set("image", reference, "reference." + ext);
    form.set("overwrite", "false");
    const info = z
      .object({ name: z.string().min(1), subfolder: z.string().optional() })
      .safeParse(
        await json(config.url, "/upload/image", {
          method: "POST",
          headers: comfyHeaders(config),
          body: form,
        }),
      );
    if (!info.success) throw new HttpError(502, "ComfyUI 未返回参考图文件名。");
    const { node, input } = workflow.referenceImage;
    graph[node].inputs[input] = [info.data.subfolder, info.data.name]
      .filter(Boolean)
      .join("/");
  }
  const result = await json<{ prompt_id?: string }>(config.url, "/prompt", {
    method: "POST",
    headers: { ...comfyHeaders(config), "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: graph }),
  });
  const parsed = z.uuid().safeParse(result.prompt_id);
  if (!parsed.success) throw new HttpError(502, "ComfyUI 未返回生成任务编号。");
  return {
    job: encodeJob({ company, job: parsed.data, kind: workflow.kind }),
    kind: workflow.kind,
  };
}

const output = z.object({
  filename: z.string().min(1).max(250),
  subfolder: z.string().max(250).optional().default(""),
  type: z.literal("output").optional().default("output"),
});
export async function getComfyResult(
  config: NonNullable<GrowthConfig["comfy"]>,
  job: Job,
) {
  const history = await json<
    Record<
      string,
      {
        status?: { status_str?: string; completed?: boolean };
        outputs?: Record<string, unknown>;
      }
    >
  >(config.url, "/history/" + job.job, { headers: comfyHeaders(config) });
  const result = history[job.job];
  if (!result) return { state: "pending" as const, assets: [] };
  if (result.status?.status_str === "error")
    return { state: "error" as const, assets: [] };
  const assets: (z.infer<typeof output> & { mediaType: string })[] = [];
  for (const node of Object.values(result.outputs ?? {})) {
    const parsed = z.record(z.string(), z.unknown()).safeParse(node);
    if (!parsed.success) continue;
    for (const key of ["images", "gifs", "videos"]) {
      const list = parsed.data[key];
      if (!Array.isArray(list)) continue;
      for (const candidate of list) {
        const file = output.safeParse(candidate);
        if (!file.success) continue;
        const mediaType =
          mimeTypes[file.data.filename.split(".").at(-1)?.toLowerCase() ?? ""];
        if (
          !mediaType ||
          (job.kind === "video"
            ? !mediaType.startsWith("video/") && mediaType !== "image/gif"
            : !mediaType.startsWith("image/"))
        )
          continue;
        assets.push({ ...file.data, mediaType });
        if (assets.length === 20) return { state: "done" as const, assets };
      }
    }
  }
  return {
    state: assets.length ? ("done" as const) : ("empty" as const),
    assets,
  };
}

export async function getComfyMedia(
  config: NonNullable<GrowthConfig["comfy"]>,
  job: Job,
  index: number,
  range?: string,
) {
  const { assets } = await getComfyResult(config, job);
  const asset = assets[index];
  if (!asset) throw notFound("请求的生成素材不存在。");
  const query = new URLSearchParams({
    filename: asset.filename,
    subfolder: asset.subfolder,
    type: asset.type,
  });
  const upstreamMedia = await upstream(config.url, "/view?" + query, {
    headers: { ...comfyHeaders(config), ...(range ? { Range: range } : {}) },
  });
  return { upstreamMedia, mediaType: asset.mediaType };
}
