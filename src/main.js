import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { setupRaceRoom } from './room.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import './style.css';
import { R, POCKETS, POCKET_SPEC, setPocketMode, DT, MAX_SPEED, D_SPOT, rack, step, firstContact, tableContact, strike, CUSHION_WIDTH, followDirection, seeded } from './physics.js';
import { sfx, unlockAudio } from './sound.js';

// POT RUSH — prototype (06-Dec-2026, founder: no character; a proper 3D
// snooker / pool table, a cue you pull back for power, full aiming lines).
// Ghost Potting Race: you + 4 recorded runs on the same table; first to pot 5.
// Ghost runs are simulated here; the real ones will come from the server.

const GOAL = 5;
const FOUL_PENALTY = 3;
const SKILLS = { accuracy: 3, speed: 2, power: 3, spin: 1 };
const GHOSTS = [
  { name: 'Ravi', cap: '#FF7A45' }, { name: 'Meera', cap: '#2FD27A' },
  { name: 'Arjun', cap: '#3D8BFF' }, { name: 'Zoya', cap: '#FF4FA3' },
];
const FELT = { snooker: ['#1E8E4A', '#0E5A2C'], pool: ['#2672BE', '#123F75'] };

// ---------- renderer / scene ----------
const app = document.getElementById('app');
let renderer;
try { renderer = new THREE.WebGLRenderer({ antialias:true }); }
catch (error) {
  document.getElementById('loading').innerHTML='This table needs WebGL 2. Enable hardware acceleration in your browser and reload, or <a style="color:aquamarine" target="_top" href="/scouter/game/?weekly=1">play the weekly challenge</a>.';
  throw error;
}
document.getElementById('loading').remove();
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0D0A1C');
const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 50);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

let lampShadow = null;
// lighting: a long lamp over the table (three warm spots) + soft room light
scene.add(new THREE.HemisphereLight('#D8D0FF', '#1A1428', 0.55));
for (const z of [-0.7, 0, 0.7]) {
  const l = new THREE.SpotLight('#FFF1D6', 2.6, 6, Math.PI / 3.2, 0.7, 0.5);
  l.position.set(0, 2.4, z);
  l.target.position.set(0, 0, z);
  if (z === 0) { lampShadow = l; l.castShadow = true; l.shadow.mapSize.set(2048, 2048); l.shadow.bias = -0.0003; l.shadow.radius = 4; }
  scene.add(l, l.target);
}
const key = new THREE.DirectionalLight('#FFFFFF', 0.6);
key.position.set(1.2, 3, 1.5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -1.6; key.shadow.camera.right = 1.6; key.shadow.camera.top = 1.6; key.shadow.camera.bottom = -1.6;
scene.add(key);

// ---------- the club room (own design): carpet, panelled walls, dim and warm ----------
const carpetTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3A1220'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(214,160,70,.35)'; g.lineWidth = 3;
  for (const o of [0, 128]) { g.beginPath(); g.moveTo(o, 128); g.lineTo(o + 64, 64); g.lineTo(o + 128, 128); g.lineTo(o + 64, 192); g.closePath(); g.stroke(); }
  g.fillStyle = 'rgba(214,160,70,.4)';
  for (const [x, y] of [[64, 128], [192, 128], [0, 0], [128, 0], [256, 0], [0, 256], [128, 256], [256, 256]]) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); return t;
})();
const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.78;
floor.receiveShadow = true;
scene.add(floor);
const wallTex = (() => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#1C2A26'; g.fillRect(0, 0, 512, 512); // dark green wallpaper
  g.fillStyle = 'rgba(255,255,255,.04)'; for (let x = 0; x < 512; x += 32) g.fillRect(x, 0, 12, 300);
  const w = g.createLinearGradient(0, 300, 0, 512); w.addColorStop(0, '#4A1F0F'); w.addColorStop(1, '#2C1007');
  g.fillStyle = w; g.fillRect(0, 300, 512, 212); // wood panelling
  g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4;
  for (let x = 8; x < 512; x += 128) g.strokeRect(x, 330, 112, 160);
  g.fillStyle = '#7A4A1E'; g.fillRect(0, 296, 512, 10); // dado rail
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(6, 1); return t;
})();
const walls = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 3.2, 8, 1, true), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.9, side: THREE.BackSide }));
walls.position.y = -0.78 + 1.6;
walls.rotation.y = Math.PI / 8;
scene.add(walls);
// a few dim wall lamps for depth (emissive only, no extra lights = cheap)
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: '#FFC27A' }));
  lamp.position.set(Math.sin(a) * 3.85, 0.75, Math.cos(a) * 3.85);
  scene.add(lamp);
}

// ---------- textures ----------
function canvasTex(w, h, paint) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function noisy(g, w, h, amt) {
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * amt; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
}
const feltTex = (mode) => canvasTex(512, 1024, (g, w, h) => {
  const [hi, lo] = FELT[mode];
  const grd = g.createRadialGradient(w / 2, h / 2, 60, w / 2, h / 2, h * 0.6);
  grd.addColorStop(0, hi); grd.addColorStop(1, lo);
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  noisy(g, w, h, 4);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2;
  if (mode === 'snooker') {
    const by = h * 0.8;
    g.beginPath(); g.moveTo(0, by); g.lineTo(w, by); g.stroke();
    g.beginPath(); g.arc(w / 2, by, w * 0.16, 0, Math.PI); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.4)';
    for (const [x, y] of [[0.5, 0.5], [0.5, 0.25], [0.5, 0.09]]) { g.beginPath(); g.arc(w * x, h * y, 3, 0, Math.PI * 2); g.fill(); }
  } else {
    g.beginPath(); g.moveTo(0, h * 0.75); g.lineTo(w, h * 0.75); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.4)';
    g.beginPath(); g.arc(w / 2, h * 0.25, 4, 0, Math.PI * 2); g.fill();
  }
});
const woodTex = canvasTex(1024, 256, (g, w, h) => {
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, '#3E160A'); grd.addColorStop(0.5, '#5A2412'); grd.addColorStop(1, '#341207');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = `rgba(${30 + Math.random() * 40},${10 + Math.random() * 12},4,${0.12 + Math.random() * 0.25})`;
    g.lineWidth = 0.6 + Math.random() * 2.2;
    g.beginPath();
    const y = Math.random() * h;
    g.moveTo(0, y);
    for (let x = 0; x <= w; x += 24) g.lineTo(x, y + Math.sin(x * 0.012 + i) * 6);
    g.stroke();
  }
  noisy(g, w, h, 8);
});
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;

function poolBallTex(n, colour, stripe) {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = stripe ? '#F7F3EA' : colour; g.fillRect(0, 0, w, h);
    if (stripe) { g.fillStyle = colour; g.fillRect(0, h * 0.3, w, h * 0.4); }
    for (const u of [0.25, 0.75]) {
      g.fillStyle = '#F7F3EA';
      g.beginPath(); g.ellipse(w * u, h / 2, w * 0.055, h * 0.1, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#111'; g.font = `bold ${h * 0.12}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(n), w * u, h / 2 + 1);
    }
  });
}

