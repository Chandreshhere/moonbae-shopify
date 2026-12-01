/* Home hero: the live moonlit sky behind the 3D chrome monogram
   (sections/mb-panel-mono.liquid, [data-mb-sky]).

   A real 3D scene, drawn on the GPU every frame:
   - a sea of volumetric cloud below the horizon that the camera flies over:
     each pixel marches a ray through the cloud volume, and the light behind
     the emblem scatters through it (thin edges glow silver, thick cores stay
     dark, far cloud fades into the horizon haze). Near cloud rushes past,
     far cloud barely moves, and the mouse turns the camera a little;
   - the light itself rising just above the horizon, hidden by the emblem,
     with shafts of it breaking out over the cloud tops;
   - the monogram's six moon phases in an arc over the emblem, as lit spheres
     (NASA's lunar map, public domain), behind thin drifting high cloud;
   - faint stars, and a fine grain so the dark gradients never band.
   The light and the arc follow the emblem (.mb-pmono__mark) on every screen.

   Clouds are computed at a fraction of the screen resolution (they are soft),
   the rest at full sharpness. 30 frames a second, only while the slide is on
   screen and the tab is visible; softer clouds on devices that cannot keep
   up. Reduced motion, or Pause: one still frame. Without WebGL the poster
   image underneath simply stays. */
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0';
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');

// Lit side per moon, as the sun's angle from the viewer (0 full, 90 half,
// 135 a thin crescent; + lit on the right, - on the left). The monogram's six
// openings read top to bottom; here they read left to right.
const PHASES = [138, 116, 90, 0, -90, -138];

