// 4大スリップトリガーの判定と、先回り通知の予定
// ①給料日・ボーナス直後 ②仕事帰り・夕方以降 ③休日・予定がない日 は時刻と設定から判定する。
// ④SNS・動画で新台情報を見た は端末から検出できないので、SOS やチェックインでの自己申告を使う。
import { addDays, atLocal, compareDate, daysInMonth, diffDays, localDate, minutesOfDay, parseHM, splitDate, weekday, ymd } from './dates.js?v=2c0e8f1e17';

export const TRIGGERS = Object.freeze({
  payday: { label: '給料日・ボーナス直後', hint: '手元に引き出せる現金・余裕資金がある' },
  after_work: { label: '仕事帰り・夕方以降', hint: '帰宅の動線に誘惑がある' },
  holiday: { label: '休日・予定がない日', hint: '時間を持て余している' },
  media: { label: 'SNS・動画で新台情報を見た', hint: '実践動画や新台情報を見た直後' },
});
export const TRIGGER_IDS = Object.keys(TRIGGERS);

/** 自己申告の「動画を見た」が何分間トリガーとして続くか */
export const MEDIA_ACTIVE_MINUTES = 180;

const isWeekend = (d) => [0, 6].includes(weekday(d));

/** その月の実際の給料日。月末を超えれば月末、土日なら前の金曜（祝日は holidays で前倒し） */
export function paydayOf(year, month, s) {
  let d = ymd(year, month, Math.min(s.payday, daysInMonth(year, month)));
  while (isWeekend(d) || s.holidays.includes(d)) d = addDays(d, -1);
  return d;
}

function bonusDayOf(year, mmdd, s) {
  const [m, d] = mmdd.split('-').map(Number);
  let x = ymd(year, m, Math.min(d, daysInMonth(year, m)));
  while (isWeekend(x) || s.holidays.includes(x)) x = addDays(x, -1);
  return x;
}

/** date が給料日・ボーナス日から paydayWindowDays 日以内か。該当すればその支給日を返す */
export function paydayWindow(date, s) {
  const { y, m } = splitDate(date);
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  const candidates = [
    { kind: 'payday', date: paydayOf(y, m, s) },
    { kind: 'payday', date: paydayOf(prev.y, prev.m, s) },
    ...s.bonusDates.flatMap((b) => [y, y - 1].map((yy) => ({ kind: 'bonus', date: bonusDayOf(yy, b, s) }))),
  ];
  for (const c of candidates) {
    const k = diffDays(c.date, date);
    if (k >= 0 && k < s.paydayWindowDays) return { ...c, dayIndex: k };
  }
  return null;
}

export function isDayOff(date, s) {
  return !s.workdays.includes(weekday(date)) || s.holidays.includes(date);
}

/**
 * いま有効なトリガー
 * @param {Date} now
 * @param {object} s 設定
 * @param {{mediaReportedAt?: string|null}} ctx 最後に「動画を見た」と申告した時刻（ISO）
 */
export function activeTriggers(now, s, ctx = {}) {
  const date = localDate(now);
  const min = minutesOfDay(now);
  const out = [];
  const pw = paydayWindow(date, s);
  if (pw) out.push({ id: 'payday', ...TRIGGERS.payday, detail: `${pw.kind === 'bonus' ? 'ボーナス' : '給料日'}から${pw.dayIndex + 1}日目` });
  if (!isDayOff(date, s)) {
    const from = parseHM(s.workEnd) - s.preAlertMinutes;
    if (min >= from && min < parseHM(s.eveningUntil)) out.push({ id: 'after_work', ...TRIGGERS.after_work, detail: `${s.workEnd}〜${s.eveningUntil}` });
  } else {
    out.push({ id: 'holiday', ...TRIGGERS.holiday, detail: '休みの日' });
  }
  if (ctx.mediaReportedAt) {
    const ago = (now - new Date(ctx.mediaReportedAt)) / 60000;
    if (ago >= 0 && ago < MEDIA_ACTIVE_MINUTES) out.push({ id: 'media', ...TRIGGERS.media, detail: `${Math.floor(ago)}分前に申告` });
  }
  return out;
}

/**
 * now から days 日先までの先回り通知の予定。通知の文面には金額や理由を出さない（ロック画面に見えるため）。
 * @returns {Array<{at: Date, trigger: string, title: string, body: string, action?: string}>}
 */
export function upcomingReminders(now, s, days = 7) {
  const out = [];
  const today = localDate(now);
  const paydayAt = 8 * 60; // 給料日は朝 8:00
  for (let i = 0; i <= days; i++) {
    const d = addDays(today, i);
    const { y, m } = splitDate(d);
    if (paydayOf(y, m, s) === d) {
      out.push({ at: atLocal(d, paydayAt), trigger: 'payday', title: '今日は給料日です', body: '資金ロックのチェックリストを先に済ませましょう', action: 'payday_lock' });
    }
    for (const b of s.bonusDates) {
      if (bonusDayOf(y, b, s) === d) {
        out.push({ at: atLocal(d, paydayAt), trigger: 'payday', title: '今日はボーナス日です', body: '使う前に、先取り貯蓄を済ませましょう', action: 'payday_lock' });
      }
    }
    if (isDayOff(d, s)) {
      out.push({ at: atLocal(d, parseHM(s.holidayMorning)), trigger: 'holiday', title: 'おはようございます', body: '今日の予定を1つ決めておきましょう。迷ったら SOS を開いてください' });
    } else {
      out.push({ at: atLocal(d, parseHM(s.workEnd) - s.preAlertMinutes), trigger: 'after_work', title: 'もうすぐ退勤です', body: '帰り道はまっすぐ帰る道を選びましょう。寄りたくなったら SOS' });
    }
  }
  return out.filter((r) => r.at >= now).sort((a, b) => a.at - b.at);
}

/** 給料日の資金ロックを表示すべきか（給料日の警戒期間中で、その支給分のチェックがまだ） */
export function needsPaydayLock(now, s, locks) {
  const pw = paydayWindow(localDate(now), s);
  if (!pw) return null;
  const done = locks.some((l) => l.payday === pw.date && compareDate(l.date, pw.date) >= 0);
  return done ? null : { payday: pw.date, kind: pw.kind, items: s.paydayChecklist };
}
