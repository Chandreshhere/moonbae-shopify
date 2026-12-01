/* The 3D chrome monogram: the home hero and the monogram page.
   Built in the browser from the traced outline (moonbae-mono-outline.svg):
   extruded with a bevelled edge, mirror chrome lit by a horizon studio, or in
   the home hero by the background that is showing (see the end of start()).
   The flat SVG stays on screen until the first 3D frame is drawn, and stays
   for good if WebGL or the 3D engine is unavailable.

   Drag in any direction to turn it (on phones, sideways; up and down still
   scrolls the page). Let go and it coasts, then eases back upright into a slow
   turn. It only renders while on screen and while the tab is visible. */
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.169.0';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function start(box) {
  if (box.dataset.mbMono3dState) return;
  box.dataset.mbMono3dState = 'loading';
  const canvas = box.querySelector('canvas');
  const svgUrl = box.getAttribute('data-svg');
  if (!canvas || !svgUrl) return;

  let THREE, SVGLoader, BGU, svgText;
  try {
    [THREE, { SVGLoader }, BGU, svgText] = await Promise.all([
      import(`${THREE_URL}/+esm`),
      import(`${THREE_URL}/examples/jsm/loaders/SVGLoader.js/+esm`),
      import(`${THREE_URL}/examples/jsm/utils/BufferGeometryUtils.js/+esm`),
      fetch(svgUrl).then((r) => r.text())
    ]);
  } catch (e) { box.dataset.mbMono3dState = 'failed'; return; }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch (e) { box.dataset.mbMono3dState = 'failed'; return; }
  const deg = THREE.MathUtils.degToRad;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  // Mirror chrome is only as good as what it reflects. The studio here is the
  // classic chrome set-up: bright sky over a near-black floor with a crisp
  // horizon, which draws the black-and-white bands across the faces, plus two
  // thin strip lights that catch the bevelled edges.
  const studio = new THREE.Scene();
  studio.add(new THREE.Mesh(new THREE.SphereGeometry(20, 64, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float y = vP.y;
        vec3 ground = mix(vec3(0.045), vec3(0.006), clamp(-y * 2.5, 0.0, 1.0));
        vec3 sky = mix(vec3(1.15), vec3(0.22), smoothstep(0.02, 0.85, y));
        gl_FragColor = vec4(mix(ground, sky, smoothstep(-0.015, 0.015, y)), 1.0);
      }`
  })));
  const strip = (to, w, h, x, y, z, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); to.add(m);
  };
  const strips = (to, k) => {
    strip(to, 0.5, 9, -6, 1, 3, 2.4 * k);   // left edge light
    strip(to, 0.4, 9, 6, 0.5, -2, 1.8 * k); // right rim
    strip(to, 8, 0.35, 0, 6, -1, 1.4 * k);  // thin overhead line
  };
  strips(studio, 1);
  const studioEnv = pmrem.fromScene(studio, 0.02).texture;
  scene.environment = studioEnv;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, 4.6);

  // geometry: caps and sides extruded separately so the sides get creased normals
  const part = (g, group) => {
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(g.attributes.position.array.slice(group.start * 3, (group.start + group.count) * 3), 3));
    return out;
  };
  const svg = new SVGLoader().parse(svgText);
  const caps = [], sides = [];
  for (const path of svg.paths) for (const shape of SVGLoader.createShapes(path)) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 170, curveSegments: 10, bevelEnabled: true, bevelThickness: 30, bevelSize: 16, bevelOffset: -2, bevelSegments: 6 });
    caps.push(part(g, g.groups[0])); sides.push(part(g, g.groups[1])); g.dispose();
  }
  let capG = BGU.mergeGeometries(caps), sideG = BGU.mergeGeometries(sides);
  const bb = new THREE.Box3().setFromBufferAttribute(sideG.attributes.position);
  const size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
  const sc = 2 / Math.max(size.x, size.y);
  for (const g of [capG, sideG]) {
    g.translate(-ctr.x, -ctr.y, -ctr.z); g.scale(sc, -sc, sc);
    const a = g.attributes.position;   // the y flip mirrors the triangles: swap two corners to face them out again
    for (let i = 0; i < a.count; i += 3) for (let k = 0; k < 3; k++) { const t = a.getComponent(i + 1, k); a.setComponent(i + 1, k, a.getComponent(i + 2, k)); a.setComponent(i + 2, k, t); }
  }
  capG.computeVertexNormals();
  sideG = BGU.toCreasedNormals(sideG, deg(40));
  const mono = new THREE.Mesh(
    BGU.mergeGeometries([BGU.mergeVertices(capG, 1e-6), BGU.mergeVertices(sideG, 1e-6)]),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 })
  );
  scene.add(mono);

  const resize = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    // Resizing clears the canvas even when reduced motion has stopped the loop.
    requestAnimationFrame(wake);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  // trackball: drag turns about the axis at right angles to the drag
  const AUTO = reduceMotion ? 0 : deg(30);
  const TILT = deg(-8);
  const baseQ = (yaw) => new THREE.Quaternion().setFromEuler(new THREE.Euler(TILT, yaw, 0, 'XYZ'));
  const q = baseQ(0), omega = new THREE.Vector3(), qd = new THREE.Quaternion(), axis = new THREE.Vector3();
  let autoYaw = 0, settling = true, dragging = false, lastX = 0, lastY = 0, lastT = 0;
  const turnBy = (ax, ay, angle) => {
    axis.set(ax, ay, 0);
    if (axis.lengthSq() < 1e-12 || !angle) return;
    qd.setFromAxisAngle(axis.normalize(), angle);
    q.premultiply(qd).normalize();
  };
  const tiltInv = new THREE.Quaternion().setFromEuler(new THREE.Euler(TILT, 0, 0)).invert();
  const eu = new THREE.Euler();
  const yawOf = (qq) => { eu.setFromQuaternion(tiltInv.clone().multiply(qq), 'YXZ'); return eu.y; };

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; settling = false; box.classList.add('is-dragging', 'is-touched');
    canvas.setPointerCapture(e.pointerId);
    lastX = e.clientX; lastY = e.clientY; lastT = performance.now(); omega.set(0, 0, 0);
    wake();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const now = performance.now(), dt = Math.max(1, now - lastT) / 1000;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    const ang = Math.hypot(dx, dy) * (Math.PI / Math.max(240, canvas.clientWidth)) * 1.4;
    turnBy(dy, dx, ang);
    const w = new THREE.Vector3(dy, dx, 0);
    if (w.lengthSq() > 0) w.normalize().multiplyScalar(ang / dt);
    omega.lerp(w, 0.45);
    lastX = e.clientX; lastY = e.clientY; lastT = now;
  });
  const endDrag = () => {
    if (!dragging) return;
    dragging = false; box.classList.remove('is-dragging');
    if (performance.now() - lastT > 90) omega.set(0, 0, 0);
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('keydown', (e) => {
    const kick = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (kick) { e.preventDefault(); e.stopPropagation(); settling = false; omega.x += kick[0] * 3; omega.y += kick[1] * 3; wake(); }
  });

  // render only while on screen and the tab is visible; at most 60 fps
  let onScreen = true, running = false, prev = 0, first = true, hold = false;
  const wrap = box.closest('.shopify-section');   // becomes a slide on the home page
  const visible = () => !hold && onScreen && !document.hidden && (!wrap || !wrap.classList.contains('mb-slide') || wrap.classList.contains('is-active'));
  function tick(now) {
    if (!visible()) { running = false; return; }
    if (now - prev < 1000 / 61) { requestAnimationFrame(tick); return; }
    const dt = Math.min(0.05, (now - prev) / 1000 || 0.016); prev = now;
    if (!dragging) {
      const speed = omega.length();
      if (!settling) {
        if (speed > 0.15) { turnBy(omega.x, omega.y, speed * dt); omega.multiplyScalar(Math.exp(-dt * 1.3)); }
        else { settling = true; autoYaw = yawOf(q); omega.set(0, 0, 0); }
      }
      if (settling) { autoYaw += AUTO * dt; q.slerp(baseQ(autoYaw), 1 - Math.exp(-dt * 1.7)); }
    }
    mono.quaternion.copy(q);
    renderer.render(scene, camera);
    if (first) { first = false; box.classList.add('is-3d'); box.dataset.mbMono3dState = 'ready'; }
    // with reduced motion there is no slow turn: stop drawing once it is at rest
    if (reduceMotion && settling && !dragging && q.angleTo(baseQ(autoYaw)) < 1e-3) { running = false; return; }
    requestAnimationFrame(tick);
  }
  function wake() { if (!running && visible()) { running = true; prev = performance.now(); requestAnimationFrame(tick); } }
  new IntersectionObserver((entries) => { onScreen = entries[0].isIntersecting; wake(); }).observe(box);
  document.addEventListener('visibilitychange', wake);
  if (wrap) new MutationObserver(wake).observe(wrap, { attributes: true, attributeFilter: ['class'] });

  // In the home hero the chrome reflects the background that is showing, the
  // way the meadow scene lit it with its own sky. The picture is wrapped round
  // the mark: as seen behind it, and mirrored on the viewer's side, so the
  // flat faces catch its central light and the edges pick up clouds and moons.
  const hero = box.closest('.mb-panel')?.querySelector('mb-hero-environment');
  if (hero) {
    const envs = new Map();
    let want = '', swap = 0, applied = false;
    hold = true;   // the flat mark stays until the scene's own light is ready (or 2.5 s)
    const release = () => { if (hold) { hold = false; wake(); } };
    setTimeout(release, 2500);
    const build = (src) => new THREE.TextureLoader().loadAsync(src).then((tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      const set = new THREE.Scene();
      const geo = new THREE.SphereGeometry(20, 64, 32);
      const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false, uniforms: { map: { value: tex } },
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // a dim horizon studio, tinted with the picture's overall colour, keeps
        // the bright-and-dark banding that makes chrome read as chrome; the
        // picture itself lies on top of it
        fragmentShader: `uniform sampler2D map; varying vec3 vP;
          void main(){
            vec3 d = normalize(vP);
            vec2 uv = vec2(0.5 + atan(d.x, abs(d.z) + 1e-4) / 3.14159265, 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265);
            vec3 img = texture2D(map, uv).rgb;
            vec3 tint = texture2D(map, vec2(0.5), 12.0).rgb;
            tint = mix(vec3(1.0), tint / max(max(tint.r, max(tint.g, tint.b)), 1e-3), 0.6);
            vec3 ground = mix(vec3(0.03), vec3(0.004), clamp(-d.y * 2.5, 0.0, 1.0));
            vec3 sky = mix(vec3(0.46), vec3(0.08), smoothstep(0.02, 0.85, d.y));
            vec3 studio = mix(ground, sky, smoothstep(-0.02, 0.02, d.y)) * tint;
            gl_FragColor = vec4(studio + img * mix(2.6, 1.8, smoothstep(-0.3, 0.5, d.z)), 1.0);
          }`
      });
      set.add(new THREE.Mesh(geo, mat));
      strips(set, 0.55);
      const rt = pmrem.fromScene(set, 0.015);
      tex.dispose(); geo.dispose(); mat.dispose();
      return rt.texture;
    }).catch(() => null);
    const use = (src) => {
      if (!src || src === want) return;
      want = src;
      if (!envs.has(src)) envs.set(src, build(src));
      envs.get(src).then((t) => {
        if (want !== src) return;
        clearTimeout(swap);
        // later changes land halfway through the background cross-fade
        swap = setTimeout(() => { scene.environment = t || studioEnv; release(); wake(); }, applied ? 500 : 0);
        applied = true;
      });
    };
    hero.addEventListener('mb:environment', (e) => use(e.detail && e.detail.env));
    use(hero.querySelector('[data-hero-scene].is-active')?.dataset.env);
  }
  wake();
}

function init(root) {
  (root || document).querySelectorAll('[data-mb-mono3d]').forEach((box) => {
    // wait until the mark is near the screen before loading the engine
    const io = new IntersectionObserver((entries, obs) => {
      if (entries.some((e) => e.isIntersecting)) { obs.disconnect(); start(box); }
    }, { rootMargin: '200px' });
    io.observe(box);
  });
}
init();
document.addEventListener('shopify:section:load', (e) => init(e.target));
