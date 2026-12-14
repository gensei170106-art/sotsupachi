// アプリケーション層
// buildState: イベント列 → いまの状態（画面・CLI が表示するものすべて）
// cmd*: 入力を検証して、追加すべきイベントを返す（保存はしない。保存はストレージ側の仕事）
import { compareDate, isDate, localDate, weekday } from './dates.js?v=2c0e8f1e17';
import { applyBps, assertYen } from './money.js?v=2c0e8f1e17';
import { dailyAvoided, isSettingKey, validateSettings, withDefaults } from './settings.js?v=2c0e8f1e17';
import { STAGES, effectParamsAt, rewardBpsAt, stageAt } from './tapering.js?v=2c0e8f1e17';
import { computeSavings, projectGoalDate, projectionStart } from './savings.js?v=2c0e8f1e17';
import { computeStats } from './stats.js?v=2c0e8f1e17';
import { TRIGGER_IDS, activeTriggers, needsPaydayLock } from './triggers.js?v=2c0e8f1e17';
import { collectionProgress, rollPreNotice } from './effects.js?v=2c0e8f1e17';
import { MULTI, TENJO, inventoryOf, machineOf, pityOf, prizeOf, prizeProgress, rollGacha } from './gacha.js?v=2c0e8f1e17';
import { makeEvent, sortEvents } from './events.js?v=2c0e8f1e17';

export const SOS_REASONS = Object.freeze({
  media: '新台情報・実践動画を見た',
  after_work: '仕事帰りに寄りたくなった',
  payday: 'お金が手元にある',
  holiday: '暇を持て余している',
  other: 'そのほか',
});

/**
 * @param {Array} events 保存済みのイベント（順不同でよい）
 * @param {Date} now
 */
/**
 * opts.testFreeUntil: テスト用にチケットなしで回せる最後の日（YYYY-MM-DD）。スマホ版だけが渡す。
 * その日までに回した分は data.test が付き、期間が終わると、出た景品・天井の数え方・図鑑から外れる。
 */
export function buildState(events, now = new Date(), { testFreeUntil = null } = {}) {
  const sorted = sortEvents(events);
  const today = localDate(now);
  const testFree = testFreeUntil && compareDate(today, testFreeUntil) <= 0 ? { until: testFreeUntil } : null;

  // 設定: キーごとに後勝ち
  const patch = {};
  for (const e of sorted) if (e.type === 'config') Object.assign(patch, e.data.patch);
  const settings = withDefaults(patch);
  const initialized = !!settings.startDate;

  // チェックイン: 日付ごとに後勝ち（訂正）
  const byDate = new Map();
  for (const e of sorted) if (e.type === 'checkin') byDate.set(e.date, { ...e.data, date: e.date, at: e.at, id: e.id });
  const checkins = [...byDate.values()].sort((a, b) => compareDate(a.date, b.date));

  // SOS
  const sosEnds = new Map();
  for (const e of sorted) if (e.type === 'sos_end') sosEnds.set(e.data.sosId, e);
  const sessions = sorted.filter((e) => e.type === 'sos_start').map((e) => {
    const end = sosEnds.get(e.id);
    const endsAt = new Date(Date.parse(e.at) + e.data.minutes * 60_000);
    return { id: e.id, date: e.date, reason: e.data.reason, startedAt: e.at, endsAt: endsAt.toISOString(), minutes: e.data.minutes, outcome: end?.data.outcome ?? null, endedAt: end?.at ?? null };
  });
  const activeSos = [...sessions].reverse().find((x) => !x.outcome) ?? null;

  const draws = sorted.filter((e) => e.type === 'draw' && (testFree || !e.data.test));
  const spends = sorted.filter((e) => e.type === 'reward_spend');
  const locks = sorted.filter((e) => e.type === 'lock').map((e) => ({ date: e.date, payday: e.data.payday, items: e.data.items }));
  const rewardSpent = spends.reduce((a, e) => a + e.data.amount, 0);

  const lastAt = sorted.length ? sorted.at(-1).at : null;
  const base = { now: now.toISOString(), today, lastAt, settings, initialized, checkins, sessions, activeSos, draws, spends, locks, testFree };
  if (!initialized) return { ...base, daily: dailyAvoided(settings) };

  const stats = computeStats(checkins, today, settings.startDate);
  const savings = computeSavings(checkins, settings, rewardSpent);
  const projection = projectGoalDate(savings.savings, projectionStart(today, stats.checkedInToday), settings);
  const stage = stageAt(today, settings);
  const params = effectParamsAt(today, settings);

  // チケット: もらった数は「その日の段階」で決まる
  let earned = 0;
  for (const c of checkins) if (c.result === 'clean') earned += effectParamsAt(c.date, settings).tickets.checkin;
  for (const s of sessions) if (s.outcome === 'held') earned += effectParamsAt(s.date, settings).tickets.sosHeld;
  const used = draws.filter((d) => !d.data.free).reduce((a, d) => a + (d.data.cost ?? 1), 0); // 以前の記録は1枚
  const freeUsed = activeSos ? draws.filter((d) => d.data.free && d.data.sosId === activeSos.id).length : 0;

  const mediaReportedAt = [...sessions].reverse().find((s) => s.reason === 'media')?.startedAt ?? null;
  const seen = draws.flatMap((d) => d.data.collectionIds ?? []);
  const inventory = inventoryOf(draws);

  // 装備（称号・テーマ色）。持っていないものは無視する
  const equipped = { title: null, theme: null };
  for (const e of sorted) {
    if (e.type !== 'equip') continue;
    const { kind, id } = e.data;
    if (kind in equipped && (id === null || inventory.has(id))) equipped[kind] = id;
  }

  return {
    ...base,
    daily: dailyAvoided(settings),
    stats,
    savings,
    projection,
    stage: { ...stage, ...STAGES[stage.stage], rewardBps: rewardBpsAt(today, settings) },
    params,
    tickets: { earned, used, balance: earned - used, sosFreeLeft: activeSos ? Math.max(0, params.tickets.sosFree - freeUsed) : 0 },
    triggers: activeTriggers(now, settings, { mediaReportedAt }),
    paydayLock: needsPaydayLock(now, settings, locks),
    collection: collectionProgress(seen),
    prizes: prizeProgress(inventory),
    pity: { count: pityOf(draws), tenjo: TENJO },
    equipped,
  };
}

