// 卒パチ モバイル画面（薄い UI アダプタ）。計算と判断はすべて core に任せ、ここは表示と操作だけ。
import * as C from '../core/index.js';
import { toBackupJson, parseBackupJson, checkinsCsv } from '../storage/backup.js';
import { WebEventStore, MemoryEventStore } from './web-store.js';
import { createFeedback } from './feedback.js';

// 画面確認用の起動設定（スクリーンショットのときだけ入る。普段は null）
const BOOT = window.__SOTSU_BOOT__ ?? null;
const now = () => (BOOT?.now ? new Date(BOOT.now) : new Date());
const rng = BOOT?.seed != null ? C.seededRng(BOOT.seed) : Math.random;
const fb = createFeedback();

const $app = document.getElementById('app');
const $fx = document.getElementById('fx');
const $edge = document.getElementById('edge');
const $toast = document.getElementById('toast');
const $gauge = document.getElementById('gauge');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const yen = C.yen;
const WD = ['日', '月', '火', '水', '木', '金', '土'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dot = (d) => `${d.replaceAll('-', '.')} ${WD[C.weekday(d)]}`;
const md = (d) => { const { m, d: dd } = C.splitDate(d); return `${String(m).padStart(2, '0')}.${String(dd).padStart(2, '0')} ${WD[C.weekday(d)]}`; };
const mmss = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}<span class="colon">:</span>${String(sec % 60).padStart(2, '0')}`;

let store;
let state;
const ui = { tab: 'home', sheet: null, sos: false, busy: false, ...(BOOT?.ui ?? {}) };
const P = () => state.params;

// ── 保存と状態 ──────────────────────────────────────

async function refresh() {
  state = C.buildState(await store.all(), now());
  render();
}

/** コアのコマンドを実行して保存する。失敗は画面に出して null */
async function exec(fn, args) {
  try {
    const r = fn(state, args, { now: now(), device: store.device });
    await store.add(Array.isArray(r) ? r : r.events);
    await refresh();
    return r;
  } catch (e) {
    toast(e.message, true);
    return null;
  }
}

function toast(msg, error = false) {
  $toast.textContent = msg;
  $toast.className = `show${error ? ' error' : ''}`;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { $toast.className = ''; }, 2400);
}

// ── 独自の形 ────────────────────────────────────────

/** SOS の八角形マーク */
const sosMark = (size = 28, fill = 'currentColor', ink = '#0c0c0e') =>
  `<svg class="sosmark" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><path d="M10.6 1.5h10.8l9.1 9.1v10.8l-9.1 9.1H10.6l-9.1-9.1V10.6z" fill="${fill}"/><rect x="14.4" y="7.5" width="3.2" height="11.5" rx="1.4" fill="${ink}"/><rect x="14.4" y="21.4" width="3.2" height="3.2" rx="1.4" fill="${ink}"/></svg>`;

const RARITY_FILL = { N: '#5a5a60', R: '#ff3b30', SR: '#f2b33d', SSR: 'url(#prism)' };
/** 図鑑バッジ（六角形のエンブレム） */
function emblem(rarity, size = 64, locked = false) {
  const f = locked ? '#1c1c1f' : RARITY_FILL[rarity];
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <defs><linearGradient id="prism" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff2d2d"/><stop offset=".2" stop-color="#ff2d2d"/><stop offset=".2" stop-color="#ffd21f"/><stop offset=".4" stop-color="#ffd21f"/>
      <stop offset=".4" stop-color="#19e07a"/><stop offset=".6" stop-color="#19e07a"/><stop offset=".6" stop-color="#2f7bff"/><stop offset=".8" stop-color="#2f7bff"/>
      <stop offset=".8" stop-color="#b44bff"/><stop offset="1" stop-color="#b44bff"/></linearGradient></defs>
    <path d="M32 3l25 14.5v29L32 61 7 46.5v-29z" fill="${f}"/>
    <path d="M32 3l25 14.5L32 32z" fill="#ffffff" opacity="${locked ? 0.03 : 0.28}"/>
    <path d="M7 46.5L32 32v29z" fill="#000" opacity="0.28"/>
    <path d="M32 14l15 8.7v17.4L32 48.8 17 40.1V22.7z" fill="none" stroke="${locked ? '#2a2a2f' : '#0c0c0e'}" stroke-width="2.5"/>
    ${locked ? '<text x="32" y="38" text-anchor="middle" font-size="16" font-weight="800" fill="#3a3a40" font-family="monospace">?</text>' : ''}
  </svg>`;
}

// ── 部品 ────────────────────────────────────────────

function tabs() {
  const t = (id, label) => `<button data-act="tab" data-tab="${id}" class="${ui.tab === id ? 'on' : ''}">${label}</button>`;
  return `<nav class="tabs">${t('home', 'ホーム')}${t('log', '記録')}${t('dex', '図鑑')}${t('set', '設定')}</nav>`;
}

function topbar(title, sub, withSos = true) {
  return `<header class="topbar"><div class="wordmark"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>
    ${withSos ? `<button class="sos-chip" data-act="sos">${sosMark(18, 'var(--sos)')}SOS</button>` : ''}</header>`;
}

function bigYen(n) {
  return `<div class="big num ${n < 0 ? 'neg' : ''}">${n < 0 ? '−' : ''}<span class="cur">¥</span>${Math.abs(n).toLocaleString('ja-JP')}</div>`;
}

function canDraw() {
  const p = P();
  return p.lottery && (state.tickets.balance > 0 || (state.activeSos && state.tickets.sosFreeLeft > 0));
}

