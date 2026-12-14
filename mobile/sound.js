// 効果音のシンセサイザー。録音した音は使わず、Web Audio でその場で合成する（著作物の音源は使わない）。
// 卓（バス）: 各音 → 個別の音量 → [そのまま + 残響] → コンプレッサー → リミッター → 出力
// 同じ作り方で OfflineAudioContext にも鳴らせるので、試聴用の WAV を書き出せる（tools/render_sounds.mjs）。

const mtof = (n) => 440 * 2 ** ((n - 69) / 12);
const CHORD = { maj: [0, 4, 7, 12], min: [0, 3, 7, 12], dim: [0, 3, 6, 9], sus: [0, 5, 7, 12], maj7: [0, 4, 7, 11] };
const chord = (root, q = 'maj') => CHORD[q].map((x) => root + x);
const Z = 0.0001;

function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SoundEngine {
  constructor(ctx) {
    const c = (this.ctx = ctx);
    this.offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
    this.rnd = rngOf(7);
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -20; this.comp.knee.value = 12; this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004; this.comp.release.value = 0.22;
    this.limit = c.createDynamicsCompressor();
    this.limit.threshold.value = -2; this.limit.knee.value = 0; this.limit.ratio.value = 20;
    this.limit.attack.value = 0.001; this.limit.release.value = 0.08;
    this.master = c.createGain();
    this.master.gain.value = 1.15;
    this.bus = c.createGain();
    this.send = c.createGain();
    this.verb = c.createConvolver();
    this.verb.buffer = this.impulse(2.6, 3);
    this.bus.connect(this.comp);
    this.send.connect(this.verb).connect(this.comp);
    // 最後に柔らかく丸める（スマホのスピーカーで音が割れないように）
    this.clip = c.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = Math.tanh(1.6 * x) / Math.tanh(1.6) * 0.9; }
    this.clip.curve = curve;
    this.clip.oversample = 'none'; // 2x は折り返しのフィルターで上限を少し超える
    this.comp.connect(this.master).connect(this.limit).connect(this.clip).connect(c.destination);
    const n = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, n, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    const r = rngOf(99);
    for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
    this.outs = new Set();
    this.loops = new Set();
  }

  impulse(sec, decay) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate), r = rngOf(3);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * (1 - i / n) ** decay;
    }
    return b;
  }

  /** 1回分の出口。音量 v、残響の量 verb。stopAll でまとめて消せる */
  out(v, verb = 0.22, lifeSec = 8) {
    const c = this.ctx, g = c.createGain(), s = c.createGain();
    g.gain.value = v;
    s.gain.value = verb;
    g.connect(this.bus);
    g.connect(s).connect(this.send);
    this.outs.add(g);
    if (!this.offline) setTimeout(() => { if (this.outs.delete(g)) { g.disconnect(); s.disconnect(); } }, lifeSec * 1000);
    return g;
  }

  /** 鳴っている音を短くフェードして止める */
  stopAll(fade = 0.03) {
    const t = this.ctx.currentTime;
    for (const g of this.outs) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(0, t + fade);
      setTimeout(() => g.disconnect(), fade * 1000 + 50);
    }
    this.outs.clear();
    for (const l of this.loops) l.stop();
  }

  // ── 部品 ──
  env(g, t, { a = 0.005, peak = 0.3, hold = 0, dur = 0.3 }) {
    g.gain.setValueAtTime(Z, t);
    g.gain.exponentialRampToValueAtTime(Math.max(Z * 2, peak), t + a);
    if (hold > 0) g.gain.setValueAtTime(Math.max(Z * 2, peak), t + a + hold);
    g.gain.exponentialRampToValueAtTime(Z, t + Math.max(dur, a + hold + 0.01));
  }

  osc(o, { type = 'sine', f, f1 = null, glide = null, t, dur, a = 0.005, peak = 0.3, hold = 0, detune = 0, lp = null, lp1 = null, vib = null }) {
    const c = this.ctx, n = c.createOscillator(), g = c.createGain();
    n.type = type;
    n.frequency.setValueAtTime(f, t);
    if (f1) n.frequency.exponentialRampToValueAtTime(f1, t + (glide ?? dur));
    n.detune.value = detune;
    if (vib) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = vib.rate;
      lg.gain.setValueAtTime(0, t);
      lg.gain.linearRampToValueAtTime(vib.depth, t + (vib.at ?? 0) + 0.02);
      l.connect(lg).connect(n.frequency);
      l.start(t); l.stop(t + dur + 0.05);
    }
    let head = n;
    if (lp) {
      const fl = c.createBiquadFilter();
      fl.type = 'lowpass';
      fl.frequency.setValueAtTime(lp, t);
      if (lp1) fl.frequency.exponentialRampToValueAtTime(lp1, t + dur);
      head = n.connect(fl);
    }
    head.connect(g).connect(o);
    this.env(g, t, { a, peak, hold, dur });
    n.start(t);
    n.stop(t + dur + 0.05);
    return n;
  }

  noise(o, { t, dur, a = 0.003, peak = 0.3, hold = 0, type = 'bandpass', f = 1000, f1 = null, q = 1, rise = false }) {
    const c = this.ctx, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf;
    s.loop = true;
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (f1) fl.frequency.exponentialRampToValueAtTime(f1, t + dur);
    s.connect(fl).connect(g).connect(o);
    if (rise) { // だんだん大きくなって、最後に切れる（逆再生のシンバルのような音）
      g.gain.setValueAtTime(Z, t);
      g.gain.exponentialRampToValueAtTime(peak, t + dur);
      g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    } else this.env(g, t, { a, peak, hold, dur });
    s.start(t, this.rnd() * 1.5);
    s.stop(t + dur + 0.05);
  }

  // ── 楽器 ──
  kick(o, t, p = 1) {
    this.osc(o, { f: 170, f1: 42, glide: 0.1, t, dur: 0.38, peak: p });
    this.noise(o, { t, dur: 0.014, peak: p * 0.35, type: 'highpass', f: 3500 });
  }
  snare(o, t, p = 0.6) {
    this.noise(o, { t, dur: 0.2, peak: p, f: 1900, q: 0.7 });
    this.osc(o, { type: 'triangle', f: 200, f1: 150, t, dur: 0.11, peak: p * 0.5 });
  }
  hat(o, t, p = 0.2, open = false) { this.noise(o, { t, dur: open ? 0.28 : 0.045, peak: p, type: 'highpass', f: 8000 }); }
  crash(o, t, p = 0.5) {
    this.noise(o, { t, dur: 2.0, a: 0.002, peak: p, type: 'highpass', f: 4200 });
    this.noise(o, { t, dur: 1.2, a: 0.002, peak: p * 0.5, f: 9000, q: 0.5 });
  }
  boom(o, t, p = 1) {
    this.osc(o, { f: 80, f1: 27, glide: 1.0, t, dur: 1.6, peak: p });
    this.noise(o, { t, dur: 0.7, peak: p * 0.55, type: 'lowpass', f: 1200, f1: 90 });
    this.kick(o, t, p);
  }
  brass(o, notes, t, dur, p = 0.16) {
    for (const n of notes) {
      for (const d of [-14, 0, 14]) {
        this.osc(o, { type: 'sawtooth', f: mtof(n), t, dur, a: 0.025, hold: Math.max(0, dur - 0.18), peak: p / 3, detune: d, lp: 700, lp1: 2600 });
      }
    }
  }
  bell(o, f, t, p = 0.15, dur = 1.1) {
    this.osc(o, { f, t, dur, a: 0.002, peak: p });
    this.osc(o, { f: f * 2.76, t, dur: dur * 0.6, a: 0.002, peak: p * 0.35 });
    this.osc(o, { f: f * 5.4, t, dur: dur * 0.3, a: 0.002, peak: p * 0.15 });
  }
  choir(o, notes, t, dur, p = 0.08) {
    for (const n of notes) {
      for (const d of [-8, 8]) this.osc(o, { type: 'sawtooth', f: mtof(n), t, dur, a: 0.35, hold: dur - 0.7, peak: p / 2, detune: d, lp: 1500, vib: { rate: 5.5, depth: 4, at: 0.3 } });
    }
  }
  coins(o, t, dur = 1.2, p = 0.07, density = 22) {
    const n = Math.round(dur * density);
    for (let i = 0; i < n; i++) this.bell(o, 2400 + this.rnd() * 2600, t + (i / n) * dur * (0.6 + this.rnd() * 0.4), p * (0.6 + this.rnd() * 0.6), 0.35);
  }
  /** キュイン音: 一気に駆け上がって、細かく震えながら伸びる。level 2 は2連 */
  kyuin(o, t, level = 1, p = 0.2) {
    for (let k = 0; k < level; k++) {
      const tt = t + k * 0.17, top = 2500 * 1.19 ** k;
      for (const d of [-9, 9]) this.osc(o, { type: 'square', f: 480, f1: top, glide: 0.09, t: tt, dur: 0.66, a: 0.004, hold: 0.3, peak: p / 2, detune: d, vib: { rate: 27, depth: 110, at: 0.09 } });
      this.osc(o, { type: 'sawtooth', f: 240, f1: top / 2, glide: 0.09, t: tt, dur: 0.6, a: 0.004, hold: 0.28, peak: p * 0.35, vib: { rate: 27, depth: 55, at: 0.09 } });
      this.noise(o, { t: tt, dur: 0.25, peak: p * 0.35, type: 'highpass', f: 7000 });
    }
  }
  riser(o, t, dur, p = 0.25) {
    this.noise(o, { t, dur, peak: p, f: 300, f1: 7500, q: 1.2, rise: true });
    for (const d of [-10, 10]) this.osc(o, { type: 'sawtooth', f: 110, f1: 880, t, dur, a: dur * 0.9, peak: p * 0.4, detune: d, lp: 400, lp1: 5000 });
  }
  revCymbal(o, t, dur, p = 0.4) { this.noise(o, { t, dur, peak: p, type: 'highpass', f: 3000, rise: true }); }

  /** ファンファーレ。bars は [和音の根音, 種類, メロディ（16分の音符の列。null は休み）] */
  fanfare(o, t, { bars, bpm = 150, tr = 0, endDur = 1.4, p = 1, choir = false }) {
    const beat = 60 / bpm, s16 = beat / 4;
    let tt = t;
    for (const [root, q, mel] of bars) {
      this.brass(o, chord(root + tr, q).slice(0, 3), tt, beat * 4 - 0.04, 0.13 * p);
      this.osc(o, { type: 'sawtooth', f: mtof(root + tr - 24), t: tt, dur: beat * 4, a: 0.01, hold: beat * 3.5, peak: 0.25 * p, lp: 500 });
      mel.forEach((m, i) => { if (m !== null) this.brass(o, [m + tr], tt + i * s16 * 2, s16 * 2 - 0.02, 0.12 * p); });
      for (let b = 0; b < 4; b++) {
        this.kick(o, tt + b * beat, 0.7 * p);
        if (b % 2) this.snare(o, tt + b * beat, 0.4 * p);
        this.hat(o, tt + b * beat + beat / 2, 0.12 * p);
      }
      tt += beat * 4;
    }
    const last = bars.at(-1)[0] + tr;
    this.brass(o, chord(last, 'maj'), tt, endDur, 0.2 * p);
    this.brass(o, [last + 24], tt, endDur, 0.1 * p);
    this.osc(o, { type: 'sawtooth', f: mtof(last - 24), t: tt, dur: endDur, hold: endDur - 0.3, peak: 0.3 * p, lp: 500 });
    this.kick(o, tt, p);
    this.crash(o, tt, 0.5 * p);
    if (choir) this.choir(o, chord(last, 'maj').slice(0, 3), tt - beat * 4, beat * 4 + endDur, 0.09 * p);
    return tt + endDur - t;
  }
}

