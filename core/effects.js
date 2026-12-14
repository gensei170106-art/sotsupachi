// 代替ドーパミン演出（抽選・溜め・先告知・復活・図鑑）
// お金は一切動かない。結果としてもらえるもの（REWARD）はいつも同じで、変わるのは演出のレアリティだけ。
// 乱数は外から渡す（テストでは種つきの乱数で同じ結果を再現する）。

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

/** 抽選の結果として受け取るもの。演出に関係なく一定 */
export const REWARD = Object.freeze({ yen: 0, message: '今日も守った。この1回が、30万円への1歩。' });

export const COLORS = ['blue', 'green', 'red', 'rainbow'];
export const COLOR_LABEL = { blue: '青', green: '緑', red: '赤', rainbow: '虹' };

/** コレクション図鑑（出現した演出を集める） */
export const COLLECTION = Object.freeze([
  { id: 'final_blue', name: '青で着地', rarity: 'N' },
  { id: 'final_green', name: '緑まで昇格', rarity: 'N' },
  { id: 'final_red', name: '赤まで昇格', rarity: 'R' },
  { id: 'final_rainbow', name: '虹まで昇格', rarity: 'SSR' },
  { id: 'blackout', name: '一瞬の暗転', rarity: 'R' },
  { id: 'revival', name: '復活演出', rarity: 'SR' },
  { id: 'pre_flash', name: '先告知・画面端フラッシュ', rarity: 'SR' },
  { id: 'pre_sound', name: '先告知・先バレ音', rarity: 'SR' },
]);

/** 起動時・SOS 起動時の先告知（低確率） */
export function rollPreNotice(params, rng) {
  if (!params.lottery || rng() >= params.preNoticeRate) return null;
  return rng() < 0.5 ? { kind: 'flash', collectionId: 'pre_flash' } : { kind: 'sound', collectionId: 'pre_sound' };
}

/**
 * 1回の演出を組み立てる。
 * @param {ReturnType<import('./tapering.js').effectParamsAt>} params
 * @param {() => number} rng
 * @returns {{mode:string, final:string|null, steps:Array<{kind:string,color?:string,ms:number,haptic?:string}>,
 *   totalMs:number, revival:boolean, blackout:boolean, collectionIds:string[], reward:typeof REWARD}}
 */
export function drawEffect(params, rng) {
  if (!params.lottery) {
    // 卒業期: 溜めも抽選もなく、短い達成通知だけ
    return { mode: 'simple', final: null, steps: [{ kind: 'notice', ms: 0, haptic: 'click' }], totalMs: 0, revival: false, blackout: false, collectionIds: [], reward: REWARD };
  }
  // 最終到達色（レア演出の出やすさは段階で下がる）
  const r = rng();
  const rare = params.rareRate;
  const final = r < rare * 0.2 ? 'rainbow' : r < rare ? 'red' : r < rare + 0.35 ? 'green' : 'blue';
  const top = COLORS.indexOf(final);
  const revival = top >= 2 && rng() < params.revivalRate / rare; // 赤以上のときだけ、いったん落ちてから復活
  const blackout = rng() < Math.min(1, rare * 2);

  const [lo, hi] = params.buildUpMs;
  const total = Math.round(lo + (hi - lo) * rng());
  const plan = [];
  for (let i = 0; i <= top; i++) plan.push({ kind: 'color', color: COLORS[i], haptic: i === top ? 'heartbeat' : 'charge' });
  if (revival) {
    // 1段下で「外れた風」に止まる → 無音 → 復活
    plan.splice(top, 0, { kind: 'fake_end', color: COLORS[top - 1], haptic: 'none' }, { kind: 'silence', haptic: 'none' });
  }
  if (blackout) plan.splice(plan.length - 1, 0, { kind: 'blackout', haptic: 'none' });

  // 時間配分: 暗転は blackoutMs、それ以外で残りを等分（合計は total）
  const fixed = blackout ? params.blackoutMs : 0;
  const others = plan.filter((p) => p.kind !== 'blackout').length;
  const each = Math.floor((total - fixed) / others);
  let used = 0;
  const steps = plan.map((p, i) => {
    const ms = p.kind === 'blackout' ? params.blackoutMs : i === plan.length - 1 ? total - fixed - each * (others - 1) : each;
    used += ms;
    return { ...p, ms };
  });

  const collectionIds = [`final_${final}`];
  if (blackout) collectionIds.push('blackout');
  if (revival) collectionIds.push('revival');
  return { mode: params.mode, final, steps, totalMs: used, revival, blackout, collectionIds, reward: REWARD };
}

/** 図鑑の埋まり具合 */
export function collectionProgress(seenIds) {
  const seen = new Set(seenIds);
  const items = COLLECTION.map((c) => ({ ...c, seen: seen.has(c.id) }));
  return { items, seen: items.filter((i) => i.seen).length, total: items.length };
}
