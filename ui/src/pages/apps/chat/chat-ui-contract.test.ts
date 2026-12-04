import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function source(relativePath: string) {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8").replaceAll("\r\n", "\n");
}

describe("chat connector UI contract", () => {
  it("describes the close command as a conversation control rather than a task status change", () => {
    const setup = source("./ChatEndpointSetup.tsx");
    expect(setup).toContain("Close the active chat conversation");
    expect(setup).not.toContain("Close the active Paperclip task");
  });

  it("retries the selected failed run from every Board entry point", () => {
    for (const file of [
      "AgentDetail.tsx",
      "AgentDetail.production.tsx",
      "Inbox.tsx",
      "LegacyInbox.tsx",
    ]) {
      const page = source(`../../${file}`);
      expect(page).toMatch(
        /agentsApi\.retryFailedRun\(\s*run\.agentId,\s*run\.id,\s*run\.companyId,?\s*\)/,
      );
      expect(page).not.toContain('reason: "retry_failed_run"');
      expect(page).toContain("newRun.runId");
      expect(page).toContain("newRun.issueId");
    }
    const issue = source("../../IssueDetail.tsx");
    expect(issue).toMatch(
      /agentsApi\.retryFailedRun\(\s*failedRun\.agentId,\s*failedRun\.runId,\s*companyId/,
    );
    expect(issue).toContain("Retry queued");
    for (const file of ["Inbox.tsx", "LegacyInbox.tsx"]) {
      const page = source(`../../${file}`);
      expect(page).toMatch(
        /const retryRunMutation = useMutation\(\{[\s\S]*?onError: \(error\) => \{\s*pushToast\(\{\s*title: "(?:运行重试失败|重新运行失败)"/,
      );
    }
  });
  it("keeps the exact dual-purpose choice and immutable searchable agent selection", () => {
    const setup = source("./ChatEndpointSetup.tsx");
    expect(setup).toContain("与员工聊天");
    expect(setup).toContain("将连接用于员工工具");
    expect(setup).toContain("<AgentSelect");
    expect(setup).not.toContain("Change agent");
  });

  it("provides every settled detail tab and no detach control", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    for (const tab of ["settings", "access", "conversations", "activity"]) {
      expect(detail).toContain(`"${tab}"`);
    }
    expect(detail).not.toContain('"overview"');
    expect(detail.toLowerCase()).not.toContain("detach");
  });

  it("shows independent Slack callback surfaces and public URL drift", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    expect(detail).toContain("Slack 回调状态");
    expect(detail).toContain("Events API");
    expect(detail).toContain("Interactivity");
    expect(detail).toContain("Slash command");
    expect(detail).toContain("callbacksNeedUpdate");
    expect(detail).toContain("Slack callback URLs need an update");
    expect(detail).toContain("Not observed");
  });

  it("keeps provider capabilities automatic and settings focused on plausible reach", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    const setup = source("./ChatEndpointSetup.tsx");
    expect(detail).toContain("Allow direct messages");
    expect(detail).toContain("Allow group chats");
    expect(detail).toContain("People without linked accounts can start isolated tasks");
    expect(detail).toContain("Requests are refused when isolation is unavailable");
    expect(setup).toContain("Link the account you’re testing");
    expect(setup).toContain("Paperclip does not replay the refused request");
    expect(setup).toContain("查看身份访问权限");
    expect(setup).toContain("instanceSettingsApi.getExperimental()");
    expect(setup).toContain("chatEndpointsApi.listPrincipals(endpointId)");
    expect(setup).toContain("queryKeys.chatEndpoints.detail(next.id)");
    expect(setup).toContain('target="_blank" rel="noopener noreferrer"');
    expect(detail).not.toContain("Enable streaming");
    expect(detail).not.toContain("Delivery transport");
  });

  it("explains Discord's independent per-server direct-message restriction", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    expect(detail).toContain('endpoint.provider === "discord"');
    expect(detail).toContain(
      "People must also enable Direct Messages in their shared Discord server’s Privacy Settings.",
    );
  });

  it("offers only real connection lifecycle actions", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    const settings = detail.slice(
      detail.indexOf("function Settings"),
      detail.indexOf("function SettingToggle"),
    );
    const activity = detail.slice(detail.indexOf("function Activity"));
    expect(detail).toContain('"pause" | "resume" | "remove"');
    expect(detail).toContain("移除此连接？");
    expect(detail).toContain("purpose=chat&resume=${endpoint.id}");
    expect(detail).toContain('? "" : "&reconnect=1"');
    expect(detail).toContain("完成设置");
    expect(detail).toContain("继续设置");
    expect(detail).toContain('endpoint.setup?.step !== "complete"');
    expect(detail).toContain("Reconnect");
    expect(detail).not.toContain("Change agent");
    for (const label of ["暂停", "继续", "重新连接", "移除连接"]) {
      expect(activity).toContain(label);
      // Guidance may name an action that lives on Activity; only controls
      // must stay out of the Settings surface.
      const settingsButtons = settings.match(/<Button\b[\s\S]*?<\/Button>/g) ?? [];
      expect(settingsButtons.join("\n")).not.toContain(label);
    }
  });

  it("states the provider boundary for reconnect and removal", () => {
    const detail = source("./ChatEndpointDetail.tsx");
    const setup = source("./ChatEndpointSetup.tsx");
    for (const reconnectCopy of [
      "已安装的应用、工作区及频道成员关系均保留",
      "does not reinstall the App or change repository access",
      "does not add or remove the bot from the server",
      "does not upload or reinstall the Teams app",
      "automatically refreshes its Paperclip webhook and command menu",
    ]) {
      expect(detail).toContain(reconnectCopy);
      expect(setup).toContain(reconnectCopy);
    }
    for (const removalCopy of [
      "It does not uninstall the Slack app",
      "It does not uninstall the GitHub App",
      "It does not uninstall the bot",
      "It does not uninstall the Teams app",
      "queues durable removal of its Telegram webhook and command menu",
      "After Telegram confirms that cleanup, Paperclip retires the saved token",
      "BotFather bot and its chat memberships remain",
    ]) {
      expect(detail).toContain(removalCopy);
    }
  });

  it("uses only executable provider credential flows", () => {
    const setup = source("./ChatEndpointSetup.tsx");
    for (const credential of [
      "botToken",
      "appId",
      "applicationId",
      "guildId",
      "clientId",
      "tenantId",
      "clientSecret",
    ]) {
      expect(setup).toContain(`\"${credential}\"`);
    }
    expect(setup).toContain("credentials.privateKey");
    expect(setup).toContain("credentials.signingSecret");
    expect(setup).toContain("创建 Slack 应用");
    expect(setup).toContain("Create or connect a GitHub App");
    expect(setup).toContain("注册单租户应用");
    expect(setup).toContain("Create a bot with BotFather");
    expect(setup).toContain("Create one dedicated Discord application");
    expect(setup).toContain("启用 Message Content Intent");
    expect(setup).toMatch(/创建公开话题/);
    expect(setup).toContain("permissions=309237763136&scope=bot");
    expect(setup).not.toContain("applications.commands");
    expect(setup).toContain("Generate webhook secret");
    expect(setup).toContain("此值仅显示一次");
    expect(setup).toContain('params.get("reconnect") === "1"');
    expect(setup).toContain(
      "Leave the token blank to reuse the saved credential",
    );
    expect(setup).toContain(
      "无需更换时请将对应字段留空",
    );
    expect(setup).toContain(
      "immediately invalidates GitHub webhook signatures",
    );
    expect(setup).toContain("generatingSetupSecret ||\n            pending");
    expect(setup).not.toContain("/setprivacy");
    expect(setup).toContain("/task@bot_username");
    expect(setup).toContain("自动注册命令菜单");
    expect(setup).toContain(
      "机器人收不到群组中的普通提及",
    );
    expect(setup).toContain("创建 Azure Bot");
    expect(setup).toContain("Microsoft 365 工作或学校组织");
    expect(setup).toContain("teams.live.com");
    expect(setup).toContain("适用于 Microsoft 365 商业云租户");
    expect(setup).toContain("GCC High");
    expect(setup).toContain("世纪互联运营");
    expect(setup).toContain("Client secret value");
    expect(setup).toContain("Microsoft 门户字段对照");
    expect(setup).toContain(
      "Accounts in this organizational directory only (Single tenant)",
    );
    expect(setup).toContain("Use existing app registration");
    expect(setup).toContain("Settings · Configuration");
    expect(setup).toContain("Configure · App features · Bot");
    expect(setup).toContain("Configure · Permissions");
    expect(setup).toContain("Upload an app · Upload a custom app");
    expect(setup).toContain("Copy manifest settings");
    expect(setup).toContain("disabled={!credentials.clientId?.trim()}");
    expect(setup).toContain(
      "复制前请填写上方 Application / Client ID",
    );
    expect(setup).toContain("这是清单片段");
    expect(setup).toContain('scopes: ["personal", "team", "groupChat"]');
    expect(setup).toContain('scopes: ["personal", "groupChat"]');
    expect(setup).toContain('title: "/status"');
    expect(setup).toContain('title: "/new"');
    expect(setup).toContain('title: "/close"');
    expect(setup).not.toContain("supportsTargetedMessages");
    expect(setup).toContain("resourceSpecific");
    expect(setup).toContain("ChannelMessage.Read.Group");
    expect(setup).toContain("ChatMessage.Read.Chat");
    expect(setup).toContain("并非 Entra 中的 Microsoft Graph 权限");
    expect(setup).toContain("未启用 Teams 单点登录");
    expect(setup).toContain("webApplicationInfo");
    expect(setup).toContain('resource: "https://paperclip.ing"');
    expect(setup).toContain("用于将 RSC 权限关联");
    expect(setup).toContain("无需注册 Entra");
    expect(setup).toContain("接收团队或群聊中的全部消息");
    expect(setup).toContain("安装到团队后即可覆盖标准频道");
    expect(setup).toContain("需要单独安装的私有及共享频道");
    expect(setup).not.toContain(
      "does not require a <code>webApplicationInfo</code>",
    );
    expect(setup).not.toContain("api://paperclip-chat/");
    expect(setup).toContain("私有频道暂不支持");
    expect(setup).toContain("私聊收取文件及经同意后发送文件");
    expect(setup).toContain("issue_comment");
    expect(setup).toContain("pull_request");
    expect(setup).toContain("pull_request_review_comment");
    expect(setup).toContain("Enable SSL verification");
    expect(setup).toContain("Only on this account");
    expect(setup).toContain('type="password"');
    expect(setup).not.toContain("WebkitTextSecurity");
    expect(setup).toContain("Verify Slack connection");
    expect(setup).toContain("buildSlackAppManifest");
    expect(setup).toContain("defaultSlackAppConfiguration");
    expect(setup).not.toContain("No credentials");
    expect(setup).not.toContain("managed Microsoft app");
    expect(setup).toContain("slackSetupState({ endpoint, repairing");
    expect(source("./slack/setup-state.ts")).toContain("endpoint.providerAccountId && !repairing");
    expect(setup).not.toContain('field("webhookSecret"');
    expect(setup).not.toContain("@paperclipai/teams-connect");
    expect(setup).not.toContain("Copy setup command");
    expect(setup).not.toContain("Add {agentName} to Slack");
    expect(setup).not.toContain("Create in GitHub");
  });

  it("keeps provider setup failures visible without rendering submitted credentials", () => {
    const setup = source("./ChatEndpointSetup.tsx");
    expect(setup).toContain("sanitizedSetupErrorMessage");
    expect(setup).toContain('role="alert"');
    expect(setup).toContain("onMutate: () => setSetupError(null)");
    expect(setup).not.toContain('title: "Connection failed"');
  });

  it("keeps GitHub setup on the shipped customer-owned App path", () => {
    const setup = source("./ChatEndpointSetup.tsx");
    expect(setup).toContain("Generate webhook secret");
    expect(setup).toContain("GitHub App ID");
    expect(setup).toContain("私钥（PEM）");
    expect(setup).toContain("选择 .pem 文件");
    expect(setup).toContain("选择 GitHub App 私钥文件");
    expect(setup).toContain("readGitHubPrivateKeyFile");
    expect(setup).toContain("privateKeyReadGuard.invalidate()");
    expect(setup).toContain("privateKeyFileLoading ||");
    expect(setup).toContain("Show private key");
    expect(setup).toContain('type="password"');
    expect(setup).toContain('event.clipboardData.getData("text")');
    expect(setup).not.toContain("WebkitTextSecurity");
  });
});
