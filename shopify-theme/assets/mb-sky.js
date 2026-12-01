/* Home hero: the live moonlit sky behind the 3D chrome monogram
   (sections/mb-panel-mono.liquid, [data-mb-sky]).

   Drawn on the GPU every frame, at the screen's own shape and sharpness:
   - two banks of cloud that drift and slowly change shape, lit from behind
     by the light the emblem stands in front of (silver edges, dark cores);
   - shafts of that light breaking through the gaps in the cloud;
   - the six moon phases of the monogram, left to right, in an arc over the
     emblem, as real lit spheres (NASA's lunar map, public domain);
   - faint stars, and a fine grain so the dark gradients never band.
   The arc and the light follow the emblem (.mb-pmono__mark) on every screen.

   Clouds are computed at a fraction of the screen resolution (they are soft),
   the rest at full sharpness. 30 frames a second, only while the slide is on
   screen and the tab is visible. Reduced motion, or Pause: one still frame.
   Without WebGL the poster image underneath simply stays. */
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0';
const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');

// Lit side per moon, as the sun's angle from the viewer (0 full, 90 half,
// 135 a thin crescent; + lit on the right, - on the left). The monogram's six
// openings read top to bottom; here they read left to right.
const PHASES = [138, 116, 90, 0, -90, -138];

const NOISE = /* glsl */`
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
  const mat2 ROT = mat2(0.8, -0.6, 0.6, 0.8);
  float fbm(vec2 p, int n) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 7; i++) { if (i >= n) break; s += a * snoise(p); p = ROT * p * 2.03 + vec2(11.3, 7.7); a *= 0.5; }
    return s;
  }
  float billow(vec2 p, int n) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 6; i++) { if (i >= n) break; s += a * abs(snoise(p)); p = ROT * p * 2.07 + vec2(3.1, 9.4); a *= 0.5; }
    return s;
  }
  // like billow, with the creases rounded off: soft puffs
  float puffs(vec2 p, int n) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { if (i >= n) break; float v = snoise(p); s += a * sqrt(v * v + 0.03); p = ROT * p * 2.07 + vec2(3.1, 9.4); a *= 0.5; }
    return s;
  }
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`;

const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/* Pass 1, clouds: a sea of cloud seen from the side, four banks deep. Each
   bank has a lumpy cumulus top (rounded billows with creases between them),
   rises towards the sides of the screen, and is lit from behind by the light
   the emblem hides: a thin silver edge along its top, brightest near the
   light, dark underneath. Far banks are hazier, near ones darker and quicker.
   p is in screen-height units, centred. Output: premultiplied colour + cover. */
