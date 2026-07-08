'use client';

import { useEffect, useRef, useState } from 'react';
import {
  LLMCredentials,
  clearCredentials,
  exportCredentialsFile,
  importCredentialsFile,
  loadCredentials,
  saveCredentials,
} from '@/lib/credentials';

/**
 * Recommended base_url + model_name presets.
 * These are curated based on models observed to work well with the strict PlantUML
 * generation prompt. Users can still type any arbitrary base_url/model combination.
 *
 * Speed is the median latency seen during the uml-generator-web-test test-run;
 * see uml-generator-web-test/reports/final-report.md P5.
 */
interface ModelPreset {
  label: string;
  baseUrl: string;
  modelName: string;
  hint?: string;
}

const MODEL_PRESETS: ModelPreset[] = [
  {
    label: 'Volcengine · doubao-seed-2-0-pro (推理，质量最好，~60s)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelName: 'doubao-seed-2-0-pro-260215',
    hint: '推理模型，输出质量最高，代价是延迟高',
  },
  {
    label: 'Volcengine · deepseek-v4-flash (快速，~15s，推荐)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    modelName: 'deepseek-v4-flash-260425',
    hint: '非推理模型，速度快，UML 任务准确率仍很高',
  },
  {
    label: 'DeepSeek · deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    modelName: 'deepseek-chat',
    hint: 'DeepSeek 官方端点',
  },
  {
    label: 'OpenAI · gpt-4o-mini',
    baseUrl: 'https://api.openai.com/v1',
    modelName: 'gpt-4o-mini',
    hint: '若走 OpenAI 官方通道',
  },
];

export default function SettingsPage() {
  const [baseUrl, setBaseUrl] = useState('');
  const [modelName, setModelName] = useState('');
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<{ kind: 'ok' | 'err' | 'none'; msg: string }>({
    kind: 'none',
    msg: '',
  });
  const [showToken, setShowToken] = useState(false);
  const [presetHint, setPresetHint] = useState<string>('');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const cred = loadCredentials();
    if (cred) {
      setBaseUrl(cred.baseUrl);
      setModelName(cred.modelName);
      setToken(cred.token);
      setStatus({ kind: 'ok', msg: '已从本地加载凭据' });
    }
  }, []);

  const onSave = () => {
    if (!baseUrl.trim() || !modelName.trim() || !token.trim()) {
      setStatus({ kind: 'err', msg: '请填写完整 base_url / model_name / token' });
      return;
    }
    const cred: LLMCredentials = {
      baseUrl: baseUrl.trim(),
      modelName: modelName.trim(),
      token: token.trim(),
    };
    saveCredentials(cred);
    setStatus({ kind: 'ok', msg: '凭据已保存到本地浏览器（加密存储）' });
  };

  const onClear = () => {
    clearCredentials();
    setBaseUrl('');
    setModelName('');
    setToken('');
    setStatus({ kind: 'ok', msg: '已清空本地凭据' });
  };

  const onDownload = () => {
    if (!baseUrl.trim() || !modelName.trim() || !token.trim()) {
      setStatus({ kind: 'err', msg: '当前没有可导出的完整凭据' });
      return;
    }
    const blob = exportCredentialsFile({
      baseUrl: baseUrl.trim(),
      modelName: modelName.trim(),
      token: token.trim(),
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'llm-credentials.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setStatus({ kind: 'ok', msg: '凭据文件已下载' });
  };

  const onUploadClick = () => fileRef.current?.click();

  const onApplyPreset = (idx: number) => {
    const p = MODEL_PRESETS[idx];
    if (!p) return;
    setBaseUrl(p.baseUrl);
    setModelName(p.modelName);
    setPresetHint(p.hint ?? '');
    setStatus({
      kind: 'ok',
      msg: `已填入推荐模型：${p.modelName}（请补充 API Token 并保存）`,
    });
  };

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const cred = await importCredentialsFile(f);
      setBaseUrl(cred.baseUrl);
      setModelName(cred.modelName);
      setToken(cred.token);
      saveCredentials(cred);
      setStatus({ kind: 'ok', msg: '凭据已导入并保存到本地' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus({ kind: 'err', msg: `导入失败：${msg}` });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="page">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>模型设置</h2>
        <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
          本页面用于配置生成 PlantUML 所需的 LLM 凭据。所有内容均以简单加密方式保存在
          <b>浏览器 localStorage</b> 中，不会上传服务器；每次调用时才通过后端代理发到你配置的
          base_url。
        </p>

        {status.kind !== 'none' && (
          <div
            className={`warn-box`}
            style={
              status.kind === 'ok'
                ? {
                    background: 'var(--ok-bg)',
                    border: '1px solid var(--ok-border)',
                    color: 'var(--ok-fg)',
                  }
                : {
                    background: 'var(--err-bg)',
                    border: '1px solid var(--err-border)',
                    color: 'var(--err-fg)',
                  }
            }
          >
            {status.msg}
          </div>
        )}

        <div className="field">
          <label>推荐模型（一键填充）</label>
          <select
            defaultValue=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === '') return;
              onApplyPreset(Number(v));
              e.target.value = '';
            }}
          >
            <option value="" disabled>
              选择一个推荐配置…
            </option>
            {MODEL_PRESETS.map((p, i) => (
              <option key={p.modelName} value={String(i)}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="hint">
            {presetHint ||
              '选择后会自动填入下方 Base URL 与 Model Name，API Token 需要你自己填写。'}
          </div>
        </div>

        <div className="field">
          <label>Base URL</label>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.openai.com/v1"
          />
          <div className="hint">
            兼容 OpenAI Chat Completions 协议的服务端点，例如 https://api.openai.com/v1、
            https://api.deepseek.com/v1 等。
          </div>
        </div>

        <div className="field">
          <label>Model Name</label>
          <input
            value={modelName}
            onChange={(e) => setModelName(e.target.value)}
            placeholder="gpt-4o-mini"
          />
        </div>

        <div className="field">
          <label>API Token</label>
          <div className="row" style={{ alignItems: 'stretch' }}>
            <input
              type={showToken ? 'text' : 'password'}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="sk-..."
            />
            <button
              onClick={() => setShowToken((v) => !v)}
              style={{ padding: '8px 14px', whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              {showToken ? '隐藏' : '显示'}
            </button>
          </div>
        </div>

        <div className="row wrap" style={{ marginTop: 18 }}>
          <button className="primary" onClick={onSave}>
            保存到本地
          </button>
          <button onClick={onClear}>清空本地凭据</button>
          <div style={{ flex: 1 }} />
          <button onClick={onDownload}>下载加密凭据文件</button>
          <button onClick={onUploadClick}>上传凭据文件</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={onUpload}
          />
        </div>
      </div>
    </div>
  );
}
