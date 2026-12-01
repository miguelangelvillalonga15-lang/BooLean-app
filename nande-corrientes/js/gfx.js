// Rendering: renderer, sky, sun, environment reflections, post-processing, time of day, rain.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const QUALITY = {
  alta:  { ratio: 2,    shadows: 2048, post: true,  shadowRange: 140, trees: 1,   physical: true,  envEvery: 2, view: 1300 },
  media: { ratio: 1.35, shadows: 1024, post: true,  shadowRange: 110, trees: 0.7, physical: false, envEvery: 4, view: 950 },
  baja:  { ratio: 1,    shadows: 0,    post: false, shadowRange: 0,   trees: 0.4, physical: false, envEvery: 8, view: 650 },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

export function createGfx(container, qname) {
  const Q = QUALITY[qname] || QUALITY.media;
  const renderer = new THREE.WebGLRenderer({ antialias: !Q.post, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.ratio));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.6;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = Q.shadows > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xcfd8e0, 0.0012);
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 4000);

  // sky
  const sky = new Sky(); sky.scale.setScalar(3500); scene.add(sky);
  const su = sky.material.uniforms;
  su.turbidity.value = 6; su.rayleigh.value = 1.6; su.mieCoefficient.value = 0.006; su.mieDirectionalG.value = 0.82;

  // stars
  const starGeo = new THREE.BufferGeometry(); const sp = [];
  for (let i = 0; i < 1500; i++) { const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, y = Math.abs(u); const r = Math.sqrt(1 - u * u); sp.push(Math.cos(a) * r * 3000, (y * 0.9 + 0.1) * 3000, Math.sin(a) * r * 3000); }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  // lights
  const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x5a4a3a, 0.6); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.castShadow = Q.shadows > 0;
  if (Q.shadows) {
    sun.shadow.mapSize.set(Q.shadows, Q.shadows);
    const r = Q.shadowRange; Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 900 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
  }
  scene.add(sun); scene.add(sun.target);
  const headlight = new THREE.SpotLight(0xfff1d0, 0, 70, 0.55, 0.6, 2); scene.add(headlight); scene.add(headlight.target);

  // environment map from the sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene(); const envSky = new Sky(); envSky.scale.setScalar(1000); envScene.add(envSky);
  let envRT = null, envTimer = 0;
  function updateEnv(nightF) {
    const eu = envSky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[k].value = su[k].value;
    eu.sunPosition.value.copy(su.sunPosition.value);
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
  }

  // post-processing
  let composer = null, bloom = null;
  if (Q.post) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.6, 0.85);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  function resize() {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 0.8 ? 72 : 60; camera.updateProjectionMatrix();
    if (composer) composer.setSize(innerWidth, innerHeight);
  }
  addEventListener('resize', resize); resize();

  // rain
  const RAIN = 1400; const rp = new Float32Array(RAIN * 6);
  for (let i = 0; i < RAIN; i++) { const x = (Math.random() - 0.5) * 120, y = Math.random() * 60, z = (Math.random() - 0.5) * 120; rp.set([x, y, z, x + 0.12, y - 1.4, z], i * 6); }
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xbfd0ff, transparent: true, opacity: 0, fog: false }));
  rain.frustumCulled = false; scene.add(rain);

  const sunDir = new THREE.Vector3();
  const fogDay = new THREE.Color(0xc9d6e2), fogGold = new THREE.Color(0xe7a27f), fogNight = new THREE.Color(0x0c1022), fogStorm = new THREE.Color(0x59606c);
  const state = { nightF: 0, goldF: 0, e: 1 };

  // hour: 0..24, rainLevel 0..1, focus {x,z}
  function applyTime(hour, rainLevel, focus, dt) {
    let e;
    if (hour >= 6 && hour <= 20) e = Math.sin(Math.PI * (hour - 6) / 14); else { const dh = hour > 20 ? hour - 20 : 6 - hour; e = -dh * 0.25; }
    state.e = e;
    const nightF = clamp(-e / 0.18 + 0.15, 0, 1);
    const goldF = clamp(1 - Math.abs(e - 0.1) / 0.38, 0, 1);
    state.nightF = nightF; state.goldF = goldF;
    // sun path: rises east (+x), passes north (-z), sets west (-x)
    const t = clamp((hour - 6) / 14, -0.15, 1.15);
    sunDir.set(Math.cos(Math.PI * t), Math.sin(Math.PI * t) * 0.95, -0.45 * Math.sin(Math.PI * clamp(t, 0, 1)) - 0.25).normalize();
    su.sunPosition.value.copy(sunDir);
    su.rayleigh.value = lerp(1.2, 3.2, goldF) * (1 - rainLevel * 0.6);
    su.turbidity.value = lerp(5, 10, rainLevel);
    sky.visible = nightF < 0.98;
    stars.material.opacity = clamp(nightF * (1 - rainLevel), 0, 1);
    // fog
    const fc = new THREE.Color().copy(fogDay).lerp(fogGold, goldF * 0.85).lerp(fogNight, nightF).lerp(fogStorm, rainLevel * (1 - nightF * 0.7));
    scene.fog.color.copy(fc); scene.background = nightF > 0.97 ? fc : null;
    scene.fog.density = lerp(1.25 / Q.view, 0.0035, rainLevel) + nightF * 0.0003;
    // lights
    const sunUp = clamp(e * 3, 0, 1);
    sun.color.setRGB(1, lerp(0.95, 0.72, goldF), lerp(0.9, 0.52, goldF));
    sun.intensity = lerp(0.3, 3.4, sunUp) * (1 - rainLevel * 0.65);
    if (sunUp <= 0.01) { sun.color.setRGB(0.55, 0.65, 1); sun.intensity = lerp(0.3, 0.22, nightF) * (1 - rainLevel * 0.5); }
    const lightDir = sunUp > 0.01 ? sunDir : new THREE.Vector3(0.3, 0.8, -0.4).normalize();
    sun.position.set(focus.x + lightDir.x * 300, lightDir.y * 300, focus.z + lightDir.z * 300);
    sun.target.position.set(focus.x, 0, focus.z); sun.target.updateMatrixWorld();
    hemi.intensity = lerp(0.12, 0.85, clamp(e * 2 + 0.3, 0, 1)) * (1 - rainLevel * 0.3) + (state.flash > 0 ? 2.5 : 0);
    hemi.color.setRGB(lerp(0.6, 0.87, 1 - nightF), lerp(0.66, 0.91, 1 - nightF), 1).lerp(new THREE.Color(1, 0.8, 0.62), goldF * 0.55 * (1 - nightF));
    renderer.toneMappingExposure = lerp(0.6, 0.85, nightF);
    scene.environmentIntensity = lerp(0.45, 0.025, nightF) * (1 - rainLevel * 0.4);
    if (bloom) { bloom.strength = lerp(0.18, 0.55, nightF); bloom.threshold = lerp(1.3, 0.95, nightF); }
    envTimer -= dt; if (envTimer <= 0) { envTimer = Q.envEvery; updateEnv(nightF); }
    // rain
    rain.visible = rainLevel > 0.02;
    if (rain.visible) {
      rain.material.opacity = rainLevel * 0.45; rain.position.set(camera.position.x, camera.position.y - 30, camera.position.z);
      for (let i = 0; i < RAIN; i++) { const o = i * 6; let y = rp[o + 1] - 70 * dt; if (y < 0) y += 60; rp[o + 1] = y; rp[o + 4] = y - 1.4; }
      rainGeo.attributes.position.needsUpdate = true;
    }
    if (state.flash > 0) state.flash -= dt;
    sky.position.copy(camera.position); stars.position.copy(camera.position);
  }

  function setHeadlight(on, x, y, z, fx, fz) {
    headlight.intensity = on ? 160 * state.nightF : 0;
    if (on) { headlight.position.set(x + fx * 2.4, y + 0.9, z + fz * 2.4); headlight.target.position.set(x + fx * 30, y, z + fz * 30); headlight.target.updateMatrixWorld(); }
  }

  function render() { if (composer) composer.render(); else renderer.render(scene, camera); }

  return { renderer, scene, camera, Q, applyTime, render, state, sunDir, setHeadlight, flash() { state.flash = 0.2; } };
}
