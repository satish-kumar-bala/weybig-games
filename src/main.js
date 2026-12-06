import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import './style.css';
import { R, POCKETS, DT, MAX_SPEED, D_SPOT, rack, step, firstContact, toCushion, seeded } from './physics.js';
import { makeCharacter, toonRamp } from './character.js';
import { sfx, unlockAudio } from './sound.js';

// POT RUSH — prototype P0 (06-Dec-2026). Ghost Potting Race:
// you + 4 recorded runs ("ghosts") on the same table; first to pot 5 wins.
// Ghost runs are simulated here; the real ones will come from the server.

const GOAL = 5;
const FOUL_PENALTY = 3; // seconds
const SKILLS = { accuracy: 3, speed: 2, power: 3, spin: 1 }; // levels 1-10 (prototype values)
const GHOSTS = [
  { name: 'Ravi', cap: '#FF7A45' },
  { name: 'Meera', cap: '#2FD27A' },
  { name: 'Arjun', cap: '#3D8BFF' },
  { name: 'Zoya', cap: '#FF4FA3' },
];

// ---------- renderer / scene ----------
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#120B2A');
scene.fog = new THREE.Fog('#120B2A', 4, 9);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 50);
const pmrem = new THREE.PMREMGenerator(renderer);
const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envMap;
scene.environmentIntensity = 0.35; // glossy reflections on balls, cue and wood
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.35, 0.4, 0.95);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const camBase = new THREE.Vector3();
const camLook = new THREE.Vector3(0, 0, -0.05);

scene.add(new THREE.HemisphereLight('#B9A8FF', '#1A1030', 0.7));
const lamp = new THREE.SpotLight('#FFE7B8', 7, 8, Math.PI / 3.6, 0.5, 0.6);
lamp.position.set(0, 3.2, 0.3);
lamp.target.position.set(0, 0, 0);
lamp.castShadow = true;
lamp.shadow.mapSize.set(2048, 2048);
lamp.shadow.bias = -0.0004;
scene.add(lamp, lamp.target);
const rim = new THREE.DirectionalLight('#3DF5E0', 0.8);
rim.position.set(-2, 2, -3);
scene.add(rim);
const front = new THREE.DirectionalLight('#FFF1E0', 0.7); // fill light on the characters
front.position.set(0.5, 1.5, 4);
scene.add(front);

