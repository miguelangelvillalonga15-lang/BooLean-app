// Vehicles: models, arcade physics, traffic on the real street graph, police/AI driving, skid marks.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// merge a group's direct mesh children that share a material (keeps groups like wheels intact)
export function bakeGroup(group, keep = []) {
  const byMat = new Map(); const rm = [];
  for (const o of group.children) { if (!o.isMesh || keep.includes(o)) continue; o.updateMatrix(); let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k); g.applyMatrix4(o.matrix); const k = o.material.uuid; if (!byMat.has(k)) byMat.set(k, { mat: o.material, geos: [] }); byMat.get(k).geos.push(g); rm.push(o); }
  for (const o of rm) group.remove(o);
  for (const { mat, geos } of byMat.values()) { const m = new THREE.Mesh(mergeGeometries(geos, false), mat); m.castShadow = true; group.add(m); }
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const rpick = a => a[Math.floor(Math.random() * a.length)];

// ---------- materials ----------
const paintCache = new Map();
let PHYS = false;
export function setPhysical(v) { PHYS = v; }
function paint(color) {
  if (!paintCache.has(color)) paintCache.set(color, PHYS ? new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }) : new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.3 }));
  return paintCache.get(color);
}
export const VM = {
  glass: new THREE.MeshStandardMaterial({ color: 0x1b2430, metalness: 0.9, roughness: 0.06 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.3 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.7 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xdadde2, metalness: 1, roughness: 0.15 }),
  head: new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1c8, emissiveIntensity: 0.3 }),
  tailOff: new THREE.MeshStandardMaterial({ color: 0x8a1010, emissive: 0xff1a1a, emissiveIntensity: 0.25 }),
  lightR: new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2020, emissiveIntensity: 3 }),
  lightB: new THREE.MeshStandardMaterial({ color: 0x000040, emissive: 0x2050ff, emissiveIntensity: 3 }),
  skin: ['#e8b98f', '#c99a6e', '#a97850', '#8a5a3a'].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })),
};
const geoCache = new Map();
function extrudeProfile(pts, width, bevel) {
  const key = JSON.stringify([pts, width, bevel]); if (geoCache.has(key)) return geoCache.get(key);
  const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 4 });
  g.rotateY(-Math.PI / 2); g.translate(width / 2, 0, 0); g.computeVertexNormals();
  geoCache.set(key, g); return g;
}
const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.26, 16); wheelGeo.rotateZ(Math.PI / 2);
const rimGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.27, 10); rimGeo.rotateZ(Math.PI / 2);
const wheelOne = (() => { const a = wheelGeo.toNonIndexed(), b = rimGeo.toNonIndexed(); const col = []; for (let i = 0; i < a.attributes.position.count; i++) col.push(0.06, 0.06, 0.06); for (let i = 0; i < b.attributes.position.count; i++) col.push(0.7, 0.72, 0.75); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...a.attributes.position.array, ...b.attributes.position.array], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([...a.attributes.normal.array, ...b.attributes.normal.array], 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g; })();
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 });
const boxG = new THREE.BoxGeometry(1, 1, 1);
function bx(parent, mat, w, h, d, x, y, z) { const m = new THREE.Mesh(boxG, mat); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }

const PROFILES = {
  sedan: { len: 4.5, w: 1.72, lower: [[-2.25, 0.42], [-2.25, 0.88], [-2.05, 1.02], [-1.4, 1.06], [0.95, 1.05], [1.95, 0.93], [2.25, 0.78], [2.25, 0.42]], cabin: [[-1.38, 1.03], [-0.92, 1.42], [0.28, 1.44], [0.92, 1.03]], roof: [[-0.9, 1.41], [0.27, 1.43], [0.25, 1.49], [-0.86, 1.47]], wheelZ: [1.4, -1.4] },
  hatch: { len: 3.9, w: 1.68, lower: [[-1.95, 0.42], [-1.95, 1.0], [-1.85, 1.07], [0.8, 1.04], [1.65, 0.92], [1.95, 0.76], [1.95, 0.42]], cabin: [[-1.86, 1.05], [-1.62, 1.44], [0.2, 1.46], [0.8, 1.04]], roof: [[-1.6, 1.43], [0.19, 1.45], [0.17, 1.51], [-1.56, 1.49]], wheelZ: [1.25, -1.2] },
  pickup: { len: 5.0, w: 1.8, lower: [[-2.5, 0.48], [-2.5, 1.1], [-0.7, 1.1], [-0.7, 1.12], [0.9, 1.12], [1.95, 1.0], [2.5, 0.85], [2.5, 0.48]], cabin: [[-0.68, 1.1], [-0.6, 1.62], [0.3, 1.64], [0.9, 1.1]], roof: [[-0.6, 1.61], [0.29, 1.63], [0.27, 1.69], [-0.58, 1.67]], wheelZ: [1.6, -1.55], bed: true },
};

