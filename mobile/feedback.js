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

  const SOUNDS = {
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
