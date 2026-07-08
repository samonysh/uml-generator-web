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
        <p style={{ color: 'var(--text-muted)' }}>
          ⚠ 使用远程 Kroki 会将 PlantUML 源码 POST 到 kroki.io。请勿在包含机密业务逻辑的场景下使用。
        </p>
      </div>
    </div>
  );
}
