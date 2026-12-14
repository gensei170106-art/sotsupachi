// 初期設定（ドメインの既定値）と検証。画面や CLI から config イベントで変更する。
import { isDate, parseHM } from './dates.js?v=2c0e8f1e17';
import { assertYen } from './money.js?v=2c0e8f1e17';

export const DEFAULT_SETTINGS = Object.freeze({
  /** 引退を始めた日。init で今日が入る */
  startDate: null,
  /** 過去の月平均投資（損失）額。想定 50,000〜100,000円 */
  monthlyLoss: 75_000,
  /** ファーストゴール（緊急予備費） */
  goal: 300_000,

  // ── トリガー①給料日・ボーナス直後
  /** 給料日（1〜31。月末より大きければ月末。土日なら前の平日） */
  payday: 25,
  /** 給料日から何日間を「危険な期間」とみなすか（当日を含む） */
  paydayWindowDays: 3,
  /** ボーナス支給日 'MM-DD' の配列 */
  bonusDates: [],

  // ── トリガー②仕事帰り
  /** 出勤する曜日（0=日 … 6=土） */
  workdays: [1, 2, 3, 4, 5],
  workEnd: '18:00',
  /** 夕方以降の危険時間帯の終わり */
  eveningUntil: '22:00',
  /** 退勤の何分前に先回り通知するか */
  preAlertMinutes: 30,

  // ── トリガー③休日・予定がない日
  holidayMorning: '09:00',
  /** 祝日・休みの日 'YYYY-MM-DD'（土日以外の休み） */
  holidays: [],

  /** 自分で書いた引退理由（SOS 画面に出す） */
  reasons: [],

  // ── テーパリング
  /** null = 経過週数で自動。1 / 2 / 3 = 手動で固定 */
  stageOverride: null,
  /** [Stage1 の最終週, Stage2 の最終週]。既定は 1〜4週 / 5〜8週 / 9週〜 */
  stageWeeks: [4, 8],
  /** ご褒美予算の割合（bps）。Stage3 は [開始時, 下限] で、8週かけて下げる */
  rewardBps: { 1: 3000, 2: 1500, 3: [1000, 500] },

  /** SOS の冷却時間（分） */
  sosMinutes: 15,
  /** 給料日の資金ロック・チェックリスト */
  paydayChecklist: [
    '給料の一部を別口座へ先取り貯蓄した',
    '財布の現金を必要な分だけにした',
    'キャッシュカードを家に置いた',
  ],
});

/** 日割りの「行かなかったことで守れた額」。月額 ÷ 30（75,000円 → 2,500円） */
export function dailyAvoided(s) {
  return Math.round(s.monthlyLoss / 30);
}

const KEYS = new Set(Object.keys(DEFAULT_SETTINGS));

export function isSettingKey(k) {
  return KEYS.has(k);
}

/** 既定値に patch を重ねたものを返す（元は変えない） */
export function withDefaults(patch = {}) {
  const out = structuredClone({ ...DEFAULT_SETTINGS });
  for (const [k, v] of Object.entries(patch)) {
    if (KEYS.has(k)) out[k] = structuredClone(v);
  }
  return out;
}

/** 設定の検証。問題があれば日本語のメッセージで RangeError */
export function validateSettings(s) {
  const err = (m) => { throw new RangeError(m); };
  if (s.startDate !== null && !isDate(s.startDate)) err(`開始日の形式が違います: ${s.startDate}`);
  assertYen(s.monthlyLoss, '月平均の投資額', { allowZero: false });
  if (s.monthlyLoss > 10_000_000) err('月平均の投資額が大きすぎます');
  assertYen(s.goal, '目標額', { allowZero: false });
  if (!Number.isInteger(s.payday) || s.payday < 1 || s.payday > 31) err('給料日は 1〜31 で入れてください');
  if (!Number.isInteger(s.paydayWindowDays) || s.paydayWindowDays < 1 || s.paydayWindowDays > 14) err('給料日の警戒日数は 1〜14 日です');
  if (!Array.isArray(s.bonusDates) || s.bonusDates.some((d) => !/^\d{2}-\d{2}$/.test(d) || !isDate(`2028-${d}`))) err('ボーナス日は MM-DD で入れてください');
  if (!Array.isArray(s.workdays) || s.workdays.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) err('出勤日は 0（日）〜6（土）の数字です');
  const end = parseHM(s.workEnd), until = parseHM(s.eveningUntil);
  if (until <= end) err('夕方の警戒時間の終わりは、退勤時刻より後にしてください');
  parseHM(s.holidayMorning);
  if (!Number.isInteger(s.preAlertMinutes) || s.preAlertMinutes < 0 || s.preAlertMinutes > 180) err('先回り通知は退勤の 0〜180 分前です');
  if (!Array.isArray(s.holidays) || s.holidays.some((d) => !isDate(d))) err('休みの日は YYYY-MM-DD で入れてください');
  if (!Array.isArray(s.reasons) || s.reasons.some((r) => typeof r !== 'string')) err('引退理由は文字列の配列です');
  if (s.stageOverride !== null && ![1, 2, 3].includes(s.stageOverride)) err('段階の手動指定は 1・2・3 か、自動（null）です');
  const [a, b] = s.stageWeeks ?? [];
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b <= a || b > 52) err('段階の週は [Stage1の最終週, Stage2の最終週] で、1 ≦ 前 < 後 ≦ 52 です');
  const r = s.rewardBps ?? {};
  const okBps = (x) => Number.isInteger(x) && x >= 0 && x <= 5000;
  if (!okBps(r[1]) || !okBps(r[2]) || !Array.isArray(r[3]) || !okBps(r[3][0]) || !okBps(r[3][1]) || r[3][1] > r[3][0]) {
    err('ご褒美予算の割合は 0〜5000bps（0〜50%）で、Stage3 は [開始, 下限] の順です');
  }
  if (!Number.isInteger(s.sosMinutes) || s.sosMinutes < 1 || s.sosMinutes > 120) err('SOS の冷却時間は 1〜120 分です');
  if (!Array.isArray(s.paydayChecklist) || s.paydayChecklist.length === 0) err('給料日チェックリストが空です');
  return s;
}
