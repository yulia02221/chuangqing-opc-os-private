import { execFile } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { resolvePaperclipInstanceRoot } from "../../home-paths.js";
import { logger } from "../../middleware/logger.js";
import { childEnvironment } from "./local-tools.js";

const execute = promisify(execFile);

export const matrixPlatforms = [
  { id: "douyin", name: "抖音", images: true, login: true },
  { id: "kuaishou", name: "快手", images: true, login: true },
  { id: "xiaohongshu", name: "小红书", images: true, login: true },
  { id: "tencent", name: "微信视频号", images: false, login: true },
  { id: "bilibili", name: "哔哩哔哩", images: false, login: false },
] as const;

export type MatrixPlatform = (typeof matrixPlatforms)[number]["id"];
export const matrixPlatform = (id: string) => matrixPlatforms.find((platform) => platform.id === id);
export const cookieName = (platform: MatrixPlatform) => `${platform}_account.json`;

export type EngineResult = "accepted" | "failed" | "expired" | "uncertain";
export const observedMetric = z.number().int().nonnegative().nullable();
export const analysisWork = z.object({
  id: z.string().min(1).max(180), title: z.string().max(350), url: z.string().max(1950), publishedAt: z.string().max(100),
  views: observedMetric, likes: observedMetric, comments: observedMetric, favorites: observedMetric, shares: observedMetric,
});
const analyticsResult = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    total: observedMetric,
    history: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), total: z.number().int().nonnegative() })).max(120),
    works: z.array(analysisWork).max(30),
  }),
  z.object({ status: z.enum(["needs_login", "restricted", "no_metrics", "unavailable", "failed"]) }),
]);
export type MatrixAnalyticsResult = z.output<typeof analyticsResult>;
export type MatrixEngine = {
  ready(): Promise<boolean>;
  run(root: string, args: string[], signal: AbortSignal, timeout: number): Promise<EngineResult>;
  readAnalytics?(root: string, platform: MatrixPlatform, signal: AbortSignal): Promise<MatrixAnalyticsResult>;
};

async function engineLocation() {
  const file = join(resolvePaperclipInstanceRoot(), "matrixmedia-engine.txt");
  const directory = process.env.OPC_MATRIXMEDIA_ENGINE ||
    (await readFile(file, "utf8").catch(() => "")).trim();
  if (!directory || !isAbsolute(directory)) return;
  const python = process.platform === "win32"
    ? join(directory, ".venv", "Scripts", "python.exe")
    : join(directory, ".venv", "bin", "python");
  const worker = process.env.OPC_MATRIXMEDIA_WORKER ??
    resolve(process.cwd(), "integrations/matrixmedia/worker.py");
  try {
    await Promise.all([access(worker), access(python), access(join(directory, "sau_cli.py"))]);
    return { directory, python, worker };
  } catch {
    return;
  }
}

export const matrixEngine: MatrixEngine = {
  async ready() { return Boolean(await engineLocation()); },
  async readAnalytics(root, platform, signal) {
    const engine = await engineLocation();
    if (!engine) return { status: "unavailable" };
    try {
      const { stdout } = await execute(engine.python, ["-u", engine.worker, engine.directory, root, platform, "read-analytics"], {
        cwd: root,
        env: {
          ...childEnvironment(),
          ...(process.env.PLAYWRIGHT_BROWSERS_PATH
            ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH } : {}),
        },
        signal,
        timeout: 60_000,
        maxBuffer: 512_000,
        windowsHide: true,
      });
      return analyticsResult.parse(JSON.parse(stdout));
    } catch {
      return { status: "failed" };
    }
  },
  async run(root, args, signal, timeout) {
    const engine = await engineLocation();
    if (!engine) return "failed";
    const auth = args[1] === "login" || args[1] === "analytics-login";
    try {
      const { stdout } = await execute(engine.python, ["-u", engine.worker, engine.directory, root, ...args], {
        cwd: root,
        env: {
          ...childEnvironment(),
          ...(process.env.PLAYWRIGHT_BROWSERS_PATH
            ? { PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH }
            : {}),
        },
        signal,
        timeout,
        maxBuffer: 2_000_000,
        windowsHide: true,
      });
      const marker = auth ? "login flow completed:" : "(?:video|note) upload submitted:";
      return new RegExp(marker, "i").test(stdout) ? "accepted" : "uncertain";
    } catch (error) {
      const result = error as { code?: string | number; killed?: boolean; signal?: string; stderr?: string; stdout?: string };
      if (signal.aborted || result.killed || result.signal) return "uncertain";
      const output = [result.stderr, result.stdout].join(" ");
      if (/cookie is missing or expired|cookie文件[已不]|请重新登录|登录态.*失效/i.test(output)) {
        return "expired";
      }
      const reason = /no such file|filenotfound|enoent/i.test(output) ? "file_unavailable"
        : /TimeoutError|timeout .*exceeded/i.test(output) ? "platform_timeout"
        : /net::ERR_|name resolution/i.test(output) ? "platform_network"
        : /moduleNotFoundError|importError/i.test(output) ? "runtime_dependency"
        : "platform_rejected";
      logger.warn({ platform: args[0], action: args[1], exitCode: result.code, reason }, "MatrixMedia platform operation did not complete");
      return "failed";
    }
  },
};
