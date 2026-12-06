// Pot Rush sounds, made in code with Web Audio (no sound files needed yet).
let ctx = null;
export function unlockAudio() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}
function tone(freq, dur, type = 'sine', vol = 0.2, slide = 0, delay = 0) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}
function noise(dur, vol, freq) {
  if (!ctx) return;
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf;
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.5;
  g.gain.value = vol;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}
export function sfx(name, k = 1) {
  if (!ctx) return;
  switch (name) {
    case 'click': noise(0.05, Math.min(0.6, 0.15 + k * 0.15), 2800); tone(1800, 0.04, 'triangle', 0.05); break;
    case 'cushion': noise(0.08, Math.min(0.3, k * 0.1), 400); break;
    case 'strike': noise(0.06, 0.25 + k * 0.3, 1600); break;
    case 'pot': tone(220, 0.25, 'sine', 0.35, -150); noise(0.12, 0.2, 300); break;
    case 'beep': tone(660, 0.12, 'square', 0.08); break;
    case 'go': tone(990, 0.25, 'square', 0.1); break;
    case 'lens': tone(880, 0.15, 'sine', 0.12, 600); break;
    case 'win': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, 'triangle', 0.15, 0, i * 0.11)); break;
    case 'lose': [392, 330, 262].forEach((f, i) => tone(f, 0.3, 'triangle', 0.12, 0, i * 0.15)); break;
    default:
  }
  if (navigator.vibrate && (name === 'pot' || name === 'win')) navigator.vibrate(name === 'win' ? [40, 60, 40] : 25);
}
