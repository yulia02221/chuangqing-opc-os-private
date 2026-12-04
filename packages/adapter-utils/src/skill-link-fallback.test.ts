import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ensurePaperclipSkillSymlink,
  linkPaperclipSkillOrCopy,
} from "./server-utils.js";

const tempRoots: string[] = [];

async function makeSkillSource() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "paperclip-skill-link-"));
  tempRoots.push(root);
  const source = path.join(root, "skill-source");
  const target = path.join(root, "skills-home", "runtime-skill");
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(path.join(source, "SKILL.md"), "# agent skill\n");
  await fs.mkdir(path.dirname(target), { recursive: true });
  return { source, target };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(tempRoots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })));
});

describe("linkPaperclipSkillOrCopy (Windows 免开发者模式部署)", () => {
  it("在真实文件系统上创建可读取的技能目录", async () => {
    const { source, target } = await makeSkillSource();
    await linkPaperclipSkillOrCopy(source, target);
    await expect(fs.readFile(path.join(target, "SKILL.md"), "utf8")).resolves.toContain("# agent skill");
  });

  it("symlink 因权限失败时回退为目录复制，技能依然可用", async () => {
    const { source, target } = await makeSkillSource();
    const denied = Object.assign(new Error("operation not permitted"), { code: "EPERM" });
    vi.spyOn(fs, "symlink").mockRejectedValueOnce(denied);

    await linkPaperclipSkillOrCopy(source, target);

    const stat = await fs.lstat(target);
    expect(stat.isSymbolicLink()).toBe(false); // 真实目录，不是链接
    expect(stat.isDirectory()).toBe(true);
    await expect(fs.readFile(path.join(target, "SKILL.md"), "utf8")).resolves.toContain("# agent skill");
  });

  it("非权限类错误照常抛出，不静默吞掉", async () => {
    const { source, target } = await makeSkillSource();
    vi.spyOn(fs, "symlink").mockRejectedValueOnce(Object.assign(new Error("disk full"), { code: "ENOSPC" }));
    await expect(linkPaperclipSkillOrCopy(source, target)).rejects.toThrow("disk full");
  });
});

describe("ensurePaperclipSkillSymlink 幂等性", () => {
  it("已存在的真实目录（复制产物）会被跳过而不是重复注入", async () => {
    const { source, target } = await makeSkillSource();
    await fs.cp(source, target, { recursive: true });
    await expect(ensurePaperclipSkillSymlink(source, target)).resolves.toBe("skipped");
  });
});
