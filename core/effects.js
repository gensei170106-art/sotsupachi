// 代替ドーパミン演出の共通部品（乱数・先告知・演出の図鑑）
// お金は一切動かない。ガチャの中身（台・景品・演出の組み立て）は gacha.js。
// 乱数は外から渡す（テストでは種つきの乱数で同じ結果を再現する）。
import { EFFECT_DEX } from './gacha.js?v=2c0e8f1e17';

/** 種つき乱数（mulberry32）。0 以上 1 未満 */
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 結果の画面に添える言葉。お金は動かない */
export const REWARD = Object.freeze({ yen: 0, message: '今日も守った。この1回が、30万円への1歩。' });

export const COLORS = ['blue', 'green', 'red', 'rainbow'];
export const COLOR_LABEL = { blue: '青', green: '緑', red: '赤', rainbow: '虹', gold: '金' };

/** 演出の図鑑（出た演出を集める） */
export const COLLECTION = EFFECT_DEX;

/** 起動時・SOS 起動時の先告知（低確率） */
export function rollPreNotice(params, rng) {
  if (!params.lottery || rng() >= params.preNoticeRate) return null;
  return rng() < 0.5 ? { kind: 'flash', collectionId: 'pre_flash' } : { kind: 'sound', collectionId: 'pre_sound' };
}

/** 演出の図鑑の埋まり具合 */
export function collectionProgress(seenIds) {
  const seen = new Set(seenIds);
  const items = COLLECTION.map((c) => ({ ...c, seen: seen.has(c.id) }));
  return { items, seen: items.filter((i) => i.seen).length, total: items.length };
}