function launcher() {
  if (!P().lottery) return '<p class="lead">卒業期。演出はもう回さない。チェックインの通知だけが届く。</p>';
  const free = state.activeSos ? state.tickets.sosFreeLeft : 0;
  const scale = Array.from({ length: 11 }, (_, i) => {
    const y = 6 + (i / 10) * 172;
    return `<i class="${i % 5 === 0 ? 'm' : ''}" style="top:${y}px"></i>${i % 5 === 0 ? `<b style="top:${y}px">${i * 10}</b>` : ''}`;
  }).join('');
  return `<div class="launch ${canDraw() ? '' : 'off'}">
      <div class="lever" data-lever><div class="lever-body"><div class="scale">${scale}</div><div class="slot"><div class="trail"></div><div class="handle"><i></i><i></i><i></i></div></div></div><span class="cap">LEVER ↓</span></div>
      <div class="hold" data-orb><div class="pad"><div class="fill"></div><div class="grad"></div><span>HOLD<small>3 SEC</small></span></div><span class="cap">押し込む</span></div>
    </div>
    <p class="launch-note">${free ? `無料 あと${free}回 ・ ` : ''}チケット ${state.tickets.balance}枚${canDraw() ? '' : ' ・ 今は回せない'}</p>`;
}

const TRIGGER_LINE = {
  payday: (t) => [t.detail.replace('から', '+').replace('日目', '日'), '給料日の直後。手元の金を先に逃がす。'],
  after_work: () => [`${state.settings.workEnd}–${state.settings.eveningUntil}`, '仕事帰りの時間帯。まっすぐ帰る。'],
  holiday: () => ['休日', '予定を1つ決める。暇が一番危ない。'],
  media: () => ['動画', '新台を見た直後。3時間はアプリを閉じる。'],
};

// ── 画面 ────────────────────────────────────────────

function onboarding() {
  return `<main class="screen onb">
    <div class="wordmark"><b>卒パチ</b><span>SOTSU-PACHI</span></div>
    <h1>パチンコに消えていた金を、<br><em>自分の手元に残す。</em></h1>
    <p class="lead">最初は代わりの刺激を多めに。週ごとに減らしていく。負けた日があっても、0日には戻らない。</p>
    <div class="f"><span class="lbl">月にいくら使っていたか</span>
      <div class="yen-big"><span>¥</span><input id="o-monthly" inputmode="numeric" value="75,000" aria-label="月の投資額"></div>
      <div class="quick">${[50000, 75000, 100000].map((v) => `<button class="chip" data-act="quick" data-v="${v}">${yen(v)}</button>`).join('')}</div></div>
    <div class="group">
      <label class="srow"><span>最初の目標</span><input id="o-goal" class="sinp" inputmode="numeric" value="300,000"></label>
      <label class="srow"><span>給料日</span><input id="o-payday" class="sinp" inputmode="numeric" value="25"></label>
    </div>
    <div class="f" style="margin-top:22px"><span class="lbl">やめる理由（SOS で見る）</span><input id="o-reason" class="inp" placeholder="家族と旅行に行く" maxlength="60"></div>
    <button class="btn-white" data-act="init">今日から始める</button>
    <p class="lead" style="font-size:12px;margin-top:14px">記録はこの端末の中だけ。暗号化して保存し、外には送らない。</p>
  </main>`;
}

function home() {
  const s = state, st = s.stats, v = s.savings, p = s.projection, g = s.stage;
  const pct = v.progressPct;
  const ticks = Array.from({ length: 11 }, (_, i) => `<i class="${i % 5 === 0 ? 'm' : ''}" style="left:${i * 10}%"></i>`).join('');
  const lines = [];
  if (s.activeSos) {
    const sv = C.sosView(s, now());
    lines.push(`<div class="notice red"><span class="tag">SOS</span><span>冷却中 <b class="num" data-sos-left>${sv.remainingText.replace('あと ', '')}</b></span><button class="go" data-act="sos-open">戻る →</button></div>`);
  }
  if (s.paydayLock) lines.push(`<div class="notice"><span class="tag">LOCK</span><span>給料日。先に金を逃がす。</span><button class="go" data-act="lock">ロック →</button></div>`);
  for (const t of s.triggers.slice(0, 2)) {
    const [tag, text] = TRIGGER_LINE[t.id](t);
    lines.push(`<div class="notice"><span class="tag">${esc(tag)}</span><span>${text}</span></div>`);
  }
  const todayRec = s.checkins.find((x) => x.date === s.today);
  const action = !todayRec
    ? `<button class="btn-main" data-act="checkin"><span class="l1">今日も行かなかった</span><span class="l2 num">+${yen(s.daily)}を守った</span><span class="arrow">→</span></button>`
    : todayRec.result === 'clean'
      ? `<div class="done"><span class="check">✓</span><div><b>今日は守った</b><span class="num">+${yen(todayRec.daily ?? s.daily)}</span></div></div>`
      : `<div class="done"><span class="check" style="background:#3a3a40;color:var(--text)">・</span><div><b>今日の記録は残した</b><span style="color:var(--sub)">0日には戻らない</span></div></div>`;
  const rows = [];
  if (P().lottery) rows.push(`<button class="rowi" data-act="play"><span class="k">チケット</span><span class="v num">${s.tickets.balance}枚</span><span class="chev">›</span></button>`);
  rows.push(`<div class="rowi"><span class="k">累計で守った</span><span class="v num" style="color:var(--pos)">${yen(v.protectedTotal)}</span></div>`);
  rows.push(`<div class="rowi"><span class="k">連続</span><span class="v num">${st.currentStreak}日<span style="color:var(--dim);font-weight:500"> ／ 最長 ${st.bestStreak}日</span></span></div>`);
  rows.push(`<button class="rowi" data-act="reward"><span class="k">ご褒美を使った</span><span class="v" style="color:var(--sub);font-weight:500">記録する</span><span class="chev">›</span></button>`);
  return `<main class="screen">
    ${topbar('卒パチ', dot(s.today), false)}
    <section>
      <div class="eyebrow"><span>仮想貯蓄</span><span class="num">目標 ${yen(v.goal)}</span></div>
      ${bigYen(v.savings)}
      <div class="meter"><div class="fill" style="width:${pct}%"></div></div>
      <div class="ticks">${ticks}</div>
      <div class="meter-legend num"><b>${pct}%</b><span>残り ${yen(v.remaining)}</span></div>
      <div class="eta"><span class="k">達成予定</span><span class="v num">${p.achieved ? '達成' : p.date ? dot(p.date) : '—'}</span><span class="d num">${p.days ? `あと${p.days}日` : ''}</span></div>
    </section>
    ${lines.join('')}
    <section class="actions">
      ${action}
      <button class="btn-sos" data-act="sos">${sosMark(34, '#fff', 'var(--sos)')}<span><b>SOS</b><small>衝動ブロック ・ まず15分</small></span></button>
      ${!todayRec ? '<button class="link" data-act="slip">行ってしまった日の記録 →</button>' : ''}
    </section>
    <section class="trio">
      <div><span class="k">通算勝率</span><b class="num">${st.successRate ?? '—'}${st.successRate === null ? '' : '<small>%</small>'}</b><span class="s num">${st.recordedDays}日中${st.successDays}日</span></div>
      <div><span class="k">パッチ段階</span><b>Stage ${g.stage}</b><span class="s"><span class="segs">${[1, 2, 3].map((n) => `<i class="${n <= g.stage ? 'on' : ''}"></i>`).join('')}</span>${g.week}週目</span></div>
      <div><span class="k">ご褒美残枠</span><b class="num">${yen(v.rewardBalance)}</b><span class="s">${Math.round(g.rewardBps / 10) / 10}%を解放中</span></div>
    </section>
    <section class="rows">${rows.join('')}</section>
  </main>`;
}

