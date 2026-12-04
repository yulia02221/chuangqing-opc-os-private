// Match the bundled manifest verbatim so customized and third-party plugin metadata stays intact.
const bundledCopy: Record<string, Record<string, string>> = {
  "@paperclipai/plugin-boxd": {
    "boxd Sandbox Provider": "boxd 沙箱服务",
    "Sandbox provider plugin that runs Paperclip environments on boxd microVMs, with suspend and resume for reused leases.": "在 boxd 微型虚拟机上运行工作区，支持暂停和恢复已复用的沙箱。",
  },
  "@paperclipai/plugin-cloudflare-sandbox": {
    "Cloudflare Sandbox Provider": "Cloudflare 沙箱服务",
    "First-party sandbox provider plugin that provisions Cloudflare sandboxes through an operator-deployed Worker bridge.": "通过管理员部署的 Cloudflare Worker 桥接服务，创建和管理 Cloudflare 沙箱。",
  },
  "@paperclipai/plugin-createos": {
    "CreateOS Sandbox Provider": "CreateOS 沙箱服务",
    "Runs Paperclip agents in CreateOS sandboxes.": "在 CreateOS 沙箱中运行智能员工。",
  },
  "@paperclipai/plugin-daytona": {
    "Daytona Sandbox Provider": "Daytona 沙箱服务",
    "First-party sandbox provider plugin that provisions Daytona sandboxes as Paperclip execution environments.": "创建 Daytona 沙箱，供智能员工运行任务。",
  },
  "@paperclipai/plugin-e2b": {
    "E2B Sandbox Provider": "E2B 沙箱服务",
    "First-party sandbox provider plugin that provisions E2B cloud sandboxes as Paperclip execution environments.": "创建 E2B 云沙箱作为任务执行环境。",
  },
  "@paperclipai/plugin-exe-dev": {
    "exe.dev Sandbox Provider": "exe.dev 沙箱服务",
    "Sandbox provider plugin that provisions exe.dev VMs as Paperclip execution environments.": "创建 exe.dev 虚拟机作为任务执行环境。",
  },
  "@paperclipai/plugin-fake-sandbox": {
    "Fake Sandbox Provider": "模拟沙箱服务",
    "First-party deterministic sandbox provider plugin for exercising Paperclip provider-plugin integration without external infrastructure.": "在不连接外部基础设施的情况下，使用可复现的模拟沙箱测试插件集成。",
  },
  "@paperclipai/plugin-kubernetes": {
    "Kubernetes Sandbox (alpha)": "Kubernetes 沙箱（早期测试版）",
    "Built on kubernetes-sigs/agent-sandbox (v1alpha1). ALPHA — expect breaking changes as the upstream CRD evolves. Falls back to stable batch/v1 Job mode for clusters without agent-sandbox installed. First-party Paperclip sandbox-provider plugin for Kubernetes.": "基于 kubernetes-sigs/agent-sandbox（v1alpha1），上游资源定义仍可能发生不兼容变更。集群未安装 agent-sandbox 时会改用稳定的 batch/v1 Job 模式。",
  },
  "@paperclipai/plugin-llm-wiki": {
    "LLM Wiki": "LLM 知识库",
    "Local-file LLM Wiki plugin for source ingestion, wiki browsing, query, lint, and maintenance workflows.": "通过本地文件导入资料、浏览及查询知识库，并执行检查和维护。",
  },
  "@paperclipai/plugin-modal": {
    "Modal Sandbox Provider": "Modal 沙箱服务",
    "First-party sandbox provider plugin that provisions Modal sandboxes as Paperclip execution environments.": "创建 Modal 沙箱，供智能员工运行任务。",
  },
  "@paperclipai/plugin-novita-sandbox": {
    "Novita Sandbox Provider": "Novita 沙箱服务",
    "Sandbox provider plugin that provisions Novita Agent Sandbox environments for Paperclip agent runs.": "使用 Novita Agent Sandbox 为智能员工提供执行环境。",
  },
  "@paperclipai/plugin-workspace-diff": {
    "Workspace Changes": "工作区变更",
    "Adds a Changes tab to execution and project workspaces using plugin-local Git diff computation and @pierre/diffs.": "在执行和项目工作区添加「变更」标签，通过本地 Git 差异和 @pierre/diffs 查看文件修改。",
  },
  "@paperclipai/plugin-file-browser-example": {
    "File Browser (Example)": "文件浏览器（示例）",
    "Example plugin that adds a Files link under each project in the sidebar, a file browser + editor tab on the project detail page, and per-comment file link annotations with a context menu action to open referenced files.": "在侧栏项目下添加文件入口，在项目详情提供浏览与编辑功能，并可从评论菜单打开引用的文件。",
  },
  "@paperclipai/plugin-hello-world-example": {
    "Hello World Widget (Example)": "入门小组件（示例）",
    "Reference UI plugin that adds a simple Hello World widget to the Paperclip dashboard.": "在工作台添加简单的 Hello World 小组件，用于演示插件界面。",
  },
  "@paperclipai/plugin-kitchen-sink-example": {
    "Kitchen Sink (Example)": "插件功能总览（示例）",
    "Reference plugin that demonstrates the current Paperclip plugin API surface, UI surfaces, bridge actions, events, jobs, webhooks, tools, local workspace access, and runtime diagnostics in one place.": "集中演示插件 API、界面、桥接操作、事件、作业、Webhook、工具、本地工作区访问及运行时诊断。",
  },
  "@paperclipai/plugin-authoring-smoke-example": {
    "Plugin Authoring Smoke Example": "插件开发自测示例",
    "A Paperclip plugin": "用于测试插件开发流程的示例。",
  },
  "@paperclipai/plugin-orchestration-smoke-example": {
    "Plugin Orchestration Smoke Example": "插件编排自测示例",
    "First-party smoke plugin that exercises Paperclip orchestration-grade plugin APIs.": "验证任务编排相关的插件 API。",
  },
};

export function bundledPluginText(packageName: string | null | undefined, text: string | null | undefined) {
  if (!text || !packageName || !Object.hasOwn(bundledCopy, packageName)) return text;
  const copy = bundledCopy[packageName];
  return Object.hasOwn(copy, text) ? copy[text] : text;
}