// ---------- table (its own group; turned sideways on wide screens) ----------
const table = new THREE.Group();
scene.add(table);
const W2 = (x, y) => new THREE.Vector3(x - 0.5, 0, y - 1);
const CW = CUSHION_WIDTH;
const RW = 0.11;
const feltMat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
const cushionMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
const woodMat = new THREE.MeshPhysicalMaterial({ map: woodTex, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.45 });

function slab(points, h, mat, y0 = 0, parent = table) {
  const sh = new THREE.Shape(points.map(([x, y]) => { const p = W2(x, y); return new THREE.Vector2(p.x, -p.z); }));
  const geo = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 2 });
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y0;
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
// Outline of the cloth (rectangle minus the pocket circles) or of the rail's
// inner edge (rectangle plus the pocket circles), traced by rays from the table
// centre, so the pockets are real holes through the cloth and the wood.
function traceOutline(circles, mode, n = 1440) {
  const cx = 0.5, cy = 1, x0 = -CW, x1 = 1 + CW, y0 = -CW, y1 = 2 + CW;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let t = Infinity;
    if (dx > 1e-9) t = Math.min(t, (x1 - cx) / dx); if (dx < -1e-9) t = Math.min(t, (x0 - cx) / dx);
    if (dy > 1e-9) t = Math.min(t, (y1 - cy) / dy); if (dy < -1e-9) t = Math.min(t, (y0 - cy) / dy);
    for (const c of circles) {
      const fx = c.x - cx, fy = c.y - cy, tc = fx * dx + fy * dy, d2 = fx * fx + fy * fy - tc * tc;
      if (tc <= 0 || d2 >= c.r * c.r) continue;
      const h = Math.sqrt(c.r * c.r - d2);
      if (mode === 'cut') t = Math.min(t, tc - h); else t = Math.max(t, tc + h);
    }
    const p = W2(cx + dx * t, cy + dy * t);
    out.push(new THREE.Vector2(p.x, -p.z));
  }
  return out;
}
function buildBed(parent) {
  const felt = new THREE.Mesh(new THREE.ExtrudeGeometry(new THREE.Shape(traceOutline(POCKETS, 'cut')), { depth: 0.06, bevelEnabled: false }), feltMat);
  felt.rotation.x = -Math.PI / 2;
  felt.position.y = -0.06;
  felt.receiveShadow = true;
  parent.add(felt);
  const o = { x0: -CW - RW, x1: 1 + CW + RW, y0: -CW - RW, y1: 2 + CW + RW };
  const r = 0.07;
  const P = (x, y) => { const q = W2(x, y); return [q.x, -q.z]; };
  const sh = new THREE.Shape();
  sh.moveTo(...P(o.x0 + r, o.y0));
  const pts = [[o.x1 - r, o.y0], [o.x1, o.y0, o.x1, o.y0 + r], [o.x1, o.y1 - r], [o.x1, o.y1, o.x1 - r, o.y1], [o.x0 + r, o.y1], [o.x0, o.y1, o.x0, o.y1 - r], [o.x0, o.y0 + r], [o.x0, o.y0, o.x0 + r, o.y0]];
  for (const q of pts) {
    if (q.length === 2) sh.lineTo(...P(q[0], q[1]));
    else sh.quadraticCurveTo(...P(q[0], q[1]), ...P(q[2], q[3]));
  }
  sh.holes.push(new THREE.Path(traceOutline(POCKETS.map((k) => ({ ...k, r: k.r * 1.04 })), 'join').reverse()));
  const rail = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.08, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 4 }), woodMat);
  rail.rotation.x = -Math.PI / 2;
  rail.position.y = -0.042;
  rail.castShadow = true; rail.receiveShadow = true;
  parent.add(rail);
}
const apron = new THREE.Mesh(new THREE.BoxGeometry(1 + 2 * (CW + RW) - 0.04, 0.2, 2 + 2 * (CW + RW) - 0.04), woodMat);
apron.position.y = -0.155;
apron.castShadow = true;
table.add(apron);
// turned (lathe) legs like a classic club table
const legProfile = [[0, 0], [0.06, 0], [0.065, 0.03], [0.045, 0.06], [0.04, 0.12], [0.055, 0.2], [0.06, 0.26], [0.045, 0.32], [0.038, 0.42], [0.05, 0.5], [0.062, 0.53], [0.062, 0.56], [0, 0.56]]
  .map(([r, y]) => new THREE.Vector2(r, y));
const legGeo = new THREE.LatheGeometry(legProfile, 24);
for (const sx of [-0.52, 0.52]) for (const sz of [-1.02, 0, 1.02]) {
  const leg = new THREE.Mesh(legGeo, woodMat);
  leg.position.set(sx, -0.78, sz);
  leg.castShadow = true;
  table.add(leg);
}
let canopyRef = null;
// lamp canopy hanging over the table (own design): dark green shade, warm glowing underside
{
  const shadeMat = new THREE.MeshStandardMaterial({ color: '#173A2A', roughness: 0.5, metalness: 0.3 });
  const brass = new THREE.MeshStandardMaterial({ color: '#B8893A', roughness: 0.35, metalness: 0.8 });
  const canopy = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 1.7), shadeMat);
  canopy.add(body);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 1.64), new THREE.MeshBasicMaterial({ color: '#FFE9C4' }));
  glow.rotation.x = Math.PI / 2; glow.position.y = -0.036;
  canopy.add(glow);
  for (const z of [-0.84, 0.84]) {
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.012, 0.02), brass); trim.position.set(0, -0.03, z); canopy.add(trim);
  }
  for (const z of [-0.6, 0.6]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.6, 6), brass); rod.position.set(0, 0.83, z); canopy.add(rod);
  }
  canopy.position.y = 1.05;
  table.add(canopy);
  canopyRef = canopy;
}
const leather = new THREE.MeshPhysicalMaterial({ color: '#1A120C', roughness: 0.45, clearcoat: 0.5 });
const linerMat = new THREE.MeshStandardMaterial({ color: '#0D0906', roughness: 0.7, side: THREE.DoubleSide });
const netMat = new THREE.MeshStandardMaterial({ color: '#0B0806', roughness: 1 });
const brassMat = new THREE.MeshStandardMaterial({ color: '#C9A14A', roughness: 0.3, metalness: 0.9 });
const chromeMat = new THREE.MeshStandardMaterial({ color: '#B8BEC8', roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide });
// cushions + pockets depend on the game: snooker = tight pockets, rounded jaws,
// brass-rimmed leather cups; pool = wider pockets, straight angled jaws, chrome caps.
let pocketSet = null;
function buildPockets(mode) {
  if (pocketSet) table.remove(pocketSet);
  pocketSet = new THREE.Group();
  table.add(pocketSet);
  setPocketMode(mode);
  buildBed(pocketSet);
  const k = POCKET_SPEC[mode];
  const { jawC, jawM, J } = k;
  const noses = [];
  for (const side of [-1, 1]) {
    const xi = side < 0 ? 0 : 1, xo = side < 0 ? -CW : 1 + CW;
    slab([[xi, jawC + J], [xo, jawC], [xo, 1 - jawM], [xi, 1 - jawM - J * 0.6]], 0.04, cushionMat, -0.004, pocketSet);
    slab([[xi, 1 + jawM + J * 0.6], [xo, 1 + jawM], [xo, 2 - jawC], [xi, 2 - jawC - J]], 0.04, cushionMat, -0.004, pocketSet);
    noses.push([xi, jawC + J], [xi, 1 - jawM - J * 0.6], [xi, 1 + jawM + J * 0.6], [xi, 2 - jawC - J]);
  }
  for (const end of [0, 2]) {
    const yi = end, yo = end === 0 ? -CW : 2 + CW;
    slab([[jawC + J, yi], [jawC, yo], [1 - jawC, yo], [1 - jawC - J, yi]], 0.04, cushionMat, -0.004, pocketSet);
    noses.push([jawC + J, yi], [1 - jawC - J, yi]);
  }
  if (k.round) {
    // snooker: the cushion curves round into the pocket (rounded fall)
    for (const [x, y] of noses) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.044, 20), cushionMat);
      const p = W2(x, y);
      c.position.set(p.x, 0.018, p.z);
      c.castShadow = true;
      pocketSet.add(c);
    }
  }
  for (const pk of POCKETS) {
    const p = W2(pk.x, pk.y);
    // a real pocket: leather liner going down into the table, dark net at the bottom
    const liner = new THREE.Mesh(new THREE.CylinderGeometry(pk.r * 0.99, pk.r * 0.8, 0.058, 40, 1, true), linerMat);
    liner.position.set(p.x, -0.029, p.z);
    liner.receiveShadow = true;
    const net = new THREE.Mesh(new THREE.CircleGeometry(pk.r * 0.84, 40), netMat);
    net.rotation.x = -Math.PI / 2;
    net.position.set(p.x, -0.056, p.z);
    pocketSet.add(liner, net);
  }
}
const pearl = new THREE.MeshPhysicalMaterial({ color: '#BDB2A2', roughness: 0.5, clearcoat: 0.3, envMapIntensity: 0.4 });
const railMid = CW + RW / 2;
const diamond = (x, y) => {
  const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.011), pearl);
  d.scale.y = 0.25;
  const p = W2(x, y);
  d.position.set(p.x, 0.052, p.z);
  table.add(d);
};
for (let i = 1; i < 8; i++) if (i !== 4) { diamond(-railMid, i * 0.25); diamond(1 + railMid, i * 0.25); }
for (let i = 1; i < 4; i++) { diamond(i * 0.25, -railMid); diamond(i * 0.25, 2 + railMid); }