function heatmap() {
  const s = state;
  const end = C.addDays(s.today, 6 - C.weekday(s.today));
  const start = C.addDays(end, -34);
  const by = new Map(s.checkins.map((c) => [c.date, c.result]));
  let cells = WD.map((w) => `<div class="h">${w}</div>`).join('');
  for (const d of C.eachDate(start, end)) {
    const out = C.compareDate(d, s.settings.startDate) < 0 || C.compareDate(d, s.today) > 0;
    cells += `<button class="${out ? 'out' : ''} ${by.get(d) ?? ''} ${d === s.today ? 'today' : ''}" data-act="day" data-date="${d}" aria-label="${d}">${C.splitDate(d).d}</button>`;
  }
  return `<div class="heat">${cells}</div>
    <div class="legend"><span><i style="background:#2e6b4a"></i>守った</span><span><i style="background:#a3241c"></i>スリップ</span><span><i style="background:var(--bg3)"></i>未記録（押すと記録）</span></div>`;
}

function logScreen() {
  const s = state;
  const a = C.triggerAnalysis(s);
  const max = Math.max(1, ...Object.values(a.triggers).map((t) => t.days + t.sos));
  const recent = [...s.checkins].reverse().slice(0, 10).map((c) => c.result === 'clean'
    ? `<li><span class="d">${md(c.date)}</span><span>守った</span><span class="amt num">+${yen(c.daily ?? s.daily)}</span></li>`
    : `<li><span class="d">${md(c.date)}</span><span class="ng">スリップ</span><span class="amt num ng">−${yen(c.loss ?? 0)}</span></li>`).join('');
  const spends = [...s.spends].reverse().slice(0, 6).map((e) => `<li><span class="d">${md(e.date)}</span><span>${esc(e.data.memo || 'ご褒美')}</span><span class="amt num">${yen(e.data.amount)}</span></li>`).join('');
  return `<main class="screen">
    ${topbar('記録', `${s.stats.recordedDays}日 ・ 未記録 ${s.stats.unrecordedDays}日`)}
    <h4 style="margin-top:0">直近5週</h4>${heatmap()}
    <h4>トリガー別</h4>
    ${C.TRIGGER_IDS.map((id) => { const t = a.triggers[id]; return `<div class="tline"><div class="t"><span>${C.TRIGGERS[id].label}</span><span class="num">${t.days}日 ・ SOS ${t.sos} ・ 負け ${t.slips}</span></div><div class="bar"><i class="${t.slips ? 'hot' : ''}" style="width:${((t.days + t.sos) / max) * 100}%"></i></div></div>`; }).join('')}
    <h4>最近</h4><ul class="list">${recent || '<li><span class="empty">まだ無い</span></li>'}</ul>
    <h4>ご褒美に使った</h4><ul class="list">${spends || '<li><span class="empty">まだ無い。罪悪感なしで使っていい金。</span></li>'}</ul>
  </main>`;
}

function dexScreen() {
  const c = state.collection;
  return `<main class="screen">
    ${topbar('図鑑', `${c.seen} / ${c.total}`)}
    <p class="lead">変わるのは演出だけ。もらえるものは同じ。</p>
    <div class="dex">${c.items.map((i) => `<div class="it ${i.rarity} ${i.seen ? '' : 'lock'}"><span class="rar">${i.rarity}</span>${emblem(i.rarity, 58, !i.seen)}<span class="nm">${i.seen ? esc(i.name) : '未発見'}</span></div>`).join('')}</div>
  </main>`;
}

