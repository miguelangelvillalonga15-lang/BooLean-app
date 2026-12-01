// People: character model, pedestrians on real sidewalks, special NPCs, chipá vendor on a bicycle.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { wrapA } from './vehicles.js';

const rpick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const matCache = new Map();
const mat = c => { if (!matCache.has(c)) matCache.set(c, new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })); return matCache.get(c); };
const RB = new RoundedBoxGeometry(1, 1, 1, 2, 0.18);
const HEAD = new THREE.SphereGeometry(0.5, 14, 10);
function part(parent, geo, c, w, h, d, x, y, z) { const m = new THREE.Mesh(geo, typeof c === 'string' ? mat(c) : c); m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; }
const PMAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
const _c = new THREE.Color();
// merge a group's direct colored meshes into one vertex-colored mesh
function bakeColors(group) {
  const pos = [], nor = [], col = []; const rm = [];
  for (const o of group.children) { if (!o.isMesh) continue; o.updateMatrix(); const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrix); _c.copy(o.material.color); const n = g.attributes.position.count; pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); for (let i = 0; i < n; i++) col.push(_c.r, _c.g, _c.b); rm.push(o); }
  for (const o of rm) group.remove(o);
  if (!pos.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeBoundingSphere();
  const m = new THREE.Mesh(g, PMAT); m.castShadow = true; group.add(m); return m;
}

export const SKINS = ['#f0c8a0', '#e8b98f', '#d6a47a', '#c99a6e', '#a97850', '#8a5a3a'];
const HAIRS = ['#2a1d15', '#3d2a1a', '#111111', '#6b4a2a', '#c9a36b', '#8a8a8a', '#5a2a1a'];
export const SHIRTS = ['#e9566f', '#2f5d8a', '#f2c94c', '#5fa04a', '#ffffff', '#9b5cff', '#ff7a2f', '#2fb5b5', '#d4231c', '#11873f', '#444a55', '#f4a6c4', '#7ac0e0', '#c9b98a'];
const PANTS = ['#2b3a55', '#3a3a40', '#6b5a45', '#1f2a44', '#7a6a55', '#2a2a2a', '#4a5a7a', '#5a4030'];

export function makePerson(o = {}) {
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const body = new THREE.Group(); g.add(body);
  const female = o.female ?? Math.random() < 0.5;
  const shirt = o.shirt || rpick(SHIRTS), pants = o.pants || rpick(PANTS), skin = o.skin || rpick(SKINS), hair = o.hair || (o.old ? rpick(['#bdbdbd', '#e0e0e0', '#8a8a8a']) : rpick(HAIRS));
  const wide = o.wide ?? (0.9 + Math.random() * 0.35);
  const legL = new THREE.Group(); legL.position.set(0.15, 0.9, 0); part(legL, RB, pants, 0.24, 0.92, 0.28, 0, -0.45, 0); part(legL, RB, '#2a2a2a', 0.26, 0.12, 0.38, 0, -0.88, 0.05); body.add(legL);
  const legR = new THREE.Group(); legR.position.set(-0.15, 0.9, 0); part(legR, RB, pants, 0.24, 0.92, 0.28, 0, -0.45, 0); part(legR, RB, '#2a2a2a', 0.26, 0.12, 0.38, 0, -0.88, 0.05); body.add(legR);
  part(body, RB, shirt, 0.6 * wide, 0.72, 0.34 * wide, 0, 1.27, 0);
  if (female && !o.noSkirt && Math.random() < 0.4) part(body, RB, pants, 0.64 * wide, 0.42, 0.4 * wide, 0, 0.82, 0);
  part(body, RB, skin, 0.16, 0.14, 0.16, 0, 1.68, 0);
  const head = part(body, HEAD, skin, 0.42, 0.46, 0.42, 0, 1.92, 0);
  part(body, RB, hair, 0.45, 0.16, 0.45, 0, 2.12, -0.02);
  if (female && !o.short) part(body, RB, hair, 0.44, 0.5, 0.14, 0, 1.86, -0.2);
  part(body, HEAD, '#111', 0.05, 0.06, 0.03, 0.1, 1.96, 0.205); part(body, HEAD, '#111', 0.05, 0.06, 0.03, -0.1, 1.96, 0.205);
  const armL = new THREE.Group(); armL.position.set(0.34 * wide + 0.08, 1.58, 0); part(armL, RB, shirt, 0.18, 0.6, 0.2, 0, -0.28, 0); part(armL, RB, skin, 0.15, 0.16, 0.16, 0, -0.64, 0); body.add(armL);
  const armR = new THREE.Group(); armR.position.set(-0.34 * wide - 0.08, 1.58, 0); part(armR, RB, shirt, 0.18, 0.6, 0.2, 0, -0.28, 0); part(armR, RB, skin, 0.15, 0.16, 0.16, 0, -0.64, 0); body.add(armR);
  if (o.hat) { part(body, RB, o.hat, 0.68, 0.05, 0.68, 0, 2.17, 0); part(body, RB, o.hat, 0.42, 0.22, 0.42, 0, 2.28, 0); }
  if (o.cap) { part(body, RB, o.cap, 0.47, 0.14, 0.47, 0, 2.17, 0); part(body, RB, o.cap, 0.36, 0.04, 0.24, 0, 2.12, 0.26); }
  if (o.vest) part(body, RB, o.vest, 0.64 * wide, 0.5, 0.38 * wide, 0, 1.3, 0);
  if (o.feather) { part(body, RB, o.feather, 0.08, 0.9, 0.08, 0.12, 2.6, -0.05); part(body, RB, o.feather2 || o.feather, 0.08, 1.1, 0.08, 0, 2.7, -0.05); part(body, RB, o.feather, 0.08, 0.9, 0.08, -0.12, 2.6, -0.05); }
  if (o.old) { body.rotation.x = 0.12; const cane = part(armR, RB, '#5a3a20', 0.05, 0.9, 0.05, 0, -0.95, 0.08); cane.castShadow = false; }
  for (const grp of [body, legL, legR, armL, armR]) bakeColors(grp);
  const scale = o.scale ?? (o.kid ? 0.6 : 0.82 + Math.random() * 0.12);
  g.scale.setScalar(scale);
  return { g, body, head, legL, legR, armL, armR, phase: Math.random() * 6, shirt };
}
export function animPerson(p, speed, dt) {
  p.phase += speed * dt * 1.8; const s = Math.sin(p.phase) * Math.min(1, speed / 2) * 0.7;
  p.legL.rotation.x = s; p.legR.rotation.x = -s; p.armL.rotation.x = -s * 0.8; p.armR.rotation.x = s * 0.8;
  p.body.position.y = Math.abs(Math.cos(p.phase)) * Math.min(1, speed / 3) * 0.05;
}

