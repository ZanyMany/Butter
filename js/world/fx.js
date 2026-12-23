// Lighting effects drawn from the finished picture and its depth: ground-truth ambient occlusion, volumetric light and bloom.
// Also the percentage-closer soft shadows and the mirror camera that wet ground and water read from.
// `level` sets how much is drawn: 3 everything, 2 phones and tablets, 1 bloom and mirror only, 0 nothing.
import THREE from '../three.js';

export const tier = { level: 0 };
export const EMIT = { value: 1 }; // lamps are drawn brighter than white when there is a bloom pass to catch it
export const setTier = n => { tier.level = n; EMIT.value = n > 0 ? 2.4 : 1; };

// ---- percentage-closer soft shadows: find what blocks the sun, then blur by how far away it is.
// Under a wheel the edge is crisp; under a wing ten metres up it is soft.
export function softShadows(fine) {
  const C = THREE.ShaderChunk, k = 'shadowmap_pars_fragment', s = C[k], a = s.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )'), b = s.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )'); if (a < 0 || b < a || s.includes('PCSS')) return;
  const B = fine ? 12 : 7, F = fine ? 20 : 11;
  C[k] = s.slice(0, a) + `#elif defined( SHADOWMAP_TYPE_PCF_SOFT ) // PCSS
      vec3 px = dFdx(shadowCoord.xyz), py = dFdy(shadowCoord.xyz); float det = px.x * py.y - px.y * py.x;
      vec2 slope = abs(det) > 1e-12 ? clamp(vec2(py.y * px.z - px.y * py.z, px.x * py.z - py.x * px.z) / det, -0.14, 0.14) : vec2(0.0);
      float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), found = 0.0, depth = 0.0;
      for (int i = 0; i < ${B}; i++) { float r = sqrt((float(i) + 0.5) / ${B}.0), q = float(i) * 2.39996 + turn; vec2 o = vec2(cos(q), sin(q)) * r * 0.030; float d = unpackRGBAToDepth(texture2D(shadowMap, shadowCoord.xy + o)), z = shadowCoord.z + dot(slope, o); if (d < z) { depth += z - d; found += 1.0; } }
      if (found > 0.5) { float wide = clamp(depth / found * 2.4, 0.0009, 0.034); shadow = 0.0;
        for (int i = 0; i < ${F}; i++) { float r = sqrt((float(i) + 0.5) / ${F}.0), q = float(i) * 2.39996 + turn; vec2 o = vec2(cos(q), sin(q)) * r * wide; shadow += texture2DCompare(shadowMap, shadowCoord.xy + o, shadowCoord.z + dot(slope, o)); }
        shadow /= ${F}.0; }
    ` + s.slice(b);
}

// ---- planar reflection: the scene seen from below the ground, looked up by position on screen
export const MIRROR = { tex: { value: null }, mat: { value: new THREE.Matrix4() }, on: { value: 0 } };
export const MIRROR_GLSL = `uniform sampler2D mirT; uniform mat4 mirM; uniform float mirOn;
  vec3 mirror(vec3 p, vec2 bend, float blur){ vec4 q = mirM * vec4(p, 1.0); vec2 u = q.xy / q.w + bend; vec3 c = texture2D(mirT, u).rgb * 0.4; c += texture2D(mirT, u + vec2(0.0, blur)).rgb * 0.24 + texture2D(mirT, u - vec2(0.0, blur)).rgb * 0.24 + texture2D(mirT, u + vec2(blur * 0.4, blur * 2.1)).rgb * 0.12; return c; }\n`;
export const mirrorU = o => Object.assign(o, { mirT: MIRROR.tex, mirM: MIRROR.mat, mirOn: MIRROR.on });
const mcam = new THREE.PerspectiveCamera(), look = new THREE.Vector3(), at = new THREE.Vector3(), up = new THREE.Vector3(); let mrt = null, turnM = 0;
export function reflect(renderer, scene, camera, hide, size) {
  const l = tier.level; if (l < 3 && MIRROR.on.value && (turnM ^= 1)) return; // tablets redraw it every other frame
  const w = Math.round(size.x * (l > 2 ? 0.5 : 0.36)), h = Math.round(size.y * (l > 2 ? 0.5 : 0.36));
  if (!mrt) mrt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true }); if (mrt.width !== w || mrt.height !== h) mrt.setSize(w, h);
  camera.updateMatrixWorld(); const p = camera.position, e = camera.matrixWorld.elements; look.set(-e[8], -e[9], -e[10]); up.set(e[4], e[5], e[6]);
  mcam.position.set(p.x, -p.y, p.z); mcam.up.set(up.x, -up.y, up.z); at.set(p.x + look.x, -p.y - look.y, p.z + look.z); mcam.lookAt(at); mcam.near = camera.near; mcam.far = camera.far; mcam.updateMatrixWorld(); mcam.projectionMatrix.copy(camera.projectionMatrix); mcam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  MIRROR.mat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mcam.projectionMatrix).multiply(mcam.matrixWorldInverse);
  const was = hide.map(o => o.visible), auto = renderer.shadowMap.autoUpdate; for (const o of hide) o.visible = false; MIRROR.on.value = 0; MIRROR.tex.value = null;
  renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(mrt); renderer.render(scene, mcam); renderer.setRenderTarget(null); renderer.shadowMap.autoUpdate = auto;
  hide.forEach((o, i) => { o.visible = was[i]; }); MIRROR.tex.value = mrt.texture; MIRROR.on.value = 1;
}
export const noMirror = () => { MIRROR.on.value = 0; };

