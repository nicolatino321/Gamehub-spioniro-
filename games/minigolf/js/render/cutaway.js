/**
 * cutaway.js – „Durchblick“: Alles, was zwischen Kamera und eigenem Ball liegt UND über dem Ball ist (Überführungen,
 * Tunnelröhren, Hindernisse, Bäume …), wird in einem Schlauch um die Blicklinie durchsichtig (Dither-Raster, weicher Rand).
 *
 *  • Rein im Shader: ein paar Uniform-Werte je Bild, keine Materialwechsel (kein Ruckeln, kein Neukompilieren).
 *  • Die Kamera bleibt normal; nur was im Weg ist, verschwindet – der Rest der Bahn bleibt voll sichtbar.
 *  • Boden und Wände auf Ballhöhe werden nie ausgeschnitten (nur Teile ≥ 0,25 über dem Ball).
 */
const THREE = globalThis.THREE;

export function createCutaway() {
  const U = { uCam: { value: new THREE.Vector3() }, uTgt: { value: new THREE.Vector3() }, uOn: { value: 0 } };
  function patch(shader) {
    shader.uniforms.uCam = U.uCam; shader.uniforms.uTgt = U.uTgt; shader.uniforms.uOn = U.uOn;
    shader.vertexShader = 'varying vec3 vCutWP;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vCutWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vCutWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
    shader.fragmentShader = 'uniform vec3 uCam; uniform vec3 uTgt; uniform float uOn; varying vec3 vCutWP;\n' + shader.fragmentShader.replace('void main() {',
      `void main() {
        if (uOn > 0.5) {
          vec3 ab = uTgt - uCam; float L = length(ab);
          if (L > 0.5) {
            vec3 dir = ab / L; float t = dot(vCutWP - uCam, dir);
            if (t > 0.0 && t < L - 0.2 && vCutWP.y > uTgt.y + 0.25) {
              float d = length((vCutWP - uCam) - dir * t);
              float R = mix(0.5, 1.7, clamp(t / L, 0.0, 1.0));
              float a = smoothstep(R * 0.55, R, d);                           // 0 in der Mitte, 1 außen
              float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
              if (a < n) discard;                                              // Raster-Transparenz
            }
          }
        }`);
  }
  return {
    /** Material (Lambert/Phong) für den Durchblick vorbereiten – vor dem ersten Rendern aufrufen. */
    apply(mat) { if (!mat || mat.userData.cut) return; mat.userData.cut = true; mat.onBeforeCompile = patch; mat.needsUpdate = true; },
    /** Je Bild: Kamera, Ziel (Ball), an/aus. */
    set(cam, tgt, on) { U.uCam.value.copy(cam); if (tgt) U.uTgt.value.set(tgt.x, tgt.y, tgt.z); U.uOn.value = on && tgt ? 1 : 0; },
  };
}
