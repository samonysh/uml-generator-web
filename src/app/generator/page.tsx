'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import JSZip from 'jszip';
import { loadCredentials } from '@/lib/credentials';
import { toDarkSvg } from '@/lib/kroki';
import { loadTransparentMode } from '@/lib/transparentMode';
import type { TraceStep, ExportedLog } from '@/lib/trace';

interface Turn {
  id: string;
  timestamp: string;
  requirement: string;
  puml?: string;
  title?: string;
  diagramType?: string;
  notes?: string;
  error?: string;
  /** Number of extra LLM turns spent auto-fixing Kroki syntax errors. */
  autoFixCount?: number;
  /** 透明模式下：该轮从 LLM 调用到 Kroki 渲染的完整过程。 */
  trace?: TraceStep[];
}

type ViewTab = 'code' | 'light' | 'dark';

function uid(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export default function GeneratorPage() {
  return (
    <Suspense fallback={<div className="empty-state" style={{ padding: 40 }}>加载中…</div>}>
      <GeneratorInner />
    </Suspense>
  );
}

function GeneratorInner() {
  const searchParams = useSearchParams();
  const resetKey = searchParams.get('new') ?? '';
  const importKey = searchParams.get('import') ?? '';
  const [turns, setTurns] = useState<Turn[]>([]);
  const [title, setTitle] = useState<string>('');
  const [currentPuml, setCurrentPuml] = useState<string>('');
  const [lightSvg, setLightSvg] = useState<string>('');
  const [darkSvg, setDarkSvg] = useState<string>('');
  const [inputText, setInputText] = useState<string>('');
  const [tab, setTab] = useState<ViewTab>('light');
  const [loading, setLoading] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [hasCreds, setHasCreds] = useState(true);
  const [importError, setImportError] = useState<string>('');
  const [transparent, setTransparent] = useState<boolean>(false);
  const [editing, setEditing] = useState<boolean>(false);
  const [editValue, setEditValue] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  const [editError, setEditError] = useState<string>('');
  const turnsEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setHasCreds(loadCredentials() !== null);
    setTransparent(loadTransparentMode());
    // 监听菜单切换（其它页面切换透明模式时，回来后同步一下）
    const onFocus = () => setTransparent(loadTransparentMode());
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    if (!resetKey) return;
    setTurns([]);
    setTitle('');
    setCurrentPuml('');
    setLightSvg('');
    setDarkSvg('');
    setInputText('');
    setTab('light');
    setLoading(false);
    setRendering(false);
    setImportError('');
    setEditing(false);
    setEditValue('');
    setEditError('');
  }, [resetKey]);

  useEffect(() => {
    if (!importKey) return;
    const raw =
      typeof window !== 'undefined'
        ? sessionStorage.getItem('__import_project__')
        : null;
    if (!raw) return;
    sessionStorage.removeItem('__import_project__');

    let parsed: {
      title?: string;
      turns?: Array<{
        id?: string;
        timestamp?: string;
        requirement?: string;
        title?: string;
        diagramType?: string;
        notes?: string;
        puml?: string;
        error?: string;
        autoFixCount?: number;
        trace?: TraceStep[];
      }>;
      finalPuml?: string;
    };
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setImportError(`导入失败：JSON 解析错误（${msg}）`);
      return;
    }

    const restoredTurns: Turn[] = Array.isArray(parsed.turns)
      ? parsed.turns.map((t, i) => ({
          id: t.id || `${uid()}_${i}`,
          timestamp: t.timestamp || new Date().toISOString(),
          requirement: t.requirement || '',
          puml: t.puml,
          title: t.title,
          diagramType: t.diagramType,
          notes: t.notes,
          error: t.error,
          autoFixCount: t.autoFixCount,
          trace: Array.isArray(t.trace) ? t.trace : undefined,
        }))
      : [];

    const finalPuml =
      parsed.finalPuml ||
      [...restoredTurns].reverse().find((t) => t.puml)?.puml ||
      '';

    setTurns(restoredTurns);
    setTitle(parsed.title || '');
    setCurrentPuml(finalPuml);
    setLightSvg('');
    setDarkSvg('');
    setInputText('');
    setTab('light');
    setImportError('');

    if (!finalPuml) {
      setImportError('导入完成，但 JSON 中没有可渲染的 PlantUML 内容。');
      return;
    }

    // 使用最后一轮的 PlantUML 通过 Kroki 重新渲染出浅/深色 SVG
    setRendering(true);
    (async () => {
      try {
        const res = await fetch('/api/render', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ puml: finalPuml }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `渲染失败：HTTP ${res.status}`);
        const svg = data.svg as string;
        setLightSvg(svg);
        setDarkSvg(toDarkSvg(svg));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setImportError(`导入完成，但 Kroki 渲染失败：${msg}`);
        setTab('code');
      } finally {
        setRendering(false);
      }
    })();
  }, [importKey]);

  useEffect(() => {
    turnsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns.length]);

  const hasResult = !!currentPuml;

  const submit = useCallback(async () => {
    const requirement = inputText.trim();
    if (!requirement || loading) return;
    const creds = loadCredentials();
    if (!creds) {
      setHasCreds(false);
      return;
    }
    // 每次提交前重新读取一次开关状态，保证菜单切换后即时生效
    const transparentNow = loadTransparentMode();
    setTransparent(transparentNow);

    setLoading(true);
    setEditing(false);
    setEditError('');
    const turnId = uid();
    const pendingTurn: Turn = {
      id: turnId,
      timestamp: new Date().toISOString(),
      requirement,
    };
    setTurns((prev) => [...prev, pendingTurn]);
    setInputText('');

    let genData: {
      title: string;
      puml: string;
      diagramType: string;
      notes: string;
      lightSvg?: string;
      autoFixCount?: number;
      trace?: TraceStep[];
    } | null = null;
    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          requirement,
          previousPuml: currentPuml || undefined,
          previousTitle: title || undefined,
          credentials: creds,
          transparent: transparentNow,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // 出错时也尽量保留 trace，方便排查
        if (transparentNow && Array.isArray(data?.trace)) {
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, trace: data.trace as TraceStep[] } : t)),
          );
        }
        throw new Error(data?.error || `LLM 调用失败：HTTP ${res.status}`);
      }
      genData = {
        title: data.title,
        puml: data.puml,
        diagramType: data.diagramType,
        notes: data.notes,
        lightSvg: typeof data.lightSvg === 'string' ? data.lightSvg : undefined,
        autoFixCount: Array.isArray(data.refinements) ? data.refinements.length : 0,
        trace: Array.isArray(data.trace) ? (data.trace as TraceStep[]) : undefined,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTurns((prev) => prev.map((t) => (t.id === turnId ? { ...t, error: msg } : t)));
      setLoading(false);
      return;
    }

    setRendering(true);
    let svg = '';
    // If the /api/generate call already validated with Kroki and returned lightSvg,
    // skip the extra /api/render round-trip.
    if (genData.lightSvg) {
      svg = genData.lightSvg;
    } else {
      try {
        const res = await fetch('/api/render', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ puml: genData.puml }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `渲染失败：HTTP ${res.status}`);
        svg = data.svg as string;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  puml: genData!.puml,
                  title: genData!.title,
                  diagramType: genData!.diagramType,
                  notes: genData!.notes,
                  autoFixCount: genData!.autoFixCount,
                  trace: genData!.trace,
                  error: `PlantUML 已生成，但 Kroki 渲染失败：${msg}`,
                }
              : t,
          ),
        );
        setCurrentPuml(genData.puml);
        if (!title) setTitle(genData.title);
        setLightSvg('');
        setDarkSvg('');
        setLoading(false);
        setRendering(false);
        setTab('code');
        return;
      }
    }

    setCurrentPuml(genData.puml);
    if (!title) setTitle(genData.title);
    setLightSvg(svg);
    setDarkSvg(toDarkSvg(svg));
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? {
              ...t,
              puml: genData!.puml,
              title: genData!.title,
              diagramType: genData!.diagramType,
              notes: genData!.notes,
              autoFixCount: genData!.autoFixCount,
              trace: genData!.trace,
            }
          : t,
      ),
    );
    setLoading(false);
    setRendering(false);
    if (tab === 'code') setTab('light');
  }, [inputText, loading, currentPuml, title, tab]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    }
  };

  const downloadCurrent = useCallback(() => {
    if (tab === 'code') {
      const blob = new Blob([currentPuml], { type: 'text/plain;charset=utf-8' });
      triggerDownload(blob, `${safeName(title)}.puml`);
    } else if (tab === 'light') {
      const blob = new Blob([lightSvg], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownload(blob, `${safeName(title)}.light.svg`);
    } else {
      const blob = new Blob([darkSvg], { type: 'image/svg+xml;charset=utf-8' });
      triggerDownload(blob, `${safeName(title)}.dark.svg`);
    }
  }, [tab, currentPuml, lightSvg, darkSvg, title]);

  const downloadPackage = useCallback(async () => {
    if (!currentPuml) return;
    const zip = new JSZip();
    const base = safeName(title);
    zip.file(`${base}.puml`, currentPuml);
    if (lightSvg) zip.file(`${base}.light.svg`, lightSvg);
    if (darkSvg) zip.file(`${base}.dark.svg`, darkSvg);
    // 是否有任何一轮携带 trace（即启用过透明模式）
    const anyTrace = turns.some((t) => Array.isArray(t.trace) && t.trace.length > 0);
    const log: ExportedLog = {
      title,
      exported_at: new Date().toISOString(),
      ...(anyTrace ? { transparent: true } : {}),
      turns: turns.map((t) => ({
        id: t.id,
        timestamp: t.timestamp,
        requirement: t.requirement,
        title: t.title,
        diagramType: t.diagramType,
        notes: t.notes,
        puml: t.puml,
        error: t.error,
        autoFixCount: t.autoFixCount,
        // trace 只有存在时才写入；缺省时不会引入新字段，向下兼容旧解析器
        ...(t.trace && t.trace.length > 0 ? { trace: t.trace } : {}),
      })),
      finalPuml: currentPuml,
    };
    zip.file(`${base}-log.json`, JSON.stringify(log, null, 2));
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload(blob, `${base}.zip`);
  }, [currentPuml, lightSvg, darkSvg, title, turns]);

  const rightBodyClass = useMemo(
    () => `right-body${tab === 'dark' ? ' dark' : ''}`,
    [tab],
  );

  const startEdit = useCallback(() => {
    setEditValue(currentPuml);
    setEditError('');
    setEditing(true);
  }, [currentPuml]);

  const saveEdit = useCallback(async () => {
    const nextPuml = editValue;
    if (!nextPuml.trim()) {
      setEditError('PlantUML 代码不能为空。');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    setRendering(true);
    try {
      const res = await fetch('/api/render', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ puml: nextPuml }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `渲染失败：HTTP ${res.status}`);
      const svg = data.svg as string;
      setCurrentPuml(nextPuml);
      setLightSvg(svg);
      setDarkSvg(toDarkSvg(svg));
      setEditing(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setEditError(`保存失败：${msg}`);
    } finally {
      setSavingEdit(false);
      setRendering(false);
    }
  }, [editValue]);

  return (
    <div className="generator">
      <div className="left-pane">
        <div className="left-header">
          <div className={`title-txt${title ? '' : ' placeholder-title'}`}>
            {title || '标题：（首次输入需求后自动生成）'}
          </div>
          {transparent && (
            <span className="badge" title="透明模式已开启：本轮对话将记录完整调用轨迹">
              透明模式
            </span>
          )}
        </div>

        <div className="turns">
          {turns.length === 0 && (
            <div className="empty-state">
              在下方输入你的需求，例如：<br />
              <i>“画一个用户在电商网站下单并完成支付的时序图”</i>
            </div>
          )}
          {turns.map((t, idx) => (
            <div key={t.id} className={`turn${t.error ? ' err' : ''}`}>
              <div className="turn-head">
                <span>文本 {idx + 1} · {new Date(t.timestamp).toLocaleTimeString()}</span>
                {t.diagramType && <span className="badge">{t.diagramType}</span>}
              </div>
              <div className="turn-body">{t.requirement}</div>
              {t.notes && (
                <div className="turn-body" style={{ color: 'var(--text-muted)', marginTop: 6 }}>
                  · {t.notes}
                </div>
              )}
              {t.autoFixCount && t.autoFixCount > 0 && (
                <div className="turn-body" style={{ color: '#b45309', marginTop: 6 }}>
                  ⓘ 已自动修正 {t.autoFixCount} 次语法错误后渲染成功
                </div>
              )}
              {t.trace && t.trace.length > 0 && (
                <div className="turn-body" style={{ color: 'var(--text-muted)', marginTop: 6 }}>
                  ⓘ 已记录 {t.trace.length} 条透明模式轨迹（可打包下载后前往
                  <Link href="/trajectory" style={{ marginLeft: 4, marginRight: 4 }}>
                    模型轨迹
                  </Link>
                  页面查看）
                </div>
              )}
              {t.error && (
                <div className="turn-body" style={{ color: 'var(--danger)', marginTop: 6 }}>
                  ⚠ {t.error}
                </div>
              )}
            </div>
          ))}
          <div ref={turnsEndRef} />
        </div>

        <div className="input-area">
          {importError && (
            <div className="warn-box" style={{ color: 'var(--danger)' }}>
              {importError}
            </div>
          )}
          {!hasCreds && (
            <div className="warn-box">
              尚未配置 LLM 凭据，请先前往
              <Link href="/settings" style={{ marginLeft: 4, marginRight: 4 }}>
                模型设置
              </Link>
              页面填写。
            </div>
          )}
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入你的需求…（Ctrl+Enter 提交）"
            disabled={loading}
          />
          <div className="actions">
            <div className="hint">
              {loading
                ? rendering
                  ? '正在通过 Kroki 渲染 SVG…'
                  : '正在调用 LLM 生成 PlantUML…'
                : turns.length === 0
                ? '首次输入后将生成标题'
                : '继续输入以在现有代码基础上优化'}
            </div>
            <button
              className="primary"
              onClick={submit}
              disabled={loading || !inputText.trim() || !hasCreds}
            >
              {loading ? (
                <>
                  <span className="spinner" style={{ marginRight: 6 }} /> 处理中
                </>
              ) : (
                '提交'
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="right-pane">
        <div className="right-header">
          <div className="tab-row">
            <button
              className={`tab ${tab === 'code' ? 'active' : ''}`}
              onClick={() => setTab('code')}
              disabled={!hasResult}
            >
              生成代码
            </button>
            <button
              className={`tab ${tab === 'light' ? 'active' : ''}`}
              onClick={() => {
                setEditing(false);
                setEditError('');
                setTab('light');
              }}
              disabled={!lightSvg}
            >
              浅色 SVG
            </button>
            <button
              className={`tab ${tab === 'dark' ? 'active' : ''}`}
              onClick={() => {
                setEditing(false);
                setEditError('');
                setTab('dark');
              }}
              disabled={!darkSvg}
            >
              深色 SVG
            </button>
          </div>
          <button onClick={downloadPackage} disabled={!hasResult}>
            打包下载
          </button>
        </div>

        <div className={rightBodyClass}>
          {!hasResult && (
            <div className="empty-state">
              尚未生成任何图表。请在左侧输入需求并点击「提交」。
            </div>
          )}
          {hasResult && (
            <>
              {tab === 'code' ? (
                editing ? (
                  <button
                    className="download-btn-inline"
                    onClick={saveEdit}
                    disabled={savingEdit}
                  >
                    {savingEdit ? (
                      <>
                        <span className="spinner" style={{ marginRight: 6 }} /> 保存中
                      </>
                    ) : (
                      '保存'
                    )}
                  </button>
                ) : (
                  <button
                    className="download-btn-inline"
                    onClick={startEdit}
                  >
                    编辑
                  </button>
                )
              ) : (
                <button
                  className="download-btn-inline"
                  onClick={downloadCurrent}
                  disabled={(tab === 'light' && !lightSvg) || (tab === 'dark' && !darkSvg)}
                >
                  下载
                </button>
              )}
              {tab === 'code' && !editing && (
                <pre className="code-view">{currentPuml}</pre>
              )}
              {tab === 'code' && editing && (
                <>
                  <textarea
                    className="code-view code-edit"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    spellCheck={false}
                    disabled={savingEdit}
                  />
                  {editError && (
                    <div className="warn-box" style={{ color: 'var(--danger)', marginTop: 10 }}>
                      {editError}
                    </div>
                  )}
                </>
              )}
              {tab === 'light' && lightSvg && (
                <div
                  className="svg-wrapper"
                  dangerouslySetInnerHTML={{ __html: lightSvg }}
                />
              )}
              {tab === 'dark' && darkSvg && (
                <div
                  className="svg-wrapper"
                  dangerouslySetInnerHTML={{ __html: darkSvg }}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function safeName(t: string): string {
  const base = (t || 'diagram').replace(/[^\w\u4e00-\u9fa5\-]+/g, '_').slice(0, 40);
  return base || 'diagram';
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