// ---------- state ----------
const S = {
  phase: 'home', mode: 'snooker', seed: '',
  aim: -Math.PI / 2, power: 0, pulling: false,
  lens: 1, lensOn: false,
  pots: 0, streak: 0, penalty: 0,
  start: 0, elapsed: 0, finishTime: null,
  ghosts: [], shake: 0, acc: 0, wobbleT: 0, strikeT: -1, lastPower: 0,
  spin: { x: 0, y: 0 }, // cue-ball contact point: x = side, y = top(+)/back(-)
  cameraHeight: 0,
  view: 'cue', // 'cue' = 3D view from behind the cue ball; 'top' = whole table
};

// ---------- balls ----------
let balls = [];
let ballMeshes = [];
const ballGeo = new THREE.SphereGeometry(R, 40, 28);
const cueTexture = canvasTex(512,256,(g,w,h)=>{
  g.fillStyle='#f7f5ee'; g.fillRect(0,0,w,h);
  g.fillStyle='#9d3834';
  for(const [u,v] of [[.12,.32],[.45,.32],[.78,.32],[.28,.68],[.61,.68],[.94,.68]]){
    g.beginPath();g.ellipse(u*w,v*h,4,3,0,0,2*Math.PI);g.fill();
  }
});
function ballMaterial(b) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.2 });
  if (b.id === 'cue') m.map=cueTexture;
  else if (b.number) m.map = poolBallTex(b.number, b.colour, b.stripe);
  else m.color = new THREE.Color(b.colour);
  return m;
}
function buildBalls(seed) {
  ballMeshes.forEach((m) => table.remove(m));
  balls = rack(seed, S.mode);
  ballMeshes = balls.map((b,index) => {
    b.meshIndex=index;
    const m = new THREE.Mesh(ballGeo, ballMaterial(b));
    m.castShadow = true;
    m.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    table.add(m);
    return m;
  });
  syncBalls(0);
}
const _axis = new THREE.Vector3();
const rollRotation = new THREE.Quaternion();
function rotateBall(ball, x, y, z) {
  const angle = Math.hypot(x,y,z);
  if (!angle) return;
  _axis.set(x/angle,y/angle,z/angle);
  ballMeshes[ball.meshIndex].quaternion.premultiply(rollRotation.setFromAxisAngle(_axis,angle));
}
function syncBalls(dt) {
  balls.forEach((b, i) => {
    const m = ballMeshes[i];
    if (b.in) {
      // roll into the pocket mouth and drop down the liner
      const u = m.userData;
      if (m.visible && u.pk) {
        const q = W2(u.pk.x, u.pk.y);
        const k = 1 - Math.exp(-dt * 10);
        m.position.x += (q.x - m.position.x) * k;
        m.position.z += (q.z - m.position.z) * k;
        u.vy = (u.vy || 0) - 2.5 * dt;
        m.position.y = Math.max(-0.056 + R, m.position.y + u.vy * dt);
        u.t = (u.t || 0) + dt;
        if (u.t > 1.4) m.visible = false;
      } else if (m.visible && !u.pk) m.visible = false;
      return;
    }
    m.userData.pk = null; m.userData.t = 0; m.userData.vy = 0;
    m.visible = true;
    const p = W2(b.x, b.y);
    m.position.set(p.x, R, p.z);

  });
}

// ---------- cue ----------
const cueStick = new THREE.Group();
{
  const mk = (r1, r2, len, z, mat) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 24), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = z;
    m.castShadow = true;
    cueStick.add(m);
  };
  const maple = new THREE.MeshPhysicalMaterial({ color: '#B98A55', roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.4, envMapIntensity: 0.5 });
  const ebony = new THREE.MeshPhysicalMaterial({ color: '#1E120B', roughness: 0.18, clearcoat: 1 });
  const brass = new THREE.MeshStandardMaterial({ color: '#D9B25A', roughness: 0.25, metalness: 0.9 });
  mk(0.0058, 0.0058, 0.012, -0.006, new THREE.MeshStandardMaterial({ color: '#3D6BD8', roughness: 0.8 }));
  mk(0.006, 0.006, 0.02, -0.022, new THREE.MeshStandardMaterial({ color: '#CFCBC2', roughness: 0.5 }));
  mk(0.0062, 0.0105, 0.66, -0.362, maple);
  mk(0.0106, 0.0108, 0.012, -0.698, brass);
  mk(0.0108, 0.0128, 0.38, -0.894, ebony);
  mk(0.0129, 0.0129, 0.012, -1.09, brass);
}
table.add(cueStick);

