// City construction from data/city.json (OpenStreetMap-derived): ground, roads, sidewalks, markings,
// buildings, trees, streetlights, river, bridge. Also collision segments, road graph and helpers.
import * as THREE from 'three';
import { groundTextures, facadeMaterials, STYLES } from './textures.js';

export const RTYPES = ['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'living_street', 'unclassified', 'pedestrian', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'];
const SPEED = { trunk: 22, primary: 17, secondary: 15, tertiary: 13, residential: 11, living_street: 7, unclassified: 10, trunk_link: 13, primary_link: 12, secondary_link: 11, tertiary_link: 10 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
let seed = 4271; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const pick = a => a[Math.floor(rnd() * a.length)];

function pip(x, z, poly) { // point in polygon (flat [x,z,...])
  let ins = false; const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2], zi = poly[i * 2 + 1], xj = poly[j * 2], zj = poly[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) ins = !ins;
  }
  return ins;
}

class GeoBuilder { // accumulate triangles with position/normal/uv/color
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  tri(a, b, c, na, uva, uvb, uvc, col) {
    this.p.push(...a, ...b, ...c); this.n.push(...na, ...na, ...na); this.u.push(...uva, ...uvb, ...uvc);
    if (col) this.c.push(...col, ...col, ...col);
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) { this.tri(a, b, c, n, ua, ub, uc, col); this.tri(a, c, d, n, ua, uc, ud, col); }
  geo() {
    if (!this.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere(); return g;
  }
}

export function buildWorld(scene, city, Q) {
  const dm = v => v / 10;
  const NODES = city.nodes; const nx = i => NODES[i * 2] / 10, nz = i => NODES[i * 2 + 1] / 10;
  const P = {}; for (const k in city.places) P[k] = { x: city.places[k][0], z: city.places[k][1] };
  const T = groundTextures();
  const FM = facadeMaterials(Q.physical);
  const [BX0, BZ0, BX1, BZ1] = city.bounds;
  const CH = 300; const chunkKey = (x, z) => Math.floor((x - BX0) / CH) + ',' + Math.floor((z - BZ0) / CH);

  // ---------- collision segments (spatial hash) ----------
  const CELL = 24; const grid = new Map(); let stamp = 1;
  function addSeg(x0, z0, x1, z1, kind) {
    const s = { x0, z0, x1, z1, kind, s: 0 };
    const i0 = Math.floor(Math.min(x0, x1) / CELL), i1 = Math.floor(Math.max(x0, x1) / CELL), j0 = Math.floor(Math.min(z0, z1) / CELL), j1 = Math.floor(Math.max(z0, z1) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i * 100003 + j; let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(s); }
  }
  const circles = [];
  function addCircle(x, z, r) { const s = { cx: x, cz: z, r, s: 0, circle: true }; const i = Math.floor(x / CELL), j = Math.floor(z / CELL); for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const k = a * 100003 + b; let arr = grid.get(k); if (!arr) grid.set(k, arr = []); arr.push(s); } circles.push(s); }

  // ---------- bridge ----------
  const B0 = P.bridgeEast, B1 = P.bridgeWest; const BLEN = Math.hypot(B1.x - B0.x, B1.z - B0.z);
  const bux = (B1.x - B0.x) / BLEN, buz = (B1.z - B0.z) / BLEN;
  const PEAK = 0.22, BH = 34;
  function bridgeProfile(t) { t = clamp(t, 0, 1); return t < PEAK ? BH * Math.sin(Math.PI / 2 * t / PEAK) : BH * Math.cos(Math.PI / 2 * (t - PEAK) / (1 - PEAK)); }
  function bridgeLocal(x, z) { const dx = x - B0.x, dz = z - B0.z; const s = dx * bux + dz * buz; const l = -dx * buz + dz * bux; return { t: s / BLEN, l }; }
  // height for an entity: tracks whether it entered the bridge from one of its ends
  function heightAt(o) {
    const b = bridgeLocal(o.x, o.z);
    const inCorr = Math.abs(b.l) < 9 && b.t > -0.01 && b.t < 1.01;
    if (!inCorr) { o.onBridge = false; return 0; }
    if (o.onBridge === undefined || o.onBridge === false) { if (b.t < 0.02 || b.t > 0.985) o.onBridge = true; }
    return o.onBridge ? bridgeProfile(b.t) : 0;
  }
  function bridgeConstrain(o) { // keep vehicles on the deck
    if (!o.onBridge) return 0;
    const b = bridgeLocal(o.x, o.z); if (b.t < 0.02 || b.t > 0.98) return 0;
    const lim = 6.6 - (o.r || 1) * 0.5;
    if (Math.abs(b.l) > lim) { const push = Math.abs(b.l) - lim; const sx = -buz * Math.sign(b.l), sz = bux * Math.sign(b.l); o.x -= sx * push; o.z -= sz * push; const vn = (o.vx || 0) * sx + (o.vz || 0) * sz; if (vn > 0) { o.vx -= 1.3 * vn * sx; o.vz -= 1.3 * vn * sz; return vn; } }
    return 0;
  }