// ── コマンド（イベントを作る）────────────────────────────

function requireInit(state) {
  if (!state.initialized) throw new RangeError('まだ初期設定がありません。先に init をしてください');
}

const ctxOf = (state, ctx) => ({ now: ctx.now ?? new Date(state.now), device: ctx.device ?? 'unknown' });

/**
 * 後勝ちで畳み込む記録（設定・チェックイン）用の時刻。
 * 直前の記録と同じミリ秒、または他の端末の時計が進んでいても、新しく書いた方が必ず後になるようにする。
 * 暦日（date）は本当の時刻のまま。
 */
function lwwCtx(state, ctx) {
  const c = ctxOf(state, ctx);
  const date = localDate(c.now);
  if (state.lastAt && Date.parse(state.lastAt) >= +c.now) return { ...c, date, now: new Date(Date.parse(state.lastAt) + 1) };
  return { ...c, date };
}

/** 初期設定 */
export function cmdInit(state, opts, ctx = {}) {
  if (state.initialized && !opts.force) throw new RangeError(`すでに ${state.settings.startDate} から始めています（やり直すなら --force）`);
  const c = ctxOf(state, ctx);
  const patch = { startDate: opts.startDate ?? localDate(c.now) };
  for (const k of ['monthlyLoss', 'goal', 'payday', 'reasons']) if (opts[k] !== undefined) patch[k] = opts[k];
  validateSettings(withDefaults({ ...state.settings, ...patch }));
  return [makeEvent('config', { patch }, lwwCtx(state, ctx))];
}

/** 設定の変更（変えたいキーだけ） */
export function cmdConfig(state, patch, ctx = {}) {
  for (const k of Object.keys(patch)) if (!isSettingKey(k)) throw new RangeError(`知らない設定です: ${k}`);
  validateSettings(withDefaults({ ...state.settings, ...patch }));
  return [makeEvent('config', { patch }, lwwCtx(state, ctx))];
}

function checkDate(state, date) {
  if (!isDate(date)) throw new RangeError(`日付の形式が違います: ${date}`);
  if (compareDate(date, state.today) > 0) throw new RangeError('未来の日はまだ記録できません');
  if (compareDate(date, state.settings.startDate) < 0) throw new RangeError(`開始日（${state.settings.startDate}）より前の日は記録できません`);
}

function checkinData(state, o, result) {
  const triggers = o.triggers ?? [];
  for (const t of triggers) if (!TRIGGER_IDS.includes(t)) throw new RangeError(`知らないトリガーです: ${t}（${TRIGGER_IDS.join(' / ')}）`);
  if (o.mood !== undefined && o.mood !== null && (!Number.isInteger(o.mood) || o.mood < 1 || o.mood > 5)) throw new RangeError('気分は 1〜5 で入れてください');
  const d = { result, mood: o.mood ?? null, triggers: [...new Set(triggers)], note: o.note ?? '', daily: dailyAvoided(state.settings) };
  if (result === 'slip') d.loss = assertYen(o.loss ?? 0, '損失額');
  return d;
}

