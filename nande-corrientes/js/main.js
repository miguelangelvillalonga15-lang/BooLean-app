// Boot: load the city, build the world, title screen, main loop.
import * as THREE from 'three';
import { createGfx } from './gfx.js';
import { buildWorld } from './world.js';
import { buildLandmarks } from './landmarks.js';
import { setPhysical } from './vehicles.js';
import { startGame } from './game.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Bake static meshes added after `from` into one mesh per material (fewer draw calls).
function mergeStatic(scene, from) {
  const roots = scene.children.slice(from); scene.updateMatrixWorld(true);
  const byMat = new Map(); const merged = new Set();
  for (const root of roots) root.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.matrixAutoUpdate === false) return;
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    const key = o.material.uuid; if (!byMat.has(key)) byMat.set(key, { mat: o.material, geos: [], cast: false }); const e = byMat.get(key); e.geos.push(g); e.cast = e.cast || o.castShadow; merged.add(o);
  });
  for (const root of roots) { let all = true; root.traverse(o => { if (o !== root && !merged.has(o) && (o.isMesh || o.isLine || o.isSprite)) all = false; if (o === root && (o.isLine || o.isSprite || o.isInstancedMesh)) all = false; }); if (all) scene.remove(root); else root.traverse(o => { if (merged.has(o)) o.visible = false; }); }
  for (const { mat, geos, cast } of byMat.values()) { const g = mergeGeometries(geos, false); if (!g) continue; g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, mat); mesh.castShadow = cast; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh); }
}

const $ = id => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SAVE_KEY = 'nande-corrientes-v1';
let save = { money: 100, done: [], gold: [] };
try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s) save = Object.assign(save, s); } catch (e) {}
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} };
let qname = isTouch ? 'baja' : 'media';
try { qname = localStorage.getItem('nc-quality') || qname; } catch (e) {}
const step = (t) => { $('loadText').textContent = t; return new Promise(r => setTimeout(r, 30)); };

if (isTouch) { document.body.classList.add('is-touch'); $('keysHelp').textContent = 'Controles táctiles: girá con ◀ ▶, acelerá o caminá con ▲, frená con ▼. "Bajar" te baja o te sube al auto. El botón amarillo sirve para hablar y hacer acciones.'; }
document.querySelectorAll('[data-q]').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.q === qname)); b.onclick = () => { try { localStorage.setItem('nc-quality', b.dataset.q); } catch (e) {} location.reload(); }; });

(async function boot() {
  try {
    await step('Cargando las calles de Corrientes…');
    await Promise.race([document.fonts.load('48px "Bungee"'), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
    const city = await (await fetch('data/city.json')).json();
    await step('Preparando los gráficos…');
    const gfx = createGfx($('stage'), qname); setPhysical(gfx.Q.physical);
    window.__gfx = gfx;
    await step('Levantando 24.000 edificios…');
    const world = buildWorld(gfx.scene, city, gfx.Q);
    await step('Construyendo el Puente Belgrano…');
    const before = gfx.scene.children.length;
    const L = buildLandmarks(gfx.scene, world);
    mergeStatic(gfx.scene, before);
    await step('Despertando a los carpinchos…');
    $('loading').hidden = true; $('title').hidden = false;

    let game = null, T = 0, last = performance.now(), cullT = 0, orbit = 0;
    const titleFocus = { x: world.B0.x + 150, z: world.B0.z - 300 };
    const meshes = []; gfx.scene.traverse(o => { if (o.isMesh && o.geometry && o.matrixAutoUpdate === false) meshes.push(o); });
    const sphere = new THREE.Sphere();
    $('play').onclick = () => {
      $('title').hidden = true; $('hud').hidden = false; $('touch').hidden = !isTouch;
      game = startGame({ gfx, world, L, isTouch, reduceMotion, save, persist });
      window.__nc = game.debug; window.__world = world;
    };
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.05); last = now; T += dt;
      let hour = 18.7, rain = 0, focus = titleFocus;
      const tu0 = performance.now();
      if (game) { game.update(dt); hour = game.hour; rain = game.rain; focus = game.focus(); }
      else { orbit += dt * (reduceMotion ? 0 : 0.03); const R = 520; gfx.camera.position.set(titleFocus.x + Math.cos(orbit + 3.6) * R, 170, titleFocus.z + Math.sin(orbit + 3.6) * R); gfx.camera.lookAt(titleFocus.x, 20, titleFocus.z); }
      const tu1 = performance.now();
      gfx.applyTime(hour, rain, focus, dt);
      world.update(dt, gfx.state.nightF, T); L.update(gfx.state.nightF, T);
      cullT -= dt; if (cullT <= 0) { cullT = 0.4; const cp = gfx.camera.position; const maxD = game ? gfx.Q.view : 1800; for (const m of meshes) { sphere.copy(m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere).applyMatrix4(m.matrixWorld); m.visible = sphere.center.distanceTo(cp) - sphere.radius < maxD; } }
      const tr0 = performance.now(); gfx.render(); const tr1 = performance.now();
      const pf = window.__perf || (window.__perf = { upd: 0, ren: 0, frames: 0, calls: 0, tris: 0 }); pf.upd += tu1 - tu0; pf.ren += tr1 - tr0; pf.frames++; pf.calls = gfx.renderer.info.render.calls; pf.tris = gfx.renderer.info.render.triangles;
    }
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err); $('loadText').textContent = 'No se pudo cargar el juego: ' + err.message;
  }
})();
