/**
 * world.js – setzt die 3D-Welt einer Bahn zusammen: Himmel, Licht/Schatten, Gelände, Wasser,
 * Kulisse, Bahn, Hindernisse, Deko. dispose() gibt alle GPU-Ressourcen wieder frei.
 */
import { BIOMES } from '../course/biomes.js';
import { makeTerrain, buildTerrainMesh, buildWater, buildFar } from './terrain.js';
import { buildCourseMesh } from './courseMesh.js';
import { buildObstacles } from './obstacles.js';
import { buildDeco } from './deco.js';
import { namespaced } from '../core/rng.js';
import { createCutaway } from './cutaway.js';

const THREE = globalThis.THREE;

export function buildWorld(scene, C, quality) {
  const B = BIOMES[C.spec.biome] || BIOMES.forest;
  const seed = C.spec.seed;
  const root = new THREE.Group();
  root.name = 'hole';

  // Himmel als Farbverlaufskuppel
  const skyG = new THREE.SphereGeometry(760, 16, 10);
  const top = new THREE.Color(B.sky[0]), bot = new THREE.Color(B.sky[1]);
  const cols = [];
  const pos = skyG.attributes.position;
  for (let i = 0; i < pos.count; i++) { const t = Math.max(0, Math.min(1, pos.getY(i) / 760 * 1.6 + 0.15)); const c = bot.clone().lerp(top, t); cols.push(c.r, c.g, c.b); }
  skyG.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  root.add(sky);

  const T = makeTerrain(C, B, seed);
  scene.fog = new THREE.Fog(B.fog, T.ext + 60, T.ext + (quality === 'low' ? 330 : 420));
  scene.background = new THREE.Color(B.sky[1]);
  sky.position.set(T.cx, 0, T.cz);

  const hemi = new THREE.HemisphereLight(B.hemi[0], B.hemi[1], B.hemi[2]);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(B.sun, B.sunI * 0.82);
  const ext = T.ext + 5;
  const az = namespaced(seed, 'sun')() * Math.PI * 2;                    // jede Bahn hat ihre eigene Sonnenrichtung
  sun.position.set(T.cx + Math.cos(az) * ext * 0.75, T.maxH + ext * 1.15 + 10, T.cz + Math.sin(az) * ext * 0.75);
  sun.target.position.set(T.cx, T.minH, T.cz);
  if (quality !== 'low') {
    sun.castShadow = true;
    const sz = quality === 'high' ? 2048 : 1024;
    sun.shadow.mapSize.set(sz, sz);
    const cam = sun.shadow.camera;
    cam.left = -ext; cam.right = ext; cam.top = ext; cam.bottom = -ext; cam.near = 1; cam.far = ext * 4 + 40;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
    cam.updateProjectionMatrix();
  }
  root.add(sun, sun.target);
  root.add(new THREE.AmbientLight(0xffffff, 0.06));

  const terrain = buildTerrainMesh(T, C, B, quality);
  root.add(terrain.mesh);
  const water = buildWater(T, C, B, quality);
  root.add(water.mesh);
  root.add(buildFar(T, C, B, seed));          // Berge im Hintergrund
  const course = buildCourseMesh(C, B, T, terrain.heightAt);
  root.add(course.group);
  const obstacles = buildObstacles(C, B);
  root.add(obstacles.group);
  const deco = buildDeco(C, B, T, seed, quality, course.extraDeco);
  root.add(deco.group);

  // Durchblick für alles, was zwischen Kamera und Ball liegen kann: Bahn (Überführungen, Spiralen, Tunnel, Brücken),
  // Hindernisse (Windmühlen u. a., auch bewegliche), Deko (Gebäude, Bäume) und Gelände. Ausgenommen: Himmel, Wasser,
  // Hintergrundberge. Bälle und Zielhilfe liegen außerhalb von root und bleiben ohnehin unverändert.
  const cut = createCutaway();
  const cutCount = cut.applyTree(root, o => o === sky || o.name === 'water' || o.name === 'far');
  scene.add(root);
  return {
    root, T, B, course, terrain, cut, cutCount,
    occluders: [terrain.mesh, ...course.occluders],
    update(t) { water.update(t); course.update(t); obstacles.update(t); deco.update(t); },
    dispose() {
      scene.remove(root);
      root.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      });
      if (sun.shadow && sun.shadow.map) sun.shadow.map.dispose();
    },
  };
}
