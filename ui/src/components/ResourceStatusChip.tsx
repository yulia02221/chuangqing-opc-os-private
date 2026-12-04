import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { brandChipBadge, type BrandChipColor } from "@/lib/status-colors";

/**
 * The load-bearing visual grammar for the built-in bundle status panel
 * (Reflection Coach — [PAP-13099], ux-spec §4). Each variant double-encodes
 * state as glyph + word + color so it never relies on color alone
 * (WCAG 1.4.1). Colors route through the shared `brandChipBadge` families — no
 * bespoke tints are minted here (ux-spec §10).
 *
 * A single resource shows at most one readiness chip and at most one drift
 * chip; when both a readiness problem and a drift state coexist, the caller
 * suppresses the drift chip until readiness is `ready` (ux-spec §4).
 */
export type ResourceStatusVariant =
  | "ready"
  | "needs_setup"
  | "missing"
  | "error"
  | "update_available"
  | "drifted"
  | "schedule_off"
  | "schedule_on"
  | "pending_approval"
  | "proposal_pending";

interface VariantSpec {
  color: BrandChipColor;
  glyph: string;
  label: string;
  title: string;
}

const VARIANTS: Record<ResourceStatusVariant, VariantSpec> = {
  ready: { color: "green", glyph: "●", label: "就绪", title: "已实现并匹配已发送的默认值" },
  needs_setup: { color: "amber", glyph: "⚠", label: "需要设置", title: "现用但尚未使用" },
  missing: { color: "amber", glyph: "⚠", label: "失踪", title: "缺少预期资源; 调和将重现" },
  error: { color: "red", glyph: "✕", label: "错误", title: "加载或调节失败" },
  update_available: {
    color: "blue",
    glyph: "↑",
    label: "更新可用",
    title: "未编辑—可以应用更新的运出默认值",
  },
  drifted: {
    color: "gray",
    glyph: "✎",
    label: "漂流",
    title: "您已编辑过此选项;您的更改保留，而不是覆盖",
  },
  schedule_off: {
    color: "gray",
    glyph: "◌",
    label: "计划取消",
    title: "在启用前没有背景工作运行—— 费用为零符号",
  },
  schedule_on: { color: "green", glyph: "●", label: "每周活动", title: "按周时间表运行" },
  pending_approval: {
    color: "amber",
    glyph: "⚠",
    label: "待核准",
    title: "等待在船上的雇用批准才能运行",
  },
  proposal_pending: {
    color: "blue",
    glyph: "↑",
    label: "待决提案",
    title: "有个最新消息正等待你审查",
  },
};

export function ResourceStatusChip({
  variant,
  label,
  compact = false,
  className,
}: {
  variant: ResourceStatusVariant;
  /** Override the default label (e.g. "Weekly · Mon 09:00 UTC"). */
  label?: string;
  compact?: boolean;
  className?: string;
}) {
  const spec = VARIANTS[variant];
  return (
    <Badge
      variant="outline"
      className={cn(
        brandChipBadge[spec.color],
        "font-medium",
        compact && "px-1.5 py-0 text-(length:--text-nano)",
        className,
      )}
      title={spec.title}
    >
      <span aria-hidden="true">{spec.glyph}</span>
      {label ?? spec.label}
    </Badge>
  );
}
