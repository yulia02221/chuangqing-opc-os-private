import type { ReactNode } from "react";
import { ResponsibleUserDenialNotice } from "@/components/ResponsibleUserDenialNotice";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";

/**
 * UX lab for PAP-12462 (P7): run "on behalf of {user}" surfacing + responsible-user
 * denial copy. Renders before/after of both surfaces with real design tokens so the
 * states can be captured for UX review. Route: /ux-lab/responsible-user-denial
 */

function LabSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-border/70 bg-background/85 p-5 shadow-sm">
      <div className="mb-4">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function BeforeAfter({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-caps) text-muted-foreground">
        {label}
      </div>
      <Card className="block border-border/60 p-3">{children}</Card>
    </div>
  );
}

/** A faithful copy of a run ledger row header (see IssueRunLedger.tsx). */
function RunLedgerRow({
  onBehalfOf,
  denial,
}: {
  onBehalfOf?: string | null;
  denial?: ReactNode;
}) {
  return (
    <article className="space-y-1.5 rounded-lg border border-border/60 px-3 py-2 text-xs text-muted-foreground">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-foreground">执行</span>
        <span className="min-w-0 max-w-full truncate font-mono text-foreground">a1b2c3d4</span>
        <span>按代码编码器</span>
        {onBehalfOf ? (
          <span className="min-w-0 max-w-full truncate text-muted-foreground">
            代表 <span className="text-foreground">{onBehalfOf}</span>
          </span>
        ) : null}
        <span className="rounded-md border border-border px-1.5 py-0.5 text-(length:--text-micro) capitalize text-muted-foreground">
          {denial ? "已失败" : "已成功"}
        </span>
        <span className="ml-auto shrink-0">2米前，我刚说</span>
      </div>
      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
        <div className="min-w-0">
          <span className="text-foreground">击落</span> 1m 4s
        </div>
        <div className="min-w-0">
          <span className="text-foreground">最后一个有用的行动</span> 2米前，我刚说
        </div>
        <div className="min-w-0">
          <span className="text-foreground">停下来</span> {denial ? "拒绝" : "已完成"}
        </div>
      </div>
      {denial}
    </article>
  );
}

