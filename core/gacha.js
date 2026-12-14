// チケットで回すガチャ（台・景品・抽選・演出の組み立て）
// お金は一切動かない。景品は図鑑のアイテム・称号・テーマ色だけ。
// 演出の派手さは「当たったレア度」と「段階のパラメータ」で決まる（パチンコの信頼度と同じ考え方）。
// 乱数は外から渡す（テストでは種つきの乱数で同じ結果を再現する）。

export const RARITIES = Object.freeze(['N', 'R', 'SR', 'SSR', 'UR']);
export const RARITY_LABEL = Object.freeze({ N: 'ハズレ', R: '当たり', SR: '大当たり', SSR: '超大当たり', UR: '極' });
export const KIND_LABEL = Object.freeze({ item: 'アイテム', title: '称号', theme: 'テーマ色' });
const rank = (r) => RARITIES.indexOf(r);

/** 天井: SSR 以上が出ないまま、この回数目で SSR 以上が確定する（全台で共通に数える） */
export const TENJO = 60;
/** まとめ回しの回数。最後の1回は SR 以上が確定 */
export const MULTI = 5;

// 提供割合（bps, 合計 10000）
const NORMAL_RATES = { N: 5000, R: 3200, SR: 1400, SSR: 350, UR: 50 };
const RUSH_RATES = { N: 0, R: 6000, SR: 3000, SSR: 850, UR: 150 };

/**
 * ガチャ台。reel はリールの絵柄（0〜3: 当たりの絵柄、4: SR、5: SSR、6: UR）。
 * 揃った絵柄でレア度がわかる（スロットの7揃いと同じ）。
 */
export const MACHINES = Object.freeze([
  { id: 'gem', name: '宝石鉱山', cost: 1, color: '#36d1ff', reel: ['石', '晶', '紫', '月', '翠', '金', '暁'], rates: NORMAL_RATES, blurb: '掘るほど光る。図鑑の基本の台' },
  { id: 'star', name: '夜空観測', cost: 1, color: '#9b8cff', reel: ['灯', '星', '明', '北', '彗', '蝕', '宙'], rates: NORMAL_RATES, blurb: '星を集める。極光のテーマ色がある' },
  { id: 'luck', name: '縁起横丁', cost: 1, color: '#ff6a4d', reel: ['吉', '鈴', '猫', '鶴', '鯛', '船', '福'], rates: NORMAL_RATES, blurb: '縁起物を集める。琥珀の色がある' },
  { id: 'mori', name: '森の住人', cost: 1, color: '#4fdc8c', reel: ['葉', '栗', '兎', '針', '梟', '樹', '主'], rates: NORMAL_RATES, blurb: '森の生きもの。桜と翡翠の色がある' },
  { id: 'gold', name: '黄金の間', cost: 3, color: '#ffd34d', reel: ['銅', '銀', '鍵', '盃', '冠', '獅', '卒'], rates: { N: 0, R: 3500, SR: 4200, SSR: 1800, UR: 500 }, blurb: '3枚。ハズレなし。黄金と虹がここだけ' },
]);
export const MACHINE_IDS = MACHINES.map((m) => m.id);
export const machineOf = (id) => MACHINES.find((m) => m.id === id) ?? null;

const NORMAL = ['gem', 'star', 'luck', 'mori'];

