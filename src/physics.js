// Pot Rush physics (06-Dec-2026). Balls roll on a flat table, so the physics
// is 2D with a FIXED time step: the same inputs give the same result on every
// phone and on the server (which will replay shots to judge races).
// Table units: 1 wide (x), 2 long (y). Origin = top-left inside the cushions.

export const R = 0.028;
// Pocket openings differ by game (06-Dec founder): snooker pockets are tight
// with ROUNDED jaws; pool pockets are wider with STRAIGHT angled jaws, and the
// pool middle pockets are the widest. r = capture radius; jaw = where the
// cushion nose ends (from the pocket centre along the rail).
export const POCKET_SPEC = {
  snooker: { corner: 0.058, middle: 0.054, jawC: 0.07, jawM: 0.052, J: 0.01, round: true },
  pool: { corner: 0.074, middle: 0.078, jawC: 0.092, jawM: 0.07, J: 0.036, round: false },
};
export const POCKETS = [];
export function setPocketMode(mode) {
  const k = POCKET_SPEC[mode] || POCKET_SPEC.snooker;
  POCKETS.length = 0;
  POCKETS.push(
    { x: 0, y: 0, r: k.corner }, { x: 1, y: 0, r: k.corner },
    { x: 0, y: 1, r: k.middle }, { x: 1, y: 1, r: k.middle },
    { x: 0, y: 2, r: k.corner }, { x: 1, y: 2, r: k.corner },
  );
}
setPocketMode('snooker');
export const DT = 1 / 240;
const DECEL = 1.1;
const CUSHION = 0.78;
export const MAX_SPEED = 4.4;

export function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const D_SPOT = { x: 0.5, y: 1.72 };
const SNOOKER = [
  { colour: '#C8161D' }, { colour: '#C8161D' }, { colour: '#C8161D' }, { colour: '#C8161D' },
  { colour: '#F2C230' }, { colour: '#1E9A4A' }, { colour: '#1F4FC9' }, { colour: '#E46FA8' },
];
// Pool: numbered balls (solids 1-7, stripes 9-15). The race uses 8 of them.
export const POOL_COLOURS = { 1: '#F4C20D', 2: '#1D4FD8', 3: '#E02424', 4: '#6B21A8', 5: '#F97316', 6: '#15803D', 7: '#8B1A1A', 8: '#111111' };
const POOL = [1, 2, 3, 5, 9, 10, 11, 13].map((n) => ({ number: n, colour: POOL_COLOURS[n > 8 ? n - 8 : n], stripe: n > 8 }));

// One race table: cue ball in the D (snooker) or behind the head string (pool),
// 8 object balls spread out. mode = 'snooker' | 'pool'.
export function rack(seed, mode = 'snooker') {
  setPocketMode(mode);
  const rnd = seeded('potrush-' + mode + '-' + seed);
  const set = mode === 'pool' ? POOL : SNOOKER;
  const balls = [{ id: 'cue', x: D_SPOT.x, y: D_SPOT.y, vx: 0, vy: 0, colour: '#F7F5EE', in: false }];
  set.forEach((spec, i) => {
    for (let n = 0; n < 500; n++) {
      const p = { x: 0.1 + rnd() * 0.8, y: 0.12 + rnd() * 1.4 };
      const ok = balls.every((b) => Math.hypot(b.x - p.x, b.y - p.y) > 0.11) &&
        POCKETS.every((k) => Math.hypot(k.x - p.x, k.y - p.y) > 0.16);
      if (ok) { balls.push({ id: 'b' + i, x: p.x, y: p.y, vx: 0, vy: 0, in: false, ...spec }); break; }
    }
  });
  return balls;
}

