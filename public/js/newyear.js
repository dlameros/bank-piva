const SVG_NS = 'http://www.w3.org/2000/svg';
const NEW_YEAR_TARGET = new Date(2027, 0, 1, 0, 0, 0, 0).getTime();
const NEW_YEAR_GREETING = 'С Новым годом, Дэнчик и вся группа!';
const FLAKE_COUNT = 38;
const MAX_DPR = 1.5;

const BULB_COUNT = 18;
const BULB_CLASSES = ['is-gold', 'is-red', 'is-green', 'is-cream'];
const BULB_SOCKET_YS = [2, 5, 6, 3]; // Matches .ny-bulb:nth-child(4n+1..4) drape in newyear.css

const LEFT_BAUBLES = [
  { color: '#C8372D', shade: '#8E231C', accent: '#F8D474', stringLen: 30, radius: 13.5, width: 34, sizeCls: 'is-lg', delay: 0, showStar: true },
  { color: '#EBB844', shade: '#C4841B', accent: '#FFF9EB', stringLen: 50, radius: 10.5, width: 28, sizeCls: 'is-sm', delay: -1.4, showStar: false },
];

const RIGHT_BAUBLES = [
  { color: '#3A6F46', shade: '#244B2E', accent: '#F8D474', stringLen: 54, radius: 10.5, width: 28, sizeCls: 'is-sm', delay: -0.6, showStar: false },
  { color: '#C8372D', shade: '#8E231C', accent: '#F8D474', stringLen: 28, radius: 13.5, width: 34, sizeCls: 'is-lg', delay: -2.1, showStar: true },
];

const TAP_PARTICLES = [
  { char: '❄', color: '#FFFFFF', shadow: '0 0 6px rgba(245, 239, 226, 0.5)' },
  { char: '✦', color: '#F0C156', shadow: '0 1px 0 rgba(35, 26, 22, 0.65)' },
  { char: '❅', color: '#E6F1F8', shadow: '0 0 6px rgba(230, 241, 248, 0.45)' },
  { char: '★', color: '#D4962A', shadow: '0 1px 0 rgba(35, 26, 22, 0.6)' },
];

let initialized = false;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

function prefersReducedMotion() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatCountdown(targetMs) {
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) return { text: NEW_YEAR_GREETING, done: true };

  const totalSec = Math.ceil(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const seconds = String(totalSec % 60).padStart(2, '0');

  const text = days > 0
    ? `До НГ: ${days} д. ${hours} ч. ${minutes} м. ${seconds} с.`
    : `До НГ: ${hours} ч. ${minutes} м. ${seconds} с.`;

  return { text, done: false };
}