// Pitch the shaft about the spin-selected contact point. Test its full length,
// including the space it sweeps through on the backswing.
function clearancePitch(cue, dx, dz, side, height) {
  const cx=cue.x-dz*side, cz=cue.y+dx*side;
  const start=Math.sqrt(R*R-side*side-height*height);
  const end=start+1.12+.232, margin=.015;
  function clears(angle) {
    const c=Math.cos(angle), h=Math.sin(angle);
    const x=cx+dx*height*h, z=cz+dz*height*h, y=R+height*c;
    for(const b of balls) {
      if(b===cue || b.in) continue;
      const along=(x-b.x)*dx*c+(z-b.y)*dz*c+(R-y)*h;
      const t=THREE.MathUtils.clamp(along,start,end);
      if(Math.hypot(x-dx*c*t-b.x,z-dz*c*t-b.y,y+h*t-R)<R+margin)return false;
    }
    // The rail is highest at its timber rim. Use that height across the full rail.
    const border=Math.min(dx>0?x/dx:dx<0?(x-1)/dx:Infinity,
                          dz>0?z/dz:dz<0?(z-2)/dz:Infinity);
    const railT=Math.max(start,(border-margin)/c);
    return railT>end || y+h*railT>=.057+margin;
  }
  let low=.07,high=1.45;
  if(clears(low)) return low;
  for(let i=0;i<9;i++){const mid=(low+high)/2;if(clears(mid))high=mid;else low=mid;}
  return high;
}


// ---------- aiming lines ----------
function guide(color, linewidth, dashed = false) {
  const geometry = new LineGeometry();
  geometry.setPositions([0, 0, 0, 0, 0, 1]);
  const material = new LineMaterial({color, linewidth, dashed, dashSize:0.02, gapSize:0.015,
    transparent:true, opacity:dashed ? 0.7 : 0.94, depthWrite:false, toneMapped:false});
  const line = new Line2(geometry, material);
  // The endpoints change with every aim adjustment. The initial segment's bounds are obsolete.
  line.frustumCulled = false;
  line.visible = false;
  table.add(line);
  return line;
}
const aimLine = guide('#ffffff', 2.1);
const objLine = guide('#68ffdb', 3);
// At cue height the target ball can hide the entire last inch of its own guide.
objLine.material.depthTest = false;
objLine.renderOrder = 3;
const cueAfter = guide('#ffffff', 1.6, true);
function aimRing(inner, outer, color) {
  const material = new THREE.MeshBasicMaterial({color, side:THREE.DoubleSide, transparent:true,
    opacity:0.94, depthTest:false, depthWrite:false, toneMapped:false});
  const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48), material);
  ring.rotation.x = -Math.PI/2;
  ring.visible = false;
  ring.renderOrder = 2;
  table.add(ring);
  return ring;
}
const pocketHalo = aimRing(0.94, 1.08, '#68ffdb');
const ghostRing = aimRing(R * 0.90, R * 1.05, '#ffffff');
function setLine(line, points) {
  const [a,b] = points;
  const start = line.geometry.attributes.instanceStart;
  const end = line.geometry.attributes.instanceEnd;
  start.setXYZ(0,a[0]-0.5,R,a[1]-1);
  end.setXYZ(0,b[0]-0.5,R,b[1]-1);
  start.data.needsUpdate = true; // Start and end share one interleaved buffer.
  if (line.material.dashed) line.computeLineDistances();
  line.visible = Math.hypot(b[0]-a[0], b[1]-a[1]) > 0.0001;
}

function guideEnd(ball, dx, dy, blocker = Infinity) {
  const hit=tableContact(ball.x,ball.y,dx,dy,blocker);
  if(!hit)return {length:Number.isFinite(blocker)?blocker:0,pocket:null};
  const pocket=hit.pocket;
  return {length:pocket ? (pocket.x-ball.x)*dx+(pocket.y-ball.y)*dy : hit.distance, pocket};
}
function highlightPocket(pocket) {
  if (!pocket) return;
  const pos = W2(pocket.x,pocket.y);
  pocketHalo.position.set(pos.x,0.043,pos.z);
  pocketHalo.scale.setScalar(pocket.r);
  pocketHalo.visible = true;
}

// ---------- particles ----------
const particles = [];
const partGeo = new THREE.SphereGeometry(0.007, 6, 5);
function burst(x, y, colour, n = 26) {
  const p = W2(x, y);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: i % 3 ? colour : '#3DF5E0', transparent: true }));
    m.position.set(p.x, 0.03, p.z);
    const a = Math.random() * Math.PI * 2, s = 0.3 + Math.random() * 0.8;
    m.userData = { vx: Math.cos(a) * s, vy: 0.7 + Math.random(), vz: Math.sin(a) * s, life: 0.6 + Math.random() * 0.4 };
    table.add(m);
    particles.push(m);
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const m = particles[i], u = m.userData;
    u.life -= dt; u.vy -= 3.5 * dt;
    m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt;
    m.material.opacity = Math.max(0, u.life / 0.8);
    if (u.life <= 0) { table.remove(m); m.material.dispose(); particles.splice(i, 1); }
  }
}

function applyMode() {
  buildPockets(S.mode);
  feltMat.map = feltTex(S.mode);
  feltMat.needsUpdate = true;
  cushionMat.color = new THREE.Color(FELT[S.mode][1]);
}
function makeGhosts(seed) {
  const rnd = seeded('ghost-' + seed);
  return GHOSTS.map((g, i) => {
    const times = [];
    let t = 0;
    const pace = 0.75 + i * 0.12 + rnd() * 0.25;
    for (let k = 0; k < GOAL; k++) { t += (7 + rnd() * 9) * pace; times.push(t); }
    return { ...g, times, done: times[GOAL - 1] };
  });
}

// ---------- UI ----------
const ui = document.getElementById('ui');
ui.innerHTML = `
  <div class="screen home" id="home">
    <div><div class="logo"><span>POT</span><span>RUSH</span></div><p class="by">by Scouter</p></div>
    <div class="bottom">
      <div class="modes" role="radiogroup" aria-label="Table">
        <button class="mode on" data-mode="snooker" role="radio" aria-checked="true">SNOOKER</button>
        <button class="mode" data-mode="pool" role="radio" aria-checked="false">POOL</button>
      </div>
      <div class="skills" id="skills" hidden></div>
      <div class="homebtns">
        <button class="big go" id="btnGhost">GHOST RACE</button>
        <button class="big soon" id="btnLive">LIVE RACE</button>
      </div>
      <p class="hint">Pot five balls against the clock. Race four ghosts or invite a friend.</p>
      <a class="weekly" target="_top" href="/scouter/game/?weekly=1">🏆 WEEKLY CHALLENGE · win goodies</a>
    </div>
  </div>
  <dialog id="raceRoom">
    <h2>Live race</h2><p id="roomStatus" role="status"></p>
    <button id="createInvite">Create invite</button>
    <label>Received code<textarea id="incoming" rows="2" spellcheck="false"></textarea></label>
    <button id="joinInvite">Reply to invite</button> <button id="connectReply">Connect with reply</button>
    <label>Your code<textarea readonly id="outgoing" rows="2"></textarea></label>
    <button id="copyCode">Copy code</button> <button id="cancelRoom">Back</button>
  </dialog>
  <div class="hud" id="hud" hidden>
    <div class="track" id="track"></div>
    <div class="timer" id="timer">0.0s</div>
  </div>
  <div class="powerbar" id="powerbar" hidden>
    <span class="plabel">PULL</span>
    <div class="pwell" id="pwell" role="slider" aria-label="Power: drag down to pull the cue back, release to shoot" aria-valuemin="0" aria-valuemax="100"><div class="pfill" id="pfill"></div><div class="pcue" id="pcue"></div></div>
    <b class="pval" id="pval">0%</b>
  </div>
  <div class="side" id="side" hidden>
    <div class="spinball" id="spinball" tabindex="0" role="group" aria-label="Spin: drag the red dot. Top = follow, bottom = screw back, sides = side spin"><i id="spindot"></i></div><output id="spinReadout" aria-live="polite">Center</output>
    <button class="lens view" id="btnView" aria-label="Switch camera">TABLE<br>VIEW</button>
    <label class="camera-height">View height<input type="range" id="cameraHeight" min="0" max="100" value="0"></label>
    <button class="lens" id="btnLens" title="Show cue-ball path after impact">LENS <b id="lensN">1</b></button>
    <div class="fine" id="fine" aria-label="Fine aim: drag up or down"></div>
  </div>
  <div class="speed" id="speed" hidden></div>
  <div class="howto" id="howto" hidden>
    Drag to aim · Pull the cue to shoot · Raise View height to see over the table
  </div>
  <div class="pop" id="pop"></div>
  <div class="count" id="count"></div>
  <div class="screen podium" id="podium" hidden></div>
  <div id="confetti"></div>
`;
const $ = (id) => document.getElementById(id);
$('skills').innerHTML = [
  ['Potting accuracy', SKILLS.accuracy], ['Potting speed', SKILLS.speed], ['Power control', SKILLS.power], ['Spin control', SKILLS.spin],
].map(([n, v]) => `<div class="skill"><span>${n}</span><i>${'<em></em>'.repeat(v)}${'<u></u>'.repeat(10 - v)}</i><b>Lv ${v}</b></div>`).join('');
document.querySelectorAll('.mode').forEach((b) => {
  b.onclick = () => {
    S.mode = b.dataset.mode;
    document.querySelectorAll('.mode').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); });
    applyMode();
    buildBalls('home');
  };
});

