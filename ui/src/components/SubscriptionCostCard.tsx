import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { SUBSCRIPTION_CURRENCIES, centsToUsd, usdToCents, type SubscriptionAccountReport, type SubscriptionCostReport, type SubscriptionUsage } from "@paperclipai/shared";
import { subscriptionsApi } from "../api/subscriptions";
import { cn, formatCents, formatDateTime, formatTokens, providerDisplayName } from "../lib/utils";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import { Card } from "./ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";

export function subscriptionMoney(cents: string, currency: string) {
  return currency === "USD" ? formatCents(Number(cents))
    : new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "code" }).format(Number(cents) / 100);
}

export function SubscriptionTokenUsage({ usage }: { usage: SubscriptionUsage }) {
  return <span className="font-mono text-xs text-muted-foreground">
    输入 {formatTokens(usage.inputTokens + usage.cachedInputTokens)} · 输出 {formatTokens(usage.outputTokens)}
    {usage.cachedInputTokens > 0 && <span className="block">{formatTokens(usage.cachedInputTokens)} 已缓存输入</span>}
  </span>;
}

function SubscriptionEditor({ account, accounts, companyId, onDone }: {
  account: SubscriptionAccountReport; accounts: SubscriptionAccountReport[]; companyId: string; onDone: () => void;
}) {
  const [plan, setPlan] = useState(account.price.plan);
  const [amount, setAmount] = useState(account.price.amountCents == null ? "" : centsToUsd(account.price.amountCents).replace(/\.?0+$/, ""));
  const [currency, setCurrency] = useState(account.price.currency);
  const [cadence, setCadence] = useState(account.price.cadence);
  const [status, setStatus] = useState(account.price.status);
  const [targetId, setTargetId] = useState("");
  const save = useMutation({ mutationFn: () => subscriptionsApi.update(companyId, account.id, {
    expectedRevision: account.price.revision, plan, amountCents: amount.trim() ? usdToCents(amount.trim()) : null,
    currency: currency as typeof SUBSCRIPTION_CURRENCIES[number], cadence, status,
  }), onSuccess: onDone });
  const link = useMutation({ mutationFn: () => subscriptionsApi.link(companyId, account.id, targetId, account.price.revision,
    accounts.find(row => row.id === targetId)!.price.revision), onSuccess: onDone });
  const targets = accounts.filter(row => row.id !== account.id && row.provider === account.provider && row.canEdit);
  const busy = save.isPending || link.isPending;
  const selectClass = "h-9 rounded-md border border-input bg-background px-3 text-sm";
  return <div className="space-y-5">
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <div className="space-y-2"><Label htmlFor="subscription-plan">套餐</Label><Input id="subscription-plan" value={plan} onChange={event => setPlan(event.target.value)} required maxLength={100} /></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="subscription-price">每个计费周期的价格</Label><Input id="subscription-price" type="number" min="0" step="any" value={amount} placeholder="未知" onChange={event => setAmount(event.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="subscription-currency">货币</Label><select id="subscription-currency" className={selectClass} value={currency} onChange={event => setCurrency(event.target.value)}>{SUBSCRIPTION_CURRENCIES.map(code => <option key={code}>{code}</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor="subscription-cadence">计费周期</Label><select id="subscription-cadence" className={selectClass} value={cadence} onChange={event => setCadence(event.target.value as typeof cadence)}><option value="month">每月</option><option value="year">每年</option></select></div>
        <div className="space-y-2"><Label htmlFor="subscription-status">统计状态</Label><select id="subscription-status" className={selectClass} value={status} onChange={event => setStatus(event.target.value as typeof status)}><option value="active">已启用</option><option value="ended">订阅结束</option><option value="excluded">不计入此组织</option></select></div>
      </div>
      <p className="text-xs text-muted-foreground">请输入单个账户或席位的完整价格。年费按 12 个月分摊，修改从现在生效。停止统计后，服务商处的订阅仍然有效。</p>
      {save.error && <p role="alert" className="text-sm text-destructive">无法保存价格。请检查金额；如账户已被其他人更新，请重新打开后再试。</p>}
      <div className="flex items-center justify-between"><Button type="button" variant="ghost" disabled={busy} onClick={onDone}>取消</Button><Button type="submit" disabled={busy}>{save.isPending ? "正在保存…" : "保存价格"}</Button></div>
    </form>
    {targets.length > 0 && <div className="space-y-2 border-t border-border pt-4">
      <Label htmlFor="subscription-link">与其他账户共用订阅？</Label>
      <select id="subscription-link" className={cn(selectClass, ANALYTICS_MASK_CLASS)} value={targetId} onChange={event => setTargetId(event.target.value)}><option value="">选择账户</option>{targets.map(row => <option key={row.id} value={row.id}>{row.name} · {row.price.plan}</option>)}</select>
      <p className="text-xs text-muted-foreground">关联后，用量合并统计，按所选账户的价格计费一次。仅关联共用同一订阅或付费席位的账户。</p>
      {link.error && <p role="alert" className="text-sm text-destructive">未能关联账户，请重新打开账户详情后重试。</p>}
      <Button type="button" variant="outline" disabled={!targetId || busy} onClick={() => link.mutate()}>关联账户</Button>
    </div>}
  </div>;
}

export function SubscriptionCostCard({ companyId, report, error, onChanged }: {
  companyId: string; report?: SubscriptionCostReport; error?: unknown; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<SubscriptionAccountReport | null>(null);
  const closeEditor = () => { setEditing(null); onChanged(); };
  const known = report?.monthlyTotals.length;
  const estimatedCount = report?.monthlyTotals.reduce((sum, total) => sum + total.estimatedCount, 0) ?? 0;
  return <>
    <Card className="block p-4">
      <div className="text-(length:--text-micro) uppercase tracking-(--tracking-eyebrow) text-muted-foreground">订阅</div>
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">
        {known ? report!.monthlyTotals.map(total => <div key={total.currency}>{subscriptionMoney(total.amountCents, total.currency)}<span className="text-sm font-normal">/月</span></div>) : report && report.activeCount === 0 && report.accounts.length > 0 ? "$0.00/月" : "—"}
      </div>
      <div className="mt-1 space-y-1 text-xs text-muted-foreground">
        {report ? <>
          {estimatedCount > 0 && <div><Badge variant="outline" className="font-normal text-muted-foreground">{estimatedCount < report.activeCount - report.unknownPriceCount ? "部分估计" : "估算金额"}</Badge></div>}
          {report.unknownPriceCount > 0 && !!known && <div>已知月费小计</div>}
          <div>{report.accounts.length === 0 ? "暂无可查看的订阅" : <>{report.activeCount} 项有效订阅{report.unknownPriceCount > 0 && ` · ${report.unknownPriceCount} 项价格未知`}</>}</div>
          {report.accounts.length > 0 && <div>按月统计你可见的账户费用</div>}
          {report.unidentifiedAccountCount > 0 && <div>{report.unidentifiedAccountCount} 个账户身份待确认</div>}
          <SubscriptionTokenUsage usage={report.subscription} />
        </> : error ? <div>无法获取订阅数据。</div> : <div>正在加载订阅…</div>}
        {report && error ? <div>显示上次加载的订阅数据。</div> : null}
      </div>
      <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setOpen(true)} disabled={!report}>查看详情</Button>
    </Card>
    <Dialog open={open} onOpenChange={value => { setOpen(value); if (!value) setEditing(null); }}>
      <DialogContent className="max-h-(--sz-80vh) overflow-y-auto sm:max-w-3xl">
        <DialogHeader><DialogTitle>{editing ? "订阅价格" : "订阅"}</DialogTitle><DialogDescription>显示你可见账户的当前月费。词元总量仅统计所选时段内的组织用量。</DialogDescription></DialogHeader>
        {editing ? <SubscriptionEditor key={editing.id} companyId={companyId} account={editing} accounts={report?.accounts ?? []} onDone={closeEditor} /> : <div className="space-y-4">
          {report?.accounts.length === 0 && <p className="text-sm text-muted-foreground">您尚未看到订阅。 连接一个 AI 账户或运行一个员工并连接订阅。</p>}
          {report?.accounts.map(account => <div key={account.id} className="space-y-2 border-b border-border pb-4 last:border-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className={ANALYTICS_MASK_CLASS}><div className="font-medium">{account.name}</div><div className="text-xs text-muted-foreground">{account.shared ? "共享" : account.ownerName ?? (account.ownerUserId ? "账户拥有者" : "个人账户")} · {providerDisplayName(account.provider)} · {account.price.plan}</div></div>
              <div className="text-right"><div className="font-mono">{account.price.status !== "active" ? account.price.status === "ended" ? "结束" : "不包括" : account.price.monthlyCents == null ? "价格不详" : `${subscriptionMoney(account.price.monthlyCents, account.price.currency)}/月`}</div><div className="text-xs text-muted-foreground">{account.price.source === "catalog" ? "税前估算" : account.price.source === "user" ? "用户已提供" : ""}{account.price.cadence === "year" ? " · 年费按 12 个月分摊" : ""}</div></div>
            </div>
            <SubscriptionTokenUsage usage={account.usage} />
            {Number(account.usage.costCents) > 0 && <div className="text-xs text-muted-foreground">{formatCents(Number(account.usage.costCents))} 为所选期间的实际使用费，单独于订阅费统计。</div>}
            {account.agents.length > 0 && <div className="text-xs text-muted-foreground">使用员工：{account.agents.map(agent => agent.name).join(", ")}</div>}
            {!account.identityVerified && <p className="text-xs text-muted-foreground">账户身份尚未确认。如多个连接共用同一订阅，请关联合并。</p>}
            {account.observedAt && <div className="text-xs text-muted-foreground">套餐核查时间：{formatDateTime(account.observedAt)}{account.refreshStatus === "unavailable" ? " · 最近一次核查未成功" : ""}</div>}
            {account.refreshStatus === "unavailable" && !account.observedAt && <p className="text-xs text-muted-foreground">服务商未提供套餐详情，可手动填写价格。</p>}
            {account.canEdit && <div><Button variant="outline" size="sm" onClick={() => setEditing(account)}>编辑价格</Button></div>}
          </div>)}
          {!!report?.unattributedSubscription.eventCount && <p className="text-xs text-muted-foreground">部分订阅用量未记录账户，已计入订阅词元总量。</p>}
          <p className="text-xs text-muted-foreground">月费覆盖整个账户，包括工作台以外的使用。月费、实际使用费和员工预算分别统计，不同币种分开计算。</p>
        </div>}
      </DialogContent>
    </Dialog>
  </>;
}
