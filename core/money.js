// 金額は「円の整数」だけで扱う。割合は bps（1% = 100bps）の整数にして、小数の誤差を出さない。

export function assertYen(n, name = '金額', { allowZero = true } = {}) {
  if (!Number.isSafeInteger(n) || n < 0 || (!allowZero && n === 0)) {
    throw new RangeError(`${name}は${allowZero ? '0' : '1'}円以上の整数で入れてください: ${n}`);
  }
  return n;
}

/** amount × bps / 10000 を円未満切り捨て */
export function applyBps(amount, bps) {
  if (!Number.isSafeInteger(amount) || !Number.isInteger(bps)) throw new RangeError('applyBps は整数のみ');
  return Math.floor((amount * bps) / 10000);
}

/** 3桁区切り。マイナスにも対応 */
export function yen(n) {
  const v = Math.round(n);
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${v < 0 ? '−' : ''}¥${s}`;
}

/** 割合（%）を小数第 digits 位まで。分母0なら null */
export function percent(num, den, digits = 1) {
  if (!den) return null;
  const f = 10 ** digits;
  return Math.round((num / den) * 100 * f) / f;
}

export function bpsToPercent(bps) {
  return bps / 100;
}

/** 文字列の金額入力（"2,500" "¥2500" "2500円"）→ 整数 */
export function parseYen(s, name = '金額') {
  const t = String(s).replace(/[,，¥￥円\s]/g, '');
  if (!/^\d+$/.test(t)) throw new RangeError(`${name}は数字で入れてください: ${s}`);
  return assertYen(Number(t), name);
}