export const PED_LINES = ['¡Qué calor, che!', '¿Viste el carpincho que cruzó la Costanera? Ni miró.', 'En la siesta no se molesta, mitaí.', '¿Un tereré? No, gracias, ya tomé como seis.', 'Dicen que de noche anda el Pombero por el río...', 'Este sábado hay Carnaval. No me lo pierdo.', 'Los de Resistencia dicen que su puente es más lindo. Es el mismo puente.', '¡Ndeee, mirá vos!', 'Boca Unidos es el más grande, lo sabe todo el mundo.', 'Mandiyú tuvo al Diego de técnico. ¿Qué más querés?', 'Si vas a la peatonal, andá caminando, que la policía no perdona.', 'El chipá del de la bici es el mejor de Corrientes.', 'Con este calor se derrite el asfalto.', 'Mi abuelo bailaba chamamé en la Costanera.', 'Cuidado con los trapitos, che.', '¿Escuchaste FM Sapucai? Pasan chamamé todo el día.', 'Si se larga a llover, la calle se inunda en dos minutos.', 'En la 3 de Abril no se puede estacionar ni con un monopatín.', 'En el Libertad todos saben todo. Sobre todo La Doña.', 'Che, ¿vos no sos el que salió en el noticiero?'];
export const HIT_LINES = ['¡Eh, cuidado!', '¡Ay! ¿No ves por dónde vas?', '¡Mirá dónde manejás, che!', '¡Casi me pisás!', '¡Te voy a denunciar, sinvergüenza!'];
export const FLEE_LINES = ['¡Eh! ¡Mi auto!', '¡Me lo robaron, che!', '¡Ladrón! ¡Andá a laburar!', '¡Avisen a la policía!'];

