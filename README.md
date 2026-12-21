# YankAPI

YankAPI 是一个面向 DBX 的 HTTP 接口请求调试插件，提供类似 Postman 的请求编辑、集合、环境和响应查看能力。

## 功能

- HTTP 方法、查询参数、请求头、JSON、文本和 URL 编码表单
- Basic Auth 和 Bearer Token
- URL 查询参数与参数表双向同步
- 常用请求头快捷设置
- 请求体和鉴权标签切换
- cURL 导入与导出
- 请求历史、环境变量和多标签工作台
- Windows x64 和 Linux ARM64 原生 Sidecar

## 开发

项目使用 DBX 官方 Go 插件模板创建。需要 Node.js 22+、Python 3、Go 1.22+ 和 `@dbx-app/plugin-cli`。

```powershell
dbx-plugin dev --port 5190
dbx-plugin package .
```

带原生 Sidecar 的插件需要在目标平台分别打包。详细的 DBX Web 部署、ARM64 构建和测试步骤见 [docs/README.md](docs/README.md)。

## 发布

版本发布由 `.github/workflows/plugin-release.yml` 负责。创建语义化版本 Tag 并发布 GitHub Release 后，Workflow 会按 DBX 官方流程生成各平台未签名候选包、artifact metadata 和 `release-candidates.json`。

`.dbxp` 文件只作为 GitHub Release 资产，不提交到 Git 历史。官方商店签名由 `t8y2/dbx-store` 维护者完成。

## 许可证

Apache-2.0，详见 [LICENSE](LICENSE)。
