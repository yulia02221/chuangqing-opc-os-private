# 营销增长接入手册

进入创擎 OPC OS 的「营销增长」。商机专题、已关注商机、客户、跟进与订单保存到工作区数据库。发布草稿、画布版面和本地导入素材保存在当前浏览器。

| 板块 | 使用方式 | 上游 |
| --- | --- | --- |
| 商机发现 | 设置监测专题，查看精选线索和更多匹配线索，收藏或派发调研任务。全球热点在新标签页打开。 | [TrendRadar MCP](https://github.com/sansan0/TrendRadar/blob/master/README-EN.md)、[World Monitor](https://github.com/koala73/worldmonitor) |
| 智能获客 | 查找 5 位匹配已配置画像的潜客，或导入已有 CSV。筛选后选中并录入。 | [OpenOutreach](https://github.com/eracle/OpenOutreach/blob/main/README.md) |
| 内容创作 | 使用嵌入的原版无限画布来创建项目、安排节点和管理素材。图片和视频可在原项目的设置中添加模型渠道。 | [tigerowo/infinite-canvas](https://github.com/tigerowo/infinite-canvas) |
| 全网发布 | 附素材、选渠道、设发布时间并确认。Postiz 可选多个账号。国内适配器每次提交一个账号与一个素材。 | [Postiz](https://docs.postiz.com/public-api/posts/create)、[social-auto-upload](https://github.com/dreammis/social-auto-upload/blob/main/docs/CLI.md) |
| 增长分析 | 在「平台账号」扫码登录，再点「立即采集」。读取各平台粉丝、近期作品及其可用指标，首次采集后每日自动更新。 | [麦田大屏](https://github.com/CzzzzzzJ/mdldm-maitian/tree/a2792773f12eaa4cc0e04560fb0b1e65cce46af4)（MIT） |

## 设置连接

先单独启动所需服务，并在各自后台完成授权。将公司的 ID 作为下面配置文件的键。公司 ID 可以从 Paperclip 的公司 API `GET /api/companies` 查询。文件存放在仓库外，仅服务账户读取，以 UTF-8 无 BOM 保存。只填写要接入的服务，其余对象可删除，值中的密钥均为占位符。

```json
{
  "替换为公司UUID": {
    "trendRadar": { "url": "http://127.0.0.1:3333/mcp" },
    "maitian": { "url": "http://127.0.0.1:8788", "key": "YOUR_MAITIAN_WEB_KEY" },
    "openOutreach": {
      "executable": "C:/tools/openoutreach/openoutreach.exe",
      "database": "C:/opc-data/lead-finder-company.sqlite3"
    },
    "comfy": {
      "url": "http://127.0.0.1:8188",
      "workflows": [
        { "id": "image", "name": "文生图", "kind": "image", "path": "C:/opc-data/image-api.json", "promptNode": "6", "promptInput": "text", "seed": { "node": "3", "input": "seed" } },
        { "id": "video", "name": "图生视频", "kind": "video", "path": "C:/opc-data/video-api.json", "promptNode": "6", "promptInput": "text", "referenceImage": { "node": "10", "input": "image" } }
      ]
    },
    "postiz": {
      "apiUrl": "http://127.0.0.1:5000/public/v1",
      "dashboardUrl": "http://127.0.0.1:4007",
      "token": "POSTIZ_API_KEY",
      "settings": { "x": { "who_can_reply_post": "everyone" } }
    },
    "sau": {
      "executable": "C:/tools/social-auto-upload/.venv/Scripts/sau.exe",
      "directory": "C:/tools/social-auto-upload",
      "timeZone": "Asia/Shanghai",
      "accounts": [{ "id": "brand-douyin", "name": "品牌抖音", "platform": "douyin", "account": "brand" }]
    },
    "chatwoot": { "url": "http://127.0.0.1:3000", "account": 1, "token": "CHATWOOT_TOKEN" },
    "twenty": { "url": "http://127.0.0.1:3001", "token": "TWENTY_API_KEY" }
  }
}
```

```powershell
$env:OPC_GROWTH_CONFIG = 'C:\opc-data\growth-connections.json'
# 在实例配置中设置稳定的 OPC_GROWTH_SIGNING_KEY 后，ComfyUI 任务可在重启后恢复读取。
.\Start-OPC.ps1 -Dev
```

- **ComfyUI**：安装所需模型和节点，从 ComfyUI 导出 API 格式 JSON。将示例中的节点 ID 替换成实际工作流的提示词、随机种子和参考图节点。输出使用保存图片或保存视频节点。允许 PNG、JPEG、WebP 参考图；视频可使用 MP4、WebM 或 MOV 输出。仅配置已审阅、可信的工作流。
- Windows 默认实例读取 `%LOCALAPPDATA%\ChuangqingOPCOS\instances\default\growth-connections.json`。添加 `"infiniteCanvas": { "url": "http://127.0.0.1:3197/canvas" }` 后，启动器会启动同级目录中构建好的原版画布。画布的账号、项目和模型渠道由原项目管理。使用云端模型时，在原项目设置里的「本地模型渠道」添加支持相应能力的 API；生成的素材可从原画布导出，再导入发布草稿。
- **商机监测**：Windows 启动器为本机 TrendRadar 连接开启定时采集，默认每两小时同步公开来源并按专题关键词检索。订阅与定时搜索写入 TrendRadar 原生归档。精选优先展示近期和有效的机会，更早的相关公告、历史结果及区域外样本可在「更多匹配线索」查看。
- **Agent Reach**：商机专题可同时在公开网页、B 站、小红书、YouTube、Reddit、V2EX 和 GitHub 检索。社媒和社区走公开索引，GitHub 使用匿名公开仓库搜索。创擎使用独立服务目录，复用已安装的 Agent Reach 命令。若服务找不到命令，可通过 `OPC_AGENT_REACH_BIN` 设置可执行文件完整路径。检索使用专题的地区、关注关键词和选中的来源。公开讨论等调研线索可在「更多匹配线索」查看，原文链接保留。
- **全球热点**：「商机发现」顶部的「全球热点」直接打开 [World Monitor 官方看板](https://www.worldmonitor.app/dashboard)。国际新闻、市场、地图和来源面板由 World Monitor 提供。
- **智能获客**：按上游指引执行 `openoutreach --db <公司专用数据库路径> init` 配置产品、目标客户和数据源。界面查找使用 `find 5`，结果进入待确认列表。CSV 模式可以使用该工具的标准导出。
- **国内发布**：安装 social-auto-upload 后，用其 CLI 在对应目录完成抖音、快手或小红书的账号登录和检测。日期按配置时区转换，平台可能要求更长的排期提前量。账号授权或验证码由平台界面处理。
- **Postiz**：按实例文档填写 Public API 根地址，并连接要发布的账号。有特殊发布字段的平台在 `settings` 中提供必需设置。部分账号需单独同意分析权限。
- **增长大屏**：通过与矩媒同一套浏览器运行环境，读取抖音、快手、小红书、微信视频号和 B 站创作者后台。前四者可复用在「全网发布」连接的账号，B 站可在增长分析扫码用于采集。每次读取近期至多 30 条作品的可用指标，按平台独立统计并累积历史。遇到平台要求验证，需在平台侧完成验证或重新登录。若部署方已运行麦田，可配置工作区的 `maitian` 连接作为备用实时数据源。销售区在数据源包含站点接入时展示。上游许可见 `integrations/maitian/LICENSE`。