// ---- screen passes
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
export function makeFx(renderer) {
  const HF = THREE.HalfFloatType, rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, Object.assign({ type: HF, depthBuffer: false }, o)), V2 = () => ({ value: new THREE.Vector2(1, 1) });
  const ao = rt(), aoB = rt(), shafts = rt(), mips = Array.from({ length: 5 }, () => rt()), ups = Array.from({ length: 4 }, () => rt());
  const sc = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false; sc.add(quad);
  const mat = (uniforms, fragmentShader, defines = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: 'varying vec2 vUv;\n' + fragmentShader, depthTest: false, depthWrite: false, defines });
  const pass = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(sc, cam); };
  const DEPTH = `uniform sampler2D tZ; uniform vec2 nf, tanF, zs; float dist(vec2 u){ float z = texture2D(tZ, u).r; return nf.x * nf.y / (nf.y - z * (nf.y - nf.x)); } vec3 seen(vec2 u){ u = (floor(u * zs) + 0.5) / zs; float d = dist(u); return vec3((u * 2.0 - 1.0) * tanF * d, -d); } float tile4(vec2 p){ p = mod(floor(p), 4.0); vec2 a = floor(p * 0.5), b = mod(p, 2.0); return (4.0 * mod(b.x * 2.0 + b.y * 3.0, 4.0) + mod(a.x * 2.0 + a.y * 3.0, 4.0) + 0.5) / 16.0; }\n`; // every 4 by 4 block holds each value once, so a 4 by 4 blur removes the pattern completely
  const zU = { tZ: { value: null }, nf: V2(), tanF: V2(), zs: V2() };
  // GTAO: for a few directions across the screen, find the horizon on both sides and integrate the visible arc
  const aoM = lv => mat(Object.assign({ texel: V2(), fog: V2() }, zU), DEPTH + `uniform vec2 texel, fog;
    void main(){
      vec2 at = vUv + texel * 0.5; /* the middle of a depth pixel, never the edge between two */ vec3 P = seen(at); float d = -P.z; if (d > 420.0) { gl_FragColor = vec4(1.0, d, 0.0, 1.0); return; }
      vec2 tx = vec2(texel.x, 0.0), ty = vec2(0.0, texel.y); vec3 r = seen(at + tx) - P, l = P - seen(at - tx), t = seen(at + ty) - P, b = P - seen(at - ty);
      vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b)), V = normalize(-P); if (dot(N, V) < 0.0) N = -N;
      float R = clamp(d * 0.14, 0.05, 3.6), n1 = tile4(gl_FragCoord.xy), n2 = tile4(gl_FragCoord.yx + vec2(1.0, 2.0)), sum = 0.0; vec2 span = R / d / tanF * 0.5;
      span *= min(1.0, 0.22 / max(span.x, span.y));
      for (int i = 0; i < SLICES; i++) { float a = (float(i) + n1) * 3.14159265 / float(SLICES); vec2 o = vec2(cos(a), sin(a)); vec3 D = vec3(o, 0.0), axis = normalize(cross(D, V)), flatD = D - dot(D, V) * V, pn = N - axis * dot(N, axis);
        float len = max(length(pn), 1e-4), g = sign(dot(flatD, pn)) * acos(clamp(dot(pn, V) / len, -1.0, 1.0)), h0 = -1.0, h1 = -1.0;
        for (int j = 0; j < STEPS; j++) { float s = (float(j) + n2) / float(STEPS); s = s * s + 0.012; vec3 p = seen(at + o * span * s) - P, q = seen(at - o * span * s) - P; float lp = length(p) + 1e-5, lq = length(q) + 1e-5; // a little slack for the coarseness of the depth
          p -= N * d * 0.004; q -= N * d * 0.004;
          h0 = max(h0, mix(-1.0, dot(p / lp, V), clamp(2.0 - 2.0 * lp / R, 0.0, 1.0))); h1 = max(h1, mix(-1.0, dot(q / lq, V), clamp(2.0 - 2.0 * lq / R, 0.0, 1.0))); }
        float e0 = g + min(acos(clamp(h0, -1.0, 1.0)) - g, 1.5708), e1 = g + max(-acos(clamp(h1, -1.0, 1.0)) - g, -1.5708);
        sum += len * 0.25 * (2.0 * cos(g) + 2.0 * (e0 + e1) * sin(g) - cos(2.0 * e0 - g) - cos(2.0 * e1 - g)); }
      float v = clamp(sum / float(SLICES), 0.0, 1.0); v = mix(v, 1.0, max(smoothstep(180.0, 420.0, d), smoothstep(fog.x, fog.y, d) * 0.9)); gl_FragColor = vec4(v, d, 0.0, 1.0); }`, { SLICES: lv > 2 ? 3 : 2, STEPS: lv > 2 ? 5 : 3 });
  const aoMs = { 2: aoM(2), 3: aoM(3) };
  const blurM = mat({ tA: { value: ao.texture }, texel: V2() }, `uniform sampler2D tA; uniform vec2 texel; void main(){ float d = texture2D(tA, vUv).g, s = 0.0, w = 0.0; for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 q = texture2D(tA, vUv + (vec2(float(x), float(y)) - 1.5) * texel).rg; float k = exp(-abs(q.g - d) / (0.02 * d + 0.02)) + 1e-4; s += q.r * k; w += k; } gl_FragColor = vec4(s / w, d, 0.0, 1.0); }`);
  // Volumetric light: shafts gathered toward the sun, and the landing lights marched through rain, snow, mist or night air
  const shaftM = mat(Object.assign({ tD: { value: null }, sun: { value: new THREE.Vector3() }, sunK: { value: new THREE.Color(0, 0, 0) }, camM: { value: new THREE.Matrix4() }, lampP: { value: new THREE.Vector3() }, lampD: { value: new THREE.Vector3(0, 0, -1) }, lampK: { value: 0 }, asp: { value: 1 }, wind: { value: 0 } }, zU), DEPTH + `uniform sampler2D tD; uniform vec3 sun, sunK, lampP, lampD; uniform mat4 camM; uniform float lampK, asp, wind;
    void main(){ vec3 c = vec3(0.0); float n = tile4(gl_FragCoord.xy);
      if (sunK.r + sunK.g > 0.001) { vec2 to = sun.xy - vUv, st = to / float(TAPS) * 0.92, u = vUv + st * n; float w = 1.0, s = 0.0; for (int i = 0; i < TAPS; i++) { float inside = step(0.0, min(min(u.x, u.y), min(1.0 - u.x, 1.0 - u.y))); vec3 k = texture2D(tD, u).rgb; float far = step(0.99999, texture2D(tZ, u).r), r = length((u - sun.xy) * vec2(asp, 1.0)); s += far * inside * w * exp(-r * r * 9.0) * min(dot(k, vec3(0.4)), 1.6); w *= 0.955; u += st; } c += sunK * s / float(TAPS) * exp(-length(to * vec2(asp, 1.0)) * 1.5); }
      if (lampK > 0.0) { float end = min(dist(vUv), 170.0); vec3 ray = vec3((vUv * 2.0 - 1.0) * tanF, -1.0), a = (camM * vec4(0.0, 0.0, 0.0, 1.0)).xyz, b = (camM * vec4(ray, 0.0)).xyz; float s = 0.0, k = length(b); vec3 g = b / k, w0 = a - lampP; float co = dot(g, lampD), si2 = max(1.0 - co * co, 1e-4), near = (co * dot(w0, lampD) - dot(w0, g)) / si2, zc = clamp((dot(w0, lampD) - co * dot(w0, g)) / si2, 0.0, 170.0), span = 2.6 * (0.35 + zc * 0.13) / sqrt(si2);
        end *= k; float t0 = clamp(near - span, 0.0, end), dt = (clamp(near + span, 0.0, end) - t0) / 14.0; // only the stretch that crosses the beam
        for (int i = 0; i < 14; i++) { vec3 p = a + g * (t0 + (float(i) + 0.5) * dt), q = p - lampP; float z = dot(q, lampD), r = length(q - lampD * z); float cone = z > 0.0 ? exp(-pow(r / (0.35 + z * 0.13), 2.0) * 2.2) / (1.0 + z * z * 0.0016) : 0.0; s += cone * (0.75 + 0.25 * sin(p.x * 0.31 + wind) * sin(p.y * 0.7 + p.z * 0.17 - wind * 1.7)); } c += vec3(1.0, 0.93, 0.8) * s * dt * lampK; }
      gl_FragColor = vec4(c, 1.0); }`, { TAPS: 26 });
  // bloom: keep what is brighter than white, shrink it five times, add it back on the way up
  const downM = mat({ tD: { value: null }, texel: V2(), cut: { value: 0 } }, `uniform sampler2D tD; uniform vec2 texel; uniform float cut; vec3 g(vec2 o){ vec3 c = min(texture2D(tD, vUv + o * texel).rgb, vec3(9.0)); if (cut > 0.0) { float m = max(c.r, max(c.g, c.b)), k = max(m - cut, 0.0); c *= k / max(m, 1e-4) / (1.0 + m * 0.12); } return max(c, 0.0); }
    void main(){ vec3 c = g(vec2(0.0)) * 4.0 + g(vec2(1.0)) + g(vec2(-1.0)) + g(vec2(1.0, -1.0)) + g(vec2(-1.0, 1.0)); gl_FragColor = vec4(c / 8.0, 1.0); }`);
  const upM = mat({ tD: { value: null }, tH: { value: null }, texel: V2() }, `uniform sampler2D tD, tH; uniform vec2 texel; vec3 g(float x, float y){ return texture2D(tD, vUv + vec2(x, y) * texel).rgb; }
    void main(){ vec3 c = (g(-1.0, 0.0) + g(1.0, 0.0) + g(0.0, 1.0) + g(0.0, -1.0)) * 0.125 + (g(-1.0, -1.0) + g(1.0, 1.0) + g(-1.0, 1.0) + g(1.0, -1.0)) * 0.0625 + g(0.0, 0.0) * 0.25; gl_FragColor = vec4(texture2D(tH, vUv).rgb + c * 0.85, 1.0); }`);
  const sv = new THREE.Vector3();
  return { ao: aoB, shafts, bloom: ups[0],
    size(w, h) { const s = (t, k) => t.setSize(Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))); s(ao, 0.5); s(aoB, 0.5); s(shafts, 0.25); mips.forEach((m, i) => s(m, 0.5 ** (i + 1))); ups.forEach((m, i) => s(m, 0.5 ** (i + 1))); },
    run(film, camera, env, fog, lamp) {
      const l = tier.level, t = Math.tan(camera.fov * Math.PI / 360) / (camera.zoom || 1); zU.tZ.value = film.depthTexture; zU.nf.value.set(camera.near, camera.far); zU.zs.value.set(film.width, film.height); zU.tanF.value.set(t * camera.aspect, t);
      if (l > 1) {
        const m = aoMs[l]; m.uniforms.texel.value.set(1 / film.width, 1 / film.height); m.uniforms.fog.value.set(fog.near, fog.far); pass(m, ao); blurM.uniforms.texel.value.set(1 / ao.width, 1 / ao.height); pass(blurM, aoB);
        const u = shaftM.uniforms, L = env.L, dark = L.dark, w = env.env.w; sv.copy(L.sunDir).multiplyScalar(1000).add(camera.position).project(camera); const ahead = sv.z < 1 ? Math.max(0, 1 - Math.max(0, Math.max(Math.abs(sv.x), Math.abs(sv.y)) - 1) * 1.6) : 0;
        u.tD.value = film.texture; u.sun.value.set(sv.x * 0.5 + 0.5, sv.y * 0.5 + 0.5, 0); u.asp.value = camera.aspect; u.sunK.value.copy(L.sunC).multiplyScalar(dark ? 0 : ahead * Math.max(0, 1 - w.grey * 1.15) * (0.55 + 0.6 * Math.max(0, 1 - env.env.tod.sunEl / 25)));
        const wetAir = w.rain ? 1 : w.snow ? 0.9 : w.vis < 4000 ? 1.2 : 0; u.lampK.value = lamp.on ? (dark ? 0.075 : 0.016) * (0.35 + wetAir) * (dark || wetAir ? 1 : 0) : 0; u.lampP.value.copy(lamp.p); u.lampD.value.copy(lamp.d); u.camM.value.copy(camera.matrixWorld); u.wind.value = performance.now() / 900 % 1000; pass(shaftM, shafts);
      }
      const D = downM.uniforms; for (let i = 0; i < 5; i++) { const from = i ? mips[i - 1] : film; D.tD.value = from.texture; D.texel.value.set(1 / from.width, 1 / from.height); D.cut.value = i ? 0 : env.L.dark ? 0.85 : 1.12; pass(downM, mips[i]); }
      const U = upM.uniforms; for (let i = 3; i >= 0; i--) { const from = i === 3 ? mips[4] : ups[i + 1]; U.tD.value = from.texture; U.tH.value = mips[i].texture; U.texel.value.set(1 / from.width, 1 / from.height); pass(upM, ups[i]); }
      renderer.setRenderTarget(null);
    } };
}
