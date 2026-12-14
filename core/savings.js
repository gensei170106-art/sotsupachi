// 仮想貯蓄・ご褒美予算・30万円達成予定日の計算
// 成功した日（行かなかった日）ごとに日割り額を「守れた額」として積み、その日の段階の割合をご褒美予算へ、残りを貯蓄へ回す。
// スリップした日は、その日の損失額だけを貯蓄から引く。これまでの積み上げはゼロにしない。
import { addDays, compareDate } from './dates.js?v=2c0e8f1e17';
import { applyBps, percent } from './money.js?v=2c0e8f1e17';
import { rewardBpsAt } from './tapering.js?v=2c0e8f1e17';
import { dailyAvoided } from './settings.js?v=2c0e8f1e17';

/**
 * @param {Array<{date:string,result:'clean'|'slip',loss?:number,daily?:number}>} checkins 日付順・1日1件
 * @param {object} s 設定
 * @param {number} rewardSpent ご褒美予算から使った額の合計
 */
export function computeSavings(checkins, s, rewardSpent = 0) {
  let protectedTotal = 0; // 累計で守れた金額（スリップで減らさない）
  let rewardReleased = 0; // ご褒美予算として解放した額
  let toSavings = 0; // 貯蓄に回した額
  let losses = 0; // スリップの損失合計
  for (const c of checkins) {
    if (c.result === 'clean') {
      const daily = c.daily ?? dailyAvoided(s);
      const reward = applyBps(daily, rewardBpsAt(c.date, s));
      protectedTotal += daily;
      rewardReleased += reward;
      toSavings += daily - reward;
    } else if (c.result === 'slip') {
      losses += c.loss ?? 0;
    }
  }
  const savings = toSavings - losses;
  return {
    protectedTotal,
    rewardReleased,
    rewardSpent,
    rewardBalance: rewardReleased - rewardSpent,
    toSavings,
    losses,
    savings,
    goal: s.goal,
    remaining: Math.max(0, s.goal - savings),
    progressPct: Math.max(0, Math.min(100, percent(savings, s.goal, 1) ?? 0)),
    achieved: savings >= s.goal,
  };
}

/**
 * 達成予定日。fromDate から毎日成功し続けたとして、各日の段階の割合で貯蓄に回る額を積み、目標に届く日を返す。
 * @returns {{achieved:true}|{achieved:false,date:string,days:number}|{achieved:false,date:null,days:null}}
 */
export function projectGoalDate(savings, fromDate, s, maxDays = 3650) {
  if (savings >= s.goal) return { achieved: true, date: null, days: 0 };
  const daily = dailyAvoided(s);
  let acc = savings;
  for (let i = 0; i < maxDays; i++) {
    const d = addDays(fromDate, i);
    acc += daily - applyBps(daily, rewardBpsAt(d, s));
    if (acc >= s.goal) return { achieved: false, date: d, days: i + 1 };
  }
  return { achieved: false, date: null, days: null };
}

/** 予定日の計算を始める日。今日のチェックインが済んでいれば明日から */
export function projectionStart(today, checkedInToday) {
  return checkedInToday ? addDays(today, 1) : today;
}

export function sortByDate(list) {
  return [...list].sort((a, b) => compareDate(a.date, b.date));
}
