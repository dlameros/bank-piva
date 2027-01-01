import {
  escapeHtml,
  beerWord,
  orderWord,
  fileWord,
  formatBeerNum,
  formatBytes,
  formatDateRu,
  formatShortDate,
  STATUS_LABELS,
  tinyCanSvg,
  renderBeerCluster,
  contactHref,
  extBadge,
} from './utils.js';

const state = {
  route: 'home',
  stats: null,
  settings: null,
  priceList: [],
  activeOrders: [],
  rejectedOrders: [],
  completedOrders: [],
  selectedFiles: [],
  adminAuthenticated: false,
  bpRate: Number(window.__bpRate) || 102.4,
  stoPages: 35,
  sourcesCount: 15,
  humanizePages: 30,
  adminOrders: [],
  adminFilter: 'all',
  adminSearch: '',
  usingDefaultPassword: false,
  lastDisplayedBeers: null,
  previewBeers: null,
  eventSource: null,
};

// ---------------- Helpers ----------------
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function adminFetch(url, options = {}) {
  const headers = { 'X-Bank': '1', ...(options.headers || {}) };
  return fetch(url, { ...options, headers });
}

function showToast(message, kind = 'info') {
  const container = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast ${kind === 'success' ? 'is-success' : kind === 'error' ? 'is-error' : ''}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

function celebrateBeerBurst(anchorEl, count = 18) {
  const fx = $('#fx-layer');
  const rect = anchorEl
    ? anchorEl.getBoundingClientRect()
    : { left: window.innerWidth / 2, top: window.innerHeight / 3, width: 0, height: 0 };
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;

  for (let i = 0; i < count; i += 1) {
    const isStar = i % 3 === 0;
    const node = document.createElement('span');
    node.className = isStar ? 'fx-star' : 'fx-bubble';
    if (isStar) {
      node.textContent = i % 2 === 0 ? '✦' : '★';
      node.style.color = i % 6 === 0 ? '#EE7166' : '#F8D474';
    } else {
      const sz = 10 + Math.random() * 14;
      node.style.width = `${sz}px`;
      node.style.height = `${sz}px`;
    }
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 70 + Math.random() * 130;
    node.style.left = `${originX}px`;
    node.style.top = `${originY}px`;
    node.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    node.style.setProperty('--dy', `${Math.sin(angle) * dist - 40}px`);
    fx.appendChild(node);
    setTimeout(() => node.remove(), 1250);
  }
}

const MILESTONES = {
  25: {
    badge: '25 / 100',
    text: 'Разминка пошла — открываю первую холодную!',
    fx: 'bubbles',
  },
  50: {
    badge: '50 / 100',
    text: 'Полтинник! Половина пути — уже солидный ящик.',
    fx: 'snow',
  },
  75: {
    badge: '75 / 100',
    text: '75! Дэнчик уже накрывает стол, не тормози!',
    fx: 'party',
  },
  100: {
    badge: '100 / 100 ★',
    text: 'СОТКА! Ёлка горит — с Новым годом, легенды!',
    fx: 'grand',
  },
};

let misatoPopupTimer = 0;
let partyModeTimer = 0;

function hideMisatoPopup() {
  clearTimeout(misatoPopupTimer);
  const popup = $('#misato-popup');
  if (popup) popup.hidden = true;
}

function showMisatoPopup(badge, text, isGrand = false) {
  const popup = $('#misato-popup');
  if (!popup) return;
  $('#misato-popup-badge').textContent = badge;
  $('#misato-popup-text').textContent = text;
  popup.classList.toggle('is-grand', isGrand);
  popup.hidden = false;
  clearTimeout(misatoPopupTimer);
  misatoPopupTimer = setTimeout(() => {
    popup.hidden = true;
  }, 5500);
}

function spawnSnowShower(anchorEl, count = 20) {
  const fx = $('#fx-layer');
  const rect = anchorEl
    ? anchorEl.getBoundingClientRect()
    : { left: window.innerWidth / 2, top: window.innerHeight / 3, width: 0, height: 0 };
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;
  const glyphs = ['❄', '❅', '✦', '✧'];

  for (let i = 0; i < count; i += 1) {
    const node = document.createElement('span');
    node.className = 'fx-snow';
    node.textContent = glyphs[i % glyphs.length];
    if (i % 3 === 0) node.style.color = '#F8D474';
    node.style.left = `${originX + (Math.random() - 0.5) * 180}px`;
    node.style.top = `${originY - 20 + (Math.random() - 0.5) * 40}px`;
    node.style.setProperty('--dx', `${(Math.random() - 0.5) * 260}px`);
    node.style.setProperty('--dy', `${-110 + Math.random() * 260}px`);
    fx.appendChild(node);
    setTimeout(() => node.remove(), 1850);
  }
}

function triggerMilestone(pct, anchorEl) {
  const cfg = MILESTONES[pct];
  if (!cfg) return;
  const goal = Math.max(1, Number(state.stats?.beerGoal || state.settings?.beerGoal) || 100);
  const labelNum = Math.round((goal * pct) / 100);
  const badgeText = pct === 100 ? `${labelNum} / ${goal} ★` : `${labelNum} / ${goal}`;
  const hero = $('.beer-counter-hero');
  const frame = $('.poster-frame');
  const bar = $('#beer-goal-bar');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  showMisatoPopup(badgeText, cfg.text, pct === 100);
  if (reduce) return;

  if (cfg.fx === 'bubbles') {
    celebrateBeerBurst(anchorEl || bar, 20);
  } else if (cfg.fx === 'snow') {
    spawnSnowShower(hero, 24);
    hero?.classList.add('is-milestone-flash');
    setTimeout(() => hero?.classList.remove('is-milestone-flash'), 1200);
  } else if (cfg.fx === 'party') {
    celebrateBeerBurst(anchorEl || hero, 18);
    frame?.classList.add('is-party');
    hero?.classList.add('is-party', 'is-milestone-flash');
    clearTimeout(partyModeTimer);
    partyModeTimer = setTimeout(() => {
      frame?.classList.remove('is-party');
      hero?.classList.remove('is-party', 'is-milestone-flash');
    }, 3600);
  } else if (cfg.fx === 'grand') {
    bar?.classList.add('is-tree-party');
    frame?.classList.add('is-party');
    hero?.classList.add('is-party', 'is-milestone-flash');
    celebrateBeerBurst(anchorEl || bar, 26);
    setTimeout(() => spawnSnowShower(hero, 26), 240);
    setTimeout(() => celebrateBeerBurst($('#hero-can-btn'), 22), 520);
    clearTimeout(partyModeTimer);
    partyModeTimer = setTimeout(() => {
      bar?.classList.remove('is-tree-party');
      frame?.classList.remove('is-party');
      hero?.classList.remove('is-party', 'is-milestone-flash');
    }, 4500);
  }
}

function animateCounter(el, fromVal, toVal) {
  const from = Number(fromVal) || 0;
  const to = Number(toVal) || 0;
  if (from === to || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = formatBeerNum(to);
    return;
  }
  const duration = 620;
  const start = performance.now();
  el.classList.add('is-bump');
  setTimeout(() => el.classList.remove('is-bump'), 280);

  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const cur = from + (to - from) * eased;
    el.textContent = Number.isInteger(to)
      ? String(Math.round(cur))
      : cur.toFixed(1).replace('.', ',');
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatBeerNum(to);
    }
  }
  requestAnimationFrame(step);
}

async function copyText(text, successMsg = 'Скопировано!') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg, 'success');
  }
}

// ---------------- Routing ----------------
const ROUTES = new Set(['home', 'order', 'queue', 'done', 'admin']);

function navigate(route, options = {}) {
  const target = ROUTES.has(route) ? route : 'home';
  state.route = target;

  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${target}`));
  $$('.nav-tab').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.route === target));

  if (options.updateHash !== false) {
    const nextHash = `#${target}`;
    if (window.location.hash !== nextHash) {
      history.replaceState(null, '', nextHash);
    }
  }

  if (target === 'admin') {
    checkAdminAuthAndLoad();
  }
  if (target === 'home') {
    requestAnimationFrame(() => syncDrumScrolls());
  }
  if (options.scrollTop !== false) {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }
}

