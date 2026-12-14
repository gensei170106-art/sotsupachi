// 触覚パターン（OS に依存しない抽象波形）
// 区間の列 [{ms, amp(0〜1), sharp(0〜1)}] で表し、強さは段階の hapticIntensity で掛ける。
// Android は VibrationEffect.createWaveform(timings, amplitudes)、iOS は Core Haptics の AHAP に変換して使う。

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const seg = (ms, amp, sharp = 0.5) => ({ ms, amp: clamp01(amp), sharp: clamp01(sharp) });

/** 心拍のような重低音（ドクン・ドクン） */
export function heartbeat(intensity, beats = 3) {
  const out = [];
  for (let i = 0; i < beats; i++) {
    out.push(seg(70, 1.0 * intensity, 0.1), seg(110, 0), seg(90, 0.65 * intensity, 0.1), seg(i === beats - 1 ? 0 : 480, 0));
  }
  return out.filter((s) => s.ms > 0);
}

/** ボタン押下の鋭いクリック */
export function click(intensity) {
  return [seg(12, 1.0 * intensity, 1.0)];
}

/** チャージ: totalMs かけて少しずつ強くなり、最後に弾ける */
export function charge(intensity, totalMs = 3000, stepMs = 100) {
  const n = Math.max(1, Math.floor(totalMs / stepMs));
  const out = [];
  for (let i = 0; i < n; i++) out.push(seg(stepMs, (0.08 + 0.72 * (i / Math.max(1, n - 1))) * intensity, 0.3 + 0.5 * (i / n)));
  out.push(seg(40, 0), seg(160, 1.0 * intensity, 0.9));
  return out;
}

export const PATTERNS = { heartbeat, click, charge };

export function patternFor(name, intensity, opts = {}) {
  if (name === 'none') return [];
  const f = PATTERNS[name];
  if (!f) throw new RangeError(`知らない触覚パターン: ${name}`);
  return name === 'charge' ? f(intensity, opts.totalMs) : f(intensity);
}

/** Android の VibrationEffect.createWaveform 用（amplitude は 0〜255 の整数） */
export function toAndroidWaveform(segments) {
  return {
    timings: segments.map((s) => s.ms),
    amplitudes: segments.map((s) => Math.round(s.amp * 255)),
  };
}

/** iOS Core Haptics の AHAP（Apple Haptic and Audio Pattern）用 */
export function toAhap(segments) {
  let t = 0;
  const events = [];
  for (const s of segments) {
    if (s.amp > 0) {
      const transient = s.ms <= 20;
      events.push({
        Event: {
          Time: +(t / 1000).toFixed(3),
          EventType: transient ? 'HapticTransient' : 'HapticContinuous',
          ...(transient ? {} : { EventDuration: +(s.ms / 1000).toFixed(3) }),
          EventParameters: [
            { ParameterID: 'HapticIntensity', ParameterValue: +s.amp.toFixed(3) },
            { ParameterID: 'HapticSharpness', ParameterValue: +s.sharp.toFixed(3) },
          ],
        },
      });
    }
    t += s.ms;
  }
  return { Version: 1.0, Pattern: events };
}

export function totalMs(segments) {
  return segments.reduce((a, s) => a + s.ms, 0);
}
