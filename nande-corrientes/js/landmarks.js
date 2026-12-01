// Hand-modeled landmarks placed at their real positions: bridge, churches, lighthouse, port, stadiums, Corsódromo, signs.
import * as THREE from 'three';

const M = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.75 }, o));
const fontF = s => `${s}px Bungee, "Arial Black", Impact, sans-serif`;
export function textTex(text, bg, fg, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  let fs = Math.floor(h * 0.58); g.font = fontF(fs); while (g.measureText(text).width > w * 0.9 && fs > 8) { fs -= 2; g.font = fontF(fs); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + fs * 0.05);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
export function textSprite(text, w, bg, fg) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); if (g.roundRect) g.roundRect(4, 4, 504, 88, 40); else g.rect(4, 4, 504, 88); g.fill();
  let fs = 46; g.font = fontF(fs); while (g.measureText(text).width > 470 && fs > 10) { fs -= 2; g.font = fontF(fs); }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false })); s.scale.set(w, w * 96 / 512, 1); s.renderOrder = 6; return s;
}
function box(scene, mat, w, h, d, x, y, z, ry = 0) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; scene.add(m); return m; }

export function buildLandmarks(scene, world) {
  const P = world.P, G = world.G;
  const L = {};
  // nearest road frontage to a point: returns road point, unit normal from road toward the point, and road direction
  function frontage(x, z) {
    const ni = world.nearestNode(x, z); let best = null, bd = 1e18;
    const cand = new Set(G.nodes[ni].edges); for (const ei of G.nodes[ni].edges) { const e = G.edges[ei]; for (const nn of [e.a, e.b]) for (const k of G.nodes[nn].edges) cand.add(k); }
    for (const ei of cand) { const e = G.edges[ei]; for (let s = 0; s <= e.len; s += 2) { const p = world.edgePointAt(e, s); const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = { p, e }; } } }
    const { p, e } = best; let nx = -p.uz, nz = p.ux; if ((x - p.x) * nx + (z - p.z) * nz < 0) { nx = -nx; nz = -nz; }
    return { x: p.x, z: p.z, nx, nz, ux: p.ux, uz: p.uz, w: e.w, edge: e };
  }
  L.frontage = frontage;
  function signAt(place, text, bg, fg, dist, y, width = 9, height = 1.6) {
    const f = frontage(place.x, place.z); const o = f.w / 2 + (dist ?? 3.2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: textTex(text, bg, fg, 1024, Math.round(1024 * height / width)), emissive: 0xffffff, emissiveIntensity: 0.15, roughness: 0.6 }));
    m.material.emissiveMap = m.material.map;
    m.position.set(f.x + f.nx * o, y, f.z + f.nz * o); m.rotation.y = Math.atan2(-f.nx, -f.nz); scene.add(m);
    return { mesh: m, f, x: f.x + f.nx * (f.w / 2 + 1.3), z: f.z + f.nz * (f.w / 2 + 1.3), roadX: f.x, roadZ: f.z };
  }
  L.signAt = signAt;

  // ---------- Puente General Belgrano ----------
  {
    const B0 = world.B0, B1 = world.B1, len = world.BLEN; const ux = (B1.x - B0.x) / len, uz = (B1.z - B0.z) / len; const ang = Math.atan2(ux, uz);
    const deck = M(0xcfc8bd), asph = M(0x3c3a40, { roughness: 0.9 }), rail = M(0xe9e4dc), conc = M(0xd8d2c8);
    const N = 90;
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N; const y0 = world.bridgeProfile(t0), y1 = world.bridgeProfile(t1);
      const segL = len / N; const midT = (t0 + t1) / 2; const x = B0.x + ux * len * midT, z = B0.z + uz * len * midT;
      const pitch = Math.atan2(y1 - y0, segL);
      const g = new THREE.Group(); g.position.set(x, (y0 + y1) / 2, z); g.rotation.order = 'YXZ'; g.rotation.y = ang; g.rotation.x = -pitch; scene.add(g);
      const d = new THREE.Mesh(new THREE.BoxGeometry(17, 1.4, segL + 0.1), deck); d.position.y = -0.75; d.castShadow = d.receiveShadow = true; g.add(d);
      const a = new THREE.Mesh(new THREE.BoxGeometry(14, 0.06, segL + 0.1), asph); a.receiveShadow = true; g.add(a);
      for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.1, segL + 0.1), rail); r.position.set(s * 7.4, 0.55, 0); g.add(r); }
      if (k % 4 === 2) { const ym = (y0 + y1) / 2; for (const s of [-1, 1]) { const pier = new THREE.Mesh(new THREE.BoxGeometry(2.2, ym + 2, 2.2), conc); pier.position.set(x + Math.cos(ang) * s * 4.5, (ym - 1.6) / 2 - 0.5, z - Math.sin(ang) * s * 4.5); pier.castShadow = true; scene.add(pier); } }
    }
    const cab = []; const towerMat = M(0xd9d4cc);
    for (const tt of [0.14, 0.3]) {
      const x = B0.x + ux * len * tt, z = B0.z + uz * len * tt, yd = world.bridgeProfile(tt);
      for (const s of [-1, 1]) { const px = x + Math.cos(ang) * s * 9.5, pz = z - Math.sin(ang) * s * 9.5; const leg = new THREE.Mesh(new THREE.BoxGeometry(2.4, 85, 2.4), towerMat); leg.position.set(px, 41, pz); leg.rotation.y = ang; leg.castShadow = true; scene.add(leg); }
      for (const hy of [yd - 2, 60, 80]) { const beam = new THREE.Mesh(new THREE.BoxGeometry(21.4, 2.2, 2.4), towerMat); beam.position.set(x, hy, z); beam.rotation.y = ang; beam.castShadow = true; scene.add(beam); }
      for (const s of [-1, 1]) for (let k = 1; k <= 12; k++) for (const dir of [-1, 1]) {
        const t2 = tt + dir * k * 0.0075; if (t2 < 0.01 || t2 > 0.99) continue; const cx = B0.x + ux * len * t2, cz = B0.z + uz * len * t2, cy = world.bridgeProfile(t2) + 1;
        cab.push(x + Math.cos(ang) * s * 9.5, 82 - k * 1.6, z - Math.sin(ang) * s * 9.5, cx + Math.cos(ang) * s * 7.4, cy, cz - Math.sin(ang) * s * 7.4);
      }
    }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(cab, 3));
    scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xf6efe4 })));
    // welcome arches at both ends
    const arch = (t, front, back, cA, cB) => {
      const x = B0.x + ux * len * t, z = B0.z + uz * len * t, y0 = world.bridgeProfile(t);
      for (const s of [-1, 1]) { box(scene, conc, 1.6, 12, 1.6, x + Math.cos(ang) * s * 9, y0 + 6, z - Math.sin(ang) * s * 9, ang); world.addCircle(x + Math.cos(ang) * s * 9, z - Math.sin(ang) * s * 9, 1.1); }
      box(scene, conc, 20, 3, 1.2, x, y0 + 12, z, ang);
      for (const [txt, col, dir] of [[front, cA, 1], [back, cB, -1]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(18, 2.4), new THREE.MeshStandardMaterial({ map: textTex(txt, col, '#ffffff', 1024, 137), roughness: 0.6 })); m.position.set(x - ux * 0.62 * dir, y0 + 12, z - uz * 0.62 * dir); m.rotation.y = ang + (dir > 0 ? Math.PI : 0); scene.add(m); }
    };
    arch(0.012, 'PUENTE GRAL. BELGRANO', 'BIENVENIDOS A CORRIENTES', '#2f5d8a', '#c0392b');
    arch(0.99, 'BIENVENIDOS A CHACO', 'PUENTE A CORRIENTES', '#1f7a5a', '#2f5d8a');
  }

  // ---------- churches: domes and towers ----------
  const church = (p, domeCol, towers) => {
    const white = M(0xf3ecd9), dome = M(domeCol, { metalness: 0.3, roughness: 0.4 });
    const d = new THREE.Mesh(new THREE.SphereGeometry(5.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), dome); d.position.set(p.x, 18, p.z); d.castShadow = true; scene.add(d);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 4, 20), white); drum.position.set(p.x, 16, p.z); drum.castShadow = true; scene.add(drum);
    const cross = box(scene, M(0xd8b04a, { metalness: 0.8, roughness: 0.3 }), 0.3, 2.4, 0.3, p.x, 24.6, p.z); box(scene, cross.material, 1.4, 0.3, 0.3, p.x, 25, p.z);
    const f = frontage(p.x, p.z);
    for (let k = 0; k < towers; k++) { const s = towers === 1 ? 0 : (k ? 1 : -1); const tx = p.x - f.nx * 8 + (-f.nz) * s * 7, tz = p.z - f.nz * 8 + f.nx * s * 7;
      box(scene, white, 4, 26, 4, tx, 13, tz); const cap = new THREE.Mesh(new THREE.ConeGeometry(3, 5, 4), dome); cap.position.set(tx, 28.5, tz); cap.rotation.y = Math.PI / 4; cap.castShadow = true; scene.add(cap); world.addCircle(tx, tz, 2.6); }
  };
  church(P.catedral, 0x5a8aa8, 2); church(P.merced, 0x8a6a4a, 1);

  // ---------- Casa de Gobierno flags ----------
  { const f = frontage(P.casaGobierno.x, P.casaGobierno.z); for (const s of [-1, 0, 1]) { const x = f.x + f.nx * (f.w / 2 + 2) + (-f.nz) * s * 4, z = f.z + f.nz * (f.w / 2 + 2) + f.nx * s * 4; box(scene, M(0xdddddd, { metalness: 0.7 }), 0.12, 9, 0.12, x, 4.5, z); const fl = box(scene, M(s === 0 ? 0x74acdf : s < 0 ? 0xf2f2f2 : 0x74acdf), 0.05, 1.1, 1.8, x, 8.3, z - 0.9); fl.castShadow = false; world.addCircle(x, z, 0.15); } }

  // ---------- Faro del Parque Mitre ----------
  { const p = P.faroMitre; for (let k = 0; k < 6; k++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(1.6 - k * 0.12, 1.7 - k * 0.12, 3.4, 16), M(k % 2 ? 0xd8333a : 0xf5f0e8)); c.position.set(p.x, 1.7 + k * 3.4, p.z); c.castShadow = true; scene.add(c); }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.6, 12), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xfff0b0, emissiveIntensity: 0 })); lamp.position.set(p.x, 21.6, p.z); scene.add(lamp); L.faroLamp = lamp;
    const capm = new THREE.Mesh(new THREE.ConeGeometry(1.3, 1.4, 12), M(0x333333)); capm.position.set(p.x, 23.1, p.z); scene.add(capm); world.addCircle(p.x, p.z, 1.8); }

  // ---------- Puerto: cranes and containers ----------
  { const p = P.puerto; const f = frontage(p.x, p.z); const bx = f.x + f.nx * (f.w / 2 + 14), bz = f.z + f.nz * (f.w / 2 + 14);
    const cols = [0xc0392b, 0x2f5d8a, 0x2f8a4a, 0xe0a030, 0x8a8a8a];
    for (let k = 0; k < 10; k++) { const s = (k % 5) - 2, r = Math.floor(k / 5); const x = bx + (-f.nz) * s * 3.2 - f.nx * r * 2.8, z = bz + f.nx * s * 3.2 - f.nz * r * 2.8; if (!world.onLand(x, z)) continue; box(scene, M(cols[k % 5], { roughness: 0.6, metalness: 0.3 }), 2.5, 2.6, 6, x, 1.3 + (k % 3 === 0 ? 2.6 : 0) * 0, z, Math.atan2(f.nx, f.nz)); world.addCircle(x, z, 2.2); }
    const crane = M(0xe0a030, { metalness: 0.5, roughness: 0.5 }); const cx = bx + (-f.nz) * 12, cz = bz + f.nx * 12;
    if (world.onLand(cx, cz)) { box(scene, crane, 1, 22, 1, cx, 11, cz); box(scene, crane, 1, 1, 26, cx + f.nx * 8, 22, cz + f.nz * 8, Math.atan2(f.nx, f.nz)); world.addCircle(cx, cz, 0.9); } }

  // ---------- stadiums ----------
  const stadium = (p, c1, c2, name, mural) => {
    const f = frontage(p.x, p.z); const ang = Math.atan2(f.ux, f.uz); const g = new THREE.Group(); g.position.set(p.x, 0, p.z); g.rotation.y = ang; scene.add(g);
    const sm = [M(c1), M(c2)];
    for (let k = 0; k < 14; k++) for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(6, 9, 8), sm[k % 2]); b.position.set(s * 34, 4.5, -39 + k * 6); b.castShadow = true; g.add(b); }
    for (let k = 0; k < 10; k++) for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(6, 9, 8), sm[k % 2]); b.position.set(-27 + k * 6, 4.5, s * 46); b.rotation.y = Math.PI / 2; b.castShadow = true; g.add(b); }
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(60, 84), M(0x3f9a46)); pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.2; g.add(pitch);
    for (const [x, z] of [[-37, -49], [37, -49], [-37, 49], [37, 49]]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.8, 30, 0.8), M(0x9a9aa0, { metalness: 0.6 })); t.position.set(x, 15, z); g.add(t); const l = new THREE.Mesh(new THREE.BoxGeometry(4, 2, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfffbe0, emissiveIntensity: 0.6 })); l.position.set(x, 30, z); g.add(l); }
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(22, 3.5), new THREE.MeshStandardMaterial({ map: textTex(name, c1, c2, 1024, 163), roughness: 0.6 })); sg.position.set(0, 11.5, 50.1); g.add(sg);
    if (mural) { const mm = new THREE.Mesh(new THREE.PlaneGeometry(24, 8), new THREE.MeshStandardMaterial({ map: mural, roughness: 0.8 })); mm.position.set(0, 4.5, 50.1); g.add(mm); }
    // colliders: the stands ring as segments
    const corners = [[-37, -49], [37, -49], [37, 49], [-37, 49]].map(([x, z]) => [p.x + x * Math.cos(ang) + z * Math.sin(ang), p.z - x * Math.sin(ang) + z * Math.cos(ang)]);
    for (let i = 0; i < 4; i++) { const a = corners[i], b = corners[(i + 1) % 4]; const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4); for (let k = 0; k <= n; k++) world.addCircle(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, 2.4); }
    return { g, entrance: { x: f.x, z: f.z } };
  };
  const muralTex = (big, l1, l2, bg, stripe, fg, bigCol) => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 340; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 340); g.globalAlpha = 0.3; g.fillStyle = stripe; for (let x = -400; x < 1100; x += 120) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 50, 0); g.lineTo(x + 250, 340); g.lineTo(x + 200, 340); g.fill(); } g.globalAlpha = 1;
    g.fillStyle = bigCol; g.font = fontF(230); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(big, 180, 185);
    g.fillStyle = fg; g.textAlign = 'left'; let fs = 66; g.font = fontF(fs); while (g.measureText(l1).width > 620 && fs > 20) { fs -= 2; g.font = fontF(fs); } g.fillText(l1, 370, 140);
    fs = 42; g.font = fontF(fs); while (g.measureText(l2).width > 620 && fs > 16) { fs -= 2; g.font = fontF(fs); } g.fillText(l2, 370, 225);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  L.boca = stadium(P.bocaUnidos, '#d4231c', '#ffd21f', 'BOCA UNIDOS', muralTex('BU', 'EL AURIRROJO', 'BOCA UNIDOS · CORRIENTES', '#c41e18', '#ffd21f', '#ffffff', '#ffd21f'));
  L.mandiyu = stadium(P.mandiyu, '#11873f', '#ffffff', 'MANDIYÚ', muralTex('10', 'ACÁ DIRIGIÓ EL DIEGO', 'MANDIYÚ · 1994', '#0f7a39', '#ffffff', '#ffffff', '#ffd23f'));

  // ---------- Corsódromo (stands along a street) ----------
  { const p = P.corsodromo; const f = frontage(p.x, p.z); const ang = Math.atan2(f.ux, f.uz); const g = new THREE.Group(); g.position.set(f.x, 0, f.z); g.rotation.y = ang; scene.add(g);
    const cols = [0xff4fa0, 0xffd23f, 0x2fd0d0, 0x9b5cff, 0xff7a2f];
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(5, 2 + k * 2, 8), M(cols[(i + k) % 5])); b.position.set(s * (f.w / 2 + 3.5 + k * 5), 1 + k, -44 + i * 8); b.castShadow = true; g.add(b); }
    const arch = M(0xd8d2c8); for (const s of [-1, 1]) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13, 1.4), arch); pl.position.set(s * (f.w / 2 + 1.5), 6.5, -50); g.add(pl); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(f.w + 4.4, 3, 1.2), arch); top.position.set(0, 13, -50); g.add(top);
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(f.w + 3, 2.5), new THREE.MeshStandardMaterial({ map: textTex('CORSÓDROMO', '#9b2fd6', '#ffd23f', 1024, 160), emissive: 0xffffff, emissiveIntensity: 0.2 })); sg.material.emissiveMap = sg.material.map; sg.position.set(0, 13, -49.35); g.add(sg);
    const lp = []; const flags = new THREE.Group(); g.add(flags);
    for (let z = -40; z <= 44; z += 8) for (let k = 0; k < 9; k++) { const t = (k + 0.5) / 9; const x = -f.w / 2 - 2 + t * (f.w + 4); const y = 9 - Math.sin(Math.PI * t) * 1.6; const fl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.05), new THREE.MeshStandardMaterial({ color: cols[(k + Math.abs(z / 8 | 0)) % 5], emissive: cols[(k + 1) % 5], emissiveIntensity: 0.25 })); fl.position.set(x, y - 0.5, z); flags.add(fl); }
    L.corso = { x: f.x, z: f.z, ux: f.ux, uz: f.uz, w: f.w };
    for (const s of [-1, 1]) for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) { const lx = s * (f.w / 2 + 3.5 + k * 5), lz = -44 + i * 8; world.addCircle(f.x + f.uz * lx + f.ux * lz, f.z - f.ux * lx + f.uz * lz, 2.6); }
  }

  // ---------- signs for story places ----------
  const offset = (p, dx, dz) => ({ x: p.x + dx, z: p.z + dz });
  L.banco = signAt(P.junin, 'BANCO TARAGÜÍ', '#2f3f5a', '#ffd23f', 0.6, 5.2, 10, 1.4);
  L.panaderia = signAt(offset(P.junin, -170, -60), 'CHIPÁ · DOÑA COCA', '#7a2f1c', '#ffd23f', 0.6, 4.2, 8, 1.3);
  L.taller = signAt(offset(P.libertad, 140, 30), 'TALLER DEL TÍO CACHO', '#c0392b', '#fff1dc', 0.6, 4.6, 9, 1.4);
  L.casa = signAt(P.cambaCua, 'CASA', '#ff8fc7', '#2a1024', 0.6, 3.4, 3.5, 1.1);
  L.teatro = signAt(P.teatroVera, 'TEATRO VERA', '#3a1a2a', '#ffd9a0', 0.6, 6.5, 9, 1.4);
  L.doña = signAt(offset(P.libertad, -60, 80), 'ALMACÉN LA DOÑA', '#2f8a4a', '#fff4e0', 0.6, 3.8, 8, 1.2);
  L.comisaria = signAt(P.comisaria1, 'COMISARÍA 1ra', '#1c4fb0', '#ffffff', 0.6, 4.4, 8, 1.3);
  // bank columns
  { const f = L.banco.f; const fx = f.x + f.nx * (f.w / 2 + 1.0), fz = f.z + f.nz * (f.w / 2 + 1.0); for (let k = -2; k <= 2; k++) { const x = fx + (-f.nz) * k * 2.2, z = fz + f.nx * k * 2.2; const c = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.4, 4.6, 12), M(0xf3efe6)); c.position.set(x, 2.3, z); c.castShadow = true; scene.add(c); world.addCircle(x, z, 0.4); } }

  function update(nightF, t) { if (L.faroLamp) L.faroLamp.material.emissiveIntensity = nightF * 8 * (0.6 + 0.4 * Math.max(0, Math.sin(t * 2))); }
  L.update = update;
  return L;
}