// ---------------- API Loading ----------------
async function fetchPublicState(opts = {}) {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error('Ошибка загрузки');
    const data = await res.json();

    const prevBeers = state.lastDisplayedBeers;
    state.stats = data.stats;
    state.settings = data.settings;
    state.priceList = data.priceList || [];
    state.activeOrders = data.activeOrders || [];
    state.rejectedOrders = data.rejectedOrders || [];
    state.completedOrders = data.completedOrders || [];

    renderAll();

    if (opts.celebrateOnIncrease && prevBeers !== null && data.stats.totalBeers > prevBeers) {
      const goal = Math.max(1, Number(data.stats.beerGoal || data.settings?.beerGoal) || 100);
      const prevPct = (prevBeers / goal) * 100;
      const nextPct = (data.stats.totalBeers / goal) * 100;
      const crossed = [100, 75, 50, 25].find((m) => prevPct < m && nextPct >= m);
      if (crossed) {
        triggerMilestone(crossed, $('#beer-goal-bar'));
      } else {
        celebrateBeerBurst($('#hero-can-btn'), 22);
      }
      showToast(`+ ${formatBeerNum(data.stats.totalBeers - prevBeers)} ${beerWord(data.stats.totalBeers - prevBeers)} в Банк пива!`, 'success');
    }
    state.lastDisplayedBeers = data.stats.totalBeers;
  } catch (err) {
    console.error(err);
  }
}

function connectSSE() {
  if (state.eventSource) {
    state.eventSource.close();
  }
  const livePill = $('#live-status');
  const es = new EventSource('/api/events');
  state.eventSource = es;

  es.onopen = () => {
    livePill.classList.remove('is-offline');
    livePill.querySelector('span:last-child').textContent = 'LIVE';
  };
  es.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'state_updated') {
        fetchPublicState({ celebrateOnIncrease: msg.reason === 'order_completed' });
        if (state.adminAuthenticated && state.route === 'admin') {
          fetchAdminOrders();
        }
      }
    } catch {
      // ignore ping parse error
    }
  };
  es.onerror = () => {
    livePill.classList.add('is-offline');
    livePill.querySelector('span:last-child').textContent = 'OFF';
  };
}

// ---------------- Renderers ----------------
function renderAll() {
  renderStatsAndSettings();
  renderPriceList();
  renderQueue();
  renderCompleted();
}

function renderStatsAndSettings() {
  const s = state.stats;
  const cfg = state.settings || {};
  if (!s) return;

  const numEl = $('#hero-beer-count');
  const displayBeers = state.previewBeers !== null ? state.previewBeers : s.totalBeers;

  animateCounter(numEl, state.lastDisplayedBeers ?? displayBeers, displayBeers);
  if (state.previewBeers !== null) {
    state.lastDisplayedBeers = displayBeers;
  }

  $('#hero-beer-word').textContent = beerWord(displayBeers).toUpperCase();

  // Beer goal accumulation bar (default milestone: 100 cans)
  const goal = Math.max(1, Number(s.beerGoal || cfg.beerGoal) || 100);
  const current = Math.max(0, Number(displayBeers) || 0);
  const pctRaw = (current / goal) * 100;
  const pctClamped = Math.min(100, Math.max(0, pctRaw));
  const pctLabel = Math.min(100, Math.round(pctRaw));
  const reachedGoal = current >= goal;

  // Persistent unlocked tier stamped across the whole site
  const tier = pctRaw >= 100 ? 100 : pctRaw >= 75 ? 75 : pctRaw >= 50 ? 50 : pctRaw >= 25 ? 25 : 0;
  const frameEl = $('.poster-frame');
  if (frameEl) frameEl.dataset.tier = String(tier);
  document.body.dataset.tier = String(tier);

  const nyBanner = $('.ny-banner');
  if (nyBanner) nyBanner.classList.toggle('is-goal-reached', tier === 100);

  const goalBar = $('#beer-goal-bar');
  const goalFill = $('#goal-fill');
  const goalTrack = $('#goal-track');
  if (goalBar && goalFill && goalTrack) {
    goalBar.classList.toggle('is-complete', reachedGoal);
    $('#goal-current').textContent = formatBeerNum(current);
    $('#goal-target').textContent = formatBeerNum(goal);
    $('#goal-unit').textContent = beerWord(goal);
    $('#goal-pct').textContent = reachedGoal ? '100% ★' : `${pctLabel}%`;
    goalTrack.setAttribute('aria-valuemax', String(goal));
    goalTrack.setAttribute('aria-valuenow', String(current));
    goalFill.style.width = `${pctClamped.toFixed(2)}%`;
    goalFill.classList.toggle('has-progress', current > 0);
    goalFill.classList.toggle('is-full', reachedGoal);

    const marks = $$('.goal-mark', goalBar);
    marks.forEach((markEl) => {
      const mPct = Number(markEl.dataset.mark || 0);
      if (mPct > 0 && mPct < 100) {
        const val = Math.round((goal * mPct) / 100);
        markEl.textContent = String(val);
      } else if (mPct === 100) {
        const numSpan = $('#goal-100-num');
        if (numSpan) numSpan.textContent = formatBeerNum(goal);
      }
      markEl.classList.toggle('is-reached', pctRaw >= mPct);
    });

    // Persistent Trophy Strip (visible to everyone once at least 1 milestone unlocks)
    const trophyStrip = $('#goal-trophy-strip');
    const trophyBadges = $('#goal-trophy-badges');
    const trophyText = $('#goal-trophy-text');
    if (trophyStrip && trophyBadges && trophyText) {
      if (tier > 0) {
        const unlocked = [25, 50, 75, 100].filter((m) => pctRaw >= m);
        trophyBadges.innerHTML = unlocked
          .map((m) => `<span class="trophy-pill${m === 100 ? ' is-grand' : ''}">${m === 100 ? '100 ★' : m}</span>`)
          .join('');
        trophyText.textContent = MILESTONES[tier]?.text || '';
        trophyStrip.classList.toggle('is-grand', tier === 100);
        trophyStrip.hidden = false;
      } else {
        trophyStrip.hidden = true;
      }
    }
  }

  const qBadge = $('#nav-queue-count');
  qBadge.textContent = String(s.activeCount);
  qBadge.hidden = s.activeCount <= 0;

  const dBadge = $('#nav-done-count');
  dBadge.textContent = String(s.completedCount);
  dBadge.hidden = s.completedCount <= 0;

  // Compact completed header line
  $('#done-sum-count').textContent = String(s.completedCount);
  $('#done-sum-beers').textContent = formatBeerNum(s.totalBeers);
  $('#done-sum-beers-word').textContent = beerWord(s.totalBeers);

  const footerNoteEl = $('#settings-footer-note');
  if (footerNoteEl && cfg.footerNote) footerNoteEl.textContent = cfg.footerNote;
  if (cfg.bannerText) $('#settings-banner-text').textContent = cfg.bannerText;
  const subtitleEl = $('#settings-subtitle');
  if (subtitleEl && cfg.subtitle) subtitleEl.textContent = cfg.subtitle;

  const isAccepting = cfg.accepting !== false;
  $('#home-pause-pill').hidden = isAccepting;
  $('#order-pause-banner').hidden = isAccepting;
  $('#order-form')?.classList.toggle('is-paused', !isAccepting);
  const submitBtn = $('#btn-submit-order');
  if (submitBtn) {
    submitBtn.disabled = !isAccepting;
    submitBtn.textContent = isAccepting ? 'Кинуть заказ' : 'Приём на паузе';
  }
  const acceptBtn = $('#btn-toggle-accepting');
  if (acceptBtn) {
    acceptBtn.textContent = isAccepting ? 'Приём открыт' : 'Приём на паузе';
    acceptBtn.classList.toggle('is-open', isAccepting);
    acceptBtn.classList.toggle('is-paused', !isAccepting);
  }
}