// ── 音の名前ごとの作り方。(E, 出口, 時刻, 引数) → 長さ（秒） ──
const C4 = 60, G4 = 67, A4 = 69, C5 = 72, D5 = 74, E5 = 76, F5 = 77, G5 = 79, A5 = 81, C6 = 84;

export const RECIPES = {
  click: (E, o, t) => { E.osc(o, { type: 'square', f: 2200, t, dur: 0.02, peak: 0.12 }); E.noise(o, { t, dur: 0.015, peak: 0.15, f: 4000 }); return 0.05; },
  tick: (E, o, t, x = 0) => {
    E.noise(o, { t, dur: 0.035, peak: 0.55, f: 1400 + 1800 * x, q: 3 });
    E.osc(o, { type: 'triangle', f: 600 + 700 * x, t, dur: 0.05, peak: 0.22 });
    if (x > 0.7) E.kick(o, t, 0.35);
    return 0.1;
  },
  gako: (E, o, t) => {
    E.kick(o, t, 0.95);
    E.noise(o, { t, dur: 0.06, peak: 0.65, f: 2300, q: 1.5 });
    E.osc(o, { type: 'square', f: 320, f1: 110, t, dur: 0.07, peak: 0.2 });
    E.bell(o, 950, t, 0.07, 0.25);
    return 0.4;
  },
  step: (E, o, t, level = 0) => {
    const roots = [C4, 62, 64, C4];
    const q = ['maj', 'maj', 'min', 'maj'][level];
    E.brass(o, chord(roots[level], q).slice(0, 3), t, 0.28 + level * 0.08, 0.1 + level * 0.03);
    E.kick(o, t, 0.5 + level * 0.15);
    if (level >= 2) E.snare(o, t, 0.4);
    if (level === 3) { E.kyuin(o, t, 1, 0.18); E.crash(o, t, 0.4); }
    return 0.8;
  },
  hold: (E, o, t, level = 0) => {
    const base = 79 + level * 2;
    [0, 4, 7, 12].forEach((x, i) => E.bell(o, mtof(base + x), t + i * 0.06, 0.16, 0.7));
    if (level >= 3) E.kyuin(o, t + 0.1, level - 2, 0.2);
    return 1;
  },
  group: (E, o, t) => {
    E.noise(o, { t, dur: 0.75, peak: 0.45, f: 400, f1: 6500, q: 1.4 });
    for (let i = 0; i < 16; i++) { const f = 1800 + E.rnd() * 1900; E.osc(o, { f, f1: f * 1.35, t: t + i * 0.042, dur: 0.07, peak: 0.08 }); }
    return 0.9;
  },
  next: (E, o, t, n = 2) => {
    E.boom(o, t, 0.75);
    E.brass(o, chord(C4 + (n - 2) * 3, 'sus').slice(0, 3), t, 0.4, 0.15);
    for (let i = 0; i < n; i++) E.bell(o, mtof(C6 + i * 4), t + 0.1 + i * 0.12, 0.16, 0.6);
    return 1.2;
  },
  tenpai: (E, o, t) => {
    for (let i = 0; i < 6; i++) E.osc(o, { type: 'square', f: i % 2 ? 660 : 880, t: t + i * 0.1, dur: 0.1, a: 0.003, hold: 0.07, peak: 0.12 });
    E.kick(o, t, 0.9);
    E.crash(o, t, 0.3);
    E.brass(o, chord(57, 'min').slice(0, 3), t, 0.55, 0.15);
    return 1.5;
  },
  reach: (E, o, t, { type = 'normal', ms = 1600 } = {}) => {
    const dur = ms / 1000;
    E.riser(o, t, dur, type === 'normal' ? 0.18 : 0.26);
    // だんだん速くなるドラムロール
    let tt = t + 0.1, iv = 0.24, k = 0;
    while (tt < t + dur - 0.05) { const x = (tt - t) / dur; E.snare(o, tt, 0.12 + 0.4 * x); tt += iv; iv = Math.max(0.045, iv * 0.9); k++; }
    // 心臓の鼓動のような低音
    let hb = t, hiv = 0.72;
    while (hb < t + dur - 0.1) { E.kick(o, hb, 0.6); E.kick(o, hb + 0.17, 0.4); hb += hiv; hiv = Math.max(0.36, hiv * 0.9); }
    if (type !== 'normal') { E.brass(o, chord(45, 'min').slice(0, 3), t, 0.7, 0.2); E.crash(o, t, 0.45); E.boom(o, t, 0.6); }
    if (type === 'sp') E.choir(o, chord(57, 'min').slice(0, 3), t + 0.3, dur - 0.3, 0.07);
    if (type === 'premium') { E.kyuin(o, t, 2, 0.22); E.choir(o, chord(C5, 'maj').slice(0, 3), t + 0.2, dur - 0.2, 0.09); E.coins(o, t + 0.4, dur - 0.6, 0.04, 10); }
    return dur + 0.5;
  },
  cutin: (E, o, t, level = 0) => {
    E.revCymbal(o, t, 0.22, 0.35);
    const h = t + 0.22;
    E.boom(o, h, 0.6 + 0.1 * level);
    E.crash(o, h, 0.35 + 0.06 * level);
    const ch = [[52, 'min'], [55, 'maj'], [50, 'dim'], [C4, 'maj'], [C4, 'maj']][level];
    E.brass(o, chord(ch[0], ch[1]), h, 0.6 + level * 0.15, 0.17 + level * 0.02);
    if (level === 2) for (let i = 0; i < 6; i++) E.snare(o, h + 0.3 + i * 0.06, 0.25);
    if (level >= 3) E.kyuin(o, h + 0.05, level - 2, 0.22);
    if (level === 4) { E.choir(o, chord(C5, 'maj').slice(0, 3), h, 1.6, 0.1); E.coins(o, h + 0.3, 1.0, 0.05); }
    return 2;
  },
  fakeEnd: (E, o, t) => { E.kick(o, t, 0.5); E.osc(o, { f: 95, f1: 45, t, dur: 0.45, peak: 0.45 }); return 0.6; },
  heartbeat: (E, o, t) => { [0, 0.18, 0.75, 0.93].forEach((d, i) => E.osc(o, { f: i % 2 ? 52 : 64, f1: 38, t: t + d, dur: 0.16, peak: 0.85 })); return 1.2; },
  revive: (E, o, t) => {
    E.revCymbal(o, t, 0.5, 0.5);
    const h = t + 0.5;
    E.kyuin(o, h, 2, 0.24);
    E.boom(o, h, 1);
    E.crash(o, h, 0.55);
    E.brass(o, chord(C4, 'maj'), h, 0.9, 0.2);
    return 2.2;
  },
  revival: (E, o, t) => RECIPES.revive(E, o, t),
  rumble: (E, o, t, ms = 1500) => {
    const dur = ms / 1000;
    E.osc(o, { f: 36, t, dur, a: dur * 0.95, peak: 0.7 });
    E.noise(o, { t, dur, peak: 0.55, type: 'lowpass', f: 150, rise: true });
    return dur + 0.1;
  },
  crack: (E, o, t) => {
    for (let i = 0; i < 28; i++) E.bell(o, 3000 + E.rnd() * 6500, t + i * 0.012, 0.07, 0.3);
    E.noise(o, { t, dur: 0.55, peak: 0.7, type: 'highpass', f: 2000 });
    E.boom(o, t, 1);
    E.kyuin(o, t + 0.05, 2, 0.24);
    E.crash(o, t, 0.6);
    return 2;
  },
  win: (E, o, t, rank = 1) => {
    if (rank <= 1) { // 当たり
      [C4, 64, G4, C5].forEach((n, i) => E.brass(o, [n], t + i * 0.1, 0.12, 0.14));
      E.brass(o, chord(C4, 'maj'), t + 0.4, 0.9, 0.18);
      E.kick(o, t + 0.4, 0.9); E.crash(o, t + 0.4, 0.4);
      E.coins(o, t + 0.45, 0.7, 0.05, 14);
      return 1.6;
    }
    if (rank === 2) { // 大当たり
      E.kyuin(o, t, 1, 0.22);
      const len = E.fanfare(o, t + 0.45, { bars: [[C4, 'maj', [G4, C5, E5, G5]], [65, 'maj', [A5, G5, F5, D5]]], endDur: 1.3 });
      E.coins(o, t + 0.45 + len - 1.3, 1.2, 0.06);
      return 0.45 + len + 0.6;
    }
    // 超大当たり（SSR）・極（UR）
    const ur = rank >= 4;
    E.kyuin(o, t, 2, 0.24);
    E.boom(o, t, 1);
    E.crash(o, t, 0.5);
    if (ur) E.kyuin(o, t + 0.5, 2, 0.24);
    const s = t + (ur ? 1.0 : 0.55);
    const len = E.fanfare(o, s, {
      tr: ur ? 5 : 2, choir: true, endDur: ur ? 2.4 : 1.8,
      bars: [[C4, 'maj', [G4, C5, E5, G5]], [57, 'min', [A5, G5, E5, C5]], [65, 'maj', [F5, A5, C6, A5]], [67, 'maj', [G5, null, D5, G5]], ...(ur ? [[C4, 'maj', [C6, G5, E5, G5]]] : [])],
    });
    E.coins(o, s + len - (ur ? 2.4 : 1.8), ur ? 3 : 2, 0.07);
    if (ur) [C6, 88, 91, 96].forEach((n, i) => E.bell(o, mtof(n), s + len - 2.4 + i * 0.15, 0.12, 1.5));
    return s - t + len + 0.8;
  },
  lose: (E, o, t) => { E.osc(o, { type: 'square', f: 150, f1: 90, t, dur: 0.17, peak: 0.1 }); E.noise(o, { t, dur: 0.1, peak: 0.2, type: 'lowpass', f: 400 }); return 0.3; },
  payout: (E, o, t, k = 1) => {
    E.coins(o, t, 0.9, 0.07, 24);
    [0, 4, 7, 12].forEach((x, i) => E.osc(o, { type: 'square', f: mtof(84 + (k % 7) + x), t: t + i * 0.05, dur: 0.07, peak: 0.07 }));
    E.kick(o, t, 0.7);
    return 1.1;
  },
  coins: (E, o, t) => { E.coins(o, t, 1.3, 0.07); return 1.5; },
  done: (E, o, t) => { [C6, 88, 91].forEach((n, i) => E.bell(o, mtof(n), t + i * 0.09, 0.15, 0.9)); E.coins(o, t + 0.2, 0.4, 0.04, 10); return 1.2; },
  fanfare: (E, o, t) => E.fanfare(o, t, { bars: [[C4, 'maj', [G4, C5, E5, G5]]], endDur: 1.1, p: 0.85 }),
  preNotice: (E, o, t) => { E.kyuin(o, t, 1, 0.22); return 0.8; },
  charge: (E, o, t, ms = 3000) => { E.riser(o, t, ms / 1000, 0.16); return ms / 1000 + 0.1; },
};

