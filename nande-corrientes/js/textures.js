// Procedural textures drawn on canvas: ground surfaces, building facades (color, night lights, roughness), water normals.
import * as THREE from 'three';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; return t;
}
function noise(g, w, h, base, amt, n, size = 1) {
  if (base) { g.fillStyle = base; g.fillRect(0, 0, w, h); }
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * amt; const a = Math.abs(v) / 255;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    const s = size * (0.5 + Math.random()); g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

export function groundTextures() {
  const T = {};
  { const [c, g] = canvas(512, 512); noise(g, 512, 512, '#46444b', 60, 26000, 2);
    for (let i = 0; i < 26; i++) { g.strokeStyle = 'rgba(20,20,24,.35)'; g.lineWidth = 1; g.beginPath(); let x = Math.random() * 512, y = Math.random() * 512; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 10; i++) { g.fillStyle = 'rgba(30,30,34,.25)'; g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 20 + Math.random() * 40, 10 + Math.random() * 30, Math.random() * 3, 0, 7); g.fill(); }
    T.asphalt = tex(c); }
  { const [c, g] = canvas(256, 256); g.fillStyle = '#b8b2a6'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) for (let x = 0; x < 256; x += 32) { const v = 175 + Math.random() * 30 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 12})`; g.fillRect(x + 1, y + 1, 30, 30); }
    noise(g, 256, 256, null, 40, 4000); T.sidewalk = tex(c); }
  { const [c, g] = canvas(256, 256); noise(g, 256, 256, '#5f7a3c', 70, 16000, 2); T.grass = tex(c); }
  { const [c, g] = canvas(256, 256); noise(g, 256, 256, '#7a6a48', 60, 12000, 2); T.soil = tex(c); }
  { const [c, g] = canvas(256, 256); noise(g, 256, 256, '#a5583a', 70, 14000, 2); T.dirt = tex(c); }
  { const [c, g] = canvas(256, 256); noise(g, 256, 256, '#d9c49a', 40, 10000, 1); T.sand = tex(c); }
  { const [c, g] = canvas(256, 256); g.fillStyle = '#9a8670'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 64) for (let x = 0; x < 256; x += 64) { g.fillStyle = ((x + y) / 64) % 2 ? '#c9774f' : '#dca37a'; g.fillRect(x + 2, y + 2, 60, 60); }
    T.tiles = tex(c); }
  { const [c, g] = canvas(256, 256); const img = g.createImageData(256, 256); const H = [];
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) H.push(Math.sin(x * 0.098) * 0.5 + Math.sin(y * 0.073 + x * 0.03) * 0.6 + Math.sin((x + y) * 0.21) * 0.25 + Math.sin(x * 0.31 - y * 0.17) * 0.15);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = y * 256 + x; const dx = H[y * 256 + ((x + 1) & 255)] - H[i], dy = H[((y + 1) & 255) * 256 + x] - H[i];
      const o = i * 4; img.data[o] = 128 + dx * 160; img.data[o + 1] = 128 + dy * 160; img.data[o + 2] = 255; img.data[o + 3] = 255; }
    g.putImageData(img, 0, 0); T.waterN = tex(c, false); }
  { const [c, g] = canvas(128, 128); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.9)'); gr.addColorStop(0.5, 'rgba(255,190,120,0.35)'); gr.addColorStop(1, 'rgba(255,170,90,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); T.pool = tex(c, true, false); }
  return T;
}

// Facade styles. Each texture covers 4 window columns x 4 floors (upper) or 4 columns x 1 floor (ground).
export const STYLES = [
  { name: 'casa', walls: ['#e9d8b9', '#d9a7a2', '#b9d0c4', '#f2e2a0', '#e2b48c', '#c9d6e4', '#f0ece4', '#d8c3e0'], roof: '#8a8178' },
  { name: 'colonial', walls: ['#f1e3c6', '#e9b98c', '#dc8f6c', '#f3d48c', '#efe8de', '#d9a7a2', '#b0c9da'], roof: '#9a8f82' },
  { name: 'comercial', walls: ['#e6d3b3', '#d7dde2', '#f1ece4', '#c9c2b8', '#f2c69d'], roof: '#7d7670' },
  { name: 'vidrio', walls: ['#a9c4d8', '#8fb0c8', '#b8c8d4', '#9eb8b0'], roof: '#6d7278' },
  { name: 'torre', walls: ['#e2e6ea', '#d9cfc2', '#efe5d6', '#cbd3dc', '#e8dccb'], roof: '#8a8a8a' },
  { name: 'iglesia', walls: ['#f3ecd9', '#efe2c4'], roof: '#8a7a6a' },
  { name: 'gobierno', walls: ['#e7a690', '#e3b0a0'], roof: '#a08070' },
];

function windowCell(g, x, y, cw, ch, kind, lit) {
  const rnd = Math.random;
  if (kind === 'casa') {
    g.fillStyle = '#3b3530'; g.fillRect(x + cw * 0.25, y + ch * 0.28, cw * 0.5, ch * 0.44);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + cw * 0.25, y + ch * 0.28, cw * 0.5, 3);
    g.strokeStyle = '#2a2622'; g.lineWidth = 3; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + cw * (0.25 + i * 0.125), y + ch * 0.28); g.lineTo(x + cw * (0.25 + i * 0.125), y + ch * 0.72); g.stroke(); }
  } else if (kind === 'colonial' || kind === 'gobierno') {
    const wx = x + cw * 0.3, wy = y + ch * 0.18, ww = cw * 0.4, wh = ch * 0.6;
    g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
    g.fillStyle = '#2c3440'; g.beginPath(); g.moveTo(wx, wy + wh); g.lineTo(wx, wy + ww / 2); g.arc(wx + ww / 2, wy + ww / 2, ww / 2, Math.PI, 0); g.lineTo(wx + ww, wy + wh); g.closePath(); g.fill();
    g.fillStyle = kind === 'gobierno' ? '#f3e2d0' : '#f6f1e6'; g.fillRect(wx - 6, wy + wh, ww + 12, 6); g.fillRect(wx - 4, wy - 10, ww + 8, 5);
    if (rnd() < 0.5) { g.fillStyle = '#4f6a4a'; g.fillRect(wx - 10, wy + ww * 0.4, 9, wh - ww * 0.4); g.fillRect(wx + ww + 1, wy + ww * 0.4, 9, wh - ww * 0.4); }
    g.fillStyle = '#2a2a2a'; g.fillRect(wx - 6, wy + wh - 4, ww + 12, 3);
  } else if (kind === 'comercial') {
    g.fillStyle = '#34404e'; g.fillRect(x + cw * 0.15, y + ch * 0.25, cw * 0.7, ch * 0.5);
    g.fillStyle = 'rgba(255,255,255,.15)'; g.fillRect(x + cw * 0.15, y + ch * 0.25, cw * 0.7, 4);
    g.fillStyle = '#d8d2c8'; g.fillRect(x + cw * 0.5 - 2, y + ch * 0.25, 4, ch * 0.5);
  } else if (kind === 'vidrio') {
    g.fillStyle = '#5d7a92'; g.fillRect(x + 2, y + ch * 0.12, cw - 4, ch * 0.78);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 2, y + ch * 0.12, cw - 4, ch * 0.1);
    g.fillStyle = '#c9d2da'; g.fillRect(x, y + ch * 0.9, cw, ch * 0.1);
  } else if (kind === 'torre') {
    g.fillStyle = '#3a4352'; g.fillRect(x + cw * 0.12, y + ch * 0.12, cw * 0.76, ch * 0.62);
    g.fillStyle = 'rgba(255,255,255,.1)'; g.fillRect(x + cw * 0.12, y + ch * 0.12, cw * 0.76, 4);
    g.fillStyle = '#f0ede6'; g.fillRect(x, y + ch * 0.74, cw, ch * 0.08);
    g.fillStyle = '#9aa2aa'; for (let i = 0; i < 7; i++) g.fillRect(x + 4 + i * (cw - 8) / 6, y + ch * 0.55, 3, ch * 0.19);
    g.fillStyle = '#9aa2aa'; g.fillRect(x + 2, y + ch * 0.55, cw - 4, 3);
  } else if (kind === 'iglesia') {
    if (rnd() < 0.5) { g.fillStyle = '#3a3440'; const wx = x + cw * 0.38, ww = cw * 0.24; g.beginPath(); g.moveTo(wx, y + ch * 0.8); g.lineTo(wx, y + ch * 0.35); g.arc(wx + ww / 2, y + ch * 0.35, ww / 2, Math.PI, 0); g.lineTo(wx + ww, y + ch * 0.8); g.fill(); }
  }
  return lit;
}

function groundCell(g, x, y, cw, ch, kind, k) {
  const rnd = Math.random;
  if (kind === 'comercial') {
    const aw = ['#d8333a', '#2f5d8a', '#2f8a4a', '#e0a030', '#7a3a8a'][Math.floor(rnd() * 5)];
    g.fillStyle = '#2b333d'; g.fillRect(x + 6, y + ch * 0.32, cw - 12, ch * 0.68);
    g.fillStyle = 'rgba(255,255,255,.2)'; g.fillRect(x + 6, y + ch * 0.32, cw - 12, 5);
    g.fillStyle = aw; g.fillRect(x, y + ch * 0.18, cw, ch * 0.14);
    g.fillStyle = 'rgba(255,255,255,.25)'; for (let i = 0; i < 8; i++) if (i % 2) g.fillRect(x + i * cw / 8, y + ch * 0.18, cw / 8, ch * 0.14);
    g.fillStyle = '#555'; g.fillRect(x + cw * 0.5 - 1, y + ch * 0.32, 2, ch * 0.68);
  } else if (kind === 'casa' || kind === 'colonial' || kind === 'gobierno' || kind === 'iglesia') {
    if (k % 2 === 0) { g.fillStyle = kind === 'iglesia' ? '#5a3a28' : ['#5a3a28', '#2f4a3a', '#3a3a5a', '#6a2a22'][Math.floor(rnd() * 4)]; g.fillRect(x + cw * 0.32, y + ch * 0.2, cw * 0.36, ch * 0.8); g.fillStyle = '#c9a060'; g.fillRect(x + cw * 0.6, y + ch * 0.6, 5, 5); }
    else windowCell(g, x, y, cw, ch, kind === 'iglesia' ? 'iglesia' : 'casa');
    if (kind === 'casa' && k % 2 === 1) { g.strokeStyle = '#222'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(x + cw * 0.22 + i * cw * 0.07, y + ch * 0.26); g.lineTo(x + cw * 0.22 + i * cw * 0.07, y + ch * 0.74); g.stroke(); } }
    g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(x, y + ch * 0.9, cw, ch * 0.1);
  } else {
    g.fillStyle = '#2f3b46'; g.fillRect(x + 4, y + ch * 0.15, cw - 8, ch * 0.85);
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 4, y + ch * 0.15, cw - 8, 5);
  }
}

export function facadeMaterials(physical) {
  const mats = [];
  for (const st of STYLES) {
    const kind = st.name;
    const CW = 128, CH = 128;
    const [uc, ug] = canvas(CW * 4, CH * 4), [ue, ueg] = canvas(CW * 4, CH * 4), [ur, urg] = canvas(CW * 4, CH * 4);
    ug.fillStyle = '#ffffff'; ug.fillRect(0, 0, CW * 4, CH * 4);
    noise(ug, CW * 4, CH * 4, null, 22, 9000, 2);
    ueg.fillStyle = '#000'; ueg.fillRect(0, 0, CW * 4, CH * 4);
    urg.fillStyle = '#e6e6e6'; urg.fillRect(0, 0, CW * 4, CH * 4);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
      const x = k * CW, y = r * CH;
      ug.fillStyle = 'rgba(0,0,0,.06)'; ug.fillRect(x, y + CH - 6, CW, 6);
      windowCell(ug, x, y, CW, CH, kind);
      // night lights and glossy glass, matching the window rectangle
      const lit = Math.random() < (kind === 'vidrio' ? 0.45 : 0.35);
      const rect = kind === 'vidrio' ? [x + 2, y + CH * 0.12, CW - 4, CH * 0.78] : kind === 'torre' ? [x + CW * 0.12, y + CH * 0.12, CW * 0.76, CH * 0.62] : kind === 'comercial' ? [x + CW * 0.15, y + CH * 0.25, CW * 0.7, CH * 0.5] : kind === 'casa' ? [x + CW * 0.25, y + CH * 0.28, CW * 0.5, CH * 0.44] : [x + CW * 0.3, y + CH * 0.3, CW * 0.4, CH * 0.48];
      if (kind !== 'iglesia') { urg.fillStyle = '#1c1c1c'; urg.fillRect(...rect); }
      if (lit && kind !== 'iglesia') { ueg.fillStyle = Math.random() < 0.7 ? '#ffcf86' : '#cfe0ff'; ueg.fillRect(...rect); }
    }
    const [gc, gg] = canvas(CW * 4, CH), [ge, geg] = canvas(CW * 4, CH);
    gg.fillStyle = '#ffffff'; gg.fillRect(0, 0, CW * 4, CH); noise(gg, CW * 4, CH, null, 24, 3000, 2);
    geg.fillStyle = '#000'; geg.fillRect(0, 0, CW * 4, CH);
    for (let k = 0; k < 4; k++) { groundCell(gg, k * CW, 0, CW, CH, kind, k); if (kind === 'comercial' && Math.random() < 0.8) { geg.fillStyle = '#ffd9a0'; geg.fillRect(k * CW + 6, CH * 0.32, CW - 12, CH * 0.68); } }
    const M = physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const upper = new THREE.MeshStandardMaterial({ map: tex(uc), emissiveMap: tex(ue), emissive: 0xffffff, emissiveIntensity: 0, roughnessMap: tex(ur, false), roughness: 1, metalness: 0.05, vertexColors: true });
    const ground = new THREE.MeshStandardMaterial({ map: tex(gc), emissiveMap: tex(ge), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.85, metalness: 0.02, vertexColors: true });
    mats.push({ upper, ground, roof: new THREE.MeshStandardMaterial({ color: st.roof, roughness: 0.95 }) });
  }
  return mats;
}
