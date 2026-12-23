# YankAPI

YankAPI 是一款 DBX HTTP 接口调试插件。你可以在工作台里编辑请求、切换环境、查看响应，并将常用请求保存到集合。安装后无需另装 Go、Node.js 或 HTTP 代理。

## 下载安装

按 **运行 DBX 的主机** 选择安装包。使用 DBX Web 时，请看服务端或容器的系统和架构。即使从 Windows 浏览器访问 Linux 服务器，也应下载 Linux 包。

| 系统 | 处理器架构 | v0.1.3 未签名开发包 |
| --- | --- | --- |
| Windows | x64 | [windows-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/com.yank.api-0.1.3-windows-x64.dbxp) |
| Linux | x86_64 | [linux-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/com.yank.api-0.1.3-linux-x64.dbxp) |
| Linux | ARM64（aarch64） | [linux-arm64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/com.yank.api-0.1.3-linux-arm64.dbxp) |
| macOS | Intel | [darwin-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/com.yank.api-0.1.3-darwin-x64.dbxp) |
| macOS | Apple 芯片 | [darwin-arm64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/com.yank.api-0.1.3-darwin-arm64.dbxp) |

> Linux 版从 v0.1.2 起关闭 CGO。麒麟 V10 ARM64（glibc 2.28）请使用上表中的 Linux ARM64 包，勿使用依赖 glibc 2.34 的 v0.1.1 发布包。

1. 对照 [v0.1.3 校验清单](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.3/release-candidates.json)检查下载文件的 SHA-256。
2. 在 DBX 插件中心临时开启“允许安装未签名开发包”，从本地安装 `.dbxp` 后关闭该选项。DBX Web 用户请先阅读[服务端安装步骤](docs/README.md#安装与验收)。
3. 在工具栏或命令面板中选择“打开 YankAPI”，输入请求地址，点击“发送”。

请求由 DBX 主机发出。所有打开的请求会自动缓存，包括密码、Token 和请求头。草稿和环境变量会以明文写入插件数据目录，请仅在可信的单用户环境中使用。

## 功能

- 项目分组和两级接口目录，支持跨项目移动请求
- 每个项目独立选择一个环境，随时切换或解绑
- 自动恢复打开的标签和未保存的草稿，[查看使用说明](docs/README.md#项目和草稿)
- [批量导入](docs/README.md#导入接口) OpenAPI 3 / Swagger 2 规范文档（JSON、YAML）、Postman Collection v2.0 / v2.1 和环境 JSON
- HTTP 方法、查询参数、请求头、JSON、文本和 URL 编码表单
- Basic Auth 和 Bearer Token
- URL 查询参数与参数表双向同步
- 常用请求头快捷设置
- 请求体和鉴权标签切换
- cURL 导入与导出
- 请求历史、环境变量和多标签工作台
- 状态码、响应头、JSON 格式化、耗时和响应大小

## 开发

项目采用 DBX 官方 Go 插件模板的目录结构。开发需要 Node.js 22+、Go 1.22+ 和 `@dbx-app/plugin-cli`，运行安装包测试还需要 Python 3。

```powershell
dbx-plugin dev --port 5190
dbx-plugin package .
```

本地打包只生成当前平台的原生后端和界面资源。详见[构建与测试指南](docs/README.md#重新构建)。

## 发布

发布 GitHub Release 后，[发布工作流](.github/workflows/plugin-release.yml)调用 DBX 官方工作流，分别构建五个平台的候选包。[v0.1.3 发布页](https://github.com/YankJun/dbx-plugin-yank-api/releases/tag/v0.1.3)提供五份 `.dbxp` 和一份汇总文件 `release-candidates.json`。

`.dbxp` 文件只作为 GitHub Release 资产，不提交到 Git 历史。官方商店签名由 `t8y2/dbx-store` 维护者完成。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
