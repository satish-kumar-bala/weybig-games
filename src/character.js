import * as THREE from 'three';

// The Scouter cap character, built in code from simple shapes (prototype).
// White rounded body, big dark oval eyes, purple cap with the neon Scouter mark.
// Later this is replaced by a proper 3D model (.glb) made from the turnaround
// sheet; the animation hooks (idle / aim / strike / celebrate / sad) stay.

export function toonRamp() {
  const data = new Uint8Array([90, 90, 90, 255, 170, 170, 170, 255, 235, 235, 235, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function makeCharacter({ body = '#F4F2FF', cap = '#7B5CF0', mark = '#3DF5E0', scale = 1 } = {}) {
  const ramp = toonRamp();
  const toon = (c) => new THREE.MeshToonMaterial({ color: c, gradientMap: ramp });
  const root = new THREE.Group();
  const rig = new THREE.Group(); // everything that bobs / leans
  root.add(rig);

  const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.16, 32, 24), toon(body));
  bodyMesh.scale.set(1, 1.12, 0.95);
  bodyMesh.position.y = 0.17;
  bodyMesh.castShadow = true;
  rig.add(bodyMesh);

  // feet
  for (const s of [-1, 1]) {
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), toon(body));
    foot.scale.set(1, 0.6, 1.3);
    foot.position.set(0.07 * s, 0.025, 0.02);
    foot.castShadow = true;
    root.add(foot);
  }

  // face (eyes look along +z)
  const eyeMat = new THREE.MeshBasicMaterial({ color: '#06070C', toneMapped: false });
  const eyes = new THREE.Group();
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 16, 12), eyeMat);
    eye.scale.set(0.8, 1.35, 0.5);
    eye.position.set(0.055 * s, 0.215, 0.14);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    shine.position.set(0.01, 0.015, 0.012);
    eye.add(shine);
    eyes.add(eye);
  }
  rig.add(eyes);

  // cap: dome + brim + glowing mark
  const capG = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), toon(cap));
  dome.scale.set(1.0, 0.62, 1.0);
  dome.castShadow = true;
  capG.add(dome);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.014, 32, 1, false, -Math.PI / 2, Math.PI), toon(cap));
  brim.scale.set(1.15, 1, 1.25);
  brim.position.set(0, 0.0, 0.11);
  brim.rotation.x = 0.12;
  capG.add(brim);
  const markMat = new THREE.MeshBasicMaterial({ color: mark });
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.07, 0.006), markMat);
  m1.position.set(-0.016, 0.075, 0.13); m1.rotation.set(-0.5, 0, -0.45);
  const m2 = m1.clone(); m2.position.x = 0.016; m2.rotation.z = 0.45;
  const dot = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.004, 8, 16), markMat);
  dot.position.set(0.04, 0.05, 0.13); dot.rotation.x = -0.5;
  capG.add(m1, m2, dot);
  capG.position.y = 0.3;
  rig.add(capG);

  // arms (little nubs) that hold the cue
  const arms = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.06, 6, 12), toon(body));
    arm.position.set(0.15 * s, 0.17, 0.05);
    arm.rotation.set(Math.PI / 2.4, 0, -0.5 * s);
    arm.castShadow = true;
    rig.add(arm);
    arms.push(arm);
  }

  // cue stick, held along +z
  const cue = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.012, 0.95, 12), new THREE.MeshToonMaterial({ color: '#D9A866', gradientMap: ramp }));
  shaft.rotation.x = Math.PI / 2;
  shaft.castShadow = true;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0062, 0.02, 10), new THREE.MeshBasicMaterial({ color: '#3DF5E0' }));
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.48;
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.013, 0.25, 12), new THREE.MeshToonMaterial({ color: '#3B2414', gradientMap: ramp }));
  butt.rotation.x = Math.PI / 2;
  butt.position.z = -0.35;
  cue.add(shaft, tip, butt);
  root.add(cue);

  root.scale.setScalar(scale);

  // ---- animation state ----
  const st = { mode: 'idle', t: 0, pull: 0, strikeT: -1 };
  const api = {
    root, cue,
    setMode(mode) { st.mode = mode; st.t = 0; },
    // pull = 0..1 how far the cue is drawn back (power preview)
    setPull(p) { st.pull = p; },
    strike() { st.strikeT = 0; },
    update(dt) {
      st.t += dt;
      const t = st.t;
      let bob = Math.sin(t * 3) * 0.01, lean = 0, jump = 0, spin = 0, squash = 1, armUp = 0;
      if (st.mode === 'aim') { lean = 0.35; bob = Math.sin(t * 2) * 0.004; }
      if (st.mode === 'celebrate') {
        const p = Math.min(1, t / 0.9);
        jump = Math.abs(Math.sin(p * Math.PI * 2)) * 0.18 * (1 - p * 0.4);
        spin = p < 1 ? p * Math.PI * 2 : 0;
        squash = 1 + Math.sin(t * 18) * 0.05;
        armUp = 1;
        if (t > 1.4) st.mode = 'idle';
      }
      if (st.mode === 'sad') {
        lean = -0.12; bob = 0; squash = 0.93;
        if (t > 1.2) st.mode = 'idle';
      }
      rig.position.y = bob + jump;
      rig.rotation.x = lean;
      rig.rotation.y = spin;
      rig.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
      arms.forEach((a, i) => { a.rotation.z = (i ? 0.5 : -0.5) * (1 + armUp * 1.8) * (i ? 1 : 1); });
      // cue: held low in front while aiming; draws back with power; thrusts on strike
      let draw = st.mode === 'aim' ? st.pull * 0.18 : 0;
      if (st.strikeT >= 0) {
        st.strikeT += dt;
        const k = st.strikeT / 0.12;
        draw = k < 1 ? (1 - k) * st.pull * 0.18 - k * 0.05 : -0.05;
        if (st.strikeT > 0.5) st.strikeT = -1;
      }
      cue.visible = st.mode !== 'celebrate';
      cue.position.set(0, 0.13 + rig.position.y, 0.42 - draw);
      cue.rotation.x = 0.06;
    },
  };
  return api;
}
