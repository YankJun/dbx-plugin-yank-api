# YankAPI 0.1.1

插件 ID 为 `com.yank.api`，发布者为 `yank`。两端均使用 DBX 的工作台和本地 Go 进程。插件不需要另外部署 HTTP 代理，也不需要在运行环境安装 Go 或 Node。

## 安装与验收

| 环境 | dist 中的未签名开发包 |
| --- | --- |
| Windows x64 桌面端 0.6.77-beta.20261201.1 | `com.yank.api-0.1.1-windows-x64.dbxp` |
| 麒麟 V10 aarch64，DBX Web 0.6.60 | `com.yank.api-0.1.1-linux-arm64.dbxp` |

1. 在可信环境中用 `Get-FileHash` 或 `sha256sum` 核对安装包与同名 `.artifact.json` 的 SHA-256。安装前确认来源可信，原生进程使用 DBX 运行账户权限。
2. Web 0.6.60 服务默认拒绝未签名包。如需部署此开发包，管理员须在 DBX Web 服务或容器启动环境中设置 `DBX_ALLOW_UNSIGNED_PLUGINS=1`，重启使其生效。安装期间请限制服务访问，安装后恢复原设置并重启。桌面版不需要此服务端设置。
3. 在 DBX 插件中心允许安装未签名开发包，从本地安装对应平台的文件，然后关闭该选项。用工具栏或命令面板中的“打开 YankAPI”进入工作台。
4. 建立一个环境并添加 `baseUrl`，填入从 DBX 主机能访问的测试服务地址。在地址框输入 `{{baseUrl}}/health`，按实际健康检查路径调整，点击发送，检查状态码、耗时、正文和响应头。请求从 DBX 进程所在主机或容器发出，Web 上的 localhost 指向服务器或容器自身。
5. 保存请求后重开插件，确认集合、环境和历史仍在。分别检查 HTTP、使用受信任证书的 HTTPS 和可取消的慢请求。若出现权限错误，确认 DBX 运行账户有数据目录写权限，安装目录允许执行文件。容器需要持久化 DBX 数据目录。

ARM64 包使用 Go 的 Linux ARMv8.0 目标，关闭 CGO。测试检查 ELF 机器类型、权限和动态段。尚未在目标麒麟服务器执行，仍需现场验证内核、证书、DNS、服务账户与插件加载。

## 使用范围

- 支持多标签、集合和环境。Ctrl+Enter 发送，Ctrl+S 保存。
- 地址栏和参数表双向同步，支持重复键、空值和 `{{变量}}`。编辑参数时自动编码，地址中的 `#` 片段保留在编辑器中。打开旧集合时会合并原先单独保存的参数。
- 请求头支持快速添加 Content-Type、Accept、Authorization、Cookie、User-Agent、Cache-Control、Accept-Language 和 X-API-Key。已有同名请求头时定位到对应行，保留已填的值。
- 请求体用标签切换无、JSON、文本或 URL 编码表单。鉴权用标签切换无、Bearer 或 Basic。
- 默认超时 30 秒，可调整至 1 到 300 秒。仅自动跟随同源重定向。响应保留前 1 MiB，非 UTF-8 内容显示为 Base64。检查大整数等精确值请看原文。
- cURL 支持常见的引号、换行、方法、头、数据和鉴权选项。导入不会执行命令，不支持本地文件上传。导出会展开变量，复制前请检查凭证。导出内容不包含超时与重定向策略。
- `DBX_PLUGIN_DATA_DIR/workspace.json` 存放集合、环境和最近 100 条历史摘要，文件上限 4 MiB。不同主机各自保存。仅适用于可信单用户环境。请求和变量明文保存，历史摘要包含名称及去除查询串的路径，不保留响应。点击历史会打开当前已保存的请求或根据摘要新建请求。敏感信息不宜放在名称或路径中。
- 开发宿主未提供数据目录时，使用 `.dbx-dev/plugin-data/com.yank.api`。开发日志可能包含完整请求，仅使用测试数据。

## 重新构建

本项目已按 Go 模板创建，重新打包时在项目根目录执行官方 CLI 0.1.11 的打包命令即可。Go 后端需要分别在 Windows x64 和 Linux ARM64 环境构建。每次都会在 `dist/` 下生成对应平台的未签名 `.dbxp` 和 `.artifact.json`。

在本机 Windows PowerShell 中使用项目内的工具，环境变量仅对当前终端和子进程生效。

```powershell
$env:PATH = "$PWD\.tools\go\bin;$PWD\.tools\node_modules\.bin;$env:PATH"
$env:CGO_ENABLED = "0"
dbx-plugin.cmd package .
```

在具备 Go 和官方 ARM64 CLI 的 Linux ARM64 主机或模拟机中执行以下命令。构建机可以独立于线上 DBX Web 服务器。

```sh
CGO_ENABLED=0 GOARM64=v8.0 dbx-plugin package .
```

本机隔离的 QEMU 环境位于 `.tools/armvm/`。在该目录中运行以下命令可重新生成镜像、打包及回传。请等待 QEMU 正常退出后再运行最后一行。

```powershell
python boot.py
.\bin\qemu-system-aarch64.exe -machine virt -cpu cortex-a72 -accel tcg,thread=multi -smp 4 -m 3072 -kernel Image -initrd init.cpio -append "console=ttyAMA0 panic=1 quiet" -nodefaults -no-reboot -display none -serial file:guest.log -monitor none -nic none
python receive.py
```

回到 Windows 项目根目录，使用 Python 3 和 Node 22+ 测试。

```powershell
python -X utf8 tests/check.py
node --test tests/request.test.mjs
```

注意，原有的 `build.py` 使用自定义交叉打包流程，会覆盖同名 ARM64 包。使用官方流程时请跳过该脚本。测试从实际安装包读取二进制，在 Windows 回环服务上测试请求。修改版本时同步更新 `manifest.json` 和 `backend/main.go`。

## 参考

- [DBX 插件开发文档](https://dbxio.com/cn/docs/plugin-development)
- [DBX Web 0.6.60 插件路由与安装开关](https://github.com/t8y2/dbx/blob/v0.6.60/crates/dbx-web/src/routes/plugins.rs)
- [DBX HTTP Client](https://github.com/renpengkai/dbx-plugin-http-client)
- [Warren Polaris API v1.2.11](https://github.com/nianshengmei/warren-polaris-api/tree/v1.2.11)

Lucide 图标许可见 `assets/lucide-LICENSE.txt`。
