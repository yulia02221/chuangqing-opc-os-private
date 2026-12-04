import { useId, useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Inbox, Loader2 } from "lucide-react";
import type {
  CompanySecretProviderConfig,
  SecretProposalStatus,
  SecretProposalView,
} from "@paperclipai/shared";
import { AgentAvatar } from "@/components/AgentAvatar";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { secretsApi } from "../../api/secrets";
import { queryKeys } from "../../lib/queryKeys";
import { deliveryModeForConfigPath } from "../../lib/secret-delivery";
import { cn, relativeTime } from "../../lib/utils";
import { EmptyState } from "../../components/EmptyState";
import {
  FingerprintChip,
  ProposalJustification,
  bindingEnvKey,
  bindingSecretLabel,
  useProposalDecision,
} from "./proposal-review";

const DECIDED_STATUSES = ["approved", "rejected", "expired"] as const satisfies readonly SecretProposalStatus[];
const DECIDED_LIMIT = 10;

/** ISO expiry → "Expires in 12d" / "Expires in 5h" / "Expired". */
function expiryLabel(expiresAt: string): { text: string; urgent: boolean } | null {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  if (ms <= 0) return { text: "已过期", urgent: true };
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return { text: `${hours} 小时后过期`, urgent: true };
  const days = Math.floor(hours / 24);
  return { text: `${days} 天后过期`, urgent: days <= 2 };
}

/** Trim a typed secret name and drop stray leading/trailing slashes. */
function normalizeSecretName(value: string): string {
  return value.trim().replace(/^\/+|\/+$/g, "");
}

/** "<Agent> wants to save a new secret, <Name>" and its access equivalents. */
function RequestSentence({ proposal }: { proposal: SecretProposalView }) {
  const proposer = <span className="font-medium">{proposal.proposedBy.name}</span>;
  if (proposal.kind === "secret") {
    return (
      <>
        {proposer} 想保存新密钥{" "}
        <span className="break-all font-medium">{proposal.proposedName ?? "unnamed"}</span>
      </>
    );
  }
  const secret = <span className="break-all font-medium">{bindingSecretLabel(proposal).name}</span>;
  if (proposal.target && proposal.target.id !== proposal.proposedBy.id) {
    return (
      <>
        {proposer} 希望 <span className="font-medium">{proposal.target.name}</span> 使用 {secret}
      </>
    );
  }
  return (
    <>
      {proposer} 想使用 {secret}
    </>
  );
}

/** One line saying how an approved secret would reach the agent. */
function DeliveryLine({ proposal }: { proposal: SecretProposalView }) {
  const mode = deliveryModeForConfigPath(proposal.configPath);
  const alias = bindingEnvKey(proposal);
  const code = <code className="font-mono text-foreground">{alias}</code>;
  const agent = proposal.target?.name ?? "该员工";
  return (
    <p className="text-xs text-muted-foreground">
      {mode === "env" ? (
        <>该值将在 {agent}的运行中作为环境变量提供，变量名为 {code}.</>
      ) : mode === "api" ? (
        <>{agent} 可在运行期间按以下名称请求该值： {code}。此值不会写入环境变量。</>
      ) : (
        <>该值将通过 {agent}的设置提供。</>
      )}{" "}
      此次授权以你的权限为准。
    </p>
  );
}

