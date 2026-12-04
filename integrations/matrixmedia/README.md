# 全网发布

创擎内置矩媒工作台。选择平台并扫码，之后可上传一段 MP4 或最多 9 张图片，确认后立即提交或定时提交。视频号支持视频，抖音、快手和小红书还支持图文。哔哩哔哩在当前上游版本需要交互终端，网页连接暂不可用。各平台可以要求再次扫码，提交成功也仍需平台审核。

在现有快速部署上启用发布引擎：

```sh
docker compose -f docker/docker-compose.quickstart.yml -f docker/docker-compose.matrixmedia.yml up --build -d
```

使用快速部署要求的认证设置和 HTTPS 入口。发布服务使用现有创擎登录，运营者只需用自己的社媒账号扫码。依赖随 `matrixmedia` 镜像构建，发布账号、任务与待发布素材存放于挂载的 `PAPERCLIP_HOME`。保留该数据卷，在单个创擎服务实例中运行定时发布。

已有本机 SAU 环境时，给创擎服务设置 `OPC_MATRIXMEDIA_ENGINE` 为 SAU 的绝对路径。已有的测试账号和素材不会被导入。引擎采用用户提供的 MatrixMedia 项目所用的 [social-auto-upload](https://github.com/dreammis/social-auto-upload/tree/ea113097bd14956975129f0008ecccd221d02218) 版本。
