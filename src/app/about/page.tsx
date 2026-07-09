export default function AboutPage() {
  return (
    <div className="page">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>About</h2>
        <p>
          <b>UML Generator Web</b> 是一个基于 Next.js 16（App Router）+ React 19 + TypeScript 的轻量后端应用，将自然语言需求转换为
          uml-diagrams.org 参考风格的 PlantUML 图，并通过 Kroki 渲染为 SVG。项目开源在{' '}
          <a href="https://github.com/samonysh/uml-generator-web" target="_blank" rel="noreferrer">
            github.com/samonysh/uml-generator-web
          </a>
          。
        </p>

        <h3>项目仓库</h3>
        <ul>
          <li>
            源码：{' '}
            <a href="https://github.com/samonysh/uml-generator-web" target="_blank" rel="noreferrer">
              github.com/samonysh/uml-generator-web
            </a>
          </li>
          <li>
            Issues / Feature Requests：{' '}
            <a
              href="https://github.com/samonysh/uml-generator-web/issues"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Issues
            </a>
          </li>
          <li>
            许可协议：{' '}
            <a href="https://opensource.org/licenses/MIT" target="_blank" rel="noreferrer">
              MIT License
            </a>
          </li>
        </ul>

        <h3>核心特性</h3>
        <ul>
          <li>
            <b>模型设置页</b>：本地配置并加密保存 LLM <code>base_url</code> / <code>model_name</code> /{' '}
            <code>token</code>（存储在浏览器 localStorage），支持凭据的导入 / 导出。
          </li>
          <li>
            <b>UML 生成页</b>：左侧多轮对话式需求输入，右侧同步展示 PlantUML 源码、浅色 SVG 与深色 SVG。
          </li>
          <li>
            <b>LLM 调用</b>：基于 OpenAI SDK 的 <code>chat/completions</code> 协议，通过 Next.js API Route
            代理转发，token 不会被静态打包进前端 bundle。
          </li>
          <li>
            <b>PlantUML 生成流程</b>：识别图类型 → 生成带强制 monochrome 前导块的 PlantUML 源 → 交由 Kroki
            渲染，完整遵循 plantuml-skill 规范。
          </li>
          <li>
            <b>SVG 渲染</b>：通过{' '}
            <a href="https://kroki.io" target="_blank" rel="noreferrer">
              kroki.io
            </a>{' '}
            完成 PlantUML → SVG，服务端注入 <code>&lt;style&gt;</code> 生成深色主题版本。
          </li>
          <li>
            <b>下载</b>：支持单独导出 <code>.puml</code> / SVG，或打包下载（包含 puml、浅色/深色 SVG、以及记录
            每轮对话的 <code>log.json</code>）。
          </li>
          <li>
            <b>多轮优化</b>：后续输入会将当前 <code>.puml</code> 与新需求一并交给 LLM，让其在现有代码上迭代修改。
          </li>
        </ul>

        <h3>对外 REST API</h3>
        <p>
          除面向前端的内部路由外，本服务还在 <code>/api/v1/plantuml/*</code> 下提供一组稳定版 REST 接口，
          任何 Agent / IDE 插件都可直接调用：
        </p>
        <ul>
          <li>
            <code>POST /api/v1/plantuml/generate</code> — 自然语言 → PlantUML（可选返回 SVG）
          </li>
          <li>
            <code>POST /api/v1/plantuml/render</code> — PlantUML → 浅色 / 深色 / 双主题 SVG
          </li>
          <li>
            <code>GET /api/v1/plantuml/render</code> — 通过查询参数直出 <code>image/svg+xml</code>，可内嵌
            <code>&lt;img&gt;</code> 或 Markdown
          </li>
          <li>
            <code>POST /api/v1/plantuml/validate</code> — 校验源码是否可渲染
          </li>
          <li>
            <code>POST /api/v1/plantuml/encode</code> — Kroki 规范的 deflate + base64url 编码
          </li>
          <li>
            <code>POST /api/v1/plantuml/dark</code> — 浅色 SVG → 深色 SVG 转换
          </li>
          <li>
            <code>GET /api/v1/health</code> — 健康检查
          </li>
        </ul>

        <h3>与 plantuml-skill 的关系</h3>
        <p>
          本项目是{' '}
          <a href="https://github.com/samonysh/plantuml-skill" target="_blank" rel="noreferrer">
            plantuml-skill
          </a>
          （同名 Skill 也发布在{' '}
          <a href="https://clawhub.ai/samonysh/skills/plantuml-skill" target="_blank" rel="noreferrer">
            ClawHub
          </a>
          ）的 <b>Web 化承载与在线服务实现</b>：
        </p>
        <ul>
          <li>
            <b>plantuml-skill</b>：定义「自然语言 → PlantUML」流水线的 system prompt、图类型识别、
            uml-diagrams.org monochrome 前导块、结构化 JSON 输出协议以及 Kroki 校验 / 自愈循环等约定。
          </li>
          <li>
            <b>uml-generator-web（本项目）</b>：把该 Skill 规范工程化落地为一个可部署的 Next.js 应用与稳定版 REST API
            （<code>/api/v1/plantuml/*</code>），任何遵循 plantuml-skill 规范的 Agent / IDE 插件都可直接调用。
          </li>
        </ul>
        <p>
          简言之：<b>plantuml-skill 定义「怎么生成」，本项目负责「怎么在线跑起来」</b>。
        </p>

        <h3>技术栈</h3>
        <ul>
          <li>Next.js 16（App Router）+ React 19 + TypeScript</li>
          <li>OpenAI SDK 兼容协议（chat/completions）</li>
          <li>Kroki（PlantUML -> SVG 渲染）</li>
          <li>Vitest（单元 / 集成测试）</li>
          <li>Vercel Serverless 部署适配（<code>maxDuration</code> / <code>runtime = &apos;nodejs&apos;</code>）</li>
        </ul>

        <h3>最新更新</h3>
        <ul>
          <li>发布流水线自动化：新增 <code>scripts/release.py</code>，通过环境变量统一编排预检 / 质量门槛 / 打包 / git push / GitHub Release。</li>
          <li>透明模式与模型轨迹页：新增透明模式开关与只读的模型轨迹回放页，支持完整记录并回放 LLM 调用链路。</li>
          <li>项目导入 / 导出：顶栏菜单支持导入历史 <code>log.json</code> 继续迭代。</li>
          <li>深色模式与响应式顶栏：新增 light / dark 主题切换（自动读取系统偏好），顶栏在窄屏下自动折叠。</li>
          <li>页面展示改进：统一卡片、按钮、代码块在两种主题下的对比度与间距。</li>
          <li>
            导航栏按钮重设计：重排顶栏操作区，「新建项目」通过 URL 参数触发生成器页面 state reset，在 Vercel
            生产环境下也能稳定清空客户端 state。
          </li>
        </ul>

        <h3>License</h3>
        <p>
          本项目采用{' '}
          <a href="https://opensource.org/licenses/MIT" target="_blank" rel="noreferrer">
            MIT License
          </a>{' '}
          开源，详见仓库根目录的 <code>LICENSE</code> 文件。
        </p>

        <p style={{ color: 'var(--text-muted)' }}>
          ⚠ 使用远程 Kroki 会将 PlantUML 源码 POST 到 kroki.io。请勿在包含机密业务逻辑的场景下使用。
        </p>
      </div>
    </div>
  );
}
