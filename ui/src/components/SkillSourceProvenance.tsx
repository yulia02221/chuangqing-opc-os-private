import type { CompanySkill } from '@paperclipai/shared';
import { Link } from '@/lib/router';
export function SkillSourceProvenance({ skill }: { skill: CompanySkill }) {
  const id = skill.metadata?.skillSourceId ?? skill.metadata?.legacySkillSourceId;
  if (typeof id !== 'string') return null;
  const state = skill.metadata?.skillSourceState;
  const label = !skill.metadata?.skillSourceId ? "刷新此源以同步所有文件" : state === 'removed' ? "从源中移除 ^ 保留了上次安装的版本"
    : state === 'not_syncing' ? "未同步 ^ 已安装副本保留"
    : state === 'update_failed' ? "更新失败 :% 上次安装的版本保留" : "从 GitHub 同步";
  return <div className="flex flex-col gap-1 py-3 text-xs text-muted-foreground">
    <span>{label}</span>
    <span className="break-all font-mono">{String(skill.metadata?.skillSourcePath ?? '')}{skill.sourceRef ? ` · ${skill.sourceRef.slice(0, 8)}` : ''}</span>
    <Link to={`/skills/sources/${id}`} className="text-foreground underline">管理源</Link>
  </div>;
}
