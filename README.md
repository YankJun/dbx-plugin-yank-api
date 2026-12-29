# YankAPI · DBX HTTP 接口调试插件

YankAPI 是一款 [DBX](https://github.com/t8y2/dbx) HTTP 接口调试插件，重点支持**部分 glibc 版本低于 2.28 的麒麟服务器操作系统**。通过 DBX Web，你可以从浏览器发起调试，由麒麟服务器直接请求内网接口。

在这些服务器上，依赖较新 glibc 的插件可能因缺少所需的库版本而无法启动。从 v0.1.2 起，YankAPI 在 Linux 上使用 `CGO_ENABLED=0` 静态构建 Go 后端，无需为该后端升级系统 glibc。

> **兼容范围**　已检查 v0.1.4 的 Linux ARM64 和 x64 发布包，两个后端均无 glibc 动态依赖。尚未在 glibc 低于 2.28 的麒麟服务器上完成实机验收。DBX 本身仍需能在目标系统上运行。

[下载安装](#下载安装) · [麒麟服务器部署指南](docs/README.md#麒麟服务器兼容性) · [项目与草稿](docs/README.md#项目和草稿) · [导入接口](docs/README.md#导入接口)

## 核心能力

### 1. 发送请求与查看响应

- 编辑 URL 时自动填入查询参数，修改参数表时同步更新 URL。
- 快速添加常用请求头，切换 JSON、文本或 URL 编码表单，支持 Basic 和 Bearer 鉴权。
- 支持取消请求、设置超时和跟随同源重定向。可查看状态码、耗时、响应大小、响应头、原文和格式化 JSON。
- v0.1.5 将响应体上限从 1 MiB 提高到 10 MiB。图片响应可直接预览，也可切换到 Base64 标签查看和复制编码。

### 2. 按项目管理接口

- 每个项目可建立两级目录，独立管理标签页、请求历史和环境绑定。支持跨项目移动请求。
- 用 `{{baseUrl}}/orders` 这样的地址复用请求。切换项目环境即可更换服务地址。
- 重开工作台时恢复上次的草稿和活动标签。点击“保存”才会更新目录中的收藏。

### 3. 导入已有接口

| 来源 | 支持内容 |
| --- | --- |
| OpenAPI 3、Swagger 2 | 本地 JSON 或 YAML 规范文档，按标题和标签分组 |
| Postman | Collection v2.0、v2.1 和环境 JSON，保留文件夹路径与集合变量 |
| cURL | 粘贴命令生成请求，也可将当前请求导出为 cURL |

### 4. 导出项目接口文档

点击“导出文档”，一次导出当前项目的两级目录和已保存接口。对接其他工具可选 OpenAPI 3.0.3（JSON 或 YAML），日常维护可选 Markdown，对外交付可选带目录和字段表的 Word 文档。导出时省略参数值和请求体示例，分享前仍需检查名称与路径。详见[导出说明](docs/README.md#导出项目接口文档)。

## 下载安装

按 **运行 DBX 的主机** 选择安装包。使用 DBX Web 时，请看服务端或容器的系统和架构。即使从 Windows 浏览器访问 Linux 服务器，也应下载 Linux 包。

| 系统 | 处理器架构 | v0.1.5 未签名开发包 |
| --- | --- | --- |
| Windows | x64 | [windows-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/com.yank.api-0.1.5-windows-x64.dbxp) |
| Linux | x86_64 | [linux-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/com.yank.api-0.1.5-linux-x64.dbxp) |
| Linux | ARM64（aarch64） | [linux-arm64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/com.yank.api-0.1.5-linux-arm64.dbxp) |
| macOS | Intel | [darwin-x64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/com.yank.api-0.1.5-darwin-x64.dbxp) |
| macOS | Apple 芯片 | [darwin-arm64.dbxp](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/com.yank.api-0.1.5-darwin-arm64.dbxp) |

在麒麟服务器或运行 DBX Web 的容器中执行 `uname -m`。输出 `aarch64` 时选 Linux ARM64，输出 `x86_64` 时选 Linux x64。旧版麒麟请避开依赖 glibc 2.34 的 v0.1.1 Linux ARM64 包。

### 在 DBX 中使用

1. 对照 [v0.1.5 校验清单](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/release-candidates.json)检查下载文件的 SHA-256。
2. 在 DBX 插件中心临时开启“允许安装未签名开发包”，从本地安装 `.dbxp` 后关闭该选项。DBX Web 用户请先阅读[服务端安装步骤](docs/README.md#安装与验收)。
3. 在工具栏或命令面板中选择“打开 YankAPI”，输入请求地址，点击“发送”。

请求从 DBX 主机发出。在 DBX Web 中，`localhost` 指向服务器或容器。运行插件无需另装 Go、Node.js 或 HTTP 代理。

> **隐私提醒**　请求草稿、密码、Token、请求头及环境变量会以明文保存在 DBX 主机上。请仅在可信的单用户环境中使用。

## 项目结构

```text
dbx-plugin-yank-api/
├── manifest.json                     插件标识、权限和工作台入口
├── dbx-plugin.toml                   构建与打包配置
├── assets/                           图标与第三方许可证
├── ui/                               请求编辑、响应预览、项目管理及文档导入导出
├── backend/                          Go 后端，负责 HTTP 请求和工作区持久化
├── tests/                            Node.js 测试
├── docs/README.md                    部署与使用指南
└── .github/workflows/plugin-release.yml
```

## 本地开发与打包

准备 Node.js 22+ 和 Go 1.22+，在项目根目录执行以下命令。

### 运行测试

```sh
node --test tests/*.test.mjs
```

### 启动浏览器调试

```sh
npx @dbx-app/plugin-cli@0.1.11 dev --path . --port 5190
```

### 构建当前平台的安装包

```sh
npx @dbx-app/plugin-cli@0.1.11 package .
```

安装包和校验信息输出到 `dist/`。为旧版麒麟构建时，请按[静态构建步骤](docs/README.md#麒麟-v10-静态构建)关闭 CGO，并检查后端的动态依赖。

## 发布

发布 GitHub Release 后，[发布工作流](.github/workflows/plugin-release.yml)调用 DBX 官方工作流，分别构建五个平台的候选包。[v0.1.5 发布页](https://github.com/YankJun/dbx-plugin-yank-api/releases/tag/v0.1.5)提供五份 `.dbxp` 和一份汇总文件 `release-candidates.json`。

`.dbxp` 文件只作为 GitHub Release 资产，不提交到 Git 历史。官方商店签名由 `t8y2/dbx-store` 维护者完成。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