// kind: sedan | hatch | pickup | taxi | police | bus ; colors {body, stripe}
export function makeCarModel(kind, body, stripe) {
  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const tilt = new THREE.Group(); root.add(tilt); // body roll / pitch
  const wheels = [];
  if (kind === 'bus') {
    const L = 11, W = 2.5, H = 3.0;
    bx(tilt, paint(body), W, H - 0.5, L, 0, 0.45 + (H - 0.5) / 2, 0);
    bx(tilt, VM.glass, W + 0.02, 0.95, L - 1.2, 0, 2.0, -0.2);
    bx(tilt, VM.glass, W - 0.2, 1.1, 0.04, 0, 2.0, L / 2 + 0.01);
    bx(tilt, paint(stripe), W + 0.03, 0.35, L, 0, 1.1, 0);
    bx(tilt, VM.head, 0.4, 0.2, 0.05, 0.85, 0.8, L / 2 + 0.02); bx(tilt, VM.head, 0.4, 0.2, 0.05, -0.85, 0.8, L / 2 + 0.02);
    const brake = VM.tailOff.clone(); bx(tilt, brake, 0.35, 0.25, 0.05, 0.9, 0.9, -L / 2 - 0.02); bx(tilt, brake, 0.35, 0.25, 0.05, -0.9, 0.9, -L / 2 - 0.02);
    for (const z of [3.6, -3.4]) for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(s * 1.1, 0.48, z); const t = new THREE.Mesh(wheelOne, wheelMat); t.scale.set(1.2, 1.35, 1.35); w.add(t); tilt.add(w); wheels.push({ g: w, front: z > 0 }); }
    bakeGroup(tilt); root.userData = { tilt, wheels, brake, len: L, r: 3.2 };
    return root;
  }
  const pk = kind === 'pickup' ? 'pickup' : kind === 'hatch' ? 'hatch' : 'sedan';
  const P = PROFILES[pk];
  const bodyM = new THREE.Mesh(extrudeProfile(P.lower, P.w, 0.1), paint(body)); bodyM.castShadow = true; tilt.add(bodyM);
  const glass = new THREE.Mesh(extrudeProfile(P.cabin, P.w - 0.14, 0), VM.glass); tilt.add(glass);
  const roof = new THREE.Mesh(extrudeProfile(P.roof, P.w - 0.16, 0.03), paint(kind === 'taxi' ? '#ffd23f' : body)); roof.castShadow = true; tilt.add(roof);
  const hz = P.len / 2;
  bx(tilt, VM.dark, P.w + 0.1, 0.22, 0.18, 0, 0.5, hz + 0.08); bx(tilt, VM.dark, P.w + 0.1, 0.22, 0.18, 0, 0.5, -hz - 0.08); // bumpers
  bx(tilt, VM.head, 0.42, 0.14, 0.06, P.w / 2 - 0.3, 0.8, hz + 0.08); bx(tilt, VM.head, 0.42, 0.14, 0.06, -P.w / 2 + 0.3, 0.8, hz + 0.08);
  const brake = VM.tailOff.clone();
  bx(tilt, brake, 0.38, 0.14, 0.06, P.w / 2 - 0.28, 0.86, -hz - 0.1); bx(tilt, brake, 0.38, 0.14, 0.06, -P.w / 2 + 0.28, 0.86, -hz - 0.1);
  bx(tilt, VM.chrome, 0.7, 0.12, 0.04, 0, 0.72, hz + 0.1);
  if (stripe && kind !== 'taxi') bx(tilt, paint(stripe), P.w + 0.22, 0.16, P.len * 0.62, 0, 0.78, -0.1);
  if (P.bed) { bx(tilt, paint(body), 0.1, 0.42, 1.75, P.w / 2 + 0.05, 1.3, -1.6); bx(tilt, paint(body), 0.1, 0.42, 1.75, -P.w / 2 - 0.05, 1.3, -1.6); bx(tilt, paint(body), P.w + 0.2, 0.42, 0.1, 0, 1.3, -2.5); bx(tilt, VM.dark, P.w, 0.05, 1.7, 0, 1.12, -1.6); }
  if (kind === 'taxi') { const s = bx(tilt, new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffc000, emissiveIntensity: 0.4 }), 0.7, 0.22, 0.32, 0, 1.62, -0.3); s.castShadow = false; }
  let lights = null;
  if (kind === 'police') { lights = [bx(tilt, VM.lightR, 0.55, 0.16, 0.3, 0.32, 1.57, -0.3), bx(tilt, VM.lightB, 0.55, 0.16, 0.3, -0.32, 1.57, -0.3)]; bx(tilt, VM.dark, 1.3, 0.06, 0.34, 0, 1.49, -0.3); }
  for (const z of P.wheelZ) for (const s of [-1, 1]) { const w = new THREE.Group(); w.position.set(s * (P.w / 2 - 0.02), 0.35, z); const t = new THREE.Mesh(wheelOne, wheelMat); t.castShadow = true; w.add(t); tilt.add(w); wheels.push({ g: w, front: z > 0 }); }
  bakeGroup(tilt, lights || []); root.userData = { tilt, wheels, brake, len: P.len, r: P.len > 4.6 ? 2.4 : P.len < 4 ? 1.9 : 2.15, lights };
  return root;
}
export function makeMotoModel(body, riders) {
  const root = new THREE.Group(); root.rotation.order = 'YXZ'; const tilt = new THREE.Group(); root.add(tilt);
  const wheels = [];
  for (const z of [0.82, -0.78]) { const w = new THREE.Group(); w.position.set(0, 0.34, z); const t = new THREE.Mesh(wheelOne, wheelMat); t.scale.set(0.5, 1, 1); w.add(t); tilt.add(w); wheels.push({ g: w, front: z > 0 }); }
  bx(tilt, paint(body), 0.42, 0.42, 1.25, 0, 0.78, 0.05); bx(tilt, VM.dark, 0.36, 0.14, 0.9, 0, 1.06, -0.25); bx(tilt, VM.chrome, 0.75, 0.06, 0.06, 0, 1.28, 0.7); bx(tilt, VM.head, 0.22, 0.2, 0.08, 0, 1.05, 0.85);
  const brake = VM.tailOff.clone(); bx(tilt, brake, 0.18, 0.1, 0.05, 0, 0.98, -0.72);
  for (const r of riders) { const m = new THREE.MeshStandardMaterial({ color: r.shirt, roughness: 0.8 }); const s = r.s;
    bx(tilt, m, 0.48 * s, 0.6 * s, 0.3 * s, 0, 1.1 + 0.32 * s, r.z); const head = bx(tilt, rpick(VM.skin), 0.32 * s, 0.32 * s, 0.32 * s, 0, 1.1 + 0.82 * s, r.z);
    bx(tilt, new THREE.MeshStandardMaterial({ color: r.helmet || '#2a1d15', roughness: 0.5 }), 0.36 * s, 0.16 * s, 0.36 * s, 0, 1.1 + 1.0 * s, r.z); head.castShadow = true; }
  bakeGroup(tilt); root.userData = { tilt, wheels, brake, len: 2, r: 1.15, moto: true };
  return root;
}