const COMMON = /* glsl */`
  uniform vec3 uCamR, uCamU, uCamF, uSun;
  uniform float uTanHalf, uAspect, uLightK;
  vec3 rayDir(vec2 uv) {
    vec2 s = uv * 2.0 - 1.0;
    return normalize(uCamF + s.x * uTanHalf * uAspect * uCamR + s.y * uTanHalf * uCamU);
  }
  // night sky by direction: near-black overhead, a silver haze along the
  // horizon, and the glow of the light the emblem hides
  vec3 skyColor(vec3 rd) {
    float mu = max(dot(rd, uSun), 0.0);
    float e = max(rd.y, 0.0);
    vec3 c = mix(vec3(0.016, 0.017, 0.021), vec3(0.060, 0.058, 0.064), exp(-e * 7.0));
    vec3 glow = vec3(0.96, 0.92, 0.85) * (0.9 * pow(mu, 180.0) + 0.22 * pow(mu, 24.0) + 0.08 * pow(mu, 5.0));
    glow *= 0.55 + 0.45 * exp(-e * 3.0);
    return c + glow * uLightK;
  }
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/* Pass 1, the cloud sea. A slab of cloud below the camera; density is
   layered 3D noise minus height, so the top is a lumpy surface of billows.
   Output: premultiplied colour + coverage (below the horizon, the far sea
   fills in with haze so there is never a gap). */
const CLOUD_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uNoise;
  uniform vec3 uCamPos;
  uniform float uTime, uFlow, uCover;
  varying vec2 vUv;
  ${COMMON}

  // value noise in 3D from one texture fetch (two z-slices in R and G)
  float noise(vec3 x) {
    vec3 p = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    vec2 uv = (p.xy + vec2(37.0, 239.0) * p.z) + f.xy;
    vec2 rg = texture2D(uNoise, (uv + 0.5) / 256.0).xy;
    return mix(rg.x, rg.y, f.z) * 2.0 - 1.0;
  }
  float density(vec3 p, int oct) {
    vec3 q = p - vec3(0.05, 0.0, 1.0) * uTime * uFlow;              // the sea rolls towards the camera
    q.y -= uTime * 0.02;                                             // and slowly boils
    q *= 0.62;
    float f = 0.5 * noise(q); q *= 2.02;
    f += 0.25 * noise(q); q *= 2.03;
    f += 0.125 * noise(q); q *= 2.01;
    if (oct > 3) { f += 0.0625 * noise(q); q *= 2.02; }
    if (oct > 4) { f += 0.03125 * noise(q); }
    return clamp((2.1 * f - 0.3 - p.y + (uCover - 0.6) * 0.9) * 2.4, 0.0, 1.0);   // crisp billow tops
  }

  void main() {
    vec3 ro = uCamPos, rd = rayDir(vUv);
    vec4 sum = vec4(0.0);
    if (rd.y < -0.001) {
      const float yTop = 0.75, yBot = -1.4, tMax = 46.0;
      float t = (yTop - ro.y) / rd.y, t1 = min((yBot - ro.y) / rd.y, tMax);
      t += hash(vUv * 917.0) * max(0.028, 0.024 * t);                // dither the start by up to one step: no banding
      float mu = dot(rd, uSun);
      // forward-scattering phase: cloud between us and the light glows
      float phase = 0.35 + 2.6 * pow(max(mu, 0.0), 10.0) + 0.6 * pow(max(mu, 0.0), 2.0);
      vec3 moon = vec3(0.96, 0.92, 0.86) * uLightK;
      for (int i = 0; i < 96; i++) {
        if (t > t1 || sum.a > 0.985) break;
        vec3 pos = ro + rd * t;
        int oct = t < 6.0 ? 5 : (t < 16.0 ? 4 : 3);
        float den = density(pos, oct);
        if (den > 0.01) {
          // how much cloud lies between here and the light
          float occ = density(pos + uSun * 0.25, 3) + density(pos + uSun * 0.7, 3) * 0.6;
          float lit = exp(-occ * 3.2);
          // open sky overhead: the tops of the billows catch the moons, the gaps between stay dark
          float sky = exp(-density(pos + vec3(0.0, 0.32, 0.0), 3) * 2.6);
          vec3 col = vec3(mix(0.95, 0.5, den)) * (moon * lit * phase + vec3(0.62, 0.63, 0.68) * sky * 0.16 * uLightK + vec3(0.018, 0.019, 0.024));
          // aerial haze: far cloud melts into the horizon
          col = mix(col, skyColor(normalize(vec3(rd.x, 0.0, rd.z))) * 0.9, 1.0 - exp(-0.0022 * t * t));
          float a = den * 0.7;
          sum += vec4(col * a, a) * (1.0 - sum.a);
        }
        t += max(0.028, 0.024 * t);
      }
      vec3 haze = skyColor(normalize(vec3(rd.x, 0.0, rd.z))) * 0.9;
      sum += vec4(haze, 1.0) * (1.0 - sum.a);
    }
    gl_FragColor = sum;
  }
`;

/* Pass 2, light shafts: march from each pixel towards the light through the
   cloud coverage; gaps in the cloud tops let it out in streaks. */
const RAY_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uCloud;
  uniform vec2 uLightUv;
  uniform float uAspect, uR;
  varying vec2 vUv;
  void main() {
    const int N = 40;
    vec2 uv = vUv;
    vec2 delta = (uv - uLightUv) / float(N) * 0.95;
    float illum = 0.0, decay = 1.0;
    for (int i = 0; i < N; i++) {
      uv -= delta;
      vec2 q = (uv - uLightUv) * vec2(uAspect, 1.0);
      illum += exp(-dot(q, q) / (uR * uR * 0.5)) * (1.0 - texture2D(uCloud, uv).a) * decay;
      decay *= 0.965;
    }
    gl_FragColor = vec4(vec3(illum / float(N)), 1.0);
  }