// ── 景品 ──────────────────────────────────────────────
// [id, 名前, レア度, 一文字, 説明]
const SERIES = {
  gem: [
    ['g_stone', '河原の石', 'N', '石', 'ただの石。でも今日は持って帰れた'],
    ['g_sand', '砂粒の小瓶', 'N', '砂', '一粒ずつ貯まる'],
    ['g_chip', 'くず水晶', 'N', '屑', '欠けていても光る'],
    ['g_marble', '曇ったガラス玉', 'N', '玉', '磨けば透ける'],
    ['g_pick', '鉱夫のつるはし', 'N', '鎚', '掘り続ける道具'],
    ['g_amethyst', '紫水晶', 'R', '紫', '冷静さの石'],
    ['g_citrine', '黄水晶', 'R', '黄', '金運の色。中身は貯金箱へ'],
    ['g_garnet', '柘榴石', 'R', '柘', '一途な赤'],
    ['g_moon', '月長石', 'R', '月', '夜道を照らす'],
    ['g_jade', '翡翠', 'SR', '翠', '長く持つほど価値が出る'],
    ['g_ruby', '紅玉', 'SR', '紅', '燃えるのは、ここだけでいい'],
    ['g_sapphire', '蒼玉', 'SR', '蒼', '静かな強さ'],
    ['g_diamond', '金剛石', 'SSR', '剛', '砕けない意志'],
    ['g_nugget', '金塊', 'SSR', '金', '手元に残る金の重さ'],
    ['g_dawn', '原石「夜明け」', 'UR', '暁', '掘り当てた。ホールの外で'],
  ],
  star: [
    ['s_lamp', '街灯の明かり', 'N', '灯', '帰り道の目印'],
    ['s_cloud', '薄雲', 'N', '雲', 'そのうち晴れる'],
    ['s_scope', '双眼鏡', 'N', '鏡', '遠くの目標を見る'],
    ['s_chart', '星図の切れ端', 'N', '図', '道しるべの一部'],
    ['s_dot', '小さな星', 'N', '点', '見えにくいけど、ある'],
    ['s_crescent', '三日月', 'R', '月', '欠けていても前へ'],
    ['s_venus', '明けの明星', 'R', '明', '夜明け前がいちばん明るい'],
    ['s_polaris', '北の極星', 'R', '北', '迷ったら見る星'],
    ['s_milky', '天の川', 'R', '川', '小さな光の積み重ね'],
    ['s_comet', 'ほうき星', 'SR', '彗', 'めったに来ない'],
    ['s_ring', '土星の環', 'SR', '環', 'ぐるぐる回るのは、星だけでいい'],
    ['s_meteor', '流星群', 'SR', '流', '願いは貯金で叶える'],
    ['s_eclipse', '皆既日食', 'SSR', '蝕', '一瞬の暗転のあと、光が戻る'],
    ['s_nova', '超新星', 'SSR', '爆', '生まれ変わりの光'],
    ['s_core', '銀河の中心', 'UR', '宙', 'すべての星の真ん中'],
  ],
  luck: [
    ['l_balloon', '紙風船', 'N', '風', '軽くていい'],
    ['l_kichi', '小吉のおみくじ', 'N', '吉', '小さな吉も吉'],
    ['l_bean', '豆まきの豆', 'N', '豆', '鬼は外'],
    ['l_towel', '手ぬぐい', 'N', '布', '汗を拭いて帰る'],
    ['l_bell', '小さな鈴', 'N', '鈴', '鳴るたびに思い出す'],
    ['l_daruma', 'だるま', 'R', '達', '転んでも起きる'],
    ['l_cat', '招き猫', 'R', '猫', '招くのは福だけ'],
    ['l_rake', '熊手', 'R', '熊', 'かき集めるのは貯金'],
    ['l_crane', '千羽鶴', 'R', '鶴', '一羽ずつ折った'],
    ['l_mallet', '打ち出の小槌', 'SR', '槌', '振るたび増える（貯金が）'],
    ['l_tai', 'めで鯛', 'SR', '鯛', 'お祝いの一匹'],
    ['l_turtle', '万年亀', 'SR', '亀', 'ゆっくりでも着く'],
    ['l_ship', '宝船', 'SSR', '船', '宝は自分で積んだ'],
    ['l_daikichi', '大吉', 'SSR', '大', '引いた。ホールの外で'],
    ['l_seven', '七つの福', 'UR', '福', '福が七つそろった'],
  ],
  mori: [
    ['m_leaf', '落ち葉', 'N', '葉', '季節は進む'],
    ['m_acorn', 'どんぐり', 'N', '実', '冬に備えて貯める'],
    ['m_cone', '松ぼっくり', 'N', '松', '乾くと開く'],
    ['m_moss', '苔', 'N', '苔', '動かずに育つ'],
    ['m_frog', 'あまがえる', 'N', '蛙', '無事に帰る'],
    ['m_squirrel', 'りす', 'R', '栗', '貯めるのが得意'],
    ['m_hedgehog', 'はりねずみ', 'R', '針', '誘惑を寄せつけない'],
    ['m_pecker', 'きつつき', 'R', '啄', 'こつこつ'],
    ['m_hare', '野うさぎ', 'R', '兎', '跳ねて帰る'],
    ['m_owl', 'ふくろう', 'SR', '梟', '夜に強い'],
    ['m_deer', '鹿', 'SR', '鹿', '立ち止まって考える'],
    ['m_fox', '狐', 'SR', '狐', 'だまされない'],
    ['m_bear', '白い熊', 'SSR', '白', 'めったに会えない'],
    ['m_tree', '大樹の精', 'SSR', '樹', '根を張った'],
    ['m_lord', '森の主', 'UR', '主', '森ごと味方'],
  ],
  gold: [
    ['x_copper', '銅貨', 'R', '銅', '最初の一枚'],
    ['x_silver', '銀貨', 'R', '銀', '重みが出てきた'],
    ['x_bar', '金の延べ棒', 'SR', '延', '溶かさずに持つ'],
    ['x_crown', '王冠', 'SR', '冠', '自分の暮らしの王'],
    ['x_cup', '黄金の盃', 'SR', '盃', '祝杯は自分の金で'],
    ['x_key', '金の鍵', 'SR', '鍵', '財布の鍵を握った'],
    ['x_lion', '黄金の獅子', 'SSR', '獅', '吠えずに守る'],
    ['x_phoenix', '黄金の鳳凰', 'SSR', '鳳', '何度でも立ち上がる'],
    ['x_dragon', '黄金の龍', 'SSR', '龍', '昇るのは貯金の額'],
    ['x_throne', '王の玉座', 'SSR', '座', '座るのは自分の家'],
    ['x_diploma', '純金の卒業証書', 'UR', '卒', 'ホールから卒業した証'],
    ['x_300k', '黄金の30万', 'UR', '万', '目標の重さ'],
  ],
};

