import type { ReactElement, ReactNode } from "react";
import { Loader2, ShieldCheck, Terminal, TriangleAlert } from "lucide-react";
import { BOOTSTRAP_FALLBACK_COMMAND } from "@/bootstrapSetup";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type LabFixtureKey =
  | "signed-out-private"
  | "signed-in-private"
  | "claiming"
  | "claim-error"
  | "claim-success"
  | "public-invite-only";

const FIXTURE_LABELS: Record<LabFixtureKey, string> = {
  "signed-out-private": "1 · authenticated/private — signed out (browser claim available)",
  "signed-in-private": "2 · authenticated/private — signed in (claim CTA primary)",
  claiming: "3 · authenticated/private — claim in flight",
  "claim-error": "4 · authenticated/private — claim error (e.g. 409 already claimed)",
  "claim-success": "5 · authenticated/private — claim succeeded, redirect pending",
  "public-invite-only": "6 · authenticated/public — invite-only (no browser claim)",
};

const FIXTURE_ORDER: LabFixtureKey[] = [
  "signed-out-private",
  "signed-in-private",
  "claiming",
  "claim-error",
  "claim-success",
  "public-invite-only",
];

function CliFallback({ hasActiveInvite }: { hasActiveInvite: boolean }) {
  return (
    <div className="mt-6 border-t border-border pt-5">
      <div className="flex items-center gap-2 text-sm font-medium">
        <Terminal className="size-4 text-muted-foreground" aria-hidden />
        <span>更喜欢从主机完成设置？</span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {hasActiveInvite
          ? "靴子陷阱邀请已经激活。请检查您的第一个“ admin ” URL 的 paperclip 启动日志，或者在主机上运行此命令以旋转它："
          : "在运行 Paperclip 的主机上运行此命令，以打印第一次 QQadmin请 URL :"}
      </p>
      <pre className="mt-3 overflow-x-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-xs">
{BOOTSTRAP_FALLBACK_COMMAND}
      </pre>
    </div>
  );
}

function StateChrome({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-xl py-10">
      <Card className="block p-6">{children}</Card>
    </div>
  );
}

function SignedOutPrivate() {
  return (
    <StateChrome>
      <h1 className="text-xl font-semibold">完成工作台设置</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        还没有管理者声称存在此实例。在您的 Paperclip 账户上签名或创建该账户来成为浏览器的第一个管理者。
      </p>
      <div className="mt-5">
        <Button asChild>
          <a href="/auth?next=/">在/ 创建账户中签名</a>
        </Button>
      </div>
      <CliFallback hasActiveInvite={false} />
    </StateChrome>
  );
}

function SignedInPrivate() {
  return (
    <StateChrome>
      <h1 className="text-xl font-semibold">完成工作台设置</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        还没有一位行政官要求这个案例，现在要求它成为第一个行政官并开始上岗。
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button>请求这个案例</Button>
        <span className="text-sm text-muted-foreground">
          签署日期： <span className="font-medium text-foreground">Jane@appliance. 当地</span>
        </span>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        记错账了？{" "}
        <a href="/auth?next=/" className="underline underline-offset-2">
          切换账户
        </a>
        .
      </p>
      <CliFallback hasActiveInvite={false} />
    </StateChrome>
  );
}

function ClaimingPrivate() {
  return (
    <StateChrome>
      <h1 className="text-xl font-semibold">完成工作台设置</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        还没有一位行政官要求这个案例，现在要求它成为第一个行政官并开始上岗。
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button disabled>
          <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
          声称…
        </Button>
        <span className="text-sm text-muted-foreground">
          签署日期： <span className="font-medium text-foreground">Jane@appliance. 当地</span>
        </span>
      </div>
      <CliFallback hasActiveInvite={false} />
    </StateChrome>
  );
}

