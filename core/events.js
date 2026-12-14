// イベント（記録の単位）
// すべての記録は「ID つきの、あとから変えないイベント」として追加する。訂正も新しいイベントで上書きする。
// 同期は ID の和集合を取るだけなので、同じイベントを何回取り込んでも結果は変わらない（冪等）。
// 取り込む順番が違っても、(at, id) で並べてから畳み込むので同じ状態になる（可換）。
import { isDate, localDate } from './dates.js?v=2c0e8f1e17';

export const EVENT_TYPES = Object.freeze(['config', 'checkin', 'reward_spend', 'sos_start', 'sos_end', 'lock', 'draw', 'equip']);

const newId = () => globalThis.crypto.randomUUID();

/**
 * @param {string} type
 * @param {object} data
 * @param {{now?: Date, device?: string, date?: string, id?: string}} ctx
 */
export function makeEvent(type, data, ctx = {}) {
  const now = ctx.now ?? new Date();
  const e = {
    id: ctx.id ?? newId(),
    type,
    at: now.toISOString(),
    date: ctx.date ?? localDate(now),
    device: ctx.device ?? 'unknown',
    data: structuredClone(data),
  };
  validateEvent(e);
  return e;
}

export function validateEvent(e) {
  const bad = (m) => { throw new RangeError(`イベントが不正です（${m}）`); };
  if (!e || typeof e !== 'object') bad('オブジェクトではない');
  if (typeof e.id !== 'string' || e.id.length < 8 || e.id.length > 64) bad('id');
  if (!EVENT_TYPES.includes(e.type)) bad(`type=${e.type}`);
  if (typeof e.at !== 'string' || Number.isNaN(Date.parse(e.at))) bad('at');
  if (!isDate(e.date)) bad('date');
  if (typeof e.device !== 'string') bad('device');
  if (!e.data || typeof e.data !== 'object') bad('data');
  return e;
}

/** (at, id) の順。同じ時刻でも id で決まるので、端末が違っても並びは同じ */
export function compareEvents(a, b) {
  return a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortEvents(list) {
  return [...list].sort(compareEvents);
}

/** 2つのイベント列を合わせる（ID が同じものは1つ）。冪等・可換 */
export function mergeEvents(a, b) {
  const map = new Map();
  for (const e of [...a, ...b]) if (!map.has(e.id)) map.set(e.id, e);
  return sortEvents([...map.values()]);
}
