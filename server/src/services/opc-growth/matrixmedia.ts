import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, copyFile, mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { badRequest, conflict, HttpError, notFound, tooManyRequests } from "../../errors.js";
import { resolvePaperclipInstanceRoot } from "../../home-paths.js";
import { cookieName, matrixEngine, matrixPlatform, matrixPlatforms, type MatrixEngine, type MatrixPlatform } from "./matrixmedia-engine.js";
import { analyticsDay, analyticsOverview, analyticsPlatforms, mergeAnalytics, type AccountAnalytics } from "./matrixmedia-analytics.js";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ownerKey = /^[a-f0-9]{32}$/;
const perAccount = "account";
const quitAfter = 300_000;
const megabyte = 1024 * 1024;
type Owner = { companyId: string; userId: string };
type Account = { id: string; label: string; platform: MatrixPlatform };
type TargetState = "waiting" | "sending" | "submitted" | "failed" | "expired" | "uncertain";
type Target = Account & { status: TargetState };
type Job = {
  id: string;
  title: string;
  description: string;
  tags: string;
  kind: "images" | "video";
  files: string[];
  cover?: string;
  shortTitle?: string;
  draft?: boolean;
  creativeStatement?: string;
  targets: Target[];
  createdAt: number;
  publishAt: number;
  cancelled?: boolean;
};
type Login = {
  id: string;
  owner: string;
  working: string;
  account: Account;
  state: "waiting" | "connected" | "failed";
  expiresAt: number;
  controller: AbortController;
};
type Uploaded = { path: string; size: number };
type AnalyticsPlan = { enabled: boolean; attemptedAt: number; nextAt: number };
type JobInput = {
  id: string;
  title: string;
  description: string;
  tags: string;
  accounts: string[];
  publishAt?: string;
  shortTitle?: string;
  draft?: boolean;
  creativeStatement?: string;
};

const fileExists = (path: string) => access(path, constants.R_OK).then(() => true, () => false);

