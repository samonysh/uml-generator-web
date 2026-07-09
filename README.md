# UML Generator Web

一个基于 Next.js 16（App Router）+ React 19 + TypeScript 的轻量后端应用，将自然语言需求转换为 uml-diagrams.org 风格的 PlantUML 图，并通过 Kroki 渲染为 SVG。

## 与 plantuml-skill 的关系

本项目是 [`plantuml-skill`](https://github.com/samonysh/plantuml-skill)（同名 Skill 也发布在 [ClawHub](https://clawhub.ai/samonysh/skills/plantuml-skill)）的 **Web 化承载与在线服务实现**：

- **plantuml-skill**：一份 Skill 规范，定义了「自然语言 -> PlantUML」这条流水线的 system prompt、图类型识别、uml-diagrams.org monochrome 前导块、结构化 JSON 输出协议、以及 Kroki 校验/自愈循环等约定。
- **uml-generator-web（本项目）**：把该 Skill 的规范工程化落地为一个可部署的 Next.js 应用与稳定版 REST API。其 [`src/lib/prompts.ts`](src/lib/prompts.ts) 完整遵循 plantuml-skill 的 prompt 规范，`/api/v1/plantuml/*` 则以 HTTP 接口的形式对外暴露该 Skill 的能力。

换句话说：**plantuml-skill 定义"怎么生成"，本项目负责"怎么在线跑起来"**。任何遵循 plantuml-skill 规范的 Agent / IDE 插件都可以直接调用本服务的 REST API 完成端到端生成与渲染。

## 特性

- **模型设置页**：本地配置并加密保存 LLM `base_url` / `model_name` / `token`（存储在浏览器 localStorage）。支持导出加密凭据文件后重新导入。
- **UML 生成页**：左侧为多轮对话式需求输入容器，右侧展示生成的 PlantUML 代码 / 浅色 SVG / 深色 SVG。
- **透明模式（Transparent Mode）**：开启后 `/api/generate` 会返回每一步的完整 trace（LLM 调用入参、reasoning、原始输出、token 用量、Kroki 校验结果），并随导出的 `log.json` 一起保存，便于在「模型轨迹」页回放与排查。关闭后行为与旧版本完全一致。
- **模型轨迹页**：只读页面，导入 `log.json` 即可逐轮回放需求、生成的 PUML 以及（透明模式下）完整调用链路。
- **项目导入 / 导出**：顶栏菜单可一键导入历史 `log.json` 继续迭代，也可随时导出当前项目的全部对话与产物。
- **LLM 调用**：基于 OpenAI SDK 的 `chat/completions` 协议，通过 Next.js API Route 代理（token 不会静态打包进前端 bundle）。
- **PlantUML 生成流程**：完整遵循 `plantuml-skill` 规范，包括强制的 uml-diagrams.org monochrome 前导块、diagram type 推断、结构化 JSON 输出。
- **SVG 渲染**：通过 [kroki.io](https://kroki.io) 完成 PlantUML->SVG 渲染，服务端注入 `<style>` 生成深色主题版本。
- **下载**：单独下载 `.puml` / 单独 SVG；打包下载包含 `.puml`、浅色/深色 SVG、以及记录每一轮对话（时间戳、需求、生成结果，透明模式下含 trace）的 `log.json`。
- **多轮优化**：后续输入会将当前 `.puml` 及需求一并发送给 LLM，让 LLM 在现有代码基础上修改并重新渲染。

## 最新更新

- **发布流水线自动化**：新增 [`scripts/release.py`](scripts/release.py)，通过环境变量统一编排预检 / 质量门槛 / 打包 / git push / GitHub Release，详见下方 [发布流程](#发布流程release)。
- **透明模式与模型轨迹页**：新增透明模式开关与只读的模型轨迹回放页，支持完整记录并回放 LLM 调用链路。
- **项目导入 / 导出**：顶栏菜单支持导入历史 `log.json` 继续迭代。
- **深色模式与响应式顶栏**：light / dark 主题切换（自动读取系统偏好），全站色彩迁移到主题变量；顶栏在窄屏下自动折叠。
- **页面展示改进**：整理 `globals.css`，统一卡片、按钮、代码块在两种主题下的对比度与间距。
- **导航栏按钮重设计**：重排顶栏操作区，主入口"新建项目"通过 `?new=<stamp>` 触发生成器页面 state reset，在 Vercel 生产环境下也能稳定清空客户端 state。

## 快速开始

```bash
npm install
npm run dev
```

打开 http://localhost:3000 ，先到「模型设置」页填写你的 LLM 凭据，再前往「生成器」页输入需求。

## 技术栈

- Next.js 16（App Router）+ React 19 + TypeScript
- OpenAI SDK 兼容协议（`chat/completions`）
- Kroki（PlantUML -> SVG 渲染）
- Vitest（单元 / 集成测试）
- Vercel Serverless 部署（`maxDuration` / `runtime = 'nodejs'`）

## 部署到 Vercel

本项目已完成 Vercel 部署适配，可直接 zero-config 部署。

### 一键部署

1. 把本目录（`uml-generator-web`）推送到 GitHub / GitLab / Bitbucket。
2. 在 Vercel Dashboard 点击 **New Project -> Import Git Repository**，选中该仓库。
   - 若仓库根目录不是本项目，请在 Vercel 项目配置里把 **Root Directory** 指向 `uml-generator-web`。
3. Framework Preset 自动识别为 **Next.js**，无需改动 Build Command / Output Directory。
4. 点击 **Deploy**。首次构建约 1–2 分钟。

### 环境变量（可选）

| Key | 用途 | 默认 |
| --- | --- | --- |
| `KROKI_BASE_URL` | 自托管 Kroki 服务的 base URL，用于替代 `https://kroki.io` | `https://kroki.io` |

注意：LLM 的 `base_url / model_name / token` 由用户在浏览器里配置并保存于 localStorage，**不需要在 Vercel 端配置任何 LLM 密钥**。

### 已适配的 Vercel 特性

- `next.config.js`：`reactStrictMode` + 关闭 `poweredByHeader`
- `vercel.json`：显式声明 `framework: nextjs`、region（`hnd1`）、每个 API function 的 `maxDuration`（generate=60s，render/validate=30s，encode/dark/health=10s），并给 `/api/*` 强制 `Cache-Control: no-store`
- API Route 声明 `runtime = 'nodejs'`（OpenAI SDK 需要 Node.js runtime，不能用 Edge）、`dynamic = 'force-dynamic'`、`maxDuration`
- `package.json.engines.node >= 20.9.0`
- `.vercelignore` 避免上传 `.git / node_modules / .env.local / tests / scripts / release-artifacts`
- 顶部「新建项目」按钮通过 URL 参数 `?new=<stamp>` 触发生成器页面 state reset（Vercel 生产环境下 `router.refresh` 不会清客户端 state）

### Hobby 计划注意

Vercel Hobby 计划的 Serverless Function 默认 10 秒超时。本项目已通过 `maxDuration = 60`（generate）/ `30`（render）显式声明；Pro 计划允许 300s。若 LLM 响应慢导致 504，请：
- 换更快的模型
- 在「模型设置」里改用速度更快的服务端点
- 升级到 Vercel Pro

## 目录结构

- `src/app/api/generate` - 服务端调用 OpenAI 兼容接口生成 PlantUML（前端内部路由）
- `src/app/api/render` - 服务端调用 Kroki 渲染 SVG（避免浏览器直连的 CORS）
- `src/app/api/v1/**` - 对外的稳定版 REST API（详见下方 [REST API](#rest-api) 章节）
- `src/app/generator` - 主生成器页
- `src/app/trajectory` - 模型轨迹回放页（只读，导入 `log.json`）
- `src/app/settings` - 模型凭据配置页
- `src/app/about` - 项目说明页
- `src/components/TopBar.tsx` - 顶部导航栏（主题切换 / 透明模式 / 新建 / 导入）
- `src/lib/prompts.ts` - plantuml-skill 规范化的 system prompt 和 monochrome 前导块
- `src/lib/crypto.ts` - 凭据的简单加密/解密（本地 XOR + Base64，用于避免明文存储）
- `src/lib/credentials.ts` - 凭据的本地读写、导入/导出
- `src/lib/kroki.ts` - Kroki 编码与深色 SVG 转换
- `src/lib/rest.ts` - REST API 公共错误响应与 JSON body 解析工具
- `src/lib/trace.ts` - 透明模式下的 trace / 导出 log.json 类型定义
- `src/lib/transparentMode.ts` - 透明模式本地开关
- `tests/unit` - 纯函数单测（credentials / crypto / kroki / prompts / rest-api）
- `tests/integration` - 需要网络或真实凭据的集成测试（kroki-network / llm）
- `scripts/release.py` - 发布流水线脚本

## 开发与测试

```bash
npm run lint          # ESLint（flat config）
npm test              # 全量测试
npm run test:unit     # 仅单测（无需外部凭据）
npm run test:integration  # 集成测试（需配置 .env.test.local）
```

集成测试需要 `.env.test.local`（从 [`.env.test.example`](.env.test.example) 拷贝），其中 `TRAE_TESTS_ONLINE=1` 才会真正联网调用 LLM / Kroki。

## REST API

除了给前端页面用的内部路由 `/api/generate` 和 `/api/render`，本服务还提供一组
版本化的对外 REST 接口，挂在 `/api/v1/**` 下。所有响应均为 `application/json`
（除非另有说明），错误统一采用以下结构：

```json
{ "error": { "code": "invalid_request", "message": "...", "details": {} } }
```

### GET `/api/v1/health`

健康检查。返回服务名、API 版本、Kroki 端点和时间戳。

### POST `/api/v1/plantuml/generate`

自然语言 -> PlantUML。需要提供 LLM 凭据（二选一）：

- 请求体 `credentials: { baseUrl, modelName, token }`；或
- 请求头 `X-LLM-Base-Url`、`X-LLM-Model`、`Authorization: Bearer <token>`。

请求体：

```json
{
  "requirement": "画一个订单处理时序图",
  "previousPuml": "@startuml ... @enduml",
  "previousTitle": "订单处理",
  "autoLintFix": true,
  "maxRefinements": 2,
  "includeSvg": false
}
```

响应体：

```json
{
  "title": "订单处理",
  "diagramType": "sequence",
  "puml": "@startuml ... @enduml",
  "notes": "...",
  "raw": "<LLM 原始 JSON>",
  "refinements": [ { "turn": 1, "krokiStatus": 400, "krokiErrorHead": "..." } ],
  "lightSvg": "<svg ...>",
  "darkSvg": "<svg ...>"
}
```

`refinements` 仅当自愈循环真正触发时才出现；`lightSvg` / `darkSvg` 仅当
`includeSvg=true` 且渲染成功时返回。

### POST `/api/v1/plantuml/render`

已有 PlantUML 源码 -> SVG。

```json
{ "puml": "@startuml ... @enduml", "theme": "light" }
```

`theme` 支持 `light` / `dark` / `both`（默认 `light`）。返回 `{ svg }` 或
`{ lightSvg, darkSvg }`。

### GET `/api/v1/plantuml/render`

同上，但通过查询参数触发，并直接返回 `image/svg+xml` 内容体，便于把 URL 内嵌到
`<img src="...">` 或 Markdown。

- `?puml=<原始 PlantUML>&theme=light|dark`
- `?encoded=<Kroki 编码字符串>&theme=light|dark`

### POST `/api/v1/plantuml/validate`

不返回 SVG，仅回答"能不能渲染"。请求体 `{ "puml": "..." }`。响应体：

```json
{ "ok": true }
```

或

```json
{ "ok": false, "status": 400, "error": "<kroki error head>" }
```

（`ok=false` 依然是 HTTP 200，语义为“校验完成但源码无效”。）

### POST `/api/v1/plantuml/encode`

按 Kroki 规范做 deflate + base64url 编码，返回可直接嵌入图片的 URL。

请求体 `{ "puml": "...", "format": "svg" | "png" }`（`format` 默认 `svg`）。
响应体 `{ encoded, format, krokiBase, url }`。

### POST `/api/v1/plantuml/dark`

把 Kroki 直出的浅色 SVG 转成深色版。

- `Content-Type: application/json` -> 请求体 `{ "lightSvg": "..." }`，响应
  `{ "darkSvg": "..." }`
- `Content-Type: image/svg+xml` -> 请求体为原始 SVG 文本，响应体也是 SVG 文本
  （方便流式转换管道）。

### 使用示例

```bash
# 健康检查
curl https://<host>/api/v1/health

# 直接把已有的 PlantUML 渲染成深色 SVG
curl -X POST https://<host>/api/v1/plantuml/render \
  -H "content-type: application/json" \
  -d '{"puml":"@startuml\nA -> B\n@enduml","theme":"dark"}'

# 从自然语言生成 PlantUML（凭据放在头里）
curl -X POST https://<host>/api/v1/plantuml/generate \
  -H "content-type: application/json" \
  -H "authorization: Bearer $LLM_TOKEN" \
  -H "x-llm-base-url: https://api.openai.com/v1" \
  -H "x-llm-model: gpt-4o-mini" \
  -d '{"requirement":"用户下单到发货的时序图","includeSvg":true}'
```

## 隐私提示

- 凭据仅保存在你自己的浏览器本地存储中，服务端只在每次生成请求时短暂读取转发。
- 使用远程 Kroki 渲染会将 PlantUML 源码 POST 到 `kroki.io`。请勿使用含机密业务逻辑的图。

## 发布流程（Release）

发布/更新版本由 [`scripts/release.py`](scripts/release.py) 统一编排，所有可变项通过环境变量传入，避免把敏感参数写死在脚本里。

### 一次性准备

1. 安装并登录 [`gh`](https://cli.github.com/) CLI：
   ```bash
   gh auth login
   ```
2. 拷贝环境变量样板：
   ```bash
   cp .env.release.example .env.release.local
   ```
   然后按需修改 `.env.release.local`（该文件已被 `.gitignore` 忽略）。

### 常用命令

```bash
# 干跑：跑完所有检查，但不 push、不发 release
npm run release:dry

# 正式发布：读取 .env.release.local 后执行完整流水线
npm run release
```

也可以直接调用脚本并使用 CLI 参数覆盖：

```bash
python scripts/release.py --dry-run
python scripts/release.py --skip-tests --skip-lint    # 应急发布，仅跳过部分门槛
RELEASE_VERSION=0.2.0 python scripts/release.py       # 通过环境变量覆盖版本号
```

### 执行步骤

`scripts/release.py` 依次完成：

1. **预检**：工作区必须干净，`gh` 已认证，所有 `RELEASE_INCLUDE_PATHS` 存在。
2. **质量门槛**：`npm run lint` -> `npm test` -> `npm run build`（每一步都可通过 `RUN_LINT=0` / `RUN_TESTS=0` / `RUN_BUILD=0` 关掉）。
3. **版本号**：若 `RELEASE_VERSION` 有值且与当前不同，则改写 `package.json`。
4. **构建 release 包**：把 `RELEASE_INCLUDE_PATHS` 列出的文件打包成 `release-artifacts/<name>-v<version>.tar.gz`。
5. **提交与推送**：如果有版本号变更，自动 `git commit`；然后 `git push` 主分支，创建并推送 `vX.Y.Z` tag。
6. **GitHub Release**：调用 `gh release create` 并上传 tar.gz。

## License

本项目采用 [MIT License](./LICENSE) 开源，详见仓库根目录的 [`LICENSE`](./LICENSE) 文件。