// 称号: [id, 名前, レア度, 出る台]
const TITLES = [
  ['t_step', '一歩目', 'N', NORMAL], ['t_home', '今日も帰宅', 'N', NORMAL], ['t_watch', '様子見中', 'N', NORMAL], ['t_pass', '素通り', 'N', NORMAL],
  ['t_early', '早帰りの達人', 'R', NORMAL], ['t_nodetour', '寄り道しない人', 'R', NORMAL], ['t_wallet', '財布の番人', 'R', NORMAL], ['t_wind', '夜風の散歩人', 'R', NORMAL],
  ['t_far', '自販機より遠くへ', 'R', NORMAL], ['t_payday', '給料日の守護者', 'R', NORMAL], ['t_15', '15分の勇者', 'R', NORMAL], ['t_rookie', '見習い卒業生', 'R', NORMAL],
  ['t_record', '不屈の記録者', 'SR', ['gem']], ['t_wave', '波を越えた者', 'SR', ['star']], ['t_iron', '鉄の財布', 'SR', ['luck']], ['t_hero', '帰り道の英雄', 'SR', ['mori']],
  ['t_back', '新台に背を向けた者', 'SR', ['gold']], ['t_streak', '連勝街道', 'SR', ['gold']],
  ['t_traveler', '30万円の旅人', 'SSR', NORMAL], ['t_grad', 'ホールを卒業した者', 'SSR', NORMAL], ['t_tamer', '欲望の調教師', 'SSR', ['gold']], ['t_will', '黄金の意志', 'SSR', ['gold']],
  ['t_free', '自由の人', 'UR', NORMAL], ['t_legend', '伝説の卒業生', 'UR', ['gold']],
];

