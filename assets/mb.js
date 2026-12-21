/* Moonbae storefront, 2026 redesign. Plain JavaScript, no libraries.
   Each feature looks for its own markup and does nothing when it is absent,
   so one file serves every page. Theme-editor events re-run the features of
   the section that changed. */
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var html = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var desktop = window.matchMedia('(min-width: 990px)');

  /* ---------- Overlays: one at a time, with a scrim and scroll lock ---------- */
  var openOverlay = null;
  function scrim() { return $('[data-mb-scrim]'); }
  function openLayer(el, opener) {
    if (!el) return;
    if (openOverlay && openOverlay !== el) closeLayer(openOverlay);
    el.classList.add('is-open');
    el.setAttribute('aria-hidden', 'false');
    if (opener) opener.setAttribute('aria-expanded', 'true');
    el._opener = opener || null;
    var s = scrim(); if (s) s.classList.add('is-on');
    html.classList.add('mb-lock');
    openOverlay = el;
    var focusable = el.querySelector('input, button, a[href]');
    if (focusable) setTimeout(function () { focusable.focus({ preventScroll: true }); }, 60);
  }
  function closeLayer(el) {
    if (!el) return;
    el.classList.remove('is-open');
    el.setAttribute('aria-hidden', 'true');
    if (el._opener) { el._opener.setAttribute('aria-expanded', 'false'); el._opener.focus({ preventScroll: true }); }
    if (openOverlay === el) openOverlay = null;
    if (!openOverlay) {
      var s = scrim(); if (s) s.classList.remove('is-on');
      html.classList.remove('mb-lock');
    }
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-mb-scrim]') && openOverlay) closeLayer(openOverlay);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openOverlay) closeLayer(openOverlay);
  });
  window.MB = window.MB || {};
  window.MB.openLayer = openLayer;
  window.MB.closeLayer = closeLayer;

  /* ---------- Announcement bar ---------- */
  function initAnnouncement(root) {
    $$('[data-mb-ann]', root).forEach(function (bar) {
      if (bar._timer) clearInterval(bar._timer);
      var msgs = $$('.mb-ann__msg', bar);
      if (msgs.length < 2) return;
      var i = 0;
      var every = parseInt(bar.getAttribute('data-interval'), 10) || 3500;
      bar._timer = setInterval(function () {
        msgs[i].classList.remove('is-active');
        i = (i + 1) % msgs.length;
        msgs[i].classList.add('is-active');
      }, every);
    });
  }

  /* ---------- Header: dropdowns, phone menu, search ---------- */
  function initHeader(root) {
    var header = $('[data-mb-header]', root);
    if (!header) return;

    $$('[data-mb-mega-item].has-mega', header).forEach(function (item) {
      var link = item.querySelector('.mb-nav__link');
      var openT, closeT;
      function open() {
        clearTimeout(closeT);
        openT = setTimeout(function () {
          $$('[data-mb-mega-item].is-open', header).forEach(function (o) { if (o !== item) { o.classList.remove('is-open'); o.querySelector('.mb-nav__link').setAttribute('aria-expanded', 'false'); } });
          item.classList.add('is-open');
          link.setAttribute('aria-expanded', 'true');
          header.classList.add('is-solid');
        }, 80);
      }
      function close() {
        clearTimeout(openT);
        closeT = setTimeout(function () {
          item.classList.remove('is-open');
          link.setAttribute('aria-expanded', 'false');
          if (!$('[data-mb-mega-item].is-open', header)) header.classList.remove('is-solid');
        }, 160);
      }
      item.addEventListener('mouseenter', open);
      item.addEventListener('mouseleave', close);
      item.addEventListener('focusin', open);
      item.addEventListener('focusout', function (e) { if (!item.contains(e.relatedTarget)) close(); });
    });

    var drawer = $('[data-mb-drawer]');
    $$('[data-mb-drawer-open]').forEach(function (btn) {
      btn.addEventListener('click', function () { openLayer(drawer, btn); });
    });
    $$('[data-mb-drawer-close]').forEach(function (btn) {
      btn.addEventListener('click', function () { closeLayer(drawer); });
    });

    var search = $('[data-mb-search]');
    $$('[data-mb-search-open]').forEach(function (a) {
      a.addEventListener('click', function (e) { if (!search) return; e.preventDefault(); openLayer(search, a); });
    });
    $$('[data-mb-search-close]').forEach(function (b) { b.addEventListener('click', function () { closeLayer(search); }); });
    initPredictiveSearch(search);
  }

  /* Product suggestions as you type (Shopify's predictive search). */
  function initPredictiveSearch(search) {
    if (!search) return;
    var input = $('[data-mb-search-input]', search);
    var out = $('[data-mb-search-results]', search);
    if (!input || !out || input._mb) return;
    input._mb = true;
    var t, ctrl;
    input.addEventListener('input', function () {
      clearTimeout(t);
      var q = input.value.trim();
      if (q.length < 2) { out.innerHTML = ''; return; }
      t = setTimeout(function () {
        if (ctrl) ctrl.abort();
        ctrl = 'AbortController' in window ? new AbortController() : null;
        var url = (window.MB.routes && window.MB.routes.predictive || '/search/suggest') + '?q=' + encodeURIComponent(q) + '&resources[type]=product&resources[limit]=8&section_id=mb-predictive';
        fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (r) { return r.text(); }).then(function (text) {
          var doc = new DOMParser().parseFromString(text, 'text/html');
          var res = doc.querySelector('[data-mb-predictive]');
          out.innerHTML = res ? res.innerHTML : '';
        }).catch(function () {});
      }, 180);
    });
  }

  /* ---------- Home: sections stack into one full-screen vertical slider ---------- */
  var stack = null;
  function initHome() {
    if (!document.body.classList.contains('mb-home')) return;
    var main = $('#MainContent');
    var footer = $('.mb-footer-section');
    if (!main) return;
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'mb-stack';
      stack.setAttribute('data-mb-stack', '');
      document.body.appendChild(stack);
    }
    var sections = $$('#MainContent > .shopify-section').concat(footer ? [footer] : []);
    // also pick up sections already moved on an earlier run
    $$('.mb-stack > .shopify-section').forEach(function (s) { if (sections.indexOf(s) === -1 && document.body.contains(s)) sections.push(s); });
    sections.forEach(function (s, i) {
      s.classList.add('mb-slide');
      s.style.zIndex = String(i + 1);
      if (!s.querySelector('[data-mb-panel]')) s.classList.add('is-scroll');
      stack.appendChild(s);
    });
    stack._slides = sections;
    buildPhaseNav();
    if (typeof stack._index !== 'number') stack._index = 0;
    goTo(Math.min(stack._index, sections.length - 1), true);
    if (!stack._wired) wireStack();
  }

  /* The six moons on the right: one per phase slide, drawn with that phase's
     lunar opening from the monogram. Click a moon to go to its phase. */
  function buildPhaseNav() {
    var old = $('[data-mb-phases]');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    stack._phaseNav = null;
    var items = [];
    stack._slides.forEach(function (s, i) {
      var panel = s.querySelector('[data-phase]');
      if (panel) items.push({ index: i, panel: panel });
    });
    if (!items.length) return;
    var nav = document.createElement('nav');
    nav.className = 'mb-phases';
    nav.setAttribute('data-mb-phases', '');
    nav.setAttribute('aria-label', 'The Phases of Self');
    items.forEach(function (it) {
      var n = it.panel.getAttribute('data-phase');
      var title = it.panel.getAttribute('data-phase-title') || '';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mb-phases__btn';
      btn.setAttribute('data-index', it.index);
      btn.setAttribute('aria-label', 'Phase ' + n + ': ' + title);
      var label = document.createElement('span');
      label.className = 'mb-phases__label';
      label.textContent = ('0' + n).slice(-2) + '\u2003' + title;
      var moon = document.createElement('span');
      moon.className = 'mb-phases__moon';
      var tpl = it.panel.querySelector('template[data-mb-phase-moon]');
      if (tpl) moon.innerHTML = tpl.innerHTML;
      btn.appendChild(label);
      btn.appendChild(moon);
      btn.addEventListener('click', function () { goTo(it.index); });
      nav.appendChild(btn);
    });
    document.body.appendChild(nav);
    stack._phaseNav = nav;
  }

  function goTo(n, instant) {
    if (!stack || !stack._slides || !stack._slides.length) return;
    var slides = stack._slides;
    n = Math.max(0, Math.min(slides.length - 1, n));
    stack._index = n;
    slides.forEach(function (s, i) {
      if (instant) s.style.transition = 'none';
      s.classList.toggle('is-active', i === n);
      s.classList.toggle('is-past', i < n);
      s.setAttribute('aria-hidden', i === n ? 'false' : 'true');
      if (i === n) s.removeAttribute('inert'); else s.setAttribute('inert', '');
    });
    if (instant) { void stack.offsetHeight; slides.forEach(function (s) { s.style.transition = ''; }); }
    var panel = slides[n].querySelector('[data-mb-panel]');
    document.body.setAttribute('data-tone', panel ? (panel.getAttribute('data-tone') || 'dark') : 'light');
    var top = $('[data-mb-totop]');
    // on phase slides the moon column is the way back up, so the button waits for the footer
    var onPhase = !!(stack._phaseNav && slides[n].querySelector('[data-phase]'));
    if (top) top.classList.toggle('is-on', n > 0 && !onPhase);
    if (stack._phaseNav) {
      stack._phaseNav.classList.toggle('is-hidden', !onPhase);
      $$('.mb-phases__btn', stack._phaseNav).forEach(function (b) {
        var on = +b.getAttribute('data-index') === n;
        b.classList.toggle('is-active', on);
        if (on) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      });
    }
    // play only the visible video
    slides.forEach(function (s, i) { $$('video', s).forEach(function (v) { if (i === n) { var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause(); }); });
  }

  function wireStack() {
    stack._wired = true;
    var locked = false;
    var LOCK_MS = reduceMotion ? 250 : 900;
    function step(dir) {
      if (locked) return;
      var next = stack._index + dir;
      if (next < 0 || next >= stack._slides.length) return;
      locked = true;
      goTo(next);
      setTimeout(function () { locked = false; }, LOCK_MS);
    }
    function canScrollInside(target, dir) {
      var el = target && target.closest ? target.closest('.mb-slide.is-scroll, [data-mb-scroll]') : null;
      if (!el) return false;
      if (dir > 0) return el.scrollTop + el.clientHeight < el.scrollHeight - 2;
      return el.scrollTop > 2;
    }
    /* One wheel gesture moves one slide. A trackpad or Magic Mouse keeps sending
       wheel events for a second or two after the finger lifts (momentum), so a
       gesture lasts until the events stop for GAP_MS; everything after its
       first step is ignored. Momentum deltas only shrink, so a fresh swipe that
       starts while the last one's momentum is still trailing off shows up as
       deltas growing several events in a row (or one sudden jump), and counts
       as a new gesture once the slide has finished moving. */
    var GAP_MS = 180;
    var acc = 0, lastWheel = 0, used = false, recent = [], rising = 0;
    window.addEventListener('wheel', function (e) {
      if (openOverlay) return;
      var dir = e.deltaY > 0 ? 1 : -1;
      if (canScrollInside(e.target, dir)) return;
      e.preventDefault();
      var now = Date.now();
      var dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? window.innerHeight : 1);
      var size = Math.abs(dy);
      if (now - lastWheel > GAP_MS) { used = false; acc = 0; recent = []; rising = 0; }
      lastWheel = now;
      var last = recent.length ? recent[recent.length - 1] : 0;
      rising = size > last * 1.1 + 1 ? rising + 1 : 0;
      if (used && !locked) {
        var avg = recent.length ? recent.reduce(function (a, b) { return a + b; }, 0) / recent.length : 0;
        if ((rising >= 3 && size > 15) || (recent.length >= 4 && size > 25 && size > avg * 2.5)) { used = false; acc = 0; }
      }
      recent.push(size);
      if (recent.length > 6) recent.shift();
      if (used) return;
      acc += dy;
      if (Math.abs(acc) >= 20) { step(acc > 0 ? 1 : -1); used = true; acc = 0; }
    }, { passive: false });

    var y0 = null, x0 = 0, t0 = 0;
    window.addEventListener('touchstart', function (e) { if (openOverlay) return; y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = Date.now(); }, { passive: true });
    window.addEventListener('touchmove', function (e) {
      if (y0 === null || openOverlay) return;
      var dy = y0 - e.touches[0].clientY, dx = x0 - e.touches[0].clientX;
      // a sideways swipe on a product row scrolls the row, not the page
      if (Math.abs(dx) > Math.abs(dy) && e.target.closest && e.target.closest('[data-mb-hscroll]')) return;
      if (!canScrollInside(e.target, dy > 0 ? 1 : -1)) e.preventDefault();
    }, { passive: false });
    window.addEventListener('touchend', function (e) {
      if (y0 === null || openOverlay) return;
      var dy = y0 - e.changedTouches[0].clientY, dx = x0 - e.changedTouches[0].clientX;
      var fast = Date.now() - t0 < 600;
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > (fast ? 40 : 90) && !canScrollInside(e.target, dy > 0 ? 1 : -1)) step(dy > 0 ? 1 : -1);
      y0 = null;
    });

    document.addEventListener('keydown', function (e) {
      if (openOverlay || /input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') { e.preventDefault(); goTo(0); }
      else if (e.key === 'End') { e.preventDefault(); goTo(stack._slides.length - 1); }
    });

    document.addEventListener('click', function (e) {
      var next = e.target.closest('[data-mb-next]');
      if (next) { e.preventDefault(); step(1); }
    });
  }

  /* ---------- Countdown ---------- */
  function initCountdowns(root) {
    $$('[data-mb-countdown]', root).forEach(function (el) {
      if (el._timer) clearInterval(el._timer);
      // "2026-12-31 23:59" is read as India time (+05:30)
      var raw = (el.getAttribute('data-mb-countdown') || '').trim().replace(' ', 'T');
      if (!/[zZ]|[+-]\d\d:?\d\d$/.test(raw)) raw += (raw.length <= 10 ? 'T23:59:59' : raw.length === 16 ? ':00' : '') + '+05:30';
      var end = Date.parse(raw);
      if (isNaN(end)) { el.hidden = true; return; }
      var units = { d: el.querySelector('[data-unit="d"]'), h: el.querySelector('[data-unit="h"]'), m: el.querySelector('[data-unit="m"]'), s: el.querySelector('[data-unit="s"]') };
      function pad(n) { return (n < 10 ? '0' : '') + n; }
      function tick() {
        var left = Math.max(0, end - Date.now());
        if (left === 0) { el.hidden = true; clearInterval(el._timer); return; }
        var s = Math.floor(left / 1000);
        units.d.textContent = pad(Math.floor(s / 86400));
        units.h.textContent = pad(Math.floor(s % 86400 / 3600));
        units.m.textContent = pad(Math.floor(s % 3600 / 60));
        units.s.textContent = pad(s % 60);
      }
      tick();
      el._timer = setInterval(tick, 1000);
    });
  }

  /* ---------- Footer: columns open on desktop, fold on phones ---------- */
  function initFooter(root) {
    var cols = $$('[data-mb-footer-col]', root);
    function apply() { cols.forEach(function (d) { d.open = desktop.matches; }); }
    apply();
    if (!initFooter._wired) {
      initFooter._wired = true;
      desktop.addEventListener('change', function () { initFooter(document); });
      document.addEventListener('click', function (e) {
        var sum = e.target.closest('[data-mb-footer-col] > summary');
        if (sum && desktop.matches) e.preventDefault();
      });
    }
  }

  /* ---------- Back to top ---------- */
  function initToTop() {
    var btn = $('[data-mb-totop]');
    if (!btn || btn._mb) return;
    btn._mb = true;
    btn.addEventListener('click', function () {
      if (stack) goTo(0); else window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    if (!document.body.classList.contains('mb-home')) {
      var onScroll = function () { btn.classList.toggle('is-on', window.scrollY > window.innerHeight * 0.8); };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
  }

  /* ---------- Counts in the header ---------- */
  var WL_KEY = 'mb-wishlist';
  function wishlist() { try { return JSON.parse(localStorage.getItem(WL_KEY) || '[]'); } catch (e) { return []; } }
  function setWishlist(list) { try { localStorage.setItem(WL_KEY, JSON.stringify(list)); } catch (e) {} renderCounts(); document.dispatchEvent(new CustomEvent('mb:wishlist', { detail: list })); }
  function renderCounts(cartCount) {
    $$('[data-mb-wishlist-count]').forEach(function (el) { el.textContent = wishlist().length; });
    if (typeof cartCount === 'number') $$('[data-mb-cart-count]').forEach(function (el) { el.textContent = cartCount; });
  }
  window.MB.wishlist = wishlist;
  window.MB.setWishlist = setWishlist;
  window.MB.renderCounts = renderCounts;

  /* ---------- Cart helpers ---------- */
  function cartUrl(path) { return (window.MB.routes && window.MB.routes.root || '/').replace(/\/$/, '') + path; }
  function addToCart(id, qty) {
    return fetch(cartUrl('/cart/add.js'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ items: [{ id: id, quantity: qty || 1 }] })
    }).then(function (r) { return r.json().then(function (j) { return r.ok ? j : Promise.reject(j); }); })
      .then(function (added) {
        return fetch(cartUrl('/cart.js')).then(function (r) { return r.json(); }).then(function (cart) {
          renderCounts(cart.item_count);
          document.dispatchEvent(new CustomEvent('mb:cart-added', { detail: { added: added, cart: cart } }));
          return cart;
        });
      });
  }
  window.MB.addToCart = addToCart;

  /* ---------- Collection: grid size, sort, filters, load more ---------- */
  function initCollection(root) {
    $$('[data-mb-coll]', root).forEach(function (coll) {
      if (coll._mb) return;
      coll._mb = true;
      var list = $('[data-mb-grid-list]', coll);
      var btns = $$('[data-mb-grid]', coll);
      function setMode(m) {
        if (list) list.classList.toggle('is-large', m === 'large');
        btns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-mb-grid') === m ? 'true' : 'false'); });
        try { localStorage.setItem('mb-grid', m); } catch (e) {}
      }
      var saved = 'dense';
      try { saved = localStorage.getItem('mb-grid') || 'dense'; } catch (e) {}
      setMode(saved);
      btns.forEach(function (b) { b.addEventListener('click', function () { setMode(b.getAttribute('data-mb-grid')); }); });

      var sort = $('[data-mb-sort]', coll);
      if (sort) sort.addEventListener('change', function () {
        var u = new URL(window.location.href);
        u.searchParams.set('sort_by', sort.value);
        u.searchParams.delete('page');
        window.location.href = u.toString();
      });

      var drawer = $('[data-mb-filter]', coll);
      $$('[data-mb-filter-open]', coll).forEach(function (b) { b.addEventListener('click', function () { openLayer(drawer, b); }); });
      $$('[data-mb-filter-close]', coll).forEach(function (b) { b.addEventListener('click', function () { closeLayer(drawer); }); });
      if (drawer && drawer.parentNode !== document.body) document.body.appendChild(drawer);

      coll.addEventListener('click', function (e) {
        var more = e.target.closest('[data-mb-load-more]');
        if (!more) return;
        e.preventDefault();
        if (more._busy) return;
        more._busy = true;
        var label = more.textContent;
        more.textContent = 'Loading…';
        fetch(more.href).then(function (r) { return r.text(); }).then(function (text) {
          var doc = new DOMParser().parseFromString(text, 'text/html');
          $$('[data-mb-grid-list] > .mb-grid__item', doc).forEach(function (li) { list.appendChild(li); });
          var next = $('[data-mb-load-more]', doc);
          if (next) { more.href = next.href; more.textContent = label; more._busy = false; }
          else more.parentNode.remove();
          syncWish();
        }).catch(function () { more.textContent = label; more._busy = false; });
      });
    });
  }

  /* ---------- Wishlist (kept in this browser) ---------- */
  function syncWish() {
    var list = wishlist();
    $$('[data-mb-wish]').forEach(function (b) {
      var on = list.indexOf(b.getAttribute('data-mb-wish')) > -1;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  window.MB.syncWish = syncWish;
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-mb-wish]');
    if (!b) return;
    e.preventDefault();
    var h = b.getAttribute('data-mb-wish');
    var list = wishlist();
    var i = list.indexOf(h);
    if (i > -1) list.splice(i, 1); else list.unshift(h);
    setWishlist(list);
    syncWish();
  });

  /* ---------- Cards: quick add by size from the bag icon ---------- */
  document.addEventListener('click', function (e) {
    var open = e.target.closest('[data-mb-quick-open]');
    if (open) {
      e.preventDefault();
      var card = open.closest('[data-mb-card]');
      var panel = card && $('[data-mb-quick]', card);
      if (!panel) return;
      var show = panel.hidden;
      $$('[data-mb-quick]').forEach(function (p) { p.hidden = true; });
      $$('[data-mb-quick-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
      panel.hidden = !show;
      open.setAttribute('aria-expanded', show ? 'true' : 'false');
      return;
    }
    var add = e.target.closest('[data-mb-quick-add]');
    if (add) {
      e.preventDefault();
      if (add.disabled) return;
      var label = add.textContent;
      add.disabled = true;
      addToCart(parseInt(add.getAttribute('data-mb-quick-add'), 10), 1).then(function () {
        add.classList.add('is-done');
        add.textContent = '✓';
        setTimeout(function () {
          add.classList.remove('is-done'); add.textContent = label; add.disabled = false;
          var p = add.closest('[data-mb-quick]'); if (p) p.hidden = true;
        }, 1200);
      }).catch(function (err) {
        add.disabled = false;
        add.textContent = label;
        alert((err && (err.description || err.message)) || 'Could not add this size.');
      });
      return;
    }
    if (!e.target.closest('[data-mb-quick]')) {
      $$('[data-mb-quick]').forEach(function (p) { p.hidden = true; });
    }
  });

  /* ---------- Buy now (cards and product page) ----------
     Razorpay Magic Checkout listens on document in the capture phase and stops
     the click there, so this runs only without it: add the size and go to
     Shopify's checkout. Card Buy now first swaps itself for the sizes. */
  document.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-card-buy-open]');
    if (opener) {
      e.preventDefault();
      $$('[data-card-buy].is-open').forEach(function (w) {
        w.classList.remove('is-open');
        w.querySelector('[data-card-buy-sizes]').hidden = true;
        var o = w.querySelector('[data-card-buy-open]'); o.hidden = false; o.setAttribute('aria-expanded', 'false');
      });
      var wrap = opener.closest('[data-card-buy]');
      wrap.classList.add('is-open');
      opener.hidden = true;
      opener.setAttribute('aria-expanded', 'true');
      var sizes = wrap.querySelector('[data-card-buy-sizes]');
      sizes.hidden = false;
      var first = sizes.querySelector('button:not([disabled])');
      if (first) first.focus({ preventScroll: true });
      return;
    }
    var btn = e.target.closest('[data-buy-now]');
    if (!btn || btn.disabled) return;
    e.preventDefault();
    var form = btn.closest('form');
    var idInput = form && form.querySelector('input[name="id"]');
    var id = parseInt(idInput && idInput.value, 10);
    if (!id) return;
    var label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Going to checkout…';
    fetch(cartUrl('/cart/add.js'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ items: [{ id: id, quantity: 1 }] })
    }).then(function (r) { return r.ok ? r.json() : r.json().then(function (j) { return Promise.reject(j); }); })
      .then(function () { window.location.href = cartUrl('/checkout'); })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = (err && err.description) || 'Could not add this size. Try again';
        setTimeout(function () { btn.textContent = label; }, 3500);
      });
  });

  /* ---------- Money ---------- */
  function money(cents) {
    var fmt = window.MB.moneyFormat || 'Rs. {{amount}}';
    var n = (cents || 0) / 100;
    var with2 = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    var with0 = Math.round(n).toLocaleString('en-US');
    return fmt.replace(/\{\{\s*amount_no_decimals\s*\}\}/, with0)
      .replace(/\{\{\s*amount_with_comma_separator\s*\}\}/, with2.replace(/,/g, '#').replace('.', ',').replace(/#/g, '.'))
      .replace(/\{\{\s*amount\s*\}\}/, with2)
      .replace(/<[^>]*>/g, '');
  }
  window.MB.money = money;

  /* ---------- Cart drawer ---------- */
  function cartDrawer() { return $('[data-mb-cart]'); }
  function refreshCart() {
    return fetch(cartUrl('/?sections=mb-cart-drawer')).then(function (r) { return r.json(); }).then(function (data) {
      var doc = new DOMParser().parseFromString(data['mb-cart-drawer'], 'text/html');
      var fresh = $('[data-mb-cart-inner]', doc);
      var cur = $('[data-mb-cart-inner]');
      if (fresh && cur) cur.innerHTML = fresh.innerHTML;
      var c = $('[data-mb-cart] [data-mb-cart-count]', doc);
      if (c) renderCounts(parseInt(c.textContent, 10) || 0);
    });
  }
  window.MB.refreshCart = refreshCart;
  document.addEventListener('click', function (e) {
    var open = e.target.closest('[data-mb-cart-open]');
    if (open && cartDrawer()) { e.preventDefault(); openLayer(cartDrawer(), open); refreshCart(); return; }
    if (e.target.closest('[data-mb-cart-close]')) { closeLayer(cartDrawer()); return; }
    var q = e.target.closest('[data-mb-qty]');
    if (q) {
      var line = q.closest('[data-key]');
      if (!line) return;
      line.style.opacity = '.45';
      fetch(cartUrl('/cart/change.js'), {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ id: line.getAttribute('data-key'), quantity: parseInt(q.getAttribute('data-mb-qty'), 10) })
      }).then(function (r) { return r.json(); }).then(function (cart) { renderCounts(cart.item_count); return refreshCart(); })
        .catch(function () { line.style.opacity = ''; });
    }
  });
  document.addEventListener('mb:cart-added', function () {
    refreshCart().then(function () { if (cartDrawer()) openLayer(cartDrawer()); });
  });

  /* ---------- Wishlist drawer ---------- */
  function renderWishlist() {
    var body = $('[data-mb-wishlist-body]');
    if (!body) return;
    var list = wishlist();
    if (!list.length) {
      body.innerHTML = '<p class="mb-wish__empty">Your wishlist is empty. Tap the bookmark on any product to save it here. It\'s kept in this browser.</p>';
      return;
    }
    body.innerHTML = '<p class="mb-wish__empty">Loading…</p>';
    Promise.all(list.map(function (h) {
      return fetch(cartUrl('/products/' + encodeURIComponent(h) + '.js')).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (products) {
      var items = products.filter(Boolean).map(function (p) {
        var img = p.featured_image ? p.featured_image.replace(/(\.[a-z]+)(\?|$)/i, '_240x$1$2') : '';
        return '<li class="mb-wl"><a class="mb-wl__img" href="' + p.url + '">' + (img ? '<img src="' + img + '" alt="" loading="lazy">' : '') + '</a>' +
          '<div class="mb-wl__info"><a class="mb-wl__title" href="' + p.url + '">' + p.title.replace(/</g, '&lt;') + '</a>' +
          '<p class="mb-wl__price">' + (p.compare_at_price > p.price ? '<s>' + money(p.compare_at_price) + '</s> ' : '') + money(p.price) + '</p>' +
          '<div class="mb-wl__row"><a class="mb-link-line" href="' + p.url + '">' + (p.available ? 'Choose size' : 'Sold out') + '</a>' +
          '<button type="button" class="mb-line__remove" data-mb-wish="' + p.handle + '">Remove</button></div></div></li>';
      });
      body.innerHTML = items.length ? '<ul role="list" class="mb-wl__list">' + items.join('') + '</ul>' : '<p class="mb-wish__empty">These products are no longer available.</p>';
    });
  }
  document.addEventListener('click', function (e) {
    var open = e.target.closest('[data-mb-wishlist-open]');
    var drawer = $('[data-mb-wishlist]');
    if (open && drawer) { e.preventDefault(); openLayer(drawer, open); renderWishlist(); return; }
    if (e.target.closest('[data-mb-wishlist-close]')) closeLayer(drawer);
  });
  document.addEventListener('mb:wishlist', function () {
    var drawer = $('[data-mb-wishlist]');
    if (drawer && drawer.classList.contains('is-open')) renderWishlist();
  });

  /* ---------- Product page ---------- */
  function initProduct(root) {
    $$('[data-mb-product]', root).forEach(function (pp) {
      if (pp._mb) return;
      pp._mb = true;
      var variants = [];
      try { variants = JSON.parse($('[data-mb-variants]', pp).textContent); } catch (e) {}
      var form = $('[data-mb-pform]', pp);
      var idInput = $('[data-mb-variant-id]', pp);
      var addBtn = $('[data-mb-add]', pp);
      var addLabel = $('[data-mb-add-label]', pp);
      var buyBtn = $('[data-buy-now]', pp);
      var stock = $('[data-mb-stock]', pp);
      var priceEl = $('[data-mb-price]', pp);
      var errEl = $('[data-mb-pform-error]', pp);
      var lowAt = parseInt(pp.getAttribute('data-low-at'), 10) || 0;
      var addText = addLabel ? addLabel.textContent : 'Add to bag';
      var soldText = 'Sold out';

      function chosen() { return $$('[data-mb-opt]', pp).map(function (fs) { var r = fs.querySelector('input:checked'); return r ? r.value : null; }); }
      function update() {
        var opts = chosen();
        $$('[data-mb-opt]', pp).forEach(function (fs, i) { var c = fs.querySelector('[data-mb-opt-chosen]'); if (c) c.textContent = opts[i] || ''; });
        var v = variants.filter(function (x) { return x.options.every(function (o, i) { return opts[i] === undefined || opts[i] === null || o === opts[i]; }); })[0];
        if (!v) return;
        idInput.value = v.id;
        if (addBtn) addBtn.disabled = !v.available;
        if (addLabel) addLabel.textContent = v.available ? addText : soldText;
        if (buyBtn) buyBtn.disabled = !v.available;
        if (priceEl) {
          var off = v.compare > v.price ? Math.round((v.compare - v.price) * 100 / v.compare) : 0;
          priceEl.innerHTML = '<span class="price-group' + (off ? ' is-on-sale' : '') + '">' +
            (off ? '<s class="price-was">' + money(v.compare) + '</s>' : '') +
            '<span class="price-now">' + money(v.price) + '</span>' + (off ? '<span class="price-off">' + off + '% off</span>' : '') + '</span>';
        }
        if (stock) {
          var low = lowAt > 0 && v.available && v.qty > 0 && v.qty <= lowAt;
          stock.hidden = !low;
          stock.textContent = low ? 'Only ' + v.qty + ' left' + (variants.length > 1 ? ' in ' + v.title : '') : '';
        }
        if (v.media) {
          var fig = $('[data-media-id="' + v.media + '"]', pp);
          if (fig) {
            var track = $('[data-mb-gallery-track]', pp);
            if (track && track.scrollWidth > track.clientWidth) track.scrollTo({ left: fig.offsetLeft, behavior: 'smooth' });
          }
        }
        if (history.replaceState) { var u = new URL(window.location.href); u.searchParams.set('variant', v.id); history.replaceState(null, '', u.toString()); }
      }
      $$('[data-mb-opt] input', pp).forEach(function (r) { r.addEventListener('change', update); });

      if (form) form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!addBtn || addBtn.disabled) return;
        addBtn.disabled = true;
        if (addLabel) addLabel.textContent = 'Adding…';
        if (errEl) errEl.hidden = true;
        addToCart(parseInt(idInput.value, 10), 1).then(function () {
          addBtn.disabled = false;
          if (addLabel) addLabel.textContent = addText;
        }).catch(function (err) {
          addBtn.disabled = false;
          if (addLabel) addLabel.textContent = addText;
          if (errEl) { errEl.hidden = false; errEl.textContent = (err && (err.description || err.message)) || 'Could not add this to the bag.'; }
        });
      });

      // gallery counter
      var now = $('[data-mb-gallery-now]', pp);
      var items = $$('.mb-gallery__item', pp);
      if (now && items.length > 1 && 'IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (en) {
            if (en.isIntersecting && en.intersectionRatio >= 0.55) {
              var i = parseInt(en.target.getAttribute('data-index'), 10) || 1;
              now.textContent = (i < 10 ? '0' : '') + i;
            }
          });
        }, { threshold: [0.55] });
        items.forEach(function (it) { io.observe(it); });
      }

      // size guide
      var chart = $('[data-mb-chart]', pp);
      $$('[data-mb-chart-open]', pp).forEach(function (b) { b.addEventListener('click', function () { if (chart && chart.showModal) chart.showModal(); }); });
      if (chart) {
        $$('[data-mb-chart-close]', chart).forEach(function (b) { b.addEventListener('click', function () { chart.close(); }); });
        chart.addEventListener('click', function (e) { if (e.target === chart) chart.close(); });
      }
    });
  }

  /* ---------- Start ---------- */
  function init(root) {
    initProduct(root || document);
    root = root || document;
    initAnnouncement(root);
    initHeader(root);
    initCountdowns(root);
    initFooter(root);
    initCollection(root);
    syncWish();
  }
  function boot() {
    init(document);
    initHome();
    initToTop();
    renderCounts();
    document.dispatchEvent(new CustomEvent('mb:ready'));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

  /* Theme editor: re-run a section's features after it re-renders, and bring
     the selected home panel into view. */
  document.addEventListener('shopify:section:load', function (e) { init(e.target); if (stack) initHome(); });
  document.addEventListener('shopify:section:unload', function () { if (stack) setTimeout(initHome, 0); });
  document.addEventListener('shopify:section:reorder', function () { if (stack) initHome(); });
  document.addEventListener('shopify:section:select', function (e) {
    if (!stack || !stack._slides) return;
    var i = stack._slides.indexOf(e.target);
    if (i > -1) goTo(i);
  });
  document.addEventListener('shopify:block:select', function (e) {
    var item = e.target.closest && e.target.closest('[data-mb-mega-item].has-mega');
    if (item) item.classList.add('is-open');
  });
  document.addEventListener('shopify:block:deselect', function (e) {
    var item = e.target.closest && e.target.closest('[data-mb-mega-item]');
    if (item) item.classList.remove('is-open');
  });
})();
