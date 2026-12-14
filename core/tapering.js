// 段階的刺激漸減（テーパリング）エンジン
// 経過週数（または手動指定）から段階を決め、ご褒美予算の割合と演出パラメータを返す。
// 演出パラメータは段階の中でも週ごとに少しずつ下げ、段階が変わるところで一段下げる。
import { diffDays } from './dates.js?v=2c0e8f1e17';

export const STAGES = Object.freeze({
  1: { name: '導入期', stimulus: '高', summary: '代替の演出を高頻度で出し、ご褒美予算を多めにして離脱症状を和らげる' },
  2: { name: '安定期', stimulus: '中', summary: '演出の頻度・長さ・振動を中程度にして、貯蓄のペースを上げる' },
  3: { name: '卒業期', stimulus: '低', summary: '演出はシンプルな達成通知だけにして、目標の達成と資産形成に集中する' },
});

/** 開始日を1週目の1日目として、date が何週目か。開始前は 0 */
export function weekNumber(startDate, date) {
  const d = diffDays(startDate, date);
  return d < 0 ? 0 : Math.floor(d / 7) + 1;
}

function autoStage(week, s) {
  const [s1End, s2End] = s.stageWeeks;
  if (week <= s1End) return 1;
  if (week <= s2End) return 2;
  return 3;
}

/** その日の段階と、段階の中での位置（0〜1） */
export function stageAt(date, s) {
  const week = Math.max(1, weekNumber(s.startDate, date));
  const [s1End, s2End] = s.stageWeeks;
  if (s.stageOverride) {
    return { stage: s.stageOverride, week, progress: 0, manual: true };
  }
  const stage = autoStage(week, s);
  // 段階の中の位置。Stage3 は 8週かけて下限へ
  const [from, to] = stage === 1 ? [1, s1End] : stage === 2 ? [s1End + 1, s2End] : [s2End + 1, s2End + 8];
  const progress = to > from ? Math.min(1, (week - from) / (to - from)) : 0;
  return { stage, week, progress, manual: false };
}

/** その日のご褒美予算の割合（bps）。Stage3 は 10% → 5% へ週ごとに下げる */
export function rewardBpsAt(date, s) {
  const { stage, progress } = stageAt(date, s);
  const r = s.rewardBps;
  if (stage === 1) return r[1];
  if (stage === 2) return r[2];
  const [hi, lo] = r[3];
  return Math.round(hi - (hi - lo) * progress);
}

// 演出パラメータ。段階ごとに [段階の始め, 段階の終わり] を持ち、間は線形に補間する。
// buildUpMs は「操作から結果表示まで」の溜めの長さ。Stage1・2 は必ず 2〜4秒の範囲に収める。
// rareRate は予告（保留変化・群予告・暗転）の出やすさ。reachScale はリーチの長さの倍率。
// rushRate は RUSH（SSR 以上のあとの追加抽選）が続く確率、gaseRate はハズレでもリーチがかかる確率。
const EFFECT_TABLE = {
  1: [
    { hapticIntensity: 1.0, soundVolume: 1.0, buildUpMin: 3000, buildUpMax: 4000, blackoutMs: 600, rareRate: 0.15, preNoticeRate: 0.10, revivalRate: 0.12, reachScale: 1.0, rushRate: 0.65, gaseRate: 0.25 },
    { hapticIntensity: 0.8, soundVolume: 0.85, buildUpMin: 2500, buildUpMax: 3500, blackoutMs: 500, rareRate: 0.12, preNoticeRate: 0.08, revivalRate: 0.09, reachScale: 0.9, rushRate: 0.6, gaseRate: 0.2 },
  ],
  2: [
    { hapticIntensity: 0.65, soundVolume: 0.65, buildUpMin: 2000, buildUpMax: 3000, blackoutMs: 400, rareRate: 0.08, preNoticeRate: 0.05, revivalRate: 0.06, reachScale: 0.75, rushRate: 0.45, gaseRate: 0.15 },
    { hapticIntensity: 0.5, soundVolume: 0.5, buildUpMin: 2000, buildUpMax: 2500, blackoutMs: 300, rareRate: 0.05, preNoticeRate: 0.03, revivalRate: 0.04, reachScale: 0.6, rushRate: 0.35, gaseRate: 0.1 },
  ],
  3: [
    { hapticIntensity: 0.3, soundVolume: 0.3, buildUpMin: 0, buildUpMax: 0, blackoutMs: 0, rareRate: 0, preNoticeRate: 0, revivalRate: 0, reachScale: 0, rushRate: 0, gaseRate: 0 },
    { hapticIntensity: 0.15, soundVolume: 0.2, buildUpMin: 0, buildUpMax: 0, blackoutMs: 0, rareRate: 0, preNoticeRate: 0, revivalRate: 0, reachScale: 0, rushRate: 0, gaseRate: 0 },
  ],
};
const RUSH_MAX = { 1: 8, 2: 4, 3: 0 };

// checkin: 行かなかった日のチェックインでもらえるチケット / sosHeld: SOS を耐えきったとき
// sosFree: SOS の冷却中にチケットなしで回せるミニ抽選の回数（ガス抜き用）
const TICKETS = {
  1: { checkin: 2, sosHeld: 2, sosFree: 5 },
  2: { checkin: 1, sosHeld: 1, sosFree: 3 },
  3: { checkin: 0, sosHeld: 0, sosFree: 0 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const round = (x, n) => Math.round(x * 10 ** n) / 10 ** n;

/**
 * その日の演出パラメータ（TaperingStage パラメータ）。UI はこの値だけを見て演出を組む。
 * @returns {{stage:number, week:number, mode:'full'|'reduced'|'simple', lottery:boolean,
 *   hapticIntensity:number, soundVolume:number, buildUpMs:[number,number], blackoutMs:number,
 *   rareRate:number, preNoticeRate:number, revivalRate:number, reachScale:number, rushRate:number, rushMax:number,
 *   gaseRate:number, longPressMs:number,
 *   tickets:{checkin:number, sosHeld:number, sosFree:number}, rewardBps:number}}
 */
export function effectParamsAt(date, s) {
  const { stage, week, progress } = stageAt(date, s);
  const [a, b] = EFFECT_TABLE[stage];
  const v = (k) => lerp(a[k], b[k], progress);
  return {
    stage,
    week,
    mode: stage === 1 ? 'full' : stage === 2 ? 'reduced' : 'simple',
    lottery: stage <= 2,
    hapticIntensity: round(v('hapticIntensity'), 2),
    soundVolume: round(v('soundVolume'), 2),
    buildUpMs: [Math.round(v('buildUpMin')), Math.round(v('buildUpMax'))],
    blackoutMs: Math.round(v('blackoutMs')),
    rareRate: round(v('rareRate'), 3),
    preNoticeRate: round(v('preNoticeRate'), 3),
    revivalRate: round(v('revivalRate'), 3),
    reachScale: round(v('reachScale'), 2),
    rushRate: round(v('rushRate'), 3),
    rushMax: RUSH_MAX[stage],
    gaseRate: round(v('gaseRate'), 3),
    longPressMs: 3000,
    tickets: { ...TICKETS[stage] },
    rewardBps: rewardBpsAt(date, s),
  };
}