function buildTrack() {
  const rows = [{ name: 'You', cap: '#3DF5E0', you: true }, ...(S.live ? [{name:'Opponent',cap:'#ffae64'}] : S.ghosts)];
  $('track').innerHTML = rows.map((r, i) => `
    <div class="lane${r.you ? ' you' : ''}">
      <span class="nm">${r.name}${r.you || S.live ? '' : ' <small>GHOST</small>'}</span>
      <div class="rail"><div class="runner" id="run${i}" style="--c:${r.cap}"><i></i></div><div class="flag">🏁</div></div>
      <b id="pc${i}">0/${GOAL}</b>
    </div>`).join('');
}
function updateTrack() {
  const t = S.elapsed;
  const lane = (i, n) => {
    $('run' + i).style.left = `calc(${(n / GOAL) * 100}% - ${(n / GOAL) * 18}px)`;
    $('pc' + i).textContent = `${n}/${GOAL}`;
  };
  lane(0, S.pots);
  if(S.live) lane(1, S.opponentPots);
  S.ghosts.forEach((g, i) => {
    const n = g.times.filter((x) => x <= t).length;
    if (n > (g.shown || 0)) { popSmall(`${g.name} potted! ${n}/${GOAL}`, g.cap); g.shown = n; }
    lane(i + 1, n);
  });
  $('timer').textContent = t.toFixed(1) + 's';
}
let popTimer;
function pop(text, cls = '') {
  const p = $('pop');
  p.className = 'pop show ' + cls;
  p.textContent = text;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => { p.className = 'pop'; }, 1100);
}
function popSmall(text, colour) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.setProperty('--c', colour);
  el.textContent = text;
  ui.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

// ---------- flow ----------
function startRace(match = null) {
  unlockAudio();
  S.live = Boolean(match); S.opponentPots=0; S.opponentTime=null; S.disconnected=false;
  if (match) { S.mode=match.mode; applyMode(); }
  S.seed = match?.seed || 'demo-' + Math.floor(Date.now() / 60000);
  S.spin={x:0,y:0}; setSpinUI();
  buildBalls(S.seed);
  S.ghosts = S.live ? [] : makeGhosts(S.seed + S.mode);
  Object.assign(S, { pots: 0, streak: 0, penalty: 0, lens: 1, lensOn: false, finishTime: null, elapsed: 0, power: 0, strikeT: -1 });
  setPowerUI(0);
  $('lensN').textContent = S.lens;
  $('btnLens').classList.remove('on');
  $('home').hidden = true;
  $('podium').hidden = true;
  $('hud').hidden = false;
  $('powerbar').hidden = false;
  $('side').hidden = false;
  buildTrack();
  updateTrack();
  S.aim = Math.atan2(balls[1].y - balls[0].y, balls[1].x - balls[0].x);
  document.body.classList.add('racing'); resize();
  S.phase = 'countdown';
  let n = 3;
  const c = $('count');
  const tick = () => {
    c.textContent = n > 0 ? String(n) : 'GO!';
    c.className = 'count show';
    sfx(n > 0 ? 'beep' : 'go');
    setTimeout(() => { c.className = 'count'; }, 650);
    if (n === 0) { S.phase = 'aim'; S.start = performance.now(); showHint(); return; }
    n--;
    setTimeout(tick, 800);
  };
  tick();
}
function shoot() {
  if (S.phase !== 'aim' || S.power < 0.03) return;
  unlockAudio();
  const cue = balls[0];
  const sp = S.power * MAX_SPEED;
  const a = S.aim;
  strike(cue,a,sp,S.spin);
  sfx('strike', S.power);
  if (S.lensOn) { S.lens -= 1; S.lensOn = false; $('lensN').textContent = S.lens; $('btnLens').classList.remove('on'); }
  const sEl = $('speed');
  sEl.hidden = false;
  sEl.textContent = `${Math.round(sp * 9.6)} km/h`;
  setTimeout(() => { sEl.hidden = true; }, 1200);
  S.strikeT = 0;
  S.lastPower = S.power;
  S.phase = 'rolling';
  S.shotPots = 0;
  S.shotFoul = false;
  if (S.power > 0.75) S.shake = 0.2;
}
function endShot() {
  S.phase = 'settle';
  S.spin = { x: 0, y: 0 };
  setSpinUI();
  S.power = 0;
  setPowerUI(0);
  if (S.shotFoul) {
    S.penalty += FOUL_PENALTY;
    S.streak = 0;
    pop(`FOUL +${FOUL_PENALTY}s`, 'bad');
    Object.assign(balls[0], { in: false, x: D_SPOT.x, y: D_SPOT.y, vx: 0, vy: 0 });
    ballMeshes[0].visible = true;
  } else if (S.shotPots === 0) {
    S.streak = 0;
    pop('MISS', 'miss');
  }
  if (S.pots >= GOAL) return finish();
  if (balls.slice(1).every((b) => b.in)) buildBalls(S.seed + '-r' + S.pots);
  const wait = 900 - SKILLS.speed * 50;
  setTimeout(() => { if (S.phase === 'settle') S.phase = 'aim'; }, wait);
}
function finish() {
  S.phase = 'finished';
  S.finishTime = (performance.now()-S.start)/1000 + S.penalty;
  S.elapsed = S.finishTime;
  updateTrack();
  if (S.live) {room.report(S.pots,S.finishTime); showLiveResult(); return;}
  const rows = [{ name: 'You', time: S.finishTime, cap: '#3DF5E0', you: true }, ...S.ghosts.map((g) => ({ name: g.name, time: g.done, cap: g.cap }))]
    .sort((a, b) => a.time - b.time);
  const place = rows.findIndex((r) => r.you) + 1;
  const ord = ['1ST', '2ND', '3RD', '4TH', '5TH'][place - 1];
  sfx(place <= 3 ? 'win' : 'lose');
  if (place <= 3) confetti();
  const points = [30, 20, 12, 6, 3][place - 1];
  setTimeout(() => {
    $('powerbar').hidden = true;
    $('side').hidden = true;
    const pod = $('podium');
    pod.hidden = false;
    pod.innerHTML = `
      <div class="place p${place}">${ord}</div>
      <p class="ptime">You potted ${GOAL} in <b>${S.finishTime.toFixed(1)}s</b>${S.penalty ? ` (incl. ${S.penalty}s fouls)` : ''}</p>
      <div class="stands">${[1, 0, 2].map((i) => rows[i] ? `
        <div class="stand s${i + 1}${rows[i].you ? ' you' : ''}">
          <span class="chip" style="--c:${rows[i].cap}">${rows[i].name}</span><small>${rows[i].time.toFixed(1)}s</small>
          <div class="block">${i + 1}</div>
        </div>` : '').join('')}</div>
      <ol class="rest">${rows.slice(3).map((r, k) => `<li class="${r.you ? 'you' : ''}"><b>${k + 4}</b> ${r.name} <small>${r.time.toFixed(1)}s</small></li>`).join('')}</ol>
      <div class="reward">+${points} skill points <small>spend them on any skill</small></div>
      <div class="homebtns"><button class="big go" id="again">RACE AGAIN</button><button class="big soon" id="home2">HOME</button></div>`;
    $('again').onclick = () => startRace();
    $('home2').onclick = goHome;
  }, 1200);
}
function goHome() {
  document.body.classList.remove('racing'); resize();
  S.phase = 'home';
  ['podium', 'hud', 'powerbar', 'side'].forEach((id) => { $(id).hidden = true; });
  $('home').hidden = false;
  buildBalls('home');
}
function confetti() {
  const box = $('confetti');
  const cols = ['#3DF5E0', '#7B5CF0', '#FFD23F', '#FF4FA3', '#2FD27A'];
  for (let i = 0; i < 90; i++) {
    const c = document.createElement('i');
    c.style.left = Math.random() * 100 + '%';
    c.style.background = cols[i % cols.length];
    c.style.animationDelay = Math.random() * 0.6 + 's';
    c.style.animationDuration = 1.6 + Math.random() * 1.4 + 's';
    box.appendChild(c);
    setTimeout(() => c.remove(), 3600);
  }
}