const DRUM_ITEM_H = 40;

const PRICE_CARDS_META = [
  {
    key: 'sto',
    stateKey: 'stoPages',
    title: 'Оформление по СТО',
    unit: 'стр.',
    defaultVal: 35,
    values: Array.from({ length: 23 }, (_, i) => 10 + i * 5), // 10..120
    calcBeers: (p) => Math.round((2 + p * 0.1) * 2) / 2,
  },
  {
    key: 'sources',
    stateKey: 'sourcesCount',
    title: 'Поиск источников',
    unit: 'шт.',
    defaultVal: 15,
    values: Array.from({ length: 9 }, (_, i) => 10 + i * 5), // 10..50
    calcBeers: (c) => Math.round((c * 0.4) * 2) / 2,
  },
  {
    key: 'humanize',
    stateKey: 'humanizePages',
    title: 'Гуманизация текста',
    unit: 'стр.',
    defaultVal: 30,
    values: Array.from({ length: 23 }, (_, i) => 10 + i * 5), // 10..120
    calcBeers: (p) => Math.round((4 + p * 0.1) * 2) / 2,
  },
];

const drumRegistry = new Map();

// ---------------- Mechanical Vault Ratchet Sound (Web Audio, zero external files) ----------------
const SOUND_STORAGE_KEY = 'bp_drum_sound';
let drumSoundEnabled = (() => {
  try {
    return localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
})();
let drumAudioCtx = null;
let drumNoiseBuffer = null;
let lastTickAt = 0;

function ensureDrumAudio() {
  if (!drumSoundEnabled) return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!drumAudioCtx) {
    drumAudioCtx = new AudioCtx();
    // Pre-generate 24ms short noise burst for the metallic latch click
    const len = Math.max(1, Math.floor(drumAudioCtx.sampleRate * 0.024));
    const buf = drumAudioCtx.createBuffer(1, len, drumAudioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
    }
    drumNoiseBuffer = buf;
  }
  if (drumAudioCtx.state === 'suspended') {
    drumAudioCtx.resume().catch(() => {});
  }
  return drumAudioCtx;
}

function playDrumTick(direction = 0) {
  if (!drumSoundEnabled) return;
  const nowMs = performance.now();
  if (nowMs - lastTickAt < 30) return;
  lastTickAt = nowMs;

  try {
    const ctx = ensureDrumAudio();
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;
    const dirBias = direction > 0 ? 1.07 : direction < 0 ? 0.93 : 1;

    // 1. Crisp band-passed metallic detent burst
    if (drumNoiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = drumNoiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2600 * dirBias * jitter, t);
      filter.Q.setValueAtTime(3.2, t);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.085, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
      noise.connect(filter).connect(nGain).connect(ctx.destination);
      noise.start(t);
      noise.stop(t + 0.022);
    }

    // 2. Tiny wooden/brass body knock for tactile padlock weight
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const startFreq = 1150 * dirBias * jitter;
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(390 * dirBias, t + 0.016);
    const oGain = ctx.createGain();
    oGain.gain.setValueAtTime(0.048, t);
    oGain.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    osc.connect(oGain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.022);
  } catch {
    // ignore Web Audio restrictions
  }
}

function syncDrumSoundBtn() {
  const btn = $('#btn-drum-sound');
  if (!btn) return;
  btn.classList.toggle('is-on', drumSoundEnabled);
  btn.setAttribute('aria-pressed', drumSoundEnabled ? 'true' : 'false');
  btn.title = drumSoundEnabled ? 'Звук барабана: вкл' : 'Звук барабана: выкл';
}

function formatRubInt(beers) {
  const rub = Math.round(beers * state.bpRate);
  return `≈ ${rub.toLocaleString('ru-RU')} ₽`;
}

function formatRateLabel() {
  return `${state.bpRate.toFixed(1).replace('.', ',')} ₽`;
}

function getCardValue(meta) {
  const cur = Number(state[meta.stateKey]);
  if (meta.values.includes(cur)) return cur;
  return meta.defaultVal;
}

function calcPriceCards() {
  const result = {};
  for (const meta of PRICE_CARDS_META) {
    const val = getCardValue(meta);
    result[meta.key] = { val, beers: meta.calcBeers(val), meta };
  }
  return result;
}

function prefillAndOpenOrder(text) {
  navigate('order');
  const descEl = $('#f-desc');
  if (descEl) {
    descEl.value = text;
    descEl.focus();
  }
}

function updatePriceCardsDom() {
  const ratePill = $('#price-live-rate');
  if (ratePill) ratePill.textContent = `1 БП = ${formatRateLabel()}`;

  const cards = calcPriceCards();
  for (const meta of PRICE_CARDS_META) {
    const { beers } = cards[meta.key];
    const strongEl = $(`#price-beers-${meta.key}`);
    const rubEl = $(`#price-rub-${meta.key}`);
    if (strongEl) strongEl.textContent = `${formatBeerNum(beers)} ${beerWord(beers)}`;
    if (rubEl) rubEl.textContent = formatRubInt(beers);
  }
}

function syncDrumScrolls() {
  for (const ctrl of drumRegistry.values()) {
    ctrl.sync();
  }
}

