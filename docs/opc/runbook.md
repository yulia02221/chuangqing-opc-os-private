# 安装与运维

## 本机环境

Windows、Git、Node.js 24.11 或以上、锁定 pnpm 9.15.4。已在 Node.js 24.22.3 上运行。依赖安装和模型调用需要各自的网络连接。用户业务记录在 PostgreSQL 中持久化。

在仓库根目录运行 `Start-OPC.cmd`。首次安装时启动器从 npm 取得固定版本的 pnpm，本地核对 SHA-256 后按锁文件安装。Windows 使用短路径虚拟依赖目录以避免嵌套路径过长。需要重新核对依赖时运行 `Start-OPC.cmd -Setup`。若安装目标文件正被占用，先正常停止该项目的服务。若移动仓库，请重新执行 Setup。

默认访问 http://127.0.0.1:3188 。存有生产前端构建时使用静态资源；开发界面用 `Start-OPC.cmd -Dev`。需要独立实例时，在 PowerShell 为该进程指定新的 `PAPERCLIP_HOME`，并使用 `-Port 3187` 等空闲端口。默认数据目录为 `%LOCALAPPDATA%\ChuangqingOPCOS`，包含数据库、工作区、运行日志和本地存储。浏览器和终端必须使用同一台机器。

## 数据库与回滚

首次启动使用 Paperclip 内置 PostgreSQL，并按 Drizzle 迁移记录应用固定版本的历史变更。新增的 `0511_opc_venture_business.sql` 创建创业工作区、客户、订单和经营收支四张表。保留 SQL 的 LF 换行可使历史迁移的签名校验在 Windows 正常工作。外部 PostgreSQL 可用服务端环境变量 `DATABASE_URL` 配置。

升级前使用上游的逻辑数据库备份，同时保存实例文件、上传的附件和实例密钥。恢复时停止写入，在独立目录或数据库恢复升级前的备份，运行对应的 Git 提交，再核对健康接口、公司数、任务及附件后切换实例。单独回退 Git 不会还原数据库；订单和历史员工任务有外键及业务联系。上游给出了备份与恢复命令和验证步骤。[Paperclip 数据库备份](../../doc/database-backups.md)

## AI 和外部连接

营销增长的 TrendRadar、OpenOutreach、ComfyUI、Postiz、social-auto-upload、Chatwoot 和 Twenty 见[营销增长接入手册](growth.md)。

在启动服务的 Windows 账户下安装并登录 Codex CLI，运行 `codex login status` 复核授权。进入团队协作的员工详情，检查 `codex_local` 的环境检测、工作目录、预算及可用工具。逐次打开运行详情核对退出码、错误、成果和实际工具权限。可以从任务详情重新分派或使用员工运行入口重试。具体环境能力取决于账户、网络、命令可用性以及隔离策略；只有真实授权后才可执行外部操作。密钥使用 Paperclip 的服务器凭证配置。

本地启动器使用只监听回环地址的 `local_trusted` 模式，同机进程可以访问。公网部署须按上游 authenticated 模式设置用户认证、访问权限、持久化存储与 HTTPS；勿将此启动器的端口做公网转发。配置及交付不包含云服务、广告、社交发布、支付或收费账户。[Paperclip 部署文档](https://docs.paperclip.ing/)

启动器通过原版 CLI 函数在实例目录生成并复用员工身份和工具签名密钥。若员工已在其隔离工作区产出内容、但无法写回任务，创始人可以从该阶段选择成功运行，保存其工作区的 `result.md` 或明确选择仅保存运行摘要。保存草稿后仍需审阅与批准。
