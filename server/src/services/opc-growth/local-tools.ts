import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { HttpError, conflict, unprocessable } from "../../errors.js";
import type { GrowthConfig } from "./providers.js";

const execute = promisify(execFile);
const active = new Set<string>();
export const childEnvironment = () => {
  const inherited: NodeJS.ProcessEnv = {};
  const keys = new Set([
    "path",
    "home",
    "userprofile",
    "appdata",
    "localappdata",
    "systemroot",
    "windir",
    "temp",
    "tmp",
    "tmpdir",
  ]);
  for (const [key, value] of Object.entries(process.env)) {
    if (keys.has(key.toLowerCase())) inherited[key] = value;
  }
  return { ...inherited, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
};

export async function findLeads(
  companyId: string,
  cfg: NonNullable<GrowthConfig["openOutreach"]>,
  count: number,
) {
  const lock = "outreach:" + companyId;
  if (active.has(lock)) throw conflict("已有一次线索查找正在执行。");
  active.add(lock);
  try {
    const { stdout } = await execute(
      cfg.executable,
      ["--db", cfg.database, "find", String(count)],
      {
        env: childEnvironment(),
        timeout: 100_000,
        maxBuffer: 2_000_000,
        windowsHide: true,
      },
    );
    if (!stdout.trim()) throw new Error("Empty CSV");
    return stdout;
  } catch (error) {
    const partial = (error as { stdout?: unknown }).stdout;
    if (typeof partial === "string" && /^[^\r\n]*\blead_id\b/.test(partial))
      return partial;
    throw new HttpError(
      502,
      "OpenOutreach 查找未完成，请检查目标客户设置与 CLI 连接。",
    );
  } finally {
    active.delete(lock);
  }
}

const formats: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
};
export async function scheduleDomestic(
  companyId: string,
  cfg: NonNullable<GrowthConfig["sau"]>,
  id: string,
  date: string,
  title: string,
  content: string,
  file: { buffer: Buffer; mimetype: string },
) {
  const account = cfg.accounts.find((row) => row.id === id);
  if (!account) throw unprocessable("请选择已配置的国内账号。");
  const ext = Object.hasOwn(formats, file.mimetype)
    ? formats[file.mimetype]
    : null;
  if (!ext)
    throw unprocessable("国内渠道支持 PNG、JPEG、WebP 图片和 MP4 视频。");
  const at = new Date(date);
  if (at.getTime() < Date.now() + 60_000)
    throw unprocessable("请选择至少一分钟后的发布时间。");
  const planned = new Intl.DateTimeFormat("sv-SE", {
    timeZone: cfg.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
  const lock = "sau:" + companyId;
  if (active.has(lock)) throw conflict("已有一次国内排期正在提交。");
  active.add(lock);
  let dir: string | undefined;
  try {
    dir = await mkdtemp(join(tmpdir(), "opc-sau-"));
    const path = join(dir, "media" + ext);
    await writeFile(path, file.buffer);
    const video = ext === ".mp4";
    await execute(
      cfg.executable,
      [
        account.platform,
        video ? "upload-video" : "upload-note",
        "--account",
        account.account,
        video ? "--file" : "--images",
        path,
        "--title=" + title,
        (video ? "--desc=" : "--note=") + content,
        "--schedule",
        planned,
        "--headless",
      ],
      {
        cwd: cfg.directory,
        env: childEnvironment(),
        timeout: 180_000,
        maxBuffer: 1_000_000,
        windowsHide: true,
      },
    );
  } catch {
    throw new HttpError(
      502,
      "国内渠道未确认排期。重试前请到创作者后台检查账号状态与发布记录。",
    );
  } finally {
    active.delete(lock);
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
