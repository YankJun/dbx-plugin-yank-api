# YankAPI 0.1.5

插件 ID 为 `com.yank.api`，发布者为 `yank`。DBX 工作台负责编辑和显示，运行在 DBX 主机上的 Go 进程负责发送请求。安装后无需另外部署 HTTP 代理或安装 Go、Node.js。

## 麒麟服务器兼容性

YankAPI 的 Linux 后端采用静态构建，目的是支持部分 **glibc 低于 2.28** 的麒麟服务器。先确认 DBX 在目标环境中可以正常启动，再在运行 DBX 的主机或容器中检查系统信息。

```sh
uname -m
getconf GNU_LIBC_VERSION
```

架构决定下载哪个包。例如，输出 `aarch64` 和 `glibc 2.27` 时，选择 v0.1.5 的 Linux ARM64 包。glibc 恰好为 2.28 的 ARM64 服务器也选择同一份包。

已检查 v0.1.4 两份 Linux 发布包的 ELF 文件，均无动态加载器和 glibc 版本依赖。此检查只覆盖插件后端。对于 glibc 低于 2.28 的麒麟服务器，仍需在目标环境验证 DBX 加载、DNS 解析和 HTTPS 证书信任。

## 安装与验收

从[下载表](../README.md#下载安装)获取与 DBX 主机匹配的未签名开发包。

| DBX 运行环境 | 目标标识 | 选包提示 |
| --- | --- | --- |
| Windows x64 | `windows-x64` | 适用于 x64 版 DBX |
| Linux x86_64 | `linux-x64` | 在服务端确认架构 |
| Linux aarch64 | `linux-arm64` | v0.1.5 关闭 CGO。麒麟 V10 用户可参阅[静态构建说明](#麒麟-v10-静态构建) |
| macOS Intel | `darwin-x64` | 适用于 Intel 版 DBX |
| macOS Apple 芯片 | `darwin-arm64` | 适用于原生 ARM64 版 DBX |

1. 用 Windows 的 `Get-FileHash`、Linux 的 `sha256sum` 或 macOS 的 `shasum -a 256` 计算安装包摘要。GitHub 发布包请对照 [release-candidates.json](https://github.com/YankJun/dbx-plugin-yank-api/releases/download/v0.1.5/release-candidates.json) 中相应目标的 `sha256`，本地构建包请对照同次构建的 `.artifact.json`。原生进程使用 DBX 运行账户权限，请确认来源可信。
2. Web 0.6.60 服务默认拒绝未签名包。如需部署此开发包，管理员须在 DBX Web 服务或容器启动环境中设置 `DBX_ALLOW_UNSIGNED_PLUGINS=1`，重启使其生效。安装期间请限制服务访问，安装后恢复原设置并重启。桌面版不需要此服务端设置。
3. 在 DBX 插件中心允许安装未签名开发包，从本地安装对应平台的文件，然后关闭该选项。用工具栏或命令面板中的“打开 YankAPI”进入工作台。
4. 建立一个环境并添加 `baseUrl`，填入从 DBX 主机能访问的测试服务地址。在地址框输入 `{{baseUrl}}/health`，按实际健康检查路径调整，点击发送，检查状态码、耗时、正文和响应头。请求从 DBX 进程所在主机或容器发出，Web 上的 localhost 指向服务器或容器自身。
5. 保存请求后重开插件，确认集合、环境和历史仍在。分别检查 HTTP、使用受信任证书的 HTTPS 和可取消的慢请求。若出现权限错误，确认 DBX 运行账户有数据目录写权限，安装目录允许执行文件。容器需要持久化 DBX 数据目录。

发布工作流覆盖上表五个平台。麒麟 V10 实机、Linux x64 和两种 macOS 环境尚未完成安装验收。

## 项目和草稿

- 升级后，已有集合成为“默认项目”的一级目录，原环境选择随之保留。左侧项目选择器旁的加号用于新建项目，铅笔用于改名和设置环境。
- 在侧栏新建一级目录，悬停在一级目录上可新建子目录。两层目录都能存放请求。在“保存请求”中更改项目或目录即可移动接口。
- 每个项目可绑定一个环境。顶部环境选择器仅切换当前项目的绑定，选“无环境”即可解绑。同一环境如被多个项目共用，修改其变量会影响所有绑定项目。项目环境的同名变量优先于导入目录的默认值。
- 每个项目单独显示标签页和最近 100 条历史摘要。关闭工作台后重新打开，会恢复请求草稿和活动标签。主动关闭标签并确认放弃后，草稿不再恢复。点击“保存”才会更新目录中的收藏。
- **草稿包含明文密码、Token、请求头和请求体。** 请仅在可信的单用户环境中使用。请留意底部缓存状态，整个工作区上限为 4 MiB，写入失败时修改可能无法恢复。

## 导入接口

在工具栏点击“导入”，选择本地文件或粘贴文本，点击“继续”。展开预览中的集合检查请求和转换提醒，确认后才会保存。同名集合和环境自动加序号。导入不会发送请求。

| 来源 | 转换方式 |
| --- | --- |
| OpenAPI 3、Swagger 2 规范文档 | 支持 JSON 和 YAML。按文档标题与首个标签分组，读取路径、查询参数、请求头和请求体。优先使用示例值，缺少正文示例时按模型生成可编辑的样例。 |
| Postman Collection v2.0、v2.1 | 导入集合 JSON，集合名作为一级目录，文件夹路径作为二级目录名，更深的路径用斜杠连接，保留启用的参数、常见鉴权、原始正文和 URL 编码表单。 |
| Postman 环境 | 选择导出的环境 JSON，导入后从顶部环境列表切换。当前环境的同名变量优先于集合默认值。 |
| cURL | 粘贴命令后打开一个待编辑的请求标签页。 |

- 规范文档只解析当前文件中的引用。相对服务地址需填写 `baseUrl`，未提供示例的路径参数会转成 `{{id}}` 等占位符。发送前请核对地址、样例和鉴权值。
- 集合变量保存为“集合名 · 变量”环境。变量值和凭证按明文保存。导入不会执行脚本或读取请求引用的本地文件。脚本、文件上传、multipart、二进制正文和部分高级鉴权无法自动转换。
- 单个文档上限 8 MiB，转换后整个工作区仍受 4 MiB 限制。解析通过内置的 js-yaml 4.3.3 在本地完成，[许可证](../assets/js-yaml-LICENSE.txt)随包提供。

## 导出项目接口文档

在侧栏选中项目，点击顶部“导出文档”。展开目录核对接口名称、方法和路径，选择格式后点击“导出”。导出范围包含空目录和所有已保存接口。要包含尚在编辑的内容，请先将请求保存到目录。

| 格式 | 用途 |
| --- | --- |
| JSON、YAML | 生成 OpenAPI 3.0.3 文档。目录路径保存在标签中，同一方法和路径的其他请求保存在 `x-yank-variants`，缺少地址的请求保存在 `x-yank-unresolved`。部分工具会忽略扩展字段。 |
| Markdown | 按目录列出每条请求及字段表，便于阅读和版本管理。 |
| Word | 生成可编辑的 `.docx`，包括项目概览、可跳转目录、分级标题和字段表。 |

字段类型由保存的请求推断。文档保留鉴权方式，省略凭证、参数值和请求体示例，不展开环境变量。分享前请检查名称、路径及字段名中是否含有敏感信息。当前只确认路径参数必填，未记录响应模型。

## 图片响应

接口返回图片时，点击“图片预览”查看图片，悬停可查看原始分辨率。切换到“Base64”查看编码。两个标签下的复制按钮都复制纯 Base64，不含数据地址前缀。超过 10 MiB 的图片会提示截断，无法预览或复制完整编码。

## 使用范围

- 支持多标签、集合和环境。Ctrl+Enter 发送，Ctrl+S 保存。
- 地址栏和参数表双向同步，支持重复键、空值和 `{{变量}}`。编辑参数时自动编码，地址中的 `#` 片段保留在编辑器中。打开旧集合时会合并原先单独保存的参数。
- 请求头支持快速添加 Content-Type、Accept、Authorization、Cookie、User-Agent、Cache-Control、Accept-Language 和 X-API-Key。已有同名请求头时定位到对应行，保留已填的值。
- 请求体用标签切换无、JSON、文本或 URL 编码表单。鉴权用标签切换无、Bearer 或 Basic。
- 默认超时 30 秒，可调整至 1 到 300 秒。仅自动跟随同源重定向。响应保留前 10 MiB，非 UTF-8 内容显示为 Base64。图片超过上限时无法预览或复制完整编码。检查大整数等精确值请看原文。
- cURL 支持常见的引号、换行、方法、头、数据和鉴权选项。导入不会执行命令，不支持本地文件上传。导出会展开变量，复制前请检查凭证。导出内容不包含超时与重定向策略。
- `DBX_PLUGIN_DATA_DIR/workspace.json` 存放项目、目录、环境、草稿和各项目最近 100 条历史摘要，文件上限 4 MiB。不同主机各自保存。仅适用于可信单用户环境。请求和变量明文保存，历史摘要包含名称及去除查询串的路径，不保留响应。点击历史会打开当前已保存的请求或根据摘要新建请求。敏感信息不宜放在名称或路径中。
- 开发宿主未提供数据目录时，使用 `.dbx-dev/plugin-data/com.yank.api`。开发日志可能包含完整请求，仅使用测试数据。

## 重新构建

准备 Go 1.22+、Node.js 22+ 和 DBX 官方 CLI。在目标平台的项目根目录执行以下命令。CLI 会按当前主机的系统和架构在 `dist/` 中生成一份未签名 `.dbxp` 和对应的 `.artifact.json`。

```sh
npx @dbx-app/plugin-cli@0.1.11 package .
```

发布 GitHub Release 时，[发布工作流](../.github/workflows/plugin-release.yml)会在五个平台分别构建并汇总校验信息。以下命令用于本地构建和兼容性验证。

### Windows 本地构建

已在 `.tools/` 准备好 Go 和 CLI 时，可在 PowerShell 中执行以下命令。该目录未随源码发布，普通克隆可直接使用上面的 `npx` 命令。

```powershell
$env:PATH = "$PWD\.tools\go\bin;$PWD\.tools\node_modules\.bin;$env:PATH"
$env:CGO_ENABLED = "0"
dbx-plugin.cmd package .
```

### 麒麟 V10 静态构建

GitHub 的 v0.1.1 Linux ARM64 后端依赖 `GLIBC_2.34`，无法在 glibc 2.28 上直接运行。v0.1.2 起发布工作流已关闭 Linux CGO。自行构建时，请在具备 Go 1.24+ 和官方 CLI 的 Linux ARM64 构建机或模拟机中关闭 CGO，使用 ARMv8.0 目标构建。构建机可以独立于线上 DBX Web 服务器。

```sh
CGO_ENABLED=0 GOARM64=v8.0 dbx-plugin package .
unzip -p dist/com.yank.api-0.1.5-linux-arm64.dbxp bin/linux-arm64/dbx-plugin-yank-api > dist/yankapi-arm64
readelf -lW dist/yankapi-arm64
readelf -V dist/yankapi-arm64
```

检查程序头中没有 `INTERP` 或 `DYNAMIC` 段，版本信息中没有 `GLIBC_` 依赖。通过后安装本次生成的 `.dbxp`，再按上面的步骤验证请求和持久化。

### 测试

在项目根目录运行 Node.js 测试，覆盖请求构造、图片识别、接口导入、文档导出、项目分组和草稿恢复。

```sh
node --test tests/*.test.mjs
```

发布前请按[安装与验收](#安装与验收)在目标平台验证安装包。修改版本时同步更新 `manifest.json` 和 `backend/main.go`。

## 参考

- [DBX 插件开发文档](https://dbxio.com/cn/docs/plugin-development)
- [DBX Web 0.6.60 插件路由与安装开关](https://github.com/t8y2/dbx/blob/v0.6.60/crates/dbx-web/src/routes/plugins.rs)
- [DBX HTTP Client](https://github.com/renpengkai/dbx-plugin-http-client)
- [Warren Polaris API v1.2.11](https://github.com/nianshengmei/warren-polaris-api/tree/v1.2.11)

第三方许可包括 [Lucide 图标](../assets/lucide-LICENSE.txt)、[js-yaml](../assets/js-yaml-LICENSE.txt) 和 [docx](../assets/docx-LICENSE.txt)。
