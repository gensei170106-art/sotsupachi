// 卒パチ モバイル画面（薄い UI アダプタ）。計算と判断はすべて core に任せ、ここは表示と操作だけ。
import * as C from '../core/index.js?v=2c0e8f1e17';
import { toBackupJson, parseBackupJson, checkinsCsv } from '../storage/backup.js?v=2c0e8f1e17';
import { WebEventStore, MemoryEventStore } from './web-store.js?v=2c0e8f1e17';
import { createFeedback } from './feedback.js?v=2c0e8f1e17';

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
const ui = { tab: 'home', sheet: null, sos: false, busy: false, machine: 'gem', count: 1, dexTab: 'item', ...(BOOT?.ui ?? {}) };
const P = () => state.params;
const M = () => C.machineOf(ui.machine);
const rankOf = (r) => C.RARITIES.indexOf(r);

// ── 保存と状態 ──────────────────────────────────────

async function refresh() {
  state = C.buildState(await store.all(), now(), { testFreeUntil: TEST_FREE_UNTIL });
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

const RARITY_FILL = { N: '#5a5a60', R: '#ff3b30', SR: '#f2b33d', SSR: 'url(#prism)', UR: 'url(#gold)' };
const RARITY_FX = { N: 'blue', R: 'green', SR: 'red', SSR: 'rainbow', UR: 'gold' };
// グラデーションの定義は1回だけ置く（同じ id を何度も書かない）
const EMBLEM_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="prism" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#ff2d2d"/><stop offset=".2" stop-color="#ff2d2d"/><stop offset=".2" stop-color="#ffd21f"/><stop offset=".4" stop-color="#ffd21f"/>
    <stop offset=".4" stop-color="#19e07a"/><stop offset=".6" stop-color="#19e07a"/><stop offset=".6" stop-color="#2f7bff"/><stop offset=".8" stop-color="#2f7bff"/>
    <stop offset=".8" stop-color="#b44bff"/><stop offset="1" stop-color="#b44bff"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff6c2"/><stop offset=".35" stop-color="#ffd34d"/><stop offset=".5" stop-color="#a86b00"/><stop offset=".7" stop-color="#ffe27a"/><stop offset="1" stop-color="#8a5200"/></linearGradient>
  <linearGradient id="aurora" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3dffb0"/><stop offset=".5" stop-color="#4c7dff"/><stop offset="1" stop-color="#d36bff"/></linearGradient>
</defs></svg>`;
/** 図鑑バッジ（六角形のエンブレム）。glyph はまんなかの一文字 */
function emblem(rarity, size = 64, locked = false, glyph = '') {
  const f = locked ? '#1c1c1f' : RARITY_FILL[rarity];
  const ink = rarity === 'N' ? '#f3f2ee' : '#0c0c0e';
  return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M32 3l25 14.5v29L32 61 7 46.5v-29z" fill="${f}"/>
    <path d="M32 3l25 14.5L32 32z" fill="#ffffff" opacity="${locked ? 0.03 : 0.28}"/>
    <path d="M7 46.5L32 32v29z" fill="#000" opacity="0.28"/>
    <path d="M32 14l15 8.7v17.4L32 48.8 17 40.1V22.7z" fill="${locked || !glyph ? 'none' : '#0c0c0e33'}" stroke="${locked ? '#2a2a2f' : '#0c0c0e'}" stroke-width="2.5"/>
    ${locked ? '<text x="32" y="38" text-anchor="middle" font-size="16" font-weight="800" fill="#3a3a40" font-family="monospace">?</text>'
      : glyph ? `<text x="32" y="39.5" text-anchor="middle" font-size="19" font-weight="900" fill="${ink}">${esc(glyph)}</text>` : ''}
  </svg>`;
}