function mountVaultDrum(cardEl, drumEl, meta) {
  const viewport = $('.vault-viewport', drumEl);
  const lens = $('.vault-lens', drumEl);
  const items = $$('.vault-item', drumEl);
  const prevBtn = $('.vault-step-prev', drumEl);
  const nextBtn = $('.vault-step-next', drumEl);
  const values = meta.values;
  const maxIdx = values.length - 1;
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let activeIdx = Math.max(0, values.indexOf(getCardValue(meta)));
  let targetIdx = activeIdx;
  let glideRaf = 0;
  let wheelAccum = 0;
  let wheelResetTimer = 0;
  let lastWheelAt = 0;
  let lastWheelDir = 0;
  let rafId = 0;
  let tickTimer = 0;
  let dragging = false;
  let dragMoved = false;
  let dragStartY = 0;
  let dragStartScroll = 0;

  function pulseTick() {
    if (!lens || reduceMotion()) return;
    lens.classList.remove('is-tick');
    void lens.offsetWidth;
    lens.classList.add('is-tick');
    clearTimeout(tickTimer);
    tickTimer = setTimeout(() => lens.classList.remove('is-tick'), 180);
  }

  function updateSteppers() {
    if (prevBtn) prevBtn.disabled = activeIdx <= 0;
    if (nextBtn) nextBtn.disabled = activeIdx >= maxIdx;
  }

  function paint(triggerUpdate = false) {
    const scrollPos = viewport.scrollTop;
    const activeFloat = Math.max(0, Math.min(maxIdx, scrollPos / DRUM_ITEM_H));
    const nearest = Math.round(activeFloat);
    const noTilt = reduceMotion();

    for (let i = 0; i < items.length; i += 1) {
      const el = items[i];
      const dist = i - activeFloat;
      const abs = Math.abs(dist);
      if (abs > 3.2) {
        if (el.style.opacity !== '0') el.style.opacity = '0';
        el.classList.remove('is-active');
        continue;
      }
      const opacity = Math.max(0.14, 1 - abs * 0.34);
      el.style.opacity = opacity.toFixed(3);
      if (noTilt) {
        el.style.transform = '';
      } else {
        const scale = Math.max(0.74, 1 - abs * 0.11);
        const angle = Math.max(-52, Math.min(52, dist * -20));
        el.style.transform = `perspective(260px) rotateX(${angle.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
      }
      el.classList.toggle('is-active', i === nearest);
    }

    if (nearest !== activeIdx) {
      const dir = nearest > activeIdx ? 1 : -1;
      activeIdx = nearest;
      const nextVal = values[activeIdx];
      state[meta.stateKey] = nextVal;
      viewport.setAttribute('aria-valuenow', String(nextVal));
      viewport.setAttribute('aria-valuetext', `${nextVal} ${meta.unit}`);
      updateSteppers();
      if (triggerUpdate) {
        pulseTick();
        playDrumTick(dir);
        updatePriceCardsDom();
      }
    }
  }

  function stopGlide() {
    if (glideRaf) {
      cancelAnimationFrame(glideRaf);
      glideRaf = 0;
    }
    viewport.style.scrollSnapType = '';
  }

  function glideToIdx(idx) {
    const clamped = Math.max(0, Math.min(maxIdx, idx));
    targetIdx = clamped;
    const goalTop = clamped * DRUM_ITEM_H;

    if (reduceMotion()) {
      stopGlide();
      viewport.scrollTop = goalTop;
      paint(true);
      return;
    }

    // Pause CSS scroll-snap during scripted glide so browser never fights the target
    viewport.style.scrollSnapType = 'none';
    if (glideRaf) return;

    function tick() {
      const cur = viewport.scrollTop;
      const dest = targetIdx * DRUM_ITEM_H;
      const diff = dest - cur;
      if (Math.abs(diff) <= 0.6) {
        viewport.scrollTop = dest;
        glideRaf = 0;
        viewport.style.scrollSnapType = '';
        paint(true);
        return;
      }
      viewport.scrollTop = cur + diff * 0.34;
      paint(true);
      glideRaf = requestAnimationFrame(tick);
    }
    glideRaf = requestAnimationFrame(tick);
  }

  function scrollToIdx(idx, smooth = true) {
    const clamped = Math.max(0, Math.min(maxIdx, idx));
    if (!smooth || reduceMotion()) {
      stopGlide();
      targetIdx = clamped;
      viewport.scrollTop = clamped * DRUM_ITEM_H;
      paint(true);
      return;
    }
    glideToIdx(clamped);
  }

  function stepBy(delta) {
    const base = glideRaf ? targetIdx : activeIdx;
    const next = Math.max(0, Math.min(maxIdx, base + delta));
    if (next === base) return;
    scrollToIdx(next, true);
  }

  function sync() {
    stopGlide();
    const desiredIdx = Math.max(0, values.indexOf(getCardValue(meta)));
    activeIdx = desiredIdx;
    targetIdx = desiredIdx;
    viewport.scrollTop = desiredIdx * DRUM_ITEM_H;
    viewport.setAttribute('aria-valuenow', String(values[desiredIdx]));
    viewport.setAttribute('aria-valuetext', `${values[desiredIdx]} ${meta.unit}`);
    updateSteppers();
    paint(false);
  }

  viewport.addEventListener('scroll', () => {
    if (glideRaf || rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      paint(true);
    });
  }, { passive: true });

  // Unlock audio on first pointer/key gesture inside the drum so ticks play immediately
  viewport.addEventListener('pointerdown', (e) => {
    ensureDrumAudio();
    stopGlide();
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    dragging = true;
    dragMoved = false;
    dragStartY = e.clientY;
    dragStartScroll = viewport.scrollTop;
  });

  // Velocity-adaptive wheel controller bound to the WHOLE card (matches desktop hit zone):
  // slow turn -> 1 notch, medium -> 2, fast flick -> 3, rapid spin -> 4
  const wheelHost = cardEl || viewport;
  wheelHost.addEventListener('wheel', (e) => {
    const raw = e.deltaY;
    if (!raw || e.ctrlKey) return;
    ensureDrumAudio();
    e.preventDefault();

    const dy = e.deltaMode === 1 ? raw * DRUM_ITEM_H : e.deltaMode === 2 ? raw * DRUM_ITEM_H * 3 : raw;
    const now = performance.now();

    let dir = 0;
    if (Math.abs(dy) >= 40) {
      dir = dy > 0 ? 1 : -1;
      wheelAccum = 0;
    } else {
      wheelAccum += dy;
      clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => { wheelAccum = 0; }, 140);
      if (Math.abs(wheelAccum) < 34) return;
      dir = wheelAccum > 0 ? 1 : -1;
      wheelAccum = 0;
    }

    const dt = lastWheelAt ? now - lastWheelAt : 999;
    const reversed = lastWheelDir !== 0 && dir !== lastWheelDir;
    lastWheelAt = now;
    lastWheelDir = dir;

    let step = 1;
    if (!reversed) {
      if (dt < 48) step = 4;
      else if (dt < 95) step = 3;
      else if (dt < 190) step = 2;
    }
    stepBy(dir * step);
  }, { passive: false });

  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dy = e.clientY - dragStartY;
    if (!dragMoved && Math.abs(dy) > 4) {
      dragMoved = true;
      viewport.classList.add('is-dragging');
    }
    if (dragMoved) {
      e.preventDefault();
      viewport.scrollTop = dragStartScroll - dy;
    }
  });

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    if (dragMoved) {
      viewport.classList.remove('is-dragging');
      const snappedIdx = Math.round(viewport.scrollTop / DRUM_ITEM_H);
      scrollToIdx(snappedIdx, true);
      setTimeout(() => { dragMoved = false; }, 0);
    }
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  items.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      if (dragMoved) return;
      scrollToIdx(idx, true);
    });
  });

  prevBtn?.addEventListener('click', () => { ensureDrumAudio(); stepBy(-1); });
  nextBtn?.addEventListener('click', () => { ensureDrumAudio(); stepBy(1); });

  viewport.addEventListener('keydown', (e) => {
    ensureDrumAudio();
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      stepBy(-3);
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      stepBy(3);
    } else if (e.key === 'Home') {
      e.preventDefault();
      scrollToIdx(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      scrollToIdx(maxIdx, true);
    }
  });

  drumRegistry.set(meta.key, { sync });
  sync();
}

function buildDrumCardHtml(meta, cards) {
  const { val, beers } = cards[meta.key];
  const itemsHtml = meta.values
    .map((v) => `<button type="button" class="vault-item${v === val ? ' is-active' : ''}" data-drum-val="${v}" tabindex="-1">${v}</button>`)
    .join('');

  return `
    <article class="pc-item is-vault" data-card-key="${meta.key}">
      <h3 class="pc-title">${escapeHtml(meta.title)}</h3>

      <div class="vault-drum" data-drum="${meta.key}">
        <div class="vault-knurl" aria-hidden="true"></div>
        <div class="vault-window">
          <div class="vault-lens" aria-hidden="true">
            <span class="vault-notch is-left">▸</span>
            <span class="vault-unit">${escapeHtml(meta.unit)}</span>
          </div>
          <div
            class="vault-viewport"
            role="spinbutton"
            tabindex="0"
            aria-label="${escapeHtml(meta.title)}: ${escapeHtml(meta.unit)}"
            aria-valuemin="${meta.values[0]}"
            aria-valuemax="${meta.values[meta.values.length - 1]}"
            aria-valuenow="${val}"
            aria-valuetext="${val} ${escapeHtml(meta.unit)}"
          >
            <div class="vault-spacer" aria-hidden="true"></div>
            ${itemsHtml}
            <div class="vault-spacer" aria-hidden="true"></div>
          </div>
        </div>
        <div class="vault-steppers">
          <button type="button" class="vault-step-btn vault-step-prev" aria-label="Меньше (${escapeHtml(meta.title)})">
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="vault-step-btn vault-step-next" aria-label="Больше (${escapeHtml(meta.title)})">
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </div>

      <div class="pc-foot">
        <div class="pc-price">
          <strong id="price-beers-${meta.key}">${formatBeerNum(beers)} ${beerWord(beers)}</strong>
          <span id="price-rub-${meta.key}">${formatRubInt(beers)}</span>
        </div>
        <button type="button" class="btn btn-gold btn-sm" data-pick-card="${meta.key}">Выбрать →</button>
      </div>
    </article>
  `;
}

function renderPriceList() {
  const grid = $('#price-grid');
  if (!grid) return;

  // Preserve mounted drum pickers across SSE & live rate updates
  if (grid.dataset.mounted === '1') {
    updatePriceCardsDom();
    return;
  }

  const cards = calcPriceCards();
  grid.innerHTML = `
    ${PRICE_CARDS_META.map((meta) => buildDrumCardHtml(meta, cards)).join('')}
    <article class="pc-item is-contract is-contract-bar">
      <div class="contract-meta">
        <span class="contract-star" aria-hidden="true">★</span>
        <h3 class="pc-title contract-title">Работа под ключ</h3>
        <span class="contract-badge">Пивной контракт</span>
      </div>
      <button type="button" class="btn btn-gold" data-pick-card="contract">Выбрать →</button>
    </article>
  `;
  grid.dataset.mounted = '1';

  const ratePill = $('#price-live-rate');
  if (ratePill) ratePill.textContent = `1 БП = ${formatRateLabel()}`;

  drumRegistry.clear();
  for (const meta of PRICE_CARDS_META) {
    const cardEl = $(`[data-card-key="${meta.key}"]`, grid);
    const drumEl = $(`[data-drum="${meta.key}"]`, grid);
    if (drumEl) mountVaultDrum(cardEl, drumEl, meta);
  }

  $$('[data-pick-card]', grid).forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.pickCard;
      const cur = calcPriceCards();
      const rateStr = formatRateLabel();
      if (kind === 'contract') {
        prefillAndOpenOrder('Работа под ключ (пивной контракт): ');
        return;
      }
      const entry = cur[kind];
      if (!entry) return;
      prefillAndOpenOrder(
        `${entry.meta.title} (${entry.val} ${entry.meta.unit}) — ${formatBeerNum(entry.beers)} ${beerWord(entry.beers)} ${formatRubInt(entry.beers)} (курс 1 БП = ${rateStr}).\n`,
      );
    });
  });
}

function renderSelectedFiles() {
  const ul = $('#selected-files-list');
  if (!state.selectedFiles.length) {
    ul.innerHTML = '';
    return;
  }
  ul.innerHTML = state.selectedFiles.map((entry, idx) => {
    const isImg = entry.file.type.startsWith('image/');
    const thumb = isImg && entry.previewUrl
      ? `<img src="${entry.previewUrl}" class="sel-file-thumb" alt="" />`
      : `<div class="sel-file-thumb">${escapeHtml(extBadge(entry.file.name))}</div>`;
    return `
      <li class="sel-file">
        ${thumb}
        <div class="sel-file-info">
          <div class="sel-file-name" title="${escapeHtml(entry.file.name)}">${escapeHtml(entry.file.name)}</div>
          <div class="sel-file-size">${escapeHtml(formatBytes(entry.file.size))}</div>
        </div>
        <button type="button" class="sel-file-rm" data-rm-idx="${idx}" title="Убрать файл">&times;</button>
      </li>
    `;
  }).join('');

  $$('.sel-file-rm', ul).forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rmIdx);
      const [removed] = state.selectedFiles.splice(idx, 1);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      renderSelectedFiles();
    });
  });
}

function addFiles(fileList) {
  const incoming = Array.from(fileList || []);
  for (const file of incoming) {
    if (state.selectedFiles.length >= 8) {
      showToast('Максимум 8 файлов в одной заявке', 'error');
      break;
    }
    if (file.size > 50 * 1024 * 1024) {
      showToast(`Файл "${file.name}" больше 50 МБ`, 'error');
      continue;
    }
    const previewUrl = file.type.startsWith('image/') ? URL.createObjectURL(file) : null;
    state.selectedFiles.push({ file, previewUrl });
  }
  renderSelectedFiles();
}

const JOKE_TAG = 'РОФЛ ЗАКАЗ';

function isJokeText(text) {
  return /(^|[\s|·,])рофл[\s-]?заказ/i.test(String(text || ''));
}

function stripJokeTag(text) {
  return String(text || '')
    .replace(/рофл[\s-]?заказ[\s·|—:-]*/gi, '')
    .trim();
}

function renderQueue() {
  const container = $('#queue-list');
  const list = [...state.activeOrders, ...state.rejectedOrders];

  if (!list.length) {
    container.innerHTML = `
      <div class="empty-state is-slim">
        <strong>Очередь пуста</strong>
        <button type="button" class="btn btn-crimson btn-sm" data-jump-order>Кинуть заказ</button>
      </div>
    `;
    $('[data-jump-order]', container)?.addEventListener('click', () => navigate('order'));
    return;
  }

  container.innerHTML = list.map((o) => {
    const isJoke = isJokeText(o.reply);
    const cleanReply = isJoke ? stripJokeTag(o.reply) : o.reply;
    return `
    <article class="minimal-row${isJoke ? ' is-joke' : ''}">
      <div class="mr-main">
        <strong class="mr-nick">${escapeHtml(o.customerName)}</strong>
        <span class="mr-req">${escapeHtml(o.request || 'Заявка')}</span>
        ${cleanReply ? `<span class="mr-reply">${escapeHtml(cleanReply)}</span>` : ''}
      </div>
      <div class="mr-side">
        ${isJoke ? '<span class="joke-chip">РОФЛ ЗАКАЗ</span>' : ''}
        ${o.status !== 'rejected' && o.beerPrice !== null && o.beerPrice !== undefined
          ? `<span class="mr-price">${formatBeerNum(o.beerPrice)} ${beerWord(o.beerPrice)}</span>`
          : ''
        }
        <span class="status-badge status-${escapeHtml(o.status)}">${escapeHtml(STATUS_LABELS[o.status] || o.status)}</span>
      </div>
    </article>
  `;
  }).join('');
}

function renderCompleted() {
  const container = $('#done-list');
  const list = state.completedOrders;

  if (!list.length) {
    container.innerHTML = `
      <div class="empty-state is-slim">
        <strong>Пока пусто</strong>
        <button type="button" class="btn btn-gold btn-sm" data-jump-order>Кинуть первый заказ</button>
      </div>
    `;
    $('[data-jump-order]', container)?.addEventListener('click', () => navigate('order'));
    return;
  }

  container.innerHTML = list.map((o) => `
    <article class="minimal-row is-done">
      <div class="mr-main">
        <strong class="mr-nick">${escapeHtml(o.customerName)}</strong>
        <span class="mr-req">${escapeHtml(o.request || 'Заявка')}</span>
      </div>
      <div class="mr-side is-beer">
        <strong>+${formatBeerNum(o.beerPrice || 0)} ${beerWord(o.beerPrice || 0)}</strong>
        ${tinyCanSvg()}
      </div>
    </article>
  `).join('');
}

// ---------------- Admin ----------------
async function checkAdminAuthAndLoad() {
  try {
    const res = await fetch('/api/admin/me', { cache: 'no-store' });
    const data = await res.json();
    state.adminAuthenticated = Boolean(data.authenticated);
  } catch {
    state.adminAuthenticated = false;
  }

  $('#admin-login-form').hidden = state.adminAuthenticated;
  $('#admin-panel').hidden = !state.adminAuthenticated;

  if (state.adminAuthenticated) {
    await fetchAdminOrders();
  }
}

async function fetchAdminOrders() {
  const res = await fetch('/api/admin/orders', { cache: 'no-store' });
  if (res.status === 401) {
    state.adminAuthenticated = false;
    $('#admin-login-form').hidden = false;
    $('#admin-panel').hidden = true;
    return;
  }
  const data = await res.json();
  state.adminOrders = data.orders || [];
  state.stats = data.stats;
  state.priceList = data.priceList || state.priceList;
  state.settings = data.settings || state.settings;
  state.usingDefaultPassword = Boolean(data.usingDefaultPassword);
  renderAdminPanel();
  renderStatsAndSettings();
  renderPriceList();
}

function renderAdminPanel() {
  const s = state.stats || { totalBeers: 0, pendingCount: 0, completedCount: 0, demoCount: 0 };
  $('#admin-quick-stats').innerHTML = `
    <span>В банке: <strong>${formatBeerNum(s.totalBeers)} ${beerWord(s.totalBeers)}</strong></span>
    <span>На оценке: <strong>${s.pendingCount}</strong></span>
    <span>Выполнено: <strong>${s.completedCount}</strong></span>
    <span>Всего: <strong>${state.adminOrders.length}</strong></span>
  `;
  $('#btn-clear-demo').hidden = !(s.demoCount > 0);
  $('#default-pw-banner').hidden = !state.usingDefaultPassword;

  const q = state.adminSearch.trim().toLowerCase();
  const list = state.adminOrders.filter((o) => {
    if (state.adminFilter !== 'all' && o.status !== state.adminFilter) return false;
    if (!q) return true;
    return [o.code, o.customerName, o.contact, o.workTypeLabel, o.description].some((f) =>
      String(f || '').toLowerCase().includes(q),
    );
  });

  const container = $('#admin-orders-list');
  if (!list.length) {
    container.innerHTML = `<div class="empty-state"><strong>Заказов по этому фильтру нет</strong><p>Когда кто-то из чата пришлёт файлы — заявка появится здесь.</p></div>`;
    return;
  }

  container.innerHTML = list.map((o) => {
    const href = contactHref(o.contact);
    const contactEl = href
      ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="contact-chip">${escapeHtml(o.contact)} ↗</a>`
      : `<button type="button" class="contact-chip" data-copy-contact="${escapeHtml(o.contact)}">${escapeHtml(o.contact)}</button>`;

    const filesHtml = (o.files || []).length
      ? o.files.map((f) => {
          const url = `/api/admin/orders/${encodeURIComponent(o.id)}/files/${encodeURIComponent(f.id)}`;
          const canPreview = ['image', 'pdf'].includes(f.kind);
          return `
            <div class="admin-file-item">
              <div class="admin-file-meta">
                <div class="admin-file-name" title="${escapeHtml(f.originalName)}">${escapeHtml(f.originalName)} (${formatBytes(f.size)})</div>
                <div class="admin-file-scan">Скан: ${escapeHtml(f.scan?.summary || 'OK')}</div>
              </div>
              <div class="admin-file-actions">
                ${canPreview ? `<button type="button" class="btn btn-gold btn-sm" data-preview-url="${url}?inline=1" data-preview-download="${url}" data-preview-kind="${f.kind}" data-preview-title="${escapeHtml(f.originalName)}">Открыть</button>` : ''}
                <a class="btn btn-outline btn-sm" href="${url}" download>Скачать</a>
                <button type="button" class="btn btn-sm btn-file-del" data-del-file="${escapeHtml(f.id)}" data-del-file-name="${escapeHtml(f.originalName)}" title="Удалить только этот файл">×</button>
              </div>
            </div>
          `;
        }).join('')
      : (o.demoFileSummaries?.length
          ? `<div class="scan-pills">${o.demoFileSummaries.map((sItem) => `<span class="scan-pill">Демо-файл: ${escapeHtml(sItem)}</span>`).join('')}</div>`
          : `<div class="field-hint">Файлы не прикреплены</div>`);

    const priceVal = o.beerPrice !== null && o.beerPrice !== undefined ? o.beerPrice : '';

    const isGeneric = !o.workTypeLabel || o.workTypeLabel === 'Заявка';
    const isJoke = isJokeText(o.adminNote);
    const adminTitle = isGeneric && o.description
      ? o.description.slice(0, 80) + (o.description.length > 80 ? '…' : '')
      : (o.workTypeLabel || 'Заявка');
    const adminDesc = isGeneric && o.description && o.description.length <= 80 ? '' : (o.description || '');

    return `
      <article class="admin-order-card${isJoke ? ' is-joke' : ''}" data-order-id="${escapeHtml(o.id)}">
        <div>
          <div class="admin-order-head">
            <span class="order-code">${escapeHtml(o.code)}</span>
            <span class="status-badge status-${escapeHtml(o.status)}">${escapeHtml(STATUS_LABELS[o.status] || o.status)}</span>
            ${isJoke ? '<span class="joke-chip">РОФЛ ЗАКАЗ</span>' : ''}
            ${o.urgent ? '<span class="urgent-chip">СРОЧНО</span>' : ''}
            ${o.isDemo ? '<span class="demo-chip">ДЕМО</span>' : ''}
            <span class="order-date">${escapeHtml(formatDateRu(o.createdAt))}</span>
          </div>
          <h3 class="order-title">${escapeHtml(adminTitle)}</h3>
          <div class="order-customer" style="margin:5px 0 8px;">
            Заказчик: <strong>${escapeHtml(o.customerName)}</strong> · ${contactEl}
            ${o.deadline ? ` · Срок: <strong>${escapeHtml(formatShortDate(o.deadline))}</strong>` : ''}
          </div>
          ${o.beerPreference ? `<div class="field-hint" style="margin-bottom:6px;">Предпочтение по пиву: <strong>${escapeHtml(o.beerPreference)}</strong></div>` : ''}
          ${adminDesc ? `<p class="order-desc">${escapeHtml(adminDesc)}</p>` : ''}
          <div class="admin-files-box">${filesHtml}</div>
        </div>

        <div class="admin-controls">
          <div class="price-assign-row">
            <label style="font-size:0.82rem;font-weight:900;">Цена (банок):</label>
            <input type="number" step="0.5" min="0" max="999" class="js-price-input" value="${escapeHtml(priceVal)}" placeholder="?" />
            <button type="button" class="quick-beer-btn" data-set-price="1">1</button>
            <button type="button" class="quick-beer-btn" data-set-price="2">2</button>
            <button type="button" class="quick-beer-btn" data-set-price="3">3</button>
            <button type="button" class="quick-beer-btn" data-set-price="6">6</button>
          </div>

          <textarea class="admin-note-input js-note-input" placeholder="Ответ заказчику (берусь/нет, что поправил, какое пиво купить)">${escapeHtml(o.adminNote || '')}</textarea>

          <label class="paid-toggle-label">
            <input type="checkbox" class="js-paid-check" ${o.paid ? 'checked' : ''} />
            Пиво уже передано / оплачено
          </label>

          <div class="admin-action-row">
            <button type="button" class="btn btn-outline btn-sm" data-action="save">Сохранить</button>
            <button type="button" class="btn btn-gold btn-sm" data-action="in_progress">Берусь</button>
            <button type="button" class="btn btn-olive btn-sm" data-action="completed">Исполнено ✓</button>
            ${o.status !== 'rejected' ? `<button type="button" class="btn btn-outline btn-sm btn-reject" data-action="rejected">Не берусь</button>` : ''}
            <button type="button" class="btn btn-outline btn-sm btn-joke${isJoke ? ' is-active' : ''}" data-action="toggle_joke" title="Пометить или снять пометку «Рофл заказ»">${isJoke ? 'Снять рофл' : 'Рофл заказ'}</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="copy_reply" title="Скопировать готовый ответ для VK/TG">Ответ для чата</button>
            <button type="button" class="btn btn-danger btn-sm" data-action="delete" title="Удалить навсегда">Удалить</button>
          </div>
        </div>
      </article>
    `;
  }).join('');

  // Bind admin card handlers
  $$('.admin-order-card', container).forEach((card) => {
    const id = card.dataset.orderId;
    const priceInput = $('.js-price-input', card);
    const noteInput = $('.js-note-input', card);
    const paidCheck = $('.js-paid-check', card);

    $$('.quick-beer-btn', card).forEach((qb) => {
      qb.addEventListener('click', () => {
        priceInput.value = qb.dataset.setPrice;
      });
    });

    $('[data-copy-contact]', card)?.addEventListener('click', (e) => {
      copyText(e.currentTarget.dataset.copyContact, 'Контакт скопирован!');
    });

    $$('[data-preview-url]', card).forEach((btn) => {
      btn.addEventListener('click', () => {
        openPreviewModal(btn.dataset.previewTitle, btn.dataset.previewUrl, btn.dataset.previewDownload, btn.dataset.previewKind);
      });
    });

    $$('[data-del-file]', card).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fileId = btn.dataset.delFile;
        const fname = btn.dataset.delFileName;
        if (!confirm(`Удалить файл «${fname}» с диска? Сама заявка и счётчик пива останутся.`)) return;
        const res = await adminFetch(`/api/admin/orders/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`, {
          method: 'DELETE',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return showToast(data.error || 'Не удалось удалить файл', 'error');
        showToast('Файл удалён, заявка сохранена', 'success');
        await Promise.all([fetchAdminOrders(), fetchPublicState()]);
      });
    });

    $$('[data-action]', card).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const action = btn.dataset.action;
        const orderObj = state.adminOrders.find((item) => item.id === id);
        if (action === 'copy_reply') {
          const p = priceInput.value !== '' ? Number(priceInput.value) : orderObj?.beerPrice;
          const note = noteInput.value.trim();
          const code = orderObj?.code || '';
          const status = orderObj?.status || 'pending';
          const pricePhrase = p !== null && p !== undefined && Number.isFinite(p)
            ? `${formatBeerNum(p)} ${beerWord(p)} пива`
            : '';
          let msg = `${code}: `;
          if (status === 'completed') {
            msg += pricePhrase ? `исполнено — ${pricePhrase}` : 'исполнено';
          } else if (status === 'rejected') {
            msg += 'не берусь';
          } else {
            msg += pricePhrase ? `берусь — ${pricePhrase}` : 'берусь';
          }
          if (note) msg += `. ${note}`;
          copyText(msg, 'Ответ для VK/TG скопирован!');
          return;
        }
        if (action === 'delete') {
          if (!confirm('Удалить этот заказ и все его файлы навсегда?')) return;
          const res = await adminFetch(`/api/admin/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            return showToast(err.error || 'Не удалось удалить', 'error');
          }
          showToast('Заказ удалён', 'info');
          await Promise.all([fetchAdminOrders(), fetchPublicState()]);
          return;
        }

        let nextNote = noteInput.value;
        if (action === 'toggle_joke') {
          if (isJokeText(nextNote)) {
            nextNote = stripJokeTag(nextNote);
          } else {
            const trimmed = nextNote.trim();
            nextNote = trimmed ? `${JOKE_TAG} · ${trimmed}` : JOKE_TAG;
          }
          noteInput.value = nextNote;
        }

        const payload = {
          revision: orderObj?.revision,
          beerPrice: priceInput.value === '' ? null : priceInput.value,
          adminNote: nextNote,
          paid: paidCheck.checked,
        };
        if (action !== 'save' && action !== 'toggle_joke') payload.status = action;

        const res = await adminFetch(`/api/admin/orders/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 409) {
            showToast(data.error || 'Заказ уже изменился — обновляю список', 'error');
            await Promise.all([fetchAdminOrders(), fetchPublicState()]);
            return;
          }
          return showToast(data.error || 'Не удалось обновить заказ', 'error');
        }
        if (data.completedNow) {
          celebrateBeerBurst(btn, 18);
          showToast(`Готово! +${formatBeerNum(data.order.beerPrice)} ${beerWord(data.order.beerPrice)} в счётчик!`, 'success');
        } else {
          showToast('Заказ обновлён', 'success');
        }
        await Promise.all([fetchAdminOrders(), fetchPublicState()]);
      });
    });
  });
}

