/**
 * 透明模式（Transparent Mode）本地状态工具。
 * - 开启后，/api/generate 会返回完整的调用/思考 trace；
 * - 前端会把 trace 挂到每一轮 Turn 上，并在导出的 log.json 中保留；
 * - 关闭后，行为与之前完全一致（向下兼容）。
 *
 * 默认策略：默认开启。用户首次访问且从未显式设置过时，返回 true；一旦手动关闭/开启，
 * 就会写入 localStorage 的显式值，此后按用户选择走。
 */

const KEY = 'uml_transparent_mode';

export function loadTransparentMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const v = localStorage.getItem(KEY);
    if (v === null) return true; // 首次未设置：默认开启
    return v === '1';
  } catch {
    return true;
  }
}

export function saveTransparentMode(on: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    // 无论开关方向，都写入显式值，避免下次被"未设置=默认开启"再次反转。
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* ignore */
  }
}