// ---------- pedestrians ----------
export class Peds {
  constructor(world, scene, count) { Object.assign(this, { world, scene, count, list: [], t: 0 }); }
  sidewalkPos(p) {
    const e = this.world.G.edges[p.ei]; const s = p.dir > 0 ? p.s : e.len - p.s; const q = this.world.edgePointAt(e, s);
    const off = (e.w / 2 + 1.3) * p.side; return { x: q.x - q.uz * off, z: q.z + q.ux * off, ux: q.ux * p.dir, uz: q.uz * p.dir };
  }
  spawn(focus) {
    const G = this.world.G;
    for (let tries = 0; tries < 20; tries++) {
      const ang = Math.random() * Math.PI * 2, d = 50 + Math.random() * 140;
      const ni = this.world.nearestNode(focus.x + Math.cos(ang) * d, focus.z + Math.sin(ang) * d); if (ni < 0) continue;
      const opts = G.nodes[ni].edges.filter(k => !G.edges[k].bridge && (!G.edges[k].dirt || Math.random() < 0.5)); if (!opts.length) continue;
      const ei = rpick(opts); const e = G.edges[ei];
      const kid = Math.random() < 0.1, old = !kid && Math.random() < 0.1;
      const person = makePerson({ kid, old });
      const p = { kind: 'ped', p: person, ei, dir: Math.random() < 0.5 ? 1 : -1, side: Math.random() < 0.5 ? 1 : -1, s: Math.random() * e.len, speed: old ? 0.8 : kid ? 1.8 : 1.2 + Math.random() * 0.5, state: 'walk', t: 0, x: 0, z: 0, a: 0, vx: 0, vz: 0, name: person.g.scale.x < 0.7 ? 'Gurí' : old ? 'Abuelo' : 'Vecino', lines: PED_LINES, talkable: true };
      if (e.ped) p.side = (Math.random() - 0.5) * 2 * (e.w / 2 - 1) / (e.w / 2 + 1.3);
      const q = this.sidewalkPos(p); p.x = q.x; p.z = q.z; p.a = Math.atan2(q.ux, q.uz);
      this.scene.add(person.g); this.list.push(p); return p;
    }
  }
  addTemp(x, z, from, name) { const person = makePerson({}); const p = { kind: 'ped', p: person, temp: true, x, z, a: 0, vx: 0, vz: 0, state: 'flee', t: 4, fx: from.x, fz: from.z, speed: 6, name, talkable: false }; this.scene.add(person.g); this.list.push(p); return p; }
  remove(p) { this.scene.remove(p.p.g); const i = this.list.indexOf(p); if (i >= 0) this.list.splice(i, 1); }
  update(dt, focus, siesta, ctrl, groundY) {
    const target = Math.round(this.count * (siesta ? 0.3 : 1));
    this.t -= dt; if (this.t <= 0) { this.t = 0.2; if (this.list.filter(p => !p.temp).length < target) this.spawn(focus); }
    for (const p of this.list.slice()) {
      const d = Math.hypot(p.x - focus.x, p.z - focus.z);
      if (d > 230 && p.state !== 'down') { this.remove(p); continue; }
      const g = p.p.g;
      if (p.state === 'down') { p.t -= dt; g.rotation.x = -Math.PI / 2; if (p.t <= 0) { g.rotation.x = 0; p.state = 'flee'; p.t = 3; } }
      else if (p.state === 'flee') {
        p.t -= dt; const dx = p.x - (p.fx ?? p.x + 1), dz = p.z - (p.fz ?? p.z); const L = Math.hypot(dx, dz) || 1;
        p.vx = dx / L * 6; p.vz = dz / L * 6; p.x += p.vx * dt; p.z += p.vz * dt; this.world.collide(p, 0.4); p.a = Math.atan2(dx, dz); animPerson(p.p, 6, dt);
        if (p.t <= 0) { if (p.temp) { this.remove(p); continue; } this.remove(p); continue; }
      }
      else if (p.state === 'talk') { p.t -= dt; p.a += wrapA(Math.atan2(ctrl.x - p.x, ctrl.z - p.z) - p.a) * Math.min(1, 6 * dt); animPerson(p.p, 0, dt); if (p.t <= 0) p.state = 'walk'; }
      else if (p.state === 'walk') {
        const e = this.world.G.edges[p.ei]; p.s += p.speed * dt;
        if (p.s >= e.len) {
          const G = this.world.G; const ni = p.dir > 0 ? e.b : e.a; const opts = G.nodes[ni].edges.filter(k => k !== p.ei && !G.edges[k].bridge);
          if (!opts.length) { p.dir = -p.dir; p.s = 0; p.side = -p.side; }
          else { const k = rpick(opts); const ne = G.edges[k]; p.ei = k; p.dir = ne.a === ni ? 1 : -1; p.s = 0; if (ne.ped) p.side = clamp(p.side, -0.6, 0.6); else if (Math.abs(p.side) < 1) p.side = p.side < 0 ? -1 : 1; }
        }
        const q = this.sidewalkPos(p);
        const dx = q.x - p.x, dz = q.z - p.z; const L = Math.hypot(dx, dz);
        if (L > 0.05) { const m = Math.min(L, p.speed * dt * 3); p.x += dx / L * m; p.z += dz / L * m; p.a += wrapA(Math.atan2(dx, dz) - p.a) * Math.min(1, 8 * dt); }
        animPerson(p.p, p.speed, dt);
      }
      g.visible = d < 170;
      g.position.set(p.x, groundY(p), p.z); g.rotation.y = p.a;
    }
  }
}