  // ---------- roads: graph ----------
  const roads = city.roads.map(r => ({ type: RTYPES[r[0]], w: r[1] / 10, flags: r[2], name: r[3] >= 0 ? city.names[r[3]] : '', ids: r.slice(4) }));
  const use = new Map(); roads.forEach(r => r.ids.forEach((id, k) => use.set(id, (use.get(id) || 0) + (k === 0 || k === r.ids.length - 1 ? 2 : 1))));
  const gnodes = new Map(); const G = { nodes: [], edges: [] };
  const gnode = id => { if (!gnodes.has(id)) { gnodes.set(id, G.nodes.length); G.nodes.push({ x: nx(id), z: nz(id), edges: [], maxW: 0, deg: 0 }); } return gnodes.get(id); };
  for (const r of roads) {
    let start = 0;
    for (let k = 1; k < r.ids.length; k++) {
      if (k === r.ids.length - 1 || use.get(r.ids[k]) > 1) {
        const seg = r.ids.slice(start, k + 1); const a = gnode(seg[0]), b = gnode(seg[seg.length - 1]);
        const pts = seg.map(id => [nx(id), nz(id)]); let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (len > 0.5) {
          const e = { a, b, pts, len, w: r.w, type: r.type, oneway: !!(r.flags & 1), bridge: !!(r.flags & 2), dirt: !!(r.flags & 4), ped: !!(r.flags & 8), name: r.name, speed: SPEED[r.type] || 9 };
          const ei = G.edges.length; G.edges.push(e);
          G.nodes[a].edges.push(ei); G.nodes[b].edges.push(ei);
          for (const ni of [a, b]) { G.nodes[ni].maxW = Math.max(G.nodes[ni].maxW, r.w); G.nodes[ni].deg++; }
        }
        start = k;
      }
    }
  }
  // Barrio Libertad: some side streets are red dirt
  for (const e of G.edges) { const m = e.pts[Math.floor(e.pts.length / 2)]; if (e.type === 'residential' && Math.hypot(m[0] - P.libertad.x, m[1] - P.libertad.z) < 520 && rnd() < 0.45) e.dirt = true; }
  const drivable = e => !e.ped;
  G.edgeOther = (ei, ni) => (G.edges[ei].a === ni ? G.edges[ei].b : G.edges[ei].a);
  const nodeGrid = new Map();
  G.nodes.forEach((n, i) => { const k = Math.floor(n.x / 80) + ',' + Math.floor(n.z / 80); let a = nodeGrid.get(k); if (!a) nodeGrid.set(k, a = []); a.push(i); });
  function nearestNode(x, z, filter) {
    const cx = Math.floor(x / 80), cz = Math.floor(z / 80); let best = -1, bd = 1e18;
    for (let r = 0; r < 12 && best < 0; r++) for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      if (Math.max(Math.abs(i - cx), Math.abs(j - cz)) !== r) continue;
      for (const ni of nodeGrid.get(i + ',' + j) || []) { const n = G.nodes[ni]; if (filter && !filter(n, ni)) continue; const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; best = ni; } }
    }
    return best;
  }
  const driveNode = (x, z) => nearestNode(x, z, n => n.edges.some(ei => drivable(G.edges[ei])));
  function bfs(a, b, maxN = 4000) {
    if (a === b) return [a]; const prev = new Map([[a, a]]); const q = [a]; let qi = 0;
    while (qi < q.length && qi < maxN) { const n = q[qi++]; if (n === b) break; for (const ei of G.nodes[n].edges) { const e = G.edges[ei]; if (!drivable(e)) continue; const o = G.edgeOther(ei, n); if (!prev.has(o)) { prev.set(o, n); q.push(o); } } }
    if (!prev.has(b)) return [a]; const p = [b]; let c = b; while (c !== a) { c = prev.get(c); p.push(c); } return p.reverse();
  }

  // ---------- materials ----------
  const rep = (t, s) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(s, s); return c; };
  const MAT = {
    land: new THREE.MeshStandardMaterial({ map: T.soil, color: 0xb0b8a0, roughness: 1 }),
    asphalt: new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.92, metalness: 0 }),
    dirt: new THREE.MeshStandardMaterial({ map: T.dirt, roughness: 1 }),
    tiles: new THREE.MeshStandardMaterial({ map: T.tiles, roughness: 0.8 }),
    sidewalk: new THREE.MeshStandardMaterial({ map: T.sidewalk, roughness: 0.9 }),
    curb: new THREE.MeshStandardMaterial({ color: 0xbdb7ac, roughness: 0.85, side: THREE.DoubleSide }),
    grass: new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1 }),
    pitch: new THREE.MeshStandardMaterial({ map: T.grass, color: 0x9fd080, roughness: 1 }),
    sand: new THREE.MeshStandardMaterial({ map: T.sand, roughness: 1 }),
    mark: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
  const wet = { v: 0 };
  const ROOFMAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  // world-space UVs scale (meters per texture repeat)
  const W_ASPH = 1 / 9, W_SIDE = 1 / 2.5, W_GRASS = 1 / 6, W_SOIL = 1 / 8;

  const chunks = new Map(); // key -> {builders: {matKey: GeoBuilder}}
  const GROUNDK = new Set(['land', 'asphalt', 'dirt', 'tiles', 'sidewalk', 'grass', 'pitch', 'sand', 'mark', 'curb']);
  const getB = (x, z, key) => { const ck = GROUNDK.has(key) ? 'G' + Math.floor((x - BX0) / 700) + ',' + Math.floor((z - BZ0) / 700) : chunkKey(x, z); let c = chunks.get(ck); if (!c) chunks.set(ck, c = {}); return c[key] || (c[key] = new GeoBuilder()); };

  // ---------- ground: land polygons ----------
  function fillPoly(poly, y, matKey, scale, bySeg = true) {
    const contour = []; for (let i = 0; i < poly.length; i += 2) contour.push(new THREE.Vector2(poly[i], poly[i + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) {
      const a = contour[t[0]], b = contour[t[1]], c = contour[t[2]];
      const cx = (a.x + b.x + c.x) / 3, cz = (a.y + b.y + c.y) / 3;
      const gb = getB(cx, cz, matKey);
      // ensure upward facing winding
      const cr = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const [p, q, r] = cr < 0 ? [a, b, c] : [a, c, b];
      gb.tri([p.x, y, p.y], [q.x, y, q.y], [r.x, y, r.y], [0, 1, 0], [p.x * scale, p.y * scale], [q.x * scale, q.y * scale], [r.x * scale, r.y * scale]);
    }
  }
  const lands = city.land.concat(city.land2 || []).map(p => p.map(dm));
  // big land polygons are split into grid cells for chunked rendering
  for (const poly of lands) {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < poly.length; i += 2) { x0 = Math.min(x0, poly[i]); x1 = Math.max(x1, poly[i]); z0 = Math.min(z0, poly[i + 1]); z1 = Math.max(z1, poly[i + 1]); }
    const S = 100;
    for (let gx = Math.floor(x0 / S) * S; gx < x1; gx += S) for (let gz = Math.floor(z0 / S) * S; gz < z1; gz += S) {
      const inside = [[gx, gz], [gx + S, gz], [gx + S, gz + S], [gx, gz + S]].map(([x, z]) => pip(x, z, poly));
      if (inside.every(Boolean)) { const gb = getB(gx + S / 2, gz + S / 2, 'land'); gb.quad([gx, 0, gz], [gx, 0, gz + S], [gx + S, 0, gz + S], [gx + S, 0, gz], [0, 1, 0], [gx * W_SOIL, gz * W_SOIL], [gx * W_SOIL, (gz + S) * W_SOIL], [(gx + S) * W_SOIL, (gz + S) * W_SOIL], [(gx + S) * W_SOIL, gz * W_SOIL]); }
      else if (inside.some(Boolean) || pip(gx + S / 2, gz + S / 2, poly)) {
        // clip the polygon to the cell (Sutherland-Hodgman)
        let pts = []; for (let i = 0; i < poly.length; i += 2) pts.push([poly[i], poly[i + 1]]);
        const clip = (pts, inside, inter) => { const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; const ia = inside(a), ib = inside(b); if (ia) out.push(a); if (ia !== ib) out.push(inter(a, b)); } return out; };
        const ix = (a, b, X) => [X, a[1] + (b[1] - a[1]) * (X - a[0]) / (b[0] - a[0])], iz = (a, b, Z) => [a[0] + (b[0] - a[0]) * (Z - a[1]) / (b[1] - a[1]), Z];
        pts = clip(pts, p => p[0] >= gx, (a, b) => ix(a, b, gx)); if (pts.length < 3) continue;
        pts = clip(pts, p => p[0] <= gx + S, (a, b) => ix(a, b, gx + S)); if (pts.length < 3) continue;
        pts = clip(pts, p => p[1] >= gz, (a, b) => iz(a, b, gz)); if (pts.length < 3) continue;
        pts = clip(pts, p => p[1] <= gz + S, (a, b) => iz(a, b, gz + S)); if (pts.length < 3) continue;
        fillPoly(pts.flat(), 0, 'land', W_SOIL);
      }
    }
    for (let i = 0; i < poly.length; i += 2) { const j = (i + 2) % poly.length; addSeg(poly[i], poly[i + 1], poly[j], poly[j + 1], 'shore'); }
  }
  const onLand = (x, z) => lands.some(p => pip(x, z, p));
  // parks, pitches, beaches
  const parks = city.parks.map(p => ({ kind: p[0], poly: p.slice(1).map(dm) }));
  for (const pk of parks) fillPoly(pk.poly, 0.17, pk.kind === 1 ? 'pitch' : pk.kind === 3 ? 'sand' : 'grass', W_GRASS);

  // ---------- roads geometry ----------
  const ROAD_Y = { trunk: 0.075, primary: 0.07, secondary: 0.065, tertiary: 0.06, residential: 0.055, living_street: 0.05, unclassified: 0.05, pedestrian: 0.2, trunk_link: 0.072, primary_link: 0.068, secondary_link: 0.064, tertiary_link: 0.06 };
  function offsetPts(pts, off) { // polyline offset with miter
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      let nX = -dz, nZ = dx; let m = 1;
      if (i > 0 && i < pts.length - 1) { const d1x = p[0] - a[0], d1z = p[1] - a[1], L1 = Math.hypot(d1x, d1z) || 1; const n1x = -d1z / L1, n1z = d1x / L1; m = clamp(1 / Math.max(0.35, nX * n1x + nZ * n1z), 1, 2.5); }
      out.push([p[0] + nX * off * m, p[1] + nZ * off * m]);
    }
    return out;
  }
  function trimPolyline(pts, t0, t1) { // keep from distance t0 to len - t1
    const L = []; let tot = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L.push(d); tot += d; }
    if (tot - t0 - t1 < 1) return null;
    const at = s => { let acc = 0; for (let i = 0; i < L.length; i++) { if (acc + L[i] >= s) { const f = (s - acc) / L[i]; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f, i]; } acc += L[i]; } return [pts[pts.length - 1][0], pts[pts.length - 1][1], L.length - 1]; };
    const s0 = at(t0), s1 = at(tot - t1); const out = [[s0[0], s0[1]]]; for (let i = s0[2] + 1; i <= s1[2]; i++) out.push(pts[i]); out.push([s1[0], s1[1]]); return out;
  }
  function ribbon(pts, l, r, y, key, uvScale, worldUV = true, col) { // band between offsets l and r (left<right)
    const A = offsetPts(pts, l), Bp = offsetPts(pts, r); let dist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      const a0 = A[i], a1 = A[i + 1], b0 = Bp[i], b1 = Bp[i + 1];
      const gb = getB(pts[i][0], pts[i][1], key);
      const uv = worldUV ? (p => [p[0] * uvScale, p[1] * uvScale]) : null;
      const u0 = worldUV ? uv(a0) : [0, dist * uvScale], u1 = worldUV ? uv(b0) : [1, dist * uvScale], u2 = worldUV ? uv(b1) : [1, (dist + d) * uvScale], u3 = worldUV ? uv(a1) : [0, (dist + d) * uvScale];
      // winding: make it face up
      const cr = (b0[0] - a0[0]) * (a1[1] - a0[1]) - (b0[1] - a0[1]) * (a1[0] - a0[0]);
      if (cr > 0) gb.quad([a0[0], y, a0[1]], [b0[0], y, b0[1]], [b1[0], y, b1[1]], [a1[0], y, a1[1]], [0, 1, 0], u0, u1, u2, u3, col);
      else gb.quad([a0[0], y, a0[1]], [a1[0], y, a1[1]], [b1[0], y, b1[1]], [b0[0], y, b0[1]], [0, 1, 0], u0, u3, u2, u1, col);
      dist += d;
    }
  }
  const markB = new Map(); const mark = (x, z) => getB(x, z, 'mark');
  const WHITE = [0.92, 0.92, 0.88], YEL = [0.95, 0.78, 0.25];
  const trees = []; const lamps = []; const crossings = [];
  for (const e of G.edges) {
    if (e.bridge) continue;
    const y = ROAD_Y[e.type] || 0.06, hw = e.w / 2;
    const key = e.ped ? 'tiles' : e.dirt ? 'dirt' : 'asphalt';
    ribbon(e.pts, -hw, hw, y, key, e.ped ? 1 / 4 : e.dirt ? W_SOIL : W_ASPH);
    if (e.ped) continue;
    // sidewalks + curbs, trimmed near junctions
    const ta = G.nodes[e.a].deg > 1 ? G.nodes[e.a].maxW / 2 + 2.8 : 0, tb = G.nodes[e.b].deg > 1 ? G.nodes[e.b].maxW / 2 + 2.8 : 0;
    const sw = trimPolyline(e.pts, ta, tb);
    const bridgeNear = Math.min(Math.hypot(e.pts[0][0] - B0.x, e.pts[0][1] - B0.z), Math.hypot(e.pts[e.pts.length - 1][0] - B0.x, e.pts[e.pts.length - 1][1] - B0.z)) < 30;
    if (sw && !bridgeNear) {
      for (const s of [-1, 1]) {
        ribbon(sw, s < 0 ? -hw - 2.6 : hw, s < 0 ? -hw : hw + 2.6, 0.17, 'sidewalk', W_SIDE);
        // curb face
        const C = offsetPts(sw, s * hw);
        for (let i = 0; i < C.length - 1; i++) { const a = C[i], b = C[i + 1]; const gb = getB(a[0], a[1], 'curb'); const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1; let n = [-dz / L * s, 0, dx / L * s]; n = [-n[0], 0, -n[2]];
          gb.quad([a[0], 0.02, a[1]], [b[0], 0.02, b[1]], [b[0], 0.17, b[1]], [a[0], 0.17, a[1]], n, [0, 0], [1, 0], [1, 1], [0, 1]); }
      }
      // trees and lamps along the sidewalk
      let acc = 0; const costa = /Costanera/.test(e.name); const avenue = ['trunk', 'primary', 'secondary'].includes(e.type);
      for (let i = 0; i < sw.length - 1; i++) {
        const a = sw[i], b = sw[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
        for (let s = 6 - (acc % 13); s < L; s += 13) {
          const px = a[0] + ux * s, pz = a[1] + uz * s;
          for (const side of [-1, 1]) {
            const o = hw + 1.3; const tx = px - uz * o * side, tz = pz + ux * o * side;
            if (rnd() < (costa ? 0.85 : e.type === 'residential' ? 0.42 : 0.3) * Q.trees) trees.push({ x: tx, z: tz, street: true, kind: costa ? 'lapacho' : rnd() < 0.18 ? 'lapacho' : rnd() < 0.06 ? 'palm' : 'green' });
          }
          if ((avenue || costa) && Math.floor((acc + s) / 13) % 3 === 0) { const side = Math.floor((acc + s) / 39) % 2 ? 1 : -1; const o = hw + 0.5; lamps.push({ x: px - uz * o * side, z: pz + ux * o * side, a: Math.atan2(uz * side, -ux * side) }); }
        }
        acc += L;
      }
    }
    // markings
    if (!e.dirt && e.w >= 6.5) {
      const ta2 = G.nodes[e.a].deg > 1 ? G.nodes[e.a].maxW / 2 + 4 : 0, tb2 = G.nodes[e.b].deg > 1 ? G.nodes[e.b].maxW / 2 + 4 : 0;
      const mk = trimPolyline(e.pts, ta2, tb2);
      if (mk) {
        if (!e.oneway) { // dashed center line
          let acc = 0; for (let i = 0; i < mk.length - 1; i++) { const a = mk[i], b = mk[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
            for (let s = (6 - acc % 6); s + 3 < L; s += 6) { const x0 = a[0] + ux * s, z0 = a[1] + uz * s, x1 = x0 + ux * 3, z1 = z0 + uz * 3, w = 0.07; const yy = y + 0.004;
              mark(x0, z0).quad([x0 - uz * w, yy, z0 + ux * w], [x0 + uz * w, yy, z0 - ux * w], [x1 + uz * w, yy, z1 - ux * w], [x1 - uz * w, yy, z1 + ux * w], [0, 1, 0], [0, 0], [0, 0], [0, 0], [0, 0], e.type === 'trunk' || e.type === 'primary' ? WHITE : YEL); }
            acc += L; }
        }
        if (e.w >= 9) for (const s of [-1, 1]) ribbon(mk, s * (hw - 0.55) - 0.06, s * (hw - 0.55) + 0.06, y + 0.004, 'mark', 0, false, WHITE);
      }
    }
    // crosswalk positions (zebra) near junction ends of bigger roads
    for (const [ni, end] of [[e.a, 0], [e.b, 1]]) {
      const n = G.nodes[ni]; if (n.deg < 3 || e.w < 6.5 || e.dirt) continue;
      const pts = end ? e.pts.slice().reverse() : e.pts; const d0 = n.maxW / 2 + 2.2; let acc = 0;
      for (let i = 0; i < pts.length - 1; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (acc + L >= d0) { const f = (d0 - acc) / L; const ux = (pts[i + 1][0] - pts[i][0]) / L, uz = (pts[i + 1][1] - pts[i][1]) / L; crossings.push({ x: pts[i][0] + ux * L * f, z: pts[i][1] + uz * L * f, ux, uz, w: e.w, y }); break; } acc += L; }
    }
  }
  for (const c of crossings) { const n = Math.floor(c.w / 1.1); for (let k = 0; k < n; k++) { const off = -c.w / 2 + 0.55 + k * 1.1; const cx = c.x - c.uz * off, cz = c.z + c.ux * off; const hw = 0.28, hl = 1.4, yy = c.y + 0.006;
    mark(cx, cz).quad([cx - c.uz * hw - c.ux * hl, yy, cz + c.ux * hw - c.uz * hl], [cx + c.uz * hw - c.ux * hl, yy, cz - c.ux * hw - c.uz * hl], [cx + c.uz * hw + c.ux * hl, yy, cz - c.ux * hw + c.uz * hl], [cx - c.uz * hw + c.ux * hl, yy, cz + c.ux * hw + c.uz * hl], [0, 1, 0], [0, 0], [0, 0], [0, 0], [0, 0], WHITE); } }

  // ---------- buildings ----------
  const EXCL = [[P.mandiyu, 75], [P.corsodromo, 95], [P.bocaUnidos, 60], [P.faroMitre, 14]];
  const buildingsMeta = [];
  const colT = new THREE.Color();
  const tanks = [];
  for (const b of city.buildings) {
    let style = b[0]; const floors = b[1]; const poly = b.slice(2).map(dm); const n = poly.length / 2; if (n < 3) continue;
    let cx = 0, cz = 0; for (let i = 0; i < n; i++) { cx += poly[i * 2]; cz += poly[i * 2 + 1]; } cx /= n; cz /= n;
    if (EXCL.some(([p, r]) => Math.hypot(cx - p.x, cz - p.z) < r)) continue;
    if (Math.hypot(cx - P.casaGobierno.x, cz - P.casaGobierno.z) < 22) style = 6;
    const H = 3.6 + (floors - 1) * 3.2 + (floors > 1 ? 0.5 : 0.3);
    const st = STYLES[style];
    let area = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; area += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1]; }
    const ccw = area > 0; // in x/z with this formula
    const gU = getB(cx, cz, 'u' + style), gG = getB(cx, cz, 'g' + style), gR = getB(cx, cz, 'roof');
    colT.set(st.roof); const rcol = [colT.r * (0.85 + rnd() * 0.3), colT.g * (0.85 + rnd() * 0.3), colT.b * (0.85 + rnd() * 0.3)]; colT.set(pick(st.walls)); const wcol = [colT.r, colT.g, colT.b];
    let per = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n; const x0 = poly[i * 2], z0 = poly[i * 2 + 1], x1 = poly[j * 2], z1 = poly[j * 2 + 1];
      const L = Math.hypot(x1 - x0, z1 - z0); if (L < 0.05) continue;
      let nX = (z1 - z0) / L, nZ = -(x1 - x0) / L; if (!ccw) { nX = -nX; nZ = -nZ; }
      // outward check with point-in-polygon (robust to winding)
      if (pip((x0 + x1) / 2 + nX * 0.3, (z0 + z1) / 2 + nZ * 0.3, poly)) { nX = -nX; nZ = -nZ; }
      const u0 = per / 14.4, u1 = (per + L) / 14.4; const nn = [nX, 0, nZ];
      const gh = Math.min(3.6, H);
      gG.quad([x0, 0, z0], [x1, 0, z1], [x1, gh, z1], [x0, gh, z0], nn, [u0, 0], [u1, 0], [u1, 1], [u0, 1], wcol);
      if (H > 3.7) gU.quad([x0, gh, z0], [x1, gh, z1], [x1, H, z1], [x0, H, z0], nn, [u0, 0], [u1, 0], [u1, (H - gh) / 12.8], [u0, (H - gh) / 12.8], wcol);
      per += L;
      addSeg(x0, z0, x1, z1, 'building');
    }
    // roof
    const contour = []; for (let i = 0; i < n; i++) contour.push(new THREE.Vector2(poly[i * 2], poly[i * 2 + 1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const t of tris) { const a = contour[t[0]], bb = contour[t[1]], c = contour[t[2]]; const cr = (bb.x - a.x) * (c.y - a.y) - (bb.y - a.y) * (c.x - a.x); const [p, q, r] = cr < 0 ? [a, bb, c] : [a, c, bb]; gR.tri([p.x, H, p.y], [q.x, H, q.y], [r.x, H, r.y], [0, 1, 0], [0, 0], [0, 0], [0, 0], rcol); }
    if (style !== 5 && style !== 6 && rnd() < (floors <= 3 ? 0.55 : 0.35)) tanks.push({ x: cx, z: cz, y: H, big: floors > 4 });
    buildingsMeta.push({ x: cx, z: cz, h: H, style });
  }

  // ---------- assemble chunk meshes ----------
  const KEYMAT = k => {
    if (MAT[k]) return MAT[k];
    if (k === 'roof') return ROOFMAT;
    const s = +k.slice(1); return k[0] === 'u' ? FM[s].upper : k[0] === 'g' ? FM[s].ground : FM[s].roof;
  };
  const chunkMeshes = [];
  for (const [ck, c] of chunks) for (const k in c) {
    const g = c[k].geo(); if (!g) continue;
    const m = new THREE.Mesh(g, KEYMAT(k));
    const isGround = GROUNDK.has(k);
    m.receiveShadow = true; m.castShadow = !isGround; m.matrixAutoUpdate = false;
    scene.add(m); chunkMeshes.push(m);
  }

  // ---------- water ----------
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x6b5a3e, roughness: 0.12, metalness: 0.0, normalMap: T.waterN, normalScale: new THREE.Vector2(0.6, 0.6) });
  waterMat.normalMap.repeat.set(60, 60);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(BX1 - BX0 + 6000, BZ1 - BZ0 + 6000), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.set((BX0 + BX1) / 2, -1.6, (BZ0 + BZ1) / 2); water.receiveShadow = true; scene.add(water);
  // riverbank wall along the shore
  { const wallMat = new THREE.MeshStandardMaterial({ color: 0x9e958a, roughness: 0.9 }); const gb = new GeoBuilder();
    for (const poly of lands) for (let i = 0; i < poly.length; i += 2) { const j = (i + 2) % poly.length; const x0 = poly[i], z0 = poly[i + 1], x1 = poly[j], z1 = poly[j + 1];
      if ([x0, x1].some(x => Math.abs(x - BX0) < 1 || Math.abs(x - BX1) < 1) || [z0, z1].some(z => Math.abs(z - BZ0) < 1 || Math.abs(z - BZ1) < 1)) continue;
      const L = Math.hypot(x1 - x0, z1 - z0) || 1; gb.quad([x0, -1.8, z0], [x1, -1.8, z1], [x1, 0.02, z1], [x0, 0.02, z0], [(z1 - z0) / L, 0, -(x1 - x0) / L], [0, 0], [1, 0], [1, 1], [0, 1]); }
    const m = new THREE.Mesh(gb.geo(), wallMat); wallMat.side = THREE.DoubleSide; m.receiveShadow = true; scene.add(m); }

  // ---------- instanced props per chunk: trees, lamps, tanks ----------
  // park trees
  for (const pk of parks) { if (pk.kind !== 0 && pk.kind !== 2) continue; let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (let i = 0; i < pk.poly.length; i += 2) { x0 = Math.min(x0, pk.poly[i]); x1 = Math.max(x1, pk.poly[i]); z0 = Math.min(z0, pk.poly[i + 1]); z1 = Math.max(z1, pk.poly[i + 1]); }
    const cnt = Math.min(140, Math.floor((x1 - x0) * (z1 - z0) / (pk.kind === 2 ? 60 : 160) * Q.trees));
    for (let k = 0; k < cnt; k++) { const x = x0 + rnd() * (x1 - x0), z = z0 + rnd() * (z1 - z0); if (pip(x, z, pk.poly)) trees.push({ x, z, kind: rnd() < 0.25 ? 'lapacho' : rnd() < 0.12 ? 'palm' : rnd() < 0.08 ? 'ceibo' : 'green' }); } }
  const TREECOL = { lapacho: ['#e9579a', '#ff6fae', '#d9468a'], green: ['#4f7f34', '#3f6e2c', '#5c8a3c', '#6a9a44'], ceibo: ['#c8282e'], palm: ['#4a7a2a'] };
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 1, 6); trunkGeo.translate(0, 0.5, 0);
  const crownGeo = new THREE.IcosahedronGeometry(1, 1);
  const palmGeo = new THREE.ConeGeometry(1, 0.6, 7); palmGeo.rotateX(Math.PI);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5e4636, roughness: 1 });
  const crownMat = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 7.5, 6); poleGeo.translate(0, 3.75, 0);
  const armGeo = new THREE.BoxGeometry(0.12, 0.12, 2.0); armGeo.translate(0, 7.4, 0.9);
  { const a = poleGeo.toNonIndexed(), b = armGeo.toNonIndexed(); const pos = [...a.attributes.position.array, ...b.attributes.position.array], nor = [...a.attributes.normal.array, ...b.attributes.normal.array]; poleGeo.dispose(); var poleArm = new THREE.BufferGeometry(); poleArm.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); poleArm.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); }
  const headGeo = new THREE.BoxGeometry(0.5, 0.18, 0.9); headGeo.translate(0, 7.35, 1.8);
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6, metalness: 0.5 });
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc77a, emissiveIntensity: 0 });
  const poolMat = new THREE.MeshBasicMaterial({ map: T.pool, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const poolGeo = new THREE.PlaneGeometry(14, 14); poolGeo.rotateX(-Math.PI / 2);
  const tankGeo = new THREE.CylinderGeometry(0.7, 0.7, 1.3, 10); tankGeo.translate(0, 0.65 + 1.1, 0);
  const tankLegs = new THREE.BoxGeometry(1.2, 1.1, 1.2); tankLegs.translate(0, 0.55, 0);
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.5, metalness: 0.2 });
  const tankMat2 = new THREE.MeshStandardMaterial({ color: 0x8c8c8c, roughness: 0.8 });
  const byChunk = (list) => { const m = new Map(); for (const o of list) { const k = Math.floor((o.x - BX0) / 450) + ',' + Math.floor((o.z - BZ0) / 450); let a = m.get(k); if (!a) m.set(k, a = []); a.push(o); } return m; };
  const freeze = m => { m.computeBoundingSphere(); m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); };
  const M4 = new THREE.Matrix4(), Qn = new THREE.Quaternion(), S3 = new THREE.Vector3(), V3 = new THREE.Vector3(), E = new THREE.Euler(); const C = new THREE.Color();
  for (const [, list] of byChunk(trees)) {
    const tr = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length), cr = new THREE.InstancedMesh(crownGeo, crownMat, list.length);
    list.forEach((t, i) => {
      const s = 0.8 + rnd() * 0.5; const street = !!t.street; const h = (t.kind === 'palm' ? 8 : street ? 4.8 : 3.4) * s; const r = (t.kind === 'palm' ? 2.4 : street ? 2.2 : t.kind === 'lapacho' ? 3 : 3.4) * s;
      M4.compose(V3.set(t.x, 0, t.z), Qn.identity(), S3.set(t.kind === 'palm' ? 0.7 : 1, h, t.kind === 'palm' ? 0.7 : 1)); tr.setMatrixAt(i, M4);
      E.set(rnd() * 0.3, rnd() * 6, 0); Qn.setFromEuler(E);
      M4.compose(V3.set(t.x, h + r * 0.55, t.z), Qn, S3.set(r, r * (t.kind === 'palm' ? 0.35 : 0.78), r)); cr.setMatrixAt(i, M4); cr.setColorAt(i, C.set(pick(TREECOL[t.kind])));
    });
    tr.castShadow = cr.castShadow = true; cr.receiveShadow = true; freeze(tr); freeze(cr);
    for (const t of list) addCircle(t.x, t.z, 0.45);
  }
  for (const [, list] of byChunk(lamps)) {
    const pole = new THREE.InstancedMesh(poleArm, lampMat, list.length), head = new THREE.InstancedMesh(headGeo, bulbMat, list.length), pool = new THREE.InstancedMesh(poolGeo, poolMat, list.length);
    list.forEach((l, i) => { Qn.setFromAxisAngle(V3.set(0, 1, 0), l.a); M4.compose(V3.set(l.x, 0, l.z), Qn, S3.set(1, 1, 1)); pole.setMatrixAt(i, M4); head.setMatrixAt(i, M4);
      const fx = Math.sin(l.a) * 1.8, fz = Math.cos(l.a) * 1.8; M4.compose(V3.set(l.x + fx, 0.25, l.z + fz), Qn.identity(), S3.set(1, 1, 1)); pool.setMatrixAt(i, M4); });
    pole.castShadow = true; [pole, head, pool].forEach(freeze); pool.renderOrder = 2;
    for (const l of list) addCircle(l.x, l.z, 0.2);
  }
  for (const [, list] of byChunk(tanks)) {
    const t = new THREE.InstancedMesh(tankGeo, tankMat, list.length), lg = new THREE.InstancedMesh(tankLegs, tankMat2, list.length);
    list.forEach((o, i) => { M4.compose(V3.set(o.x + (rnd() - 0.5) * 3, o.y, o.z + (rnd() - 0.5) * 3), Qn.identity(), S3.set(o.big ? 1.6 : 1, 1, o.big ? 1.6 : 1)); t.setMatrixAt(i, M4); lg.setMatrixAt(i, M4); });
    t.castShadow = lg.castShadow = true; [t, lg].forEach(freeze);
  }

  // ---------- collision ----------
  function segsNear(x, z, r) { const out = []; const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const s of grid.get(i * 100003 + j) || []) out.push(s); return out; }
  function hitsBuilding(x, z, r) {
    const i0 = Math.floor((x - r) / CELL), i1 = Math.floor((x + r) / CELL), j0 = Math.floor((z - r) / CELL), j1 = Math.floor((z + r) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const s of grid.get(i * 100003 + j) || []) {
      if (s.circle || s.kind !== 'building') continue;
      const ex = s.x1 - s.x0, ez = s.z1 - s.z0, L2 = ex * ex + ez * ez || 1e-6; const t = clamp(((x - s.x0) * ex + (z - s.z0) * ez) / L2, 0, 1);
      const dx = x - (s.x0 + ex * t), dz = z - (s.z0 + ez * t); if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }
  function collide(o, r, ignoreShore) {
    stamp++; let impact = 0;
    if (o.onBridge) { const b = bridgeLocal(o.x, o.z); if (b.t > 0.02 && b.t < 0.98) return bridgeConstrain(o); ignoreShore = true; }
    const i0 = Math.floor((o.x - r) / CELL), i1 = Math.floor((o.x + r) / CELL), j0 = Math.floor((o.z - r) / CELL), j1 = Math.floor((o.z + r) / CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const arr = grid.get(i * 100003 + j); if (!arr) continue;
      for (const s of arr) {
        if (s.s === stamp) continue; s.s = stamp;
        let nx2, nz2, pen;
        if (s.circle) { const dx = o.x - s.cx, dz = o.z - s.cz, d2 = dx * dx + dz * dz, R = r + s.r; if (d2 >= R * R) continue; const d = Math.sqrt(d2) || 1e-4; nx2 = dx / d; nz2 = dz / d; pen = R - d; }
        else {
          if (ignoreShore && s.kind === 'shore') continue;
          const ex = s.x1 - s.x0, ez = s.z1 - s.z0, L2 = ex * ex + ez * ez || 1e-6; let t = ((o.x - s.x0) * ex + (o.z - s.z0) * ez) / L2; t = clamp(t, 0, 1);
          const px = s.x0 + ex * t, pz = s.z0 + ez * t; const dx = o.x - px, dz = o.z - pz, d2 = dx * dx + dz * dz; if (d2 >= r * r) continue;
          const d = Math.sqrt(d2) || 1e-4; nx2 = dx / d; nz2 = dz / d; pen = r - d;
          if (d < 1e-3) { nx2 = -ez; nz2 = ex; const l = Math.hypot(nx2, nz2) || 1; nx2 /= l; nz2 /= l; }
        }
        o.x += nx2 * pen; o.z += nz2 * pen;
        if (o.vx !== undefined) { const vn = o.vx * nx2 + o.vz * nz2; if (vn < 0) { impact = Math.max(impact, -vn); o.vx -= 1.3 * vn * nx2; o.vz -= 1.3 * vn * nz2; o.vx *= 0.9; o.vz *= 0.9; } }
      }
    }
    return impact;
  }

  // ---------- helpers ----------
  function edgePointAt(e, s) { let acc = 0; for (let i = 0; i < e.pts.length - 1; i++) { const a = e.pts[i], b = e.pts[i + 1]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (acc + L >= s || i === e.pts.length - 2) { const f = L ? clamp((s - acc) / L, 0, 1) : 0; return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, ux: (b[0] - a[0]) / (L || 1), uz: (b[1] - a[1]) / (L || 1) }; } acc += L; } }
  // snap a place to the nearest drivable road point (for mission targets)
  function roadPoint(x, z) { const ni = driveNode(x, z); const n = G.nodes[ni]; let best = { x: n.x, z: n.z }, bd = (n.x - x) ** 2 + (n.z - z) ** 2;
    for (const ei of n.edges) { const e = G.edges[ei]; for (let s = 0; s < e.len; s += 4) { const p = edgePointAt(e, s); const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = { x: p.x, z: p.z }; } } }
    return best; }
  const costaEdges = G.edges.filter(e => /Costanera/.test(e.name) && !e.bridge);

  function update(dt, nightF, t) {
    bulbMat.emissiveIntensity = nightF * 6; poolMat.opacity = nightF * 0.55;
    for (const s of STYLES.keys()) { FM[s].upper.emissiveIntensity = nightF * 1.4; FM[s].ground.emissiveIntensity = nightF * 1.1; }
    T.waterN.offset.x = (t * 0.004) % 1; T.waterN.offset.y = (t * 0.0025) % 1;
    waterMat.color.setRGB(0.42 - nightF * 0.33, 0.35 - nightF * 0.27, 0.24 - nightF * 0.16);
    const wv = wet.v; MAT.asphalt.roughness = 0.92 - wv * 0.6; MAT.sidewalk.roughness = 0.9 - wv * 0.45;
  }

  return { hitsBuilding, segsNear, chunkMeshes, G, P, heightAt, bridgeLocal, bridgeProfile, B0, B1, BLEN, collide, nearestNode, driveNode, bfs, edgePointAt, roadPoint, onLand, costaEdges, buildingsMeta, update, wet, parks, bounds: city.bounds, lands, drivable, addCircle, chunkKey, FM };
}