const CLOUD_FRAG = /* glsl */`
  precision highp float;
  uniform float uTime, uAspect, uCover, uR;
  uniform vec2 uLight, uPointer;
  varying vec2 vUv;
  ${NOISE}

  // rounded tops with sharp creases between them: |noise| summed over octaves
  float crest(float x, float t, float seed) {
    float s = 0.0, a = 0.5, f = 1.0;
    for (int i = 0; i < 2; i++) {
      s += a * abs(snoise(vec2(x * f + seed, t * (1.0 + float(i) * 0.4) + seed * 1.7)));
      f *= 2.17; a *= 0.5;
    }
    return s;
  }

  // b: top relative to the light; f: lumps per screen height; amp: lump size;
  // lift: rise towards the edges; br: how much light reaches it; tone: its own
  // grey; haze: distance; w: width of the silver edge
  vec4 bank(vec2 p, float drift, float b, float f, float amp, float lift, float br, float tone, float haze, float w, float seed) {
    float k = mix(1.5, 1.0, smoothstep(0.5, 1.4, uAspect));       // smaller lumps on narrow screens
    float x = p.x + drift;
    float side = smoothstep(0.1, 0.75, abs(p.x - uLight.x));
    float hills = snoise(vec2(x * 0.7 + seed, seed * 0.31 + uTime * 0.003)) * amp * 0.9;
    float top = uLight.y + b + (uCover - 0.6) * 0.16 + lift * side * side * (0.55 + 0.45 * uCover) + hills + amp * (crest(x * f * k, uTime * 0.016, seed) - 0.3);
    if (p.y > top + amp * 0.6) return vec4(0.0);

    // the surface of the cloud: round billows in two dimensions
    float fq = f * k * 1.2;
    vec2 q = vec2(x, p.y) * fq + seed + vec2(0.0, uTime * 0.008);
    float bil = puffs(q, 4);
    float d = top - p.y + (bil - 0.34) * amp * 1.15;              // depth below the top edge
    float alpha = smoothstep(-0.003, 0.010, d);
    if (alpha < 0.002) return vec4(0.0);
    float b0 = puffs(q, 2);
    vec2 g = vec2(puffs(q + vec2(0.09, 0.0), 2), puffs(q + vec2(0.0, 0.09), 2)) - b0;
    vec3 n = normalize(vec3(-g * 4.0, 1.0));                       // which way each puff faces

    vec2 toL = uLight - p;
    float dist = length(toL);
    vec2 l2 = toL / max(dist, 1e-4);
    float light = br * (2.3 * exp(-dist * dist / (uR * uR * 5.0)) + 0.5 * exp(-dist * 2.0) + 0.05);
    float dd = max(d, 0.0);
    float edge = exp(-dd / w);                                     // the silver lining
    float soak = exp(-dd / (w * 6.0));                             // light through the thin top
    float facing = clamp(dot(n.xy, l2) * 1.4 + 0.15, 0.0, 1.0);   // billows turned to the light
    float up = clamp(n.y * 1.5, 0.0, 1.0);                         // billows turned to the moons
    float body = mix(0.55, 1.0, exp(-dd / (amp * 2.2)));           // darker deeper down
    vec3 bone = vec3(0.95, 0.91, 0.85);
    vec3 col = vec3(tone) * body * (0.8 + 0.45 * up) * vec3(1.0, 0.985, 1.02)
             + bone * light * (edge * 0.8 + soak * 0.18 + facing * soak * 0.35)
             + vec3(0.58, 0.6, 0.66) * up * edge * 0.05;
    col = mix(col, vec3(0.085, 0.083, 0.09) + bone * light * 0.05, haze);
    return vec4(col * alpha, alpha);
  }

  void main() {
    vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
    float t = uTime;
    float px = uPointer.x;
    // nearest bank first; stop once nothing behind can show
    vec4 c = vec4(0.0), l;
    l = bank(p, t * 0.0170 + px * 0.022, -0.32, 1.45, 0.11, 0.30, 0.34, 0.022, 0.0, 0.016, 47.0);
    c += l * (1.0 - c.a);
    if (c.a < 0.995) { l = bank(p, t * 0.0115 + px * 0.013, -0.21, 2.1, 0.095, 0.23, 0.55, 0.034, 0.06, 0.012, 29.0); c += l * (1.0 - c.a); }
    if (c.a < 0.995) { l = bank(p, t * 0.0075 + px * 0.007, -0.11, 3.0, 0.075, 0.17, 0.80, 0.048, 0.18, 0.009, 13.0); c += l * (1.0 - c.a); }
    if (c.a < 0.995) { l = bank(p, t * 0.0045 + px * 0.003, -0.02, 4.2, 0.055, 0.10, 1.00, 0.062, 0.40, 0.007, 0.0); c += l * (1.0 - c.a); }
    // high, thin wisps that drift across the moons
    if (c.a < 0.995 && p.y > uLight.y - 0.05) {
      vec2 wq = (p + vec2(t * 0.004 + px * 0.003, 0.0)) * vec2(1.3, 5.5) + 40.0;
      float wisp = smoothstep(0.12, 0.55, fbm(wq + vec2(fbm(wq * 0.6, 2) * 0.5, 0.0), 5)) * smoothstep(uLight.y - 0.02, uLight.y + 0.25, p.y) * 0.22 * uCover;
      c += vec4(vec3(0.13, 0.13, 0.145) * wisp, wisp) * (1.0 - c.a);
    }
    gl_FragColor = c;
  }
`;

/* Pass 2, light shafts: march from each pixel towards the light through the
   cloud coverage; the gaps let the light out in streaks. */
const RAY_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uCloud;
  uniform vec2 uLightUv;
  uniform float uAspect, uR, uTime;
  varying vec2 vUv;
  void main() {
    const int N = 36;
    vec2 uv = vUv;
    vec2 delta = (uv - uLightUv) / float(N) * 0.92;
    float illum = 0.0, decay = 1.0;
    for (int i = 0; i < N; i++) {
      uv -= delta;
      vec2 q = (uv - uLightUv) * vec2(uAspect, 1.0);
      float src = exp(-dot(q, q) / (uR * uR * 0.7));
      illum += src * (1.0 - texture2D(uCloud, uv).a) * decay;
      decay *= 0.962;
    }
    gl_FragColor = vec4(vec3(illum / float(N)), 1.0);
  }