// テーマ色: [id, 名前, レア度, 色, 出る台]
const THEMES = [
  ['c_jade', '翡翠', 'SR', '#3ddc97', ['mori']], ['c_ultra', '群青', 'SR', '#4c7dff', ['star']], ['c_crimson', '紅', 'SR', '#ff5a4f', ['luck']], ['c_wisteria', '藤', 'SR', '#b18cff', ['gem']],
  ['c_amber', '琥珀', 'SSR', '#f2b33d', ['luck', 'gold']], ['c_sakura', '桜', 'SSR', '#ff9cc2', ['mori']], ['c_platinum', '白金', 'SSR', '#dfe6ee', ['gem', 'star']],
  ['c_gold', '黄金', 'UR', '#ffd34d', ['gold']], ['c_rainbow', '虹', 'UR', 'rainbow', ['gold']], ['c_aurora', '極光', 'UR', 'aurora', ['star']],
];

export const PRIZES = Object.freeze([
  ...Object.entries(SERIES).flatMap(([m, list]) => list.map(([id, name, rarity, glyph, desc]) => ({ id, kind: 'item', name, rarity, glyph, desc, series: m, machines: [m] }))),
  ...TITLES.map(([id, name, rarity, machines]) => ({ id, kind: 'title', name, rarity, glyph: name[0], desc: 'ホームに表示する称号', series: null, machines })),
  ...THEMES.map(([id, name, rarity, color, machines]) => ({ id, kind: 'theme', name, rarity, glyph: '色', color, desc: 'アプリの差し色が変わる', series: null, machines })),
].map(Object.freeze));
const PRIZE_BY_ID = new Map(PRIZES.map((p) => [p.id, p]));
export const prizeOf = (id) => PRIZE_BY_ID.get(id) ?? null;

/** 台ごと・レア度ごとの景品 */
export function poolOf(machineId, rarity) {
  return PRIZES.filter((p) => p.rarity === rarity && p.machines.includes(machineId));
}

// ── 演出の図鑑（見た演出を集める） ─────────────────────────
export const EFFECT_DEX = Object.freeze([
  { id: 'final_blue', name: 'ステップ・青', rarity: 'N' },
  { id: 'final_green', name: 'ステップ・緑', rarity: 'N' },
  { id: 'final_red', name: 'ステップ・赤', rarity: 'R' },
  { id: 'final_rainbow', name: 'ステップ・虹', rarity: 'SSR' },
  { id: 'group', name: '群予告', rarity: 'R' },
  { id: 'hold_gold', name: '保留変化・金', rarity: 'SR' },
  { id: 'hold_rainbow', name: '保留変化・虹', rarity: 'SSR' },
  { id: 'pseudo_2', name: '擬似連 ×2', rarity: 'R' },
  { id: 'pseudo_3', name: '擬似連 ×3', rarity: 'SR' },
  { id: 'reach_normal', name: 'リーチ', rarity: 'N' },
  { id: 'reach_super', name: 'スーパーリーチ', rarity: 'R' },
  { id: 'reach_sp', name: 'SPリーチ', rarity: 'SR' },
  { id: 'reach_premium', name: 'プレミアムリーチ', rarity: 'UR' },
  { id: 'cutin_red', name: 'カットイン・赤', rarity: 'R' },
  { id: 'cutin_gold', name: 'カットイン・金', rarity: 'SR' },
  { id: 'cutin_rainbow', name: 'カットイン・虹', rarity: 'SSR' },
  { id: 'blackout', name: '暗転', rarity: 'R' },
  { id: 'revival', name: '復活', rarity: 'SR' },
  { id: 'freeze', name: 'フリーズ', rarity: 'UR' },
  { id: 'rush_3', name: 'RUSH 3連', rarity: 'SR' },
  { id: 'rush_5', name: 'RUSH 5連', rarity: 'SSR' },
  { id: 'tenjo', name: '天井到達', rarity: 'SR' },
  { id: 'pre_flash', name: '先告知・画面端フラッシュ', rarity: 'SR' },
  { id: 'pre_sound', name: '先告知・先バレ音', rarity: 'SR' },
]);

// ── 抽選 ──────────────────────────────────────────────

/** 重みつきで1つ選ぶ。weights は {key: 重み} */
function pick(weights, rng) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const sum = entries.reduce((a, [, w]) => a + w, 0);
  let x = rng() * sum;
  for (const [k, w] of entries) { if ((x -= w) < 0) return k; }
  return entries.at(-1)[0];
}

const only = (rates, min) => Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, rank(k) >= rank(min) ? v : 0]));

