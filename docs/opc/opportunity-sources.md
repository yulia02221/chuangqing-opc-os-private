# 商机采集器

商机发现读取 TrendRadar 的 RSS 库、定时搜索库以及公开站点。订阅覆盖十堰融媒影像与文旅、湖北汽车工业学院校园资讯、湖北工业大学影像采购、中国摄影报征稿平台及武当山文旅集团公告。条目保留发布方、原文链接和可核实的发布日期、地区及截止时间。明确的异地事项、历史样本和行业报道可在「更多匹配线索」查看。[十堰融媒站内搜索](https://www.syiptv.com/search?scope=news&k=%E6%91%84%E5%BD%B1) · [湖北汽车工业学院校园聚焦](https://news.huat.edu.cn/xyjj.htm) · [中国摄影报征稿平台](https://zg.fotobang.com/)

采集脚本使用 TrendRadar 自带的 RSSFetcher、WebSearchFetcher 和 StorageManager，默认每 120 分钟采集一次。公开站内搜索通过 TrendRadar 的 register_provider 扩展接口接入，使用工作区已保存的关注词和基础主题，默认无需商业搜索密钥。如另行配置上游 DeepSeek 与定时搜索，OPC 也会读取其归档结果。[TrendRadar](https://github.com/sansan0/TrendRadar)

## 本机运行

工作目录必须是已安装的 TrendRadar 根目录。使用同一 Python 环境或沿用 Windows 启动器的 uv Python 与 PYTHONPATH。调用方需提供与 OPC 服务进程相同的 `OPC_OPPORTUNITY_COLLECTOR_TOKEN`。脚本通过 HTTP 请求头传递令牌，连接地址仅接受明确的本机回环地址。

```text
python <OPC项目>/scripts/opc/collect-opportunity-sources.py --base-url http://127.0.0.1:3188 --interval-minutes 120 --owner-pid <启动器进程号>
```

单次验收使用 `--once`，可加 `--output-dir <临时目录>` 隔离数据。脚本依次检查 OPC 健康状态、读取已保存关注词、抓取订阅并按主题检索。结果写入 TrendRadar 的 `output/rss/YYYY-MM-DD.db` 和 `output/search/YYYY-MM-DD.db`。一项渠道失败时保留成功结果，并在循环模式下一分钟内重试。停止启动器后，等待中的采集器在八秒内退出。每次实际抓取持有文件锁，两个工作进程不会同时写库。

商机发现的「全球热点」打开 [World Monitor 官方看板](https://www.worldmonitor.app/dashboard)。指定 `OPC_TRENDRADAR_DIR` 可覆盖自动发现的本机 TrendRadar 安装路径。