function initCountdown() {
  const el = document.getElementById('ny-countdown');
  if (!el) return;

  let timerId = null;

  const update = () => {
    const { text, done } = formatCountdown(NEW_YEAR_TARGET);
    if (el.textContent !== text) {
      el.textContent = text;
    }
    if (done) {
      el.closest('.ny-banner')?.classList.add('is-celebrate');
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    }
    return done;
  };

  const onVisibility = () => {
    if (!document.hidden && update()) {
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };

  if (!update()) {
    timerId = window.setInterval(() => {
      if (update()) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    }, 1000);
    document.addEventListener('visibilitychange', onVisibility);
  }
}

function createGarlandBar() {
  const bar = document.createElement('div');
  bar.className = 'ny-garland-bar';
  bar.setAttribute('aria-hidden', 'true');

  // 18 bulbs placed first so :nth-child(4n+1..4) in newyear.css drives the vertical drape
  for (let i = 0; i < BULB_COUNT; i += 1) {
    const bulb = document.createElement('span');
    bulb.className = `ny-bulb ${BULB_CLASSES[i % BULB_CLASSES.length]}`;
    bulb.style.animationDelay = `${((i % 4) * 0.48 + (i % 3) * 0.14).toFixed(2)}s`;
    bar.appendChild(bulb);
  }

  // Smooth scalloped dark SVG wire aligned to the bulb sockets (placed last so nth-child stays exact)
  const wireSvg = svgEl('svg', {
    class: 'ny-garland-wire',
    viewBox: '0 0 1000 12',
    preserveAspectRatio: 'none',
    'aria-hidden': 'true',
  });

  const pts = [{ x: 0, y: 1.5 }];
  for (let i = 0; i < BULB_COUNT; i += 1) {
    const x = ((i + 0.5) / BULB_COUNT) * 1000;
    const y = BULB_SOCKET_YS[i % BULB_SOCKET_YS.length];
    pts.push({ x, y });
  }
  pts.push({ x: 1000, y: 1.5 });

  let d = `M ${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    const midY = ((prev.y + curr.y) / 2).toFixed(1);
    d += ` Q ${prev.x.toFixed(1)},${prev.y.toFixed(1)} ${midX},${midY}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)},${last.y.toFixed(1)}`;

  wireSvg.appendChild(svgEl('path', { d }));
  bar.appendChild(wireSvg);

  return bar;
}

function createBaubleSvg({ color, shade, accent, stringLen, radius, width, sizeCls, delay, showStar }) {
  const cx = 22;
  const ringCy = stringLen + 3.2;
  const cy = stringLen + 10.5 + radius;
  const capY = cy - radius - 4.5;
  const viewH = Math.ceil(cy + radius + 4);
  const displayH = Math.round((width * viewH) / 44);

  const svg = svgEl('svg', {
    class: `ny-bauble ${sizeCls}`,
    viewBox: `0 0 44 ${viewH}`,
    width,
    height: displayH,
    'aria-hidden': 'true',
  });
  svg.style.animationDelay = `${delay}s`;

  // Hanging string
  svg.appendChild(svgEl('line', {
    x1: cx,
    y1: 0,
    x2: cx,
    y2: stringLen + 0.5,
    stroke: '#CFC4B2',
    'stroke-width': '1.6',
    'stroke-linecap': 'round',
  }));

  // Gold hanging ring
  svg.appendChild(svgEl('circle', {
    cx,
    cy: ringCy.toFixed(1),
    r: '3.1',
    fill: 'none',
    stroke: '#CC8E24',
    'stroke-width': '1.9',
  }));

  // Base glossy sphere (ink stroke drawn last for crisp cel edges)
  svg.appendChild(svgEl('circle', {
    cx,
    cy: cy.toFixed(1),
    r: radius,
    fill: color,
  }));

  // Cel-shaded bottom-right crescent shadow
  const rSh = radius - 0.8;
  const sx1 = (cx + rSh * 0.819).toFixed(2);
  const sy1 = (cy - rSh * 0.574).toFixed(2);
  const sx2 = (cx - rSh * 0.574).toFixed(2);
  const sy2 = (cy + rSh * 0.819).toFixed(2);
  svg.appendChild(svgEl('path', {
    d: `M ${sx1} ${sy1} A ${rSh.toFixed(2)} ${rSh.toFixed(2)} 0 0 1 ${sx2} ${sy2} A ${(rSh * 1.15).toFixed(2)} ${(rSh * 1.15).toFixed(2)} 0 0 0 ${sx1} ${sy1} Z`,
    fill: shade,
    opacity: '0.68',
  }));

  // Subtle retro 4-point star motif on larger baubles
  if (showStar) {
    const sy = cy + radius * 0.14;
    const starPath = [
      `M ${cx} ${(sy - 4.4).toFixed(2)}`,
      `L ${(cx + 1.2).toFixed(2)} ${(sy - 1.2).toFixed(2)}`,
      `L ${(cx + 4.4).toFixed(2)} ${sy.toFixed(2)}`,
      `L ${(cx + 1.2).toFixed(2)} ${(sy + 1.2).toFixed(2)}`,
      `L ${cx} ${(sy + 4.4).toFixed(2)}`,
      `L ${(cx - 1.2).toFixed(2)} ${(sy + 1.2).toFixed(2)}`,
      `L ${(cx - 4.4).toFixed(2)} ${sy.toFixed(2)}`,
      `L ${(cx - 1.2).toFixed(2)} ${(sy - 1.2).toFixed(2)} Z`,
    ].join(' ');
    svg.appendChild(svgEl('path', {
      d: starPath,
      fill: accent,
      opacity: '0.88',
    }));
  }

  // Glossy white crescent highlight on top-left
  const rHi = radius * 0.62;
  const rad1 = (195 * Math.PI) / 180;
  const rad2 = (250 * Math.PI) / 180;
  svg.appendChild(svgEl('path', {
    d: `M ${(cx + Math.cos(rad1) * rHi).toFixed(2)} ${(cy + Math.sin(rad1) * rHi).toFixed(2)} A ${rHi.toFixed(2)} ${rHi.toFixed(2)} 0 0 1 ${(cx + Math.cos(rad2) * rHi).toFixed(2)} ${(cy + Math.sin(rad2) * rHi).toFixed(2)}`,
    fill: 'none',
    stroke: '#FFFDF7',
    'stroke-width': '2.4',
    'stroke-linecap': 'round',
    opacity: '0.92',
  }));
  const radDot = (176 * Math.PI) / 180;
  svg.appendChild(svgEl('circle', {
    cx: (cx + Math.cos(radDot) * rHi).toFixed(2),
    cy: (cy + Math.sin(radDot) * rHi).toFixed(2),
    r: '1.3',
    fill: '#FFFDF7',
    opacity: '0.92',
  }));

  // Crisp outer ink outline
  svg.appendChild(svgEl('circle', {
    cx,
    cy: cy.toFixed(1),
    r: radius,
    fill: 'none',
    stroke: '#CFC4B2',
    'stroke-width': '2.4',
  }));

  // Fluted gold cap
  svg.appendChild(svgEl('rect', {
    x: cx - 5.8,
    y: capY.toFixed(1),
    width: '11.6',
    height: '6.8',
    rx: '1.8',
    fill: '#F0C156',
    stroke: '#CFC4B2',
    'stroke-width': '1.9',
  }));
  svg.appendChild(svgEl('line', {
    x1: cx - 2.4,
    y1: (capY + 1.5).toFixed(1),
    x2: cx - 2.4,
    y2: (capY + 5.2).toFixed(1),
    stroke: '#FFF9EB',
    'stroke-width': '1.3',
    'stroke-linecap': 'round',
  }));

  return svg;
}

function createBaubles() {
  const wrap = document.createElement('div');
  wrap.className = 'ny-baubles';
  wrap.setAttribute('aria-hidden', 'true');

  const left = document.createElement('div');
  left.className = 'ny-baubles-left';
  for (const spec of LEFT_BAUBLES) {
    left.appendChild(createBaubleSvg(spec));
  }

  const right = document.createElement('div');
  right.className = 'ny-baubles-right';
  for (const spec of RIGHT_BAUBLES) {
    right.appendChild(createBaubleSvg(spec));
  }

  wrap.append(left, right);
  return wrap;
}

function mountDecorations() {
  const frame = document.querySelector('.poster-frame');
  if (!frame) return;

  const toPrepend = [];
  if (!frame.querySelector('.ny-garland-bar')) {
    toPrepend.push(createGarlandBar());
  }
  if (!frame.querySelector('.ny-baubles')) {
    toPrepend.push(createBaubles());
  }
  if (toPrepend.length) {
    frame.prepend(...toPrepend);
  }
}

function drawCrystal(ctx, size, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineWidth = Math.max(1, size * 0.16);
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#FFFDF7';

  // Faint slate-blue halo so light retro crystals stay legible on cream parchment
  ctx.shadowColor = 'rgba(248, 212, 116, 0.25)';
  ctx.shadowBlur = 1.5;

  for (let i = 0; i < 3; i += 1) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(0, size);
    ctx.stroke();

    const tip = size * 0.6;
    const arm = size * 0.32;
    ctx.beginPath();
    ctx.moveTo(-arm, -tip);
    ctx.lineTo(0, -size * 0.78);
    ctx.lineTo(arm, -tip);
    ctx.moveTo(-arm, tip);
    ctx.lineTo(0, size * 0.78);
    ctx.lineTo(arm, tip);
    ctx.stroke();
  }
  ctx.restore();
}

function initSnowfall() {
  if (prefersReducedMotion()) return;
  if (document.querySelector('.ny-snow-canvas')) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'ny-snow-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = window.innerWidth;
  let height = window.innerHeight;
  let rafId = null;
  let lastTime = 0;
  let elapsed = 0;

  const flakes = [];
  const colors = ['#FFFDF7', '#FBF4E1', '#EAF3F9'];

  const createFlake = (randomY) => {
    const isCrystal = flakes.length % 5 === 0;
    return {
      baseX: Math.random() * width,
      y: randomY ? Math.random() * height : -12 - Math.random() * 24,
      speedY: isCrystal ? 18 + Math.random() * 14 : 15 + Math.random() * 24,
      driftAmp: isCrystal ? 14 + Math.random() * 16 : 8 + Math.random() * 18,
      driftFreq: 0.4 + Math.random() * 0.55,
      phase: Math.random() * Math.PI * 2,
      size: isCrystal ? 4.4 + Math.random() * 2.2 : 1.7 + Math.random() * 2.5,
      alpha: isCrystal ? 0.72 + Math.random() * 0.22 : 0.62 + Math.random() * 0.3,
      rotation: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.45,
      color: colors[Math.floor(Math.random() * colors.length)],
      isCrystal,
    };
  };

  for (let i = 0; i < FLAKE_COUNT; i += 1) {
    flakes.push(createFlake(true));
  }

  const resize = () => {
    const prevWidth = width || window.innerWidth;
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (prevWidth > 0 && prevWidth !== width) {
      const ratio = width / prevWidth;
      for (const flake of flakes) {
        flake.baseX *= ratio;
      }
    }
  };

  const renderFrame = (now) => {
    rafId = null;
    if (document.hidden) return;

    const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.05) : 0.016;
    lastTime = now;
    elapsed += dt;

    ctx.clearRect(0, 0, width, height);

    for (const flake of flakes) {
      flake.y += flake.speedY * dt;
      flake.rotation += flake.rotSpeed * dt;

      if (flake.y > height + 14) {
        flake.y = -14;
        flake.baseX = Math.random() * width;
      }

      const x = flake.baseX + Math.sin(elapsed * flake.driftFreq + flake.phase) * flake.driftAmp;

      if (flake.isCrystal) {
        ctx.save();
        ctx.translate(x, flake.y);
        ctx.rotate(flake.rotation);
        drawCrystal(ctx, flake.size, flake.alpha);
        ctx.restore();
      } else {
        ctx.globalAlpha = flake.alpha;
        ctx.fillStyle = flake.color;
        ctx.beginPath();
        ctx.arc(x, flake.y, flake.size, 0, Math.PI * 2);
        ctx.fill();
        if (flake.size > 2.6) {
          ctx.lineWidth = 0.7;
          ctx.strokeStyle = 'rgba(245, 239, 226, 0.22)';
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;

    rafId = window.requestAnimationFrame(renderFrame);
  };

  const start = () => {
    if (rafId !== null || document.hidden) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(renderFrame);
  };

  const stop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  resize();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  });

  start();
}

function initHeroTapBonus() {
  const btn = document.getElementById('hero-can-btn');
  const fx = document.getElementById('fx-layer');
  if (!btn || !fx) return;

  btn.addEventListener('click', () => {
    if (prefersReducedMotion()) return;

    const rect = btn.getBoundingClientRect();
    const originX = rect.left + rect.width / 2;
    const originY = rect.top + rect.height / 2;
    const count = 10;

    for (let i = 0; i < count; i += 1) {
      const spec = TAP_PARTICLES[i % TAP_PARTICLES.length];
      const node = document.createElement('span');
      node.className = 'fx-star';
      node.textContent = spec.char;
      node.style.left = `${originX}px`;
      node.style.top = `${originY}px`;
      node.style.color = spec.color;
      node.style.textShadow = spec.shadow;
      node.style.fontSize = `${(0.95 + Math.random() * 0.38).toFixed(2)}rem`;

      const spreadAngle = -Math.PI + (Math.PI * i) / (count - 1) + (Math.random() - 0.5) * 0.35;
      const dist = 58 + Math.random() * 88;
      node.style.setProperty('--dx', `${(Math.cos(spreadAngle) * dist).toFixed(1)}px`);
      node.style.setProperty('--dy', `${(Math.sin(spreadAngle) * dist - 28).toFixed(1)}px`);

      fx.appendChild(node);
      window.setTimeout(() => node.remove(), 1100);
    }
  });
}

export function initNewYear() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;

  mountDecorations();
  initCountdown();
  initSnowfall();
  initHeroTapBonus();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNewYear, { once: true });
  } else {
    initNewYear();
  }
}
