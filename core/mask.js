// ログのマスク。行動履歴や金額をログに残さない。
// ログに出してよいのは、イベントの種類・件数・処理時間・エラーの種類だけ。

const SENSITIVE_KEYS = /^(amount|loss|daily|savings|goal|monthlyLoss|note|memo|reasons?|mood|triggers|data|payday|bonusDates|holidays|items|date|at)$/i;

/** 文字列の中の金額・日付・長い数字を伏せる */
export function maskText(s) {
  return String(s)
    .replace(/\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?/g, '****-**-**')
    .replace(/[¥￥]\s?[\d,]+|[\d,]+\s?円/g, '¥***')
    .replace(/\d{3,}(,\d{3})*/g, '***');
}

/** オブジェクトの機微なキーを伏せた複製 */
export function maskObject(v, depth = 0) {
  if (depth > 6) return '[…]';
  if (Array.isArray(v)) return v.map((x) => maskObject(x, depth + 1));
  if (v && typeof v === 'object') {
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = SENSITIVE_KEYS.test(k) ? '***' : maskObject(x, depth + 1);
    return out;
  }
  return typeof v === 'string' ? maskText(v) : v;
}

/**
 * マスクつきのロガー。sink は出力先（既定は何もしない）。
 * @param {{enabled?: boolean, sink?: (line: string) => void}} opts
 */
export function createLogger({ enabled = false, sink = () => {} } = {}) {
  const write = (level, msg, fields) => {
    if (!enabled) return;
    const f = fields === undefined ? '' : ' ' + JSON.stringify(maskObject(fields));
    sink(`[${level}] ${maskText(msg)}${f}`);
  };
  return {
    debug: (m, f) => write('debug', m, f),
    info: (m, f) => write('info', m, f),
    error: (m, f) => write('error', m, f),
  };
}
