// Gameplay: player (car / on foot), police and wanted level, missions, NPC interactions, Flor, radio, weather, HUD, minimap, camera.
import * as THREE from 'three';
import { Vehicle, makeCarModel, makeMotoModel, makeDriving, Traffic, makeSkids, wrapA, VM } from './vehicles.js';
import { makePerson, animPerson, Peds, makeVendor, PED_LINES, HIT_LINES, FLEE_LINES } from './people.js';
import { textSprite } from './landmarks.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rpick = a => a[Math.floor(Math.random() * a.length)];
const $ = id => document.getElementById(id);

export function startGame({ gfx, world, L, isTouch, reduceMotion, save, persist }) {
  const { scene, camera } = gfx; const P = world.P; const G = world.G;
  const driving = makeDriving(world);
  const { stepDyn, placeMesh, aiDrive, navTarget } = driving;
  const skids = makeSkids(scene);
  const traffic = new Traffic(world, scene, driving, gfx.Q.post ? 34 : 24);
  const peds = new Peds(world, scene, gfx.Q.post ? 46 : 30);
  const vendor = makeVendor(world, scene, textSprite);
  const dyns = [];
  const near = (x, z, r) => { const c = ctrl(); return Math.hypot(c.x - x, c.z - z) < r; };
  const distTo = (o, x, z) => Math.hypot(o.x - x, o.z - z);
  const rp = p => world.roadPoint(p.x, p.z);
  const costaPoint = p => { let best = null, bd = 1e18; for (const e of world.costaEdges) for (let s = 0; s < e.len; s += 6) { const q = world.edgePointAt(e, s); const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (d < bd) { bd = d; best = { x: q.x, z: q.z }; } } return best; };
  const bridgeAt = (t, l = 0) => { const ux = (world.B1.x - world.B0.x) / world.BLEN, uz = (world.B1.z - world.B0.z) / world.BLEN; return { x: world.B0.x + ux * world.BLEN * t - uz * l, z: world.B0.z + uz * world.BLEN * t + ux * l }; };

  // ---------- key spots ----------
  const S = {
    start: costaPoint(P.plaza25), plaza: { x: P.plaza25.x, z: P.plaza25.z }, plazaRoad: rp(P.plaza25),
    panaderia: { x: L.panaderia.x, z: L.panaderia.z }, banco: { x: L.banco.x, z: L.banco.z }, taller: { x: L.taller.roadX, z: L.taller.roadZ }, casa: { x: L.casa.roadX, z: L.casa.roadZ }, casaDoor: { x: L.casa.x, z: L.casa.z },
    puertoC: costaPoint(P.puerto), torreC: costaPoint(P.torreCostanera), mitreC: costaPoint(P.parqueMitre), bridgeC: costaPoint(P.bridgeEast),
    plazaVera: rp(P.plazaVera), libertad: rp(P.libertad), corso: { x: L.corso.x, z: L.corso.z }, boca: L.boca.entrance, mandiyu: L.mandiyu.entrance,
    bridgeStart: bridgeAt(-0.03), chaco: bridgeAt(0.995), chacoFar: rp(bridgeAt(1.06)), catedral: rp(P.catedral), faro: costaPoint(P.faroMitre),
  };

  // ---------- player & hero ----------
  let mode = 'car', player = null, ownCar = null;
  const hero = { x: 0, z: 0, a: 0, vx: 0, vz: 0, r: 0.45, down: 0, p: null, mask: null, bag: null };
  const ctrl = () => (mode === 'car' ? player : hero);
  function makeOwnCar() {
    const gold = save.gold.length >= 10;
    const mesh = makeCarModel('sedan', gold ? '#e8b923' : '#d9cbb0', '#2f5d8a'); scene.add(mesh);
    const v = new Vehicle('player', mesh, { x: S.start.x, z: S.start.z, maxF: 54, accel: 24 }); v.own = true;
    // face along the Costanera
    const ni = world.driveNode(v.x, v.z); const e = G.edges[G.nodes[ni].edges[0]]; const q = world.edgePointAt(e, 0); v.a = Math.atan2(q.ux, q.uz);
    dyns.push(v); placeMesh(v, 0); return v;
  }
  function makeHero() { const p = makePerson({ shirt: '#e9566f', pants: '#2b3a55', skin: '#c99a6e', hair: '#2a1d15', female: false, scale: 0.88 }); scene.add(p.g); p.g.visible = false; return p; }
  function wearMask(on) { const b = hero.p.body; if (on && !hero.mask) { const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0xff4fa0 }); const k = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.3, 0.08), m); k.position.set(0, 1.96, 0.24); g.add(k); for (const [c, x] of [[0xffd23f, 0.16], [0x2fd0d0, 0], [0x9b5cff, -0.16]]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.06), new THREE.MeshStandardMaterial({ color: c })); f.position.set(x, 2.4, 0.1); g.add(f); } b.add(g); hero.mask = g; } if (!on && hero.mask) { b.remove(hero.mask); hero.mask = null; } }
  function wearBag(on) { const b = hero.p.body; if (on && !hero.bag) { const g = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.55, 0.35), new THREE.MeshStandardMaterial({ color: 0x3d6b3a })); g.position.set(0, 1.25, -0.36); b.add(g); hero.bag = g; } if (!on && hero.bag) { b.remove(hero.bag); hero.bag = null; } }

  // ---------- capybaras ----------
  const CAPY_GEO = (() => { const parts = [[1.5, 1.05, 2.3, 0, 0.95, 0, '#8d5b3b'], [1.0, 0.9, 1.05, 0, 1.3, 1.4, '#82523a'], [0.86, 0.6, 0.42, 0, 1.12, 2.05, '#5e3b27'], [0.5, 0.14, 0.06, 0, 1.3, 2.27, '#2a1a12'], [0.24, 0.22, 0.14, 0.34, 1.82, 1.05, '#5e3b27'], [0.24, 0.22, 0.14, -0.34, 1.82, 1.05, '#5e3b27'], [0.06, 0.14, 0.16, 0.51, 1.5, 1.7, '#111'], [0.06, 0.14, 0.16, -0.51, 1.5, 1.7, '#111'], [0.36, 0.55, 0.36, 0.48, 0.27, 0.75, '#6a4429'], [0.36, 0.55, 0.36, -0.48, 0.27, 0.75, '#6a4429'], [0.36, 0.55, 0.36, 0.48, 0.27, -0.75, '#6a4429'], [0.36, 0.55, 0.36, -0.48, 0.27, -0.75, '#6a4429']];
    const geos = parts.map(p => { const g = new THREE.BoxGeometry(p[0], p[1], p[2], 1, 1, 1).toNonIndexed(); g.translate(p[3], p[4], p[5]); const c = new THREE.Color(p[6]); const col = []; for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.deleteAttribute('uv'); return g; });
    const pos = [], nor = [], col = []; for (const g of geos) { pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); col.push(...g.attributes.color.array); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); return g; })();
  const capyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const capys = [];
  function addCapy(x, z, home, R, baby) { const m = new THREE.Mesh(CAPY_GEO, capyMat); m.castShadow = true; if (baby) m.scale.setScalar(0.55); scene.add(m); const c = { kind: 'capy', mesh: m, x, z, a: Math.random() * 6, hx: home.x, hz: home.z, R, state: 'graze', timer: Math.random() * 4, tx: x, tz: z, hop: 0, r: baby ? 0.8 : 1.3 }; capys.push(c); return c; }
  const capyHomes = [];
  for (const pk of world.parks) { if (pk.kind !== 0 && pk.kind !== 3) continue; let cx = 0, cz = 0; const n = pk.poly.length / 2; for (let i = 0; i < n; i++) { cx += pk.poly[i * 2]; cz += pk.poly[i * 2 + 1]; } cx /= n; cz /= n; const dShore = Math.min(...[P.puerto, P.parqueMitre, P.bridgeEast, P.torreCostanera, P.libertad, P.plaza25].map(p => Math.hypot(p.x - cx, p.z - cz))); if (dShore < 260) capyHomes.push({ x: cx, z: cz }); }
  capyHomes.slice(0, 9).forEach(h => { const n = 3 + Math.floor(Math.random() * 3); for (let k = 0; k < n; k++) addCapy(h.x + (Math.random() - 0.5) * 8, h.z + (Math.random() - 0.5) * 8, h, 10, k === n - 1 && n > 3); });
  const capyFamily = { x: S.mitreC.x, z: S.mitreC.z };
  for (let k = 0; k < 4; k++) addCapy(capyFamily.x + (Math.random() - 0.5) * 6, capyFamily.z + (Math.random() - 0.5) * 6, capyFamily, 7, k === 3);
  function capyUpdate(dt, T) {
    for (const c of capys) {
      c.timer -= dt;
      if (c.timer <= 0) { if (c.state === 'graze') { c.state = 'walk'; const a = Math.random() * 6.28, r = Math.random() * c.R; c.tx = c.hx + Math.cos(a) * r; c.tz = c.hz + Math.sin(a) * r; c.timer = 10; } else { c.state = 'graze'; c.timer = 3 + Math.random() * 6; } }
      let walking = false;
      if (c.state === 'walk') { const dx = c.tx - c.x, dz = c.tz - c.z, d = Math.hypot(dx, dz); if (d < 0.3) { c.state = 'graze'; c.timer = 2 + Math.random() * 5; } else { walking = true; c.x += dx / d * 1.2 * dt; c.z += dz / d * 1.2 * dt; c.a += wrapA(Math.atan2(dx, dz) - c.a) * Math.min(1, 4 * dt); } }
      if (c.hop > 0) c.hop -= dt;
      c.mesh.position.set(c.x, 0.17 + (walking ? Math.abs(Math.sin(T * 9 + c.hx)) * 0.08 : 0) + (c.hop > 0 ? Math.sin((0.5 - c.hop) * Math.PI * 2) * 0.6 : 0), c.z);
      c.mesh.rotation.set(c.state === 'graze' ? 0.1 : 0, c.a, 0);
    }
  }

  // ---------- special NPCs ----------
  const statics = [];
  function staticNPC(look, pos, name, o = {}) { const p = makePerson(look); scene.add(p.g); const n = Object.assign({ kind: 'ped', static: true, p, x: pos.x, z: pos.z, a: pos.a || 0, vx: 0, vz: 0, state: 'idle', name, talkable: true, lines: PED_LINES }, o); statics.push(n); return n; }
  const sidePt = (place, extra = 1.3) => { const f = L.frontage(place.x, place.z); return { x: f.x + f.nx * (f.w / 2 + extra), z: f.z + f.nz * (f.w / 2 + extra), a: Math.atan2(-f.nx, -f.nz) }; };
  staticNPC({ shirt: '#5d7a8c', pants: '#3a3a40', hat: '#d9c28a', female: false }, sidePt(P.puerto, 1.6), 'Pescador', {
    label: () => 'Tomar un tereré con el pescador ($5)',
    talk: () => { if (save.money >= 5) { save.money -= 5; persist(); } hyd = Math.min(100, hyd + 70); say('Pescador', rpick(['El dorado de ayer era así de grande. Se me escapó, pero era así.', 'En Paso de la Patria sacás dorados enormes. Acá saco botellas.', 'El tereré bien frío es medicina, chamigo.', 'Yo no vi nada, yo no escuché nada. Yo pesco.'])); beep(); } });
  staticNPC({ shirt: '#c9a36b', pants: '#4a4a4a', female: false }, { x: P.plaza25.x + 12, z: P.plaza25.z + 8, a: 2 }, 'El de la plaza', {
    idle: (p, dt, T) => { p.p.body.rotation.z = Math.sin(T * 1.3) * 0.12; },
    label: () => 'Hablar con el de la plaza',
    talk: () => {
      const left = golds.filter(g => !g.done); const c = ctrl();
      if (!left.length) { say('El de la plaza', 'Ya encontraste todos los carpinchos dorados. Ahora andá a dormir, como yo.'); return; }
      if (Math.random() < 0.3) { say('El de la plaza', rpick(['El carpincho dorado está en la luna, chamigo. Yo lo vi.', '¿Carpinchos dorados? Yo veo carpinchos de todos los colores.', '¿Me prestás cien pesos? Te los devuelvo el lunes.'])); return; }
      let b = left[0], bd = 1e9; for (const g of left) { const d = Math.hypot(g.x - c.x, g.z - c.z); if (d < bd) { bd = d; b = g; } }
      const dx = b.x - c.x, dz = b.z - c.z; const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'para el este' : 'para el oeste') : (dz > 0 ? 'para el sur' : 'para el lado del río');
      const cuadras = Math.max(1, Math.round(bd / 100)); say('El de la plaza', 'Hay un carpincho dorado ' + dir + ', a unas ' + cuadras + ' cuadra' + (cuadras > 1 ? 's' : '') + '. Creo.');
    } });
  staticNPC({ shirt: '#11873f', pants: '#ffffff', female: false }, sidePt(P.mandiyu, 1.5), 'Hincha de Mandiyú', { label: () => 'Hablar con el hincha de Mandiyú', lines: ['Acá dirigió el Diego, hermano. ¡El Diego!', 'En el 94 el Diego se sentó en ese banco. ¿Ustedes qué tienen?', 'Mandiyú es historia pura. Preguntale a cualquiera.', 'Los de Boca Unidos dicen que son más grandes. Que traigan al Diego, entonces.'] });
  staticNPC({ shirt: '#d4231c', pants: '#ffd21f', female: false }, sidePt(P.bocaUnidos, 1.5), 'Hincha de Boca Unidos', { label: () => 'Hablar con el hincha de Boca Unidos', lines: ['El Aurirrojo es el más grande de la provincia, que no te cuenten otra cosa.', '¿El Diego? Dirigió un ratito nomás. Nosotros llenamos la cancha todos los domingos.', 'Rojo y amarillo, chamigo. Desde la cuna.', 'Mandiyú vive del 94. Nosotros vivimos del presente.'] });
  staticNPC({ shirt: '#3a3c42', pants: '#2a2a2a', cap: '#c0392b', female: false }, { x: L.taller.x, z: L.taller.z, a: Math.atan2(-L.taller.f.nx, -L.taller.f.nz) }, 'Tío Cacho', { label: () => 'Hablar con el Tío Cacho', lines: ['Si necesitás un auto que no sea tuyo, ya sabés dónde estoy.', 'En la siesta la ciudad duerme. Nosotros no.', 'Este taller arregla todo. Menos el corazón.'] });
  staticNPC({ shirt: '#7a3a8a', pants: '#3a2a3a', female: true, old: true }, { x: L.doña.x, z: L.doña.z, a: Math.atan2(-L.doña.f.nx, -L.doña.f.nz) }, 'La Doña', { label: () => 'Hablar con La Doña', lines: ['En el Libertad no se mueve una hoja sin que yo me entere, mitaí.', 'Tomá asiento. El tereré es gratis. Los favores, no.', 'El comisario Benítez viene todos los días. A tomar mate, dice.', 'Pronto voy a tener trabajo para vos. Paciencia.'] });
  for (let k = 0; k < 8; k++) { const cols = ['#ff4fa0', '#ffd23f', '#2fd0d0', '#9b5cff']; const c = L.corso; const lz = -30 + k * 8; staticNPC({ shirt: cols[k % 4], pants: cols[(k + 1) % 4], feather: cols[(k + 2) % 4], feather2: '#ffffff' }, { x: c.x + c.ux * lz + (-c.uz) * ((k % 2) * 3 - 1.5), z: c.z + c.uz * lz + c.ux * ((k % 2) * 3 - 1.5) }, 'Comparsa', {
    night: true, idle: (p, dt, T) => { p.yOff = Math.abs(Math.sin(T * 6 + p.x)) * 0.4; p.p.armL.rotation.z = -1.2 + Math.sin(T * 6 + p.x) * 0.5; p.p.armR.rotation.z = 1.2 - Math.sin(T * 6 + p.x) * 0.5; p.a += dt * 0.8; },
    label: () => 'Hablar con la comparsa', lines: ['¡Vení a desfilar el sábado!', 'Corrientes es la Capital del Carnaval, ¿o no?', 'Esta pluma me costó un sueldo. Valió la pena.', '¡Sapucai!'] }); }
  let trapito = null;
  function maybeTrapito(car) { if (trapito || isSiesta() || Math.random() < 0.35) return; const p = staticNPC({ shirt: '#ff7a2f', vest: '#ffd23f', pants: '#3a3a40', female: false }, { x: car.x + Math.cos(car.a) * 3, z: car.z - Math.sin(car.a) * 3, a: 0 }, 'Trapito');
    p.car = car; p.paid = false; p.label = () => (p.paid ? 'Hablar con el trapito' : 'Pagarle al trapito ($20)');
    p.talk = () => { if (p.paid) { say('Trapito', 'Tranquilo, jefe, está todo bajo control.'); return; } if (save.money < 20) { say('Trapito', '¿No tenés veinte pesos? Ay, jefe...'); return; } save.money -= 20; persist(); p.paid = true; say('Trapito', 'Quedate tranquilo, jefe. Te lo cuido como si fuera mío.'); };
    trapito = p; setTimeout(() => { if (trapito === p && mode === 'foot') say('Trapito', '¿Te lo cuido, jefe? Son veinte pesitos.'); }, 600); }
  function trapitoCheck(car) { if (!trapito) return; if (car === trapito.car && !trapito.paid) toast('El trapito: "Andá nomás, jefe..." Tu auto tiene una rayita nueva.'); else if (car === trapito.car) say('Trapito', '¡Gracias, jefe! Volvé cuando quieras.'); const t = trapito; trapito = null; setTimeout(() => { scene.remove(t.p.g); statics.splice(statics.indexOf(t), 1); }, 1500); }
  vendor.label = () => (vendor.state === 'sleep' ? 'Hablar con el chipero' : 'Comprarle chipá al de la bici ($10)');
  vendor.talk = () => { if (vendor.state === 'sleep') { say('El chipero', 'Zzz... Volvé después de la siesta, chamigo. Zzz...'); return; } if (save.money >= 10) { save.money -= 10; persist(); say('El chipero', rpick(['¡Chipá caliente, recién salido del horno!', 'Llevá dos, que el segundo es más rico.', 'Este chipá tiene receta de mi abuela.'])); } else say('El chipero', '¡Sin plata no hay chipá! Bueno... tomá uno, pero no le digas a nadie.'); hyd = Math.min(100, hyd + 35); beep(); if (flor.task === 'chipa' && !flor.has) { flor.has = true; toast('Ya tenés el chipá para Flor. Llevalo a casa.'); } };


  // ---------- the family pets, modeled from their photos ----------
  const RBG = new THREE.BoxGeometry(1, 1, 1), SPH = new THREE.SphereGeometry(1, 16, 12);
  function makePet(name) {
    const g = new THREE.Group(); const M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.95 }, o));
    const add = (geo, m, sx, sy, sz, x, y, z, rx = 0) => { const k = new THREE.Mesh(geo, m); k.scale.set(sx, sy, sz); k.position.set(x, y, z); k.rotation.x = rx; k.castShadow = true; g.add(k); return k; };
    const black = M('#111111', { roughness: 0.4 });
    if (name === 'Boo') {
      const white = M('#f3f1ec'), dark = M('#2a2522'), brown = M('#7a5a40'), eye = M('#b9c43c', { emissive: 0x3a4000, roughness: 0.3 });
      add(SPH, white, 0.2, 0.19, 0.36, 0, 0.33, 0);                      // long fluffy body
      add(SPH, dark, 0.15, 0.08, 0.2, 0.04, 0.48, -0.1); add(SPH, brown, 0.08, 0.05, 0.09, -0.09, 0.45, -0.02);
      add(SPH, white, 0.17, 0.16, 0.15, 0, 0.36, 0.24);                  // chest ruff
      for (const [x, z] of [[0.09, 0.2], [-0.09, 0.2], [0.09, -0.2], [-0.09, -0.2]]) add(RBG, white, 0.08, 0.22, 0.08, x, 0.11, z);
      add(SPH, white, 0.17, 0.15, 0.15, 0, 0.6, 0.34);                   // head
      add(SPH, dark, 0.172, 0.08, 0.15, 0, 0.67, 0.32);                  // black cap
      for (const s of [-1, 1]) { const ear = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), dark); ear.position.set(s * 0.09, 0.79, 0.33); ear.castShadow = true; g.add(ear); add(SPH, eye, 0.03, 0.022, 0.015, s * 0.062, 0.61, 0.48); add(SPH, black, 0.008, 0.02, 0.01, s * 0.062, 0.61, 0.493); }
      add(SPH, M('#f0a0a8'), 0.02, 0.014, 0.012, 0, 0.56, 0.49);
      add(RBG, dark, 0.09, 0.42, 0.09, 0, 0.5, -0.4, -0.5);              // fluffy tail
    } else {
      const roma = name === 'Roma';
      const fur = M(roma ? '#f4f1ea' : '#e2c08a'), face = M(roma ? '#f7f5f0' : '#efd6aa'), ears = M(roma ? '#b9b4ad' : '#c8975a');
      add(SPH, fur, 0.21, 0.19, 0.3, 0, 0.36, 0);                        // fluffy body
      add(SPH, fur, 0.18, 0.18, 0.13, 0, 0.4, 0.2);                      // chest
      for (const [x, z] of [[0.11, 0.18], [-0.11, 0.18], [0.11, -0.17], [-0.11, -0.17]]) add(RBG, fur, 0.1, 0.22, 0.1, x, 0.11, z);
      add(SPH, fur, 0.2, 0.19, 0.18, 0, 0.64, 0.3);                      // round head
      add(SPH, fur, 0.17, 0.08, 0.15, 0, 0.78, 0.28);                    // top knot
      add(SPH, face, 0.1, 0.08, 0.08, 0, 0.58, 0.45);                    // muzzle
      add(SPH, black, 0.038, 0.03, 0.03, 0, 0.61, 0.53);                 // nose
      for (const s of [-1, 1]) { add(SPH, black, 0.03, 0.032, 0.02, s * 0.07, 0.68, 0.45); add(SPH, ears, 0.07, 0.15, 0.08, s * 0.18, 0.58, 0.27); }
      add(SPH, fur, 0.1, 0.1, 0.12, 0, 0.56, -0.3);                      // curled tail
      if (roma) { const pink = M('#e8736f'); add(RBG, pink, 0.4, 0.17, 0.22, 0, 0.42, 0.08); add(RBG, black, 0.41, 0.03, 0.23, 0, 0.5, 0.08); }
      else add(RBG, M('#f4a98a'), 0.07, 0.05, 0.03, 0.19, 0.74, 0.32);   // peach bow
    }
    g.scale.setScalar(1.5); return g;
  }
  const homePets = ['Roma', 'Sienna', 'Boo'].map((n, i) => { const m = makePet(n); const f = L.casa.f; m.position.set(S.casaDoor.x + (-f.nz) * (i - 1) * 1.8 + f.nx * 0.6, 0.17, S.casaDoor.z + f.nx * (i - 1) * 1.8 + f.nz * 0.6); m.rotation.y = Math.atan2(-f.nx, -f.nz) + (i - 1) * 0.3; scene.add(m); return m; });
  // ---------- golds ----------
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffcf3a, emissive: 0x6b4a00, metalness: 0.8, roughness: 0.3 });
  const GOLD_POS = [S.plaza, bridgeAt(0.22), S.faro, rp(P.libertad), S.boca, S.mandiyu, S.corso, S.catedral, S.torreC, S.chacoFar];
  const golds = GOLD_POS.map((p, i) => { const g = { i, x: p.x, z: p.z, done: save.gold.includes(i), onBridge: i === 1 }; if (!g.done) { g.m = new THREE.Mesh(CAPY_GEO, goldMat); scene.add(g.m); } return g; });

  // ---------- HUD helpers ----------
  let toastTimer = 0, speechTimer = 0, phoneTimer = 0, captionTimer = 0;
  function toast(msg, big = false, dur = 2.6) { const el = $('toast'); el.textContent = msg; el.className = 'toast show' + (big ? ' big' : ''); clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = 'toast' + (big ? ' big' : ''); }, dur * 1000); }
  function say(name, text, dur = 4.5) { $('speechName').textContent = name; $('speechText').textContent = text; $('speech').hidden = false; clearTimeout(speechTimer); speechTimer = setTimeout(() => { $('speech').hidden = true; }, dur * 1000); }
  function phone(text) { $('phoneText').textContent = text; $('phone').classList.remove('off'); tone(1320, 0.08, 'sine', 0.08); tone(1760, 0.08, 'sine', 0.08, 0.12); clearTimeout(phoneTimer); phoneTimer = setTimeout(() => $('phone').classList.add('off'), 7000); }
  function caption(st, text) { $('caption').innerHTML = ''; const b = document.createElement('b'); b.textContent = st + ': '; $('caption').append(b, text); $('caption').hidden = false; clearTimeout(captionTimer); captionTimer = setTimeout(() => { $('caption').hidden = true; }, 5500); }
  function obj(title, text) { $('objTitle').textContent = title; $('objText').textContent = text; $('objective').hidden = false; }
  function meter(label, v, color) { $('objMeterWrap').hidden = false; $('objMeterLabel').textContent = label; const b = $('objMeter'); b.style.width = (clamp(v, 0, 1) * 100).toFixed(1) + '%'; b.style.background = color; }
  function timer(t) { const c = Math.ceil(t); $('objTimer').textContent = t > 0 ? Math.floor(c / 60) + ':' + String(c % 60).padStart(2, '0') : ''; }
  function clearObj() { $('objective').hidden = true; $('objMeterWrap').hidden = true; $('objTimer').textContent = ''; }
  const hudCache = {}; function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }

  // ---------- audio ----------
  let AC = null, master, engOsc, engGain, sirOsc, sirGain, radioGain, NB = null, muted = false;
  function initAudio() {
    if (AC) { AC.resume && AC.resume(); return; }
    try {
      AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = 0.6; master.connect(AC.destination);
      engOsc = AC.createOscillator(); engOsc.type = 'sawtooth'; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; engGain = AC.createGain(); engGain.gain.value = 0; engOsc.connect(f); f.connect(engGain); engGain.connect(master); engOsc.start();
      sirOsc = AC.createOscillator(); sirOsc.type = 'triangle'; sirGain = AC.createGain(); sirGain.gain.value = 0; sirOsc.connect(sirGain); sirGain.connect(master); sirOsc.start();
      radioGain = AC.createGain(); radioGain.gain.value = 0.9; radioGain.connect(master);
      NB = AC.createBuffer(1, AC.sampleRate, AC.sampleRate); const d = NB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { AC = null; }
  }
  function tone(freq, dur, type, vol, when = 0) { if (!AC) return; const t = AC.currentTime + when; const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05); }
  function toneAt(freq, dur, type, vol, t, cutoff) { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur); if (cutoff) { const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); f.connect(g); } else o.connect(g); g.connect(radioGain); o.start(t); o.stop(t + dur + 0.05); }
  function noiseAt(t, dur, vol, type, freq, dest) { if (!AC || !NB) return; const s = AC.createBufferSource(); s.buffer = NB; const f = AC.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = AC.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(f); f.connect(g); g.connect(dest || master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05); }
  let hornCD = 0;
  function horn() { if (mode !== 'car') return; tone(392, 0.35, 'square', 0.08); tone(494, 0.35, 'square', 0.06); if (hornCD <= 0 && capys.some(c => Math.hypot(c.x - player.x, c.z - player.z) < 18)) { toast('Tocaste bocina. Los carpinchos ni se mueven.'); hornCD = 8; } }
  const jingle = () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.14, i * 0.11));
  const sadTone = () => [392, 330, 262].forEach((f, i) => tone(f, 0.35, 'triangle', 0.12, i * 0.16));
  const beep = () => tone(880, 0.14, 'sine', 0.12);
  const thud = v => tone(70 + Math.random() * 30, 0.2, 'sawtooth', Math.min(0.22, v / 60));
  function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.6; $('btnMute').textContent = 'Sonido: ' + (muted ? 'no' : 'sí'); }

  // radio
  const STATIONS = [{ name: 'Radio apagada' }, { name: 'FM Sapucai', sub: 'chamamé', type: 'chamame' }, { name: 'La Cumbiera', sub: 'cumbia', type: 'cumbia' }, { name: 'Taragüí Deportes', sub: 'charla', type: 'talk' }];
  const RADIO_LINES = {
    chamame: ['El chamamé de Corrientes, las veinticuatro horas.', 'Un sapucai para todos los que andan por la Costanera. ¡Ahijuna!', 'Si manejás en la siesta, bajá el volumen, que la gente duerme.', 'Este chamamé va dedicado a los carpinchos de la Costanera.'],
    cumbia: ['Pura cumbia para el calor correntino.', 'Saludos a los trapitos de la peatonal, que laburan como nadie.', 'Subí el volumen, que se viene el Carnaval.'],
    talk: ['Bienvenidos a Taragüí Deportes. Hoy el tema es uno solo: ¿quién es el más grande de Corrientes?', 'Los de Mandiyú siempre sacan lo mismo: "acá dirigió el Diego". Y bueno, es verdad.', 'Llama Rubén: "El Aurirrojo es el más grande, el resto es cuento".', 'Llama Marta: "Mi abuelo vio al Diego en el banco de Mandiyú. Lloró tres días".', 'Atención: reportan un carpincho cruzando la Costanera. Tránsito lento.', 'Desde Resistencia nos escriben que su puente es más lindo. Es el mismo puente, chamigo.', 'Se viene el clásico. Rojo y amarillo contra verde y blanco. Que gane el mejor, pero que gane el nuestro.', 'Tránsito: la 3 de Abril está trabada desde el puente hasta la Pedro Ferré. Como siempre.'],
  };
  let station = 1, radioNext = 0, radioStep = 0, radioTalkT = 3, melIdx = 3; const newsQueue = [];
  const mf = m => 440 * Math.pow(2, (m - 69) / 12);
  function radioSchedule() {
    if (!AC || muted || mode !== 'car' || station === 0 || state !== 'play') return;
    const st = STATIONS[station]; const now = AC.currentTime; if (st.type === 'talk') return;
    if (radioNext < now) radioNext = now + 0.05;
    while (radioNext < now + 0.25) {
      const t = radioNext, s = radioStep;
      if (st.type === 'chamame') {
        const prog = [[57, 61, 64], [52, 56, 59], [52, 56, 59], [57, 61, 64], [50, 54, 57], [57, 61, 64], [52, 56, 59], [57, 61, 64]];
        const bar = Math.floor(s / 6) % 8, e = s % 6, ch = prog[bar];
        if (e === 0) toneAt(mf(ch[0] - 12), 0.4, 'triangle', 0.11, t);
        if (e === 2 || e === 4) ch.forEach(n => toneAt(mf(n), 0.16, 'square', 0.018, t, 1400));
        const scale = [69, 71, 73, 74, 76, 78, 80, 81, 83];
        if (Math.random() < 0.8) { if (e === 0) { const tg = scale.findIndex(n => n % 12 === ch[1] % 12 || n % 12 === ch[2] % 12); if (tg >= 0) melIdx = tg; } else melIdx = clamp(melIdx + rpick([-2, -1, -1, 1, 1, 2]), 0, scale.length - 1); const f = mf(scale[melIdx]); toneAt(f, 0.2, 'sawtooth', 0.03, t, 2200); toneAt(f * 1.006, 0.2, 'sawtooth', 0.022, t, 2200); }
        radioNext += 60 / 126 / 2;
      } else {
        const prog = [57, 55, 53, 55]; const bar = Math.floor(s / 8) % 4, e = s % 8, root = prog[bar];
        noiseAt(t, 0.05, e % 2 ? 0.07 : 0.035, 'highpass', 6500, radioGain);
        if (e === 0 || e === 4) { toneAt(60, 0.14, 'sine', 0.14, t); toneAt(mf(root - 12), 0.25, 'triangle', 0.11, t); }
        if (e === 3 || e === 7) toneAt(mf(root - 5), 0.18, 'triangle', 0.09, t);
        if ([0, 2, 3, 5, 6].includes(e) && Math.random() < 0.75) toneAt(mf(rpick([69, 72, 74, 76, 79, 81])), 0.14, 'square', 0.022, t, 2600);
        radioNext += 60 / 98 / 2;
      }
      radioStep++;
    }
  }
  function radioUpdate(dt) {
    const show = mode === 'car' && state === 'play'; $('radioChip').hidden = !show; if (!show) return;
    const st = STATIONS[station]; setText('radioChip', station ? 'Radio · ' + st.name + ' · ' + st.sub : 'Radio apagada'); if (station === 0) return;
    radioTalkT -= dt;
    if (radioTalkT <= 0) { if (newsQueue.length) { caption(st.name, newsQueue.shift()); radioTalkT = 8; } else if (st.type === 'talk') { caption(st.name, rpick(RADIO_LINES.talk)); radioTalkT = 7; } else { caption(st.name, rpick(RADIO_LINES[st.type])); radioTalkT = 22 + Math.random() * 12; } }
  }
  const news = t => { newsQueue.push(t); if (mode === 'car' && station) radioTalkT = Math.min(radioTalkT, 1); };
  function cycleRadio() { station = (station + 1) % STATIONS.length; radioStep = 0; radioTalkT = 1.5; if (AC) radioNext = AC.currentTime + 0.1; if (station === 0) $('caption').hidden = true; }

  // ---------- clock, weather, hydration ----------
  let hour = 18.6, lastHourInt = 18, storm = 0, stormT = 0, rainLevel = 0, nextFlash = 8, hyd = 100, dehydT = 0, floodLevel = 0;
  const isSiesta = () => hour >= 13 && hour < 17;
  const hourLabel = () => (hour >= 6 && hour < 11 ? 'Mañana' : hour >= 11 && hour < 13 ? 'Mediodía' : isSiesta() ? 'Siesta' : hour >= 17 && hour < 20 ? 'Atardecer' : 'Noche');
  function clockUpdate(dt) {
    const prevSiesta = isSiesta(), prevNight = hour >= 20 || hour < 6;
    hour += dt / 40; if (hour >= 24) hour -= 24;
    const hi = Math.floor(hour);
    if (hi !== lastHourInt) { lastHourInt = hi; if (!storm && Math.random() < 0.12) { storm = 1; stormT = (1.5 + Math.random()) * 40; toast('¡Se largó la tormenta! Las calles se ponen resbalosas.'); if (Math.random() < 0.7) phone('Se viene una tormenta fuerte. ¡Cuidado con el auto!'); news('Alerta meteorológica: tormenta fuerte sobre Corrientes.'); } }
    if (!prevSiesta && isSiesta()) { toast('Arrancó la siesta. Corrientes duerme.'); if (Math.random() < 0.4) phone('Es la siesta. No hagas ruido cuando vuelvas.'); }
    if (prevSiesta && !isSiesta()) toast('Terminó la siesta. La ciudad se despierta.');
    if (!prevNight && (hour >= 20 || hour < 6) && Math.random() < 0.5) phone('Hoy a la noche hay Carnaval en el Corsódromo. ¿Vamos?');
    if (storm) { stormT -= dt; if (stormT <= 0) { storm = 0; toast('Paró de llover.'); } }
    rainLevel = clamp(rainLevel + (storm ? 0.25 : -0.15) * dt, 0, 1);
    const w = rainLevel > 0.3 ? 1 : rainLevel / 0.3; driving.setWet(w); world.wet.v = w;
    if (storm && rainLevel > 0.5) { nextFlash -= dt; if (nextFlash <= 0) { nextFlash = 6 + Math.random() * 9; gfx.flash(); $('flashfx').style.opacity = '0.5'; setTimeout(() => ($('flashfx').style.opacity = '0'), 120); if (AC) noiseAt(AC.currentTime + 0.4, 2.2, 0.5, 'lowpass', 180); } }
  }
  function hydUpdate(dt) {
    let rate = 0.2; if (hour >= 11 && hour < 19) rate *= 2; if (hour >= 20 || hour < 7) rate *= 0.45; if (rainLevel > 0.5) rate *= 0.5; if (mode === 'foot' && input.hb) rate *= 1.6;
    hyd = Math.max(0, hyd - rate * dt);
    dehydT -= dt; if (hyd < 15 && dehydT <= 0) { dehydT = 25; toast(hyd <= 0 ? 'Estás deshidratado. Tomá un tereré urgente.' : 'Te está pegando el calor. Buscá un tereré o un chipá.'); }
    $('vignette').style.opacity = hyd < 15 ? String((15 - hyd) / 15 * 0.9) : '0';
  }

  // ---------- wanted ----------
  let wanted = 0, heat = 0, escapeT = 0, bustT = 0, pedT = 0, policeCD = 0, spawnCD = 0, w3msg = false;
  function setWanted(n) { const prev = wanted; wanted = clamp(n, 0, 3); escapeT = 0; if (wanted >= 3 && prev < 3 && !w3msg) { w3msg = true; setTimeout(() => phone('¿Por qué escucho sirenas por todos lados? ¿Sos vos?'), 2500); news('Último momento: persecución policial en el centro de Corrientes.'); } if (wanted === 0) w3msg = false; }
  function addHeat() { heat += 1; if (heat >= 2 && wanted === 0) { setWanted(1); heat = 0; toast('¡La policía te vio!'); } }
  function removeDyn(v) { const i = dyns.indexOf(v); if (i >= 0) dyns.splice(i, 1); scene.remove(v.mesh); }
  function spawnPolice() {
    const c = ctrl(); let best = -1;
    for (let k = 0; k < 20; k++) { const a = Math.random() * 6.28, d = 130 + Math.random() * 90; const ni = world.driveNode(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d); if (ni >= 0 && Math.hypot(G.nodes[ni].x - c.x, G.nodes[ni].z - c.z) > 90) { best = ni; break; } }
    if (best < 0) return; const n = G.nodes[best];
    const v = new Vehicle('police', makeCarModel('police', '#f4f4f4', '#1c4fb0'), { x: n.x, z: n.z, a: Math.atan2(c.x - n.x, c.z - n.z), maxF: (wanted >= 3 ? 52 : 49) - (isSiesta() ? 8 : 0), accel: 26 }); scene.add(v.mesh);
    v.ai = (v, dt) => { const c = ctrl(); const t = navTarget(v, c.x, c.z, dt); return aiDrive(v, t[0], t[1], dt); };
    dyns.push(v); placeMesh(v, 0);
  }
  function busted() {
    const fine = Math.min(save.money, 150); save.money -= fine; persist();
    setWanted(0); bustT = 0; dyns.filter(v => v.kind === 'police').forEach(removeDyn);
    if (mode === 'car') { player.vx = player.vz = 0; }
    if (active) finishMission(false, 'Te agarró la policía. Multa de $' + fine + '.'); else toast('¡Te agarraron! Multa de $' + fine + '.');
  }
  function wantedUpdate(dt) {
    heat = Math.max(0, heat - 0.08 * dt); policeCD -= dt; spawnCD -= dt;
    const c = ctrl();
    const onPed = mode === 'car' && Math.abs(player.spd) > 3 && onPeatonal(c.x, c.z);
    if (onPed) { pedT += dt; if (pedT > 1.2 && wanted === 0) { setWanted(1); toast('¡Por la peatonal Junín no se maneja, che!'); } } else pedT = Math.max(0, pedT - dt);
    const cops = dyns.filter(v => v.kind === 'police');
    if (cops.length < wanted && spawnCD <= 0) { spawnPolice(); spawnCD = isSiesta() ? 3 : 1.5; }
    if (cops.length > wanted) { cops.sort((a, b) => distTo(b, c.x, c.z) - distTo(a, c.x, c.z)); removeDyn(cops[0]); }
    if (wanted > 0) {
      let nearest = 1e9; for (const p of cops) nearest = Math.min(nearest, distTo(p, c.x, c.z));
      if (nearest > 90) { escapeT += dt; if (escapeT > 9) { setWanted(wanted - 1); toast(wanted ? 'Bajó la búsqueda. Seguí escapando.' : '¡Perdiste a la policía!'); } } else escapeT = Math.max(0, escapeT - dt * 0.5);
      const slow = mode === 'foot' || Math.abs(player.spd) < 4;
      if (nearest < (mode === 'foot' ? 6 : 7) && slow) { bustT += dt * (mode === 'foot' ? 1.4 : 1); if (bustT > 2.2) busted(); } else bustT = Math.max(0, bustT - dt);
    } else { escapeT = 0; bustT = 0; }
  }
  // cache the pedestrian Junín points once (performance)
  const pedPts = []; for (const e of G.edges) if (e.ped) for (let s = 0; s < e.len; s += 5) pedPts.push(world.edgePointAt(e, s));
  function onPeatonal(x, z) { for (const p of pedPts) if (Math.abs(p.x - x) < 6 && Math.abs(p.z - z) < 6) return true; return false; }

  // ---------- missions ----------
  const WIN = { win: true };
  const riders = [];
  function addRider(mesh, x, y, z) { mesh.position.set(x, y, z); player.mesh.userData.tilt.add(mesh); riders.push(mesh); return mesh; }
  function removeRider(m) { if (!m) return; if (m.parent) m.parent.remove(m); const i = riders.indexOf(m); if (i >= 0) riders.splice(i, 1); }
  const capyMesh = s => { const m = new THREE.Mesh(CAPY_GEO, capyMat); m.scale.setScalar(s); return m; };
  function spawnAtDistance(min, max) { const c = ctrl(); for (let k = 0; k < 30; k++) { const a = Math.random() * 6.28, d = min + Math.random() * (max - min); const ni = world.driveNode(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d); if (ni >= 0) return G.nodes[ni]; } return G.nodes[world.driveNode(c.x + 60, c.z)]; }
  function chaser(look, flag) { const n = spawnAtDistance(80, 160); const m = makeCarModel('sedan', look[0], look[1]); scene.add(m); const v = new Vehicle('hincha', m, { x: n.x, z: n.z, maxF: 46, accel: 24 }); v.ai = (v, dt) => { if (v.stun > 0) { v.stun -= dt; return stepDyn(v, -0.3, 0, false, dt); } const c = ctrl(); const t = navTarget(v, c.x, c.z, dt); return aiDrive(v, t[0], t[1], dt); }; dyns.push(v); return v; }
  const MISSIONS = [
    { id: 'chipa', title: 'Chipá calentito', giver: 'Doña Coca · Panadería', color: '#ffa94d', at: S.panaderia, reward: 300,
      intro: '¡Mitaí! Salió la tanda de chipá y en la Plaza 25 de Mayo lo esperan calentito. Si llega frío, no te pago ni un peso.', win: 'La plaza entera comió chipá calentito. Doña Coca ya te guarda uno.',
      start(s) { s.t = 50; setTargets([S.plaza]); obj(this.title, 'Llevá el chipá a la Plaza 25 de Mayo antes de que se enfríe.'); },
      update(s, dt) { s.t -= dt; meter('Temperatura', s.t / 50, '#ff8a3d'); if (near(S.plaza.x, S.plaza.z, 16)) return WIN; if (s.t <= 0) return { fail: 'El chipá llegó frío. Doña Coca no está contenta.' }; } },
    { id: 'picada', title: 'Picada en la Costanera', giver: 'El Tano', color: '#4fd1ff', at: S.puertoC, reward: 400, needsCar: true,
      intro: 'Dicen que nadie hace la Costanera de punta a punta sin chocar a un carpincho. Tocá los puntos y volvé al puerto antes de que se termine el tiempo.', win: 'Récord de la Costanera. El Tano no lo puede creer.',
      start(s) { s.cps = [S.torreC, S.bridgeC, S.puertoC]; s.k = 0; let d = 0, prev = ctrl(); for (const c of s.cps) { d += Math.hypot(c.x - prev.x, c.z - prev.z); prev = c; } s.t = d / 26 + 12; setTargets([s.cps[0]]); obj(this.title, 'Punto 1 de 3: la Costanera Norte, frente a las torres.'); },
      update(s, dt) { s.t -= dt; timer(s.t); const c = s.cps[s.k]; if (near(c.x, c.z, 14)) { s.k++; beep(); if (s.k >= s.cps.length) return WIN; setTargets([s.cps[s.k]]); obj(this.title, s.k === 1 ? 'Punto 2 de 3: la Costanera Sur, al pie del puente.' : 'Punto 3 de 3: volvé al puerto.'); } if (s.t <= 0) return { fail: 'Se terminó el tiempo. El Tano todavía se ríe.' }; } },
    { id: 'carpinchito', title: 'El carpinchito perdido', giver: 'Mirta · Guardaparque', color: '#c58b5a', at: S.plazaVera, reward: 350, needsCar: true,
      intro: 'Un carpinchito se separó de su familia y terminó en pleno centro. Llevalo con los suyos al Parque Mitre. Manejá suave: si chocás mucho, se asusta.', win: 'El carpinchito volvió con su familia. Ni te miró, pero se lo nota contento.',
      start(s) { s.calm = 1; s.cd = 0; s.rider = addRider(capyMesh(0.5), 0, 1.5, -0.3); setTargets([capyFamily]); obj(this.title, 'Llevá al carpinchito con su familia, en la Costanera del Parque Mitre.'); },
      update(s, dt) { s.cd -= dt; if (mode === 'car' && player.frameImpact > 7 && s.cd <= 0) { s.calm -= 0.34; s.cd = 0.6; toast('¡Cuidado! El carpinchito se asusta.'); } meter('Tranquilidad', s.calm, '#5fd38d'); if (s.calm <= 0.01) return { fail: 'El carpinchito se asustó y saltó del auto. Angá.' }; if (mode === 'car' && near(capyFamily.x, capyFamily.z, 14)) { addCapy(capyFamily.x, capyFamily.z, capyFamily, 7, true); return WIN; } },
      cleanup(s) { removeRider(s.rider); } },
    { id: 'taxi', title: "Taxi Kapi'yva", giver: 'Un carpincho', color: '#e0b07a', at: S.mitreC, reward: 450, needsCar: true,
      intro: 'Un carpincho se subió solo al techo del auto. No habla. Te mira. Parece que quiere ir a tres lugares.', win: 'El carpincho se bajó sin pagar. Pero dejó buena onda.',
      start(s) { s.stops = [{ ...S.corso, n: 'el Corsódromo' }, { ...S.mandiyu, n: 'la cancha de Mandiyú' }, { ...S.bridgeC, n: 'el pie del puente' }]; s.k = 0; s.rider = addRider(capyMesh(0.8), 0, 1.5, -0.4); this.next(s); },
      next(s) { const st = s.stops[s.k]; const c = ctrl(); s.t = Math.hypot(st.x - c.x, st.z - c.z) / 18 + 20; setTargets([st]); obj(this.title, 'Parada ' + (s.k + 1) + ' de 3: llevalo a ' + st.n + '.'); },
      update(s, dt) { s.t -= dt; timer(s.t); const st = s.stops[s.k]; if (mode === 'car' && near(st.x, st.z, 14)) { s.k++; beep(); if (s.k >= s.stops.length) return WIN; toast('El carpincho mira el paisaje. Quiere seguir.'); this.next(s); } if (s.t <= 0) return { fail: 'El carpincho se bajó ofendido. Igual no iba a pagar.' }; },
      cleanup(s) { removeRider(s.rider); } },
    { id: 'clasico', title: 'Día de clásico', giver: 'Taragüí Deportes', color: '#ff4f6d', at: S.plazaRoad, reward: 600, needsCar: true,
      intro: 'Hoy hay clásico correntino y el árbitro se olvidó la pelota en la Plaza. Llevala a la cancha de Boca Unidos antes de que empiece. Las dos hinchadas la quieren "custodiar".', win: 'La pelota llegó a tiempo. Rojos, amarillos, verdes y blancos aplauden. Por una vez, todos de acuerdo.',
      start(s) { s.balls = 3; const c = ctrl(); s.t = Math.hypot(S.boca.x - c.x, S.boca.z - c.z) / 15 + 25; s.rider = addRider(new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffffff })), 0.5, 1.75, -1); s.h = [chaser(['#d4231c', '#ffd21f']), chaser(['#11873f', '#ffffff']), chaser(['#d4231c', '#ffd21f'])]; setTargets([S.boca]); obj(this.title, 'Llevá la pelota a la cancha de Boca Unidos. Que las hinchadas no te la saquen.'); },
      update(s, dt) { s.t -= dt; timer(s.t); const c = ctrl(); for (const h of s.h) { if (h.stun <= 0 && distTo(h, c.x, c.z) < 6) { h.grab += dt; if (h.grab > 1) { s.balls--; h.grab = 0; h.stun = 2.5; toast('¡Casi te sacan la pelota!'); thud(30); } } else h.grab = Math.max(0, h.grab - dt); }
        meter('Pelota', s.balls / 3, '#ffffff'); if (s.balls <= 0) return { fail: 'Se quedaron con la pelota. El partido se suspendió y la radio no habla de otra cosa.' }; if (mode === 'car' && near(S.boca.x, S.boca.z, 14)) return WIN; if (s.t <= 0) return { fail: 'Empezó el partido sin pelota. Jugaron con una de trapo.' }; },
      cleanup(s) { removeRider(s.rider); (s.h || []).forEach(removeDyn); } },
    { id: 'chaco', title: 'La pica con Resistencia', giver: 'El Chaqueño', color: '#9b5cff', at: S.bridgeStart, reward: 700, needsCar: true, lockCar: true,
      intro: '"¿Que Corrientes es más linda que Resistencia? Demostralo, chamigo. Cruzamos el puente, tocamos el arco de Chaco y volvemos a la Plaza 25 de Mayo. El que llega primero tiene razón."', win: 'Le ganaste al Chaqueño. Te dio la mano y te invitó a un asado del otro lado del puente.',
      start(s) {
        const a = Math.atan2(world.B1.x - world.B0.x, world.B1.z - world.B0.z); const st = bridgeAt(-0.02, 3.2), st2 = bridgeAt(-0.02, -3.2);
        player.x = st.x; player.z = st.z; player.a = a; player.vx = player.vz = 0; player.onBridge = undefined; camSnap = true;
        const m = makeCarModel('sedan', '#2b2b33', '#9b5cff'); scene.add(m); const v = new Vehicle('racer', m, { x: st2.x, z: st2.z, a, maxF: 48, accel: 24 }); s.r = v; dyns.push(v); placeMesh(v, 0);
        const back = world.bfs(world.driveNode(S.bridgeStart.x, S.bridgeStart.z), world.driveNode(S.plazaRoad.x, S.plazaRoad.z)).map(i => [G.nodes[i].x, G.nodes[i].z]);
        s.wp = [bridgeAt(0.3), bridgeAt(0.7), bridgeAt(0.99), bridgeAt(0.995, 6), bridgeAt(0.7, 3.2), bridgeAt(0.3, 3.2), bridgeAt(0.0, 3.2)].map(p => [p.x, p.z]).concat(back, [[S.plazaRoad.x, S.plazaRoad.z]]); s.k = 0;
        s.cps = [S.chaco, S.plazaRoad]; s.pk = 0; s.cd = 3.2; s.last = 4; s.taunt = false; player.frozen = true; v.frozen = true;
        v.ai = (v, dt) => { if (v.frozen) return stepDyn(v, 0, 0, true, dt); const w = s.wp[Math.min(s.k, s.wp.length - 1)]; return aiDrive(v, w[0], w[1], dt); };
        setTargets([s.cps[0]]); obj(this.title, 'Cruzá el puente y tocá el arco de Bienvenida en Chaco.');
      },
      update(s, dt) {
        const r = s.r;
        if (s.cd > 0) { s.cd -= dt; const n = Math.ceil(s.cd); if (n !== s.last && n > 0) { s.last = n; toast(String(n), true, 0.8); beep(); } if (s.cd <= 0) { player.frozen = false; r.frozen = false; toast('¡JAHA!', true, 1); tone(1320, 0.3, 'square', 0.1); } return; }
        const w = s.wp[s.k]; if (w && Math.hypot(r.x - w[0], r.z - w[1]) < 14) s.k++;
        if (s.k >= 4 && !s.taunt) { s.taunt = true; toast('El Chaqueño: "¡Allá el chipá es más rico, chamigo!"'); }
        const pp = s.pk * 10000 - Math.hypot(player.x - s.cps[s.pk].x, player.z - s.cps[s.pk].z); const rc = s.k >= 4 ? 1 : 0; const rpv = rc * 10000 - Math.hypot(r.x - s.cps[rc].x, r.z - s.cps[rc].z);
        r.maxF = rpv < pp - 80 ? 56 : rpv > pp + 100 ? 42 : 48;
        const c = s.cps[s.pk]; if (near(c.x, c.z, 15)) { s.pk++; beep(); if (s.pk >= 2) return WIN; setTargets([s.cps[1]]); obj(this.title, 'Volvé a la Plaza 25 de Mayo.'); }
        if (s.k >= s.wp.length) return { fail: 'El Chaqueño llegó primero. Te va a cargar todo el año.' };
      },
      cleanup(s) { player.frozen = false; if (s.r) removeDyn(s.r); } },
    { id: 'carnaval', title: 'Malentendido en el Carnaval', giver: 'Una comparsa', color: '#ffd23f', at: S.corso, reward: 500,
      intro: 'Te confundieron con el que se llevó el tambor de la comparsa. Mientras se aclara todo, mejor perdé a la policía.', win: 'Apareció el tambor y se aclaró todo. La comparsa te invitó a desfilar el sábado.',
      start() { setWanted(3); setTargets([]); obj(this.title, 'Perdé a la policía. Alejate de los patrulleros hasta que dejen de buscarte.'); },
      update() { meter('Búsqueda', wanted / 3, '#ff3d3d'); if (wanted === 0) return WIN; } },
    { id: 'termo', title: 'El termo robado', giver: 'Don Ramón', color: '#7ad36b', at: S.libertad, reward: 450, needsCar: true,
      intro: '¡Me robaron el termo con el tereré recién preparado! Va en ese auto gris. Chocalo tres veces hasta que lo largue.', win: 'Don Ramón recuperó el termo. El tereré seguía frío.',
      start(s) {
        const n = spawnAtDistance(30, 80); const m = makeCarModel('hatch', '#6d7078'); scene.add(m); const v = new Vehicle('thief', m, { x: n.x, z: n.z, maxF: 44, accel: 23 }); s.v = v; s.hits = 0; s.t = 100; s.cd = 0; s.prev = -1;
        v.ai = (v, dt) => { const c = ctrl(); if (v.navNode == null || Math.hypot(G.nodes[v.navNode].x - v.x, G.nodes[v.navNode].z - v.z) < 10) { const cur = v.navNode == null ? world.driveNode(v.x, v.z) : v.navNode; let opts = G.nodes[cur].edges.filter(k => world.drivable(G.edges[k])).map(k => G.edgeOther(k, cur)).filter(o => o !== s.prev); if (!opts.length) opts = G.nodes[cur].edges.map(k => G.edgeOther(k, cur)); opts.sort((a, b) => Math.hypot(G.nodes[b].x - c.x, G.nodes[b].z - c.z) - Math.hypot(G.nodes[a].x - c.x, G.nodes[a].z - c.z)); s.prev = cur; v.navNode = Math.random() < 0.7 ? opts[0] : rpick(opts); } const n = G.nodes[v.navNode]; return aiDrive(v, n.x, n.z, dt); };
        s.onHit = (o, imp) => { if (o === v && imp > 4 && s.cd <= 0) { s.hits++; s.cd = 1; thud(40); toast(s.hits < 3 ? '¡Pum! ' + s.hits + ' de 3' : '¡Largó el termo!'); } };
        dyns.push(v); placeMesh(v, 0); setTargets([{ x: v.x, z: v.z, v }]); obj(this.title, 'Chocá el auto gris tres veces.');
      },
      update(s, dt) { s.cd -= dt; s.t -= dt; timer(s.t); meter('Choques', s.hits / 3, '#7ad36b'); if (s.hits >= 3) return WIN; if (s.t <= 0) return { fail: 'El ladrón se escapó con el termo. Don Ramón va a tener que comprar otro.' }; },
      cleanup(s) { if (s.v) removeDyn(s.v); } },
    { id: 'mascotas', title: 'Roma, Sienna y Boo', giver: 'En casa', color: '#ff8fc7', at: S.casa, reward: 800,
      intro: 'Roma, Sienna y Boo se escaparon. Roma, la blanquita de pechera rosa, anda por la Plaza 25 de Mayo. Sienna, la rubia del moñito, por el faro del Parque Mitre. Y Boo siempre va donde hay música. Traelas a casa.', win: 'Roma, Sienna y Boo están en casa. Boo te ignora, como corresponde.',
      start(s) {
        s.pets = [{ n: 'Roma', ...S.plaza, mk: () => makePet('Roma') }, { n: 'Sienna', ...S.faro, mk: () => makePet('Sienna') }, { n: 'Boo', ...S.corso, mk: () => makePet('Boo') }]; homePets.forEach(m => (m.visible = false));
        s.got = 0; s.follow = [];
        for (const p of s.pets) { p.m = p.mk(); p.m.position.set(p.x, 0.17, p.z); scene.add(p.m); }
        setTargets(s.pets.map(p => ({ x: p.x, z: p.z }))); obj(this.title, 'Buscá a Roma, Sienna y Boo.');
      },
      update(s, dt) {
        for (const p of s.pets) { if (p.got) continue; p.m.rotation.y += dt * 1.5; p.m.position.y = 0.17 + Math.abs(Math.sin(performance.now() / 160)) * 0.15;
          if (near(p.x, p.z, 8)) { p.got = true; s.got++; beep(); toast('¡' + p.n + ' está con vos!'); s.follow.push(p); if (s.got < 3) { setTargets(s.pets.filter(q => !q.got).map(q => ({ x: q.x, z: q.z }))); obj(this.title, 'Faltan ' + (3 - s.got) + '. Seguí buscando.'); } else { setTargets([S.casa]); obj(this.title, 'Ya están las tres. Volvé a casa.'); } } }
        const c = ctrl();
        s.follow.forEach((p, i) => { if (mode === 'car') { p.m.scale.setScalar(0.9); if (p.m.parent !== player.mesh.userData.tilt) { scene.remove(p.m); addRider(p.m, -0.5 + i * 0.5, 1.48, -0.6); p.m.rotation.set(0, 0, 0); } return; }
          if (p.m.parent !== scene) { removeRider(p.m); scene.add(p.m); p.m.scale.setScalar(1.5); }
          const tx = c.x - Math.sin(c.a) * (2 + i * 1.5), tz = c.z - Math.cos(c.a) * (2 + i * 1.5); const ox = p.x, oz = p.z; p.x += (tx - p.x) * Math.min(1, 3 * dt); p.z += (tz - p.z) * Math.min(1, 3 * dt); p.m.position.set(p.x, 0.17, p.z); if (Math.hypot(p.x - ox, p.z - oz) > 0.01) p.m.rotation.y = Math.atan2(p.x - ox, p.z - oz); });
        if (s.got >= 3 && near(S.casa.x, S.casa.z, 14)) return WIN;
      },
      cleanup(s) { (s.pets || []).forEach(p => { removeRider(p.m); scene.remove(p.m); }); homePets.forEach(m => (m.visible = true)); } },
    // heist chain
    { id: 'heist1', chain: true, title: 'El auto de escape', giver: 'Tío Cacho · Taller', color: '#3ddc97', at: S.taller, reward: 300,
      intro: 'Che, mitaí, tengo un plan grande: el Banco Taragüí, en la peatonal Junín. Pero primero necesito un auto que no sea el tuyo. Robate uno y traelo al taller, acá en el Libertad, sin la policía atrás.', win: 'Lindo auto. Lo pintamos y nadie se da cuenta.',
      start(s) { setTargets([]); obj(this.title, 'Bajate y subite a otro auto para robarlo.'); s.phase = 0; },
      update(s) { const v = mode === 'car' ? player : null; if (v && v.stolen) { if (s.phase === 0) { s.phase = 1; setTargets([S.taller]); } obj(this.title, wanted > 0 ? 'Perdé a la policía antes de ir al taller.' : 'Llevá el auto robado al taller del Tío Cacho, en el Barrio Libertad.'); if (wanted === 0 && near(S.taller.x, S.taller.z, 12)) return WIN; } else if (s.phase === 1) obj(this.title, 'Subite a un auto robado y llevalo al taller.'); } },
    { id: 'heist2', chain: true, req: 'heist1', title: 'La careta', giver: 'Tío Cacho · Taller', color: '#3ddc97', at: S.taller, reward: 150,
      intro: 'Nadie roba un banco a cara descubierta. En el Corsódromo hay un puesto de caretas de Carnaval. Andá, agarrá una y volvé.', win: 'Te queda pintada. Parecés de comparsa.',
      start(s) { s.got = false; setTargets([S.corso]); obj(this.title, 'Andá al puesto de caretas del Corsódromo.'); },
      action(s) { if (s.got) return null; if (near(S.corso.x, S.corso.z, mode === 'foot' ? 8 : 14)) { if (mode === 'car') return { label: 'Bajate del auto para agarrar la careta', fn: () => toggleCar() }; return { label: 'Agarrar la careta', fn: () => { s.got = true; wearMask(true); beep(); setTargets([S.taller]); obj(this.title, 'Volvé al taller del Tío Cacho.'); } }; } return null; },
      update(s) { if (s.got && near(S.taller.x, S.taller.z, 12)) return WIN; }, cleanup() { wearMask(false); } },
    { id: 'heist3', chain: true, req: 'heist2', needsCar: true, title: 'El socio chaqueño', giver: 'Tío Cacho · Taller', color: '#3ddc97', at: S.taller, reward: 200,
      intro: 'Para esto necesitamos a alguien con experiencia: el Chaqueño, el de la carrera. Está del otro lado del puente. Buscalo y traelo.', win: '"Yo pongo la experiencia, vos ponés el auto. Y la siesta, que es sagrada."',
      start(s) { s.npc = staticNPC({ shirt: '#2b2b33', pants: '#1f2a44', hat: '#9b5cff', female: false }, { x: S.chacoFar.x + 4, z: S.chacoFar.z, a: 0 }, 'El Chaqueño', { lines: ['¿Vos de nuevo? Subí, que no tengo todo el día.'] }); s.got = false; setTargets([S.chacoFar]); obj(this.title, 'Cruzá el puente y buscá al Chaqueño del lado de Chaco.'); },
      update(s) { if (!s.got && mode === 'car' && near(S.chacoFar.x, S.chacoFar.z, 14)) { s.got = true; s.npc.p.g.visible = false; s.npc.hidden = true; say('El Chaqueño', 'Al fin, chamigo. Vamos al taller, que se hace tarde.'); setTargets([S.taller]); obj(this.title, 'Llevá al Chaqueño al taller del Tío Cacho.'); } if (s.got && mode === 'car' && near(S.taller.x, S.taller.z, 12)) return WIN; },
      cleanup(s) { if (s.npc) { scene.remove(s.npc.p.g); statics.splice(statics.indexOf(s.npc), 1); } } },
    { id: 'heist4', chain: true, req: 'heist3', siesta: true, title: 'El golpe de la siesta', giver: 'Tío Cacho · Taller', color: '#3ddc97', at: S.taller, reward: 3000,
      intro: 'Es ahora. A la hora de la siesta no hay nadie en la peatonal. Ponete la careta, entrá al Banco Taragüí, llená el bolso y volvé al taller sin la policía atrás.', win: 'El bolso está lleno. El Tío Cacho cuenta la plata. Pero el Chaqueño quiere su parte...',
      start(s) { wearMask(true); s.phase = 0; s.prog = 0; s.al = 0; setTargets([S.banco]); obj(this.title, 'Andá a la puerta del Banco Taragüí, en la peatonal Junín.'); },
      action(s) { if (s.phase !== 0) return null; if (near(S.banco.x, S.banco.z, mode === 'foot' ? 5 : 10)) { if (mode === 'car') return { label: 'Bajate del auto para entrar al banco', fn: () => toggleCar() }; return { label: 'Entrar al banco', fn: () => { s.phase = 1; setWanted(2); obj(this.title, 'Llenando el bolso... Quedate en la puerta del banco.'); toast('¡Suena la alarma!'); } }; } return null; },
      update(s, dt) {
        if (s.phase === 1) { s.al -= dt; if (s.al <= 0) { s.al = 0.5; tone(1046, 0.22, 'square', 0.06); tone(784, 0.22, 'square', 0.06, 0.25); } if (!near(S.banco.x, S.banco.z, 7)) s.prog = Math.max(0, s.prog - dt * 0.3); else s.prog += dt / 7; meter('Bolso', s.prog, '#ffd23f');
          if (s.prog >= 1) { s.phase = 2; setWanted(3); wearBag(true); setTargets([S.taller]); obj(this.title, '¡Tenés el bolso! Perdé a la policía y volvé al taller.'); news('¡Robo en el Banco Taragüí! Buscan a un sospechoso con careta de Carnaval.'); setTimeout(() => phone('¿Ese de la careta que sale en el noticiero sos vos??'), 4000); } }
        if (s.phase === 2) { meter('Búsqueda', wanted / 3, '#ff3d3d'); if (wanted === 0 && near(S.taller.x, S.taller.z, 12)) return WIN; obj(this.title, wanted > 0 ? 'Perdé a la policía y volvé al taller.' : '¡Los perdiste! Volvé al taller.'); }
      },
      cleanup() { wearMask(false); wearBag(false); } },
    { id: 'heist5', chain: true, req: 'heist4', needsCar: true, title: 'La parte del Chaqueño', giver: 'Tío Cacho · Taller', color: '#3ddc97', at: S.taller, reward: 1500,
      intro: 'El Chaqueño se fue a Resistencia y quiere su parte. Pero la policía cortó el puente. Pasá como puedas.', win: '"De este lado la policía correntina no tiene jurisdicción, chamigo." El Chaqueño cuenta la plata dos veces y te da tu parte.',
      start(s) { setWanted(2); s.rb = []; const a = Math.atan2(world.B1.x - world.B0.x, world.B1.z - world.B0.z) + Math.PI / 2; for (const l of [-3.5, 3.5]) { const p = bridgeAt(0.5, l); const v = new Vehicle('roadblock', makeCarModel('police', '#f4f4f4', '#1c4fb0'), { x: p.x, z: p.z, a, onBridge: true }); scene.add(v.mesh); dyns.push(v); placeMesh(v, 0); s.rb.push(v); } setTargets([S.chaco]); obj(this.title, 'Cruzá el puente a Chaco. Hay un control policial en el medio: pasalo como puedas.'); },
      update() { if (mode === 'car' && near(S.chaco.x, S.chaco.z, 16)) { setWanted(0); dyns.filter(v => v.kind === 'police').forEach(removeDyn); return WIN; } },
      cleanup(s) { (s.rb || []).forEach(v => { if (v !== player) removeDyn(v); }); } },
  ];
  const unlocked = m => (!m.req || save.done.includes(m.req)) && !(m.chain && save.done.includes(m.id));
  // markers
  const makeBeacon = (color, r = 3.2) => { const g = new THREE.Group(); const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 80, 24, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, fog: false })); cyl.position.y = 40; const ring = new THREE.Mesh(new THREE.RingGeometry(r + 0.2, r + 1.4, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.25; g.add(cyl, ring); scene.add(g); return g; };
  const numSprite = (n, color) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = color; g.beginPath(); g.arc(64, 64, 56, 0, 7); g.fill(); g.lineWidth = 8; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#1a1024'; g.font = '64px Bungee, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 70); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); s.scale.set(6, 6, 1); s.renderOrder = 5; return s; };
  let num = 0; const markers = MISSIONS.map(m => { const b = makeBeacon(m.color, 3.6); b.position.set(m.at.x, 0, m.at.z); const sp = numSprite(m.chain ? '$' : ++num, m.color); sp.position.y = 9; b.add(sp); return b; });
  const targetBeacons = [0, 1, 2].map(() => { const b = makeBeacon('#ff5d9e', 4); b.visible = false; return b; });
  let targets = []; function setTargets(list) { targets = list; targetBeacons.forEach((b, i) => { b.visible = i < list.length; }); }

  let active = null;
  function startMission(m) { state = 'play'; active = { m, s: {} }; $('btnQuit').hidden = false; m.start.call(m, active.s); tone(660, 0.15, 'triangle', 0.12); }
  function finishMission(win, reason) {
    const m = active.m, s = active.s; active = null; if (m.cleanup) m.cleanup.call(m, s);
    setTargets([]); clearObj(); $('btnQuit').hidden = true; if (player) player.frozen = false;
    if (win) { const first = !save.done.includes(m.id); const rew = first ? m.reward : Math.round(m.reward / 2); save.money += rew; if (first) save.done.push(m.id); persist(); jingle();
      const all = first && MISSIONS.every(x => save.done.includes(x.id)); const extra = m.id === 'heist5' ? ' Terminaste el golpe del siglo correntino.' : '';
      showCard({ kicker: '¡Sapucai!', title: 'Misión cumplida', body: m.win + extra + (all ? ' Completaste todas las misiones: Ñande Corrientes es tuya.' : ''), reward: '+$' + rew.toLocaleString('es-AR'), primary: 'Seguir', onPrimary: closeCard }); }
    else { sadTone(); showCard({ kicker: 'Angá…', title: 'Misión fallida', body: reason, reward: '', primary: 'Reintentar', onPrimary: () => { closeCard(); retry(m); }, secondary: 'Seguir', onSecondary: closeCard }); }
  }
  function retry(m) { if (m.needsCar && mode !== 'car') { toast('Necesitás un auto para esta misión.'); return; } const c = ctrl(); c.x = m.at.x; c.z = m.at.z; c.vx = c.vz = 0; c.onBridge = undefined; camSnap = true; if (m.siesta && !isSiesta()) { hour = 13.01; lastHourInt = 13; } startMission(m); }
  function openMission(m) {
    if (m.needsCar && mode !== 'car') { toast('Para esta misión necesitás un auto.'); return; }
    const done = save.done.includes(m.id); const needWait = m.siesta && !isSiesta();
    showCard({ kicker: m.giver, title: m.title, body: m.intro + (needWait ? ' Ahora no es la siesta: podés esperar a que llegue.' : ''), reward: 'Recompensa: $' + (done ? Math.round(m.reward / 2) : m.reward).toLocaleString('es-AR') + (done ? ' (repetición)' : ''),
      primary: needWait ? 'Esperar la siesta y empezar' : '¡Jaha! Empezar', onPrimary: () => { $('card').hidden = true; if (needWait) { hour = 13.01; lastHourInt = 13; } startMission(m); }, secondary: 'Ahora no', onSecondary: closeCard });
  }

  // ---------- cards & flow ----------
  let state = 'play', cardActions = {};
  function showCard(o) { state = 'card'; $('cardKicker').textContent = o.kicker; $('cardTitle').textContent = o.title; $('cardBody').textContent = o.body; $('cardReward').textContent = o.reward || ''; $('cardReward').hidden = !o.reward; $('cardPrimary').textContent = o.primary; $('cardSecondary').hidden = !o.secondary; $('cardSecondary').textContent = o.secondary || ''; cardActions = { p: o.onPrimary, s: o.onSecondary }; $('card').hidden = false; for (const k in input) input[k] = false; document.querySelectorAll('.tbtn.on').forEach(b => b.classList.remove('on')); setTimeout(() => $('cardPrimary').focus(), 30); }
  function closeCard() { $('card').hidden = true; if (state === 'card') state = 'play'; }
  $('cardPrimary').onclick = () => cardActions.p && cardActions.p();
  $('cardSecondary').onclick = () => cardActions.s && cardActions.s();

  // ---------- enter / exit cars ----------
  function toggleCar() {
    if (state !== 'play') return;
    if (mode === 'car') {
      if (Math.abs(player.spd) > 6) { toast('Frená antes de bajarte.'); return; }
      if (active && active.m.lockCar) { toast('En plena carrera no te podés bajar.'); return; }
      if (player.onBridge) { toast('No te podés bajar en el medio del puente.'); return; }
      mode = 'foot'; player.kind = 'parked'; player.vx *= 0.2; player.vz *= 0.2;
      const fx = Math.sin(player.a), fz = Math.cos(player.a);
      hero.x = player.x + fz * 2.4; hero.z = player.z - fx * 2.4; hero.a = player.a; hero.vx = hero.vz = 0; world.collide(hero, hero.r);
      hero.p.g.visible = true; $('caption').hidden = true; maybeTrapito(player); return;
    }
    if (hero.down > 0) return;
    let best = null, bd = 5;
    for (const v of dyns) if (v.kind === 'parked' || v.kind === 'police' || v.kind === 'roadblock') { const d = distTo(v, hero.x, hero.z); if (d < bd) { bd = d; best = v; } }
    for (const t of traffic.cars) { const d = distTo(t, hero.x, hero.z); if (d < bd) { bd = d; best = t; } }
    if (!best) { toast('No hay ningún auto cerca.'); return; }
    enterCar(best);
  }
  function stealTraffic(t) {
    traffic.cars.splice(traffic.cars.indexOf(t), 1);
    const v = new Vehicle('player', t.mesh, { x: t.x, z: t.z, a: t.a, maxF: t.moto ? 50 : t.bus ? 30 : 50, accel: t.moto ? 30 : t.bus ? 12 : 23, onBridge: t.onBridge }); v.stolen = true;
    if (t.moto) { scene.remove(t.mesh); v.mesh = makeMotoModel(t.col || '#c0392b', [{ shirt: '#e9566f', z: -0.1, s: 1, helmet: '#111' }]); scene.add(v.mesh); v.r = 1.15; v.moto = true; }
    const fx = Math.sin(t.a), fz = Math.cos(t.a); const n = t.moto ? (t.family || 1) : 1;
    for (let k = 0; k < n; k++) peds.addTemp(t.x + fz * (2.6 + k), t.z - fx * (2.6 + k), t, k ? 'Acompañante' : 'El dueño');
    if (Math.random() < 0.45 && wanted === 0) { setWanted(1); toast('Un vecino llamó a la policía.'); } else say('El dueño', rpick(FLEE_LINES));
    dyns.push(v); return v;
  }
  function enterCar(target) {
    let v = target;
    if (target.kind === 'traffic') v = stealTraffic(target);
    else if (target.kind === 'police' || target.kind === 'roadblock') { v.kind = 'player'; v.ai = null; v.stolen = true; setWanted(Math.max(wanted, 2)); toast('¡Te robaste un patrullero!'); }
    else v.kind = 'player';
    if (player && player !== v) { for (const r of riders) { if (r.parent) r.parent.remove(r); v.mesh.userData.tilt.add(r); } player.kind = 'parked'; }
    trapitoCheck(v); player = v; mode = 'car'; hero.p.g.visible = false; radioTalkT = 2;
  }

  // ---------- contextual action ----------
  let curAction = null;
  function computeAction() {
    if (state !== 'play') return null;
    if (active && active.m.action) { const a = active.m.action.call(active.m, active.s); if (a) return a; }
    const c = ctrl();
    if (!active) for (const m of MISSIONS) { if (!unlocked(m)) continue; if (near(m.at.x, m.at.z, mode === 'foot' ? 6 : 9)) return { label: 'Misión: ' + m.title + (m.needsCar && mode !== 'car' ? ' (necesitás auto)' : ''), fn: () => openMission(m) }; }
    if (mode === 'car') { if (vendor.state === 'ride' && distTo(vendor, player.x, player.z) < 8 && Math.abs(player.spd) < 4) return { label: 'Comprar chipá sin bajarte ($10)', fn: vendor.talk }; return null; }
    if (flor.task === 'chipa' && flor.has && near(S.casaDoor.x, S.casaDoor.z, 5)) return { label: 'Darle el chipá a Flor', fn: florDeliver };
    if (near(S.casaDoor.x, S.casaDoor.z, 4)) return { label: 'Tomar un tereré en casa', fn: () => { hyd = 100; beep(); say('En casa', 'Tereré bien frío. Roma y Sienna te miran. Boo, no.'); } };
    let best = null, bd = 3.2;
    for (const p of statics.concat(peds.list)) { if (p.hidden || p.talkable === false || p.state === 'down' || p.state === 'flee' || !p.p.g.visible) continue; const d = distTo(p, c.x, c.z); if (d < bd) { bd = d; best = p; } }
    if (vendor.state !== 'down' && distTo(vendor, c.x, c.z) < bd) best = vendor;
    if (best) { const p = best; return { label: p.label ? p.label() : 'Hablar con ' + (p.name === 'Vecino' ? 'el vecino' : p.name === 'Abuelo' ? 'el abuelo' : p.name === 'Gurí' ? 'el gurí' : p.name), fn: () => { if (p.talk) p.talk(); else say(p.name, rpick(p.lines)); if (p.kind === 'ped' && !p.static) { p.state = 'talk'; p.t = 4.5; } } }; }
    for (const v of dyns) if ((v.kind === 'parked' || v.kind === 'police' || v.kind === 'roadblock') && distTo(v, c.x, c.z) < 5) return { label: v.kind === 'parked' ? 'Subir al auto' : 'Robar el patrullero', hint: isTouch ? 'Tocá acá' : 'F o E', fn: toggleCar };
    for (const t of traffic.cars) if (distTo(t, c.x, c.z) < 5) return { label: t.moto ? 'Robar la moto' : t.bus ? 'Robar el colectivo' : 'Robar el auto', hint: isTouch ? 'Tocá acá' : 'F o E', fn: toggleCar };
    return null;
  }
  const interact = () => { if (state === 'play' && curAction) curAction.fn(); };
  $('prompt').onclick = interact;
  $('btnReset').onclick = respawnNear; $('btnMute').onclick = toggleMute;
  $('btnRadio').onclick = () => { cycleRadio(); if (mode !== 'car') toast('La radio suena cuando estás en un auto.'); };
  $('btnQuit').onclick = () => { if (active && state === 'play') finishMission(false, 'Abandonaste la misión. Podés volver a intentarla cuando quieras.'); };
  function respawnNear() { if (state !== 'play') return; const c = ctrl(); const p = world.roadPoint(c.x, c.z); c.x = p.x + (mode === 'foot' ? 6 : 0); c.z = p.z; c.vx = c.vz = 0; c.onBridge = undefined; if (mode === 'car') { player.spd = 0; const ni = world.driveNode(c.x, c.z); const e = G.edges[G.nodes[ni].edges[0]]; const q = world.edgePointAt(e, 0); player.a = Math.atan2(q.ux, q.uz); } camSnap = true; }

  // ---------- Flor ----------
  const flor = { next: 50, task: null, has: false };
  const FLOR_LINES = ['Boo rompió un vaso. Otra vez.', 'Sienna se comió una media. Está bien, pero la media no.', 'Roma le ladra al carpincho de la tele.', '¿Compraste yerba para el tereré?', 'Hace un calor terrible. Tomá agua, ¿eh?', 'Mi mamá pregunta si venís el domingo al asado.', 'Boo está durmiendo arriba de tu ropa limpia.'];
  function florDeliver() { flor.task = null; flor.has = false; hyd = 100; jingle(); phone('¡Gracias! Sos un amor. Boo quiere un pedacito.'); }
  function florUpdate(dt) {
    flor.next -= dt;
    if (flor.next <= 0) { flor.next = 150 + Math.random() * 100; if (!flor.task && Math.random() < 0.5) { flor.task = 'chipa'; flor.has = false; phone('¿Dónde andás? Traé chipá cuando vuelvas. Del de la bici, que es el mejor.'); } else phone(rpick(FLOR_LINES)); }
    if (flor.task === 'chipa' && flor.has && mode === 'car' && near(S.casa.x, S.casa.z, 12)) florDeliver();
    const ft = $('florTask'); if (flor.task === 'chipa') { ft.hidden = false; setText('florTask', flor.has ? 'Encargo de Flor: llevá el chipá a casa' : 'Encargo de Flor: comprá chipá al de la bici'); } else ft.hidden = true;
  }

  // ---------- input ----------
  const input = { left: false, right: false, gas: false, brake: false, hb: false };
  const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', Space: 'hb', ShiftLeft: 'hb' };
  addEventListener('keydown', e => { const k = KEYMAP[e.code]; if (k && state === 'play') { input[k] = true; e.preventDefault(); } if (e.repeat || state !== 'play') return; if (e.code === 'KeyH') horn(); else if (e.code === 'KeyE' || e.code === 'Enter') interact(); else if (e.code === 'KeyF') toggleCar(); else if (e.code === 'KeyR') respawnNear(); else if (e.code === 'KeyM') toggleMute(); else if (e.code === 'KeyQ') cycleRadio(); else if (e.code === 'KeyC') camMode = (camMode + 1) % 2; });
  addEventListener('keyup', e => { const k = KEYMAP[e.code]; if (k) input[k] = false; });
  addEventListener('blur', () => { for (const k in input) input[k] = false; });
  document.querySelectorAll('[data-k]').forEach(b => { const k = b.dataset.k;
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (k === 'horn') { horn(); return; } if (k === 'car') { toggleCar(); return; } input[k] = true; b.classList.add('on'); });
    const off = () => { if (k in input) input[k] = false; b.classList.remove('on'); }; b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('pointerleave', off); b.addEventListener('contextmenu', e => e.preventDefault()); });

  // ---------- collisions between movers ----------
  function collideDyn(a, b) { if (!!a.onBridge !== !!b.onBridge) return 0; const dx = a.x - b.x, dz = a.z - b.z, R = a.r + b.r, d2 = dx * dx + dz * dz; if (d2 >= R * R) return 0; const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d, pen = R - d; a.x += nx * pen / 2; a.z += nz * pen / 2; b.x -= nx * pen / 2; b.z -= nz * pen / 2; const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz; if (rel < 0) { const j = -rel * 0.6; a.vx += j * nx; a.vz += j * nz; b.vx -= j * nx; b.vz -= j * nz; return -rel; } return 0; }
  function collideKin(o, k) { if (!!o.onBridge !== !!k.onBridge) return 0; const dx = o.x - k.x, dz = o.z - k.z, R = o.r + k.r, d2 = dx * dx + dz * dz; if (d2 >= R * R) return 0; const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d; o.x = k.x + nx * R; o.z = k.z + nz * R; const vn = o.vx * nx + o.vz * nz; if (vn < 0) { o.vx -= 1.4 * vn * nx; o.vz -= 1.4 * vn * nz; return -vn; } return 0; }
  const CAPY_LINES = ['El carpincho ni se inmutó.', 'El carpincho te miró con desdén.', 'Al carpincho no le importa tu auto.', 'El carpincho sigue comiendo pasto.'];
  let capyCD = 0, shake = 0;
  function onPlayerHit(o, imp) {
    player.frameImpact = Math.max(player.frameImpact, imp);
    if (o.kind === 'traffic') { o.stun = 1.4; if (imp > 9) addHeat(); }
    else if (o.kind === 'police' || o.kind === 'roadblock') { if (imp > 4 && policeCD <= 0) { policeCD = 2; setWanted(Math.max(wanted, 1) + (wanted > 0 ? 1 : 0)); toast('¡Chocaste un patrullero!'); } }
    else if (o.kind === 'capy') { o.hop = 0.5; if (capyCD <= 0 && imp > 3) { capyCD = 7; toast(rpick(CAPY_LINES)); } }
    if (active && active.s.onHit) active.s.onHit(o, imp);
    if (imp > 8) { thud(imp); shake = Math.min(1.2, imp / 25); player.damage = Math.min(1, player.damage + imp / 400); }
  }
  function peopleVsVehicles() {
    const all = statics.concat(peds.list);
    for (const v of dyns) {
      const sp = Math.hypot(v.vx, v.vz); if (sp < 0.5 && v.kind === 'parked') continue;
      for (const p of all) { if (p.hidden || p.state === 'down') continue; const dx = p.x - v.x, dz = p.z - v.z, R = v.r + 0.45; if (dx * dx + dz * dz >= R * R) continue;
        if (sp > 4) { p.state = 'down'; p.t = 2.2; p.fx = v.x; p.fz = v.z; if (sp > 6) addHeat(); if (Math.random() < 0.6) say(p.name, rpick(HIT_LINES)); v.vx *= 0.85; v.vz *= 0.85; }
        const d = Math.sqrt(dx * dx + dz * dz) || 0.01; if (!p.static) { p.x = v.x + dx / d * R; p.z = v.z + dz / d * R; } }
      if (vendor.state === 'ride') { const dx = vendor.x - v.x, dz = vendor.z - v.z, R = v.r + 0.8; if (dx * dx + dz * dz < R * R && sp > 4) { vendor.state = 'down'; vendor.t = 2.5; if (Math.random() < 0.7) say('El chipero', '¡Mi chipá! ¡Se me cayó todo el chipá!'); addHeat(); } }
      if (mode === 'foot' && hero.down <= 0) { const dx = hero.x - v.x, dz = hero.z - v.z, R = v.r + hero.r; if (dx * dx + dz * dz < R * R) { const d = Math.sqrt(dx * dx + dz * dz) || 0.01; hero.x = v.x + dx / d * R; hero.z = v.z + dz / d * R; if (sp > 5) { hero.down = 1.3; toast(rpick(['¡Ay! Te atropellaron.', '¡Auch! Mirá antes de cruzar.'])); thud(20); } } }
    }
    if (mode === 'foot') {
      for (const t of traffic.cars) { const dx = hero.x - t.x, dz = hero.z - t.z, R = t.r + hero.r; if (dx * dx + dz * dz < R * R) { const d = Math.sqrt(dx * dx + dz * dz) || 0.01; hero.x = t.x + dx / d * R; hero.z = t.z + dz / d * R; if (t.v > 6 && hero.down <= 0) { hero.down = 1.3; toast('¡Ay! Te atropellaron.'); thud(20); } } }
      for (const p of all) { if (p.hidden) continue; const dx = hero.x - p.x, dz = hero.z - p.z, R = 0.45 + hero.r; if (dx * dx + dz * dz < R * R) { const d = Math.sqrt(dx * dx + dz * dz) || 0.01; hero.x = p.x + dx / d * R; hero.z = p.z + dz / d * R; } }
    }
  }
  function heroUpdate(dt) {
    const g = hero.p.g;
    if (hero.down > 0) { hero.down -= dt; g.rotation.x = -Math.PI / 2; g.position.set(hero.x, world.heightAt(hero) + 0.3, hero.z); return; }
    g.rotation.x = 0;
    const fwd = (input.gas ? 1 : 0) - (input.brake ? 0.6 : 0);
    const speed = fwd * (input.hb ? 9.5 : 4.8) * (hyd <= 0 ? 0.6 : 1);
    hero.a += ((input.left ? 1 : 0) - (input.right ? 1 : 0)) * 3.2 * dt;
    hero.vx = Math.sin(hero.a) * speed; hero.vz = Math.cos(hero.a) * speed;
    hero.x += hero.vx * dt; hero.z += hero.vz * dt; world.collide(hero, hero.r);
    if (!world.onLand(hero.x, hero.z) && !hero.onBridge) { hero.x -= hero.vx * dt; hero.z -= hero.vz * dt; }
    g.position.set(hero.x, world.heightAt(hero) + 0.12, hero.z); g.rotation.y = hero.a; animPerson(hero.p, Math.abs(speed), dt);
  }
  const groundY = p => world.heightAt(p) + 0.12;

  // ---------- minimap ----------
  const [MX0, MZ0, MX1, MZ1] = world.bounds; const MS = 0.4;
  const mapImg = document.createElement('canvas'); mapImg.width = (MX1 - MX0) * MS; mapImg.height = (MZ1 - MZ0) * MS;
  { const g = mapImg.getContext('2d'); const X = x => (x - MX0) * MS, Z = z => (z - MZ0) * MS;
    g.fillStyle = '#4a5f78'; g.fillRect(0, 0, mapImg.width, mapImg.height);
    g.fillStyle = '#4b5a3c'; for (const poly of world.lands) { g.beginPath(); for (let i = 0; i < poly.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(poly[i]), Z(poly[i + 1])); g.fill(); }
    g.fillStyle = '#5e9a48'; for (const pk of world.parks) { g.beginPath(); for (let i = 0; i < pk.poly.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(pk.poly[i]), Z(pk.poly[i + 1])); g.fill(); }
    g.fillStyle = 'rgba(140,128,116,.9)'; for (const b of world.buildingsMeta) g.fillRect(X(b.x) - 3, Z(b.z) - 3, 6, 6);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const e of G.edges) { g.strokeStyle = e.ped ? '#e08a5c' : e.dirt ? '#b26a4a' : e.w >= 9 ? '#fff4dc' : '#e6dccb'; g.lineWidth = Math.max(2, e.w * MS); g.beginPath(); e.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](X(p[0]), Z(p[1]))); g.stroke(); }
    g.strokeStyle = '#ffffff'; g.lineWidth = 14 * MS; g.beginPath(); g.moveTo(X(world.B0.x), Z(world.B0.z)); g.lineTo(X(world.B1.x), Z(world.B1.z)); g.stroke(); }
  const mctx = $('minimap').getContext('2d');
  function drawMinimap(T) {
    const W = 300, H = 300, V = 420, k = W / (V * MS), s = MS * k; const c = ctrl(); const px = c.x, pz = c.z;
    const toM = (x, z) => [W / 2 + (x - px) * s, H / 2 + (z - pz) * s];
    mctx.setTransform(1, 0, 0, 1, 0, 0); mctx.fillStyle = '#4a5f78'; mctx.fillRect(0, 0, W, H);
    mctx.drawImage(mapImg, W / 2 - (px - MX0) * s, H / 2 - (pz - MZ0) * s, mapImg.width * k, mapImg.height * k);
    const dot = (x, z, r, fill, edge) => { let [mx, my] = toM(x, z); if (edge) { mx = clamp(mx, 10, W - 10); my = clamp(my, 10, H - 10); } mctx.beginPath(); mctx.arc(mx, my, r, 0, 7); mctx.fillStyle = fill; mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = '#1a1024'; mctx.stroke(); };
    if (!active) MISSIONS.forEach(m => { if (unlocked(m)) dot(m.at.x, m.at.z, 9, save.done.includes(m.id) ? '#bbb' : m.color, true); });
    if (vendor.state !== 'down') dot(vendor.x, vendor.z, 5, '#ffa94d', false);
    const pulse = 8 + Math.sin(T * 6) * 2.5; targets.forEach(t => dot(t.x, t.z, pulse, '#ff5d9e', true));
    dyns.forEach(v => { if (v.kind === 'police' || v.kind === 'roadblock') dot(v.x, v.z, 6, Math.sin(T * 12) > 0 ? '#ff3d3d' : '#3d8bff', false); else if (v.kind === 'hincha') dot(v.x, v.z, 6, '#ffffff', false); else if (v.kind === 'racer') dot(v.x, v.z, 6, '#9b5cff', false); else if (v.kind === 'parked' && v === player) dot(v.x, v.z, 6, '#7fd3ff', true); });
    const fx = Math.sin(c.a), fz = Math.cos(c.a), lx = fz, lz = -fx; const C = [W / 2, H / 2];
    mctx.beginPath(); mctx.moveTo(C[0] + fx * 14, C[1] + fz * 14); mctx.lineTo(C[0] - fx * 9 + lx * 9, C[1] - fz * 9 + lz * 9); mctx.lineTo(C[0] - fx * 5, C[1] - fz * 5); mctx.lineTo(C[0] - fx * 9 - lx * 9, C[1] - fz * 9 - lz * 9); mctx.closePath();
    mctx.fillStyle = mode === 'car' ? '#ffd23f' : '#ff8fc7'; mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = '#1a1024'; mctx.stroke();
  }

  // ---------- camera ----------
  let camSnap = true, camMode = 0;
  const camLook = new THREE.Vector3(), tmpV = new THREE.Vector3(), probe = { x: 0, z: 0 };
  let camOverride = null;
  function chaseCam(dt) {
    if (camOverride) { camera.position.set(...camOverride[0]); camera.lookAt(...camOverride[1]); return; }
    const c = ctrl(); const fx = Math.sin(c.a), fz = Math.cos(c.a), y = mode === 'car' ? player.y : world.heightAt(hero);
    if (mode === 'car' && camMode === 1) { // hood camera
      camera.position.set(c.x + fx * 0.6, y + 1.35, c.z + fz * 0.6); camLook.set(c.x + fx * 20, y + 1.1, c.z + fz * 20); camera.lookAt(camLook); return;
    }
    let dist, h, ahead;
    if (mode === 'car') { dist = (player.moto ? 7 : player.r > 3 ? 16 : 10) + Math.min(Math.abs(player.spd) / 50, 1) * 3.5; h = player.moto ? 3.0 : player.r > 3 ? 6 : 3.7; ahead = 6; } else { dist = 5.2; h = 2.6; ahead = 2.5; }
    // pull the camera in when a building is behind
    let dd = dist; if (!(c.onBridge)) for (let k = 2; k <= 6; k++) { const d = dist * k / 6; if (world.hitsBuilding(c.x - fx * d, c.z - fz * d, 0.8)) { dd = Math.max(3.5, d - 1.5); break; } }
    tmpV.set(c.x - fx * dd, y + h, c.z - fz * dd);
    if (camSnap) { camera.position.copy(tmpV); camSnap = false; } else camera.position.lerp(tmpV, 1 - Math.exp(-(mode === 'car' ? 6 : 8) * dt));
    camLook.set(c.x + fx * ahead, y + (mode === 'car' ? 1.4 : 1.5), c.z + fz * ahead);
    if (shake > 0.01 && !reduceMotion) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.exp(-8 * dt); }
    camera.lookAt(camLook);
  }

  // ---------- HUD ----------
  function hudUpdate() {
    setText('money', '$' + save.money.toLocaleString('es-AR'));
    $('speedo').hidden = mode !== 'car'; if (mode === 'car') setText('speed', String(Math.round(Math.abs(player.spd) * 3.6)));
    setText('goldCount', 'Carpinchos dorados ' + save.gold.length + '/10');
    const hh = Math.floor(hour), mm = Math.floor((hour - hh) * 6) * 10; const ck = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); const lbl = hourLabel() + (rainLevel > 0.4 ? ' · Tormenta' : '');
    if (hudCache.clock !== ck + lbl) { hudCache.clock = ck + lbl; const el = $('clock'); el.innerHTML = ''; el.append(ck + ' · '); const b = document.createElement('b'); b.textContent = lbl; el.append(b); }
    $('hydBar').style.width = hyd.toFixed(0) + '%'; $('hyd').classList.toggle('low', hyd < 20);
    const w = String(wanted); if (hudCache.w !== w) { hudCache.w = w; $('wanted').querySelectorAll('i').forEach((el, i) => el.classList.toggle('on', i < wanted)); }
    $('escape').hidden = wanted === 0; if (wanted > 0) $('escapeBar').style.width = (escapeT / 9 * 100).toFixed(0) + '%';
    setText('tCar', mode === 'car' ? 'Bajar' : 'Subir'); setText('tHb', mode === 'car' ? 'Derrape' : 'Correr'); $('tHorn').style.visibility = mode === 'car' ? 'visible' : 'hidden';
    curAction = computeAction(); const pr = $('prompt');
    if (curAction) { const hint = curAction.hint !== undefined ? curAction.hint : isTouch ? 'Tocá acá' : 'Apretá E'; const key = curAction.label + '|' + hint; if (hudCache.pr !== key) { hudCache.pr = key; pr.innerHTML = ''; pr.append(curAction.label); if (hint) { const sm = document.createElement('small'); sm.textContent = hint; pr.append(sm); } } pr.hidden = false; }
    else { pr.hidden = true; hudCache.pr = ''; }
  }

  // ---------- init ----------
  ownCar = makeOwnCar(); player = ownCar; hero.p = makeHero(); initAudio();
  let T = 0;
  function update(dt) {
    T += dt; hornCD -= dt; capyCD -= dt;
    if (state !== 'play') return;
    clockUpdate(dt); hydUpdate(dt);
    const c = ctrl();
    const obstacles = [c, ...dyns.filter(v => v !== c), ...capys, ...statics, ...(vendor.state === 'ride' ? [vendor] : [])].filter(o => !o.hidden);
    traffic.update(dt, c, obstacles, isSiesta());
    if (mode === 'car') {
      player.frameImpact = 0;
      const thr = player.frozen ? 0 : (input.gas ? 1 : 0) - (input.brake ? 1 : 0);
      const st = player.frozen ? 0 : (input.left ? 1 : 0) - (input.right ? 1 : 0);
      const imp = stepDyn(player, thr, st, input.hb && !player.frozen, dt);
      if (imp > 0) { player.frameImpact = Math.max(player.frameImpact, imp); if (imp > 9) { thud(imp); shake = Math.min(1.2, imp / 25); player.damage = Math.min(1, player.damage + imp / 400); } }
      if (player.drift && !player.moto) skids.add(player);
    } else heroUpdate(dt);
    for (const v of dyns) { if (v === player && mode === 'car') continue; if (v.ai) v.ai(v, dt); else if (Math.abs(v.vx) + Math.abs(v.vz) > 0.01) stepDyn(v, 0, 0, true, dt); }
    const me = mode === 'car' ? player : null;
    for (let i = 0; i < dyns.length; i++) for (let j = i + 1; j < dyns.length; j++) { const a = dyns[i], b = dyns[j]; const im = collideDyn(a, b); if (im > 0) { if (a === me) onPlayerHit(b, im); else if (b === me) onPlayerHit(a, im); } }
    for (const d of dyns) { for (const t of traffic.cars) { const im = collideKin(d, t); if (im > 0 && d === me) onPlayerHit(t, im); } for (const cp of capys) { const im = collideKin(d, cp); if (im > 0) { if (d === me) onPlayerHit(cp, im); else cp.hop = 0.4; } } }
    peopleVsVehicles();
    for (const v of dyns) placeMesh(v, dt);
    capyUpdate(dt, T); peds.update(dt, c, isSiesta(), c, groundY); vendor.update(dt, isSiesta(), c, T);
    const night = hour >= 20 || hour < 2;
    for (const p of statics) { const hide = (p.night && !night) || p.hidden; p.p.g.visible = !hide && distTo(p, c.x, c.z) < 180; if (hide) continue;
      if (p.state === 'down') { p.t -= dt; p.p.g.rotation.x = -Math.PI / 2; if (p.t <= 0) { p.p.g.rotation.x = 0; p.state = 'idle'; } }
      else if (p.state === 'flee') p.state = 'idle';
      else if (p.idle) p.idle(p, dt, T); else animPerson(p.p, 0, dt);
      p.p.g.position.set(p.x, 0.17 + (p.yOff || 0), p.z); p.p.g.rotation.y = p.a; }
    if (trapito && distTo(trapito, c.x, c.z) > 60 && mode === 'car') trapitoCheck(null);
    wantedUpdate(dt);
    if (active) { for (const t of targets) if (t.v) { t.x = t.v.x; t.z = t.v.z; } const r = active.m.update.call(active.m, active.s, dt); if (r && active) { if (r.win) finishMission(true); else if (r.fail) finishMission(false, r.fail); } }
    targets.forEach((t, i) => { const b = targetBeacons[i]; if (b) b.position.set(t.x, world.heightAt({ x: t.x, z: t.z, onBridge: t.onBridge }), t.z); b && b.children[1].scale.setScalar(1 + Math.sin(T * 5) * 0.12); });
    const cp = camera.position; const fade = b => { const d = Math.hypot(b.position.x - cp.x, b.position.z - cp.z); b.children[0].material.opacity = clamp((d - 8) / 30, 0, 1) * 0.22; };
    markers.forEach((b, i) => { b.visible = !active && unlocked(MISSIONS[i]); b.children[2].position.y = 9 + Math.sin(T * 2 + i) * 0.6; if (b.visible) fade(b); });
    targetBeacons.forEach(b => { if (b.visible) fade(b); });
    for (const g of golds) { if (g.done) continue; g.m.position.set(g.x, (g.onBridge ? world.bridgeProfile(0.22) : 0) + 0.8 + Math.sin(T * 2.5 + g.i) * 0.4, g.z); g.m.rotation.y = T * 1.6 + g.i;
      if (near(g.x, g.z, 5) && (!g.onBridge || (ctrl().onBridge))) { g.done = true; scene.remove(g.m); save.gold.push(g.i); save.money += 50; persist(); jingle(); toast(save.gold.length >= 10 ? '¡Los 10 carpinchos dorados! Tu auto ahora es dorado.' : '¡Carpincho dorado! ' + save.gold.length + ' de 10 · +$50'); } }
    florUpdate(dt); radioSchedule(); radioUpdate(dt);
    chaseCam(dt); hudUpdate(); drawMinimap(T);
    gfx.setHeadlight(mode === 'car', player.x, player.y, player.z, Math.sin(player.a), Math.cos(player.a));
    VM.head.emissiveIntensity = 0.3 + gfx.state.nightF * 4;
    if (AC) { const t = AC.currentTime; const sp = mode === 'car' ? Math.abs(player.spd) : 0; engOsc.frequency.setTargetAtTime(38 + sp * 2.4, t, 0.06); engGain.gain.setTargetAtTime(mode === 'car' ? 0.022 + Math.min(sp / 50, 1) * 0.035 + (input.gas ? 0.01 : 0) : 0, t, 0.1); const cops = wanted > 0; sirGain.gain.setTargetAtTime(cops ? 0.03 : 0, t, 0.2); if (cops) sirOsc.frequency.setTargetAtTime(700 + Math.sin(T * 6) * 180, t, 0.03); radioGain.gain.setTargetAtTime(mode === 'car' && station ? 0.9 : 0, t, 0.1); }
    const lightsOn = Math.sin(T * 14) > 0; VM.lightR.emissiveIntensity = lightsOn ? 4 : 0.2; VM.lightB.emissiveIntensity = lightsOn ? 0.2 : 4;
  }
  toast(save.done.length ? '¡Volviste, che! Seguí con las misiones.' : 'Bienvenido a Corrientes. Con F te bajás del auto y podés hablar con la gente.', false, 4.5);
  return { update, get hour() { return hour; }, get rain() { return rainLevel; }, focus: () => ctrl(), get state() { return state; }, debug: { cam: (p, l) => { camOverride = p ? [p, l] : null; }, homePets, casaF: L.casa.f, setHour: h => { hour = h; }, storm: () => { storm = 1; stormT = 60; }, ctrl, player: () => player, hero, traffic, peds, start: id => startMission(MISSIONS.find(m => m.id === id)), dyns, toggleCar, get mode() { return mode; }, S } };
}
