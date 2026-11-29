/**
 * cutaway.js – „Durchblick“: Was die Sicht von der Kamera auf den eigenen Ball (bzw. den beobachteten Ball) verdeckt,
 * wird in einem Schlauch um die Blicklinie durchsichtig (Dither-Raster mit weichem Rand).
 *
 * Universell statt hartcodiert: applyTree() bereitet ALLE beleuchteten Materialien der Bahn vor – Bahn, Überführungen,
 * Tunnel, Brücken, Windmühlen und andere (auch bewegliche) Hindernisse, Gebäude, Bäume und das Gelände. Ob ein Pixel
 * ausgeblendet wird, entscheidet allein seine Weltposition im Shader:
 *   1. er liegt zwischen Kamera und Ball, und zwar in einem Kegel um die Blicklinie – auf dem Bildschirm ein fester Kreis um
 *      den Ball (weicher Rand). Der Kreis ist klein (0,45 am Ball) für Dinge, die nur wenig vor dem Ball liegen (ein Stein
 *      direkt neben dem Ball verdeckt ihn nicht und bleibt sichtbar), und größer (1,25) für Dinge deutlich davor
 *      (Brücke, Dach, Mühlenwand: man soll die Umgebung des Balls sehen). Früher war der Schlauch am Ball 1,7 breit –
 *      dadurch verschwanden bei Draufsicht Steine und Hindernisse neben dem Ball, obwohl sie nichts verdeckten.
 *   2. er liegt mindestens 0,6 über dem Ball: Boden, Banden und niedrige Hindernisse (Steine, Klötze, Pfosten, Federn – alle
 *      bis ca. 0,5 hoch) bleiben immer ganz. Liegt der Ball hinter so etwas, scheint er ohnehin durch; ausgeschnitten wurden
 *      sie nur hohl und hässlich. Ausgeblendet werden Brücken, Dächer, Mühlenhäuser, Bäume und obere Fahrbahnen.
 *   3. er liegt nicht deutlich UNTER der Blicklinie (die Bahn hinter einem Ball auf abschüssiger Strecke verdeckt
 *      nichts und bleibt sichtbar – verdecken kann nur, was die Linie selbst schneidet).
 *  • Mehrere verdeckende Objekte gleichzeitig, verschachtelte Meshes, Instanzen und gemeinsam genutzte Materialien
 *    funktionieren automatisch (Entscheidung je Pixel, keine Materialwechsel je Objekt).
 *  • Weiche Übergänge: der Effekt blendet über die Zeit ein/aus (uOn 0…1); Objekte, die in den Schlauch hinein- oder
 *    herauswandern, gehen über den weichen Rand fließend über.
 *  • Nur Darstellung: Schatten (eigenes Tiefenmaterial), Kollision und Physik bleiben unverändert; der Effekt ist rein
 *    lokal (Uniforms dieses Renderers).
 *  • Kosten: ein paar Uniform-Werte je Bild; der Shader wird einmal übersetzt (gemeinsamer Programm-Schlüssel).
 */
const THREE = globalThis.THREE;
const FADE_RATE = 7;          // 1/s: Ein-/Ausblenden in ~0,3 s

/** Fragment-Code als reine Funktion von Weltposition, Kamera und Ziel (für Tests in JS nachgebildet: cutKeep). */
const FRAG = `
  if (uOn > 0.001) {
    vec3 ab = uTgt - uCam; float L = length(ab);
    if (L > 0.5) {
      vec3 dir = ab / L; vec3 rel = vCutWP - uCam; float t = dot(rel, dir);
      if (t > 0.0 && t < L - 0.15) {
        float s = t / L;
        float lineY = uCam.y + dir.y * t;
        if (vCutWP.y > uTgt.y + 0.6 && vCutWP.y > lineY - (0.06 + 0.16 * s)) {
          float d = length(rel - dir * t);
          float Rb = mix(0.45, 1.25, smoothstep(0.4, 1.6, L - t));
          float R = max(0.12, Rb * s) * (0.4 + 0.6 * uOn);
          float a = mix(1.0, smoothstep(R * 0.55, R, d), uOn);         // 0 in der Mitte, 1 außen
          float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (a < n) discard;                                          // Raster-Transparenz
        }
      }
    }
  }`;