/** テーマ色の見本（丸ではなく、斜めに切った札） */
function swatch(color, size = 40) {
  const fill = color === 'rainbow' ? 'url(#prism)' : color === 'aurora' ? 'url(#aurora)' : color;
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true">
    <path d="M8 0H40V32L32 40H0V8z" fill="${fill}"/><path d="M8 0H40L0 40V8z" fill="#fff" opacity=".18"/></svg>`;
}

/** 装備中のテーマ色を画面に反映する */
function applyTheme() {
  const id = state?.equipped?.theme;
  const color = id ? C.prizeOf(id)?.color : null;
  const root = document.documentElement;
  root.classList.toggle('theme-rainbow', color === 'rainbow');
  root.classList.toggle('theme-aurora', color === 'aurora');
  if (color && color.startsWith('#')) root.style.setProperty('--acc', color);
  else root.style.removeProperty('--acc');
}

// ── 部品 ────────────────────────────────────────────

function tabs() {
  const t = (id, label) => `<button data-act="tab" data-tab="${id}" class="${ui.tab === id ? 'on' : ''}">${label}</button>`;
  return `<nav class="tabs">${t('home', 'ホーム')}${t('log', '記録')}${t('gacha', 'ガチャ')}${t('dex', '図鑑')}${t('set', '設定')}</nav>`;
}

function topbar(title, sub, withSos = true) {
  return `<header class="topbar"><div class="wordmark"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>
    ${withSos ? `<button class="sos-chip" data-act="sos">${sosMark(18, 'var(--sos)')}SOS</button>` : ''}</header>`;
}

function bigYen(n) {
  return `<div class="big num ${n < 0 ? 'neg' : ''}">${n < 0 ? '−' : ''}<span class="cur">¥</span>${Math.abs(n).toLocaleString('ja-JP')}</div>`;
}

/** いま回す台と回数。SOS の画面では1枚の台の1回（無料枠）にする */
// テスト用: この日まではチケットなしで回せる（本人の指定 2026-12-14）。期間が終わると、その間に出た景品は外れる。
// やめるときは null にする。
const TEST_FREE_UNTIL = '2026-12-21';
const testNote = () => (state.testFree ? `テスト中・チケット不要（${state.testFree.until.slice(5).replace('-', '/')}まで）` : '');

function drawArgs() {
  if (ui.sos && state.activeSos) return { machine: M().cost === 1 ? ui.machine : 'gem', count: 1 };
  return { machine: ui.machine, count: ui.count };
}

/** いまの台と回数で回すと、無料枠を使うか。何枚いるか */
function drawCost() {
  const { machine, count } = drawArgs();
  const m = C.machineOf(machine);
  const test = !!state.testFree;
  const free = !test && !!state.activeSos && state.tickets.sosFreeLeft > 0 && count === 1 && m.cost === 1;
  return { test, free, cost: free || test ? 0 : m.cost * count, m, count };
}

function canDraw() {
  if (!P().lottery) return false;
  const c = drawCost();
  return c.test || c.free || state.tickets.balance >= c.cost;
}

function launcher() {
  if (!P().lottery) return '<p class="lead">卒業期。ガチャはもう回さない。チェックインの通知だけが届く。</p>';
  const c = drawCost();
  const scale = Array.from({ length: 11 }, (_, i) => {
    const y = 6 + (i / 10) * 172;
    return `<i class="${i % 5 === 0 ? 'm' : ''}" style="top:${y}px"></i>${i % 5 === 0 ? `<b style="top:${y}px">${i * 10}</b>` : ''}`;
  }).join('');
  return `<div class="launch ${canDraw() ? '' : 'off'}">
      <div class="lever" data-lever><div class="lever-body"><div class="scale">${scale}</div><div class="slot"><div class="trail"></div><div class="handle"><i></i><i></i><i></i></div></div></div><span class="cap">LEVER ↓</span></div>
      <div class="hold" data-orb><div class="pad"><div class="fill"></div><div class="grad"></div><span>HOLD<small>3 SEC</small></span></div><span class="cap">押し込む</span></div>
    </div>
    <p class="launch-note">${esc(c.m.name)} ・ ${c.count === 1 ? '1回' : `${c.count}連`} ・ ${c.test ? testNote() : c.free ? `無料（あと${state.tickets.sosFreeLeft}回）` : `${c.cost}枚使う`} ・ 残り ${state.tickets.balance}枚${canDraw() ? '' : ' ・ 足りない'}</p>`;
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
  if (P().lottery) rows.push(`<button class="rowi" data-act="play"><span class="k">チケット</span><span class="v num">${s.tickets.balance}枚<span style="color:var(--dim);font-weight:500"> ・ ガチャへ</span></span><span class="chev">›</span></button>`);
  rows.push(`<button class="rowi" data-act="tab" data-tab="dex"><span class="k">図鑑</span><span class="v num">${s.prizes.owned} / ${s.prizes.total}</span><span class="chev">›</span></button>`);
  rows.push(`<div class="rowi"><span class="k">累計で守った</span><span class="v num" style="color:var(--pos)">${yen(v.protectedTotal)}</span></div>`);
  rows.push(`<div class="rowi"><span class="k">連続</span><span class="v num">${st.currentStreak}日<span style="color:var(--dim);font-weight:500"> ／ 最長 ${st.bestStreak}日</span></span></div>`);
  rows.push(`<button class="rowi" data-act="reward"><span class="k">ご褒美を使った</span><span class="v" style="color:var(--sub);font-weight:500">記録する</span><span class="chev">›</span></button>`);
  const title = s.equipped.title ? C.prizeOf(s.equipped.title) : null;
  return `<main class="screen">
    ${topbar('卒パチ', dot(s.today), false)}
    ${title ? `<div class="title-line r-${title.rarity}"><span>称号</span><b>${esc(title.name)}</b></div>` : ''}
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

const pctLabel = (bps) => `${Math.round(bps) / 100}%`;

function gachaScreen() {
  const s = state, m = M();
  if (!P().lottery) {
    return `<main class="screen">${topbar('ガチャ', '閉店')}<p class="lead">卒業期。ガチャは閉じた。集めた景品は図鑑に残っている。</p></main>`;
  }
  const machines = C.MACHINES.map((x) => {
    const b = s.prizes.byMachine[x.id];
    return `<button class="mc ${x.id === m.id ? 'on' : ''}" data-act="machine" data-id="${x.id}" style="--mc:${x.color}">
      <span class="mc-reel">${[x.reel[5], x.reel[6], x.reel[5]].map((g) => `<i>${g}</i>`).join('')}</span>
      <b>${esc(x.name)}</b><span class="mc-sub num">${x.cost}枚 ・ ${b.owned}/${b.total}</span></button>`;
  }).join('');
  const rates = C.RARITIES.filter((r) => m.rates[r] > 0).map((r) => `<div><span class="rr r-${r}">${r}</span><b class="num">${pctLabel(m.rates[r])}</b></div>`).join('');
  const left = s.pity.tenjo - s.pity.count;
  const seg = (n, label, sub) => `<button class="${ui.count === n ? 'on' : ''}" data-act="count" data-v="${n}"><b>${label}</b><small>${sub}</small></button>`;
  return `<main class="screen gacha-screen" style="--mc:${m.color}">
    ${topbar('ガチャ', state.testFree ? testNote() : `チケット ${s.tickets.balance}枚`)}
    <div class="machines">${machines}</div>
    <p class="mc-blurb">${esc(m.blurb)}</p>
    <div class="rates">${rates}</div>
    <div class="tenjo"><div class="t"><span>天井</span><span class="num">あと <b>${left}</b> 回で SSR 以上</span></div><div class="bar"><i style="width:${(s.pity.count / s.pity.tenjo) * 100}%"></i></div></div>
    <div class="count-seg">${seg(1, '1回', `${m.cost}枚`)}${seg(C.MULTI, `${C.MULTI}連`, `${m.cost * C.MULTI}枚 ・ SR以上1つ確定`)}</div>
    ${launcher()}
    <p class="lead" style="font-size:12px;margin-top:16px">景品は図鑑のアイテム・称号・テーマ色だけ。お金は動かない。SSR 以上が出ると RUSH に入る。</p>
  </main>`;
}

function dexScreen() {
  const s = state, c = s.collection, pz = s.prizes;
  const tab = (id, label, n) => `<button class="${ui.dexTab === id ? 'on' : ''}" data-act="dextab" data-v="${id}">${label}<small class="num">${n}</small></button>`;
  const card = (i) => `<div class="it ${i.rarity} ${i.owned ? '' : 'lock'}"><span class="rar">${i.rarity}</span>${emblem(i.rarity, 50, !i.owned, i.glyph)}
    <span class="nm">${i.owned ? esc(i.name) : '？？？'}</span>${i.count > 1 ? `<span class="cnt num">×${i.count}</span>` : ''}</div>`;
  let body = '';
  if (ui.dexTab === 'item') {
    body = C.MACHINES.map((m) => {
      const list = pz.items.filter((i) => i.kind === 'item' && i.series === m.id);
      return `<h4 style="--mc:${m.color}"><i class="mcdot"></i>${esc(m.name)}<span class="num">${list.filter((i) => i.owned).length} / ${list.length}</span></h4><div class="dex">${list.map(card).join('')}</div>`;
    }).join('');
  } else if (ui.dexTab === 'title') {
    body = `<div class="group">${pz.items.filter((i) => i.kind === 'title').map((i) => {
      const on = s.equipped.title === i.id;
      return `<div class="srow ttl ${i.owned ? '' : 'lock'}"><span class="rr r-${i.rarity}">${i.rarity}</span><span>${i.owned ? esc(i.name) : '？？？'}</span>
        ${i.owned ? `<button class="eq ${on ? 'on' : ''}" data-act="equip" data-kind="title" data-id="${on ? '' : i.id}">${on ? '付けている' : '付ける'}</button>` : ''}</div>`;
    }).join('')}</div>`;
  } else if (ui.dexTab === 'theme') {
    body = `<div class="themes">${pz.items.filter((i) => i.kind === 'theme').map((i) => {
      const on = s.equipped.theme === i.id;
      return `<div class="th ${i.owned ? '' : 'lock'}">${i.owned ? swatch(i.color, 44) : swatch('#1c1c1f', 44)}<span class="rr r-${i.rarity}">${i.rarity}</span><b>${i.owned ? esc(i.name) : '？？？'}</b>
        ${i.owned ? `<button class="eq ${on ? 'on' : ''}" data-act="equip" data-kind="theme" data-id="${on ? '' : i.id}">${on ? '使っている' : '使う'}</button>` : ''}</div>`;
    }).join('')}</div>`;
  } else {
    body = `<p class="lead">これまでに見た演出。</p><div class="dex">${c.items.map((i) => `<div class="it ${i.rarity} ${i.seen ? '' : 'lock'}"><span class="rar">${i.rarity}</span>${emblem(i.rarity, 50, !i.seen)}<span class="nm">${i.seen ? esc(i.name) : '未発見'}</span></div>`).join('')}</div>`;
  }
  return `<main class="screen">
    ${topbar('図鑑', `景品 ${pz.owned} / ${pz.total}`)}
    <div class="dex-tabs">${tab('item', 'アイテム', `${pz.byKind.item.owned}/${pz.byKind.item.total}`)}${tab('title', '称号', `${pz.byKind.title.owned}/${pz.byKind.title.total}`)}${tab('theme', 'テーマ色', `${pz.byKind.theme.owned}/${pz.byKind.theme.total}`)}${tab('fx', '演出', `${c.seen}/${c.total}`)}</div>
    ${body}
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
    <h4>音</h4><div class="group">
      <button class="rowi" data-act="silent-ok"><span>マナーモードでも音を出す</span><b style="margin-left:auto">${fb.silentOk ? 'オン' : 'オフ'}</b></button>
      <button class="rowi" data-act="sound-test"><span>音を試す</span><span class="chev" style="margin-left:auto">›</span></button></div>
    <h4>データ</h4><div class="group">
      <button class="rowi" data-act="export-json"><span>バックアップを書き出す</span><span class="chev" style="margin-left:auto">›</span></button>
      <button class="rowi" data-act="export-csv"><span>CSV で書き出す</span><span class="chev" style="margin-left:auto">›</span></button>
      <button class="rowi" data-act="import"><span>バックアップを取り込む</span><span class="chev" style="margin-left:auto">›</span></button>
      <button class="rowi danger" data-act="reset"><span>データを初期化</span><span class="chev" style="margin-left:auto">›</span></button></div>
    <p class="lead" style="font-size:12px;margin-top:12px">端末の中では暗号化している。書き出したファイルは暗号化されない。</p>
    <p class="lead" style="font-size:11px;margin-top:4px;color:var(--dim)">版 ${esc(window.__SOTSU_V ?? '開発版')}${state.testFree ? ` ・ ${testNote()}` : ''}</p>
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
  } else if (sh.kind === 'reset') {
    const n = state.checkins.length;
    body = `<h2>データを初期化する</h2>
      <p class="lead">この端末の記録をすべて消して、最初の画面に戻る。元には戻せない。</p>
      <ul class="wipe-list">
        <li><span>チェックイン</span><b class="num">${n}日分</b></li>
        <li><span>仮想貯蓄</span><b class="num">${yen(state.savings.savings)}</b></li>
        <li><span>チケット・景品</span><b class="num">${state.tickets.balance}枚 ・ ${state.prizes.owned}種類</b></li>
        <li><span>SOS ・ 設定 ・ やめる理由</span><b>すべて</b></li>
      </ul>
      <button class="btn-plain" data-act="export-json">先にバックアップを書き出す</button>
      <button class="btn-danger ${sh.armed ? 'armed' : ''}" data-act="reset-go">${sh.armed ? 'もう一度押すと消える' : 'すべて消す'}</button>
      <button class="link" style="display:block;margin:10px auto 0" data-act="veil-close">やめる</button>`;
  } else if (sh.kind === 'sound') {
    const vol = P().soundVolume;
    body = `<h2>音を試す</h2>
      <p class="lead">${vol > 0 ? `いまの段階の音量（${Math.round(vol * 100)}%）で鳴らす。` : 'この段階では演出の音は鳴らない。'}${fb.silentOk ? 'マナーモードでも鳴る。' : 'マナーモードの間は鳴らない。'}</p>
      <div class="picks">${SOUND_DEMOS.map(([k, l]) => `<button data-act="sound-try" data-v="${k}">${l}</button>`).join('')}</div>
      <button class="link" style="display:block;margin:10px auto 0" data-act="veil-close">閉じる</button>`;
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
  applyTheme();
  if (!state.initialized) {
    $app.innerHTML = onboarding();
    return;
  }
  const main = ({ home, log: logScreen, gacha: gachaScreen, dex: dexScreen, set: setScreen }[ui.tab] ?? home)();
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

// ── 演出（ガチャ） ──────────────────────────────────────
// ステップは core（gacha.js の buildEffect）が決める。ここは見た目・音・振動だけ。
// gFrame(g, i) は i 番目のステップを「止めた絵」で描く（スクリーンショットにも使う）。再生は playGacha。

const LADDER = ['BLUE', 'GREEN', 'RED', 'RAINBOW'];
const LEVEL_MSG = ['', 'チャンス', '大チャンス', '虹'];
const REACH_HEAT = { normal: 0.3, super: 0.55, sp: 0.8, premium: 1 };
const HOLD_LEVEL = { blue: 0, green: 1, red: 2, gold: 3, rainbow: 4 };
let fxRun = null; // 再生中なら { skip: boolean }
let fxSpin = null; // リールの回転音（ループ）
let fxBgm = null; // RUSH 中の BGM（ループ）
function spinOff() { fxSpin?.stop(); fxSpin = null; }
function loopsOff() { spinOff(); fxBgm?.stop(); fxBgm = null; clearTimeout(demoTimer); }
let demoTimer = 0;
const SOUND_DEMOS = [
  ['tenpai', 'テンパイ'], ['reach', 'SPリーチ'], ['cutin', '金カットイン'], ['revive', '復活'], ['crack', 'フリーズ'],
  ['win2', '大当たり'], ['win3', '超大当たり'], ['win4', '極'], ['rush', 'RUSH'],
];
function soundDemo(k) {
  const v = P().soundVolume;
  loopsOff(); fb.hush();
  if (k === 'reach') fb.sound('reach', v, { type: 'sp', ms: 4400 });
  else if (k === 'cutin') fb.sound('cutin', v, 3);
  else if (k.startsWith('win')) fb.sound('win', v, Number(k.slice(3)));
  else if (k === 'rush') {
    fxBgm = fb.loop('rush', v * 0.7);
    let n = 0;
    const pay = () => { fb.sound('payout', v, ++n); demoTimer = n < 5 ? setTimeout(pay, 1000) : setTimeout(loopsOff, 1000); };
    pay();
  } else fb.sound(k, v);
}

/** 待つ（スキップされたらすぐ戻る） */
const fxWait = (ms) => new Promise((resolve) => {
  const t0 = performance.now();
  const loop = () => (fxRun?.skip || performance.now() - t0 >= ms ? resolve() : setTimeout(loop, 25));
  loop();
});

function reel(m, glyph, mode) {
  if (mode === 'spin') return `<div class="reel spin"><div class="strip">${[...m.reel, ...m.reel].map((x) => `<b>${x}</b>`).join('')}</div></div>`;
  return `<div class="reel ${mode}"><div class="strip"><b data-g>${glyph === null ? '' : m.reel[glyph]}</b></div></div>`;
}

function groupHtml(m) {
  return `<div class="g-group">${Array.from({ length: 16 }, (_, i) => `<i style="--y:${8 + ((i * 37) % 84)}%;--d:${(i * 0.07).toFixed(2)}s;--s:${0.7 + ((i * 13) % 6) / 10}">${m.reel[i % 4]}</i>`).join('')}</div>`;
}

function cutinHtml(color) {
  return `<div class="g-cutin c-${color}"><div class="band"><b>${C.CUTIN_TEXT[color]}</b></div></div>`;
}

function holdsHtml(color) {
  return `<div class="g-holds">${[0, 1, 2].map(() => '<i></i>').join('')}<i class="cur ${color ? `h-${color}` : ''}"></i></div>`;
}

/** 画面の骨組み。reels は [左, 中, 右] それぞれ {g, mode} */
function gShell(g, { cls = '', color = 'blue', level = 0, banner = '', bannerCls = '', reels, sub = '', extra = '', hold = null, ladder = true }) {
  const m = C.machineOf(g.machine);
  return `<div class="fx-lines"></div><div class="fx-frame"></div>
    <div class="g-head"><span class="g-mname">${esc(m.name)}</span>${ladder ? `<div class="fx-ladder">${LADDER.map((l, i) => `<span class="${i <= level ? 'on' : ''} ${i === level ? 'cur' : ''}">${l}</span>`).join('')}</div>` : ''}</div>
    <div class="g-stage">
      <div class="g-banner ${bannerCls}">${banner}</div>
      <div class="g-reels">${reels.map((r) => reel(m, r.g, r.mode)).join('')}</div>
      <div class="g-sub">${sub}</div>
    </div>
    ${holdsHtml(hold)}${extra}
    ${fxRun ? '<button class="g-skip" data-act="fx-skip">SKIP</button>' : ''}`;
}

function setFx(g, cls, color, html) {
  const m = C.machineOf(g.machine);
  $fx.className = `fx gacha c-${color} ${cls}`;
  $fx.style.setProperty('--mc', m.color);
  $fx.innerHTML = html;
}

/** i 番目のステップを描く。opts.cutin=false ならカットインを出さない（再生中に後から出す） */
function gFrame(g, i, opts = {}) {
  const e = g.effect, s = e.steps[i];
  const ladderColor = [...e.steps.slice(0, i + 1)].reverse().find((x) => x.kind === 'spin')?.color ?? 'blue';
  const level = C.COLORS.indexOf(ladderColor);
  const hold = e.steps.find((x) => x.kind === 'hold')?.color ?? null;
  const shownHold = i >= e.steps.findIndex((x) => x.kind === 'hold') && hold ? hold : null;
  const stop = e.steps.find((x) => x.kind === 'stop');
  const L = { g: stop.reels[0], mode: 'stopped' }, R = { g: stop.reels[2], mode: 'stopped' };
  const spin3 = [{ mode: 'spin' }, { mode: 'spin' }, { mode: 'spin' }];
  const base = { color: ladderColor, level, hold: shownHold };
  let o;
  switch (s.kind) {
    case 'hold':
      o = { ...base, cls: 'step-hold', reels: [{ g: 0, mode: 'idle' }, { g: 1, mode: 'idle' }, { g: 2, mode: 'idle' }], banner: '保留変化', bannerCls: 'small', hold: s.color, sub: '' };
      break;
    case 'spin':
      o = { ...base, cls: `step-spin ${s.group ? 'grouped' : ''}`, color: s.color, level: C.COLORS.indexOf(s.color), reels: spin3, sub: LEVEL_MSG[C.COLORS.indexOf(s.color)], extra: s.group ? groupHtml(C.machineOf(g.machine)) : '' };
      break;
    case 'next':
      o = { ...base, cls: 'step-next', reels: spin3, banner: `NEXT<small>×${s.n}</small>`, bannerCls: 'next' };
      break;
    case 'stop':
      o = { ...base, cls: `step-stop ${s.tenpai ? 'tenpai' : ''}`, reels: [L, { mode: 'spin' }, R], banner: s.tenpai ? 'リーチ' : '', bannerCls: 'reach-normal' };
      break;
    case 'reach': {
      const showCut = s.cutin && opts.cutin !== false;
      o = {
        ...base, cls: `step-reach reach-${s.type}`, color: s.cutin && showCut ? s.cutin : s.type === 'premium' ? 'rainbow' : ladderColor,
        reels: [L, { g: s.glyph, mode: 'slow' }, R], banner: C.REACH_LABEL[s.type], bannerCls: `reach-${s.type}`,
        sub: `<div class="heat"><span>期待度</span><div class="hb"><i style="width:${REACH_HEAT[s.type] * 100}%"></i></div></div>`,
        extra: showCut ? cutinHtml(s.cutin) : '',
      };
      break;
    }
    case 'fake_end':
      o = { ...base, cls: 'step-fake fake', reels: s.reels.map((x) => ({ g: x, mode: 'stopped' })), sub: '……止まった？', ladder: false };
      break;
    case 'silence':
      o = { ...base, cls: 'step-silence silence', reels: [L, { g: null, mode: 'stopped' }, R], ladder: false };
      break;
    case 'blackout':
      setFx(g, 'blackout', 'red', `<div class="fx-void"><i class="dot"></i><svg viewBox="0 0 260 60"><polyline points="0,30 70,30 82,30 90,12 98,48 106,30 118,30 126,22 132,30 260,30"/></svg></div>`);
      return s;
    case 'revive':
      o = { ...base, cls: 'step-revive revive', color: RARITY_FX[e.rarity], reels: [L, { mode: 'spin' }, R], banner: '復活', bannerCls: 'revive' };
      break;
    case 'freeze':
      o = { ...base, cls: 'step-freeze freeze', reels: [L, { g: null, mode: 'frozen' }, R], ladder: false,
        extra: '<svg class="crack" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="52,0 47,22 58,35 44,52 55,68 41,100"/><polyline points="47,22 30,30 18,26"/><polyline points="44,52 70,58 86,74"/><polyline points="55,68 62,84"/></svg>' };
      break;
    default: { // end
      const rc = RARITY_FX[s.rarity];
      o = s.win
        ? { ...base, cls: `step-end win r-${s.rarity}`, color: rc, reels: s.reels.map((x) => ({ g: x, mode: 'stopped hit' })), banner: C.RARITY_LABEL[s.rarity], bannerCls: `metal r-${s.rarity}`, sub: s.rarity }
        : { ...base, cls: 'step-end lose', reels: s.reels.map((x) => ({ g: x, mode: 'stopped' })), sub: 'ハズレ ・ でも景品は1つ', ladder: false };
    }
  }
  setFx(g, o.cls, o.color, gShell(g, o));
  return s;
}

/** RUSH の k 回目（1から） */
function gRush(g, k) {
  const r = g.rush[k - 1], p = C.prizeOf(r.prize), m = C.machineOf(g.machine);
  const glyphs = [r.glyph, r.glyph, r.glyph];
  setFx(g, `rush r-${r.rarity}`, RARITY_FX[r.rarity], `<div class="fx-lines"></div><div class="fx-frame"></div>
    <div class="rush-head"><span>RUSH</span><b class="num">${k}<small>連</small></b></div>
    <div class="g-stage"><div class="g-reels">${glyphs.map((x) => reel(m, x, 'stopped hit')).join('')}</div>
      <div class="rush-prize"><span class="rr r-${r.rarity}">${r.rarity}</span>${esc(p.name)}</div></div>
    <div class="rush-meter">${Array.from({ length: P().rushMax || 8 }, (_, i) => `<i class="${i < k ? 'on' : ''}"></i>`).join('')}</div>
    ${fxRun ? '<button class="g-skip" data-act="fx-skip">SKIP</button>' : ''}`);
}

/** 結果の画面 */
function gResult(g, newIds = []) {
  const all = [...g.results.map((r) => ({ ...r, rush: false })), ...g.rush.map((r) => ({ ...r, rush: true }))];
  const best = g.results[g.featured];
  const bp = C.prizeOf(best.prize);
  const isNew = (id) => newIds.includes(id);
  const count = (id) => state.prizes.items.find((i) => i.id === id)?.count ?? 1;
  // NEW は最初に出た1つだけに付ける
  const firstSeen = new Set([best.prize]);
  const others = all.filter((_, i) => i !== g.featured).sort((a, b) => rankOf(b.rarity) - rankOf(a.rarity)).map((r) => {
    const fresh = isNew(r.prize) && !firstSeen.has(r.prize);
    firstSeen.add(r.prize);
    return { ...r, fresh };
  });
  const tile = (r) => { const p = C.prizeOf(r.prize); return `<div class="tile r-${r.rarity}">${emblem(r.rarity, 40, false, p.glyph)}<span class="nm">${esc(p.name)}</span>
    <span class="tg">${r.rush ? 'RUSH' : ''}${r.fresh ? ' NEW' : ''}</span></div>`; };
  // 付け替えのボタンは、新しく出た称号とテーマ色の一番良いものだけ
  const bestNew = (kind) => [...new Set(all.map((r) => r.prize))].map(C.prizeOf).filter((p) => p.kind === kind && isNew(p.id))
    .sort((a, b) => rankOf(b.rarity) - rankOf(a.rarity))[0];
  const equipable = [bestNew('theme'), bestNew('title')].filter(Boolean);
  const again = canDraw();
  const c = drawCost();
  setFx(g, `result r-${best.rarity}`, RARITY_FX[best.rarity], `<div class="fx-lines"></div><div class="fx-slash s1"></div><div class="fx-slash s2"></div>
    <div class="fx-result">
      ${g.rush.length ? `<div class="rush-total">RUSH <b class="num">${g.rush.length}</b>連</div>` : ''}
      <h2 class="metal">${best.rarity === 'N' ? '今日の1個' : C.RARITY_LABEL[best.rarity]}</h2>
      <div class="medal">${emblem(best.rarity, 84, false, bp.glyph)}<div><span class="rar">${best.rarity} ・ ${C.KIND_LABEL[bp.kind]}${best.tenjo ? ' ・ 天井' : ''}</span><b>${esc(bp.name)}</b>
        <small>${isNew(bp.id) ? 'NEW' : `×${count(bp.id)} 持っている`}</small><em>${esc(bp.desc)}</em></div></div>
      ${others.length ? `<div class="tiles">${others.map(tile).join('')}</div>` : ''}
      ${equipable.map((p) => `<button class="btn-plain eqbtn" data-act="equip" data-kind="${p.kind}" data-id="${p.id}">${p.kind === 'title' ? '称号' : 'テーマ色'}「${esc(p.name)}」を${p.kind === 'title' ? '付ける' : '使う'}</button>`).join('')}
      <p>${esc(C.REWARD.message)}</p>
      <div class="res-actions">
        ${again ? `<button class="btn-plain" data-act="fx-again">もう1回<small>${c.free ? '無料' : `${c.cost}枚`}</small></button>` : ''}
        <button class="btn-white" data-act="fx-close">閉じる</button>
      </div>
    </div>`);
}

function edgeFlash() {
  $edge.classList.remove('flash');
  void $edge.offsetWidth;
  $edge.classList.add('flash');
}

/** 中リールをだんだん遅く回して target で止める（リーチ） */
async function slowSpin(g, target, ms) {
  const m = C.machineOf(g.machine), n = m.reel.length, p = P();
  const el = $fx.querySelector('.reel.slow [data-g]');
  if (!el) return;
  const k = 10 + Math.round(ms / 500);
  const a = 60, sq = (k * (k - 1) * (2 * k - 1)) / 6;
  const b = Math.max(0, (ms * 0.82 - a * k) / sq);
  for (let i = 0; i < k; i++) {
    if (fxRun?.skip) return;
    el.textContent = m.reel[(((target - (k - 1 - i)) % n) + n) % n];
    el.parentElement.parentElement.classList.remove('tk'); void el.offsetWidth; el.parentElement.parentElement.classList.add('tk');
    fb.sound('tick', p.soundVolume * (0.5 + 0.5 * i / k), i / (k - 1));
    if (i > k - 5) fb.haptic('click', p.hapticIntensity * (0.5 + 0.5 * i / k));
    await fxWait(a + b * i * i);
  }
}

async function playStep(g, i) {
  const e = g.effect, s = e.steps[i], p = P(), v = p.soundVolume, h = p.hapticIntensity;
  if (s.kind === 'reach') {
    gFrame(g, i, { cutin: false });
    spinOff();
    fb.sound('reach', v, { type: s.type, ms: s.ms });
    fb.haptic('charge', h, { totalMs: Math.min(s.ms, 3000) });
    const cutAt = s.cutin ? s.ms * 0.4 : Infinity;
    const slow = slowSpin(g, s.glyph, s.ms);
    if (s.cutin) {
      await fxWait(cutAt);
      if (!fxRun?.skip) {
        $fx.classList.remove('c-blue', 'c-green', 'c-red', 'c-rainbow', 'c-gold');
        $fx.classList.add(`c-${s.cutin}`);
        $fx.insertAdjacentHTML('beforeend', cutinHtml(s.cutin));
        fb.sound('cutin', v, HOLD_LEVEL[s.cutin]);
        fb.haptic('heartbeat', h);
      }
    }
    await slow;
    await fxWait(s.ms * 0.18);
    return;
  }
  gFrame(g, i);
  switch (s.kind) {
    case 'hold': fb.sound('hold', v, HOLD_LEVEL[s.color]); fb.haptic('click', h); break;
    case 'spin':
      if (!fxSpin) fxSpin = fb.loop('spin', v * 0.8);
      fb.sound('step', v, C.COLORS.indexOf(s.color));
      fb.haptic(C.COLORS.indexOf(s.color) >= 2 ? 'heartbeat' : 'click', h);
      if (s.group) fb.sound('group', v);
      break;
    case 'next': fb.sound('next', v, s.n); fb.haptic('click', h); break;
    case 'stop': fb.sound('gako', v); fb.haptic('click', h); if (s.tenpai) setTimeout(() => fb.sound('tenpai', v), 120); break;
    case 'fake_end': spinOff(); fb.stop(); fb.sound('gako', v); fb.sound('fakeEnd', v); break;
    case 'silence': spinOff(); fb.stop(); break;
    case 'blackout': spinOff(); fb.stop(); fb.sound('heartbeat', v); fb.haptic('heartbeat', h); break;
    case 'revive': fb.sound('revive', v); fb.haptic('heartbeat', h); break;
    case 'freeze': spinOff(); fb.stop(); fb.sound('rumble', v, s.ms * 0.7); break;
    default:
      spinOff();
      fb.sound('gako', v);
      if (s.win) { fb.sound('win', v, rankOf(s.rarity)); fb.haptic('heartbeat', h); }
      else fb.sound('lose', v);
  }
  if (s.kind === 'freeze') {
    await fxWait(s.ms * 0.7);
    $fx.classList.add('cracked');
    fb.sound('crack', v);
    fb.haptic('heartbeat', h);
    await fxWait(s.ms * 0.3);
    return;
  }
  await fxWait(s.ms);
}

async function playGacha(g, preNotice, newIds) {
  const p = P();
  fxRun = { skip: false };
  $fx.hidden = false;
  if (preNotice) {
    if (preNotice.kind === 'flash') edgeFlash();
    fb.sound('preNotice', p.soundVolume);
    fb.haptic('click', p.hapticIntensity);
    await fxWait(700);
  }
  for (let i = 0; i < g.effect.steps.length && !fxRun.skip; i++) await playStep(g, i);
  if (g.rush.length && !fxRun.skip) {
    await fxWait(600);
    if (!fxRun.skip) fxBgm = fb.loop('rush', p.soundVolume * 0.7);
    for (let k = 1; k <= g.rush.length && !fxRun.skip; k++) {
      gRush(g, k);
      const big = rankOf(g.rush[k - 1].rarity);
      fb.sound('payout', p.soundVolume, k);
      if (big >= 2) fb.sound('preNotice', p.soundVolume * 0.8);
      fb.haptic(big >= 3 ? 'heartbeat' : 'click', p.hapticIntensity);
      await fxWait(big >= 3 ? 1500 : 1000);
    }
  }
  loopsOff();
  fxRun = null;
  gResult(g, newIds);
  const r = g.results[g.featured].rarity;
  fb.sound(rankOf(r) >= 2 ? 'fanfare' : 'done', p.soundVolume);
}

async function startDraw() {
  if (ui.busy) return;
  ui.busy = true;
  setGauge(0);
  const ownedBefore = new Set(state.prizes.items.filter((i) => i.owned).map((i) => i.id));
  const r = await exec(C.cmdDraw, { rng, ...drawArgs() });
  setGauge(0);
  if (r) {
    const got = [...r.gacha.results, ...r.gacha.rush].map((x) => x.prize);
    const newIds = [...new Set(got)].filter((id) => !ownedBefore.has(id));
    await playGacha(r.gacha, r.preNotice, newIds);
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
  play: () => { fb.unlock(); ui.tab = 'gacha'; ui.sheet = null; render(); window.scrollTo(0, 0); },
  machine: (el) => { ui.machine = el.dataset.id; fb.haptic('click', P().hapticIntensity); render(); },
  count: (el) => { ui.count = Number(el.dataset.v); fb.haptic('click', P().hapticIntensity); render(); },
  dextab: (el) => { ui.dexTab = el.dataset.v; render(); },
  equip: async (el) => {
    const kind = el.dataset.kind, id = el.dataset.id || null;
    if (await exec(C.cmdEquip, { kind, id })) {
      toast(id ? `${kind === 'title' ? '称号を付けた' : 'テーマ色を変えた'}：${C.prizeOf(id).name}` : '外した');
      if (!$fx.hidden) el.remove();
    }
  },
  veil: (el, e) => { if (e.target === el) ACTIONS['veil-close'](); },
  'veil-close': () => { if (ui.sheet?.kind === 'sound') { loopsOff(); fb.hush(); } ui.sheet = null; render(); },
  'silent-ok': () => { fb.setSilentOk(!fb.silentOk); render(); },
  'sound-test': () => { ui.sheet = { kind: 'sound' }; render(); },
  'sound-try': (el) => soundDemo(el.dataset.v),
  'fx-close': () => { $fx.hidden = true; $fx.innerHTML = ''; $fx.className = 'fx'; loopsOff(); fb.stop(); ui.sheet = null; render(); },
  'fx-skip': () => { if (fxRun) fxRun.skip = true; loopsOff(); fb.stop(); },
  'fx-again': () => { $fx.innerHTML = ''; fb.unlock(); startDraw(); },
  reset: () => { ui.sheet = { kind: 'reset', armed: false }; render(); },
  'reset-go': async () => {
    const sh = ui.sheet;
    if (!sh.armed) {
      sh.armed = true;
      render();
      clearTimeout(sh.t);
      sh.t = setTimeout(() => { if (ui.sheet === sh) { sh.armed = false; render(); } }, 4000);
      return;
    }
    try {
      store = await store.reset();
      Object.assign(ui, { tab: 'home', sheet: null, sos: false, machine: 'gem', count: 1, dexTab: 'item' });
      await refresh();
      window.scrollTo(0, 0);
      toast('初期化した。最初からやり直せる。');
    } catch (e) { toast(e.message, true); }
  },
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
  document.body.insertAdjacentHTML('afterbegin', EMBLEM_DEFS);
  sizeGauge();
  window.addEventListener('resize', sizeGauge);
  store = BOOT ? new MemoryEventStore(BOOT.events ?? []) : await WebEventStore.open();
  await refresh();
  if (store.wiped) toast('以前の記録を消した。ここから始める。');
  // 起動時の先告知（低確率。画面端が光るだけで、もらえるものは変わらない）
  if (!BOOT && state.initialized) {
    const pre = C.rollPreNotice(P(), rng);
    if (pre) setTimeout(edgeFlash, 400);
  }
  if (BOOT) {
    window.__sotsu = {
      // 演出を1コマずつ描く（g は cmdDraw の gacha。roll で作る）
      roll: (machine = 'gem', count = 1, seed = 1, pity = 0) => C.rollGacha({ machineId: machine, count, params: P(), rng: C.seededRng(seed), pity }),
      gFrame: (g, i, opts) => { $fx.hidden = false; return gFrame(g, i, opts); },
      gRush: (g, k) => { $fx.hidden = false; gRush(g, k); },
      gResult: (g, ids) => { $fx.hidden = false; gResult(g, ids); },
      sheet: (s) => { ui.sheet = s; render(); },
      gauge: (x) => setGauge(x),
      edge: () => $edge.classList.add('lit'),
      state: () => state,
    };
  }
}

boot().catch((e) => {
  $app.innerHTML = `<main class="screen"><p class="lead">起動できなかった: ${esc(e.message)}<br>プライベートブラウズでは保存できないことがある。</p></main>`;
});