`;

/* Pass 3, the picture: sky, stars, high cloud, moons, the cloud sea, shafts,
   grain. */
const COMP_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uCloud, uRays, uMoonTex;
  uniform vec4 uMoon[6];          // x, y, radius (canvas px, from the bottom left), sun angle
  uniform float uMoons, uTime, uDpr;
  uniform vec2 uLight, uCloudRes;
  varying vec2 vUv;
  ${COMMON}

  vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod(i, 289.0);
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m; m = m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * snoise(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + 11.0; a *= 0.5; }
    return s;
  }

  vec3 moon(vec2 fc, vec4 m, vec3 col, inout float glow) {
    vec2 d = (fc - m.xy) / m.z;
    float rr = dot(d, d);
    float s = sin(m.w), c = cos(m.w);
    float litFrac = 0.5 + 0.5 * c;
    glow += (exp(-max(rr - 1.0, 0.0) * 2.2) * 0.10 + exp(-max(sqrt(rr) - 1.0, 0.0) * 1.2) * 0.05) * (0.25 + 0.75 * litFrac) * step(1.0, rr);
    if (rr > 1.2) return col;
    vec3 n = vec3(d, sqrt(max(0.0, 1.0 - rr)));
    vec3 sun = vec3(s, 0.0, c);
    float lam = smoothstep(-0.04, 0.14, dot(n, sun));
    vec2 tuv = vec2(0.5 + atan(n.x, n.z) / 6.2831853, 0.5 + asin(clamp(n.y, -1.0, 1.0)) / 3.1415927);
    float alb = texture2D(uMoonTex, tuv).r;
    float limb = 0.7 + 0.3 * pow(n.z, 0.6);
    vec3 surf = vec3(0.93, 0.91, 0.87) * (0.45 + 1.05 * alb) * lam * limb
              + vec3(0.5, 0.52, 0.57) * (0.35 + alb) * 0.07 * (1.0 - lam);   // earthshine on the dark side
    float edge = 1.0 - smoothstep(1.0 - 1.6 / m.z, 1.0, sqrt(rr));
    return mix(col, surf, edge);
  }

  void main() {
    vec2 fc = gl_FragCoord.xy;
    vec3 rd = rayDir(vUv);
    vec3 col = skyColor(rd);

    // stars, fading towards the horizon and the light
    vec2 g = fc / (uDpr * 7.0);
    vec2 id = floor(g);
    float h = hash(id);
    if (h > 0.975 && rd.y > 0.0) {
      vec2 sp = vec2(hash(id + 1.7), hash(id + 3.1));
      float sd = length(fract(g) - sp) * 7.0;
      float b = pow(hash(id + 5.3), 5.0) * (0.75 + 0.25 * sin(uTime * (0.6 + h * 2.0) + h * 90.0));
      col += vec3(0.85, 0.86, 0.9) * b * exp(-sd * sd * 0.9) * smoothstep(0.02, 0.2, rd.y) * (1.0 - pow(max(dot(rd, uSun), 0.0), 6.0));
    }

    // the six moons, with their own soft glow
    float glow = 0.0;
    if (uMoons > 0.5) for (int i = 0; i < 6; i++) col = moon(fc, uMoon[i], col, glow);
    col += vec3(0.8, 0.8, 0.82) * glow;

    // thin high cloud drifting across the sky and the moons, lit by them
    if (rd.y > 0.0) {
      vec2 hp = rd.xz / (rd.y + 0.12) * 0.9 + vec2(uTime * 0.035, uTime * 0.012);
      float ci = smoothstep(0.05, 0.6, fbm(hp * vec2(0.55, 1.6) + fbm(hp * 0.4) * 0.8));
      ci *= smoothstep(0.0, 0.12, rd.y) * 0.5;
      col = mix(col, col * 0.55 + vec3(0.11, 0.11, 0.12) + glow * 1.6, ci);
    }

    // the cloud sea over the sky, shafts of light over everything
    // the clouds come from a smaller buffer: a soft five-tap read hides its grain
    vec2 px = 0.75 / uCloudRes;
    vec4 cl = texture2D(uCloud, vUv) * 0.4
            + (texture2D(uCloud, vUv + vec2(px.x, px.y)) + texture2D(uCloud, vUv + vec2(-px.x, px.y))
             + texture2D(uCloud, vUv + vec2(px.x, -px.y)) + texture2D(uCloud, vUv + vec2(-px.x, -px.y))) * 0.15;
    col = col * (1.0 - cl.a) + cl.rgb;
    col += vec3(0.95, 0.9, 0.82) * texture2D(uRays, vUv).r * 0.7 * uLightK;

    // darker towards the foot (the caption) and the corners
    vec2 p = vUv - 0.5;
    col *= mix(0.3, 1.0, smoothstep(-0.5, -0.16, p.y));   // the caption always sits on dark
    col *= 1.0 - 0.25 * smoothstep(0.35, 0.95, length(vec2(p.x * min(uAspect, 1.6), p.y)) * 1.2);

    // fine grain, also breaks up banding in the dark gradients
    col += (hash(fc + fract(uTime * 7.31) * 100.0) - 0.5) * (2.4 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

// 256x256 noise: R random, G the same field shifted by (37, 239), so one
// bilinear fetch gives two neighbouring z-slices of 3D noise.
function noiseTexture(THREE) {
  const N = 256, r = new Uint8Array(N * N), data = new Uint8Array(N * N * 4);
  let seed = 1337;
  for (let i = 0; i < N * N; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; r[i] = seed >>> 24; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4;
    data[i] = r[y * N + x];
    data[i + 1] = r[((y + 239) & 255) * N + ((x + 37) & 255)];
    data[i + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

async function start(box) {
  if (box.dataset.mbSkyState) return;
  box.dataset.mbSkyState = 'loading';
  const canvas = box.querySelector('canvas');
  const panel = box.closest('.mb-panel') || box.parentElement;
  const mark = panel.querySelector('.mb-pmono__mark');
  const pause = panel.querySelector('[data-mb-sky-pause]');
  if (!canvas) return;

  let THREE;
  try { THREE = await import(`${THREE_URL}/+esm`); } catch (e) { box.dataset.mbSkyState = 'failed'; return; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  } catch (e) { box.dataset.mbSkyState = 'failed'; return; }
  const maxDpr = Number(box.dataset.maxDpr) || 1.5;
  renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr));
  renderer.autoClear = false;

  const cover = (box.dataset.cover === undefined ? 60 : Number(box.dataset.cover)) / 100;
  const wind = box.dataset.wind === undefined ? 1 : Number(box.dataset.wind) / 4;
  const lightK = box.dataset.light === undefined ? 1 : Number(box.dataset.light) / 70;
  const showMoons = box.dataset.moons !== 'false';
  const phone = matchMedia('(max-width: 749px)').matches;
  let cloudScale = phone ? 0.75 : 0.5;   // of CSS pixels; lowered if the device struggles

  const moonTex = await new THREE.TextureLoader().loadAsync(box.dataset.moon).catch(() => null);
  if (moonTex) { moonTex.wrapS = THREE.RepeatWrapping; moonTex.minFilter = THREE.LinearMipmapLinearFilter; moonTex.anisotropy = 4; }

  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const cloudRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);
  const rayRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const V3 = () => new THREE.Vector3();
  const shared = {
    uTime: { value: 0 }, uAspect: { value: 1 }, uR: { value: 0.2 }, uLightK: { value: lightK },
    uCamR: { value: V3() }, uCamU: { value: V3() }, uCamF: { value: V3() }, uSun: { value: V3() }, uTanHalf: { value: 0.47 }
  };
  const pass = (frag, uniforms) => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(tri, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: { ...shared, ...uniforms }, depthTest: false, depthWrite: false })));
    return scene;
  };
  const camPos = new THREE.Vector3(0, 1.6, 0);
  const cloudPass = pass(CLOUD_FRAG, { uNoise: { value: noiseTexture(THREE) }, uCamPos: { value: camPos }, uFlow: { value: 0.55 }, uCover: { value: cover } });
  const rayU = { uCloud: { value: cloudRT.texture }, uLightUv: { value: new THREE.Vector2(0.5, 0.5) } };
  const rayPass = pass(RAY_FRAG, rayU);
  const compU = {
    uCloud: { value: cloudRT.texture }, uRays: { value: rayRT.texture }, uMoonTex: { value: moonTex },
    uMoon: { value: Array.from({ length: 6 }, () => new THREE.Vector4(-999, -999, 1, 0)) },
    uMoons: { value: showMoons && moonTex ? 1 : 0 }, uDpr: { value: 1 }, uLight: { value: new THREE.Vector2() }, uCloudRes: { value: new THREE.Vector2(1, 1) }
  };
  const compPass = pass(COMP_FRAG, compU);

  // Camera: aimed so the light, just above the horizon, sits behind the
  // emblem's centre on every screen shape; the pointer turns it slightly.
  const geo = { w: 1, h: 1, lx: 0.5, ly: 0.5 };
  const SUN_ELEV = THREE.MathUtils.degToRad(2.2);
  const sun = new THREE.Vector3(0, Math.sin(SUN_ELEV), -Math.cos(SUN_ELEV));
  const pointer = new THREE.Vector2(), aim = new THREE.Vector2();
  const aimCamera = () => {
    const tanHalf = shared.uTanHalf.value, aspect = shared.uAspect.value;
    // where on screen the light should be (normalised -1..1), then the
    // rotation that puts it there, plus a little pointer look
    const sx = geo.lx * 2 - 1, sy = geo.ly * 2 - 1;
    const yaw = Math.atan(sx * tanHalf * aspect) + pointer.x * 0.01;
    const pitch = SUN_ELEV - Math.atan(sy * tanHalf) + pointer.y * 0.006;
    const f = shared.uCamF.value.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).normalize();
    shared.uSun.value.copy(sun);
    const r = shared.uCamR.value.crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
    shared.uCamU.value.crossVectors(r, f).normalize();
    camPos.set(pointer.x * 0.3, 1.6 + pointer.y * 0.08, 0);   // near cloud shifts, the far light stays
  };

  // Layout: the light sits at the emblem's centre, the moons arc over it.
  const layout = () => {
    const r = canvas.getBoundingClientRect();
    const w = r.width, h = r.height;
    if (!w || !h) return false;
    const dpr = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    cloudRT.setSize(Math.max(2, Math.round(w * cloudScale)), Math.max(2, Math.round(h * cloudScale)));
    compU.uCloudRes.value.set(cloudRT.width, cloudRT.height);
    rayRT.setSize(Math.max(2, Math.round(w * 0.25)), Math.max(2, Math.round(h * 0.25)));
    const m = (mark || canvas).getBoundingClientRect();
    const cx = m.left + m.width / 2 - r.left, cy = m.top + m.height / 2 - r.top;
    const rv = mark ? m.width * 0.405 : h * 0.2;   // the drawn emblem is about 81% of its box
    const portrait = w / h < 1;
    shared.uAspect.value = w / h;
    shared.uTanHalf.value = Math.tan(THREE.MathUtils.degToRad(portrait ? 27 : 24));
    shared.uR.value = rv / h;
    geo.w = w; geo.h = h; geo.lx = cx / w; geo.ly = 1 - cy / h;
    aimCamera();
    rayU.uLightUv.value.set(cx / w, 1 - cy / h);
    compU.uLight.value.set(cx / w, 1 - cy / h);
    compU.uDpr.value = dpr;
    // the arc: wider than tall on wide screens, kept inside the edges
    const mr = Math.min(46, Math.max(15, rv * 0.17));
    const ry = rv + Math.max(40, rv * 0.3) + mr * 0.6;
    const rx = Math.min(Math.max(ry, Math.min(w * 0.38, ry * 1.9)), Math.min(cx, w - cx) - mr - 10);
    const a0 = portrait ? 148 : 160, a1 = portrait ? 32 : 20;
    // the top of the arc must clear the header; where it cannot (short
    // landscape screens) the moons split, three each side, rising towards it
    const head = document.querySelector('.mb-header');
    const minY = (head ? Math.max(0, head.getBoundingClientRect().bottom - r.top) : 0) + mr + 10;
    const inner = rv * 0.92 + mr + 10, outer = Math.min(cx, w - cx) - mr - 16;
    const split = cy - ry < minY && outer > inner + mr * 4;
    compU.uMoon.value.forEach((v, i) => {
      let x, y;
      if (split) {
        const side = i < 3 ? -1 : 1, k = (i < 3 ? i : 5 - i) / 2;   // 0 outermost, 1 next to the emblem
        x = cx + side * (outer + (inner - outer) * k);
        y = Math.max(minY, cy - rv * (0.72 + 0.18 * k));   // high enough to clear the cloud
      } else {
        const t = THREE.MathUtils.degToRad(a0 + (a1 - a0) * (i / 5));
        x = cx + Math.cos(t) * rx; y = Math.max(minY, cy - Math.sin(t) * ry);
      }
      v.set(x * dpr, (h - y) * dpr, mr * dpr, THREE.MathUtils.degToRad(PHASES[i]));
    });
    return true;
  };

  let still = motionQuery.matches, paused = false, onScreen = true, running = false, prev = 0, time = 7, first = true, slow = 0, frames = 0;
  const wrap = box.closest('.shopify-section');
  const visible = () => onScreen && !document.hidden && (!wrap || !wrap.classList.contains('mb-slide') || wrap.classList.contains('is-active'));

  const draw = () => {
    renderer.setRenderTarget(cloudRT); renderer.render(cloudPass, cam);
    renderer.setRenderTarget(rayRT); renderer.render(rayPass, cam);
    renderer.setRenderTarget(null); renderer.render(compPass, cam);
    if (first) { first = false; box.classList.add('is-live'); box.dataset.mbSkyState = 'ready'; }
  };
  function tick(now) {
    if (!visible() || still || paused) { running = false; return; }
    if (now - prev < 1000 / 31) { requestAnimationFrame(tick); return; }   // 30 fps is plenty for clouds
    const dt = Math.min(0.1, (now - prev) / 1000); prev = now;
    // a device that cannot keep up gets softer clouds, not a stuttering page
    slow = slow * 0.9 + (dt > 0.05 ? 0.1 : 0);
    if (++frames > 45 && slow > 0.6 && cloudScale > 0.25) { cloudScale *= 0.7; slow = 0; frames = 0; layout(); }
    time += dt * wind;
    pointer.lerp(aim, 1 - Math.exp(-dt * 2.2));
    aimCamera();
    shared.uTime.value = time;
    draw();
    requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!visible()) return;
    if (still || paused) { shared.uTime.value = time; draw(); return; }   // one still frame
    if (!running) { running = true; prev = performance.now(); requestAnimationFrame(tick); }
  };

  new ResizeObserver(() => { if (layout() && !running) wake(); }).observe(canvas);
  if (mark) new ResizeObserver(() => { if (layout() && !running) wake(); }).observe(mark);
  layout();

  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    panel.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = panel.getBoundingClientRect();
      aim.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    }, { passive: true });
    panel.addEventListener('pointerleave', () => aim.set(0, 0));
  }

  const setPaused = (v) => {
    paused = v;
    panel.classList.toggle('is-still', paused || still);
    if (pause) {
      pause.hidden = still;
      pause.textContent = paused ? 'Play' : 'Pause';
      pause.setAttribute('aria-label', paused ? 'Play the moving sky' : 'Pause the moving sky');
    }
    wake();
  };
  pause?.addEventListener('click', () => setPaused(!paused));
  pause?.addEventListener('keydown', (e) => { if (e.key === ' ') e.stopPropagation(); });   // Space presses the button, not the slides
  motionQuery.addEventListener('change', () => { still = motionQuery.matches; setPaused(paused); });
  new IntersectionObserver((entries) => { onScreen = entries[0].isIntersecting; wake(); }).observe(box);
  document.addEventListener('visibilitychange', wake);
  if (wrap) new MutationObserver(wake).observe(wrap, { attributes: true, attributeFilter: ['class'] });
  setPaused(false);
}

function init(root) {
  (root || document).querySelectorAll('[data-mb-sky]').forEach((box) => start(box));
}
init();
document.addEventListener('shopify:section:load', (e) => init(e.target));