// ---------- physics ----------
export class Vehicle {
  constructor(kind, mesh, o = {}) {
    Object.assign(this, { kind, mesh, x: 0, z: 0, a: 0, vx: 0, vz: 0, spd: 0, y: 0, maxF: 52, accel: 24, r: mesh.userData.r || 2.1, stuckT: 0, revT: 0, revSteer: 0, navT: 0, navNode: null, frozen: false, ai: null, stun: 0, grab: 0, moto: !!mesh.userData.moto, roll: 0, pitch: 0, wheelRot: 0, braking: false, steer: 0, damage: 0 }, o);
  }
}
export function makeDriving(world, fx) {
  let wet = 0;
  function driveStep(v, thr, st, hb, dt) {
    const fx_ = Math.sin(v.a), fz_ = Math.cos(v.a);
    let vf = v.vx * fx_ + v.vz * fz_, vl = v.vx * fz_ - v.vz * fx_;
    const prevVf = vf;
    if (thr > 0) vf += thr * v.accel * (vf < -0.5 ? 2.2 : 1) * dt;
    else if (thr < 0) vf += thr * v.accel * (vf > 0.5 ? 1.9 - wet * 0.6 : 0.55) * dt;
    else vf -= Math.sign(vf) * Math.min(Math.abs(vf), 4 * dt);
    vf -= vf * 0.08 * dt;
    if (hb) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 9 * dt);
    vf = clamp(vf, -14, v.maxF * (1 - v.damage * 0.4));
    const latBefore = vl;
    vl *= Math.exp(-(hb ? 1.0 : 7.5 - wet * 3.5) * dt);
    const spF = clamp(vf / 9, -1, 1);
    v.steer += (st - v.steer) * Math.min(1, 8 * dt);
    const turn = v.steer * (hb ? 2.4 : 1.75) * (v.moto ? 1.15 : 1) * spF * (1 - Math.min(Math.abs(vf) / v.maxF, 1) * 0.35);
    v.a += turn * dt;
    const nfx = Math.sin(v.a), nfz = Math.cos(v.a);
    v.vx = nfx * vf + nfz * vl; v.vz = nfz * vf - nfx * vl;
    v.x += v.vx * dt; v.z += v.vz * dt;
    const imp = world.collide(v, v.r);
    v.spd = v.vx * nfx + v.vz * nfz;
    // visual dynamics
    v.roll += (clamp(-turn * Math.abs(vf) * 0.012, -0.12, 0.12) - v.roll) * Math.min(1, 6 * dt);
    v.pitch += (clamp(-(vf - prevVf) / dt * 0.006, -0.06, 0.06) - v.pitch) * Math.min(1, 6 * dt);
    v.braking = thr < 0 && vf > 1 || hb;
    v.drift = Math.abs(latBefore) > 4 && Math.abs(vf) > 8;
    return imp;
  }
  function stepDyn(v, thr, st, hb, dt) {
    const n = Math.max(1, Math.ceil(Math.hypot(v.vx, v.vz) * dt / 1.2)); let imp = 0;
    for (let i = 0; i < n; i++) imp = Math.max(imp, driveStep(v, thr, st, hb, dt / n));
    return imp;
  }
  function placeMesh(v, dt) {
    const y = world.heightAt(v); v.y = y;
    v.mesh.position.set(v.x, y, v.z); v.mesh.rotation.y = v.a;
    const fx_ = Math.sin(v.a), fz_ = Math.cos(v.a);
    const save = v.onBridge; const f = { x: v.x + fx_ * 2, z: v.z + fz_ * 2, onBridge: save }, b = { x: v.x - fx_ * 2, z: v.z - fz_ * 2, onBridge: save };
    const yf = world.heightAt(f), yb = world.heightAt(b);
    v.mesh.rotation.x = -Math.atan2(yf - yb, 4);
    const ud = v.mesh.userData;
    if (v.moto) v.mesh.rotation.z = clamp(v.roll * 3, -0.45, 0.45);
    else if (ud.tilt) { ud.tilt.rotation.z = v.roll; ud.tilt.rotation.x = v.pitch; }
    v.wheelRot += (v.spd || 0) * dt / 0.35;
    if (ud.wheels) for (const w of ud.wheels) { w.g.rotation.x = v.wheelRot; w.g.rotation.y = w.front ? (v.steer || 0) * 0.45 : 0; }
    if (ud.brake) ud.brake.emissiveIntensity = v.braking ? 3.5 : 0.35;
  }
  function aiDrive(v, tx, tz, dt) {
    if (v.revT > 0) { v.revT -= dt; return stepDyn(v, -1, v.revSteer, false, dt); }
    const want = Math.atan2(tx - v.x, tz - v.z), diff = wrapA(want - v.a);
    const st = clamp(diff * 2.2, -1, 1);
    let thr = 1; if (Math.abs(diff) > 1.2 && Math.abs(v.spd) > 16) thr = -0.6;
    const hb = Math.abs(diff) > 0.9 && Math.abs(v.spd) > 20;
    const imp = stepDyn(v, thr, st, hb, dt);
    if (Math.abs(v.spd) < 2.5) { v.stuckT += dt; if (v.stuckT > 1) { v.revT = 0.9; v.revSteer = -st; v.stuckT = 0; } } else v.stuckT = 0;
    return imp;
  }
  function navTarget(v, tx, tz, dt) {
    if (Math.hypot(tx - v.x, tz - v.z) < 35) return [tx, tz];
    v.navT -= dt;
    if (v.navT <= 0 || v.navNode == null) {
      v.navT = 0.6; const G = world.G; const p = world.bfs(world.driveNode(v.x, v.z), world.driveNode(tx, tz));
      v.navNode = p.length > 1 && Math.hypot(G.nodes[p[0]].x - v.x, G.nodes[p[0]].z - v.z) < 14 ? p[1] : p[0];
    }
    const n = world.G.nodes[v.navNode]; return [n.x, n.z];
  }
  return { driveStep, stepDyn, placeMesh, aiDrive, navTarget, setWet(w) { wet = w; } };
}