function ClaimErrorPrivate() {
  return (
    <StateChrome>
      <h1 className="text-xl font-semibold">完成工作台设置</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        还没有一位行政官要求这个案例，现在要求它成为第一个行政官并开始上岗。
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button>请求这个案例</Button>
        <span className="text-sm text-muted-foreground">
          签署日期： <span className="font-medium text-foreground">Jane@appliance. 当地</span>
        </span>
      </div>
      <div
        role="alert"
        className="mt-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
      >
        <TriangleAlert className="mt-0.5 size-4 flex-shrink-0" aria-hidden />
        <div>
          <p className="font-medium">其他人已经声称这个案件。</p>
          <p className="mt-1 text-destructive/90">
            刷新以登录，或请现有管理员邀请您从{" "}
            <span className="font-mono">设置 − 访问</span>.
          </p>
        </div>
      </div>
      <CliFallback hasActiveInvite={false} />
    </StateChrome>
  );
}

function ClaimSuccess() {
  return (
    <StateChrome>
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex size-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="size-5" aria-hidden />
        </div>
        <div>
          <h1 className="text-xl font-semibold">You&amp;rsquo; 管理实例</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            设置完成。 带您初始设置创建您的第一个组织&amp; hellip;
          </p>
        </div>
      </div>
      <div className="mt-5 flex items-center gap-3">
        <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
        <span className="text-sm text-muted-foreground">重定向&amp; hellip; 中</span>
      </div>
      <div className="mt-5">
        <Button asChild variant="outline">
          <a href="/">继续使用仪表板</a>
        </Button>
      </div>
    </StateChrome>
  );
}

function PublicInviteOnly() {
  return (
    <StateChrome>
      <h1 className="text-xl font-semibold">工作台正在等待首位管理员完成设置</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        此实例只以邀请方式运行。 操作员必须生成一个第一次邀请主机的 URL。一旦您有链接，请从此浏览器打开它以完成设置。
      </p>
      <CliFallback hasActiveInvite />
      <p className="mt-4 text-xs text-muted-foreground">
        基于浏览器的主张在公共模式中被故意禁用，所以网络上的任何人can&amp;rsquo;t 都会自我宣传。
      </p>
    </StateChrome>
  );
}

const FIXTURE_BODIES: Record<LabFixtureKey, ReactElement> = {
  "signed-out-private": <SignedOutPrivate />,
  "signed-in-private": <SignedInPrivate />,
  claiming: <ClaimingPrivate />,
  "claim-error": <ClaimErrorPrivate />,
  "claim-success": <ClaimSuccess />,
  "public-invite-only": <PublicInviteOnly />,
};

export function BootstrapSetupUxLab() {
  return (
    <div className="bg-background min-h-screen pb-16">
      <header className="border-b border-border bg-muted/20">
        <div className="mx-auto max-w-3xl px-6 py-6">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">UX 实验室</p>
          <h1 className="mt-1 text-2xl font-semibold">启动陷阱设置状态</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            用于靴子拖曳的屏幕的固定器 <span className="font-mono">云获取</span>. Used
            as the UX spec for{" "}
            <a className="underline underline-offset-2" href="/PAP/issues/PAP-10113">
              PAP-10113
            </a>{" "}
            以及《公约》实施情况参考文献{" "}
            <a className="underline underline-offset-2" href="/PAP/issues/PAP-10114">
              PAP-10114
            </a>
            . The browser claim CTA only appears when{" "}
            <span className="font-mono">部署模式&amp; quot; 认证&amp; quot;</span> 财务报告和已审计财务报表{" "}
            <span className="font-mono">显示&amp; quot; 私密&amp; quot;</span>.
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-12 px-6 pt-10">
        {FIXTURE_ORDER.map((key) => (
          <section key={key} aria-labelledby={`lab-${key}`}>
            <h2
              id={`lab-${key}`}
              className="mb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground"
            >
              {FIXTURE_LABELS[key]}
            </h2>
            <div className="rounded-lg border border-dashed border-border/70 bg-muted/10 p-2">
              {FIXTURE_BODIES[key]}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
