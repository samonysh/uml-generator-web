export default function AboutPage() {
  return (
    <div className="page">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>About</h2>
        <p>
          <b>UML Generator</b> 是一个基于 Next.js + TypeScript 的轻量后端应用，将自然语言需求转换为
          uml-diagrams.org 参考风格的 PlantUML 图。
        </p>
        <ul>
          <li>LLM 调用：基于 OpenAI SDK 的 <code>chat/completions</code> 协议，凭据保存在浏览器本地并做简单加密。</li>
          <li>PlantUML 生成流程遵循 plantuml-skill 规范：识别图类型 → 生成带强制 monochrome 前导块的 PlantUML 源 → 交由 Kroki 渲染。</li>
          <li>SVG 渲染：<a href="https://kroki.io" target="_blank" rel="noreferrer">kroki.io</a>，同时提供明亮与深色两种主题。</li>
          <li>支持导出单个 puml / svg，或打包下载（包含 puml、明亮/深色 SVG 及 JSON 日志）。</li>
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
            uml-diagrams.org monochrome 前导块、结构化 JSON 输出协议、以及 Kroki 校验 / 自愈循环等约定。
          </li>
          <li>
            <b>uml-generator-web（本项目）</b>：把该 Skill 规范工程化落地为一个可部署的 Next.js 应用与稳定版 REST API
            （<code>/api/v1/plantuml/*</code>），任何遵循 plantuml-skill 规范的 Agent / IDE 插件都可直接调用。
          </li>
        </ul>

        <h3>最新更新</h3>
        <ul>
          <li>深色模式与响应式顶栏：新增 light / dark 主题切换（自动读取系统偏好），顶栏在窄屏下自动折叠。</li>
          <li>模型设置页优化：改进凭据输入、导入 / 导出体验及明暗主题下的视觉一致性。</li>
          <li>页面展示改进：统一卡片、按钮、代码块在两种主题下的对比度与间距。</li>
          <li>导航栏按钮重设计：重排顶栏操作区，「新建项目」通过 URL 参数触发生成器页面 state reset。</li>
        </ul>

        <h3>License</h3>
        <p>
          本项目采用 <a href="https://opensource.org/licenses/MIT" target="_blank" rel="noreferrer">MIT License</a>{' '}
          开源，详见仓库根目录的 <code>LICENSE</code> 文件。
        </p>

        <p style={{ color: 'var(--text-muted)' }}>
          ⚠ 使用远程 Kroki 会将 PlantUML 源码 POST 到 kroki.io。请勿在包含机密业务逻辑的场景下使用。
        </p>
      </div>
    </div>
  );
}