// ---------- input: aim on the table, pull the cue on the power bar ----------
const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
const hitP = new THREE.Vector3();
function aimFromPointer(e) {
  if (S.phase !== 'aim' && S.phase !== 'countdown') return;
  const r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(v, camera);
  if (!ray.ray.intersectPlane(plane, hitP)) return;
  const local = table.worldToLocal(hitP.clone());
  const cue = balls[0];
  S.aim = Math.atan2(local.z + 1 - cue.y, local.x + 0.5 - cue.x);
}
// Touch controls:
//  - press on the CUE STICK and drag it back (down the screen) = pull; let go = shoot
//  - press anywhere else and drag left/right = turn the cue (cue view);
//    in table view, tap/drag where you want to aim
let swipeX = null;
let stickPull = null; // { y0, dirX, dirY } screen direction of "back" along the stick
const _v = new THREE.Vector3();
function stickPoint(z) {
  _v.set(0,0,z);
  cueStick.localToWorld(_v);
  _v.project(camera);
  const r=renderer.domElement.getBoundingClientRect();
  return {x:r.left+(_v.x+1)*r.width/2,y:r.top+(1-_v.y)*r.height/2};
}
function onStick(e) {
  if (S.phase !== 'aim' || balls[0].in) return null;
  const p0=stickPoint(0), p1=stickPoint(-.5);
  let dx = p1.x - p0.x, dy = p1.y - p0.y;
  const L = Math.hypot(dx, dy) || 1;
  dx /= L; dy /= L;
  const ex = e.clientX - p0.x, ey = e.clientY - p0.y;
  const along = ex * dx + ey * dy, across = Math.abs(ex * -dy + ey * dx);
  if (along > 8 && along < Math.max(L * 1.6, 260) && across < 46) return { x0: e.clientX, y0: e.clientY, dx, dy, len: Math.max(160, Math.min(320, L)) };
  return null;
}
renderer.domElement.addEventListener('pointerdown', (e) => {
  renderer.domElement.setPointerCapture(e.pointerId);
  unlockAudio();
  stickPull = onStick(e);
  if (stickPull) { S.pulling = true; hideHint(); return; }
  if (S.view === 'cue') swipeX = e.clientX; else aimFromPointer(e);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  if (stickPull) {
    const d = (e.clientX - stickPull.x0) * stickPull.dx + (e.clientY - stickPull.y0) * stickPull.dy;
    const steps = 20 + SKILLS.power * 8;
    S.power = Math.round(Math.max(0, Math.min(1, d / stickPull.len)) * steps) / steps;
    setPowerUI(S.power);
    return;
  }
  if (S.view === 'cue') {
    if (swipeX === null || (S.phase !== 'aim' && S.phase !== 'countdown')) return;
    S.aim += (e.clientX - swipeX) * 0.0035;
    swipeX = e.clientX;
    hideHint();
  } else aimFromPointer(e);
});
const endStick = () => {
  swipeX = null;
  if (!stickPull) return;
  stickPull = null;
  S.pulling = false;
  if (S.power >= 0.03) shoot(); else { S.power = 0; setPowerUI(0); }
};
renderer.domElement.addEventListener('pointerup', endStick);
renderer.domElement.addEventListener('pointercancel', () => { stickPull = null; swipeX = null; S.pulling = false; S.power = 0; setPowerUI(0); });
let hintShown = 0;
function showHint() {
  if (hintShown >= 2) return;
  hintShown += 1;
  $('howto').hidden = false;
}
function hideHint() { $('howto').hidden = true; }

function setPowerUI(p) {
  $('pfill').style.height = `${p * 100}%`;
  $('pcue').style.top = `${p * 100}%`;
  $('pval').textContent = `${Math.round(p * 100)}%`;
  $('pwell').setAttribute('aria-valuenow', String(Math.round(p * 100)));
}
const well = $('pwell');
let pullStart = 0;
well.addEventListener('pointerdown', (e) => {
  if (S.phase !== 'aim') return;
  unlockAudio();
  well.setPointerCapture(e.pointerId);
  S.pulling = true;
  pullStart = e.clientY;
});
well.addEventListener('pointermove', (e) => {
  if (!S.pulling) return;
  const h = well.getBoundingClientRect().height;
  const steps = 20 + SKILLS.power * 8; // power-control skill: finer steps
  S.power = Math.round(Math.max(0, Math.min(1, (e.clientY - pullStart) / h)) * steps) / steps;
  setPowerUI(S.power);
});
const release = () => {
  if (!S.pulling) return;
  S.pulling = false;
  if (S.power >= 0.03) shoot(); else { S.power = 0; setPowerUI(0); }
};
well.addEventListener('pointerup', release);
well.addEventListener('pointercancel', () => { S.pulling = false; S.power = 0; setPowerUI(0); });

