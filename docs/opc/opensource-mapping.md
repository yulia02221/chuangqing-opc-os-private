# 创擎 OPC OS 开源功能对应表

本仓库在 Paperclip 单一主工程上开发。固定版本从实际 Git 检出与根许可证取得。公司、员工、任务、审批和运行记录使用 Paperclip 的持久化实体。新增的创业业务在相同公司边界内引用这些实体。

| 仓库及固定提交 | 读过的原始实现或资料 | 在创擎中的用法 | 验证入口与边界 |
|---|---|---|---|
| [Paperclip · 629281b1](https://github.com/paperclipai/paperclip/tree/629281b1e8a4bae014d682a99aa6cd790508414d) | `server/src/services/teams-catalog.ts`、`company-portability.ts`、`company-skills.ts`，`packages/teams-catalog/` | 扩展原生团队目录。导入六位员工、汇报关系、公司技能与岗位绑定。授权、版本、公司隔离沿用主工程 | `GET /api/teams/catalog/founder-studio` 查看本机目录；`POST /api/companies/{companyId}/teams/catalog/founder-studio/preview` 可在安装前检查冲突 |
| 同一 Paperclip 提交 | `server/src/services/heartbeat/`、`approvals.ts`、`budgets.ts`、`company-artifacts.ts`，`packages/adapters/codex-local/`、`packages/db/`、`ui/` | 复用任务触发、审批、运行日志、成果、预算与界面入口。创业业务调用既有能力 | 任务详情与运行记录以实际适配器返回为准；有技能或有任务记录本身不能证明执行成功 |
| [BootstrappedOS · f352090c](https://github.com/PancheI/BootstrappedOS/tree/f352090c537b0919c38e4202ec47882b2ac07ad8) | `OS.md`、`ARCHITECTURE.md`、`INSTALL.md`，`plugins/bootstrapped-os/commands/{start-from-zero,day0}.md`、`shared/`、`skills/chief-of-staff/` | 移植公开的参谋长技能、从零与已有业务工作素材；共享知识、职责与创始人批准机制写入中文岗位指令 | 参谋长拥有完整 skill、参考文件、两份启动命令文本。Claude 命令作为可阅读的方法素材 |
| 同一 BootstrappedOS 提交 | `plugins/bootstrapped-os-software/skills/{head-of-engineering,task-brief,review-package,release-gate}`；`templates/{CLAUDE.engineering.md,pull_request_template.md}` | 四个完整技能，加上共享规则、工程和交付模板，供产品与质审角色读取 | 验收动作由真实运行器执行。GitHub Actions、Claude Hooks、会员核心、启动脚手架、发布凭证和部署服务没有随技能安装 |
| 同一 BootstrappedOS 提交 | `plugins/bootstrapped-os-growth/`、`guides/{01-chief-of-staff,10-software-module,11-growth-module}.md`、`templates/`、`prompts/README.md` | 参考部门协作、草稿移交、安全边界。营销岗位的实际运行方法来自下列 Marketing Skills | 与上述移植文件分别记录，未将阅读过的上游文档都计为移植产物 |
| [startup-skill · a5f97c31](https://github.com/ferdinandobons/startup-skill/tree/a5f97c317b93caedbb49d28f20e9ec283b2ec087) | `startup-design/`、`startup-competitors/`、`startup-positioning/`、`startup-pitch/` | 完整移植四个目录和其附属资源。支持研究与证据记录、客户访谈、商业验证、竞品、定位、路演与财务假设 | 可打开 `startup-design/references/customer-interview.md` 与 `honesty-protocol.md`。市场事实需要真实资料；演示假设单独标记 |
| [Marketing Skills · 2bf95edb](https://github.com/coreyhaines31/marketingskills/tree/2bf95edb4ebd37198ab7fd18b99ba95c2145ec64) | `skills/<slug>/` 内的 28 个完整目录，含 references、示例及各目录内配套资源 | 按岗位分配营销规划、定位、定价、内容写作、搜索增长、用户获取、归因和留存。完整清单见下 | 外部发布、广告投放与拉取分析数据各自依赖授权工具。仓库顶层的所有营销连接器与命令行工具均未随平台启用 |
| [OnePersonCompany · 1a7d3a96](https://github.com/tashfeenahmed/OnePersonCompany/blob/1a7d3a96b5dab89373fe5b7e38465057e32a94b1/server/src/integrations/finance/profit.ts) | `server/src/integrations/finance/{profit,money,expenses,allocations}.ts` | 业务口径参考。经营岗位按币种区分实收、支出与模型费用，事实与预测分开 | 本地经营统计使用本项目数据库和 Paperclip 的成本依据；未移植该项目的后端或接入它的支付来源 |
| [BottleCRM / Django CRM · f63fe8cf](https://github.com/django-crm/django-crm/tree/f63fe8cf22bd818cea45427b48ef59da24206ff1/backend) | `backend/{leads,contacts,opportunity,accounts,orders,invoices}/models.py`，`backend/interactions/` | 线索、联系人、客户、销售阶段、订单等概念和字段的业务设计参考 | 本地按公司隔离的轻量业务记录；未部署 Django 后端。上游发票、报价、工单功能不自动成为本平台功能 |

## 实际打包与岗位配置

源目录为 `packages/teams-catalog/catalog/optional/opc/founder-studio/`。其中 `TEAM.md` 声明团队，每个 `agents/<slug>/AGENTS.md` 描述中文职责、汇报关系和技能，每个 `skills/<slug>/SOURCE.md` 链接到固定上游目录。技能正文及相关模板保留上游语言。创擎通过中文岗位指令适配工作交付；角色选用的 37 个独立技能在团队内有部分共享。

| 岗位 | 稳定代号 | 分配的技能 |
|---|---|---|
| 创业参谋长 | chief | chief-of-staff、startup-design |
| 战略研究员 | research | startup-design、startup-competitors、startup-positioning、startup-pitch、customer-research |
| 产品工程师 | product | head-of-engineering、task-brief、startup-design、product-marketing |
| 营销增长官 | growth | marketing-plan、marketing-ideas、product-marketing、offers、pricing、copywriting、copy-editing、social、content-strategy、ad-creative、seo-audit、ai-seo、site-architecture、competitors、launch、lead-magnets、prospecting、sales-enablement、community-marketing |
| 经营分析师 | finance | startup-design、pricing、analytics、attribution、conversion-tracking、ab-testing、cro、revops、onboarding、churn-prevention |
| 质量审核员 | review | review-package、release-gate、startup-competitors、copy-editing |

源映射含每项技能的原路径、完整提交号、本地安装路径及许可。[机器可读清单](../../opc-assets/skills-lock.json)

## 复用与原创范围

| 层 | 交付内容 | 归属 |
|---|---|---|
| 主工程 | React/TypeScript、Node、PostgreSQL 与 ORM、认证、组织、任务、审批、心跳、适配器、日志、成本及原生团队导入 | Paperclip |
| 方法与资源 | 战略、营销与经营方法；真实技能正文、参考资料、工作模板 | 对应上游作者。公司内技能副本保留版权文件 |
| 产品适配 | 六岗位的原生团队打包、中文约束、角色技能组合、迁移工具、绑定校验、中文创业导航与产品体验 | 本次二次开发 |
| 业务扩展 | 创业者画像、创业阶段及依赖、经营轻量记录、真实数据联动 | 本次二次开发；成熟的任务与审批能力由 Paperclip 提供 |
| 经营借鉴 | 现金统计口径、客户与订单字段 | 业务逻辑参考 OnePersonCompany 和 BottleCRM；没有拷贝两个独立服务 |

## 安装与复现

正常使用随仓库附带的团队目录。创业初始化调用 Paperclip 团队安装；管理员也可预览同一目录。公司安装接口为 `POST /api/companies/{companyId}/teams/catalog/founder-studio/install`。已有员工、冲突及访问控制均由原生安装接口处理。运行时不需要下载以上五个 Git 仓库。

更新快照时，在单独目录中检出 [sources.json](../../opc-assets/tools/sources.json) 中的五个仓库。各子目录名须等于 JSON 键并签出相应完整提交。以下命令在本项目根目录执行。Python 3.10 或以上仅用于维护者重新生成快照。

```sh
python opc-assets/tools/vendor.py /path/to/checkouts
pnpm --filter @paperclipai/teams-catalog build:manifest
pnpm --filter @paperclipai/teams-catalog validate
pnpm --filter @paperclipai/teams-catalog test
```

已验证目录构建、完整性与角色绑定。模型方法调用的真实输入、检查项与运行范围见[技能验证记录](skills-verification.md)。各任务运行成功与否，以对应公司的实际运行日志为准。
