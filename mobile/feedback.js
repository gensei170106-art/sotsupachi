// 触覚と音のアダプタ。パターンの中身はコア（haptics.js）が決め、ここは端末ごとの出し方だけを持つ。
// - Android アプリ（WebView）: window.SotsuPachiNative.vibrate(JSON) → VibrationEffect.createWaveform
// - Android の Chrome: navigator.vibrate（強弱は出せないので、弱い区間は休みにする）
// - iPhone: Web からは Core Haptics を呼べない。iOS 18 以降の「スイッチ部品」を切り替えたときの軽いクリック感で代用する
import { patternFor, toAndroidWaveform } from '../core/index.js';

export function createFeedback() {
  let ctx = null;
  let iosSwitch = null;
  const native = () => window.SotsuPachiNative;

  function ensureIosSwitch() {
    if (iosSwitch) return iosSwitch;
    const label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.append(input);
    document.body.append(label);
    iosSwitch = label;
    return label;
  }

  function tick() {
    try { ensureIosSwitch().click(); } catch { /* 使えない端末では何もしない */ }
  }

  function vibrate(name, intensity, opts) {
    if (intensity <= 0) return;
    const segs = patternFor(name, intensity, opts);
    if (!segs.length) return;
    if (native()?.vibrate) {
      native().vibrate(JSON.stringify(toAndroidWaveform(segs)));
    } else if (navigator.vibrate) {
      // 強さ 0.25 未満の区間は休み扱いにして、オン/オフの交互の列にする
      const pattern = [];
      let on = false;
      for (const s of segs) {
        const isOn = s.amp >= 0.25;
        if (pattern.length && isOn === on) pattern[pattern.length - 1] += s.ms;
        else { if (!pattern.length && !isOn) pattern.push(0); pattern.push(s.ms); on = isOn; }
      }
      navigator.vibrate(pattern);
    } else {
      // iPhone: 強い区間の頭でだけクリック感を出す
      let t = 0;
      for (const s of segs) {
        if (s.amp >= 0.5) setTimeout(tick, t);
        t += s.ms;
      }
    }
  }

  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone({ type = 'sine', from, to = from, ms, gain = 0.2, delay = 0 }, volume) {
    const a = audio();
    if (!a || volume <= 0) return;
    const t0 = a.currentTime + delay / 1000, t1 = t0 + ms / 1000;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t0);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, to), t1);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain * volume, t0 + Math.min(0.02, ms / 2000));
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    o.connect(g).connect(a.destination);
    o.start(t0);
    o.stop(t1 + 0.02);
  }

  /** 雑音（カットインの風切り・フリーズの割れる音） */
  function noise({ ms, gain = 0.2, delay = 0, from = 800, to = 4000 }, volume) {
    const a = audio();
    if (!a || volume <= 0) return;
    const t0 = a.currentTime + delay / 1000, t1 = t0 + ms / 1000;
    const buf = a.createBuffer(1, Math.ceil(a.sampleRate * ms / 1000), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = buf;
    f.type = 'bandpass';
    f.frequency.setValueAtTime(from, t0);
    f.frequency.exponentialRampToValueAtTime(to, t1);
    g.gain.setValueAtTime(gain * volume, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    src.connect(f).connect(g).connect(a.destination);
    src.start(t0);
    src.stop(t1 + 0.02);
  }

  const SOUNDS = {
    // ── ガチャ ──
    spin: (v, ms = 1000) => { for (let t = 0; t < ms; t += 70) tone({ type: 'square', from: 1300 + (t % 140 ? 0 : 200), ms: 12, gain: 0.03, delay: t }, v); },
    stop: (v) => tone({ type: 'triangle', from: 220, to: 70, ms: 110, gain: 0.32 }, v),
    tick: (v) => tone({ type: 'square', from: 900, ms: 18, gain: 0.05 }, v),
    tenpai: (v) => [880, 1320].forEach((f, i) => tone({ type: 'square', from: f, ms: 140, gain: 0.08, delay: i * 120 }, v)),
    reach: (v) => { tone({ type: 'sawtooth', from: 260, to: 980, ms: 700, gain: 0.08 }, v); tone({ type: 'sawtooth', from: 262, to: 990, ms: 700, gain: 0.05, delay: 20 }, v); },
    hold: (v, level = 0) => [0, 70].forEach((d, i) => tone({ type: 'sine', from: 600 * 2 ** ((level * 3 + i * 7) / 12), ms: 160, gain: 0.16, delay: d }, v)),
    group: (v) => { for (let i = 0; i < 12; i++) tone({ type: 'triangle', from: 700 + ((i * 337) % 900), ms: 50, gain: 0.05, delay: i * 45 }, v); },
    next: (v, n = 2) => { for (let i = 0; i < n; i++) tone({ type: 'square', from: 1047 * 1.12 ** i, ms: 120, gain: 0.08, delay: i * 130 }, v); },
    cutin: (v, level = 0) => { noise({ ms: 260, gain: 0.25, from: 400, to: 6000 }, v); tone({ type: 'sawtooth', from: 110 * 2 ** (level / 2), to: 55, ms: 420, gain: 0.3, delay: 220 }, v); },
    crack: (v) => { noise({ ms: 500, gain: 0.45, from: 6000, to: 300 }, v); tone({ type: 'square', from: 3000, to: 1500, ms: 300, gain: 0.08 }, v); },
    win: (v, level = 1) => {
      const base = [523, 659, 784, 1047, 1319, 1568];
      const n = 3 + level;
      for (let r = 0; r < (level >= 3 ? 2 : 1); r++) base.slice(0, n).forEach((f, i) => tone({ type: 'triangle', from: f, ms: 260, gain: 0.15, delay: r * 520 + i * 85 }, v));
      tone({ type: 'sine', from: 65, to: 40, ms: 700, gain: 0.5 }, v);
    },
    rush: (v, k = 1) => [0, 60, 120].forEach((d, i) => tone({ type: 'square', from: 784 * 2 ** ((k % 6 + i * 4) / 12), ms: 90, gain: 0.08, delay: d }, v)),
    lose: (v) => tone({ type: 'sine', from: 330, to: 220, ms: 260, gain: 0.08 }, v),
    // ── 共通 ──
    click: (v) => tone({ type: 'square', from: 1800, ms: 25, gain: 0.08 }, v),
    heartbeat: (v) => [0, 180, 750, 930].forEach((d, i) => tone({ from: i % 2 ? 48 : 60, to: 40, ms: 120, gain: 0.5, delay: d }, v)),
    charge: (v, ms = 3000) => tone({ type: 'sawtooth', from: 180, to: 1400, ms, gain: 0.06 }, v),
    step: (v, level = 0) => tone({ type: 'triangle', from: 440 * 2 ** (level * 4 / 12), ms: 220, gain: 0.18 }, v),
    preNotice: (v) => tone({ type: 'sawtooth', from: 400, to: 2600, ms: 260, gain: 0.12 }, v),
    revival: (v) => [0, 90, 180].forEach((d, i) => tone({ type: 'square', from: 660 * 1.5 ** i, ms: 120, gain: 0.08, delay: d }, v)),
    fanfare: (v) => [523, 659, 784, 1047].forEach((f, i) => tone({ type: 'triangle', from: f, ms: 300, gain: 0.16, delay: i * 110 }, v)),
    done: (v) => [659, 988].forEach((f, i) => tone({ from: f, ms: 260, gain: 0.15, delay: i * 120 }, v)),
  };

  return {
    /** 最初のタップで呼ぶ（iPhone は操作の中でないと音が出ない） */
    unlock() { audio(); ensureIosSwitch(); },
    haptic(name, intensity, opts) { vibrate(name, intensity, opts); },
    sound(name, volume, arg) { try { SOUNDS[name]?.(volume, arg); } catch { /* 音が出せなくても続ける */ } },
    stop() { native()?.cancel?.(); navigator.vibrate?.(0); },
  };
}
