/**
 * 透明模式下 /api/generate 返回的每一步骤 trace 结构。
 * 该类型在前后端共享，用于「模型轨迹」展示。
 */
export interface TraceStep {
  step: 'llm_initial' | 'llm_refinement' | 'kroki_check' | 'kroki_recheck';
  index: number;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  model?: string;
  raw?: string;
  reasoning?: string;
  finishReason?: string;
  usage?: Record<string, unknown>;
  kroki?: {
    ok: boolean;
    status: number;
    errorHead?: string;
  };
  error?: string;
}

/**
 * 项目导出 log.json 中每一轮 Turn 的形状。透明模式下会带有 trace 字段；
 * 非透明模式下 trace 缺省，与旧格式完全兼容。
 */
export interface ExportedTurn {
  id: string;
  timestamp: string;
  requirement: string;
  title?: string;
  diagramType?: string;
  notes?: string;
  puml?: string;
  error?: string;
  autoFixCount?: number;
  trace?: TraceStep[];
}

/** 导出 JSON 的顶层结构。 */
export interface ExportedLog {
  title: string;
  exported_at: string;
  /** 是否为透明模式下导出。旧文件里可能没有此字段，读取时按 false 处理。 */
  transparent?: boolean;
  turns: ExportedTurn[];
  finalPuml?: string;
}
