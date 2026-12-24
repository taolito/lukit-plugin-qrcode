# 二维码（lukit-plugin-qrcode）

面向 [Lukit](https://github.com/taolito/lukit) 的 Fluent 2 二维码解析与生成插件，基于 `@taolito/lukit-plugin-sdk` **v0.2.6** 构建，全程离线本地处理。

## 核心能力

- **智能匹配与原图解析**：
  - 正常链接（`http://`、`https://`、`www.`）通过 `regexCmds` 自动匹配「二维码」并生成二维码。
  - 剪贴板图片（`imageCmd: true`）与图片文件（`fileCmds`：`png / jpg / jpeg / webp / bmp / gif`）自动匹配「二维码」，并通过 Lukit v0.2.6 `attachment.readFile` 直接读取原图分辨率解析。
  - 启动器输入 `截图扫码` / `扫码` / `jietu`（或快捷键 `Alt+Shift+Q`）直接唤起跨多显示器、高 DPI 像素对齐的全屏框选截图解析。
- **双向实时转换**：
  - 左侧输入或编辑文字、链接时，右侧即时重绘可扫描二维码，支持 `L / M / Q / H` 纠错等级、复制图片与保存高清 PNG。
  - 右侧点击二维码区域直接调用系统文件选择器选图、拖入图片、`Ctrl+V` 粘贴或点击「截图解析」，即可解析二维码并将结果回填至左侧。

## 本地开发与打包

```bash
# 本地热重载并自动注册到 Lukit
npm run dev

# 打包为可导入 Lukit 的 .zip 与 SHA-256
npm run pack
```

## 预览截图

![双向转换主界面](assets/preview-main.png)
![图片解析结果](assets/preview-parse.png)
![全屏截图扫码](assets/preview-capture.png)
