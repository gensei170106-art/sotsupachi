// 触覚と音のアダプタ。パターンの中身はコア（haptics.js）が決め、ここは端末ごとの出し方だけを持つ。
// - Android アプリ（WebView）: window.SotsuPachiNative.vibrate(JSON) → VibrationEffect.createWaveform
// - Android の Chrome: navigator.vibrate（強弱は出せないので、弱い区間は休みにする）
// - iPhone: Web からは Core Haptics を呼べない。iOS 18 以降の「スイッチ部品」を切り替えたときの軽いクリック感で代用する
import { patternFor, toAndroidWaveform } from '../core/index.js?v=2c0e8f1e17';
import { SoundEngine, play, startLoop } from './sound.js?v=2c0e8f1e17';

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

  // ── 音（mobile/sound.js のシンセサイザー） ──
  let engine = null;
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC({ latencyHint: 'interactive' });
      engine = new SoundEngine(ctx);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return engine;
  }

  /** iPhone のマナーモード（消音スイッチ）でも鳴らすか。端末ごとの設定で、記録には入れない */
  const silentOk = () => localStorage.getItem('sotsupachi.silentOk') !== '0';
  function applySession() {
    try { if (navigator.audioSession) navigator.audioSession.type = silentOk() ? 'playback' : 'ambient'; } catch { /* 古い iOS では何もしない */ }
  }
  return {
    /** 最初のタップで呼ぶ（iPhone は操作の中でないと音が出ない） */
    unlock() { applySession(); audio(); ensureIosSwitch(); },
    haptic(name, intensity, opts) { vibrate(name, intensity, opts); },
    /** 名前の音を鳴らす。長さ（秒）を返す */
    sound(name, volume, arg) { try { const e = audio(); return e ? play(e, name, volume, arg) : 0; } catch { return 0; } },
    /** 繰り返しの音（spin・rush）。戻り値の stop() で止める */
    loop(name, volume) { try { const e = audio(); if (e && volume > 0) return startLoop(e, name, volume); } catch { /* 鳴らせなくても続ける */ } return { stop() {} }; },
    /** 音だけ止める */
    hush() { engine?.stopAll(); },
    /** 振動と音を止める */
    stop() { native()?.cancel?.(); navigator.vibrate?.(0); engine?.stopAll(); },
    get silentOk() { return silentOk(); },
    setSilentOk(on) { localStorage.setItem('sotsupachi.silentOk', on ? '1' : '0'); applySession(); },
  };
}