function PendingProposal({
  proposal,
  companyId,
  vaults,
  readAs,
}: {
  proposal: SecretProposalView;
  companyId: string;
  /** Vaults a new secret can be stored in. */
  vaults: CompanySecretProviderConfig[];
  /** Environment variable names that pending access requests would expose this new secret as. */
  readAs: string[];
}) {
  const fieldId = useId();
  const isSecret = proposal.kind === "secret";
  const canDecide = proposal.viewerCanApprove;
  const defaultVaultId = vaults.find((vault) => vault.isDefault)?.id ?? "";

  const [name, setName] = useState(proposal.proposedName ?? "");
  const [description, setDescription] = useState(proposal.proposedDescription ?? "");
  const [editingDescription, setEditingDescription] = useState(Boolean(proposal.proposedDescription));
  // "" stores the secret in the default vault.
  const [vaultId, setVaultId] = useState(defaultVaultId);
  // Access to a secret that is itself still waiting can only be approved together with it.
  const needsSecret = Boolean(proposal.secretProposalId);
  const [alsoSaveSecret, setAlsoSaveSecret] = useState(needsSecret);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");

  const decision = useProposalDecision(companyId);
  const expiry = expiryLabel(proposal.expiresAt);
  const secretName = normalizeSecretName(name);
  const secretLabel = bindingSecretLabel(proposal).name;

  const approve = () => {
    decision.clearError();
    if (isSecret) {
      decision.approve(proposal, {
        overrides: {
          name: secretName,
          description: description.trim() || null,
          providerConfigId: vaultId || null,
        },
      });
      return;
    }
    decision.approve(proposal, { cascade: alsoSaveSecret || undefined });
  };

  return (
    <li className="flex flex-col gap-3 px-3 py-4" data-testid={`proposal-${proposal.id}`}>
      <div className="flex items-start gap-3">
        <AgentAvatar agent={proposal.proposedBy} size={32} />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-sm">
            <RequestSentence proposal={proposal} />
          </p>
          <p className="text-xs text-muted-foreground">
            {proposal.originIssue ? (
              <>
                工作任务：{" "}
                <Link
                  to={`/issues/${proposal.originIssue.key}`}
                  className="hover:text-foreground hover:underline"
                >
                  “{proposal.originIssue.title}”
                </Link>
                {" · "}
              </>
            ) : null}
            {relativeTime(proposal.createdAt)}
            {expiry ? (
              <>
                {" · "}
                <span className={cn(expiry.urgent && "font-medium text-foreground")}>{expiry.text}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      <ProposalJustification variant="quote" justification={proposal.justification} />

      {isSecret ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label
              htmlFor={`${fieldId}-name`}
              className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm font-medium"
            >
              姓名
              <Input
                id={`${fieldId}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={!canDecide || decision.isBusy}
                aria-invalid={!secretName}
                className="font-mono"
              />
            </label>
            {vaults.length + (defaultVaultId ? 0 : 1) > 1 ? (
              <label
                htmlFor={`${fieldId}-vault`}
                className="flex flex-col gap-1.5 text-sm font-medium"
              >
                保存位置
                <NativeSelect
                  id={`${fieldId}-vault`}
                  value={vaultId}
                  onChange={(event) => setVaultId(event.target.value)}
                  disabled={!canDecide || decision.isBusy}
                  className="font-normal"
                >
                  {defaultVaultId ? null : <option value="">Paperclip</option>}
                  {vaults.map((vault) => (
                    <option key={vault.id} value={vault.id}>
                      {vault.displayName}
                    </option>
                  ))}
                </NativeSelect>
              </label>
            ) : null}
          </div>

          {editingDescription ? (
            <label
              htmlFor={`${fieldId}-description`}
              className="flex flex-col gap-1.5 text-sm font-medium"
            >
              简介
              <Input
                id={`${fieldId}-description`}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                disabled={!canDecide || decision.isBusy}
                placeholder="可选"
                className="font-normal"
              />
            </label>
          ) : canDecide ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto self-start p-0 text-xs text-muted-foreground"
              onClick={() => setEditingDescription(true)}
            >
              添加说明
            </Button>
          ) : null}

          <p className="text-xs text-muted-foreground">
            {readAs.length > 0 ? (
              <>
                获得授权的员工将通过此名称读取：{" "}
                {readAs.map((key, index) => (
                  <span key={key}>
                    {index > 0 ? ", " : null}
                    <code className="font-mono text-foreground">{key}</code>
                  </span>
                ))}
                .{" "}
              </>
            ) : null}
            该值保持隐藏并按员工记录的原样保存。可通过以下指纹与员工核对：{" "}
            <FingerprintChip
              fingerprint={proposal.valueFingerprintSha256}
              length={proposal.valueLength}
              className="align-middle text-foreground"
            />
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <DeliveryLine proposal={proposal} />
          {needsSecret ? (
            <label className="flex items-start gap-2 text-xs text-muted-foreground">
              <Checkbox
                checked={alsoSaveSecret}
                onCheckedChange={(checked) => setAlsoSaveSecret(checked === true)}
                disabled={!canDecide || decision.isBusy}
                aria-label="同时保存新密钥"
              />
              <span>
                <span className="font-medium text-foreground">{secretLabel}</span> 是尚未保存的新密钥。请在本次审批中保存它，随后才可批准访问。
              </span>
            </label>
          ) : null}
        </div>
      )}

      {decision.error ? (
        <p className="text-xs text-destructive" role="alert">
          {decision.error}
        </p>
      ) : null}

      {!canDecide ? (
        <p className="text-sm text-muted-foreground">
          {isSecret
            ? "仅组织管理员可以批准或拒绝此项。"
            : `只有能够更改${proposal.target?.name ?? "该员工"}设置的人可以批准或拒绝此项。`}
        </p>
      ) : rejecting ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!reason.trim()) return;
            decision.clearError();
            decision.reject(proposal, reason);
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="拒绝理由"
              autoFocus
              required
              className="min-w-48 flex-1"
              placeholder="向员工说明原因"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              disabled={decision.isBusy}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={decision.isBusy}
              onClick={() => {
                setRejecting(false);
                setReason("");
                decision.clearError();
              }}
            >
              取消
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={decision.isBusy || !reason.trim()}
            >
              {decision.rejecting ? "正在拒绝…" : "拒绝"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            请填写理由，它将发送给 {proposal.proposedBy.name}.
            {isSecret ? "使用此密钥的申请也会被拒绝。" : null}
          </p>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            disabled={decision.isBusy}
            onClick={() => {
              decision.clearError();
              setRejecting(true);
            }}
          >
            拒绝
          </Button>
          <Button size="sm" disabled={decision.isBusy || (isSecret && !secretName)} onClick={approve}>
            {decision.approving
              ? "正在批准…"
              : isSecret
                ? "批准并保存密钥"
                : alsoSaveSecret
                  ? "批准访问并保存密钥"
                  : "批准访问"}
          </Button>
        </div>
      )}
    </li>
  );
}

function decidedLabel(proposal: SecretProposalView): string {
  const outcome =
    proposal.status === "approved" ? "已批准" : proposal.status === "rejected" ? "已拒绝" : "已过期";
  const at = proposal.resolvedAt ?? proposal.createdAt;
  return `${outcome} · ${relativeTime(at)}`;
}

export function ProposalsTab({
  companyId,
  providerConfigs,
}: {
  companyId: string;
  providerConfigs: CompanySecretProviderConfig[];
}) {
  const proposalsQuery = useQuery({
    queryKey: queryKeys.secrets.proposals(companyId, "pending"),
    queryFn: () => secretsApi.listProposals(companyId, "pending"),
    enabled: Boolean(companyId),
  });
  const decidedQueries = useQueries({
    queries: DECIDED_STATUSES.map((status) => ({
      queryKey: [...queryKeys.secrets.proposals(companyId, status), "recent"] as const,
      // Ordered by decision time on the server, so the newest decisions are
      // in the page even when the request itself is old.
      queryFn: () => secretsApi.listProposals(companyId, status, { order: "resolved", limit: DECIDED_LIMIT }),
      enabled: Boolean(companyId),
    })),
  });

  const proposalsView = useQueryView(proposalsQuery);
  const proposals = proposalsQuery.data ?? EMPTY_PROPOSALS;

  // New secrets first, then access — an approver usually saves the secret
  // before (or alongside) the access requests that depend on it.
  const pending = useMemo(
    () =>
      [...proposals].sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === "secret" ? -1 : 1;
        return a.createdAt.localeCompare(b.createdAt);
      }),
    [proposals],
  );

  const decidedLoading = decidedQueries.some((query) => query.isPending);
  const decidedFailed = decidedQueries.some((query) => query.isError);
  const decided = decidedQueries
    .flatMap((query, index) =>
      (query.data ?? []).filter((row) => row.status === DECIDED_STATUSES[index]),
    )
    .sort((a, b) => (b.resolvedAt ?? b.createdAt).localeCompare(a.resolvedAt ?? a.createdAt))
    .slice(0, DECIDED_LIMIT);

  // A new secret can only be stored in an encrypted vault Paperclip manages.
  const vaults = useMemo(
    () =>
      providerConfigs.filter(
        (config) => config.provider === "local_encrypted" && config.status !== "disabled",
      ),
    [providerConfigs],
  );

  if (proposalsView.kind === "error") {
    return (
      <div className="py-4">
        <QueryErrorState
          error={proposalsQuery.error}
          action="加载请求"
          onRetry={proposalsView.retry}
          retrying={proposalsView.isFetching}
        />
      </div>
    );
  }

  if (
    proposalsQuery.isPending ||
    proposalsView.kind === "reconnecting" ||
    (pending.length === 0 && decidedLoading)
  ) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> 正在加载请求…
      </div>
    );
  }

  if (pending.length === 0 && decided.length === 0 && !decidedFailed) {
    return (
      <EmptyState placement="upper"
        icon={Inbox}
        title="没有待审核内容"
        message="员工请求保存或使用密钥时，申请将显示在这里。"
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section aria-label="等待决策" className="flex flex-col gap-2">
        <p className="max-w-xl text-sm text-muted-foreground">
          员工在保存密钥或使用无权访问的密钥前，会先在此申请。批准后更改才会生效。
        </p>
        {pending.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">
            {pending.map((proposal) => (
              <PendingProposal
                key={proposal.id}
                proposal={proposal}
                companyId={companyId}
                vaults={vaults}
                readAs={
                  proposal.kind === "secret"
                    ? [
                        ...new Set(
                          pending
                            .filter(
                              (other) =>
                                other.secretProposalId === proposal.id &&
                                deliveryModeForConfigPath(other.configPath) === "env",
                            )
                            .map(bindingEnvKey)
                            .filter(Boolean),
                        ),
                      ]
                    : EMPTY_KEYS
                }
              />
            ))}
          </ul>
        ) : (
          <p className="border-y border-border px-3 py-4 text-sm text-muted-foreground">
            已处理完毕，目前没有待审核请求。
          </p>
        )}
      </section>

      {decided.length > 0 || decidedFailed ? (
        <section aria-label="近期决策" className="flex flex-col gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">近期决策</h2>
          {decided.length > 0 ? (
            <ul className="divide-y divide-border border-y border-border">
              {decided.map((proposal) => (
                <li
                  key={proposal.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2.5 text-sm"
                >
                  <span className="min-w-0 text-muted-foreground">
                    <RequestSentence proposal={proposal} />
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {decidedLabel(proposal)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {decidedFailed ? (
            <p className="text-xs text-muted-foreground">
              部分早期决策加载失败。请刷新页面重试。
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

const EMPTY_PROPOSALS: SecretProposalView[] = [];
const EMPTY_KEYS: string[] = [];