function setScreen() {
  const s = state.settings;
  const row = (id, label, value, attrs = '') => `<label class="srow"><span>${label}</span><input id="${id}" class="sinp" value="${esc(value)}" ${attrs}></label>`;
  return `<main class="screen">
    ${topbar('設定', `${s.startDate.replaceAll('-', '.')} 開始`)}
    <h4 style="margin-top:0">お金</h4><div class="group">
      ${row('s-monthly', '月の平均投資額', s.monthlyLoss.toLocaleString('ja-JP'), 'inputmode="numeric"')}
      ${row('s-goal', '目標額', s.goal.toLocaleString('ja-JP'), 'inputmode="numeric"')}
      <div class="srow"><span>1日あたり守る額</span><b class="num">${yen(state.daily)}</b></div></div>
    <h4>トリガーの時間</h4><div class="group">
      ${row('s-payday', '給料日', s.payday, 'inputmode="numeric"')}
      ${row('s-bonus', 'ボーナス日', s.bonusDates.join(', '), 'placeholder="06-10, 12-10"')}
      ${row('s-workend', '退勤', s.workEnd, 'type="time"')}
      ${row('s-until', '夕方の警戒の終わり', s.eveningUntil, 'type="time"')}
      ${row('s-morning', '休日の朝の通知', s.holidayMorning, 'type="time"')}</div>
    <h4>パッチ段階</h4><div class="group">
      <label class="srow"><span>段階</span><select id="s-stage" class="sinp">
        ${[['auto', '週数で自動'], ['1', 'Stage1 に固定'], ['2', 'Stage2 に固定'], ['3', 'Stage3 に固定']].map(([v, l]) => `<option value="${v}" ${String(s.stageOverride ?? 'auto') === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label></div>
    <button class="btn-white" data-act="save">保存</button>
    <h4>やめる理由</h4><div class="group">
      ${s.reasons.map((r, i) => `<div class="srow"><span>${esc(r)}</span><button class="del" data-act="reason-del" data-i="${i}">削除</button></div>`).join('') || '<div class="srow"><span style="color:var(--dim)">まだ無い</span></div>'}</div>
    <div class="inline-add"><input id="s-reason" placeholder="娘の学費を貯める" maxlength="60"><button data-act="reason-add">追加</button></div>
    <h4>データ</h4><div class="group">
      <button class="rowi" data-act="export-json"><span>バックアップを書き出す</span><span class="chev" style="margin-left:auto">›</span></button>
      <button class="rowi" data-act="export-csv"><span>CSV で書き出す</span><span class="chev" style="margin-left:auto">›</span></button>
      <button class="rowi" data-act="import"><span>バックアップを取り込む</span><span class="chev" style="margin-left:auto">›</span></button></div>
    <p class="lead" style="font-size:12px;margin-top:12px">端末の中では暗号化している。書き出したファイルは暗号化されない。</p>
    <input type="file" id="s-file" accept="application/json,.json" hidden>
  </main>`;
}

// ── シート ──────────────────────────────────────────

function sheetHtml() {
  const sh = ui.sheet;
  if (!sh) return '';
  let body = '';
  const triggerChips = () => `<div class="f"><span class="lbl">今日あったこと</span><div class="chips">${C.TRIGGER_IDS.map((t) => `<button class="chip ${sh.triggers.has(t) ? 'on' : ''}" data-act="trig" data-v="${t}">${C.TRIGGERS[t].label}</button>`).join('')}</div></div>`;
  const mood = () => `<div class="f"><span class="lbl">気分</span><div class="scale5">${[1, 2, 3, 4, 5].map((n) => `<button data-act="mood" data-v="${n}" class="${sh.mood === n ? 'on' : ''}">${n}</button>`).join('')}</div><div class="scale5-l"><span>しんどい</span><span>いい</span></div></div>`;
  if (sh.kind === 'checkin' && sh.mode === 'clean') {
    const retro = sh.date !== state.today;
    body = `<h2>今日も行かなかった${retro ? `<small>${md(sh.date)}</small>` : ''}</h2>
      <p class="lead num">+${yen(state.daily)}を守った。きっかけだけ残す。</p>
      ${mood()}${triggerChips()}
      <div class="f"><span class="lbl">メモ</span><input id="c-note" class="inp" maxlength="100" placeholder="まっすぐ帰れた"></div>
      <button class="btn-white" data-act="checkin-save">記録する</button>`;
  } else if (sh.kind === 'checkin') {
    body = `<h2>0日には戻らない。</h2><p class="lead">今日の記録を残して次へ進む。${state.stats.successDays}日分の勝ちはそのまま。</p>
      <div class="f"><span class="lbl">使った額</span><div class="yen-big"><span>¥</span><input id="c-loss" inputmode="numeric" placeholder="0" aria-label="使った額"></div></div>
      ${mood()}${triggerChips()}
      <div class="f"><span class="lbl">メモ</span><input id="c-note" class="inp" maxlength="100" placeholder="駅前で新台ののぼりを見た"></div>
      <button class="btn-white" data-act="checkin-save">記録して次へ</button>`;
  } else if (sh.kind === 'sosReason') {
    body = `<h2>今行くと、今日の<span class="num">${yen(state.daily)}</span>と達成日が遠のく。</h2><p class="lead">まず15分だけ待とう。きっかけは？</p>
      <div class="picks">${Object.entries(C.SOS_REASONS).map(([k, l]) => `<button data-act="sos-start" data-v="${k}">${l}</button>`).join('')}</div>`;
  } else if (sh.kind === 'lock') {
    const need = state.paydayLock;
    body = `<h2>給料日。先に逃がす。</h2><p class="lead">${md(need.payday)} ・ 手元に金がある今が一番危ない。</p>
      <div class="picks">${need.items.map((t, i) => `<button class="${sh.items.has(i) ? 'on' : ''}" data-act="lock-item" data-v="${i}">${esc(t)}</button>`).join('')}</div>
      <button class="btn-white" data-act="lock-save">ロックした</button>`;
  } else if (sh.kind === 'reward') {
    body = `<h2>ご褒美残枠 <span class="num">${yen(state.savings.rewardBalance)}</span></h2><p class="lead">行かなかった分の${Math.round(state.stage.rewardBps / 10) / 10}%。罪悪感なしで使っていい金。</p>
      <div class="f"><span class="lbl">使った額</span><div class="yen-big"><span>¥</span><input id="r-amount" inputmode="numeric" placeholder="0" aria-label="使った額"></div></div>
      <div class="f"><span class="lbl">何に</span><input id="r-memo" class="inp" maxlength="40" placeholder="焼肉"></div>
      <button class="btn-white" data-act="reward-save">記録する</button>`;
  } else if (sh.kind === 'play') {
    body = `<h2>回す</h2><p class="lead">チケット1枚。レバーを下まで引くか、3秒押し込む。</p>${launcher()}`;
  } else if (sh.kind === 'went') {
    body = `<h2>0日には戻らない。</h2><p class="lead">${state.stats.successDays}日分の勝ちはそのまま残る。使った額だけ引く。</p>
      <div class="f"><span class="lbl">使った額</span><div class="yen-big"><span>¥</span><input id="w-loss" inputmode="numeric" placeholder="0" aria-label="使った額"></div></div>
      <button class="btn-white" data-act="went-save">記録して次へ</button>`;
  }
  return `<div class="veil" data-act="veil"><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${body}</div></div>`;
}

function segbar(remainingSec, minutes) {
  const on = Math.ceil(remainingSec / 60);
  return `<div class="segbar" data-seg>${Array.from({ length: minutes }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>`;
}

function sosScreen() {
  const v = C.sosView(state, now());
  if (!v) return '';
  const p = state.projection;
  const minutes = state.activeSos.minutes;
  return `<div class="sos-screen"><main class="screen">
    <div class="sos-top">${sosMark(26, 'var(--sos)', '#000')}<b>SOS</b><small>${esc(v.reasonLabel)}</small><button class="link" data-act="sos-close">閉じる</button></div>
    <div class="countdown num" data-tt>${mmss(v.remainingSec)}</div>
    ${segbar(v.remainingSec, minutes)}
    <div class="segbar-l"><span>${minutes}:00</span><span>衝動の波が引くまで</span><span>0:00</span></div>
    <p class="sos-copy">今行くと、今日の<em class="num">${yen(v.atStake)}</em>と達成日が遠のく。</p>
    <p class="sos-sub">まず15分だけ待とう。</p>
    <div class="figs">
      <div><span>今日失う</span><b class="num red">${yen(v.atStake)}</b></div>
      <div><span>達成予定</span><b class="num">${p.date ? p.date.slice(5).replace('-', '.') : '—'}</b></div>
      <div><span>積み上げ</span><b class="num">${yen(v.savings)}</b></div>
    </div>
    ${v.reasons.length ? `<h4>やめる理由</h4><ol class="why">${v.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>` : ''}
    ${v.lottery ? `<h4>ガス抜き ・ 金は動かない</h4>${launcher()}` : ''}
    <div class="sos-actions">
      <button class="btn-white" data-act="sos-held" ${v.done ? '' : 'disabled'} data-held>${v.done ? '耐えきった' : '15分たったら押せる'}</button>
      <button class="link" style="justify-self:center" data-act="sos-went">行ってしまった</button>
    </div>
  </main></div>`;
}

function render() {
  if (!state.initialized) {
    $app.innerHTML = onboarding();
    return;
  }
  const main = { home, log: logScreen, dex: dexScreen, set: setScreen }[ui.tab]();
  $app.innerHTML = main + tabs() + (ui.sos && state.activeSos ? sosScreen() : '') + sheetHtml();
}

// ── 画面外周のゲージ ────────────────────────────────────

function sizeGauge() {
  const w = window.innerWidth, h = window.innerHeight, m = 4, r = 46;
  $gauge.setAttribute('width', w);
  $gauge.setAttribute('height', h);
  $gauge.setAttribute('viewBox', `0 0 ${w} ${h}`);
  const left = `M${w / 2},${h - m} H${m + r} A${r},${r} 0 0 1 ${m},${h - m - r} V${m + r} A${r},${r} 0 0 1 ${m + r},${m} H${w / 2}`;
  const right = `M${w / 2},${h - m} H${w - m - r} A${r},${r} 0 0 0 ${w - m},${h - m - r} V${m + r} A${r},${r} 0 0 0 ${w - m - r},${m} H${w / 2}`;
  $gauge.querySelectorAll('path').forEach((p) => {
    p.setAttribute('d', p.dataset.side === 'l' ? left : right);
    if (p.classList.contains('tick')) p.setAttribute('stroke-dasharray', '0.35 4.65');
  });
}

/** 0〜1。外周を下から上へ満たし、臨界点（0.92）で白く光って震える */
function setGauge(x) {
  $gauge.toggleAttribute('hidden', x <= 0); // SVG 要素には hidden プロパティが無いので属性で切り替える
  $gauge.querySelectorAll('.bar').forEach((b) => b.setAttribute('stroke-dasharray', `${Math.max(0, Math.min(1, x)) * 100} 100`));
  $gauge.classList.toggle('critical', x >= 0.92);
}

// ── 演出 ────────────────────────────────────────────

const LADDER = ['BLUE', 'GREEN', 'RED', 'RAINBOW'];
const COUNT = [27, 58, 86, 100];
const LEVEL_MSG = ['', 'チャンス', '大チャンス', '虹'];
const pad3 = (n) => String(n).padStart(3, '0');

function fxBody(color, level, count, msg) {
  return `<div class="fx-lines"></div><div class="fx-frame"></div>
    <div class="fx-body">
      <div class="fx-ladder">${LADDER.map((l, i) => `<span class="${i <= level ? 'on' : ''} ${i === level ? 'cur' : ''}">${l}</span>`).join('')}</div>
      <div class="fx-k">期待度</div>
      <div class="fx-count num" data-count>${pad3(count)}</div>
      <div class="fx-msg">${msg}</div>
    </div>`;
}

/** 演出の1コマ（i 番目のステップ）を描く。animate なら数値を前の値から数え上げる */
function fxFrame(effect, i, animate = false) {
  const s = effect.steps[i];
  const prev = effect.steps[i - 1];
  const color = s.color ?? effect.steps.slice(0, i).reverse().find((x) => x.color)?.color ?? 'blue';
  const level = C.COLORS.indexOf(color);
  const revived = s.kind === 'color' && (prev?.kind === 'silence' || (prev?.kind === 'blackout' && effect.steps[i - 2]?.kind === 'silence'));
  if (s.kind === 'blackout') {
    $fx.className = 'fx blackout';
    $fx.innerHTML = `<div class="fx-void"><i class="dot"></i><svg viewBox="0 0 260 60"><polyline points="0,30 70,30 82,30 90,12 98,48 106,30 118,30 126,22 132,30 260,30"/></svg></div>`;
    return { color, level, revived };
  }
  const cls = { color: '', fake_end: 'fake', silence: 'silence' }[s.kind];
  $fx.className = `fx c-${color} ${cls} ${revived ? 'revive' : ''}`;
  const msg = s.kind === 'fake_end' ? '……止まった？' : s.kind === 'silence' ? '' : revived ? '復活' : LEVEL_MSG[level];
  const target = COUNT[level];
  const from = animate && s.kind === 'color' ? (level ? COUNT[level - 1] : 0) : target;
  $fx.innerHTML = fxBody(color, level, from, msg);
  if (animate && s.kind === 'color') {
    const el = $fx.querySelector('[data-count]');
    const t0 = performance.now(), dur = Math.min(s.ms * 0.8, 1200);
    const tick = () => {
      const x = Math.min(1, (performance.now() - t0) / dur);
      el.textContent = pad3(Math.round(from + (target - from) * (1 - (1 - x) ** 3)));
      if (x < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  return { color, level, revived };
}

function fxResult(effect, newIds = []) {
  if (effect.mode === 'simple') {
    $fx.className = 'fx c-green';
    $fx.innerHTML = `<div class="fx-result"><h2 class="metal">今日も守った</h2><p>${esc(effect.reward.message)}</p><button class="btn-white" data-act="fx-close">閉じる</button></div>`;
    return;
  }
  const color = effect.final;
  const rarity = C.COLLECTION.find((c) => c.id === `final_${color}`).rarity;
  $fx.className = `fx c-${color}`;
  $fx.innerHTML = `<div class="fx-lines"></div><div class="fx-slash s1"></div><div class="fx-slash s2"></div>
    <div class="fx-result">
      <div class="medal">${emblem(rarity, 84)}<div><span class="rar">${rarity}</span><b>${C.COLOR_LABEL[color]}まで昇格</b><small>${newIds.length ? `図鑑 NEW ×${newIds.length}` : '図鑑に記録済み'}</small></div></div>
      <h2 class="metal">${effect.revival ? '復活 ' : ''}${C.COLOR_LABEL[color]}確定</h2>
      <p>${esc(effect.reward.message)}</p>
      <button class="btn-white" data-act="fx-close">閉じる</button>
    </div>`;
}

function edgeFlash() {
  $edge.classList.remove('flash');
  void $edge.offsetWidth;
  $edge.classList.add('flash');
}

async function playFx(effect, preNotice, newIds) {
  const p = P();
  $fx.hidden = false;
  if (preNotice) {
    if (preNotice.kind === 'flash') edgeFlash();
    fb.sound('preNotice', p.soundVolume);
    fb.haptic('click', p.hapticIntensity);
    await sleep(700);
  }
  if (effect.mode !== 'simple') {
    for (let i = 0; i < effect.steps.length; i++) {
      const s = effect.steps[i];
      const f = fxFrame(effect, i, true);
      if (s.kind === 'color') {
        fb.sound(f.revived ? 'revival' : 'step', p.soundVolume, f.level);
        fb.haptic(s.haptic, p.hapticIntensity, { totalMs: s.ms });
      } else {
        fb.stop();
      }
      await sleep(s.ms);
    }
  }
  fxResult(effect, newIds);
  fb.sound(['red', 'rainbow'].includes(effect.final) ? 'fanfare' : 'done', p.soundVolume);
  fb.haptic('heartbeat', p.hapticIntensity);
}

async function startDraw() {
  if (ui.busy) return;
  ui.busy = true;
  setGauge(0);
  const seenBefore = new Set(state.collection.items.filter((i) => i.seen).map((i) => i.id));
  const r = await exec(C.cmdDraw, { rng });
  if (r) {
    const newIds = state.collection.items.filter((i) => i.seen && !seenBefore.has(i.id)).map((i) => i.id);
    await playFx(r.effect, r.preNotice, newIds);
  }
  ui.busy = false;
}

// ── 物理操作（レバー・長押し） ───────────────────────────

function startLever(e, box) {
  fb.unlock();
  const max = 150;
  const y0 = e.clientY;
  let d = 0, last = 0;
  box.setPointerCapture?.(e.pointerId);
  const move = (ev) => {
    d = Math.max(0, Math.min(max, ev.clientY - y0));
    box.style.setProperty('--pull', `${d}px`);
    setGauge(d / max);
    const step = Math.floor(d / 15); // 目盛り1つごとにクリック
    if (step > last) { fb.haptic('click', P().hapticIntensity * (0.4 + 0.6 * d / max)); fb.sound('click', P().soundVolume); }
    last = step;
  };
  const up = () => {
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerup', up);
    box.removeEventListener('pointercancel', up);
    const handle = box.querySelector('.handle');
    handle.style.transition = 'transform .3s cubic-bezier(.3,1.6,.5,1)';
    box.style.setProperty('--pull', '0px');
    setTimeout(() => { handle.style.transition = ''; }, 320);
    if (d >= max - 4) startDraw(); else setGauge(0);
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
}

function startOrb(e, box) {
  fb.unlock();
  const p = P();
  const total = p.longPressMs;
  const t0 = performance.now();
  let raf = 0, finished = false;
  box.setPointerCapture?.(e.pointerId);
  fb.haptic('charge', p.hapticIntensity, { totalMs: total });
  fb.sound('charge', p.soundVolume, total);
  const cleanup = () => {
    cancelAnimationFrame(raf);
    box.classList.remove('hot');
    box.style.setProperty('--charge', 0);
    box.removeEventListener('pointerup', up);
    box.removeEventListener('pointercancel', up);
  };
  const loop = () => {
    const x = Math.min(1, (performance.now() - t0) / total);
    box.style.setProperty('--charge', x);
    box.classList.toggle('hot', x >= 0.92);
    setGauge(x);
    if (x >= 1) { finished = true; cleanup(); startDraw(); } else raf = requestAnimationFrame(loop);
  };
  const up = () => {
    if (finished) return;
    fb.stop();
    cleanup();
    setGauge(0);
    toast('3秒押し込むと弾ける');
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  raf = requestAnimationFrame(loop);
}

document.addEventListener('pointerdown', (e) => {
  if (!state?.initialized) return;
  const lever = e.target.closest('[data-lever]');
  const orb = e.target.closest('[data-orb]');
  if (lever) { e.preventDefault(); startLever(e, lever); }
  else if (orb) { e.preventDefault(); startOrb(e, orb); }
});

// ── 操作 ────────────────────────────────────────────

const val = (id) => document.getElementById(id)?.value?.trim() ?? '';

function download(name, text, type) {
  const file = new File([text], name, { type });
  if (/iP(hone|ad|od)/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const openCheckin = (mode, date = state.today, withTriggers = true) => {
  ui.sheet = { kind: 'checkin', mode, date, mood: null, triggers: new Set(withTriggers ? state.triggers.map((t) => t.id) : []) };
  render();
};

const ACTIONS = {
  tab: (el) => { ui.tab = el.dataset.tab; render(); window.scrollTo(0, 0); },
  quick: (el) => { document.getElementById('o-monthly').value = Number(el.dataset.v).toLocaleString('ja-JP'); },
  init: async () => {
    try {
      const reason = val('o-reason');
      await exec(C.cmdInit, { monthlyLoss: C.parseYen(val('o-monthly'), '月の投資額'), goal: C.parseYen(val('o-goal'), '目標額'), payday: Number(val('o-payday')), reasons: reason ? [reason] : [] });
    } catch (e) { toast(e.message, true); }
  },
  checkin: () => openCheckin('clean'),
  slip: () => openCheckin('slip'),
  day: (el) => openCheckin('clean', el.dataset.date, false),
  mood: (el) => {
    ui.sheet.mood = Number(el.dataset.v);
    el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el));
    fb.haptic('click', P().hapticIntensity);
  },
  trig: (el) => {
    const t = el.dataset.v, set = ui.sheet.triggers;
    set.has(t) ? set.delete(t) : set.add(t);
    el.classList.toggle('on', set.has(t));
  },
  'checkin-save': async () => {
    const sh = ui.sheet;
    const before = state.tickets.earned;
    const args = { date: sh.date, mood: sh.mood, triggers: [...sh.triggers], note: val('c-note') };
    try { if (sh.mode === 'slip') args.loss = C.parseYen(val('c-loss') || '0', '使った額'); } catch (e) { toast(e.message, true); return; }
    ui.sheet = null;
    const r = await exec(sh.mode === 'slip' ? C.cmdSlip : C.cmdCheckin, args);
    if (!r) return;
    if (sh.mode === 'slip') toast(`残した。${state.stats.successDays}日分の勝ちはそのまま。`);
    else {
      const got = state.tickets.earned - before;
      fb.sound('done', P().soundVolume);
      fb.haptic('heartbeat', P().hapticIntensity);
      toast(got > 0 ? `+${yen(state.daily)} 守った ・ チケット +${got}` : `+${yen(state.daily)} 守った`);
    }
  },
  sos: () => {
    fb.unlock();
    if (state.activeSos) { ui.sos = true; render(); return; }
    ui.sheet = { kind: 'sosReason' }; render();
  },
  'sos-open': () => { ui.sos = true; render(); },
  'sos-start': async (el) => {
    ui.sheet = null;
    const r = await exec(C.cmdSosStart, { reason: el.dataset.v });
    if (!r) return;
    ui.sos = true;
    render();
    fb.haptic('heartbeat', P().hapticIntensity);
    const pre = C.rollPreNotice(P(), rng);
    if (pre) { edgeFlash(); fb.sound('preNotice', P().soundVolume); }
  },
  'sos-close': () => { ui.sos = false; render(); },
  'sos-held': async () => {
    const before = state.tickets.earned;
    const r = await exec(C.cmdSosEnd, { outcome: 'held' });
    if (!r) return;
    ui.sos = false; render();
    fb.sound('fanfare', P().soundVolume);
    fb.haptic('heartbeat', P().hapticIntensity);
    const got = state.tickets.earned - before;
    toast(`耐えきった。${got ? `チケット +${got}` : ''}`);
  },
  'sos-went': () => { ui.sheet = { kind: 'went' }; render(); },
  'went-save': async () => {
    let loss;
    try { loss = val('w-loss') ? C.parseYen(val('w-loss'), '使った額') : undefined; } catch (e) { toast(e.message, true); return; }
    ui.sheet = null;
    const r = await exec(C.cmdSosEnd, { outcome: 'went', loss });
    if (r) { ui.sos = false; render(); toast('残した。次の SOS も押していい。'); }
  },
  lock: () => { ui.sheet = { kind: 'lock', items: new Set() }; render(); },
  'lock-item': (el) => {
    const i = Number(el.dataset.v), set = ui.sheet.items;
    set.has(i) ? set.delete(i) : set.add(i);
    el.classList.toggle('on', set.has(i));
    fb.haptic('click', P().hapticIntensity);
  },
  'lock-save': async () => {
    const items = [...ui.sheet.items];
    if (!items.length) { toast('済んだものを選ぶ', true); return; }
    ui.sheet = null;
    if (await exec(C.cmdLock, { items })) toast('ロックした');
  },
  reward: () => { ui.sheet = { kind: 'reward' }; render(); },
  'reward-save': async () => {
    let amount;
    try { amount = C.parseYen(val('r-amount'), '使った額'); } catch (e) { toast(e.message, true); return; }
    const memo = val('r-memo');
    ui.sheet = null;
    if (await exec(C.cmdRewardSpend, { amount, memo })) toast('記録した。罪悪感はいらない。');
  },
  play: () => { fb.unlock(); ui.sheet = { kind: 'play' }; render(); },
  veil: (el, e) => { if (e.target === el) { ui.sheet = null; render(); } },
  'fx-close': () => { $fx.hidden = true; $fx.innerHTML = ''; fb.stop(); ui.sheet = null; render(); },
  save: async () => {
    try {
      const s = state.settings;
      const stage = val('s-stage');
      const patch = {
        monthlyLoss: C.parseYen(val('s-monthly'), '月の投資額'),
        goal: C.parseYen(val('s-goal'), '目標額'),
        payday: Number(val('s-payday')),
        bonusDates: val('s-bonus').split(/[,、\s]+/).filter(Boolean),
        workEnd: val('s-workend'),
        eveningUntil: val('s-until'),
        holidayMorning: val('s-morning'),
        stageOverride: stage === 'auto' ? null : Number(stage),
      };
      for (const k of Object.keys(patch)) if (JSON.stringify(patch[k]) === JSON.stringify(s[k])) delete patch[k];
      if (!Object.keys(patch).length) { toast('変更なし'); return; }
      if (await exec(C.cmdConfig, patch)) toast('保存した');
    } catch (e) { toast(e.message, true); }
  },
  'reason-add': async () => {
    const r = val('s-reason');
    if (!r) return;
    if (await exec(C.cmdConfig, { reasons: [...state.settings.reasons, r] })) toast('追加した');
  },
  'reason-del': async (el) => {
    await exec(C.cmdConfig, { reasons: state.settings.reasons.filter((_, i) => i !== Number(el.dataset.i)) });
  },
  'export-json': async () => download(`sotsupachi_${state.today}.json`, toBackupJson(await store.all(), now()), 'application/json'),
  'export-csv': () => download(`sotsupachi_${state.today}.csv`, checkinsCsv(state), 'text/csv'),
  import: () => document.getElementById('s-file').click(),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.act];
  if (fn) fn(el, e);
});

document.addEventListener('change', async (e) => {
  if (e.target.id !== 's-file' || !e.target.files[0]) return;
  try {
    const events = parseBackupJson(await e.target.files[0].text());
    const n = await store.add(events);
    await refresh();
    toast(`取り込んだ（新しい記録 ${n}件）`);
  } catch (err) { toast(err.message, true); }
  e.target.value = '';
});

// SOS の残り時間を1秒ごとに更新（画面全体は描き直さない）
setInterval(() => {
  if (!state?.activeSos) return;
  const v = C.sosView(state, now());
  document.querySelectorAll('[data-sos-left]').forEach((x) => { x.textContent = v.remainingText.replace('あと ', ''); });
  const tt = document.querySelector('[data-tt]');
  if (!tt) return;
  tt.innerHTML = mmss(v.remainingSec);
  const on = Math.ceil(v.remainingSec / 60);
  document.querySelectorAll('[data-seg] i').forEach((x, i) => x.classList.toggle('on', i < on));
  const held = document.querySelector('[data-held]');
  if (v.done && held.disabled) { held.disabled = false; held.textContent = '耐えきった'; fb.sound('done', P().soundVolume); fb.haptic('heartbeat', P().hapticIntensity); }
}, 1000);

// ── 起動 ────────────────────────────────────────────

async function boot() {
  sizeGauge();
  window.addEventListener('resize', sizeGauge);
  store = BOOT ? new MemoryEventStore(BOOT.events ?? []) : await WebEventStore.open();
  await refresh();
  // 起動時の先告知（低確率。画面端が光るだけで、もらえるものは変わらない）
  if (!BOOT && state.initialized) {
    const pre = C.rollPreNotice(P(), rng);
    if (pre) setTimeout(edgeFlash, 400);
  }
  if (BOOT) {
    window.__sotsu = {
      fxFrame: (e, i) => { $fx.hidden = false; fxFrame(e, i); },
      fxResult: (e, ids) => { $fx.hidden = false; fxResult(e, ids); },
      gauge: (x) => setGauge(x),
      edge: () => $edge.classList.add('lit'),
      state: () => state,
    };
  }
}

boot().catch((e) => {
  $app.innerHTML = `<main class="screen"><p class="lead">起動できなかった: ${esc(e.message)}<br>プライベートブラウズでは保存できないことがある。</p></main>`;
});