async function children(path: string, pattern: RegExp) {
  const entries = await readdir(path, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return entries.filter((entry) => entry.isDirectory() && pattern.test(entry.name)).map((entry) => entry.name);
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function writeJson<T>(file: string, value: T) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function extension(file: string) {
  const handle = await open(file, "r");
  try {
    const header = Buffer.alloc(16);
    await handle.read(header, 0, header.length, 0);
    if (header.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return ".png";
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return ".jpg";
    if (header.toString("ascii", 0, 4) === "RIFF" && header.toString("ascii", 8, 12) === "WEBP") return ".webp";
    if (header.toString("ascii", 4, 8) === "ftyp") {
      return header.toString("ascii", 8, 12) === "qt  " ? ".mov" : ".mp4";
    }
    if (header.readUInt32BE(0) === 0x1a45dfa3) {
      const ebml = Buffer.alloc(256);
      const { bytesRead } = await handle.read(ebml, 0, ebml.length, 0);
      if (ebml.subarray(0, bytesRead).includes("webm")) return ".webm";
    }
    throw badRequest("请选择有效的 MP4、MOV、WebM、PNG、JPEG 或 WebP 素材。");
  } finally {
    await handle.close();
  }
}

function publicJob(job: Job) {
  const { id, title, kind, createdAt, publishAt, targets, draft, creativeStatement } = job;
  const status = job.cancelled ? "cancelled"
    : targets.every((target) => target.status === "waiting") ? "queued"
    : targets.some((target) => target.status === "waiting" || target.status === "sending") ? "running"
    : "finished";
  return { id, title, kind, createdAt, publishAt, status, targets, draft, creativeStatement };
}

export function createMatrixPublisher(options: { root?: string; engine?: MatrixEngine } = {}) {
  const root = options.root ?? join(resolvePaperclipInstanceRoot(), "matrixmedia");
  const engine = options.engine ?? matrixEngine;
  const logins = new Map<string, Login>();
  const loginWork = new Set<Promise<void>>();
  const writing = new Set<string>();
  const running = new Set<string>();
  const analyticsWork = new Map<string, Promise<void>>();
  const changingAnalytics = new Set<string>();
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let tick: Promise<void> | undefined;
  let scannedAnalyticsAt = 0;
  let analyticsError = (_error: unknown) => {};

  function ownerDir(owner: Owner) {
    if (!uuid.test(owner.companyId)) throw badRequest("工作区无效。");
    return join(root, owner.companyId, createHash("sha256").update(owner.userId).digest("hex").slice(0, 32));
  }
  const accountDir = (owner: string, id: string) => join(owner, "accounts", id);
  const accountInfo = (owner: string, id: string) => readJson<Account>(join(accountDir(owner, id), "account.json"));
  const cookies = (owner: string, account: Account) => join(accountDir(owner, account.id), "cookies");
  const isConnected = (owner: string, account: Account) => fileExists(join(cookies(owner, account), cookieName(account.platform)));
  const readJob = (dir: string) => readJson<Job>(join(dir, "job.json"));
  const updateJob = (dir: string, job: Job) => writeJson(join(dir, "job.json"), job);

  async function requireReady() {
    if (!await engine.ready()) throw new HttpError(503, "发布服务暂未就绪，请联系创擎管理员。");
  }

  async function listAccounts(dir: string) {
    const accounts = await Promise.all((await children(join(dir, "accounts"), uuid)).map(async (id) => {
      const account = await accountInfo(dir, id);
      return account && { ...account, connected: await isConnected(dir, account) };
    }));
    return accounts.filter((account) => account !== null);
  }

  async function overview(owner: Owner) {
    const dir = ownerDir(owner);
    const accounts = await listAccounts(dir);
    const jobs = await loadJobs(dir);
    const available = await engine.ready();
    return { available, platforms: matrixPlatforms, accounts: accounts.filter((account) => matrixPlatform(account.platform)?.login),
      jobs: jobs.map(({ job }) => job).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50).map(publicJob) };
  }

  const analyticsPlan = (dir: string) => join(dir, "analytics-plan.json");
  const analyticsPath = (dir: string, id: string) => join(accountDir(dir, id), "analytics.json");

  async function analysis(owner: Owner) {
    const dir = ownerDir(owner);
    const plan = await readJson<AnalyticsPlan>(analyticsPlan(dir));
    const rows = await Promise.all((await listAccounts(dir)).filter((account) => analyticsPlatforms.includes(account.platform)).map(async (account) => ({
      ...account, data: await readJson<AccountAnalytics>(analyticsPath(dir, account.id)),
    })));
    const now = Date.now();
    return {
      overview: analyticsOverview(rows.filter((row) => row.connected), now),
      available: Boolean(engine.readAnalytics && await engine.ready()),
      platforms: matrixPlatforms.filter((platform) => analyticsPlatforms.includes(platform.id)).map((platform) => ({ ...platform, login: true })),
      running: analyticsWork.has(dir),
      automatic: Boolean(plan?.enabled),
      nextAt: plan?.enabled ? plan.nextAt : undefined,
      accounts: rows.map(({ data, ...account }) => ({
        ...account, status: !account.connected ? "needs_login" : data?.status ?? "waiting",
        updatedAt: data?.updatedAt, followers: data?.updatedAt ? Object.keys(data.followers).length : 0, works: data?.works.length ?? 0,
      })),
    };
  }

  function collectOwner(dir: string, eligible: Awaited<ReturnType<typeof listAccounts>>) {
    if (!engine.readAnalytics || controller.signal.aborted || analyticsWork.has(dir) || analyticsWork.size >= 2) return false;
    const collect = engine.readAnalytics.bind(engine);
    const work = (async () => {
      let deferred = false;
      const started = Date.now();
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await writeJson(analyticsPlan(dir), { enabled: true, attemptedAt: started, nextAt: started + analyticsDay });
      for (const account of eligible) {
        if (controller.signal.aborted) return;
        const folder = accountDir(dir, account.id);
        if (running.has(folder) || [...logins.values()].some((login) => login.owner === dir && login.account.id === account.id && login.state === "waiting")) {
          deferred = true;
          continue;
        }
        running.add(folder);
        try {
          if (!await isConnected(dir, account)) continue;
          const path = analyticsPath(dir, account.id);
          const previous = await readJson<AccountAnalytics>(path);
          // Allow browser sessions to settle between successive reads.
          if (previous && started - previous.attemptedAt < 60_000) continue;
          const result = await collect(folder, account.platform, controller.signal);
          if (!controller.signal.aborted) await writeJson(path, mergeAnalytics(previous, result, Date.now()));
        } finally {
          running.delete(folder);
        }
      }
      if (deferred && !controller.signal.aborted) {
        await writeJson(analyticsPlan(dir), { enabled: true, attemptedAt: started, nextAt: Date.now() + 5 * 60_000 });
      }
    })().catch(analyticsError).finally(() => { analyticsWork.delete(dir); });
    analyticsWork.set(dir, work);
    return true;
  }

  async function requestAnalysis(owner: Owner, action: "collect" | "pause") {
    const dir = ownerDir(owner);
    if (analyticsWork.has(dir) || changingAnalytics.has(dir)) throw conflict("账号数据正在采集或排期。");
    changingAnalytics.add(dir);
    try {
      const plan = await readJson<AnalyticsPlan>(analyticsPlan(dir));
      if (action === "pause") {
        if (plan?.enabled) await writeJson(analyticsPlan(dir), { ...plan, enabled: false });
        return;
      }
      if (!engine.readAnalytics || !await engine.ready()) throw new HttpError(503, "平台采集服务暂未就绪。");
      const accounts = (await listAccounts(dir)).filter((account) => account.connected && analyticsPlatforms.includes(account.platform));
      if (!accounts.length) throw badRequest("请至少连接一个支持采集的平台账号。");
      if (plan && Date.now() - plan.attemptedAt < 60_000) throw tooManyRequests("请间隔一分钟再发起采集。");
      if (!collectOwner(dir, accounts)) throw tooManyRequests("采集服务繁忙，请稍后再试。");
    } finally {
      changingAnalytics.delete(dir);
    }
  }

  async function beginLogin(owner: Owner, platform: MatrixPlatform, label: string, existing?: string, purpose?: "analytics") {
    await requireReady();
    const biliAnalytics = platform === "bilibili" && purpose === "analytics";
    if (!biliAnalytics && !matrixPlatform(platform)?.login) throw badRequest("该平台暂不支持网页扫码。");
    const dir = ownerDir(owner);
    const existingAccount = existing ? await accountInfo(dir, existing) : null;
    if (existing && (!existingAccount || existingAccount.platform !== platform)) throw notFound("找不到账号。");
    if (existing && running.has(accountDir(dir, existing))) throw conflict("账号正在发布，请稍后重新登录。");
    const waiting = [...logins.values()].filter((login) => login.state === "waiting");
    if (waiting.length >= 6 || waiting.some((login) => login.owner === dir)) {
      throw tooManyRequests("当前有扫码操作，请完成或取消后重试。");
    }
    if (!existing && (await children(join(dir, "accounts"), uuid)).length >= 12) {
      throw badRequest("最多可连接 12 个账号。");
    }
    const account = existingAccount ?? { id: randomUUID(), platform, label };
    const id = randomUUID();
    const working = join(root, "qr", id);
    const login: Login = { id, account, owner: dir, working, state: "waiting", expiresAt: Date.now() + quitAfter, controller: new AbortController() };
    logins.set(id, login);
    // A failed relogin leaves the existing account usable until a new session is confirmed.
    const timeout = setTimeout(() => login.controller.abort(), quitAfter);
    timeout.unref();
    const work = (async () => {
      try {
        const workingCookies = join(working, "cookies");
        await mkdir(workingCookies, { recursive: true, mode: 0o700 });
        const outcome = await engine.run(working, [platform, biliAnalytics ? "analytics-login" : "login", "--account", perAccount, "--headless"], login.controller.signal, quitAfter);
        const newCookie = join(workingCookies, cookieName(platform));
        if (outcome !== "accepted" || login.controller.signal.aborted || !(await fileExists(newCookie))) return;
        await mkdir(cookies(dir, account), { recursive: true, mode: 0o700 });
        const destination = join(cookies(dir, account), cookieName(platform));
        await rename(newCookie, destination);
        await writeJson(join(accountDir(dir, account.id), "account.json"), account);
        login.state = "connected";
      } catch {
        login.state = "failed";
      } finally {
        clearTimeout(timeout);
        if (login.state === "waiting") login.state = "failed";
        await rm(working, { recursive: true, force: true }).catch(() => {});
        const expiry = setTimeout(() => logins.delete(id), quitAfter);
        expiry.unref();
      }
    })();
    loginWork.add(work);
    void work.finally(() => loginWork.delete(work)).catch(() => {});
    return { id, state: login.state, expiresAt: login.expiresAt };
  }

  function ownedLogin(owner: Owner, id: string) {
    const login = logins.get(id);
    if (!login || login.owner !== ownerDir(owner)) throw notFound("扫码会话已结束，请重新连接账号。");
    return login;
  }

  async function loginStatus(owner: Owner, id: string) {
    const login = ownedLogin(owner, id);
    let image: string | undefined;
    if (login.state === "waiting" && Date.now() < login.expiresAt) {
      const path = join(login.working, "cookies");
      const files = await readdir(path).catch(() => []);
      const latest = (await Promise.all(files.filter((name) => /^[\w-]+\.png$/i.test(name)).map(async (name) => {
        const file = join(path, name);
        const info = await stat(file).catch(() => null);
        return info?.isFile() && info.size < megabyte ? { file, time: info.mtimeMs } : null;
      }))).filter((entry) => entry !== null).sort((a, b) => b.time - a.time)[0];
      const bytes = latest ? await readFile(latest.file).catch(() => null) : null;
      if (bytes?.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
        image = "data:image/png;base64," + bytes.toString("base64");
      } else if (bytes?.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))) {
        image = "data:image/jpeg;base64," + bytes.toString("base64");
      }
    }
    return { id, state: login.state, expiresAt: login.expiresAt, image };
  }

  function cancelLogin(owner: Owner, id: string) {
    const login = ownedLogin(owner, id);
    if (login.state === "waiting") {
      login.state = "failed";
      login.controller.abort();
    }
  }

  async function removeAccount(owner: Owner, id: string) {
    const dir = ownerDir(owner);
    const account = await accountInfo(dir, id);
    if (!account) throw notFound("找不到账号。");
    const folder = accountDir(dir, account.id);
    if (running.has(folder) || [...logins.values()].some((entry) => entry.owner === dir && entry.account.id === id && entry.state === "waiting")) {
      throw conflict("账号正在使用，请稍后再断开。");
    }
    running.add(folder);
    try {
      await rm(folder, { recursive: true, force: true });
    } finally {
      running.delete(folder);
    }
  }

  async function loadJobs(owner: string) {
    const folder = join(owner, "jobs");
    const dirs = await children(folder, uuid);
    return (await Promise.all(dirs.map(async (id) => {
      const dir = join(folder, id);
      const job = await readJob(dir);
      return job ? { dir, job } : null;
    }))).filter((item) => item !== null);
  }

  async function createJob(owner: Owner, input: JobInput, uploads: Uploaded[], coverUpload?: Uploaded) {
    await requireReady();
    const dir = ownerDir(owner);
    const folder = join(dir, "jobs", input.id);
    const duplicate = await readJob(folder);
    if (duplicate) return publicJob(duplicate);
    const targets = await Promise.all([...new Set(input.accounts)].map(async (id) => {
      const account = await accountInfo(dir, id);
      if (!account || !matrixPlatform(account.platform)?.login || !await isConnected(dir, account)) {
        throw badRequest("有账号尚未连接或已断开，请重新选择。");
      }
      return { ...account, status: "waiting" } as Target;
    }));
    const extensions = await Promise.all(uploads.map((file) => extension(file.path)));
    const size = uploads.reduce((sum, upload) => sum + upload.size, coverUpload?.size ?? 0);
    const video = extensions.some((ext) => [".mp4", ".mov", ".webm"].includes(ext));
    if (!extensions.length || extensions.length > 9 || (video && extensions.length !== 1) || size > 120 * megabyte) {
      throw badRequest("请上传一段视频或最多 9 张图片，总大小不超过 120 MB。");
    }
    if (!video && targets.some((target) => !matrixPlatform(target.platform)?.images)) {
      throw badRequest("所选账号中有平台只支持视频。");
    }
    if (input.draft && (!video || input.publishAt || targets.some((target) => target.platform !== "tencent"))) {
      throw badRequest("平台草稿仅支持微信视频号视频，且不能同时排期。");
    }
    const coverExtension = coverUpload && await extension(coverUpload.path);
    if (coverExtension && (!video || ![".png", ".jpg", ".webp"].includes(coverExtension))) {
      throw badRequest("视频封面需为 PNG、JPEG 或 WebP 图片。");
    }
    const now = Date.now();
    const publishAt = input.publishAt ? Date.parse(input.publishAt) : now;
    if (!Number.isFinite(publishAt) || (input.publishAt && (publishAt <= now || publishAt > now + 90 * 86_400_000))) {
      throw badRequest("请选择未来 90 天内的发布时间。");
    }
    if ((await loadJobs(dir)).filter(({ job }) => ["queued", "running"].includes(publicJob(job).status)).length >= 30) {
      throw tooManyRequests("待发布任务已达上限。");
    }
    if (writing.has(folder)) throw conflict("同一提交正在保存，请稍后刷新发布记录。");
    writing.add(folder);
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      const confirmed = await readJob(folder);
      if (confirmed) return publicJob(confirmed);
      const files = extensions.map((ext, index) => `media-${index}${ext}`);
      for (const [index, file] of files.entries()) await copyFile(uploads[index]!.path, join(folder, file));
      const cover = coverExtension ? "cover" + coverExtension : undefined;
      if (cover && coverUpload) await copyFile(coverUpload.path, join(folder, cover));
      const { id, title, description, tags, shortTitle, draft, creativeStatement } = input;
      const job: Job = { id, title, description, tags, targets, files, cover, shortTitle, draft, creativeStatement, kind: video ? "video" : "images", createdAt: now, publishAt };
      await updateJob(folder, job);
      return publicJob(job);
    } finally {
      writing.delete(folder);
    }
  }

  async function removeJobMedia(dir: string, job: Job) {
    const files = job.cover ? [...job.files, job.cover] : job.files;
    await Promise.all(files.map((file) => rm(join(dir, file), { force: true })));
  }

  async function cancelJob(owner: Owner, id: string) {
    const folder = join(ownerDir(owner), "jobs", id);
    if (running.has(folder)) throw conflict("任务正在发送，请查看平台结果。");
    running.add(folder);
    try {
      const job = await readJob(folder);
      if (!job) throw notFound("找不到发布任务。");
      if (!job.targets.every((target) => target.status === "waiting")) throw conflict("任务已开始，无法取消。");
      job.cancelled = true;
      await updateJob(folder, job);
      await removeJobMedia(folder, job);
      return publicJob(job);
    } finally {
      running.delete(folder);
    }
  }

  function argsFor(jobDir: string, job: Job, platform: MatrixPlatform) {
    const video = job.kind === "video";
    const args = [platform, video ? "upload-video" : "upload-note", "--account", perAccount, "--headless",
      video ? "--file" : "--images", ...job.files.map((file) => join(jobDir, file)),
      "--title=" + job.title, (video ? "--desc=" : "--note=") + job.description,
      "--tags=" + job.tags.split(/[\s,，]+/).map((tag) => tag.replace(/^#/, "")).filter(Boolean).join(",")];
    if (video && job.cover) {
      args.push((platform === "tencent" ? "--thumbnail-portrait=" : "--thumbnail=") + join(jobDir, job.cover));
    }
    if (video && platform === "tencent") {
      if (job.shortTitle) args.push("--short-title=" + job.shortTitle);
      if (job.draft) args.push("--draft");
    }
    return args;
  }

  async function sendJob(owner: string, dir: string) {
    if (running.has(dir)) return;
    running.add(dir);
    try {
      const job = await readJob(dir);
      if (!job || job.cancelled || job.publishAt > Date.now()) return;
      for (const target of job.targets) {
        if (target.status === "sending") target.status = "uncertain";
        if (target.status !== "waiting") continue;
        if (controller.signal.aborted) break;
        const sessionDir = accountDir(owner, target.id);
        if (running.has(sessionDir) || [...logins.values()].some((entry) => entry.owner === owner && entry.account.id === target.id && entry.state === "waiting")) continue;
        running.add(sessionDir);
        try {
          const account = await accountInfo(owner, target.id);
          if (!account || !await isConnected(owner, account)) {
            target.status = "expired";
            continue;
          }
          target.status = "sending";
          await updateJob(dir, job);
          const result = await engine.run(sessionDir, argsFor(dir, job, target.platform), controller.signal, 900_000);
          target.status = result === "accepted" ? "submitted" : result;
          if (result === "expired") await rm(join(cookies(owner, account), cookieName(account.platform)), { force: true });
        } finally {
          running.delete(sessionDir);
        }
        await updateJob(dir, job);
      }
      await updateJob(dir, job);
      if (publicJob(job).status === "finished") await removeJobMedia(dir, job);
    } finally {
      running.delete(dir);
    }
  }

  function processDue() {
    if (tick) return tick;
    tick = (async () => {
      if (controller.signal.aborted || !await engine.ready()) return;
      const scanAnalytics = Boolean(engine.readAnalytics && Date.now() - scannedAnalyticsAt >= 60_000);
      if (scanAnalytics) scannedAnalyticsAt = Date.now();
      for (const company of await children(root, uuid)) {
        const space = join(root, company);
        for (const member of await children(space, ownerKey)) {
          const owner = join(space, member);
          for (const { dir, job } of await loadJobs(owner)) {
            if (controller.signal.aborted) return;
            if (!job.cancelled && job.publishAt <= Date.now() && job.targets.some((target) => ["waiting", "sending"].includes(target.status))) {
              await sendJob(owner, dir);
            }
          }
          if (scanAnalytics && !analyticsWork.has(owner) && !changingAnalytics.has(owner)) {
            changingAnalytics.add(owner);
            try {
              const plan = await readJson<AnalyticsPlan>(analyticsPlan(owner));
              if (plan?.enabled && plan.nextAt <= Date.now()) {
                const accounts = (await listAccounts(owner)).filter((account) => account.connected && analyticsPlatforms.includes(account.platform));
                if (accounts.length) collectOwner(owner, accounts);
              }
            } finally {
              changingAnalytics.delete(owner);
            }
          }
        }
      }
    })().finally(() => { tick = undefined; });
    return tick;
  }

  return {
    overview, beginLogin, loginStatus, cancelLogin, removeAccount, createJob, cancelJob, processDue, analysis, requestAnalysis,
    start(shouldRun: () => boolean, onError: (error: unknown) => void) {
      if (timer) return;
      analyticsError = onError;
      const flush = () => { if (shouldRun()) void processDue().catch(onError); };
      timer = setInterval(flush, 3_000);
      timer.unref();
      flush();
    },
    async close() {
      clearInterval(timer);
      controller.abort();
      for (const login of logins.values()) login.controller.abort();
      await Promise.all([tick, ...loginWork, ...analyticsWork.values()]);
    },
  };
}

export type MatrixPublisher = ReturnType<typeof createMatrixPublisher>;