/** A faithful copy of the run-detail header identity block (see AgentDetail.tsx RunDetail). */
function RunDetailHeader({ onBehalfOf, denial }: { onBehalfOf?: string | null; denial?: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-lg font-semibold text-foreground">运行 a1b2c3d4</span>
        <span className="rounded-md border border-border px-1.5 py-0.5 text-(length:--text-micro) capitalize text-muted-foreground">
          {denial ? "失败" : "成功"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 font-mono text-(length:--text-micro) text-muted-foreground">
        <span className="rounded bg-muted px-1.5 py-0.5 text-(length:--text-nano) font-medium uppercase tracking-wide">
          本地代码x
        </span>
        <span>anthropic/claude-opus-4-8</span>
      </div>
      {onBehalfOf ? (
        <div className="text-xs text-muted-foreground">
          代表 <span className="text-foreground">{onBehalfOf}</span>
        </div>
      ) : null}
      {denial}
    </div>
  );
}

export function ResponsibleUserDenialUxLab() {
  return (
    <div className="min-h-screen bg-muted/20 p-6">
      <div className="mx-auto max-w-5xl space-y-6">
        <header>
          <div className="text-(length:--text-micro) font-semibold uppercase tracking-(--tracking-caps) text-muted-foreground">
            PAP-12462 · P7
          </div>
          <h1 className="mt-1 text-xl font-semibold text-foreground">
            运行“ 代表” 浏览 + 拒绝副本
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            两次运行的表面和四个否认相关的状态之前/之后。
          </p>
        </header>

        <LabSection
          title="1 运行身份——“代表{用户}”"
          description="一个为人类执行的人现在这个问题上的用户运行分类账和运行细节头。"
        >
          <BeforeAfter label="在——运行分类账之前">
            <RunLedgerRow />
          </BeforeAfter>
          <BeforeAfter label="之后——运行分类账">
            <RunLedgerRow onBehalfOf="Ada Lovelace" />
          </BeforeAfter>
          <BeforeAfter label="之前——详细运行">
            <RunDetailHeader />
          </BeforeAfter>
          <BeforeAfter label="之后——运行细节">
            <RunDetailHeader onBehalfOf="Ada Lovelace" />
          </BeforeAfter>
        </LabSection>

        <LabSection
          title="2 否认状态——未授权负责任的用户"
          description="员工被允许，但运行的用户没有。 区别于普通员工 - 缺少许可的失败。"
        >
          <BeforeAfter label="前 —— 通用失败文本">
            <div className="text-xs">
              <span className="text-red-600 dark:text-red-400">
                禁止:不允许采取行动
              </span>
              <span className="ml-1 text-muted-foreground">(RESPONSIBLE_USER_UNAUTHORIZED)</span>
            </div>
          </BeforeAfter>
          <BeforeAfter label="事后——可起诉的拒绝副本">
            <ResponsibleUserDenialNotice
              code="RESPONSIBLE_USER_UNAUTHORIZED"
              userName="Ada Lovelace"
            />
          </BeforeAfter>
        </LabSection>

        <LabSection
          title="3) 否认状态——员工没有许可证(未改变)"
          description="A denial that is NOT a responsible-user code keeps the existing generic error copy — no responsible-user notice."
        >
          <BeforeAfter label="员工 - 缺少 - 许可失败">
            <div className="text-xs">
              <span className="text-red-600 dark:text-red-400">
                禁止:不允许员工实施这一行为
              </span>
              <span className="ml-1 text-muted-foreground">(拒绝_缺席_会员资格).</span>
            </div>
          </BeforeAfter>
          <BeforeAfter label="未发出负责任的用户通知">
            <div className="text-xs text-muted-foreground">
              不负责任的用户代码故意不发出负责任的用户拒绝通知。
            </div>
          </BeforeAfter>
        </LabSection>

        <LabSection
          title="4 否认状态——无法使用负责任的用户"
          description="此运行动作的用户已被删除或关闭。 引导员工以标记被封锁的工作。"
        >
          <BeforeAfter label="前 —— 通用失败文本">
            <div className="text-xs">
              <span className="text-red-600 dark:text-red-400">
                禁止: 无法使用负责任的用户
              </span>
              <span className="ml-1 text-muted-foreground">(RESPONSIBLE_USER_UNAVAILABLE)</span>
            </div>
          </BeforeAfter>
          <BeforeAfter label="事后——可起诉的拒绝副本">
            <ResponsibleUserDenialNotice
              code="RESPONSIBLE_USER_UNAVAILABLE"
              userName="Grace Hopper"
            />
          </BeforeAfter>
        </LabSection>

        <LabSection
          title="内文——在运行失败的分类账行内拒绝"
          description="通知在问题时间线上排行内的内容如何。"
        >
          <BeforeAfter label="未经授权">
            <RunLedgerRow
              onBehalfOf="Ada Lovelace"
              denial={
                <ResponsibleUserDenialNotice
                  code="RESPONSIBLE_USER_UNAUTHORIZED"
                  userName="Ada Lovelace"
                />
              }
            />
          </BeforeAfter>
          <BeforeAfter label="无法获取">
            <RunLedgerRow
              onBehalfOf="Grace Hopper"
              denial={
                <ResponsibleUserDenialNotice
                  code="RESPONSIBLE_USER_UNAVAILABLE"
                  userName="Grace Hopper"
                />
              }
            />
          </BeforeAfter>
        </LabSection>

        <p className={cn("text-center text-(length:--text-micro) text-muted-foreground")}>
          复制来源于共享 <code>describeResponsibleUserDenial</code> 合同。
        </p>
      </div>
    </div>
  );
}