// ---------- chipá vendor on a bicycle ----------
export function makeVendor(world, scene, textSprite) {
  const g = new THREE.Group(); g.rotation.order = 'YXZ'; scene.add(g);
  const bm = new THREE.MeshStandardMaterial({ color: 0x2f8ad8, metalness: 0.6, roughness: 0.4 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
  const wgeo = new THREE.TorusGeometry(0.34, 0.05, 6, 18); wgeo.rotateY(Math.PI / 2);
  const w1 = new THREE.Mesh(wgeo, tire); w1.position.set(0, 0.36, 0.75); const w2 = new THREE.Mesh(wgeo, tire); w2.position.set(0, 0.36, -0.75); g.add(w1, w2);
  const add = (w, h, d, x, y, z, m) => { const k = new THREE.Mesh(RB, m); k.scale.set(w, h, d); k.position.set(x, y, z); k.castShadow = true; g.add(k); return k; };
  add(0.07, 0.07, 1.45, 0, 0.75, 0, bm); add(0.07, 0.6, 0.07, 0, 0.95, -0.4, bm); add(0.07, 0.55, 0.07, 0, 1.0, 0.6, bm); add(0.7, 0.05, 0.05, 0, 1.27, 0.6, bm);
  add(0.82, 0.5, 0.62, 0, 1.05, 1.12, new THREE.MeshStandardMaterial({ color: 0xf2e2c2, roughness: 0.9 })); add(0.86, 0.07, 0.66, 0, 1.32, 1.12, new THREE.MeshStandardMaterial({ color: 0xd8333a }));
  const p = makePerson({ shirt: '#ffffff', pants: '#2b3a55', hat: '#f2e2a0', female: false, scale: 0.85 }); p.g.position.set(0, 0.32, -0.2); g.add(p.g);
  const shout = textSprite('¡Chipá caliente!', 6, '#fff4e2', '#b2245f'); shout.position.set(0, 3.8, 0); shout.visible = false; g.add(shout);
  const v = { kind: 'vendor', g, p, shout, x: 0, z: 0, a: 0, vx: 0, vz: 0, ei: -1, dir: 1, s: 0, state: 'ride', t: 0, r: 0.9, name: 'El chipero' };
  // start near the Costanera
  const ce = world.costaEdges[0]; const G = world.G; v.ei = G.edges.indexOf(ce);
  v.update = (dt, siesta, focus, T) => {
    if (siesta) {
      if (v.state !== 'sleep') { v.state = 'sleep'; const pt = world.P.plaza25; v.x = pt.x + 9; v.z = pt.z + 6; v.a = 1.2; g.rotation.z = 0; }
      p.body.rotation.z = 0.25; v.shout.visible = false;
    } else {
      if (v.state === 'sleep') { v.state = 'ride'; p.body.rotation.z = 0; v.ei = G.edges.indexOf(world.costaEdges[Math.floor(Math.random() * world.costaEdges.length)]); v.s = 0; v.dir = 1; }
      if (v.state === 'down') { v.t -= dt; g.rotation.z = 1.3; if (v.t <= 0) { v.state = 'ride'; g.rotation.z = 0; } }
      else if (v.state === 'ride') {
        const e = G.edges[v.ei]; v.s += 5 * dt;
        if (v.s >= e.len) { const ni = v.dir > 0 ? e.b : e.a; const opts = G.nodes[ni].edges.filter(k => k !== v.ei && world.drivable(G.edges[k]) && !G.edges[k].bridge && (!G.edges[k].oneway || G.edges[k].a === ni));
          // stay around the center and the Costanera
          opts.sort((a, b) => { const A = G.edges[a], B = G.edges[b]; const da = Math.hypot(A.pts[0][0] - 300, A.pts[0][1] - 300), db = Math.hypot(B.pts[0][0] - 300, B.pts[0][1] - 300); return da - db; });
          const k = opts.length ? (Math.random() < 0.6 ? opts[0] : opts[Math.floor(Math.random() * opts.length)]) : v.ei; const ne = G.edges[k]; v.s = 0; v.dir = opts.length ? (ne.a === ni ? 1 : -1) : -v.dir; v.ei = k; }
        const e2 = G.edges[v.ei]; const q = world.edgePointAt(e2, v.dir > 0 ? v.s : e2.len - v.s); const ux = q.ux * v.dir, uz = q.uz * v.dir; const off = e2.w / 2 - 1.1;
        const tx = q.x - uz * off, tz = q.z + ux * off; v.x += (tx - v.x) * Math.min(1, 6 * dt); v.z += (tz - v.z) * Math.min(1, 6 * dt); v.a += wrapA(Math.atan2(ux, uz) - v.a) * Math.min(1, 6 * dt);
        animPerson(p, 3, dt); w1.rotation.x += 5 * dt / 0.34; w2.rotation.x = w1.rotation.x;
        v.shout.visible = (T % 7) < 2.5 && Math.hypot(focus.x - v.x, focus.z - v.z) < 80;
      }
    }
    g.position.set(v.x, world.heightAt(v) + (siesta ? 0.17 : 0), v.z); g.rotation.y = v.a;
  };
  return v;
}