const fine = $('fine');
let fineY = null;
fine.addEventListener('pointerdown', (e) => { fine.setPointerCapture(e.pointerId); fineY = e.clientY; });
fine.addEventListener('pointermove', (e) => {
  if (fineY === null || S.phase !== 'aim') return;
  S.aim += (e.clientY - fineY) * 0.0012;
  fineY = e.clientY;
  fine.style.backgroundPositionY = `${e.clientY}px`;
});
fine.addEventListener('pointerup', () => { fineY = null; });

// spin widget: drag the red dot on the cue ball. The spin skill sets how far it can go.
const spinball = $('spinball');
function setSpinUI() {
  const label=[S.spin.y>.08?'Top':S.spin.y<-.08?'Bottom':'',S.spin.x>.08?'Right':S.spin.x<-.08?'Left':''].filter(Boolean).join(' + ') || 'Center';
  $('spinReadout').textContent=label;

  $('spindot').style.left = `${50 + S.spin.x * 40}%`;
  $('spindot').style.top = `${50 - S.spin.y * 40}%`;
}
function spinFrom(e) {
  if(S.phase!=='aim') return;
  const r = spinball.getBoundingClientRect();
  let x = ((e.clientX - r.left) / r.width - 0.5) * 2.5, y = -((e.clientY - r.top) / r.height - 0.5) * 2.5;
  const max = 1, m = Math.hypot(x, y);
  if (m > max) { x *= max / m; y *= max / m; }
  S.spin = { x, y };
  setSpinUI();
}
spinball.addEventListener('pointerdown', (e) => { spinball.setPointerCapture(e.pointerId); spinFrom(e); });
spinball.addEventListener('pointermove', (e) => { if (e.buttons) spinFrom(e); });
spinball.addEventListener('dblclick', () => { if(S.phase!=='aim')return; S.spin = { x: 0, y: 0 }; setSpinUI(); });

spinball.addEventListener('keydown', e=>{
  if(S.phase!=='aim')return;
  const change={ArrowLeft:[-.1,0],ArrowRight:[.1,0],ArrowUp:[0,.1],ArrowDown:[0,-.1]}[e.key];
  if(!change && e.key!=='Home')return;
  e.stopPropagation();e.preventDefault();
  const x=change?S.spin.x+change[0]:0,y=change?S.spin.y+change[1]:0,scale=Math.max(1,Math.hypot(x,y));
  S.spin={x:x/scale,y:y/scale};setSpinUI();
});
window.addEventListener('keydown', (e) => {
  if (S.phase!=='aim' || e.target.closest('dialog,input,textarea')) return;
  if (['ArrowLeft','ArrowRight','ArrowDown','ArrowUp',' '].includes(e.key)) e.preventDefault();
  if (e.key === 'ArrowLeft') S.aim -= e.shiftKey ? 0.002 : 0.012;
  if (e.key === 'ArrowRight') S.aim += e.shiftKey ? 0.002 : 0.012;
  if (e.key === 'ArrowUp') { S.power = Math.max(0, S.power - 0.05); setPowerUI(S.power); }
  if (e.key === 'ArrowDown') { S.power = Math.min(1, S.power + 0.05); setPowerUI(S.power); }
  if (e.key === ' ') { e.preventDefault(); shoot(); }
});
function showLiveResult() {
  $('side').hidden = $('powerbar').hidden = true;
  const pod=$('podium'); pod.hidden=false;
  const title=S.opponentTime===null ? (S.disconnected?'Opponent disconnected':'Waiting for opponent') :
    S.finishTime===S.opponentTime?'Tied race':S.finishTime<S.opponentTime?'You win':'Opponent wins';
  pod.innerHTML='<h2 class="place"></h2><p class="ptime"></p><button class="big go">Back to table</button>';
  pod.querySelector('h2').textContent=title;
  pod.querySelector('p').textContent='Your time '+S.finishTime.toFixed(1)+'s'+(S.opponentTime===null?'':' · Opponent '+S.opponentTime.toFixed(1)+'s');
  pod.querySelector('button').onclick=()=>{room.close();S.live=false;goHome();};
}
const room=setupRaceRoom({dialog:$('raceRoom'),getMode:()=>S.mode,onStart:startRace,
  onProgress:({pots,time})=>{S.opponentPots=pots;if(time!==null)S.opponentTime=time;if(S.phase==='finished')showLiveResult();},
  onDisconnect:()=>{S.disconnected=true;if(S.phase==='finished')showLiveResult();else pop('Opponent disconnected','miss');}
});
$('btnLive').onclick=()=>{unlockAudio();room.open();};
$('btnGhost').onclick = () => startRace();
$('cameraHeight').oninput = e => {
  S.cameraHeight=Number(e.target.value)/100;
  S.view='cue'; $('btnView').innerHTML='TABLE<br>VIEW';
  hideHint();
};
$('btnView').onclick = () => {
  S.view = S.view === 'cue' ? 'top' : 'cue';
  $('btnView').innerHTML = S.view === 'cue' ? 'TABLE<br>VIEW' : 'CUE<br>VIEW';
};
$('btnLens').onclick = () => {
  if (S.lens < 1 && !S.lensOn) return;
  S.lensOn = !S.lensOn;
  $('btnLens').classList.toggle('on', S.lensOn);
  sfx('lens');
};

// ---------- camera: fit the whole table, sideways on wide screens ----------
const camPos = new THREE.Vector3();
const camLook = new THREE.Vector3();
const camCur = new THREE.Vector3(0, 2, 2.5);
const lookCur = new THREE.Vector3();
function resize() {
  const w = Math.max(1,app.clientWidth), h = Math.max(1,app.clientHeight);
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const wide = w / h > 1.05;
  table.rotation.y = wide ? Math.PI / 2 : 0;
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const L = 2 + 2 * (CW + RW), Wd = 1 + 2 * (CW + RW);
  const elev = 89.5 * Math.PI / 180;
  const sx = wide ? L : Wd, sy = wide ? Wd : L;
  const dv = ((sy * Math.sin(elev) + 0.3) / 2 / Math.tan(vfov / 2)) * (wide ? 1.55 : 1.3);
  const dh = (sx / 2 / Math.tan(hfov / 2)) * (wide ? 1.12 : 1.18);
  const d = Math.max(dv, dh);
  camLook.set(0, -0.02, wide ? 0.06 : 0.1);
  camPos.set(0, camLook.y + d * Math.sin(elev), camLook.z + d * Math.cos(elev));
}
window.addEventListener('resize', resize);
resize();

// ---------- auto quality: old laptop GPUs get a lighter look, phones keep the full one ----------
const Q = { level: 2, n: 0, sum: 0 };
function autoQuality(dt) {
  if (Q.level === 0) return;
  Q.n += 1; Q.sum += dt;
  if (Q.n < 24) return;
  const avg = Q.sum / Q.n;
  Q.n = 0; Q.sum = 0;
  if (avg < 0.026) return;
  if (Q.level === 2) { // drop the glow pass and the soft lamp shadow
    if (lampShadow) lampShadow.castShadow = false;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(1);
    Q.level = 1;
  } else { // lightest: no shadows, simpler ball shine
    renderer.shadowMap.enabled = false;
    scene.traverse((o) => { if (o.material && o.material.clearcoat !== undefined) { o.material.clearcoat = 0; o.material.needsUpdate = true; } });
    Q.level = 0;
  }
  resize();
  renderer.compile(scene, camera);
}