// Advance one fixed step. Pushes {type:'pot'|'hit'|'cushion', ...} into events.
export function step(balls, events) {
  let moving = false;
  for (const b of balls) {
    if (b.in) continue;
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - DECEL * DT);
      if (ns < 0.004) { b.vx = 0; b.vy = 0; } else { b.vx *= ns / sp; b.vy *= ns / sp; moving = true; }
    }
    b.x += b.vx * DT;
    b.y += b.vy * DT;
    for (const k of POCKETS) {
      if (Math.hypot(b.x - k.x, b.y - k.y) < k.r) {
        b.in = true; b.vx = 0; b.vy = 0;
        events.push({ type: 'pot', id: b.id, x: k.x, y: k.y });
        break;
      }
    }
    if (b.in) continue;
    const nearPocket = POCKETS.some((k) => Math.hypot(b.x - k.x, b.y - k.y) < k.r + R * 1.6);
    if (!nearPocket) {
      let bounced = 0;
      if (b.x < R) { b.x = R; bounced = Math.abs(b.vx); b.vx = Math.abs(b.vx) * CUSHION; }
      if (b.x > 1 - R) { b.x = 1 - R; bounced = Math.abs(b.vx); b.vx = -Math.abs(b.vx) * CUSHION; }
      if (b.y < R) { b.y = R; bounced = Math.abs(b.vy); b.vy = Math.abs(b.vy) * CUSHION; }
      if (b.y > 2 - R) { b.y = 2 - R; bounced = Math.abs(b.vy); b.vy = -Math.abs(b.vy) * CUSHION; }
      if (bounced > 0 && b.spin && b.spin.x) {
        // side spin: the cue ball comes off the cushion at a different angle
        const kick = b.spin.x * bounced * 0.35;
        if (b.x <= R || b.x >= 1 - R) b.vy += kick * (b.x <= R ? -1 : 1); else b.vx += kick * (b.y <= R ? 1 : -1);
        b.spin.x *= 0.5;
      }
      if (bounced > 0.3) events.push({ type: 'cushion', speed: bounced });
    } else {
      b.x = Math.min(1 + R, Math.max(-R, b.x));
      b.y = Math.min(2 + R, Math.max(-R, b.y));
    }
  }
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      const a = balls[i], c = balls[j];
      if (a.in || c.in) continue;
      const dx = c.x - a.x, dy = c.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < 2 * R) {
        const nx = dx / d, ny = dy / d;
        const o = 2 * R - d;
        a.x -= nx * o / 2; a.y -= ny * o / 2;
        c.x += nx * o / 2; c.y += ny * o / 2;
        const rel = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
        if (rel > 0) {
          const imp = rel * 0.97;
          a.vx -= imp * nx; a.vy -= imp * ny;
          c.vx += imp * nx; c.vy += imp * ny;
          if (a.spin && !a.spinUsed) {
            // top spin = cue ball follows through, back spin = screws back
            a.vx += nx * rel * a.spin.y * 0.75;
            a.vy += ny * rel * a.spin.y * 0.75;
            a.spinUsed = true;
          }
          events.push({ type: 'hit', speed: rel, a: a.id, b: c.id });
          moving = true;
        }
      }
    }
  }
  return moving;
}

// Where the cue ball first meets another ball along the aim (for the Scouter Lens).
export function firstContact(balls, angle) {
  const cue = balls[0];
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let best = null;
  for (const b of balls.slice(1)) {
    if (b.in) continue;
    const fx = b.x - cue.x, fy = b.y - cue.y;
    const t = fx * dx + fy * dy;
    if (t <= 0) continue;
    const perp2 = fx * fx + fy * fy - t * t;
    const rr = (2 * R) ** 2;
    if (perp2 > rr) continue;
    const hit = t - Math.sqrt(rr - perp2);
    if (!best || hit < best.t) best = { t: hit, ball: b, gx: cue.x + dx * hit, gy: cue.y + dy * hit };
  }
  return best;
}

export function toCushion(x, y, dx, dy) {
  const ts = [];
  if (dx > 0) ts.push((1 - R - x) / dx);
  if (dx < 0) ts.push((R - x) / dx);
  if (dy > 0) ts.push((2 - R - y) / dy);
  if (dy < 0) ts.push((R - y) / dy);
  return Math.max(0, Math.min(...ts));
}
