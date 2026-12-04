# 校园照相室

双击 [index.html](index.html) 在浏览器中打开。选择套餐，填入昵称、地点、意向日期与时段，可预览和导出个人文本草稿。该页面完全离线，刷新后会清空表单。套餐价格是演示假设，预约草稿不会写入创擎订单。

证据出处、竞品比较、访谈方案、定价演算和营销草稿见[摄影案例](../../docs/opc/demo-materials.md)。

## 验证

安装主工程开发依赖后，从主工程根目录运行：

```sh
node examples/campus-studio/verify.mjs
```

验证器默认在 Windows 使用已安装的 Edge，其他系统使用 Playwright Chromium。也可以通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定 Chromium 可执行文件。命令末尾可选填截图输出目录；默认使用系统临时目录。

## 图片

本地封面 `graduation.jpg` 摄影为 RUT MIIT，经 Unsplash License 使用。图片不属于 Paperclip 或本案例原创作品。[作者与原图](https://unsplash.com/photos/graduates-throwing-caps-in-celebration-hpRGrfOIybc) · [图片许可](https://unsplash.com/license)