`;

/* Pass 3, the picture: sky, stars, moons, shafts, clouds, grain. */
const COMP_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uCloud, uRays, uMoonTex;
  uniform vec4 uMoon[6];          // x, y, radius (canvas px, from the bottom left), sun angle
  uniform float uMoons, uAspect, uR, uTime, uDpr, uLightK;
  uniform vec2 uLight, uRes;
  varying vec2 vUv;
  ${NOISE}

  vec3 moon(vec2 fc, vec4 m, vec3 col, inout float glow) {
    vec2 d = (fc - m.xy) / m.z;
    float rr = dot(d, d);
    float s = sin(m.w), c = cos(m.w);
    float litFrac = 0.5 + 0.5 * c;
    glow += exp(-max(rr - 1.0, 0.0) * 3.0) * (0.05 + 0.12 * litFrac) * step(1.0, rr);
    if (rr > 1.2) return col;
    vec3 n = vec3(d, sqrt(max(0.0, 1.0 - rr)));
    vec3 sun = vec3(s, 0.0, c);
    float lam = smoothstep(-0.05, 0.16, dot(n, sun));
    vec2 tuv = vec2(0.5 + atan(n.x, n.z) / 6.2831853, 0.5 + asin(clamp(n.y, -1.0, 1.0)) / 3.1415927);
    float alb = texture2D(uMoonTex, tuv).r;
    float limb = 0.72 + 0.28 * n.z;
    vec3 surf = vec3(0.95, 0.93, 0.89) * (0.42 + 1.05 * alb) * lam * limb + vec3(0.55, 0.57, 0.62) * (0.3 + alb) * 0.075 * (1.0 - lam);
    float edge = 1.0 - smoothstep(1.0 - 1.6 / m.z, 1.0, sqrt(rr));
    return mix(col, surf, edge);
  }

  void main() {
    vec2 fc = gl_FragCoord.xy;
    vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
    vec2 d = p - uLight;
    float dist = length(d);

    // night sky: Eclipse black, lifted towards the hidden light
    vec3 col = mix(vec3(0.050, 0.050, 0.058), vec3(0.030, 0.030, 0.036), smoothstep(-0.5, 0.5, p.y));
    col += vec3(0.95, 0.90, 0.83) * (0.07 * exp(-dist * dist / 0.09) + 0.025 * exp(-dist * 2.2)) * uLightK;

    // stars, behind everything, fading near the light
    vec2 g = fc / (uDpr * 7.0);
    vec2 id = floor(g);
    float h = hash(id);
    if (h > 0.972) {
      vec2 sp = vec2(hash(id + 1.7), hash(id + 3.1));
      float sd = length(fract(g) - sp) * 7.0;
      float b = pow(hash(id + 5.3), 5.0) * (0.75 + 0.25 * sin(uTime * (0.6 + h * 2.0) + h * 90.0));
      col += vec3(0.85, 0.86, 0.9) * b * exp(-sd * sd * 0.9) * smoothstep(0.18, 0.5, dist) * 0.9;
    }

    // the six moons
    float glow = 0.0;
    if (uMoons > 0.5) for (int i = 0; i < 6; i++) col = moon(fc, uMoon[i], col, glow);
    col += vec3(0.8, 0.8, 0.82) * glow;

    // clouds over the sky, shafts of light over everything
    vec4 cl = texture2D(uCloud, vUv);
    col = col * (1.0 - cl.a) + cl.rgb;
    float rays = texture2D(uRays, vUv).r;
    col += vec3(0.95, 0.9, 0.82) * rays * 0.9 * uLightK;

    // the core of the light, right behind the emblem
    col += vec3(1.0, 0.97, 0.92) * exp(-dist * dist / (uR * uR * 0.45)) * 0.55 * uLightK;

    // darker towards the foot (the caption) and the corners
    col *= mix(0.55, 1.0, smoothstep(-0.5, -0.12, p.y));
    col *= 1.0 - 0.22 * smoothstep(0.35, 0.95, length(vec2(p.x / max(uAspect, 0.6), p.y)) * 1.15);

    // fine grain, also breaks up banding in the dark gradients
    col += (hash(fc + fract(uTime * 7.31) * 100.0) - 0.5) * (2.2 / 255.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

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
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' });
  } catch (e) { box.dataset.mbSkyState = 'failed'; return; }
  const maxDpr = Number(box.dataset.maxDpr) || 1.5;
  renderer.setPixelRatio(Math.min(devicePixelRatio, maxDpr));
  renderer.autoClear = false;

  const cover = (Number(box.dataset.cover) || 60) / 100;
  const wind = box.dataset.wind === undefined ? 1 : Number(box.dataset.wind) / 4;
  const lightK = box.dataset.light === undefined ? 1 : Number(box.dataset.light) / 70;
  const showMoons = box.dataset.moons !== 'false';
  const phone = matchMedia('(max-width: 749px)').matches;
  let cloudScale = phone ? 0.8 : 0.6;   // of CSS pixels; lowered if the device struggles

  const moonTex = await new THREE.TextureLoader().loadAsync(box.dataset.moon).catch(() => null);
  if (moonTex) { moonTex.wrapS = THREE.RepeatWrapping; moonTex.generateMipmaps = true; moonTex.minFilter = THREE.LinearMipmapLinearFilter; }

  const rtOpts = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const cloudRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);
  const rayRT = new THREE.WebGLRenderTarget(2, 2, rtOpts);

  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const shared = {
    uTime: { value: 0 }, uAspect: { value: 1 }, uR: { value: 0.2 }, uLight: { value: new THREE.Vector2() },
    uPointer: { value: new THREE.Vector2() }
  };
  const pass = (frag, uniforms) => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(tri, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: { ...shared, ...uniforms }, depthTest: false, depthWrite: false })));
    return scene;
  };
  const cloudPass = pass(CLOUD_FRAG, { uCover: { value: cover } });
  const rayPass = pass(RAY_FRAG, { uCloud: { value: cloudRT.texture }, uLightUv: { value: new THREE.Vector2(0.5, 0.5) } });
  const compU = {
    uCloud: { value: cloudRT.texture }, uRays: { value: rayRT.texture }, uMoonTex: { value: moonTex },
    uMoon: { value: Array.from({ length: 6 }, () => new THREE.Vector4(-999, -999, 1, 0)) },
    uMoons: { value: showMoons && moonTex ? 1 : 0 }, uDpr: { value: 1 }, uLightK: { value: lightK }, uRes: { value: new THREE.Vector2() }
  };
  const compPass = pass(COMP_FRAG, compU);

  // Layout: the light sits at the emblem's centre, the moons arc over it.
  const layout = () => {
    const r = canvas.getBoundingClientRect();
    const w = r.width, h = r.height;
    if (!w || !h) return false;
    const dpr = renderer.getPixelRatio();
    renderer.setSize(w, h, false);
    cloudRT.setSize(Math.max(2, Math.round(w * cloudScale)), Math.max(2, Math.round(h * cloudScale)));
    rayRT.setSize(Math.max(2, Math.round(w * 0.25)), Math.max(2, Math.round(h * 0.25)));
    const m = (mark || canvas).getBoundingClientRect();
    const cx = m.left + m.width / 2 - r.left, cy = m.top + m.height / 2 - r.top;
    const rv = mark ? m.width * 0.405 : h * 0.2;   // the drawn emblem is about 81% of its box
    shared.uAspect.value = w / h;
    shared.uLight.value.set((cx / w - 0.5) * (w / h), 0.5 - cy / h);
    shared.uR.value = rv / h;
    rayPass.children[0].material.uniforms.uLightUv.value.set(cx / w, 1 - cy / h);
    compU.uDpr.value = dpr;
    compU.uRes.value.set(w * dpr, h * dpr);
    // the arc: wider than tall on wide screens, kept inside the edges
    const portrait = w / h < 1;
    const ry = rv + Math.max(36, rv * 0.3);
    const mr = Math.min(30, Math.max(11, rv * 0.11));
    const rx = Math.min(Math.max(ry, Math.min(w * 0.36, ry * 1.9)), Math.min(cx, w - cx) - mr - 12);
    const a0 = portrait ? 150 : 160, a1 = portrait ? 30 : 20;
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
        y = Math.max(minY, cy - rv * (0.72 + 0.18 * k));   // high enough to clear the rising banks
      } else {
        const t = THREE.MathUtils.degToRad(a0 + (a1 - a0) * (i / 5));
        x = cx + Math.cos(t) * rx; y = cy - Math.sin(t) * ry;
      }
      v.set(x * dpr, (h - y) * dpr, mr * dpr, THREE.MathUtils.degToRad(PHASES[i]));
    });
    return true;
  };

  let still = motionQuery.matches, paused = false, onScreen = true, running = false, prev = 0, time = 7, first = true, slow = 0, frames = 0;
  const pointer = new THREE.Vector2(), aim = new THREE.Vector2();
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
    if (++frames > 45 && slow > 0.6 && cloudScale > 0.3) { cloudScale *= 0.7; slow = 0; frames = 0; layout(); }
    time += dt * wind;
    pointer.lerp(aim, 1 - Math.exp(-dt * 2.5));
    shared.uTime.value = time;
    shared.uPointer.value.copy(pointer);
    draw();
    requestAnimationFrame(tick);
  }
  const wake = () => {
    if (!visible()) return;
    if (still || paused) { shared.uTime.value = time; draw(); return; }   // one still frame
    if (!running) { running = true; prev = performance.now(); requestAnimationFrame(tick); }
  };

  new ResizeObserver(() => { if (layout()) { if (!running) wake(); } }).observe(canvas);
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