// ── 繰り返しの音（リールの回転・RUSH の BGM） ──
export const LOOPS = {
  spin: {
    step: 0.055,
    play(E, o, t, s) {
      E.noise(o, { t, dur: 0.03, peak: 0.2 + (s % 4 === 0 ? 0.1 : 0), f: 1300 + (s % 3) * 200, q: 4 });
      if (s % 2 === 0) E.osc(o, { type: 'triangle', f: 115, t, dur: 0.035, peak: 0.12 });
    },
  },
  rush: {
    step: 0.1, // 150bpm の16分
    play(E, o, t, s) {
      const prog = [[57, 'min'], [53, 'maj'], [48, 'maj'], [55, 'maj']];
      const [root, q] = prog[Math.floor(s / 16) % 4], pos = s % 16;
      const tones = chord(root, q);
      if (pos % 4 === 0) E.kick(o, t, 0.75);
      if (pos === 4 || pos === 12) E.snare(o, t, 0.42);
      if (pos % 2 === 1) E.hat(o, t, 0.11);
      if (pos % 2 === 0) E.osc(o, { type: 'sawtooth', f: mtof(root - 12 + (pos % 4 === 2 ? 12 : 0)), t, dur: 0.09, peak: 0.22, lp: 900 });
      E.osc(o, { type: 'square', f: mtof(tones[pos % 4] + 12), t, dur: 0.08, peak: 0.055 });
      if (s % 64 === 0) E.crash(o, t, 0.35);
    },
  },
};

