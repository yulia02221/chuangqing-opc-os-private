import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";
import { unprocessable } from "../errors.js";
import { materializeIsolatedTaskDirectory } from "./isolated-task-directory.js";

const maxBytes = 512 * 1024;
export function requireDraftBody(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.includes("\0") ||
    Buffer.byteLength(value) > maxBytes ||
    /^(ok|done|succeeded|success|completed|已完成|成功)[.!。！]?$/i.test(
      value.trim(),
    )
  )
    throw unprocessable("该运行没有可保存的正文，或正文超过 512 KiB");
  return value;
}

type RunWorkspace = {
  companyId: string;
  issueId: string;
  workspace: unknown;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export async function readRunWorkspaceFile(input: RunWorkspace, name: string, byteLimit: number) {
  const workspace = input.workspace;
  if (
    !workspace ||
    typeof workspace !== "object" ||
    !("cwd" in workspace) ||
    typeof workspace.cwd !== "string" ||
    !input.startedAt ||
    !input.finishedAt
  )
    throw unprocessable("运行未记录可验证的本地工作区");
  const locator = {
    companyId: input.companyId,
    issueId: input.issueId,
    reuseCwd: workspace.cwd,
  };
  try {
    const dir = await materializeIsolatedTaskDirectory(locator);
    const file = path.resolve(dir, name);
    const filename = path.relative(dir, file);
    if (!filename || path.basename(filename) !== filename || /[:\x00-\x1f]/.test(filename) || filename.startsWith(".")) {
      throw new Error("artifact is outside the task workspace root");
    }
    const before = await lstat(file, { bigint: true });
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      before.nlink !== 1n ||
      before.size === 0n ||
      before.size > BigInt(byteLimit) ||
      (await realpath(file)) !== file ||
      before.mtimeMs < BigInt(input.startedAt.getTime() - 1000) ||
      before.mtimeMs > BigInt(input.finishedAt.getTime() + 1000)
    )
      throw new Error("invalid run artifact");
    const handle = await open(
      file,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    );
    try {
      const opened = await handle.stat({ bigint: true });
      if (
        opened.ino !== before.ino ||
        opened.dev !== before.dev ||
        opened.nlink !== 1n ||
        opened.size !== before.size
      )
        throw new Error("file changed");
      const bytes = Buffer.alloc(Number(before.size) + 1);
      let used = 0;
      while (used < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          used,
          bytes.length - used,
          used,
        );
        if (!bytesRead) break;
        used += bytesRead;
      }
      const after = await lstat(file, { bigint: true });
      if (
        used !== Number(before.size) ||
        before.ino !== after.ino ||
        before.dev !== after.dev ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        after.nlink !== 1n ||
        (await materializeIsolatedTaskDirectory(locator)) !== dir ||
        (await realpath(file)) !== file
      )
        throw new Error("file changed");
      return { filename, bytes: bytes.subarray(0, used) };
    } finally {
      await handle.close();
    }
  } catch {
    throw unprocessable("未找到属于此次运行的有效成果文件，或文件已变更。");
  }
}

export async function readRunWorkspaceResult(input: RunWorkspace & { resultName?: string }) {
  const resultName = input.resultName ?? "result.md";
  if (!/^(?:result|opc-result-[0-9a-f]{32})\.md$/.test(resultName)) throw unprocessable("无效的成果文件名");
  const { bytes } = await readRunWorkspaceFile(input, resultName, maxBytes);
  return requireDraftBody(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