// ---------------- Modals ----------------
function openPreviewModal(title, inlineUrl, downloadUrl, kind) {
  $('#preview-modal-title').textContent = title;
  $('#preview-download-link').href = downloadUrl;
  const body = $('#preview-modal-body');
  if (kind === 'image') {
    body.innerHTML = `<img src="${escapeHtml(inlineUrl)}" alt="${escapeHtml(title)}" />`;
  } else {
    body.innerHTML = `<iframe src="${escapeHtml(inlineUrl)}" title="${escapeHtml(title)}"></iframe>`;
  }
  $('#preview-modal').hidden = false;
}

function openSettingsModal() {
  const cfg = state.settings || {};
  $('#s-accepting').checked = cfg.accepting !== false;
  $('#s-goal').value = cfg.beerGoal || 30;
  $('#s-banner').value = cfg.bannerText || '';
  $('#s-footer').value = cfg.footerNote || '';
  $('#s-new-password').value = '';

  const rowsWrap = $('#settings-price-rows');
  rowsWrap.innerHTML = state.priceList.map((item) => `
    <div class="settings-price-row" data-id="${escapeHtml(item.id)}" data-addon="${item.isAddon ? '1' : '0'}">
      <input type="text" class="js-sp-title" value="${escapeHtml(item.title)}" placeholder="Название услуги" />
      <input type="number" step="0.5" min="0" max="999" class="js-sp-beers" value="${escapeHtml(item.beers)}" />
      <input type="text" class="js-sp-note" value="${escapeHtml(item.note || '')}" placeholder="Приписка" />
    </div>
  `).join('');

  $('#settings-modal').hidden = false;
}