/** 今日（または過去の日）を「行かなかった」で記録 */
export function cmdCheckin(state, o = {}, ctx = {}) {
  requireInit(state);
  const date = o.date ?? state.today;
  checkDate(state, date);
  return [makeEvent('checkin', checkinData(state, o, 'clean'), { ...lwwCtx(state, ctx), date })];
}

/** スリップの記録。積み上げは消さず、損失だけを引く */
export function cmdSlip(state, o = {}, ctx = {}) {
  requireInit(state);
  const date = o.date ?? state.today;
  checkDate(state, date);
  return [makeEvent('checkin', checkinData(state, o, 'slip'), { ...lwwCtx(state, ctx), date })];
}

/** ご褒美予算から使う */
export function cmdRewardSpend(state, { amount, memo = '' }, ctx = {}) {
  requireInit(state);
  assertYen(amount, '使う額', { allowZero: false });
  if (amount > state.savings.rewardBalance) throw new RangeError(`ご褒美予算の残りを超えています（残り ${state.savings.rewardBalance}円）`);
  return [makeEvent('reward_spend', { amount, memo }, ctxOf(state, ctx))];
}

/** SOS を始める（15分の冷却） */
export function cmdSosStart(state, { reason = 'other' } = {}, ctx = {}) {
  requireInit(state);
  if (!SOS_REASONS[reason]) throw new RangeError(`知らない理由です: ${reason}（${Object.keys(SOS_REASONS).join(' / ')}）`);
  if (state.activeSos) throw new RangeError('SOS はもう始まっています。終わったら sos end で結果を記録してください');
  return [makeEvent('sos_start', { reason, minutes: state.settings.sosMinutes }, ctxOf(state, ctx))];
}

/** SOS を終える。held = 耐えた / went = 行ってしまった（loss があればスリップも記録） */
export function cmdSosEnd(state, { outcome, loss } = {}, ctx = {}) {
  requireInit(state);
  if (!['held', 'went'].includes(outcome)) throw new RangeError('結果は held（耐えた）か went（行ってしまった）です');
  const s = state.activeSos;
  if (!s) throw new RangeError('始まっている SOS がありません');
  const c = ctxOf(state, ctx);
  if (outcome === 'held' && c.now < new Date(s.endsAt)) throw new RangeError(`冷却はまだ続いています（${sosView(state, c.now).remainingText}）。最後まで待ってから記録しましょう`);
  const out = [makeEvent('sos_end', { sosId: s.id, outcome }, c)];
  if (outcome === 'went' && loss !== undefined) out.push(...cmdSlip(state, { loss, triggers: triggerOfReason(s.reason) }, ctx));
  return out;
}

const triggerOfReason = (r) => (TRIGGER_IDS.includes(r) ? [r] : []);

/** 給料日の資金ロック。items はチェックした項目の番号 */
export function cmdLock(state, { items }, ctx = {}) {
  requireInit(state);
  const c = ctxOf(state, ctx);
  const need = state.paydayLock;
  if (!need) throw new RangeError('いまは給料日の資金ロックの期間ではありません（または済んでいます）');
  const n = state.settings.paydayChecklist.length;
  const list = [...new Set(items)];
  if (list.some((i) => !Number.isInteger(i) || i < 0 || i >= n)) throw new RangeError(`チェック項目は 0〜${n - 1} の番号です`);
  return [makeEvent('lock', { payday: need.payday, items: list.sort() }, c)];
}

/**
 * ガチャを回す。machine は台の id、count は 1 か 5（まとめ回し）。
 * SOS 中は冷却のガス抜き用に、1枚の台の1回なら無料枠を先に使う。それ以外は台の枚数×回数のチケットを使う。
 * @returns {{events: Array, gacha: ReturnType<typeof rollGacha>, effect: object, preNotice: object|null}}
 */
export function cmdDraw(state, { rng = Math.random, machine = 'gem', count = 1 } = {}, ctx = {}) {
  requireInit(state);
  const p = state.params;
  if (!p.lottery) throw new RangeError('卒業期なのでガチャは閉じています。達成の記録はチェックインで届きます');
  const m = machineOf(machine);
  if (!m) throw new RangeError(`台が見つかりません: ${machine}`);
  if (count !== 1 && count !== MULTI) throw new RangeError(`回す回数は 1 か ${MULTI} です`);
  const sos = state.activeSos;
  const test = !!state.testFree; // テスト期間はチケットを使わない
  const free = !test && !!sos && state.tickets.sosFreeLeft > 0 && count === 1 && m.cost === 1;
  const cost = m.cost * count;
  if (!test && !free && state.tickets.balance < cost) {
    throw new RangeError(state.tickets.balance <= 0
      ? 'チケットがありません。チェックインか SOS を耐えるともらえます'
      : `チケットが足りません（${cost}枚いる・残り${state.tickets.balance}枚）`);
  }
  const preNotice = rollPreNotice(p, rng);
  const g = rollGacha({ machineId: m.id, count, params: p, rng, pity: state.pity.count });
  const ids = [...g.collectionIds, ...(preNotice ? [preNotice.collectionId] : [])];
  const data = {
    free, sosId: free ? sos.id : null, machine: m.id, count, cost: free || test ? 0 : cost, ...(test ? { test: true } : {}),
    results: g.results, rush: g.rush.map(({ prize, rarity }) => ({ prize, rarity })),
    final: g.effect.stepColor, collectionIds: ids,
  };
  return { events: [makeEvent('draw', data, ctxOf(state, ctx))], gacha: g, effect: g.effect, preNotice };
}

