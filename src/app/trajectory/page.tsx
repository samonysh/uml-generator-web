'use client';

/**
 * 模型轨迹（Trajectory）页面
 *
 * - 只读页面：不接收用户输入到 LLM，仅用于展示已导入的 log.json。
 * - 兼容两类日志：
 *   1) 透明模式导出的日志（含 turn.trace 字段，含完整的 messages / raw / reasoning）
 *   2) 普通模式导出的旧日志（不含 trace，则展示需求 & 生成的 PUML / notes）
 *
 * 每一轮会额外追加一个「生成结果」虚拟步骤（sentinel step）——它不是真实的 trace 条目，
 * 而是把 Turn 上的 `puml` + 通过 Kroki 现场渲染出的 SVG 拼在右侧详情栏，方便对照过程与产出。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ExportedLog, ExportedTurn, TraceStep } from '@/lib/trace';
import { toDarkSvg } from '@/lib/kroki';

interface LoadedLog {
  fileName: string;
  data: ExportedLog;
}

/** 在原始 trace 末尾追加一个特殊步骤（type === 'result'），用于展示 PUML + SVG。 */
type ViewStep =
  | { kind: 'trace'; data: TraceStep }
  | { kind: 'result'; puml: string; error?: string };

export default function TrajectoryPage() {
  const [log, setLog] = useState<LoadedLog | null>(null);
  const [error, setError] = useState<string>('');
  const [activeTurn, setActiveTurn] = useState<number>(0);
  const [activeStep, setActiveStep] = useState<number>(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const onPickFile = useCallback(() => fileRef.current?.click(), []);

  const onFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      try {
        const text = await f.text();
        const parsed = JSON.parse(text) as Partial<ExportedLog>;
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.turns)) {
          throw new Error('日志文件缺少 turns 数组');
        }
        const normalized: ExportedLog = {
          title: parsed.title || f.name.replace(/\.json$/i, ''),
          exported_at: parsed.exported_at || '',
          transparent: parsed.transparent === true,
          turns: (parsed.turns as ExportedTurn[]).map((t, i) => ({
            id: t.id || `turn_${i}`,
            timestamp: t.timestamp || '',
            requirement: t.requirement || '',
            title: t.title,
            diagramType: t.diagramType,
            notes: t.notes,
            puml: t.puml,
            error: t.error,
            autoFixCount: t.autoFixCount,
            trace: Array.isArray(t.trace) ? t.trace : undefined,
          })),
          finalPuml: parsed.finalPuml,
        };
        setLog({ fileName: f.name, data: normalized });
        setActiveTurn(0);
        setActiveStep(0);
        setError('');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(`导入失败：${msg}`);
      }
    },
    [],
  );

  const clear = useCallback(() => {
    setLog(null);
    setError('');
    setActiveTurn(0);
    setActiveStep(0);
  }, []);

  const currentTurn: ExportedTurn | undefined = log?.data.turns[activeTurn];
  const currentTrace: TraceStep[] = currentTurn?.trace ?? [];

  // 合成视图步骤：trace 步骤 + 末尾的「生成结果」虚拟步骤
  const viewSteps: ViewStep[] = useMemo(() => {
    const steps: ViewStep[] = currentTrace.map((s) => ({ kind: 'trace', data: s }));
    if (currentTurn?.puml) {
      steps.push({ kind: 'result', puml: currentTurn.puml, error: currentTurn.error });
    }
    return steps;
  }, [currentTrace, currentTurn]);

  const currentStep: ViewStep | undefined = viewSteps[activeStep];

  const hasAnyTrace = useMemo(
    () => (log?.data.turns ?? []).some((t) => Array.isArray(t.trace) && t.trace.length > 0),
    [log],
  );

  return (
    <div className="trajectory">
      {!log && (
        <div className="page">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>模型轨迹</h2>
            <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
              导入生成器「打包下载」得到的 <code>*-log.json</code> 文件，即可查看模型的对话与思考过程。
              <br />
              开启右上角菜单中的 <b>透明模式</b> 后，导出的日志会包含完整的 LLM 调用 messages、原始输出、
              reasoning（若模型返回）、Kroki 校验结果等，用于轨迹分析。旧格式（不含 trace）也可正常导入，
              仅会展示每一轮的需求与最终生成结果。
            </p>
            {error && (
              <div
                className="warn-box"
                style={{
                  background: 'var(--err-bg)',
                  border: '1px solid var(--err-border)',
                  color: 'var(--err-fg)',
                }}
              >
                {error}
              </div>
            )}
            <div className="row wrap" style={{ marginTop: 12 }}>
              <button className="primary" onClick={onPickFile}>
                选择日志文件…
              </button>
              <div className="hint" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                只在浏览器本地解析，不会上传。
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={onFileChange}
            />
          </div>
        </div>
      )}

      {log && (
        <div className="trajectory-layout">
          {/* 左：轮次列表 */}
          <aside className="traj-side">
            <div className="traj-side-head">
              <div className="traj-side-title" title={log.data.title}>
                {log.data.title || '(未命名)'}
              </div>
              <button onClick={clear} title="导入其它日志">
                更换
              </button>
            </div>
            <div className="traj-side-meta">
              {log.fileName}
              {log.data.exported_at && (
                <>
                  <br />
                  导出：{new Date(log.data.exported_at).toLocaleString()}
                </>
              )}
              <br />
              轨迹：{hasAnyTrace ? '含透明模式详细过程' : '仅普通日志（无 trace）'}
            </div>
            <div className="traj-turn-list">
              {log.data.turns.map((t, i) => (
                <button
                  key={t.id || i}
                  className={`traj-turn-item ${i === activeTurn ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTurn(i);
                    setActiveStep(0);
                  }}
                >
                  <div className="traj-turn-item-title">
                    #{i + 1} · {t.title || t.diagramType || '未命名轮次'}
                  </div>
                  <div className="traj-turn-item-req">
                    {(t.requirement || '').slice(0, 60) || '(无需求文本)'}
                  </div>
                  <div className="traj-turn-item-meta">
                    {Array.isArray(t.trace) && t.trace.length > 0
                      ? `${t.trace.length} 步 trace`
                      : '无 trace'}
                    {t.puml ? ' · 有生成结果' : ''}
                    {t.error ? ' · 有错误' : ''}
                  </div>
                </button>
              ))}
            </div>
          </aside>

          {/* 中：步骤列表 */}
          <section className="traj-steps">
            <div className="traj-steps-head">
              <b>轮次 #{activeTurn + 1}</b>
              {currentTurn?.diagramType && (
                <span className="badge">{currentTurn.diagramType}</span>
              )}
              {currentTurn?.autoFixCount ? (
                <span className="badge" style={{ background: 'var(--warn-bg)', color: 'var(--warn-fg)' }}>
                  自动修复 {currentTurn.autoFixCount} 次
                </span>
              ) : null}
            </div>
            <div className="traj-steps-scroll">
              <div className="traj-steps-req">
                <div className="traj-label">用户需求</div>
                <div className="traj-req-body">{currentTurn?.requirement || '(无)'}</div>
              </div>
              {currentTurn?.notes && (
                <div className="traj-steps-req">
                  <div className="traj-label">模型 notes</div>
                  <div className="traj-req-body">{currentTurn.notes}</div>
                </div>
              )}
              <div className="traj-label traj-step-list-label">调用步骤</div>
              {viewSteps.length === 0 ? (
                <div className="empty-state" style={{ padding: 24 }}>
                  该轮既没有 trace 也没有生成结果可展示。
                </div>
              ) : (
                <div className="traj-step-list">
                  {viewSteps.map((s, i) => (
                    <button
                      key={i}
                      className={`traj-step-item ${i === activeStep ? 'active' : ''}`}
                      onClick={() => setActiveStep(i)}
                    >
                      {s.kind === 'trace' ? (
                        <>
                          <div className="traj-step-item-title">
                            {stepIcon(s.data.step)} 步骤 {s.data.index} · {stepLabel(s.data.step)}
                          </div>
                          <div className="traj-step-item-meta">
                            {s.data.durationMs} ms
                            {s.data.kroki
                              ? s.data.kroki.ok
                                ? ' · Kroki OK'
                                : ` · Kroki ${s.data.kroki.status}`
                              : ''}
                            {s.data.error ? ' · 错误' : ''}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="traj-step-item-title">🖼 生成结果 · PUML + SVG</div>
                          <div className="traj-step-item-meta">
                            点击在右侧查看最终代码与图像
                          </div>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 右：单步详情 */}
          <section className="traj-detail">
            {!currentStep ? (
              <div className="empty-state" style={{ padding: 40 }}>
                {viewSteps.length === 0
                  ? '当前轮次没有可展示的内容。'
                  : '在中间列选择一个步骤查看详情。'}
              </div>
            ) : currentStep.kind === 'trace' ? (
              <StepDetail step={currentStep.data} />
            ) : (
              <ResultDetail puml={currentStep.puml} error={currentStep.error} />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function stepIcon(s: TraceStep['step']): string {
  switch (s) {
    case 'llm_initial':
      return '🧠';
    case 'llm_refinement':
      return '🛠';
    case 'kroki_check':
      return '🔍';
    case 'kroki_recheck':
      return '🔁';
  }
}

function stepLabel(s: TraceStep['step']): string {
  switch (s) {
    case 'llm_initial':
      return 'LLM 初次生成';
    case 'llm_refinement':
      return 'LLM 语法修复';
    case 'kroki_check':
      return 'Kroki 校验';
    case 'kroki_recheck':
      return 'Kroki 复检';
  }
}

function StepDetail({ step }: { step: TraceStep }) {
  return (
    <div className="traj-detail-body">
      <div className="traj-detail-head">
        <div className="traj-detail-title">
          {stepIcon(step.step)} 步骤 {step.index} · {stepLabel(step.step)}
        </div>
        <div className="traj-detail-meta">
          {step.model ? <span>模型：{step.model}</span> : null}
          <span>用时：{step.durationMs} ms</span>
          {step.finishReason ? <span>finish：{step.finishReason}</span> : null}
        </div>
        <div className="traj-detail-meta">
          {step.startedAt && <span>开始：{new Date(step.startedAt).toLocaleTimeString()}</span>}
          {step.finishedAt && <span>结束：{new Date(step.finishedAt).toLocaleTimeString()}</span>}
        </div>
      </div>

      {step.error && (
        <Section title="错误" tone="err">
          <pre className="traj-pre">{step.error}</pre>
        </Section>
      )}

      {step.messages && step.messages.length > 0 && (
        <Section title={`调用入参 messages（${step.messages.length}）`} defaultOpen>
          <div className="traj-msgs">
            {step.messages.map((m, i) => (
              <MessageItem key={i} role={m.role} content={m.content} />
            ))}
          </div>
        </Section>
      )}

      {step.reasoning && (
        <Section title="模型思考过程 (reasoning)" tone="ok" defaultOpen>
          <pre className="traj-pre">{step.reasoning}</pre>
        </Section>
      )}

      {step.raw && (
        <Section title="模型输出 raw" defaultOpen>
          <pre className="traj-pre">{step.raw}</pre>
        </Section>
      )}

      {step.usage && (
        <Section title="token 用量 usage">
          <pre className="traj-pre">{JSON.stringify(step.usage, null, 2)}</pre>
        </Section>
      )}

      {step.kroki && (
        <Section
          title={`Kroki 校验 · HTTP ${step.kroki.status}`}
          tone={step.kroki.ok ? 'ok' : 'err'}
          defaultOpen={!step.kroki.ok}
        >
          {step.kroki.ok ? (
            <div>渲染成功。</div>
          ) : (
            <pre className="traj-pre">{step.kroki.errorHead || '(无错误详情)'}</pre>
          )}
        </Section>
      )}
    </div>
  );
}

/**
 * 「生成结果」步骤详情：
 * - 上：最终 PUML 代码
 * - 下：调用 /api/render 生成的 SVG（同一个 Kroki 端点，浏览器本地不需要 Java）
 * 支持浅/深切换。
 */
function ResultDetail({ puml, error }: { puml: string; error?: string }) {
  const [lightSvg, setLightSvg] = useState<string>('');
  const [darkSvg, setDarkSvg] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [renderError, setRenderError] = useState<string>('');
  const [view, setView] = useState<'code' | 'light' | 'dark'>('light');

  useEffect(() => {
    let cancelled = false;
    setLightSvg('');
    setDarkSvg('');
    setRenderError('');
    if (!puml) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    (async () => {
      try {
        const res = await fetch('/api/render', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ puml }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `渲染失败：HTTP ${res.status}`);
        if (cancelled) return;
        const svg = data.svg as string;
        setLightSvg(svg);
        setDarkSvg(toDarkSvg(svg));
        setStatus('ok');
      } catch (err) {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : String(err));
        setStatus('error');
        setView('code');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [puml]);

  return (
    <div className="traj-detail-body">
      <div className="traj-detail-head">
        <div className="traj-detail-title">🖼 生成结果</div>
        <div className="traj-detail-meta">
          <span>该轮最终产出的 PlantUML 代码与 Kroki 渲染 SVG</span>
        </div>
        <div className="traj-result-tabs">
          <button
            className={`tab ${view === 'code' ? 'active' : ''}`}
            onClick={() => setView('code')}
          >
            PUML 代码
          </button>
          <button
            className={`tab ${view === 'light' ? 'active' : ''}`}
            onClick={() => setView('light')}
            disabled={!lightSvg}
          >
            浅色 SVG
          </button>
          <button
            className={`tab ${view === 'dark' ? 'active' : ''}`}
            onClick={() => setView('dark')}
            disabled={!darkSvg}
          >
            深色 SVG
          </button>
        </div>
      </div>

      {error && (
        <Section title="该轮 turn.error" tone="err" defaultOpen>
          <pre className="traj-pre">{error}</pre>
        </Section>
      )}

      {status === 'loading' && (
        <div className="empty-state" style={{ padding: 24 }}>
          <span className="spinner" style={{ marginRight: 8 }} />
          正在通过 Kroki 渲染当前 PUML…
        </div>
      )}

      {status === 'error' && (
        <Section title="Kroki 渲染失败" tone="err" defaultOpen>
          <pre className="traj-pre">{renderError}</pre>
        </Section>
      )}

      {view === 'code' && (
        <pre className="traj-pre traj-result-code">{puml}</pre>
      )}
      {view === 'light' && lightSvg && (
        <div
          className="traj-result-svg"
          dangerouslySetInnerHTML={{ __html: lightSvg }}
        />
      )}
      {view === 'dark' && darkSvg && (
        <div
          className="traj-result-svg dark"
          dangerouslySetInnerHTML={{ __html: darkSvg }}
        />
      )}
    </div>
  );
}

function Section({
  title,
  tone,
  children,
  defaultOpen = false,
}: {
  title: string;
  tone?: 'ok' | 'err';
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const toneCls = tone === 'ok' ? ' ok' : tone === 'err' ? ' err' : '';
  return (
    <details
      className={`traj-section${toneCls}`}
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="traj-section-head">
        <span className="traj-section-arrow" aria-hidden />
        <span>{title}</span>
      </summary>
      <div className="traj-section-body">{children}</div>
    </details>
  );
}

/**
 * 单条 message 项：
 * - 短内容（≤ 800 字符）直接完全展示；
 * - 长内容默认折叠为 220px 预览（底部渐隐遮罩），点击「展开完整内容」按钮后完全撑开；
 * - 折叠/展开按钮位于 role 标签同一行右侧，配合 content 长度信息（字符数）。
 * 这样避免把上万字符的 SYSTEM prompt 塞进小滚动窗，也不会让页面初次展开时被单条超长消息完全占满。
 */
function MessageItem({ role, content }: { role: string; content: string }) {
  const LONG_THRESHOLD = 800;
  const isLong = content.length > LONG_THRESHOLD;
  const [expanded, setExpanded] = useState(!isLong);
  const collapsed = isLong && !expanded;
  return (
    <div className={`traj-msg${collapsed ? ' collapsed' : ''}`}>
      <div className="traj-msg-role">
        <span>[{role}]</span>
        <span className="traj-msg-len">{content.length.toLocaleString()} chars</span>
        {isLong && (
          <button
            type="button"
            className="traj-msg-toggle"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? '折叠' : '展开完整内容'}
          </button>
        )}
      </div>
      <pre className="traj-pre">{content}</pre>
    </div>
  );
}
