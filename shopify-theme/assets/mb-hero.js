/* Home hero backgrounds (sections/mb-panel-mono.liquid).
   - Cross-fades between the backgrounds every data-interval seconds while the
     slide is on screen; visitors can pick one, or pause all ambient motion.
   - Announces the background that is showing ('mb:environment', detail.env)
     so the 3D chrome (assets/mb-mono3d.js) reflects it.
   - On a mouse or trackpad the backgrounds shift a little against the
     pointer, so the mark floats in front of them.
   - In the theme editor, selecting a Background block shows it. */
if (!customElements.get('mb-hero-environment')) {
  customElements.define('mb-hero-environment', class extends HTMLElement {
    connectedCallback() {
      if (this.abort) return;
      this.abort = new AbortController();
      const signal = this.abort.signal;
      this.scenes = [...this.querySelectorAll('[data-hero-scene]')];
      this.buttons = [...this.querySelectorAll('[data-hero-select]')];
      this.pause = this.querySelector('[data-hero-pause]');
      this.panel = this.closest('.mb-panel') || this;
      this.wrap = this.closest('.shopify-section');
      this.motion = matchMedia('(prefers-reduced-motion: reduce)');
      this.seconds = Number(this.dataset.interval) || 0;
      this.index = Math.max(0, this.scenes.findIndex((s) => s.classList.contains('is-active')));
      this.paused = false;
      this.onScreen = false;

      this.buttons.forEach((button) => button.addEventListener('click', () => {
        this.chosen = true;   // a visitor's pick stays; the drift carries on
        this.select(Number(button.dataset.heroSelect));
        this.schedule();
      }, { signal }));
      this.pause?.addEventListener('click', () => { this.paused = !this.paused; this.schedule(); }, { signal });
      // The page's slide shortcuts must not take Space from these buttons.
      this.addEventListener('keydown', (e) => {
        if (e.key === ' ' && e.target.closest('button')) e.stopPropagation();
      }, { signal });
      this.addEventListener('focusin', () => this.schedule(), { signal });
      this.addEventListener('focusout', () => queueMicrotask(() => this.schedule()), { signal });
      document.addEventListener('visibilitychange', () => this.schedule(), { signal });
      this.motion.addEventListener('change', () => this.schedule(), { signal });
      document.addEventListener('shopify:block:select', (e) => {
        const i = this.scenes.findIndex((s) => s.contains(e.target) || s === e.target);
        if (i < 0) return;
        this.editing = true; this.select(i); this.schedule();
      }, { signal });
      document.addEventListener('shopify:block:deselect', () => { this.editing = false; this.schedule(); }, { signal });

      this.observer = new IntersectionObserver(([entry]) => { this.onScreen = entry.isIntersecting; this.schedule(); });
      this.observer.observe(this);
      if (this.wrap) {
        this.slideObserver = new MutationObserver(() => this.schedule());
        this.slideObserver.observe(this.wrap, { attributes: true, attributeFilter: ['class'] });
      }
      this.parallax(signal);
      this.schedule();
      this.announce();
    }

    select(index) {
      if (!this.scenes[index] || index === this.index) return;
      this.index = index;
      this.scenes.forEach((scene, i) => scene.classList.toggle('is-active', i === index));
      this.buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
      this.announce();
    }

    announce() {
      const env = this.scenes[this.index]?.dataset.env;
      if (env) this.dispatchEvent(new CustomEvent('mb:environment', { bubbles: true, detail: { env } }));
    }

    schedule() {
      clearTimeout(this.timer);
      const still = this.motion.matches;
      if (this.pause) {
        this.pause.hidden = still;
        this.pause.textContent = this.paused ? 'Play' : 'Pause';
        this.pause.setAttribute('aria-label', this.paused ? 'Play background motion' : 'Pause background motion');
      }
      this.panel.classList.toggle('is-still', this.paused || still);
      const active = !this.wrap?.classList.contains('mb-slide') || this.wrap.classList.contains('is-active');
      if (still || this.paused || this.chosen || this.editing || this.seconds <= 0 || this.scenes.length < 2) return;
      if (!this.onScreen || document.hidden || !active || this.contains(document.activeElement)) return;
      this.timer = setTimeout(() => {
        this.select((this.index + 1) % this.scenes.length);
        this.schedule();
      }, this.seconds * 1000);
    }

    // Pointer parallax: eases toward the pointer, stops drawing once settled.
    parallax(signal) {
      if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
      let tx = 0, ty = 0, x = 0, y = 0, raf = 0;
      const step = () => {
        x += (tx - x) * 0.08; y += (ty - y) * 0.08;
        this.style.setProperty('--mb-px', x.toFixed(4));
        this.style.setProperty('--mb-py', y.toFixed(4));
        raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.002 ? requestAnimationFrame(step) : 0;
      };
      const aim = (nx, ny) => {
        if (this.motion.matches) { nx = 0; ny = 0; }
        tx = nx; ty = ny;
        if (!raf) raf = requestAnimationFrame(step);
      };
      this.panel.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const r = this.panel.getBoundingClientRect();
        aim(((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1);
      }, { signal, passive: true });
      this.panel.addEventListener('pointerleave', () => aim(0, 0), { signal });
      signal.addEventListener('abort', () => cancelAnimationFrame(raf));
    }

    disconnectedCallback() {
      clearTimeout(this.timer);
      this.abort?.abort();
      this.abort = null;
      this.observer?.disconnect();
      this.slideObserver?.disconnect();
    }
  });
}