// ---------- traffic on the street graph ----------
const TCOLS = ['#e8e4dc', '#2b2f3a', '#b8352e', '#3d6fb6', '#d9a441', '#6a8f5a', '#8a8f98', '#f0f0f0', '#5b3c8c', '#c96a2a', '#1f1f1f', '#a7c7d8', '#7a1f2a'];
const SHIRTS = ['#e9566f', '#2f5d8a', '#f2c94c', '#5fa04a', '#ffffff', '#9b5cff', '#ff7a2f', '#2fb5b5', '#d4231c', '#11873f'];
export class Traffic {
  constructor(world, scene, driving, count) { Object.assign(this, { world, scene, driving, count, cars: [], t: 0 }); }
  newModel() {
    const r = Math.random();
    if (r < 0.2) { const n = Math.random() < 0.55 ? 3 : Math.random() < 0.5 ? 2 : 1; const riders = [{ shirt: rpick(SHIRTS), z: -0.1, s: 1, helmet: rpick(['#111', '#d8333a', '#2f5d8a', '#eee']) }]; if (n >= 2) riders.push({ shirt: rpick(SHIRTS), z: -0.6, s: 0.95 }); if (n >= 3) riders.push({ shirt: rpick(SHIRTS), z: 0.4, s: 0.6 }); const col = rpick(TCOLS); return { mesh: makeMotoModel(col, riders), moto: true, col, family: n }; }
    if (r < 0.26) return { mesh: makeCarModel('bus', rpick(['#f2c230', '#e8e4dc', '#2f7ac0']), rpick(['#d8333a', '#2f5d8a'])), bus: true };
    if (r < 0.36) return { mesh: makeCarModel('taxi', '#1f1f1f') };
    const kind = r < 0.55 ? 'hatch' : r < 0.7 ? 'pickup' : 'sedan'; const col = rpick(TCOLS);
    return { mesh: makeCarModel(kind, col), col, kind };
  }
  spawn(focus, near) {
    const G = this.world.G; let ei = -1;
    for (let tries = 0; tries < 30; tries++) {
      const ang = Math.random() * Math.PI * 2, d = near ? 40 + Math.random() * 300 : 170 + Math.random() * 220;
      const ni = this.world.driveNode(focus.x + Math.cos(ang) * d, focus.z + Math.sin(ang) * d); if (ni < 0) continue;
      const opts = G.nodes[ni].edges.filter(k => this.world.drivable(G.edges[k]) && !G.edges[k].bridge); if (!opts.length) continue;
      ei = rpick(opts); break;
    }
    if (ei < 0) return;
    const e = G.edges[ei]; const dir = e.oneway ? 1 : (Math.random() < 0.5 ? 1 : -1);
    const m = this.newModel(); this.scene.add(m.mesh);
    const c = { kind: 'traffic', mesh: m.mesh, moto: !!m.moto, bus: !!m.bus, col: m.col, family: m.family, ei, dir, s: Math.random() * e.len, v: 0, cruise: e.speed * (0.8 + Math.random() * 0.35), lane: 0, x: 0, z: 0, a: 0, r: m.mesh.userData.r, stun: 0, wait: 0, ignore: 0, roll: 0, pitch: 0, wheelRot: 0, steer: 0, spd: 0, vx: 0, vz: 0 };
    this.place(c, true); this.cars.push(c);
  }
  laneOff(e) { return e.oneway ? Math.min(e.w / 4, 1.8) : e.w / 4; }
  place(c, snap) {
    const e = this.world.G.edges[c.ei]; const s = c.dir > 0 ? c.s : e.len - c.s; const p = this.world.edgePointAt(e, s);
    const ux = p.ux * c.dir, uz = p.uz * c.dir; const off = this.laneOff(e);
    const tx = p.x - uz * off, tz = p.z + ux * off;
    if (!snap && Math.hypot(tx - c.x, tz - c.z) > 3) { c.x += (tx - c.x) * 0.25; c.z += (tz - c.z) * 0.25; } else { c.x = tx; c.z = tz; }
    const want = Math.atan2(ux, uz); if (snap) c.a = want; else c.a += wrapA(want - c.a) * 0.25;
    c.ux = ux; c.uz = uz;
  }
  remove(c) { this.scene.remove(c.mesh); const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1); }
  update(dt, focus, obstacles, siesta) {
    const G = this.world.G; const target = Math.round(this.count * (siesta ? 0.45 : 1));
    this.t -= dt; if (this.t <= 0) { this.t = 0.25; if (this.cars.length < target) this.spawn(focus, this.cars.length < target * 0.5); }
    for (const c of this.cars.slice()) {
      const dF = Math.hypot(c.x - focus.x, c.z - focus.z);
      if (dF > 480 || (this.cars.length > target && dF > 250)) { this.remove(c); continue; }
      const e = G.edges[c.ei];
      if (c.stun > 0) { c.stun -= dt; c.v = 0; }
      else {
        let blocked = false, byCar = false;
        const look = c.bus ? 14 : 11;
        const check = (o, isCar) => { const rx = o.x - c.x, rz = o.z - c.z; if (rx * rx + rz * rz > 200) return; const ah = rx * c.ux + rz * c.uz; if (ah < 0.5 || ah > look) return; if (Math.abs(rx * (-c.uz) + rz * c.ux) < 2.4) { blocked = true; if (isCar) byCar = true; } };
        for (const o of obstacles) check(o, false);
        if (c.ignore <= 0) for (const o of this.cars) if (o !== c) check(o, true);
        if (c.ignore > 0) c.ignore -= dt;
        if (blocked) { c.wait += dt; if (byCar && c.wait > 3) { c.ignore = 1.5; c.wait = 0; } } else c.wait = 0;
        const flood = this.world.inFlood ? this.world.inFlood(c.x, c.z) : false;
        const tgt = blocked ? 0 : c.cruise * (flood ? 0.4 : 1);
        c.v += clamp(tgt - c.v, -30 * dt, 6 * dt);
        c.s += c.v * dt;
        if (c.s >= e.len) {
          const ni = c.dir > 0 ? e.b : e.a; const node = G.nodes[ni];
          let opts = node.edges.filter(k => k !== c.ei && this.world.drivable(G.edges[k]) && (!G.edges[k].oneway || G.edges[k].a === ni) && !(this.world.edgeBlocked && this.world.edgeBlocked(k)));
          if (!opts.length) opts = node.edges.filter(k => this.world.drivable(G.edges[k]) && (!G.edges[k].oneway || G.edges[k].a === ni));
          if (!opts.length) { this.remove(c); continue; }
          const k = rpick(opts); const ne = G.edges[k]; c.s -= e.len; c.ei = k; c.dir = ne.a === ni ? 1 : -1; c.cruise = ne.speed * (0.8 + Math.random() * 0.35);
        }
      }
      const px = c.x, pz = c.z;
      this.place(c, false);
      c.spd = c.v; c.vx = (c.x - px) / Math.max(dt, 1e-3); c.vz = (c.z - pz) / Math.max(dt, 1e-3);
      c.braking = c.v < c.cruise * 0.5;
      this.driving.placeMesh(c, dt);
    }
  }
}

// ---------- skid marks ----------
export function makeSkids(scene) {
  const N = 600; const geo = new THREE.PlaneGeometry(0.28, 1); geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), N);
  mesh.count = 0; mesh.frustumCulled = false; scene.add(mesh); let k = 0;
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  return { add(v) { const fx = Math.sin(v.a), fz = Math.cos(v.a); Q.setFromAxisAngle(up, v.a);
      for (const s of [-1, 1]) { V.set(v.x + fz * 0.8 * s - fx * 1.3, v.y + 0.09, v.z - fx * 0.8 * s - fz * 1.3); M4.compose(V, Q, S); mesh.setMatrixAt(k, M4); k = (k + 1) % N; mesh.count = Math.max(mesh.count, k); }
      mesh.instanceMatrix.needsUpdate = true; } };
}