// ---------- main loop ----------
applyMode();
buildBalls('home');
let last = performance.now();
function frame(now) {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  S.wobbleT += dt;
  if (['aim', 'rolling', 'settle'].includes(S.phase)) S.elapsed = (performance.now() - S.start) / 1000 + S.penalty;

  if (S.phase === 'rolling') {
    S.acc += dt;
    let moving = false;
    while (S.acc >= DT) {
      S.acc -= DT;
      const ev = [];
      moving = step(balls, ev, rotateBall) || moving;
      for (const e of ev) {
        if (e.type === 'pot') {
          sfx('pot');
          { const bi = balls.findIndex((b) => b.id === e.id); if (bi >= 0) Object.assign(ballMeshes[bi].userData, { pk: { x: e.x, y: e.y }, t: 0, vy: 0 }); }
          if (e.id === 'cue') { S.shotFoul = true; burst(e.x, e.y, '#FF5A5A', 16); } else {
            S.pots += 1; if (S.live) room.report(S.pots); S.shotPots += 1; S.streak += 1;
            burst(e.x, e.y, balls.find((b) => b.id === e.id).colour);
            pop(S.streak > 1 ? `${S.streak} IN A ROW!` : 'POT!', 'good');
            S.shake = Math.max(S.shake, 0.1);
          }
        } else if (e.type === 'hit') sfx('click', e.speed);
        else if (e.type === 'cushion') sfx('cushion', e.speed);
      }
    }
    syncBalls(dt);
    if (!moving && balls.every((b) => b.in || (b.vx === 0 && b.vy === 0))) { S.acc = 0; endShot(); }
  } else syncBalls(dt);

  // cue: behind the cue ball, pulled back by the power, thrusts forward on the shot
  const cue = balls[0];
  const aiming = S.phase === 'aim' || S.phase === 'countdown';
  const a = S.aim;
  let back = 0.012 + S.power * 0.22;
  if (S.strikeT >= 0) {
    S.strikeT += dt;
    const k = Math.min(1, S.strikeT / 0.08);
    back = (0.012 + S.lastPower * 0.22) * (1 - k);
    if (S.strikeT > 0.35) S.strikeT = -1;
  }
  cueStick.visible = !cue.in && (aiming || S.strikeT >= 0);
  let cuePitch=.07;
  if (cueStick.visible) {
    const cp = W2(cue.x, cue.y);
    const dx = Math.cos(a), dz = Math.sin(a);
    const side = R*.55*S.spin.x, height = R*.55*S.spin.y;
    const behind = Math.sqrt(R*R-side*side-height*height)+back;
    cuePitch=clearancePitch(cue,dx,dz,side,height);
    const reach=behind*Math.cos(cuePitch)-height*Math.sin(cuePitch);
    cueStick.position.set(cp.x-dx*reach-dz*side,R+height*Math.cos(cuePitch)+behind*Math.sin(cuePitch),cp.z-dz*reach+dx*side);
    cueStick.rotation.set(0, Math.atan2(dx, dz), 0);
    cueStick.rotateX(cuePitch);
  }

  // aiming lines
  pocketHalo.visible = aimLine.visible = objLine.visible = cueAfter.visible = ghostRing.visible = false;
  if (aiming && !cue.in) {
    const dx = Math.cos(a), dy = Math.sin(a);
    const contact = firstContact(balls, a);
    const h = contact && !tableContact(cue.x,cue.y,dx,dy,contact.t) ? contact : null;
    if (h) {
      setLine(aimLine, [[cue.x, cue.y], [h.gx, h.gy]]);
      const g = W2(h.gx, h.gy);
      ghostRing.position.set(g.x, 0.002, g.z);
      ghostRing.visible = true;
      const ox = h.ball.x - h.gx, oy = h.ball.y - h.gy, ol = Math.hypot(ox, oy) || 1;
      const ux = ox / ol, uy = oy / ol;
      const remaining = [h.ball,...balls.filter(b => b !== h.ball && b !== cue && !b.in)];
      const block = firstContact(remaining,Math.atan2(uy,ux));
      const end = guideEnd(h.ball,ux,uy,block?.t);
      highlightPocket(end.pocket);
      setLine(objLine, [[h.ball.x,h.ball.y],[h.ball.x+ux*end.length,h.ball.y+uy*end.length]]);
      if(S.lensOn) {
        const after=followDirection(dx,dy,ux,uy,h.t,(S.power || .5)*MAX_SPEED,S.spin.y);
        if(after) setLine(cueAfter,[[h.gx,h.gy],[h.gx+after.x*.2,h.gy+after.y*.2]]);
      }
    } else {
      const {length:t,pocket} = guideEnd(cue,dx,dy);
      highlightPocket(pocket);
      setLine(aimLine, [[cue.x, cue.y], [cue.x + dx * t, cue.y + dy * t]]);
    }
  }

  updateParticles(dt);
  if (S.phase !== 'home' && S.phase !== 'finished') updateTrack();

  const t = now / 1000;
  // camera: low 3D view behind the cue ball while aiming; angled whole-table
  // view while the balls roll; slow orbit on the home screen
  const wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
  if (S.phase === 'home') {
    const ang = t * 0.12;
    const r = Math.hypot(camPos.x, camPos.z, camPos.y) * 0.8;
    wantPos.set(Math.sin(ang) * r, r * 0.42, Math.cos(ang) * r);
    wantLook.set(0, -0.05, 0);
  } else if (S.view === 'cue' && (aiming || S.phase === 'settle') && !cue.in) {
    const dx = Math.cos(S.aim), dz = Math.sin(S.aim);
    const cp = W2(cue.x, cue.y);
    const lift=Math.min(1,cuePitch-.07);
    wantPos.set(cp.x-dx*.95-dz*lift*.55,.64+lift*.92,cp.z-dz*.95+dx*lift*.55);
    wantLook.set(cp.x + dx * 0.55, -0.08, cp.z + dz * 0.55);
    table.localToWorld(wantPos);
    table.localToWorld(wantLook);
    wantPos.lerp(camPos,S.cameraHeight); wantLook.lerp(camLook,S.cameraHeight);
  } else {
    wantPos.copy(camPos);
    wantLook.copy(camLook);
  }
  const ck = 1 - Math.exp(-dt * (S.phase === 'home' ? 2 : 4.5));
  camCur.lerp(wantPos, ck);
  lookCur.lerp(wantLook, ck);
  camera.position.copy(camCur);
  if (canopyRef) canopyRef.visible = S.phase==='home' && camCur.y < 1.0; // never block the high table view
  if (S.shake > 0) {
    S.shake = Math.max(0, S.shake - dt);
    camera.position.x += (Math.random() - 0.5) * S.shake * 0.05;
    camera.position.y += (Math.random() - 0.5) * S.shake * 0.05;
  }
  camera.lookAt(lookCur);
  renderer.render(scene, camera);
  if (S.phase === 'home') autoQuality(dt); // decide quality before a race, never during one
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) window.__potrush = { S, balls: () => balls, shoot, finish, camera, camCur, lookCur, renderer, scene, Q };