// ---------------- Event Bindings ----------------
function initEvents() {
  // Route buttons
  $$('[data-route]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(el.dataset.route);
    });
  });

  window.addEventListener('hashchange', () => {
    const h = window.location.hash.replace(/^#/, '');
    if (ROUTES.has(h)) navigate(h, { updateHash: false });
  });

  // Sound toggle for vault drum ratchet click
  syncDrumSoundBtn();
  $('#btn-drum-sound')?.addEventListener('click', () => {
    drumSoundEnabled = !drumSoundEnabled;
    try {
      localStorage.setItem(SOUND_STORAGE_KEY, drumSoundEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    syncDrumSoundBtn();
    if (drumSoundEnabled) {
      ensureDrumAudio();
      playDrumTick(1);
    }
  });

  // Live 1 БП exchange rate sync for the interactive vault price cards
  window.addEventListener('bp:rate', (e) => {
    const next = Number(e.detail?.rate);
    if (Number.isFinite(next) && next > 0 && next !== state.bpRate) {
      state.bpRate = next;
      updatePriceCardsDom();
    }
  });

  // Interactive goal milestones (25 / 50 / 75 / 100):
  // unlocked -> replay celebration; locked -> friendly tease; preview mode -> jump straight there!
  function setPreviewDockOpen(open) {
    const dock = $('#preview-dock');
    if (dock) dock.hidden = !open;
    if (!open) {
      applyPreviewVal('real', false);
    }
  }

  function applyPreviewVal(rawVal, fireFx = true) {
    const goal = Math.max(1, Number(state.stats?.beerGoal || state.settings?.beerGoal) || 100);
    $$('.preview-chip').forEach((c) => c.classList.toggle('is-active', c.dataset.previewVal === rawVal));
    if (rawVal === 'real') {
      state.previewBeers = null;
      state.lastDisplayedBeers = state.stats?.totalBeers ?? null;
      hideMisatoPopup();
      renderStatsAndSettings();
      return;
    }
    const pct = Number(rawVal);
    if (!Number.isFinite(pct)) return;
    state.previewBeers = Math.round((goal * pct) / 100);
    renderStatsAndSettings();
    if (fireFx) {
      triggerMilestone(pct, $(`[data-mark="${pct}"]`));
    }
  }

  $$('.goal-mark-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pct = Number(btn.dataset.mark);
      const goal = Math.max(1, Number(state.stats?.beerGoal || state.settings?.beerGoal) || 100);
      const current = state.previewBeers !== null ? state.previewBeers : (Number(state.stats?.totalBeers) || 0);
      const targetBeers = Math.round((goal * pct) / 100);
      if (state.previewBeers !== null || current >= targetBeers) {
        triggerMilestone(pct, btn);
      } else {
        const left = Math.max(0, Math.round((targetBeers - current) * 10) / 10);
        showMisatoPopup(
          `${targetBeers} / ${goal}`,
          `Ещё закрыто — осталось накопить ${formatBeerNum(left)} ${beerWord(left)}.`,
          false,
        );
      }
    });
  });
  $('#misato-popup-close')?.addEventListener('click', hideMisatoPopup);

  // Preview dock bindings (memory-only, zero DB writes)
  $$('.preview-chip').forEach((chip) => {
    chip.addEventListener('click', () => applyPreviewVal(chip.dataset.previewVal, true));
  });
  $('#preview-dock-close')?.addEventListener('click', () => setPreviewDockOpen(false));
  $('#btn-open-preview')?.addEventListener('click', () => {
    setPreviewDockOpen(true);
    navigate('home');
  });
  if (new URLSearchParams(window.location.search).get('preview') === '1') {
    setPreviewDockOpen(true);
  }

  // Hero beer can tap easter egg
  $('#hero-can-btn').addEventListener('click', (e) => {
    celebrateBeerBurst(e.currentTarget, 16);
    const total = state.stats?.totalBeers ?? 0;
    const phrases = [
      `Дзынь! В банке уже ${formatBeerNum(total)} ${beerWord(total)}!`,
      'Охлаждается по ГОСТу и СТО САФУ...',
      'Пшшш! Ещё бы одну за нормоконтроль!',
      'Светлое или нефильтованное? Главное — 0.5л!',
    ];
    showToast(phrases[Math.floor(Math.random() * phrases.length)], 'info');
  });

  // Hide mascot container gracefully if image failed to load
  $('#mascot-img')?.addEventListener('error', () => {
    $('#pitch-mascot').hidden = true;
  });

  // Share link
  $('#btn-share-link').addEventListener('click', () => {
    const url = `${window.location.origin}/#home`;
    copyText(url, 'Ссылка для чата скопирована!');
  });

  // Order form interactions
  const dropzone = $('#file-dropzone');
  $('#btn-pick-files').addEventListener('click', () => $('#input-files').click());
  $('#btn-scan-camera').addEventListener('click', () => $('#input-camera').click());
  $('#input-files').addEventListener('change', (e) => {
    addFiles(e.target.files);
    e.target.value = '';
  });
  $('#input-camera').addEventListener('change', (e) => {
    addFiles(e.target.files);
    e.target.value = '';
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    dropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evtName) => {
    dropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });
  dropzone.addEventListener('drop', (e) => {
    if (e.dataTransfer?.files?.length) addFiles(e.dataTransfer.files);
  });

  // Clipboard screenshot paste (Ctrl+V) while on Order view!
  window.addEventListener('paste', (e) => {
    if (state.route !== 'order') return;
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = [];
    for (const item of items) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          const ext = f.type.split('/')[1] || 'png';
          const named = new File([f], `scan_${Date.now()}.${ext}`, { type: f.type });
          pastedFiles.push(named);
        }
      }
    }
    if (pastedFiles.length) {
      addFiles(pastedFiles);
      showToast(`Вставлен скан (${pastedFiles.length}) из буфера!`, 'success');
    }
  });

  // Submit order
  $('#order-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btn-submit-order');
    const fd = new FormData();
    fd.append('customerName', $('#f-name').value.trim());
    fd.append('contact', $('#f-contact').value.trim());
    fd.append('description', $('#f-desc').value.trim());
    fd.append('urgent', $('#f-urgent')?.checked ? 'true' : 'false');
    fd.append('website', $('#f-website')?.value || '');
    for (const entry of state.selectedFiles) {
      fd.append('files', entry.file);
    }

    btn.disabled = true;
    btn.textContent = 'Отправляю...';
    try {
      const res = await fetch('/api/orders', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Не удалось отправить заказ', 'error');
        return;
      }

      // Reset form & show stamped receipt
      for (const entry of state.selectedFiles) {
        if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
      }
      state.selectedFiles = [];
      renderSelectedFiles();
      $('#order-form').reset();

      $('#receipt-code').textContent = data.order.code;
      $('#receipt-meta').textContent = data.order.request || 'Заказ улетел мастеру';
      $('#order-form').hidden = true;
      $('#order-receipt').hidden = false;

      celebrateBeerBurst($('#receipt-code'), 14);
      showToast(`Заказ ${data.order.code} улетел мастеру!`, 'success');
      await fetchPublicState();
    } catch {
      showToast('Сетевая ошибка — проверь, запущен ли сервер', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Кинуть заказ';
    }
  });

  $('#btn-copy-code').addEventListener('click', () => {
    copyText($('#receipt-code').textContent, 'Код заказа скопирован!');
  });
  $('#btn-new-order').addEventListener('click', () => {
    $('#order-receipt').hidden = true;
    $('#order-form').hidden = false;
  });

  // Admin login
  $('#admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#admin-password-input').value;
    const res = await adminFetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast(data.error || 'Неверный пароль', 'error');
      return;
    }
    $('#admin-password-input').value = '';
    state.adminAuthenticated = true;
    $('#admin-login-form').hidden = true;
    $('#admin-panel').hidden = false;
    showToast('Добро пожаловать, мастер!', 'success');
    await fetchAdminOrders();
  });

  $('#btn-toggle-accepting').addEventListener('click', async () => {
    const next = state.settings?.accepting === false;
    const res = await adminFetch('/api/admin/accepting', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accepting: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(data.error || 'Не удалось переключить приём', 'error');
    showToast(next ? 'Приём заявок снова открыт!' : 'Приём заявок поставлен на паузу', 'info');
    await Promise.all([fetchAdminOrders(), fetchPublicState()]);
  });

  $('#btn-admin-logout').addEventListener('click', async () => {
    await adminFetch('/api/admin/logout', { method: 'POST' });
    state.adminAuthenticated = false;
    $('#admin-login-form').hidden = false;
    $('#admin-panel').hidden = true;
    showToast('Вышли из кабинета мастера', 'info');
  });

  $('#btn-clear-demo').addEventListener('click', async () => {
    if (!confirm('Удалить все демо-заказы, чтобы счётчик начался с нуля перед отправкой ссылки в чат?')) return;
    const res = await adminFetch('/api/admin/clear-demo', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(data.error || 'Ошибка очистки', 'error');
    showToast(`Удалено демо-заказов: ${data.removedCount}`, 'success');
    await Promise.all([fetchAdminOrders(), fetchPublicState()]);
  });

  $$('#admin-filters .pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.adminFilter = pill.dataset.filter;
      $$('#admin-filters .pill').forEach((p) => p.classList.toggle('is-active', p === pill));
      renderAdminPanel();
    });
  });
  $('#admin-search').addEventListener('input', (e) => {
    state.adminSearch = e.target.value;
    renderAdminPanel();
  });

  // Modals
  $('#btn-open-settings').addEventListener('click', openSettingsModal);
  $$('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).hidden = true;
    });
  });
  $$('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.hidden = true;
    });
  });

  $('#btn-save-settings').addEventListener('click', async () => {
    const priceList = $$('.settings-price-row').map((row) => ({
      id: row.dataset.id,
      title: $('.js-sp-title', row).value.trim(),
      beers: Number($('.js-sp-beers', row).value) || 0,
      note: $('.js-sp-note', row).value.trim(),
      isAddon: row.dataset.addon === '1',
    }));
    const res = await adminFetch('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accepting: $('#s-accepting').checked,
        beerGoal: Number($('#s-goal').value) || 30,
        bannerText: $('#s-banner').value.trim(),
        footerNote: $('#s-footer').value.trim(),
        priceList,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(data.error || 'Не удалось сохранить настройки', 'error');
    $('#settings-modal').hidden = true;
    showToast('Настройки и прайс-лист сохранены!', 'success');
    await Promise.all([fetchAdminOrders(), fetchPublicState()]);
  });

  $('#btn-change-password').addEventListener('click', async () => {
    const newPassword = $('#s-new-password').value.trim();
    const res = await adminFetch('/api/admin/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return showToast(data.error || 'Ошибка смены пароля', 'error');
    $('#s-new-password').value = '';
    state.usingDefaultPassword = false;
    $('#default-pw-banner').hidden = true;
    showToast('Пароль мастера обновлён!', 'success');
  });
}

// ---------------- Boot ----------------
(async function init() {
  initEvents();
  const initialHash = window.location.hash.replace(/^#/, '');
  await fetchPublicState();
  connectSSE();
  if (ROUTES.has(initialHash) && initialHash !== 'home') {
    navigate(initialHash, { updateHash: false, scrollTop: false });
  }
})();