function rollRarity(machine, rng, { floor = null, rush = false } = {}) {
  let rates = rush ? RUSH_RATES : machine.rates;
  if (machine.rates.N === 0) rates = only(rates, 'R');
  if (floor) rates = only(rates, floor);
  return pick(rates, rng);
}

function rollPrize(machine, rarity, rng) {
  const pool = poolOf(machine.id, rarity);
  return pool[Math.floor(rng() * pool.length)];
}

/** 天井までの回数（全台共通）。draws は buildState の draw イベント */
export function pityOf(draws) {
  let n = 0;
  for (const d of draws) {
    for (const r of [...(d.data.results ?? []), ...(d.data.rush ?? [])]) {
      n = rank(r.rarity) >= rank('SSR') ? 0 : n + 1;
    }
  }
  return n;
}

// ── 演出の組み立て ─────────────────────────────────────

const STEP_COLORS = ['blue', 'green', 'red', 'rainbow'];
const BY_RARITY = {
  step: { N: { blue: 7, green: 3 }, R: { blue: 3, green: 5, red: 2 }, SR: { green: 3, red: 7 }, SSR: { red: 7, rainbow: 3 }, UR: { red: 3, rainbow: 7 } },
  hold: { N: { blue: 8, green: 2 }, R: { blue: 4, green: 4, red: 2 }, SR: { green: 3, red: 5, gold: 2 }, SSR: { red: 4, gold: 4, rainbow: 2 }, UR: { gold: 5, rainbow: 5 } },
  holdRate: { N: 0.04, R: 0.1, SR: 0.25, SSR: 0.45, UR: 0.6 },
  groupRate: { N: 0.05, R: 0.15, SR: 0.35, SSR: 0.55, UR: 0.7 },
  pseudo: { N: { 1: 85, 2: 15 }, R: { 1: 60, 2: 35, 3: 5 }, SR: { 1: 30, 2: 50, 3: 20 }, SSR: { 1: 15, 2: 45, 3: 40 }, UR: { 2: 30, 3: 70 } },
  reach: { N: { normal: 85, super: 15 }, R: { normal: 70, super: 30 }, SR: { normal: 25, super: 60, sp: 15 }, SSR: { super: 40, sp: 55, premium: 5 }, UR: { sp: 50, premium: 50 } },
  cutin: { N: { blue: 7, green: 3 }, R: { blue: 3, green: 5, red: 2 }, SR: { green: 2, red: 6, gold: 2 }, SSR: { red: 4, gold: 5, rainbow: 1 }, UR: { gold: 5, rainbow: 5 } },
};
const CUTIN_RATE = { normal: 0.3, super: 0.7, sp: 1, premium: 1 };
export const CUTIN_TEXT = Object.freeze({ blue: 'チャンス', green: '好機', red: '激熱', gold: '超激熱', rainbow: '確定' });
export const REACH_LABEL = Object.freeze({ normal: 'リーチ', super: 'スーパーリーチ', sp: 'SPリーチ', premium: 'PREMIUM' });
const REACH_MS = { normal: 1600, super: 3200, sp: 4400, premium: 4400 };

/** リールの絵柄の番号。当たりはレア度で決まる */
function winGlyph(rarity, rng) {
  if (rarity === 'R') return Math.floor(rng() * 4);
  return { SR: 4, SSR: 5, UR: 6 }[rarity];
}

/**
 * 1回分の演出を組み立てる。lead（レバーから左右のリールが止まるまで）は buildUpMs の範囲に収める。
 * リーチ以降は「期待させる時間」なので別枠（段階が進むと reachScale で短くなる）。
 * @returns {{machine:string, rarity:string, win:boolean, reels:number[], steps:Array<object>, leadMs:number, totalMs:number,
 *   reach:string|null, cutin:string|null, hold:string|null, group:boolean, pseudo:number, freeze:boolean,
 *   revival:boolean, blackout:boolean, stepColor:string, collectionIds:string[]}}
 */