/** 称号・テーマ色を付け替える。id が null なら外す */
export function cmdEquip(state, { kind, id = null }, ctx = {}) {
  requireInit(state);
  if (kind !== 'title' && kind !== 'theme') throw new RangeError('付け替えられるのは称号とテーマ色です');
  if (id !== null) {
    const p = prizeOf(id);
    if (!p || p.kind !== kind) throw new RangeError('その景品は付けられません');
    if (!state.prizes.items.find((i) => i.id === id)?.owned) throw new RangeError('まだ持っていません');
  }
  return [makeEvent('equip', { kind, id }, lwwCtx(state, ctx))]; // 後から付け替えたほうが勝つ
}

/** SOS 画面に出すもの */
export function sosView(state, now = new Date(state.now)) {
  const s = state.activeSos;
  if (!s) return null;
  const remaining = Math.max(0, Math.ceil((new Date(s.endsAt) - now) / 1000));
  const mm = Math.floor(remaining / 60), ss = remaining % 60;
  return {
    id: s.id,
    reason: s.reason,
    reasonLabel: SOS_REASONS[s.reason],
    endsAt: s.endsAt,
    remainingSec: remaining,
    remainingText: remaining > 0 ? `あと ${mm}分${String(ss).padStart(2, '0')}秒` : '冷却完了',
    done: remaining === 0,
    atStake: state.daily, // 今日ホールへ行くと失う「確定貯蓄額」
    savings: state.savings.savings,
    reasons: state.settings.reasons,
    lottery: state.params.lottery,
    freeDrawsLeft: state.tickets.sosFreeLeft,
  };
}

// ── 分析（デスクトップのグラフ用）──────────────────────────

/** 週・月ごとの守れた額・貯蓄・ご褒美・損失と、累計の貯蓄 */
export function timeSeries(state, unit = 'week') {
  if (!state.initialized) return [];
  const s = state.settings;
  const key = (d) => {
    if (unit === 'month') return d.slice(0, 7);
    // 開始日からの週（1週目〜）
    const w = Math.floor((Date.parse(d) - Date.parse(s.startDate)) / (7 * 86_400_000)) + 1;
    return `${w}週目`;
  };
  const rows = new Map();
  for (const c of state.checkins) {
    const k = key(c.date);
    const r = rows.get(k) ?? { period: k, protected: 0, toSavings: 0, reward: 0, losses: 0, success: 0, slips: 0 };
    if (c.result === 'clean') {
      const daily = c.daily ?? state.daily;
      const rw = applyBps(daily, rewardBpsAt(c.date, s));
      r.protected += daily; r.reward += rw; r.toSavings += daily - rw; r.success++;
    } else {
      r.losses += c.loss ?? 0; r.slips++;
    }
    rows.set(k, r);
  }
  let cum = 0;
  return [...rows.values()].map((r) => {
    cum += r.toSavings - r.losses;
    return { ...r, net: r.toSavings - r.losses, cumulativeSavings: cum };
  });
}

/** トリガー別の傾向: その日にトリガーがあった回数、スリップした回数、SOS の回数と耐えた率 */
export function triggerAnalysis(state) {
  const out = Object.fromEntries(TRIGGER_IDS.map((t) => [t, { days: 0, slips: 0, sos: 0, sosHeld: 0 }]));
  for (const c of state.checkins) {
    for (const t of c.triggers ?? []) {
      out[t].days++;
      if (c.result === 'slip') out[t].slips++;
    }
  }
  for (const s of state.sessions) {
    if (out[s.reason]) {
      out[s.reason].sos++;
      if (s.outcome === 'held') out[s.reason].sosHeld++;
    }
  }
  const byWeekday = Array.from({ length: 7 }, () => ({ success: 0, slips: 0 }));
  for (const c of state.checkins) byWeekday[weekday(c.date)][c.result === 'clean' ? 'success' : 'slips']++;
  return { triggers: out, byWeekday };
}

