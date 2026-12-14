// バックアップ（JSON）と表計算用の書き出し（CSV）
// JSON はイベントをそのまま入れるので、取り込み直しても、別の端末に入れても同じ状態に戻る（重複しない）。
import { validateEvent, sortEvents } from '../core/events.js?v=2c0e8f1e17';
import { TRIGGERS } from '../core/triggers.js?v=2c0e8f1e17';

export const BACKUP_FORMAT = 'sotsupachi-backup';

export function toBackupJson(events, now = new Date()) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: now.toISOString(), count: events.length, events: sortEvents(events) }, null, 2);
}

export function parseBackupJson(text) {
  let obj;
  try { obj = JSON.parse(text.replace(/^﻿/, '')); } catch { throw new RangeError('JSON として読めません'); }
  if (obj?.format !== BACKUP_FORMAT || !Array.isArray(obj.events)) throw new RangeError('卒パチのバックアップではありません');
  if (obj.version > 1) throw new RangeError('新しい版のバックアップです。アプリを更新してください');
  return obj.events.map(validateEvent);
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  // 表計算ソフトで式として実行されないように先頭の = + - @ を無害化
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** 日ごとの記録の CSV（Excel で文字化けしないよう BOM つき） */
export function checkinsCsv(state) {
  const head = ['日付', '結果', '守れた額', '損失', '気分', 'トリガー', 'メモ'];
  const rows = state.checkins.map((c) => [
    c.date,
    c.result === 'clean' ? '行かなかった' : 'スリップ',
    c.result === 'clean' ? (c.daily ?? state.daily) : 0,
    c.result === 'slip' ? (c.loss ?? 0) : 0,
    c.mood ?? '',
    (c.triggers ?? []).map((t) => TRIGGERS[t]?.label ?? t).join(' / '),
    c.note ?? '',
  ]);
  return '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
