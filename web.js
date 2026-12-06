// The homepage web: a slowly turning 3D constellation drawn on a canvas.
// Nodes and their copy come from the <article> elements in #web-data, so the words live in index.html.
// Clicking a node turns the web to bring it to the front and shows its story in #web-panel.
(function () {
  const stage = document.getElementById('web-stage');
  const canvas = document.getElementById('web');
  const panel = document.getElementById('web-panel');
  const data = document.getElementById('web-data');
  if (!stage || !canvas || !panel || !data || !canvas.getContext) return;
  document.documentElement.classList.add('js-web');

  const GROUPS = {
    earth: { name: 'Touching grass', color: '#f0a01e' },
    restoration: { name: 'Ecological restoration', color: '#6f3fd8' },
    coast: { name: 'On the coast', color: '#147fd1' },
    table: { name: 'At the table', color: '#e4462a' },
    software: { name: 'Building tools', color: '#0f9b74' },
  };
  // Rough direction each group sits in, before the layout settles. y is up.
  const DIRS = {
    earth: [-1, 0.2, 0.3],
    restoration: [0.2, 0.95, -0.6],
    coast: [1, 0.15, 0.1],
    table: [0, -0.95, 0.5],
    software: [-0.35, -0.45, -0.9],
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ctx = canvas.getContext('2d');

  // ---- graph from the page ----
  const nodes = [...data.querySelectorAll('article[data-node]')].map((el, i) => ({
    id: el.dataset.node,
    group: GROUPS[el.dataset.group] ? el.dataset.group : 'earth',
    label: el.dataset.label || el.querySelector('h3').textContent.trim(),
    el,
    phase: i * 1.7,
    grow: 1,
    neighbors: new Set(),
  }));
  nodes.forEach((n) => {
    const src = n.el.querySelector('figure img');
    if (!src) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = src.getAttribute('src');
    n.photo = img;
  });
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const links = [];
  const seen = new Set();
  nodes.forEach((n) => {
    (n.el.dataset.links || '').split(/\s+/).filter(Boolean).forEach((id) => {
      const m = byId[id];
      if (!m || m === n) return;
      const key = [n.id, m.id].sort().join('|');
      if (seen.has(key)) return;
      seen.add(key);
      links.push({ a: n, b: m });
      n.neighbors.add(m);
      m.neighbors.add(n);
    });
  });

  // ---- 3D layout: nodes spread evenly over a sphere, each group gathered on its own side ----
  {
    const N = nodes.length;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const points = Array.from({ length: N }, (_, i) => {
      const y = 1 - ((i + 0.5) / N) * 2;
      const rad = Math.sqrt(1 - y * y);
      return [Math.cos(golden * i) * rad, y, Math.sin(golden * i) * rad];
    });
    const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); };
    const used = new Set();
    nodes.forEach((n) => {
      const d = unit(DIRS[n.group]);
      let best = -1, bestDot = -Infinity;
      points.forEach((p, i) => {
        if (used.has(i)) return;
        const dot = p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
        if (dot > bestDot) { bestDot = dot; best = i; }
      });
      used.add(best);
      // A slightly squat globe reads better on a wide screen.
      [n.x, n.y, n.z] = [points[best][0], points[best][1] * 0.82, points[best][2]];
    });
  }
  const maxR = 1;

  // ---- view ----
  const CAM = 4.2;
  const LABEL_PX = 40;
  const FOCUS_ZOOM = 1.06;
  const BASE_PITCH = 0.3;
  const view = { yaw: 0.6, pitch: BASE_PITCH, zoom: 1, tyaw: 0, tpitch: 0, tzoom: 1 };
  let W = 0, H = 0, R = 0, dpr = 1, baseR = 9;
  let focused = null, hovered = null, follow = false, drag = null;
  let visible = true, raf = null, last = performance.now();

  function resize() {
    const box = stage.getBoundingClientRect();
    W = box.width; H = box.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    // Fit the furthest node (at its closest-to-camera, most-zoomed size) inside the canvas,
    // leaving room for its label and dot.
    const worst = maxR * (CAM / (CAM - maxR)) * FOCUS_ZOOM;
    const edge = W < 560 ? 54 : 64;
    R = Math.max(40, Math.min((W / 2 - edge) / worst, (H / 2 - 44) / worst));
    baseR = W < 560 ? 8 : 10;
  }

  function project(n, t) {
    const bob = reduceMotion ? 0 : Math.sin(t * 0.0009 + n.phase) * 0.03;
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw);
    const x = n.x * cy + n.z * sy;
    let z = -n.x * sy + n.z * cy;
    const py = n.y + bob;
    const cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    const y = py * cp - z * sp;
    z = py * sp + z * cp;
    const s = (CAM / (CAM - z)) * view.zoom;
    n.rx = x; n.ry = y; n.rz = z; n.s = s;
    n.sx = W / 2 + x * R * s;
    n.sy = H / 2 - y * R * s;
  }

  // ---- color helpers ----
  function mix(hex, target, amt) {
    const h = parseInt(hex.slice(1), 16);
    const c = [(h >> 16) & 255, (h >> 8) & 255, h & 255];
    return `rgb(${c.map((v) => Math.round(v + (target - v) * amt)).join(',')})`;
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  // ---- drawing ----
  function isLit(n) {
    return !focused || n === focused || focused.neighbors.has(n);
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    nodes.forEach((n) => project(n, t));

    // Soft shadows on an imaginary floor below the web.
    const floor = -maxR * 0.92;
    nodes.forEach((n) => {
      const s = (CAM / (CAM - n.rz)) * view.zoom;
      const lift = n.ry - floor;
      const a = clamp(0.1 - lift * 0.02, 0.015, 0.1) * (isLit(n) ? 1 : 0.35);
      const fx = W / 2 + n.rx * R * s, fy = H / 2 - floor * R * s;
      const rx = baseR * s * (1.6 + lift * 0.6);
      ctx.save();
      ctx.translate(fx, fy);
      ctx.scale(1, 0.28);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, `rgba(30, 24, 18, ${a})`);
      g.addColorStop(1, 'rgba(30, 24, 18, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Links, bowed slightly outward so the web reads as a rounded volume.
    links.forEach(({ a, b }) => {
      const on = focused && (a === focused || b === focused);
      const depth = clamp(((a.rz + b.rz) / 2 + 1) / 2, 0, 1);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      const mx = (a.sx + b.sx) / 2, my = (a.sy + b.sy) / 2;
      ctx.quadraticCurveTo(mx + (mx - W / 2) * 0.15, my + (my - H / 2) * 0.15, b.sx, b.sy);
      if (on) {
        const g = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy);
        g.addColorStop(0, GROUPS[a.group].color);
        g.addColorStop(1, GROUPS[b.group].color);
        ctx.strokeStyle = g;
        ctx.globalAlpha = 0.95;
        ctx.lineWidth = 2.4;
      } else {
        ctx.strokeStyle = '#1b1712';
        ctx.globalAlpha = (0.07 + depth * 0.22) * (focused ? 0.35 : 1);
        ctx.lineWidth = 0.6 + depth * 0.8;
      }
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // Nodes back to front, each a little shaded sphere with its label.
    const k = reduceMotion ? 1 : 0.18;
    [...nodes].sort((a, b) => a.rz - b.rz).forEach((n) => {
      const target = n === focused ? (n.photo ? 4.2 : 2.1) : n === hovered ? 1.35 : 1;
      n.grow += (target - n.grow) * k;
      const r = baseR * n.s * n.grow;
      n.dr = r;
      const depth = clamp((n.rz + 1) / 2, 0, 1);
      let alpha = 0.4 + 0.6 * depth;
      if (!isLit(n)) alpha *= 0.22;
      if (n === focused || n === hovered) alpha = 1;
      const color = GROUPS[n.group].color;

      ctx.globalAlpha = alpha;
      const g = ctx.createRadialGradient(n.sx - r * 0.35, n.sy - r * 0.4, r * 0.05, n.sx, n.sy, r);
      g.addColorStop(0, mix(color, 255, 0.65));
      g.addColorStop(0.45, color);
      g.addColorStop(1, mix(color, 0, 0.35));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(n.sx, n.sy, r, 0, Math.PI * 2);
      ctx.fill();

      // As a node with a photo comes into focus, its photo fades in inside the sphere.
      const photoAmt = n.photo && n.photo.complete && n.photo.naturalWidth ? clamp((n.grow - 1.6) / 1.8, 0, 1) : 0;
      if (photoAmt > 0) {
        const img = n.photo;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, r - 1.5, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = alpha * photoAmt;
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
          n.sx - r, n.sy - r, r * 2, r * 2);
        // a little shading so it still reads as a sphere
        const shade = ctx.createRadialGradient(n.sx - r * 0.35, n.sy - r * 0.4, r * 0.1, n.sx, n.sy, r);
        shade.addColorStop(0, 'rgba(255,255,255,0.18)');
        shade.addColorStop(0.6, 'rgba(255,255,255,0)');
        shade.addColorStop(1, 'rgba(0,0,0,0.28)');
        ctx.fillStyle = shade;
        ctx.fillRect(n.sx - r, n.sy - r, r * 2, r * 2);
        ctx.restore();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, r - 1, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (n === focused) {
        const pulse = reduceMotion ? 0 : Math.sin(t * 0.004) * 2;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(n.sx, n.sy, r + 7 + pulse, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Labels fade with depth as nodes turn away, and ease in and out when focus changes,
      // so text never pops on or off.
      const want = n === focused || n === hovered ? 1 : focused ? (isLit(n) ? 1 : 0) : smoothstep(0.28, 0.56, depth);
      n.labelA = n.labelA === undefined ? want : n.labelA + (want - n.labelA) * (reduceMotion ? 1 : 0.1);
      if (n.labelA > 0.01) {
        // Draw at a fixed font size and scale the canvas, so text grows and shrinks continuously
        // instead of stepping between whole pixel sizes as the web turns.
        const size = clamp(11.5 * n.s, 9.5, 15) * (n === focused ? 1.25 : 1);
        const scale = size / LABEL_PX;
        ctx.save();
        ctx.translate(n.sx, n.sy + r + 6);
        ctx.scale(scale, scale);
        ctx.font = `${n === focused ? 600 : 500} ${LABEL_PX}px Inter, -apple-system, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4 / scale;
        ctx.strokeStyle = '#fafafa';
        ctx.fillStyle = '#16120d';
        ctx.globalAlpha = Math.min(1, alpha * 1.1) * n.labelA;
        ctx.strokeText(n.label, 0, 0);
        ctx.fillText(n.label, 0, 0);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    });
  }

  function smoothstep(a, b, x) {
    const u = clamp((x - a) / (b - a), 0, 1);
    return u * u * (3 - 2 * u);
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const moving = drag && drag.moved;
    if (!moving) {
      if (focused && follow) {
        const e = reduceMotion ? 1 : 1 - Math.exp(-dt * 4.5);
        view.yaw += wrap(view.tyaw - view.yaw) * e;
        view.pitch += (view.tpitch - view.pitch) * e;
        view.zoom += (view.tzoom - view.zoom) * e;
      } else if (!focused) {
        const e = 1 - Math.exp(-dt * 1.5);
        if (!reduceMotion) view.yaw += dt * 0.14;
        view.pitch += (BASE_PITCH - view.pitch) * e;
        view.zoom += (1 - view.zoom) * e;
      }
    }
    draw(now);
    raf = visible ? requestAnimationFrame(frame) : null;
  }

  function start() {
    if (!raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  // ---- focus + panel ----
  function chip(n) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'web-chip';
    b.style.setProperty('--c', GROUPS[n.group].color);
    b.textContent = n.label;
    b.addEventListener('click', () => focus(n));
    b.addEventListener('mouseenter', () => { hovered = n; });
    b.addEventListener('mouseleave', () => { if (hovered === n) hovered = null; });
    return b;
  }

  function renderPanel(n) {
    panel.innerHTML = '';
    panel.classList.remove('in');
    void panel.offsetWidth;
    panel.classList.add('in');

    if (!n) {
      const p = document.createElement('p');
      p.className = 'web-prompt';
      p.textContent = "Hi, I'm Ben. Everything I do is connected, and most of it comes back to food. Pick anything to bring it into focus.";
      const list = document.createElement('div');
      list.className = 'web-chips';
      nodes.forEach((m) => list.append(chip(m)));
      panel.append(p, list);
      return;
    }

    const g = GROUPS[n.group];
    panel.style.setProperty('--c', g.color);

    const top = document.createElement('div');
    top.className = 'web-panel-top';
    const tag = document.createElement('span');
    tag.className = 'web-tag';
    tag.textContent = g.name;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'web-close';
    close.setAttribute('aria-label', 'Back to the whole web');
    close.textContent = '×';
    close.addEventListener('click', unfocus);
    top.append(tag, close);

    const body = document.createElement('div');
    body.className = 'web-body';
    const text = document.createElement('div');
    text.className = 'web-text';
    const photos = document.createElement('div');
    photos.className = 'web-photos';
    [...n.el.children].forEach((child) => {
      (child.tagName === 'FIGURE' ? photos : text).append(child.cloneNode(true));
    });
    body.append(text);
    if (photos.children.length) {
      body.classList.add('has-photos');
      body.append(photos);
    }

    const rel = document.createElement('div');
    rel.className = 'web-related';
    const label = document.createElement('span');
    label.className = 'web-related-label';
    label.textContent = 'Connected to';
    const list = document.createElement('div');
    list.className = 'web-chips';
    [...n.neighbors].forEach((m) => list.append(chip(m)));
    rel.append(label, list);

    panel.append(top, body, rel);
  }

  function setHash(id) {
    const url = id ? '#' + id : location.pathname + location.search;
    history.replaceState(null, '', url);
  }

  function focus(n, instant) {
    focused = n;
    follow = true;
    view.tyaw = Math.atan2(-n.x, n.z);
    view.tpitch = Math.atan2(n.y, Math.hypot(n.x, n.z));
    view.tzoom = FOCUS_ZOOM;
    if (instant) {
      view.yaw = view.tyaw; view.pitch = view.tpitch; view.zoom = view.tzoom;
    }
    renderPanel(n);
    setHash(n.id);
    start();
    if (window.track) window.track('node_opened', { node: n.id, label: n.label });
  }

  function unfocus() {
    if (!focused) return;
    focused = null;
    renderPanel(null);
    setHash(null);
  }

  // ---- input: drag to spin, click to focus ----
  function local(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function pick(x, y) {
    const front = [...nodes].sort((a, b) => b.rz - a.rz);
    return front.find((n) => Math.hypot(x - n.sx, y - n.sy) < Math.max(14, (n.dr || baseR) + 6)) || null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch, moved: false };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 5) {
        drag.moved = true;
        follow = false;
        canvas.setPointerCapture(e.pointerId);
        stage.classList.add('dragging');
      }
      if (drag.moved) {
        view.yaw = drag.yaw + dx * 0.008;
        view.pitch = clamp(drag.pitch + dy * 0.006, -1.2, 1.2);
      }
      return;
    }
    const p = local(e);
    hovered = pick(p.x, p.y);
    canvas.style.cursor = hovered ? 'pointer' : 'grab';
  });

  canvas.addEventListener('pointerup', (e) => {
    if (drag && !drag.moved) {
      const p = local(e);
      const n = pick(p.x, p.y);
      if (n) focus(n);
      else unfocus();
    }
    drag = null;
    stage.classList.remove('dragging');
  });

  // A sideways trackpad swipe over the web spins it, rather than scrolling or swiping the page.
  canvas.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    follow = false;
    view.yaw -= e.deltaX * 0.004;
  }, { passive: false });

  canvas.addEventListener('pointercancel', () => { drag = null; stage.classList.remove('dragging'); });
  canvas.addEventListener('pointerleave', () => { if (!drag) hovered = null; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') unfocus(); });

  // ---- boot ----
  resize();
  new ResizeObserver(() => { resize(); draw(performance.now()); }).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start();
  }).observe(stage);

  window.addEventListener('hashchange', () => {
    const n = byId[location.hash.slice(1)];
    if (n && n !== focused) focus(n);
  });

  const initial = byId[location.hash.slice(1)];
  if (initial) focus(initial, true);
  else renderPanel(null);
  start();
})();
