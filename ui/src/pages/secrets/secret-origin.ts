import type { LucideIcon } from "lucide-react";
import { Activity, Bot, MessageSquare, Plug, Repeat } from "lucide-react";

/**
 * Where a secret came from, inferred from the naming conventions of the
 * server modules that create secrets on a person's behalf:
 * connection credentials (`tool_app.*`, `tool_oauth.*`, `slack_manager.*`),
 * chat channels (`chat.<platform>.*`), model sign-ins (`ai_*` / `ai-*`),
 * routine webhooks (`routine-<id>-*`) and the observability exporter
 * (`agent-observability.*`). Secrets do not record their origin yet, so this
 * is a presentation-only grouping: it never gates an action.
 */
export type SecretOrigin = "team" | "connections" | "chat" | "models" | "routines" | "observability";

export interface SecretOriginGroup {
  id: Exclude<SecretOrigin, "team">;
  label: string;
  detail: string;
  icon: LucideIcon;
}

export const SECRET_ORIGIN_GROUPS: SecretOriginGroup[] = [
  { id: "models", label: "模型登录", detail: "员工运行模型所用的账户和密钥", icon: Bot },
  { id: "connections", label: "服务连接", detail: "已连接应用的令牌", icon: Plug },
  { id: "chat", label: "聊天渠道", detail: "员工回复所用聊天应用的凭据", icon: MessageSquare },
  { id: "routines", label: "例行任务 Webhook", detail: "触发例行任务的签名密钥", icon: Repeat },
  { id: "observability", label: "员工运行监测", detail: "追踪数据导出器的请求头", icon: Activity },
];

const UUID = "[0-9a-f]{8}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{4}[-_][0-9a-f]{12}";
const MODEL_KEY = new RegExp(`^ai[-_]${UUID}$`, "i");
const ROUTINE_NAME = new RegExp(`^routine-${UUID}-[0-9a-f]+$`, "i");

export function classifySecretOrigin(input: { key: string; name: string }): SecretOrigin {
  const key = input.key.toLowerCase();
  const name = input.name.toLowerCase();
  if (key.startsWith("tool_app.") || key.startsWith("tool_oauth.") || key.startsWith("slack_manager.")) return "connections";
  if (MODEL_KEY.test(key) || MODEL_KEY.test(name)) return "models";
  if (name.startsWith("chat.") || key.startsWith("chat_") || key.startsWith("chat.")) return "chat";
  if (ROUTINE_NAME.test(name)) return "routines";
  if (name.startsWith("agent-observability.") || key.startsWith("agent_observability_headers_")) return "observability";
  return "team";
}

function words(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
}

const PLATFORM_NAMES: Record<string, string> = { github: "GitHub" };

function platformName(value: string): string {
  return PLATFORM_NAMES[value.toLowerCase()] ?? (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);
}

/**
 * A readable name for a secret Paperclip created itself. Their stored names
 * carry record IDs; people should see what the secret is for instead.
 */
export function managedSecretLabel(input: { key: string; name: string }, origin: SecretOrigin): string {
  const name = input.name.trim();
  if (origin === "chat") {
    const [, platform, , field] = name.split(".");
    if (platform && field) {
      const fieldLabels: Record<string, string> = { botToken: "机器人令牌", webhookSecret: "Webhook 密钥" };
      return `${platformName(platform)} ${fieldLabels[field] ?? words(field)}`;
    }
  }
  if (origin === "routines") return "例行任务 Webhook 密钥";
  if (origin === "observability") return "追踪数据导出器请求头";
  if (origin === "models" && MODEL_KEY.test(name)) return "模型服务商密钥";
  if (origin === "connections") return name.replace(/\s+[0-9a-f]{8}$/i, "");
  return name;
}
