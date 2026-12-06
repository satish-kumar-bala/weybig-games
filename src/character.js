import * as THREE from 'three';

// The Scouter cap character, modelled in code from the founder's turnaround
// sheet (brand\pictures\scouter_cap_character_turnaround_sheet.png, 06-Dec):
// soft white egg-shaped body, two tall black pill eyes, stubby arms, two short
// legs, a purple six-panel baseball cap with a top button, a curved brim and
// the Scouter mark (white angle, white dot, green line to a green dot).
// Animation hooks: idle / aim / celebrate / sad.

export function toonRamp() {
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 235, 235, 235, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function logoTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.lineCap = 'round';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 14;
  g.beginPath();
  g.moveTo(52, 200); g.lineTo(120, 40); g.lineTo(212, 214);
  g.stroke();
  g.strokeStyle = '#39D23A';
  g.lineWidth = 16;
  g.beginPath(); g.moveTo(70, 196); g.lineTo(180, 136); g.stroke();
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(60, 200, 22, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#39D23A';
  g.beginPath(); g.arc(184, 134, 22, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function makeCharacter({ body = '#F1EEF6', cap = '#4E2A9E', scale = 1 } = {}) {
  const clay = (c, rough = 0.55) => new THREE.MeshPhysicalMaterial({ color: c, roughness: rough, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.6, sheen: 0.4, sheenColor: new THREE.Color('#ffffff') });
  const fabric = new THREE.MeshStandardMaterial({ color: cap, roughness: 0.85, metalness: 0 });
  const bodyMat = clay(body);
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);
  const cast = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

  const legs = [];
  for (const s of [-1, 1]) {
    const leg = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.05, 8, 16), bodyMat));
    leg.position.set(0.058 * s, 0.07, 0);
    rig.add(leg);
    legs.push(leg);
  }

  const torso = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.13, 16, 32), bodyMat));
  torso.scale.set(1, 1, 0.86);
  torso.position.y = 0.335;
  rig.add(torso);

  const arms = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(0.14 * s, 0.31, 0);
    const arm = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.07, 8, 16), bodyMat));
    arm.position.set(0.035 * s, -0.04, 0);
    arm.rotation.z = 0.55 * s;
    pivot.add(arm);
    rig.add(pivot);
    arms.push({ pivot, s });
  }

  const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#0B0B10', roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.CapsuleGeometry(0.019, 0.032, 8, 16), eyeMat);
    eye.scale.set(1, 1, 0.45);
    eye.position.set(0.058 * s, 0.37, 0.126);
    eye.rotation.y = 0.32 * s;
    rig.add(eye);
  }

  const capG = new THREE.Group();
  capG.position.set(0, 0.452, 0.004);
  capG.rotation.x = -0.06;
  const crown = cast(new THREE.Mesh(new THREE.SphereGeometry(0.162, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), fabric));
  crown.scale.set(1, 0.86, 0.98);
  capG.add(crown);
  const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(cap).multiplyScalar(0.7), roughness: 0.9 });
  for (let i = 0; i < 3; i++) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.1625, 0.0016, 4, 48, Math.PI), seamMat);
    seam.scale.set(1, 0.86, 0.98);
    seam.rotation.y = (i * Math.PI) / 3;
    capG.add(seam);
  }
  const button = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 10), fabric);
  button.scale.y = 0.55;
  button.position.y = 0.139;
  capG.add(button);
  const brimShape = new THREE.Shape();
  // outer edge sticks out well past the crown (radius 0.162), inner edge tucks under it
  brimShape.absellipse(0, 0, 0.17, 0.27, Math.PI * 0.02, Math.PI * 0.98, false);
  brimShape.absarc(0, 0, 0.15, Math.PI * 0.98, Math.PI * 0.02, true);
  const brimGeo = new THREE.ExtrudeGeometry(brimShape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 32 });
  const pos = brimGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    pos.setZ(i, pos.getZ(i) + x * x * 0.9);
  }
  brimGeo.computeVertexNormals();
  const brim = cast(new THREE.Mesh(brimGeo, fabric));
  brim.rotation.x = Math.PI / 2 + 0.2;
  brim.position.set(0, 0.012, 0.02);
  capG.add(brim);
  const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial({ map: logoTexture(), transparent: true, roughness: 0.7 }));
  logo.position.set(0, 0.075, 0.138);
  logo.rotation.x = -0.55;
  capG.add(logo);
  rig.add(capG);

  const cue = new THREE.Group();
  root.add(cue);
  root.scale.setScalar(scale);

  const st = { mode: 'idle', t: 0, pull: 0, strikeT: -1 };
  return {
    root, cue,
    setMode(mode) { st.mode = mode; st.t = 0; },
    setPull(p) { st.pull = p; },
    strike() { st.strikeT = 0; },
    update(dt) {
      st.t += dt;
      const t = st.t;
      let bob = Math.sin(t * 3) * 0.006, lean = 0, jump = 0, spin = 0, squash = 1, wave = 0, step = 0;
      if (st.mode === 'idle') step = Math.sin(t * 3) * 0.012;
      if (st.mode === 'aim') { lean = 0.18; bob = Math.sin(t * 2) * 0.003; }
      if (st.mode === 'celebrate') {
        const p = Math.min(1, t / 0.9);
        jump = Math.abs(Math.sin(p * Math.PI * 2)) * 0.16 * (1 - p * 0.4);
        spin = p < 1 ? p * Math.PI * 2 : 0;
        squash = 1 + Math.sin(t * 18) * 0.04;
        wave = 1;
        if (t > 1.4) st.mode = 'idle';
      }
      if (st.mode === 'sad') {
        lean = -0.1; bob = 0; squash = 0.95;
        if (t > 1.2) st.mode = 'idle';
      }
      rig.position.y = bob + jump;
      rig.rotation.x = lean;
      rig.rotation.y = spin;
      rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
      arms.forEach(({ pivot, s }, i) => {
        pivot.rotation.z = wave ? s * (1.9 + Math.sin(t * 16 + i) * 0.35) : s * (Math.sin(t * 3 + i) * 0.06);
      });
      legs.forEach((l, i) => { l.position.y = 0.07 + (i ? step : -step) * 0.5; });
    },
  };
}