const ramp = toonRamp();
function canvasTex(w, h, paint, repeat = [1, 1]) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  return t;
}
// felt: brushed cloth with a soft lit centre
const feltTex = canvasTex(512, 1024, (g, w, h) => {
  const grd = g.createRadialGradient(w / 2, h / 2, 40, w / 2, h / 2, h * 0.62);
  grd.addColorStop(0, '#22C98A'); grd.addColorStop(1, '#0B7A4E');
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 14; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
});
// wood: warm grain
const woodTex = canvasTex(256, 1024, (g, w, h) => {
  g.fillStyle = '#7A3E18'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(${40 + Math.random() * 40},${15 + Math.random() * 15},5,${0.15 + Math.random() * 0.3})`;
    g.lineWidth = 1 + Math.random() * 3;
    g.beginPath();
    const x = Math.random() * w;
    g.moveTo(x, 0);
    for (let y = 0; y <= h; y += 32) g.lineTo(x + Math.sin(y * 0.01 + i) * 10, y);
    g.stroke();
  }
});
const toon = (c) => new THREE.MeshToonMaterial({ color: c, gradientMap: ramp });

// floor with soft neon glow
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshToonMaterial({ color: '#1E1446', gradientMap: ramp }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.62;
floor.receiveShadow = true;
scene.add(floor);
const glow = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.MeshBasicMaterial({ color: '#5B3FD0', transparent: true, opacity: 0.25 }));
glow.rotation.x = -Math.PI / 2;
glow.position.y = -0.615;
scene.add(glow);

// ---------- table ----------
const W2 = (x, y) => new THREE.Vector3(x - 0.5, 0, y - 1); // table units → world
const table = new THREE.Group();
scene.add(table);
const felt = new THREE.Mesh(new THREE.BoxGeometry(1, 0.04, 2), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.95, metalness: 0 }));
felt.position.y = -0.02;
felt.receiveShadow = true;
table.add(felt);
// baulk line + D
const lineMat = new THREE.MeshBasicMaterial({ color: '#7FE0B5', transparent: true, opacity: 0.45 });
const baulk = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.004), lineMat);
baulk.rotation.x = -Math.PI / 2;
baulk.position.set(0, 0.001, 0.6);
table.add(baulk);
const dArc = new THREE.Mesh(new THREE.RingGeometry(0.158, 0.162, 48, 1, 0, Math.PI), lineMat);
dArc.rotation.x = -Math.PI / 2;
dArc.rotation.z = Math.PI;
dArc.position.set(0, 0.001, 0.6);
table.add(dArc);
// cushions (with gaps at the pockets) + wooden rails
const cushMat = new THREE.MeshStandardMaterial({ color: '#0F8A58', roughness: 0.9 });
const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.35, metalness: 0.05, envMapIntensity: 0.9 });
function bar(x, z, w, d, h, mat, y) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  table.add(m);
}
const cw = 0.035;
bar(-0.5 - cw / 2, -0.5, cw, 0.84, 0.05, cushMat, 0.01);
bar(-0.5 - cw / 2, 0.5, cw, 0.84, 0.05, cushMat, 0.01);
bar(0.5 + cw / 2, -0.5, cw, 0.84, 0.05, cushMat, 0.01);
bar(0.5 + cw / 2, 0.5, cw, 0.84, 0.05, cushMat, 0.01);
bar(0, -1 - cw / 2, 0.84, cw, 0.05, cushMat, 0.01);
bar(0, 1 + cw / 2, 0.84, cw, 0.05, cushMat, 0.01);
const rw = 0.09;
bar(-0.5 - cw - rw / 2, 0, rw, 2 + 2 * (cw + rw), 0.07, woodMat, 0.0);
bar(0.5 + cw + rw / 2, 0, rw, 2 + 2 * (cw + rw), 0.07, woodMat, 0.0);
bar(0, -1 - cw - rw / 2, 1 + 2 * cw, rw, 0.07, woodMat, 0.0);
bar(0, 1 + cw + rw / 2, 1 + 2 * cw, rw, 0.07, woodMat, 0.0);
// table body + legs
const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 2.25), new THREE.MeshStandardMaterial({ map: woodTex, color: '#B07050', roughness: 0.45 }));
bodyMesh.position.y = -0.13;
bodyMesh.castShadow = true;
table.add(bodyMesh);
for (const sx of [-0.5, 0.5]) for (const sz of [-0.95, 0, 0.95]) {
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.42, 16), new THREE.MeshStandardMaterial({ map: woodTex, color: '#906040', roughness: 0.4 }));
  leg.position.set(sx, -0.42, sz);
  leg.castShadow = true;
  table.add(leg);
}
// pockets
for (const k of POCKETS) {
  const p = W2(k.x, k.y);
  const hole = new THREE.Mesh(new THREE.CylinderGeometry(k.r, k.r * 0.85, 0.05, 24), new THREE.MeshBasicMaterial({ color: '#05060A' }));
  hole.position.set(p.x, 0.002, p.z);
  table.add(hole);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(k.r, 0.008, 8, 28), toon('#2A1608'));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(p.x, 0.028, p.z);
  table.add(ring);
}
// diamonds on the rails
for (const z of [-0.5, 0.5]) for (const x of [-1, 1]) {
  const d = new THREE.Mesh(new THREE.OctahedronGeometry(0.012), new THREE.MeshBasicMaterial({ color: '#FFE7B8' }));
  d.scale.y = 0.3;
  d.position.set(x * (0.5 + cw + rw / 2), 0.04, z);
  table.add(d);
}

// ---------- balls ----------
let balls = [];
let ballMeshes = [];
const ballGeo = new THREE.SphereGeometry(R, 28, 20);
function ballMaterial(colour, cue) {
  return new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.4 });
}
function buildBalls(seed) {
  ballMeshes.forEach((m) => table.remove(m));
  balls = rack(seed);
  ballMeshes = balls.map((b, i) => {
    const m = new THREE.Mesh(ballGeo, ballMaterial(b.colour, i === 0));
    m.castShadow = true;
    // a small spot so rolling is visible
    const spot = new THREE.Mesh(new THREE.SphereGeometry(R * 0.32, 10, 8), new THREE.MeshBasicMaterial({ color: i === 0 ? '#E33' : '#fff' }));
    spot.position.set(0, 0, R * 0.8);
    spot.scale.z = 0.4;
    m.add(spot);
    table.add(m);
    return m;
  });
  syncBalls(0);
}
const _axis = new THREE.Vector3();
function syncBalls(dt) {
  balls.forEach((b, i) => {
    const m = ballMeshes[i];
    if (b.in) {
      if (m.visible) { m.position.y -= dt * 0.6; if (m.position.y < -0.08) m.visible = false; }
      return;
    }
    m.visible = true;
    const p = W2(b.x, b.y);
    m.position.set(p.x, R, p.z);
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0 && dt > 0) {
      _axis.set(b.vy, 0, -b.vx).normalize();
      m.rotateOnWorldAxis(_axis, (sp * dt) / R);
    }
  });
}

// ---------- the player character + cue ----------
const hero = makeCharacter({ scale: 1.5, body: '#C9C4DE', cap: '#6A48E8' });
hero.root.remove(hero.cue);
scene.add(hero.root);
const cueStick = new THREE.Group();
{
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.011, 0.9, 16), new THREE.MeshPhysicalMaterial({ color: '#E8C38A', roughness: 0.25, clearcoat: 0.8 }));
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = -0.45;
  shaft.castShadow = true;
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0125, 0.26, 16), new THREE.MeshPhysicalMaterial({ color: '#2A140A', roughness: 0.2, clearcoat: 1 }));
  butt.rotation.x = Math.PI / 2;
  butt.position.z = -0.8;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.015, 10), new THREE.MeshBasicMaterial({ color: '#3DF5E0' }));
  tip.rotation.x = Math.PI / 2;
  tip.position.z = -0.0075;
  cueStick.add(shaft, butt, tip);
}
table.add(cueStick);

// aim guide (short) + Scouter Lens (full line)
const guideMat = new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.02, gapSize: 0.02, transparent: true, opacity: 0.7 });
const guide = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), guideMat);
table.add(guide);
const lensMat = new THREE.LineBasicMaterial({ color: '#3DF5E0' });
const lensMat2 = new THREE.LineDashedMaterial({ color: '#3DF5E0', dashSize: 0.03, gapSize: 0.02 });
const lensA = new THREE.Line(new THREE.BufferGeometry(), lensMat);
const lensB = new THREE.Line(new THREE.BufferGeometry(), lensMat2);
const ghostBall = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R * 1.05, 32), new THREE.MeshBasicMaterial({ color: '#3DF5E0', side: THREE.DoubleSide }));
ghostBall.rotation.x = -Math.PI / 2;
table.add(lensA, lensB, ghostBall);

// ---------- particles ----------
const particles = [];
const partGeo = new THREE.SphereGeometry(0.008, 6, 5);
function burst(x, y, colour, n = 26) {
  const p = W2(x, y);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(partGeo, new THREE.MeshBasicMaterial({ color: i % 3 ? colour : '#3DF5E0', transparent: true }));
    m.position.set(p.x, 0.03, p.z);
    const a = Math.random() * Math.PI * 2, s = 0.4 + Math.random() * 0.9;
    m.userData = { vx: Math.cos(a) * s, vy: 0.8 + Math.random() * 1.2, vz: Math.sin(a) * s, life: 0.7 + Math.random() * 0.4 };
    table.add(m);
    particles.push(m);
  }
}
function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const m = particles[i], u = m.userData;
    u.life -= dt;
    u.vy -= 3.5 * dt;
    m.position.x += u.vx * dt; m.position.y += u.vy * dt; m.position.z += u.vz * dt;
    m.material.opacity = Math.max(0, u.life / 0.8);
    if (u.life <= 0) { table.remove(m); m.material.dispose(); particles.splice(i, 1); }
  }
}

// ---------- state ----------
const S = {
  phase: 'home', // home | countdown | aim | rolling | finished
  seed: '',
  aim: -Math.PI / 2,
  power: 0.55,
  lens: 1, lensOn: false,
  pots: 0, streak: 0, penalty: 0,
  start: 0, elapsed: 0, finishTime: null,
  ghosts: [],
  shake: 0,
  events: [],
  acc: 0,
  wobbleT: 0,
};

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
    <div><div class="logo"><span>POT</span><span>RUSH</span></div>
    <p class="by">by Scouter</p></div>
    <div class="bottom">
    <div class="skills" id="skills"></div>
    <div class="homebtns">
      <button class="big go" id="btnGhost">GHOST RACE</button>
      <button class="big soon" disabled>LIVE RACE <small>soon</small></button>
    </div>
    <p class="hint">Race 4 players on the same table. First to pot ${GOAL} wins.</p>
    </div>
  </div>
  <div class="hud" id="hud" hidden>
    <div class="track" id="track"></div>
    <div class="timer" id="timer">0.0s</div>
  </div>
  <div class="controls" id="controls" hidden>
    <button class="lens" id="btnLens">🔭 LENS <b id="lensN">1</b></button>
    <div class="power"><span>POWER</span><input id="power" type="range" min="5" max="100" value="55"><b id="powerN">55</b></div>
    <button class="shoot" id="btnShoot">SHOOT</button>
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

function buildTrack() {
  const rows = [{ name: 'You', cap: '#7B5CF0', you: true }, ...S.ghosts];
  $('track').innerHTML = rows.map((r, i) => `
    <div class="lane${r.you ? ' you' : ''}">
      <span class="nm">${r.name}${r.you ? '' : ' <small>GHOST</small>'}</span>
      <div class="rail"><div class="runner" id="run${i}" style="--c:${r.cap}"><i></i></div><div class="flag">🏁</div></div>
      <b id="pc${i}">0/${GOAL}</b>
    </div>`).join('');
}
function updateTrack() {
  const t = S.elapsed;
  const lane = (i, n) => {
    $('run' + i).style.left = `calc(${(n / GOAL) * 100}% - ${(n / GOAL) * 22}px)`;
    $('pc' + i).textContent = `${n}/${GOAL}`;
  };
  lane(0, S.pots);
  S.ghosts.forEach((g, i) => {
    const n = g.times.filter((x) => x <= t).length;
    if (n > (g.shown || 0)) {
      if (S.phase !== 'home') popSmall(`${g.name} potted! ${n}/${GOAL}`, g.cap);
      g.shown = n;
    }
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
function placeHero() {
  if (S.phase === 'home' || S.phase === 'finished') {
    // showcase: in front of the table, facing the player, full body in view
    hero.root.position.set(0.02, 0.035, 1.13); // standing on the near rail, like a stage
    hero.root.rotation.set(0, 0.12, 0);
    return;
  }
  // racing: beside the table (near-left), turned toward the player and the shot
  const cue = balls[0];
  hero.root.position.set(-0.92, -0.62, 0.78);
  const cp = W2(cue.x, cue.y);
  const tx = camera.position.x * 0.75 + cp.x * 0.25, tz = camera.position.z * 0.75 + cp.z * 0.25;
  hero.root.lookAt(tx, -0.62, tz);
}

function startRace() {
  unlockAudio();
  S.seed = 'demo-' + Math.floor(Date.now() / 60000); // prototype: new table every minute
  buildBalls(S.seed);
  S.ghosts = makeGhosts(S.seed);
  S.pots = 0; S.streak = 0; S.penalty = 0; S.lens = 1; S.lensOn = false; S.finishTime = null;
  S.elapsed = 0;
  $('lensN').textContent = S.lens;
  $('home').hidden = true;
  $('podium').hidden = true;
  $('hud').hidden = false;
  $('controls').hidden = false;
  buildTrack();
  updateTrack();
  aimAt(balls[1]);
  S.phase = 'countdown';
  let n = 3;
  const c = $('count');
  const tick = () => {
    c.textContent = n > 0 ? String(n) : 'GO!';
    c.className = 'count show';
    sfx(n > 0 ? 'beep' : 'go');
    setTimeout(() => { c.className = 'count'; }, 650);
    if (n === 0) { S.phase = 'aim'; S.start = performance.now(); hero.setMode('aim'); return; }
    n--;
    setTimeout(tick, 800);
  };
  tick();
}

function aimAt(b) {
  const cue = balls[0];
  S.aim = Math.atan2(b.y - cue.y, b.x - cue.x) + 0.25;
}

function shoot() {
  if (S.phase !== 'aim') return;
  unlockAudio();
  const cue = balls[0];
  const wob = wobble();
  const sp = Math.max(0.05, S.power) * MAX_SPEED;
  cue.vx = Math.cos(S.aim + wob) * sp;
  cue.vy = Math.sin(S.aim + wob) * sp;
  hero.setPull(S.power);
  hero.strike();
  sfx('strike', S.power);
  if (S.lensOn) { S.lens -= 1; S.lensOn = false; $('lensN').textContent = S.lens; $('btnLens').classList.remove('on'); }
  S.phase = 'rolling';
  S.shotPots = 0;
  S.shotFoul = false;
  if (S.power > 0.75) S.shake = 0.25;
}

function wobble() {
  // potting-accuracy skill: lower level = more sway while lining up
  const amp = ((11 - SKILLS.accuracy) / 10) * 0.012;
  return Math.sin(S.wobbleT * 1.7) * amp + Math.sin(S.wobbleT * 2.9) * amp * 0.4;
}

function endShot() {
  S.phase = 'settle';
  hero.setMode(S.shotPots > 0 ? 'celebrate' : 'sad');
  if (S.shotFoul) {
    S.penalty += FOUL_PENALTY;
    S.streak = 0;
    pop(`FOUL +${FOUL_PENALTY}s`, 'bad');
    const cue = balls[0];
    cue.in = false; cue.x = D_SPOT.x; cue.y = D_SPOT.y; cue.vx = 0; cue.vy = 0;
    ballMeshes[0].visible = true;
  } else if (S.shotPots === 0) {
    S.streak = 0;
    pop('MISS', 'miss');
  }
  if (S.pots >= GOAL) return finish();
  // out of object balls (rare): re-rack the rest
  if (balls.slice(1).every((b) => b.in)) buildBalls(S.seed + '-r' + S.pots);
  // potting-speed skill: quicker reset to the next shot
  const wait = 900 - SKILLS.speed * 50;
  setTimeout(() => { if (S.phase === 'settle') { S.phase = 'aim'; hero.setMode('aim'); } }, wait);
}

function finish() {
  S.phase = 'finished';
  S.podiumCam = false;
  setTimeout(() => { S.podiumCam = true; }, 1100);
  S.finishTime = S.elapsed;
  hero.setMode('celebrate');
  const rows = [{ name: 'You', time: S.finishTime, cap: '#7B5CF0', you: true }, ...S.ghosts.map((g) => ({ name: g.name, time: g.done, cap: g.cap }))]
    .sort((a, b) => a.time - b.time);
  const place = rows.findIndex((r) => r.you) + 1;
  const ord = ['1ST', '2ND', '3RD', '4TH', '5TH'][place - 1];
  sfx(place <= 3 ? 'win' : 'lose');
  if (place <= 3) confetti();
  const points = [30, 20, 12, 6, 3][place - 1];
  setTimeout(() => {
    $('controls').hidden = true;
    const pod = $('podium');
    pod.hidden = false;
    pod.innerHTML = `
      <div class="place p${place}">${ord}</div>
      <p class="ptime">You potted ${GOAL} in <b>${S.finishTime.toFixed(1)}s</b>${S.penalty ? ` (incl. ${S.penalty}s fouls)` : ''}</p>
      <div class="stands">${[1, 0, 2].map((i) => rows[i] ? `
        <div class="stand s${i + 1}${rows[i].you ? ' you' : ''}">
          <div class="av" style="--c:${rows[i].cap}"><i></i></div>
          <span>${rows[i].name}</span><small>${rows[i].time.toFixed(1)}s</small>
          <div class="block">${i + 1}</div>
        </div>` : '').join('')}</div>
      <ol class="rest">${rows.slice(3).map((r, k) => `<li class="${r.you ? 'you' : ''}"><b>${k + 4}</b> ${r.name} <small>${r.time.toFixed(1)}s</small></li>`).join('')}</ol>
      <div class="reward">+${points} skill points <small>spend them on any skill</small></div>
      <div class="homebtns"><button class="big go" id="again">RACE AGAIN</button><button class="big soon" id="home2">HOME</button></div>`;
    $('again').onclick = startRace;
    $('home2').onclick = goHome;
  }, 1200);
}

function goHome() {
  S.phase = 'home';
  S.podiumCam = false;
  $('podium').hidden = true;
  $('hud').hidden = true;
  $('controls').hidden = true;
  $('home').hidden = false;
  hero.setMode('idle');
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
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(c);
    setTimeout(() => c.remove(), 3600);
  }
}

// ---------- input ----------
const ray = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -R);
const hit = new THREE.Vector3();
function aimFromPointer(e) {
  if (S.phase !== 'aim' && S.phase !== 'countdown') return;
  const r = renderer.domElement.getBoundingClientRect();
  const v = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(v, camera);
  if (!ray.ray.intersectPlane(plane, hit)) return;
  const tx = hit.x + 0.5, ty = hit.z + 1;
  const cue = balls[0];
  S.aim = Math.atan2(ty - cue.y, tx - cue.x);
}
renderer.domElement.addEventListener('pointerdown', (e) => { renderer.domElement.setPointerCapture(e.pointerId); aimFromPointer(e); });
renderer.domElement.addEventListener('pointermove', (e) => { if (e.buttons) aimFromPointer(e); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') S.aim -= e.shiftKey ? 0.002 : 0.012;
  if (e.key === 'ArrowRight') S.aim += e.shiftKey ? 0.002 : 0.012;
  if (e.key === ' ') { e.preventDefault(); shoot(); }
});
$('btnGhost').onclick = startRace;
$('btnShoot').onclick = shoot;
$('power').oninput = (e) => { S.power = Number(e.target.value) / 100; $('powerN').textContent = e.target.value; };
$('btnLens').onclick = () => {
  if (S.lens < 1 && !S.lensOn) return;
  S.lensOn = !S.lensOn;
  $('btnLens').classList.toggle('on', S.lensOn);
  sfx('lens');
};

// ---------- camera fit ----------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = 42;
  camera.updateProjectionMatrix();
  // fit the whole table (plus room for the race strip on top and the controls below)
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const elev = (52 * Math.PI) / 180;
  const dv = ((2.35 * Math.sin(elev)) / 2 / Math.tan(vfov / 2)) * 1.62;
  const dh = (2.1 / 2 / Math.tan(hfov / 2)) * 1.05;
  const d = Math.max(dv, dh);
  camLook.set(-0.12, -0.1, 0.12);
  camBase.set(0, camLook.y + d * Math.sin(elev), camLook.z + d * Math.cos(elev));
}
window.addEventListener('resize', resize);
resize();

// ---------- main loop ----------
buildBalls('home');
placeHero();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  S.wobbleT += dt;

  if (S.phase === 'aim' || S.phase === 'rolling' || S.phase === 'settle' || S.phase === 'finished') {
    if (S.phase !== 'finished') S.elapsed = (performance.now() - S.start) / 1000 + S.penalty;
  }
  if (S.phase === 'rolling') {
    S.acc += dt;
    let moving = false;
    while (S.acc >= DT) {
      S.acc -= DT;
      const ev = [];
      moving = step(balls, ev) || moving;
      for (const e of ev) {
        if (e.type === 'pot') {
          sfx('pot');
          if (e.id === 'cue') { S.shotFoul = true; burst(e.x, e.y, '#FF5A5A', 16); }
          else {
            S.pots += 1; S.shotPots += 1; S.streak += 1;
            burst(e.x, e.y, balls.find((b) => b.id === e.id).colour);
            pop(S.streak > 1 ? `${S.streak} IN A ROW!` : 'POT!', 'good');
            S.shake = Math.max(S.shake, 0.12);
          }
        } else if (e.type === 'hit') sfx('click', e.speed);
        else if (e.type === 'cushion') sfx('cushion', e.speed);
      }
    }
    syncBalls(dt);
    const still = balls.every((b) => b.in || (b.vx === 0 && b.vy === 0));
    if (!moving && still) { S.acc = 0; endShot(); }
  } else {
    syncBalls(dt);
  }

  // cue stick + guides
  const cue = balls[0];
  const aiming = S.phase === 'aim' || S.phase === 'countdown';
  const aimNow = S.aim + (S.phase === 'aim' ? wobble() : 0);
  cueStick.visible = aiming && !cue.in;
  if (cueStick.visible) {
    const cp = W2(cue.x, cue.y);
    const back = R + 0.012 + S.power * 0.09;
    cueStick.position.set(cp.x - Math.cos(aimNow) * back, R + 0.012, cp.z - Math.sin(aimNow) * back);
    cueStick.rotation.set(0, Math.atan2(-Math.cos(aimNow), -Math.sin(aimNow)) + Math.PI, 0);
    cueStick.rotateX(0.08);
    placeHero();
    hero.setPull(S.power);
  }
  guide.visible = aiming && !S.lensOn;
  if (guide.visible) {
    const a = W2(cue.x, cue.y), dx = Math.cos(aimNow), dy = Math.sin(aimNow);
    const b = W2(cue.x + dx * 0.22, cue.y + dy * 0.22);
    guide.geometry.setFromPoints([new THREE.Vector3(a.x, R, a.z), new THREE.Vector3(b.x, R, b.z)]);
    guide.computeLineDistances();
  }
  const lens = aiming && S.lensOn;
  lensA.visible = lensB.visible = ghostBall.visible = false;
  if (lens) {
    const dx = Math.cos(aimNow), dy = Math.sin(aimNow);
    const h = firstContact(balls, aimNow);
    const a = W2(cue.x, cue.y);
    const endP = h ? W2(h.gx, h.gy) : W2(cue.x + dx * toCushion(cue.x, cue.y, dx, dy), cue.y + dy * toCushion(cue.x, cue.y, dx, dy));
    lensA.geometry.setFromPoints([new THREE.Vector3(a.x, R, a.z), new THREE.Vector3(endP.x, R, endP.z)]);
    lensA.visible = true;
    if (h) {
      ghostBall.position.set(endP.x, 0.002, endP.z);
      ghostBall.visible = true;
      const ox = h.ball.x - h.gx, oy = h.ball.y - h.gy, ol = Math.hypot(ox, oy) || 1;
      const ux = ox / ol, uy = oy / ol;
      const len = toCushion(h.ball.x, h.ball.y, ux, uy);
      const s = W2(h.ball.x, h.ball.y), e = W2(h.ball.x + ux * len, h.ball.y + uy * len);
      lensB.geometry.setFromPoints([new THREE.Vector3(s.x, R, s.z), new THREE.Vector3(e.x, R, e.z)]);
      lensB.computeLineDistances();
      lensB.visible = true;
    }
  }

  hero.update(dt);
  updateParticles(dt);
  if (S.phase !== 'home') updateTrack();

  // camera: gentle drift on the home screen, shake on big moments
  const t = now / 1000;
  const show = S.phase === 'home' || (S.phase === 'finished' && S.podiumCam);
  if (show) {
    placeHero();
    camera.position.set(0.25 + Math.sin(t * 0.3) * 0.12, 0.62, 2.95);
    camera.lookAt(0.02, 0.27, 1.0);
    if (S.phase === 'finished') camera.position.x -= 0.35;
  } else camera.position.copy(camBase);
  if (S.shake > 0) {
    S.shake = Math.max(0, S.shake - dt);
    camera.position.x += (Math.random() - 0.5) * S.shake * 0.08;
    camera.position.y += (Math.random() - 0.5) * S.shake * 0.08;
  }
  if (!show) camera.lookAt(camLook);
  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Dev-only handle for automated play-testing (stripped from production builds).
if (import.meta.env.DEV) window.__potrush = { S, balls: () => balls, shoot, finish };