export function buildEffect(machine, rarity, params, rng) {
  const f = Math.min(1, params.rareRate / 0.15); // 段階が進むと予告が減る
  const win = rarity !== 'N';
  const g = win ? winGlyph(rarity, rng) : null;
  const stepColor = pick(BY_RARITY.step[rarity], rng);
  const hold = rng() < BY_RARITY.holdRate[rarity] * f ? pick(BY_RARITY.hold[rarity], rng) : null;
  const group = rng() < BY_RARITY.groupRate[rarity] * f;
  const pseudo = Number(pick(BY_RARITY.pseudo[rarity], rng));
  const freeze = (rarity === 'UR' && rng() < 0.3 * f) || (rarity === 'SSR' && rng() < 0.05 * f);
  const reach = freeze ? null : win || rng() < params.gaseRate ? pick(BY_RARITY.reach[rarity], rng) : null;
  const cutin = reach && rng() < CUTIN_RATE[reach] ? pick(BY_RARITY.cutin[rarity], rng) : null;
  const revival = !!reach && reach !== 'premium' && rank(rarity) >= rank('R') && rng() < Math.min(0.5, params.revivalRate * (rank(rarity) >= rank('SR') ? 2.5 : 1));
  const blackout = revival ? rng() < 0.6 : rank(rarity) >= rank('SR') && rng() < Math.min(1, params.rareRate * 2);

  // 止まる絵柄
  const n = machine.reel.length;
  const other = (x) => (x + 1 + Math.floor(rng() * (n - 1))) % n;
  let reels;
  if (win) reels = [g, g, g];
  else if (reach) { const a = Math.floor(rng() * n); reels = [a, (a + 1) % n, a]; } // 1コマずれ
  else { const a = Math.floor(rng() * n); const b = other(a); reels = [a, rng() < 0.5 ? a : b, b]; }
  const nearMiss = (reels[0] + n - 1) % n; // 復活の前に止まる「1コマ手前」

  // lead（buildUpMs の範囲）
  const [lo, hi] = params.buildUpMs;
  const lead = Math.round(lo + (hi - lo) * rng());
  const plan = [];
  if (hold) plan.push({ kind: 'hold', color: hold, ms: 400 });
  const top = STEP_COLORS.indexOf(stepColor);
  const nexts = [];
  for (let i = 2; i <= pseudo; i++) nexts.push({ kind: 'next', n: i, ms: 450 });
  const fixed = (hold ? 400 : 0) + nexts.length * 450 + 300;
  const spinTotal = lead - fixed;
  const each = Math.floor(spinTotal / (top + 1));
  for (let i = 0; i <= top; i++) {
    plan.push({ kind: 'spin', color: STEP_COLORS[i], group: group && i === 0, ms: i === top ? spinTotal - each * top : each });
  }
  plan.push(...nexts);
  plan.push({ kind: 'stop', reels: [reels[0], null, reels[2]], tenpai: !!reach, ms: 300 });
  const leadSteps = plan.length;

  // リーチ以降
  const scale = params.reachScale;
  if (freeze) {
    plan.push({ kind: 'freeze', ms: 2200 });
  } else if (reach) {
    const target = revival ? nearMiss : reels[1];
    plan.push({ kind: 'reach', type: reach, cutin, glyph: target, ms: Math.round(REACH_MS[reach] * scale) });
    if (revival) {
      plan.push({ kind: 'fake_end', reels: [reels[0], nearMiss, reels[2]], ms: 900 });
      plan.push({ kind: 'silence', ms: 700 });
      if (blackout) plan.push({ kind: 'blackout', ms: params.blackoutMs || 400 });
      plan.push({ kind: 'revive', ms: 500 });
    } else if (blackout) {
      plan.push({ kind: 'blackout', ms: params.blackoutMs || 400 });
    }
  } else if (blackout) {
    plan.push({ kind: 'blackout', ms: params.blackoutMs || 400 });
  }
  plan.push({ kind: 'end', reels, win, rarity, ms: 700 });

  const steps = plan.map((s) => ({ ...s, ms: Math.max(1, s.ms) }));
  const leadMs = steps.slice(0, leadSteps).reduce((a, s) => a + s.ms, 0);
  const totalMs = steps.reduce((a, s) => a + s.ms, 0);

  const ids = [`final_${stepColor}`];
  if (group) ids.push('group');
  if (hold === 'gold' || hold === 'rainbow') ids.push(`hold_${hold}`);
  if (pseudo >= 2) ids.push(`pseudo_${pseudo}`);
  if (reach) ids.push(`reach_${reach}`);
  if (cutin && ['red', 'gold', 'rainbow'].includes(cutin)) ids.push(`cutin_${cutin}`);
  if (blackout) ids.push('blackout');
  if (revival) ids.push('revival');
  if (freeze) ids.push('freeze');

  return { machine: machine.id, rarity, win, reels, steps, leadMs, totalMs, reach, cutin, hold, group, pseudo, freeze, revival, blackout, stepColor, collectionIds: ids };
}