/** JS-Nachbildung des Shaders (für Tests): Anteil sichtbarer Pixel 0…1 an Weltpunkt p. */
export function cutKeep(p, cam, tgt, on = 1) {
  if (on <= 0.001) return 1;
  const ab = [tgt.x - cam.x, tgt.y - cam.y, tgt.z - cam.z], L = Math.hypot(...ab);
  if (L <= 0.5) return 1;
  const dir = ab.map(v => v / L), rel = [p.x - cam.x, p.y - cam.y, p.z - cam.z];
  const t = rel[0] * dir[0] + rel[1] * dir[1] + rel[2] * dir[2];
  if (!(t > 0 && t < L - 0.15)) return 1;
  const s = t / L, lineY = cam.y + dir[1] * t;
  if (!(p.y > tgt.y + 0.6 && p.y > lineY - (0.06 + 0.16 * s))) return 1;
  const d = Math.hypot(rel[0] - dir[0] * t, rel[1] - dir[1] * t, rel[2] - dir[2] * t);
  const q = Math.min(1, Math.max(0, (L - t - 0.4) / 1.2)), Rb = 0.45 + 0.8 * q * q * (3 - 2 * q);
  const R = Math.max(0.12, Rb * s) * (0.4 + 0.6 * on);
  const e0 = R * 0.55, x = Math.min(1, Math.max(0, (d - e0) / (R - e0))), sm = x * x * (3 - 2 * x);
  return 1 + (sm - 1) * on;
}

export function createCutaway() {
  const U = { uCam: { value: new THREE.Vector3() }, uTgt: { value: new THREE.Vector3() }, uOn: { value: 0 } };
  let target = 0, lastT = 0;
  function patch(shader) {
    shader.uniforms.uCam = U.uCam; shader.uniforms.uTgt = U.uTgt; shader.uniforms.uOn = U.uOn;
    shader.vertexShader = 'varying vec3 vCutWP;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vCutWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vCutWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
    shader.fragmentShader = 'uniform vec3 uCam; uniform vec3 uTgt; uniform float uOn; varying vec3 vCutWP;\n'
      + shader.fragmentShader.replace('void main() {', 'void main() {' + FRAG);
  }
  /** Material vorbereiten (einmalig; gemeinsam genutzte Materialien werden nur einmal angefasst). */
  function apply(mat) {
    if (!mat || mat.userData.cut) return false;
    mat.userData.cut = true;
    const prev = Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile') ? mat.onBeforeCompile : null;
    if (prev) {
      // vorhandene Shader-Anpassung behalten und eigenen Programm-Schlüssel vergeben (sonst teilen sich verschiedene Varianten ein Programm)
      const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : String(prev);
      mat.onBeforeCompile = (s, r) => { prev.call(mat, s, r); patch(s); };
      mat.customProgramCacheKey = () => prevKey + '|cut';
    } else mat.onBeforeCompile = patch;
    mat.needsUpdate = true;
    return true;
  }
  /** Alle beleuchteten, (fast) undurchsichtigen Materialien unter root vorbereiten – außer ausdrücklich ausgenommenen. */
  function applyTree(root, skip = () => false) {
    let n = 0;
    root.traverse(o => {
      if (!(o.isMesh || o.isInstancedMesh) || skip(o)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (!m || m.userData.noCut) continue;
        if (!(m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshStandardMaterial)) continue;   // Himmel, Loch, Markierungen (Basic) nicht
        if (m.transparent && m.opacity < 0.95) continue;                                                     // Wasserflächen, Glas
        if (apply(m)) n++;
      }
    });
    return n;
  }
  return {
    apply, applyTree,
    get strength() { return U.uOn.value; },
    /** Je Bild: Kamera, Ziel (Ball), an/aus. Der Effekt blendet weich ein und aus. */
    set(cam, tgt, on) {
      const t = performance.now(), dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 0; lastT = t;
      U.uCam.value.copy(cam);
      if (tgt) U.uTgt.value.set(tgt.x, tgt.y, tgt.z);
      target = on && tgt ? 1 : 0;
      const k = 1 - Math.exp(-dt * FADE_RATE);
      U.uOn.value += (target - U.uOn.value) * k;
      if (Math.abs(target - U.uOn.value) < 0.002) U.uOn.value = target;
    },
  };
}
