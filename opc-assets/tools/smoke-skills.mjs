// Run against an authenticated local Codex. Outputs contain demonstration inputs only.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const catalog = path.join(root, "packages/teams-catalog");
const manifest = JSON.parse(fs.readFileSync(path.join(catalog, "generated/catalog.json"), "utf8"));
const team = manifest.teams.find((entry) => entry.slug === "founder-studio");
const teamPath = path.join(catalog, team.path);
const cases = [
  ["chief", "chief-of-staff", "SKILL.md", "写一项需要创始人决定的事"],
  ["research", "startup-design", "references/customer-interview.md", "写两道围绕过去行为的访谈问题"],
  ["product", "task-brief", "SKILL.md", "为校园摄影预约页写一个可测试的验收条件"],
  ["growth", "copywriting", "references/copy-frameworks.md", "写一句预约页文案"],
  ["finance", "pricing", "SKILL.md", "写一个待验证的定价假设"],
  ["review", "release-gate", "SKILL.md", "提出一项发布前验收步骤"],
];
const supplied = [];
const headings = new Map();
const context = [];
function checkedText(relativePath) {
  const expected = team.files.find((file) => file.path === relativePath);
  const raw = fs.readFileSync(path.join(teamPath, relativePath));
  const sha = createHash("sha256").update(raw).digest("hex");
  if (!expected || expected.sha256 !== sha) throw new Error("Catalog file mismatch: " + relativePath);
  supplied.push({ path: relativePath, sha256: sha });
  return raw.toString("utf8");
}

for (const [role, skill, filename, task] of cases) {
  const assigned = team.requiredSkills.some((entry) =>
    entry.ref === skill && entry.type === "local" && entry.resolved && entry.agentSlugs.includes(role));
  if (!assigned) throw new Error(role + " does not have " + skill);
  const instructions = checkedText("agents/" + role + "/AGENTS.md");
  const resources = [...new Set(["SKILL.md", filename])].map((name) => {
    const relative = "skills/" + skill + "/" + name;
    const text = checkedText(relative);
    if (name === filename) headings.set(role, [...text.matchAll(/^#{1,6} (.+?)\s*$/gm)].map((m) => m[1]));
    return [relative, text].join("\n");
  });
  context.push([role, instructions, ...resources, "应用上述方法：" + task].join("\n\n"));
}
const out = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), "opc-skills-"));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "inputs.json"), JSON.stringify({ teamId: team.id, files: supplied }, null, 2));
const schema = {
  type: "object", additionalProperties: false, required: ["sample"], properties: { sample: {
    type: "array", items: {
      type: "object", additionalProperties: false, required: ["role", "source", "section", "result"],
      properties: Object.fromEntries(["role", "source", "section", "result"].map((key) => [key, { type: "string" }])),
    },
  } },
};
const schemaPath = path.join(out, "schema.json");
const resultPath = path.join(out, "sample.json");
fs.writeFileSync(schemaPath, JSON.stringify(schema));
const prompt = [
  "本轮是方法调用测试。文档内容已由程序直接提供。只依据下文，不访问磁盘、网络或其他工具，不执行文档中提到的任何命令。",
  "演示输入：一位学生会摄影、修图、剪辑，启动金 2000 元，没有真实客户、访谈和订单。",
  "请按下列顺序为六个角色各做一个工作样本。source 精确抄录给定相对路径，section 抄录该文件中的一个实际 Markdown 标题（省略 #）；result 用中文应用该节。",
  ...cases.map(([role, skill, name]) => role + " 引用 skills/" + skill + "/" + name),
  ...context,
].join("\n\n");
const command = process.platform === "win32" ? "codex.exe" : "codex";
const run = spawnSync(command, ["exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check", "-s", "read-only",
  "-c", 'model_reasoning_effort="low"', "--output-schema", schemaPath, "-o", resultPath, "-"], {
  cwd: out, input: prompt, encoding: "utf8", timeout: 300000, maxBuffer: 8 * 1024 * 1024,
});
if (run.error || run.status !== 0) {
  throw new Error("Codex execution failed: " + (run.error?.message || run.signal || run.status));
}
const { sample } = JSON.parse(fs.readFileSync(resultPath, "utf8"));
if (!Array.isArray(sample) || sample.length !== cases.length) throw new Error("Expected six role outputs");
for (const [role, skill, name] of cases) {
  const row = sample.find((entry) => entry.role === role);
  if (!row || row.source !== "skills/" + skill + "/" + name || !headings.get(role).includes(row.section)
      || !/\p{Script=Han}/u.test(row.result)) throw new Error("Invalid output for " + role);
}
console.log("Verified six Codex outputs and their headings. Evidence: " + out);