/** 繰り返しの音を [t0, t1) に並べる（オフライン用） */
export function renderLoop(E, name, o, t0, t1) {
  const L = LOOPS[name];
  for (let s = 0, t = t0; t < t1; s++, t += L.step) L.play(E, o, t, s);
}

/** その場で鳴らす（先読みしながら並べ続ける）。stop() で止まる */
export function startLoop(E, name, v) {
  const L = LOOPS[name], o = E.out(v, 0.18, 3600);
  let s = 0, next = E.ctx.currentTime + 0.03;
  const tick = () => {
    while (next < E.ctx.currentTime + 0.15) { L.play(E, o, next, s++); next += L.step; }
  };
  tick();
  const id = setInterval(tick, 25);
  const h = {
    stop() {
      clearInterval(id);
      E.loops.delete(h);
      const t = E.ctx.currentTime;
      o.gain.cancelScheduledValues(t);
      o.gain.setValueAtTime(o.gain.value, t);
      o.gain.linearRampToValueAtTime(0, t + 0.08);
      setTimeout(() => o.disconnect(), 200);
    },
  };
  E.loops.add(h);
  return h;
}

/** 名前の音を鳴らす。長さ（秒）を返す */
export function play(E, name, v, arg, t = E.ctx.currentTime + 0.01) {
  const r = RECIPES[name];
  if (!r || v <= 0) return 0;
  const o = E.out(v, 0.22, 12);
  return r(E, o, t, arg);
}
