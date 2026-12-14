// 日付の扱い（OS・タイムゾーンに依存しない純粋関数）
// 暦日はすべて 'YYYY-MM-DD' の文字列で持つ。日数の計算は UTC の暦日で行うので、夏時間や時差の影響を受けない。
// 「今日」がいつかは、記録した端末のローカル日付で決める（localDate）。

export const DAY_MS = 86_400_000;

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' → UTC のミリ秒。存在しない日付（2027-02-29 など）は RangeError。 */
export function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) throw new RangeError(`日付の形式が違います（YYYY-MM-DD）: ${s}`);
  const y = +m[1], mo = +m[2], d = +m[3];
  const t = Date.UTC(y, mo - 1, d);
  const c = new Date(t);
  if (c.getUTCFullYear() !== y || c.getUTCMonth() !== mo - 1 || c.getUTCDate() !== d) {
    throw new RangeError(`存在しない日付です: ${s}`);
  }
  return t;
}

export function isDate(s) {
  try { parseDate(s); return true; } catch { return false; }
}

function fmtUTC(t) {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 端末のローカル時刻での暦日 */
export function localDate(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(s, n) {
  return fmtUTC(parseDate(s) + n * DAY_MS);
}

/** b − a の日数（a=12/1, b=12/3 → 2） */
export function diffDays(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / DAY_MS);
}

/** 曜日（0=日 … 6=土） */
export function weekday(s) {
  return new Date(parseDate(s)).getUTCDay();
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function ymd(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function splitDate(s) {
  parseDate(s);
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

/** 'HH:MM' → その日の0時からの分 */
export function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s));
  if (!m || +m[1] > 23 || +m[2] > 59) throw new RangeError(`時刻の形式が違います（HH:MM）: ${s}`);
  return +m[1] * 60 + +m[2];
}

export function minutesOfDay(now) {
  return now.getHours() * 60 + now.getMinutes();
}

/** ローカル日付 + 分 → Date（ローカル時刻） */
export function atLocal(dateStr, minutes) {
  const { y, m, d } = splitDate(dateStr);
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0);
}

/** from から to まで（両端を含む）の暦日 */
export function* eachDate(from, to) {
  for (let s = from; parseDate(s) <= parseDate(to); s = addDays(s, 1)) yield s;
}

export function compareDate(a, b) {
  return parseDate(a) - parseDate(b);
}
