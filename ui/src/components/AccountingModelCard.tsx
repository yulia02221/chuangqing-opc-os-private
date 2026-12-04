import { Database, Gauge, ReceiptText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

const SURFACES = [
  {
    title: "模型调用明细",
    description: "按请求记录用量和费用。",
    icon: Database,
    points: ["词元数和计费金额", "服务商、计费方和模型", "订阅额度与超额用量"],
    tone: "from-sky-500/12 via-sky-500/6 to-transparent",
  },
  {
    title: "收支明细",
    description: "记录无法归到单次请求的账户收支。",
    icon: ReceiptText,
    points: ["充值、退款和手续费", "Bedrock 预置容量或训练费用", "额度到期与余额调整"],
    tone: "from-amber-500/14 via-amber-500/6 to-transparent",
  },
  {
    title: "实时配额",
    description: "服务商或计费方可根据配额限制当前请求。",
    icon: Gauge,
    points: ["服务商配额周期", "计费方信用额度", "直接显示配额错误"],
    tone: "from-emerald-500/14 via-emerald-500/6 to-transparent",
  },
] as const;

export function AccountingModelCard() {
  return (
    <Card className="relative overflow-hidden border-border/70">
      <div className="absolute inset-0 bg-(image:--gradient-extract-3)" />
      <CardHeader className="relative px-5 pt-5 pb-2">
        <CardTitle className="text-sm font-semibold uppercase tracking-(--tracking-caps) text-muted-foreground">
          费用统计口径
        </CardTitle>
        <CardDescription className="max-w-2xl text-sm leading-6">
          模型调用和账户收支分别记录。经由 OpenRouter、Cloudflare 或 Bedrock 等平台付费时，也能区分实际服务商与计费方。
        </CardDescription>
      </CardHeader>
      <CardContent className="relative grid gap-3 px-5 pb-5 md:grid-cols-3">
        {SURFACES.map((surface) => {
          const Icon = surface.icon;
          return (
            <div
              key={surface.title}
              className={`rounded-2xl border border-border/70 bg-gradient-to-br ${surface.tone} p-4 shadow-sm`}
            >
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-border/70 bg-background/80">
                  <Icon className="h-4 w-4 text-foreground" />
                </div>
                <div>
                  <div className="text-sm font-semibold">{surface.title}</div>
                  <div className="text-xs text-muted-foreground">{surface.description}</div>
                </div>
              </div>
              <div className="space-y-1.5 text-xs text-muted-foreground">
                {surface.points.map((point) => (
                  <div key={point}>{point}</div>
                ))}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
