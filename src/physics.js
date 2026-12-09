// Pot Rush physics (06-Dec-2026). Balls roll on a flat table, so the physics
// is 2D with a FIXED time step: the same inputs give the same result on every
// phone and on the server (which will replay shots to judge races).
// Table units: 1 wide (x), 2 long (y). Origin = top-left inside the cushions.

export const R = 0.028;
// Pocket openings differ by game (06-Dec founder): snooker pockets are tight
// with ROUNDED jaws; pool pockets are wider with STRAIGHT angled jaws, and the
// pool middle pockets are the widest. r = capture radius; jaw = where the
// cushion nose ends (from the pocket centre along the rail).
export const CUSHION_WIDTH = 0.042;
const rails = [];
export const POCKET_SPEC = {
  snooker: { corner: 0.058, middle: 0.054, jawC: 0.07, jawM: 0.052, J: 0.01, round: true },
  pool: { corner: 0.056, middle: 0.0622, jawC: 4*R/Math.SQRT2 - 0.018, jawM: 2*R*5/2.25/2 - 0.018*0.6, J: 0.018, round: false },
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
  rails.length = 0;
  const corner=k.jawC+k.J, middle=k.jawM+0.6*k.J;
  function edge(x,y,tx,ty,nx,ny,from,to,bevelA,bevelB) {
    const point=(u,v)=>[x+u*tx+v*nx,y+u*ty+v*ny];
    const path=[point(from-bevelA,-CUSHION_WIDTH),point(from,0),point(to,0),point(to+bevelB,-CUSHION_WIDTH)];
    for(let i=1;i<path.length;i++) {
      const [ax,ay]=path[i-1], [bx,by]=path[i];
      const len=Math.hypot(bx-ax,by-ay);
      rails.push({ax,ay,bx,by,tx:(bx-ax)/len,ty:(by-ay)/len,len,r:R});
    }
    if(k.round) for(const [ax,ay] of path.slice(1,3)) rails.push({ax,ay,bx:ax,by:ay,tx:0,ty:0,len:0,r:R+.012});
  }
  for(const x of [0,1]) {
    edge(x,0,0,1,1-2*x,0,corner,1-middle,k.J,.6*k.J);
    edge(x,0,0,1,1-2*x,0,1+middle,2-corner,.6*k.J,k.J);
  }
  for(const y of [0,2]) edge(0,y,1,0,0,1-y,corner,1-corner,k.J,k.J);

}
setPocketMode('snooker');
export const DT = 1 / 240;
const ROLL_DRAG = 0.42;
const SLIDE_DRAG = 2.35;

export function strike(ball, angle, speed, spin) {
  ball.vx=Math.cos(angle)*speed; ball.vy=Math.sin(angle)*speed;
  ball.rollX=ball.vx*spin.y*1.45; ball.rollY=ball.vy*spin.y*1.45;
  ball.side=speed*spin.x*1.4;
}
function advanceCloth(b) {
  b.rollX ??= b.vx; b.rollY ??= b.vy; b.side ??= 0;
  const sx=b.vx-b.rollX, sy=b.vy-b.rollY, slip=Math.hypot(sx,sy);
  if(slip>0.00001) {
    // For a solid sphere I=2mR²/5. Grip changes surface speed 2.5 times as fast as centre speed.
    const f=Math.min(1/3.5,SLIDE_DRAG*DT/slip);
    b.vx-=sx*f; b.vy-=sy*f; b.rollX+=2.5*sx*f; b.rollY+=2.5*sy*f;
  } else {
    const speed=Math.hypot(b.vx,b.vy);
    const f=speed>ROLL_DRAG*DT ? 1-ROLL_DRAG*DT/speed : 0;
    b.vx*=f; b.vy*=f; b.rollX=b.vx; b.rollY=b.vy;
  }
  b.side=Math.sign(b.side)*Math.max(0,Math.abs(b.side)-0.46*DT);
}

