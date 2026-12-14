// 「0日リセットなし」の集計
// 通算成功率（成功した日 ÷ 記録した日）を主役にする。連続日数も出すが、スリップしても通算の数字は消えない。
import { addDays, compareDate, diffDays } from './dates.js?v=2c0e8f1e17';
import { percent } from './money.js?v=2c0e8f1e17';

/**
 * @param {Array<{date:string,result:'clean'|'slip'}>} checkins 1日1件（日付順でなくてよい）
 * @param {string} today 端末の今日
 * @param {string|null} startDate 引退の開始日
 */
export function computeStats(checkins, today, startDate) {
  const upToToday = checkins.filter((c) => compareDate(c.date, today) <= 0);
  const byDate = new Map(upToToday.map((c) => [c.date, c.result]));
  const recordedDays = byDate.size;
  const successDays = [...byDate.values()].filter((r) => r === 'clean').length;
  const slipDays = recordedDays - successDays;

  // いまの連続成功日数。今日がまだ記録されていなければ、昨日から数える（今日の未記録で途切れさせない）
  let cur = byDate.has(today) ? today : addDays(today, -1);
  let currentStreak = 0;
  while (byDate.get(cur) === 'clean') {
    currentStreak++;
    cur = addDays(cur, -1);
  }

  // 最長の連続成功
  const dates = [...byDate.keys()].sort(compareDate);
  let bestStreak = 0, run = 0, prev = null;
  for (const d of dates) {
    if (byDate.get(d) === 'clean') {
      run = prev && diffDays(prev, d) === 1 && byDate.get(prev) === 'clean' ? run + 1 : 1;
      bestStreak = Math.max(bestStreak, run);
    } else {
      run = 0;
    }
    prev = d;
  }

  // 開始日から昨日までで記録の無い日（あとから記録できる）
  let unrecordedDays = 0;
  if (startDate && compareDate(startDate, today) < 0) {
    const span = diffDays(startDate, today); // 開始日〜昨日の日数
    const recordedBeforeToday = dates.filter((d) => compareDate(d, startDate) >= 0 && compareDate(d, today) < 0).length;
    unrecordedDays = Math.max(0, span - recordedBeforeToday);
  }

  return {
    recordedDays,
    successDays,
    slipDays,
    successRate: percent(successDays, recordedDays, 1), // 記録0日なら null
    currentStreak,
    bestStreak,
    unrecordedDays,
    checkedInToday: byDate.has(today),
  };
}