/**
 * ガチャを回す。count は 1 か MULTI。まとめ回しの最後は SR 以上が確定。
 * SSR 以上が出たら RUSH（追加の無料抽選が rushRate で続く）。
 * @param {{machineId:string, count?:number, params:object, rng:()=>number, pity?:number}} o
 */
export function rollGacha({ machineId, count = 1, params, rng, pity = 0 }) {
  const machine = machineOf(machineId);
  if (!machine) throw new RangeError(`台が見つかりません: ${machineId}`);
  if (count !== 1 && count !== MULTI) throw new RangeError(`回す回数は 1 か ${MULTI} です`);
  const results = [];
  let p = pity;
  for (let i = 0; i < count; i++) {
    const tenjo = p + 1 >= TENJO;
    const floor = tenjo ? 'SSR' : count === MULTI && i === count - 1 && !results.some((r) => rank(r.rarity) >= rank('SR')) ? 'SR' : null;
    const rarity = rollRarity(machine, rng, { floor });
    const prize = rollPrize(machine, rarity, rng);
    results.push({ prize: prize.id, rarity, tenjo });
    p = rank(rarity) >= rank('SSR') ? 0 : p + 1;
  }
  // いちばん良い結果で演出する（同じなら後ろ）
  let featured = 0;
  results.forEach((r, i) => { if (rank(r.rarity) >= rank(results[featured].rarity)) featured = i; });
  const effect = buildEffect(machine, results[featured].rarity, params, rng);

  const rush = [];
  if (results.some((r) => rank(r.rarity) >= rank('SSR'))) {
    while (rush.length < params.rushMax && rng() < params.rushRate) {
      const rarity = rollRarity(machine, rng, { rush: true });
      rush.push({ prize: rollPrize(machine, rarity, rng).id, rarity, glyph: winGlyph(rarity, rng) });
    }
  }
  const ids = [...effect.collectionIds];
  if (rush.length >= 3) ids.push('rush_3');
  if (rush.length >= 5) ids.push('rush_5');
  if (results.some((r) => r.tenjo)) ids.push('tenjo');
  return { machine: machine.id, cost: machine.cost * count, count, results, featured, effect, rush, collectionIds: [...new Set(ids)] };
}

/** 持っている景品（draw イベントから数える） */
export function inventoryOf(draws) {
  const inv = new Map();
  for (const d of draws) {
    for (const r of [...(d.data.results ?? []), ...(d.data.rush ?? [])]) {
      const cur = inv.get(r.prize);
      if (cur) cur.count++;
      else inv.set(r.prize, { count: 1, first: d.date });
    }
  }
  return inv;
}

/** 景品の図鑑の埋まり具合 */
export function prizeProgress(inv) {
  const items = PRIZES.map((p) => ({ ...p, count: inv.get(p.id)?.count ?? 0, owned: inv.has(p.id) }));
  const of = (pred) => { const l = items.filter(pred); return { owned: l.filter((i) => i.owned).length, total: l.length }; };
  return {
    items,
    owned: items.filter((i) => i.owned).length,
    total: items.length,
    byKind: Object.fromEntries(Object.keys(KIND_LABEL).map((k) => [k, of((i) => i.kind === k)])),
    byMachine: Object.fromEntries(MACHINE_IDS.map((m) => [m, of((i) => i.machines.includes(m))])),
  };
}