// Sweep the ball centre against cushion faces, their endpoints and the pocket falls.
// Physics and the shot guide both use the first obstruction on this ray.
export function tableContact(x,y,dx,dy,limit=Infinity) {
  let best=null, distance=limit;
  function take(t,nx,ny,pocket=null) {
    if(t>=-1e-8 && t<=distance){distance=Math.max(0,t);best={distance,nx,ny,pocket};}
  }
  for(const k of POCKETS) {
    const fx=k.x-x,fy=k.y-y,t=fx*dx+fy*dy,off=fx*dy-fy*dx;
    const rr=k.r-R*.30;
    if(t>0 && off*off<rr*rr) take(Math.max(0,t-Math.sqrt(rr*rr-off*off)),0,0,k);
  }
  for(const rail of rails) {
    const {ax,ay,bx,by,tx,ty,len,r}=rail;
    const fx=x-ax,fy=y-ay,normal=fx*(-ty)+fy*tx,approach=dx*(-ty)+dy*tx;
    if(len && normal*approach<0) {
      const sign=Math.sign(normal),t=Math.max(0,(sign*r-normal)/approach);
      const u=(fx+t*dx)*tx+(fy+t*dy)*ty;
      if(u>=0 && u<=len)take(t,-ty*sign,tx*sign);
    }
    for(let i=0;i<(len?2:1);i++){
      const cx=i?bx:ax,cy=i?by:ay,px=cx-x,py=cy-y,along=px*dx+py*dy,off=px*dy-py*dx;
      if(along<=0 || off*off>=r*r)continue;
      const t=Math.max(0,along-Math.sqrt(r*r-off*off));
      if(t>distance)continue;
      const nx=x+dx*t-cx,ny=y+dy*t-cy,n=Math.hypot(nx,ny);
      if(n && nx*dx+ny*dy<0)take(t,nx/n,ny/n);
    }
  }
  return best;
}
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
export function step(balls, events, rotate) {
  let moving=false;
  for (const b of balls) {
    if(b.in)continue;
    advanceCloth(b);
    const speed=Math.hypot(b.vx,b.vy);
    if(rotate) rotate(b,b.rollY*DT/R,b.side*DT/R,-b.rollX*DT/R);
    if(!speed)continue;
    moving=true;
    const dx=b.vx/speed,dy=b.vy/speed,travel=speed*DT;
    const hit=tableContact(b.x,b.y,dx,dy,travel);
    const distance=hit ? hit.distance : travel;
    b.x+=dx*distance; b.y+=dy*distance;
    if(!hit)continue;
    if(hit.pocket) {
      b.in=true; b.vx=b.vy=b.rollX=b.rollY=b.side=0;
      events.push({type:'pot',id:b.id,x:hit.pocket.x,y:hit.pocket.y});
      continue;
    }
    const {nx,ny}=hit, tx=ny,ty=-nx;
    const normalSpeed=-(b.vx*nx+b.vy*ny);
    const slip=b.side-b.vx*tx-b.vy*ty;
    const grip=Math.sign(slip)*Math.min(Math.abs(slip)/3.5,normalSpeed*.3);
    b.vx+=(1+CUSHION)*normalSpeed*nx+grip*tx;
    b.vy+=(1+CUSHION)*normalSpeed*ny+grip*ty;
    b.side-=2.5*grip;
    b.x+=nx*1e-7; b.y+=ny*1e-7;
    if(normalSpeed>.3)events.push({type:'cushion',speed:normalSpeed});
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

// Predict the cue direction once cloth friction has coupled translation and rotation again.
export function followDirection(dx,dy,nx,ny,distance,speed,top) {
  const b={}; strike(b,0,speed,{x:0,y:top});
  while(distance>0) {
    advanceCloth(b);
    if(b.vx<=0)return null;
    distance-=b.vx*DT;
  }
  const impulse=.97*b.vx*(dx*nx+dy*ny);
  const x=(5*b.vx+2*b.rollX)*dx-5*impulse*nx, y=(5*b.vx+2*b.rollX)*dy-5*impulse*ny;
  const len=Math.hypot(x,y);
  return len>.01?{x:x/len,y:y/len}:null;
}
