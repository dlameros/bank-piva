/* =====================================================================
   БАНК ПИВА — Beer Currency Exchange Widget (1 БП = 0.5Л)
   Zero-dependency ES module · safe DOM creation · no innerHTML
   ===================================================================== */

const SVG_NS = 'http://www.w3.org/2000/svg';
const PACK_SIZE = 6;
const MIN_RATE = 94.0;
const MAX_RATE = 112.0;
const MEAN_RATE = 101.8;
const INITIAL_RATE = 102.4;
const DRIFT_INTERVAL_MS = 3500;
const TWEEN_DURATION_MS = 620;
const MAX_INPUT_VALUE = 1000000;
const PRESETS_CANS = [2, 6, 10, 20];

/* Fixed normalized relative offsets for rich, authentic-looking curves */
const HISTORY_7D_OFFSETS = [
  100.0, 99.6, 100.3, 100.9, 100.2, 99.3, 99.9,
  100.6, 101.4, 101.0, 100.5, 101.7, 102.2, 101.9,
];

const HISTORY_30D_OFFSETS = [
  98.6, 99.1, 99.8, 99.4, 98.3, 97.6, 98.2, 99.0, 99.7, 100.4,
  99.9, 99.2, 98.4, 97.9, 98.7, 99.5, 100.3, 101.1, 100.8, 100.1,
  99.6, 100.5, 101.2, 100.4, 99.5, 100.2, 101.3, 102.0, 101.8,
];

const shortDateFmt = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
});

const intFmt = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 0,
});

const dec1Fmt = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const dec1TrimFmt = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function createSvgEl(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, val] of Object.entries(attrs)) {
      el.setAttribute(key, String(val));
    }
  }
  return el;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function formatShortDate(date) {
  return shortDateFmt.format(date).replace(/\.$/, '');
}

function formatRubValue(value) {
  return dec1Fmt.format(value);
}

function formatRubInput(value) {
  const rounded = Math.round(value * 10) / 10;
  if (!Number.isFinite(rounded) || rounded <= 0) return '0';
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return String(Math.round(rounded));
  }
  return dec1TrimFmt.format(rounded).replace(/\s/g, '');
}

function formatCansInput(value) {
  const rounded = Math.round(value * 10) / 10;
  if (!Number.isFinite(rounded) || rounded <= 0) return '0';
  return dec1TrimFmt.format(rounded).replace(/\s/g, '');
}

function parseLocalizedNumber(raw) {
  if (typeof raw !== 'string') return NaN;
  const cleaned = raw.replace(/[\s\u00A0\u202F]/g, '').replace(',', '.');
  if (cleaned === '' || cleaned === '.') return NaN;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return NaN;
  return Math.min(num, MAX_INPUT_VALUE);
}

function pluralizeCans(value) {
  const abs = Math.abs(value);
  const isInt = Math.abs(abs - Math.round(abs)) < 1e-6;
  const n = isInt ? Math.round(abs) : Math.floor(abs);
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (isInt) {
    if (mod100 >= 11 && mod100 <= 14) return 'банок';
    if (mod10 === 1) return 'банка';
    if (mod10 >= 2 && mod10 <= 4) return 'банки';
    return 'банок';
  }
  if (n === 0) return 'банки';
  if (mod100 >= 11 && mod100 <= 14) return 'банок';
  if (mod10 >= 1 && mod10 <= 4) return 'банки';
  return 'банок';
}

function buildSeries(period, liveRate) {
  const now = new Date();
  const points = [];
  if (period === '7d') {
    const count = HISTORY_7D_OFFSETS.length;
    for (let i = 0; i < count; i++) {
      const hoursAgo = (count - i) * 12;
      const dt = new Date(now.getTime() - hoursAgo * 3600 * 1000);
      const isMorning = dt.getHours() < 12;
      const label = `${formatShortDate(dt)}, ${isMorning ? 'утро' : 'вечер'}`;
      points.push({
        label,
        axisLabel: formatShortDate(dt),
        value: HISTORY_7D_OFFSETS[i],
        isLive: false,
      });
    }
  } else {
    const count = HISTORY_30D_OFFSETS.length;
    for (let i = 0; i < count; i++) {
      const daysAgo = count - i;
      const dt = new Date(now.getTime() - daysAgo * 86400 * 1000);
      const short = formatShortDate(dt);
      points.push({
        label: short,
        axisLabel: short,
        value: HISTORY_30D_OFFSETS[i],
        isLive: false,
      });
    }
  }
  points.push({
    label: `${formatShortDate(now)} · сейчас`,
    axisLabel: 'Сейчас',
    value: liveRate,
    isLive: true,
  });
  return points;
}

/* Fritsch-Carlson monotone cubic spline: smooth with zero overshoot */
function buildSmoothLinePath(coords) {
  const n = coords.length;
  if (n === 0) return '';
  if (n === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  if (n === 2) {
    return (
      `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)} ` +
      `L ${coords[1].x.toFixed(2)} ${coords[1].y.toFixed(2)}`
    );
  }

  const dx = new Array(n - 1);
  const dy = new Array(n - 1);
  const slopes = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = coords[i + 1].x - coords[i].x;
    dy[i] = coords[i + 1].y - coords[i].y;
    slopes[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-9) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * a * slopes[i];
        tangents[i + 1] = tau * b * slopes[i];
      }
    }
  }

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = coords[i].x + h;
    const cp1y = coords[i].y + tangents[i] * h;
    const cp2x = coords[i + 1].x - h;
    const cp2y = coords[i + 1].y - tangents[i + 1] * h;
    d +=
      ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)},` +
      ` ${cp2x.toFixed(2)} ${cp2y.toFixed(2)},` +
      ` ${coords[i + 1].x.toFixed(2)} ${coords[i + 1].y.toFixed(2)}`;
  }
  return d;
}

function nextDriftRate(current) {
  const reversion = (MEAN_RATE - current) * 0.14;
  const shock = (Math.random() - 0.5) * 1.15;
  let candidate = current + reversion + shock;
  /* Ensure gentle visible motion while respecting strict bounds */
  if (Math.abs(candidate - current) < 0.1) {
    candidate += Math.random() < 0.5 ? -0.2 : 0.2;
  }
  return round1(clamp(candidate, MIN_RATE, MAX_RATE));
}

let uniqueIdCounter = 0;

export function initExchange(containerEl) {
  if (!containerEl || !(containerEl instanceof Element)) return null;
  if (containerEl.dataset.bxInitialized === '1') return null;
  containerEl.dataset.bxInitialized = '1';

  uniqueIdCounter += 1;
  const gradId = `bx-area-grad-${uniqueIdCounter}`;
  const convTitleId = `bx-conv-title-${uniqueIdCounter}`;
  const rubInputId = `bx-rub-input-${uniqueIdCounter}`;
  const cansInputId = `bx-cans-input-${uniqueIdCounter}`;

  const reducedMotionMQ =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;

  const state = {
    period: '7d',
    targetRate: INITIAL_RATE,
    displayRate: INITIAL_RATE,
    series: buildSeries('7d', INITIAL_RATE),
    anchor: 'cans', // 'cans' | 'rub' (beer is primary currency)
    cansAmount: 6,
    rubAmount: round1(6 * INITIAL_RATE),
    hoverIndex: null,
    chartWidth: 420,
    chartHeight: 128,
    coords: [],
    rafId: null,
    driftTimerId: null,
    tickResetTimerId: null,
    destroyed: false,
    reducedMotion: Boolean(reducedMotionMQ && reducedMotionMQ.matches),
    swapFlipped: false,
  };

  /* ---------------- Build DOM Structure ---------------- */
  const card = createEl('section', 'bx-card');
  card.setAttribute('aria-label', 'Курс банки пива и конвертер');

  /* Left Column: Ticker & Chart */
  const tickerCol = createEl('div', 'bx-ticker');

  const head = createEl('div', 'bx-head');
  const eyebrow = createEl('span', 'bx-eyebrow');
  const liveDot = createEl('span', 'bx-live-dot');
  liveDot.setAttribute('aria-hidden', 'true');
  eyebrow.append(liveDot, document.createTextNode('КУРС 1 БП'));

  const periodsGroup = createEl('div', 'bx-periods');
  periodsGroup.setAttribute('role', 'group');
  periodsGroup.setAttribute('aria-label', 'Период графика');

  const btn7d = createEl('button', 'bx-period-btn is-active', '7Д');
  btn7d.type = 'button';
  btn7d.setAttribute('aria-pressed', 'true');
  btn7d.dataset.period = '7d';

  const btn30d = createEl('button', 'bx-period-btn', '30Д');
  btn30d.type = 'button';
  btn30d.setAttribute('aria-pressed', 'false');
  btn30d.dataset.period = '30d';

  periodsGroup.append(btn7d, btn30d);
  head.append(eyebrow, periodsGroup);

  const rateRow = createEl('div', 'bx-rate-row');
  const rateEl = createEl('span', 'bx-rate');
  rateEl.setAttribute('aria-live', 'off');
  const rateNumEl = createEl('span', 'bx-rate-num', formatRubValue(state.displayRate));
  const rateUnitEl = createEl('span', 'bx-rate-unit', '₽');
  rateEl.append(rateNumEl, rateUnitEl);

  const deltaEl = createEl('span', 'bx-delta bx-delta--up', '▲ +2,4%');
  rateRow.append(rateEl, deltaEl);

  /* Chart Wrap + Inline SVG */
  const chartWrap = createEl('div', 'bx-chart-wrap');
  const svg = createSvgEl('svg', {
    class: 'bx-chart',
    tabindex: '0',
    role: 'img',
    'aria-label': 'График курса банки пива',
  });

  const defs = createSvgEl('defs');
  const grad = createSvgEl('linearGradient', {
    id: gradId,
    x1: '0',
    y1: '0',
    x2: '0',
    y2: '1',
  });
  grad.append(
    createSvgEl('stop', { offset: '0%', 'stop-color': '#F0C156', 'stop-opacity': '0.46' }),
    createSvgEl('stop', { offset: '62%', 'stop-color': '#F0C156', 'stop-opacity': '0.16' }),
    createSvgEl('stop', { offset: '100%', 'stop-color': '#F0C156', 'stop-opacity': '0.02' }),
  );
  defs.appendChild(grad);

  const gridGroup = createSvgEl('g');
  const gridLines = [];
  const yLabels = [];
  for (let i = 0; i < 3; i++) {
    const line = createSvgEl('line', { class: 'bx-grid-line' });
    const label = createSvgEl('text', { class: 'bx-axis-label', 'text-anchor': 'end' });
    gridLines.push(line);
    yLabels.push(label);
    gridGroup.append(line, label);
  }

  const xLabelsGroup = createSvgEl('g');
  const xLabelStart = createSvgEl('text', { class: 'bx-axis-label', 'text-anchor': 'start' });
  const xLabelMid = createSvgEl('text', { class: 'bx-axis-label', 'text-anchor': 'middle' });
  const xLabelEnd = createSvgEl('text', { class: 'bx-axis-label', 'text-anchor': 'end' });
  xLabelsGroup.append(xLabelStart, xLabelMid, xLabelEnd);

  const areaPath = createSvgEl('path', {
    class: 'bx-area-path',
    fill: `url(#${gradId})`,
  });
  const linePath = createSvgEl('path', { class: 'bx-line-path' });

  const liveRing = createSvgEl('circle', { class: 'bx-live-ring', r: '5.5' });
  const liveDotSvg = createSvgEl('circle', { class: 'bx-live-dot-svg', r: '4.2' });

  const hoverLine = createSvgEl('line', { class: 'bx-hover-line' });
  hoverLine.style.display = 'none';
  const hoverDot = createSvgEl('circle', { class: 'bx-hover-dot', r: '4.6' });
  hoverDot.style.display = 'none';

  svg.append(
    defs,
    gridGroup,
    xLabelsGroup,
    areaPath,
    linePath,
    liveRing,
    liveDotSvg,
    hoverLine,
    hoverDot,
  );

  const tooltip = createEl('div', 'bx-tooltip');
  tooltip.setAttribute('aria-hidden', 'true');
  const tooltipVal = createEl('span', 'bx-tooltip-val');
  const tooltipDate = createEl('span', 'bx-tooltip-date');
  tooltip.append(tooltipVal, tooltipDate);

  chartWrap.append(svg, tooltip);

  tickerCol.append(head, rateRow, chartWrap);

  /* Right Column: Bidirectional Converter */
  const convCol = createEl('div', 'bx-converter');
  convCol.setAttribute('role', 'region');
  convCol.setAttribute('aria-labelledby', convTitleId);

  const convHead = createEl('div', 'bx-conv-head');
  const convTitle = createEl('h3', 'bx-conv-title', 'КОНВЕРТЕР БП');
  convTitle.id = convTitleId;
  convHead.append(convTitle);

  const inputsRow = createEl('div', 'bx-inputs');

  const cansField = createEl('div', 'bx-field is-anchor');
  const cansLabel = createEl('label', 'bx-field-label', 'Банки');
  cansLabel.setAttribute('for', cansInputId);
  const cansBox = createEl('div', 'bx-input-box');
  const cansInput = createEl('input', 'bx-input bx-input--cans');
  cansInput.id = cansInputId;
  cansInput.type = 'text';
  cansInput.inputMode = 'decimal';
  cansInput.autocomplete = 'off';
  cansInput.spellcheck = false;
  cansInput.value = formatCansInput(state.cansAmount);
  const cansSuffix = createEl('span', 'bx-input-suffix', 'БП');
  cansSuffix.setAttribute('aria-hidden', 'true');
  cansBox.append(cansInput, cansSuffix);
  cansField.append(cansLabel, cansBox);

  const swapBtn = createEl('button', 'bx-swap');
  swapBtn.type = 'button';
  swapBtn.setAttribute('aria-label', 'Поменять направление конвертации');
  swapBtn.title = 'Переключить фиксацию: банки ↔ рубли';
  const swapGlyph = createEl('span', 'bx-swap-glyph', '⇄');
  swapGlyph.setAttribute('aria-hidden', 'true');
  swapBtn.appendChild(swapGlyph);

  const rubField = createEl('div', 'bx-field');
  const rubLabel = createEl('label', 'bx-field-label', 'Рубли');
  rubLabel.setAttribute('for', rubInputId);
  const rubBox = createEl('div', 'bx-input-box');
  const rubInput = createEl('input', 'bx-input');
  rubInput.id = rubInputId;
  rubInput.type = 'text';
  rubInput.inputMode = 'decimal';
  rubInput.autocomplete = 'off';
  rubInput.spellcheck = false;
  rubInput.value = formatRubInput(state.rubAmount);
  const rubSuffix = createEl('span', 'bx-input-suffix', '₽');
  rubSuffix.setAttribute('aria-hidden', 'true');
  rubBox.append(rubInput, rubSuffix);
  rubField.append(rubLabel, rubBox);

  inputsRow.append(cansField, swapBtn, rubField);

  const presetsRow = createEl('div', 'bx-presets');
  presetsRow.setAttribute('role', 'group');
  presetsRow.setAttribute('aria-label', 'Быстрые суммы в банках пива');
  const chipButtons = PRESETS_CANS.map((amount) => {
    const chip = createEl('button', 'bx-chip', `${intFmt.format(amount)} БП`);
    chip.type = 'button';
    chip.dataset.amount = String(amount);
    presetsRow.appendChild(chip);
    return chip;
  });

  const summaryEl = createEl('p', 'bx-summary');
  summaryEl.setAttribute('aria-live', 'polite');
  const summaryStrong = createEl('span', 'bx-summary-strong');
  const summaryDetail = document.createTextNode('');
  summaryEl.append(summaryStrong, summaryDetail);

  convCol.append(convHead, inputsRow, presetsRow, summaryEl);
  card.append(tickerCol, convCol);
  containerEl.replaceChildren(card);

  /* ---------------- Render Helpers ---------------- */
  function updateTickerReadout(rate) {
    rateNumEl.textContent = formatRubValue(rate);

    const firstVal = state.series[0]?.value ?? rate;
    const pct = firstVal > 0 ? ((rate - firstVal) / firstVal) * 100 : 0;
    const roundedPct = Math.round(pct * 10) / 10;

    deltaEl.classList.remove('bx-delta--up', 'bx-delta--down', 'bx-delta--flat');
    if (roundedPct > 0) {
      deltaEl.classList.add('bx-delta--up');
      deltaEl.textContent = `▲ +${dec1Fmt.format(roundedPct)}%`;
    } else if (roundedPct < 0) {
      deltaEl.classList.add('bx-delta--down');
      deltaEl.textContent = `▼ ${dec1Fmt.format(roundedPct)}%`;
    } else {
      deltaEl.classList.add('bx-delta--flat');
      deltaEl.textContent = '● 0,0%';
    }
    deltaEl.title =
      state.period === '7d' ? 'Изменение за 7 дней' : 'Изменение за 30 дней';
  }

  function updateAnchorStyles() {
    rubField.classList.toggle('is-anchor', state.anchor === 'rub');
    cansField.classList.toggle('is-anchor', state.anchor === 'cans');
  }

  function updatePresetHighlight() {
    for (const chip of chipButtons) {
      const preset = Number(chip.dataset.amount);
      const isMatch = state.anchor === 'cans' && Math.abs(state.cansAmount - preset) < 0.05;
      chip.classList.toggle('is-active', isMatch);
      chip.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }
  }

  function updateSummary() {
    const roundedCans = Math.max(0, round1(state.cansAmount));
    const packs = Math.floor((roundedCans + 1e-9) / PACK_SIZE);
    const rem = Math.max(0, round1(roundedCans - packs * PACK_SIZE));
    const cansStr = dec1TrimFmt.format(roundedCans);
    const remStr = dec1TrimFmt.format(rem);
    const noun = pluralizeCans(roundedCans);

    const litersStr = dec1TrimFmt.format(round1(roundedCans * 0.5));
    const packNote = packs > 0
      ? (rem > 0 ? ` · ${intFmt.format(packs)} уп. + ${remStr} шт.` : ` · ${intFmt.format(packs)} уп.`)
      : '';
    summaryStrong.textContent = `${cansStr} ${noun}`;
    summaryDetail.textContent = ` = ${litersStr} л${packNote}`;
  }

  function syncConverterFromRate() {
    const rate = state.displayRate;
    if (rate <= 0) return;

    if (state.anchor === 'rub') {
      state.cansAmount = state.rubAmount / rate;
      if (document.activeElement !== cansInput) {
        cansInput.value = formatCansInput(state.cansAmount);
      }
    } else {
      state.rubAmount = state.cansAmount * rate;
      if (document.activeElement !== rubInput) {
        rubInput.value = formatRubInput(state.rubAmount);
      }
    }
    updatePresetHighlight();
    updateSummary();
  }

  function updateTooltip() {
    const idx = state.hoverIndex;
    if (idx === null || idx < 0 || idx >= state.coords.length) {
      hoverLine.style.display = 'none';
      hoverDot.style.display = 'none';
      tooltip.classList.remove('is-visible');
      return;
    }

    const pt = state.coords[idx];
    const pointData = state.series[idx];
    if (!pt || !pointData) return;

    const padTop = 14;
    const padBottom = 22;
    const bottomY = state.chartHeight - padBottom;

    hoverLine.setAttribute('x1', pt.x.toFixed(1));
    hoverLine.setAttribute('x2', pt.x.toFixed(1));
    hoverLine.setAttribute('y1', String(padTop));
    hoverLine.setAttribute('y2', String(bottomY));
    hoverLine.style.display = '';

    hoverDot.setAttribute('cx', pt.x.toFixed(1));
    hoverDot.setAttribute('cy', pt.y.toFixed(1));
    hoverDot.style.display = '';

    tooltipVal.textContent = `${formatRubValue(pointData.value)} ₽`;
    tooltipDate.textContent = pointData.label;

    /* Clamp tooltip cleanly inside chart container */
    const tipWidth = tooltip.offsetWidth || 88;
    const half = tipWidth / 2;
    const clampedX = clamp(pt.x, half + 6, Math.max(half + 6, state.chartWidth - half - 6));
    tooltip.style.left = `${clampedX.toFixed(1)}px`;
    tooltip.classList.add('is-visible');
  }

  function renderChart() {
    const w = Math.max(220, Math.round(state.chartWidth));
    const h = Math.max(96, Math.round(state.chartHeight));
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const padLeft = 36;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 22;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);
    const bottomY = padTop + plotH;

    const values = state.series.map((p) => p.value);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const span = Math.max(4.4, rawMax - rawMin);
    const minVal = Math.floor((rawMin - span * 0.22) * 2) / 2;
    const maxVal = Math.ceil((rawMax + span * 0.22) * 2) / 2;
    const safeSpan = Math.max(1, maxVal - minVal);

    const gridVals = [maxVal, (maxVal + minVal) / 2, minVal];
    for (let i = 0; i < 3; i++) {
      const y = padTop + (i / 2) * plotH;
      gridLines[i].setAttribute('x1', String(padLeft));
      gridLines[i].setAttribute('x2', String(w - padRight));
      gridLines[i].setAttribute('y1', y.toFixed(1));
      gridLines[i].setAttribute('y2', y.toFixed(1));

      yLabels[i].setAttribute('x', String(padLeft - 6));
      yLabels[i].setAttribute('y', (y + 3).toFixed(1));
      const gv = gridVals[i];
      yLabels[i].textContent =
        Math.abs(gv - Math.round(gv)) < 0.05
          ? String(Math.round(gv))
          : dec1TrimFmt.format(gv);
    }

    const lastIdx = state.series.length - 1;
    const coords = state.series.map((pt, i) => {
      const x = padLeft + (lastIdx > 0 ? (i / lastIdx) * plotW : plotW);
      const y = padTop + ((maxVal - pt.value) / safeSpan) * plotH;
      return { x, y };
    });
    state.coords = coords;

    const lineD = buildSmoothLinePath(coords);
    linePath.setAttribute('d', lineD);

    const first = coords[0];
    const last = coords[lastIdx];
    const areaD =
      `${lineD} L ${last.x.toFixed(2)} ${bottomY.toFixed(2)} ` +
      `L ${first.x.toFixed(2)} ${bottomY.toFixed(2)} Z`;
    areaPath.setAttribute('d', areaD);

    liveRing.setAttribute('cx', last.x.toFixed(2));
    liveRing.setAttribute('cy', last.y.toFixed(2));
    liveDotSvg.setAttribute('cx', last.x.toFixed(2));
    liveDotSvg.setAttribute('cy', last.y.toFixed(2));

    const midIdx = Math.floor(lastIdx / 2);
    const axisY = String(h - 6);
    xLabelStart.setAttribute('x', String(padLeft));
    xLabelStart.setAttribute('y', axisY);
    xLabelStart.textContent = state.series[0]?.axisLabel ?? '';

    xLabelMid.setAttribute('x', (padLeft + plotW / 2).toFixed(1));
    xLabelMid.setAttribute('y', axisY);
    xLabelMid.textContent = state.series[midIdx]?.axisLabel ?? '';

    xLabelEnd.setAttribute('x', String(w - padRight));
    xLabelEnd.setAttribute('y', axisY);
    xLabelEnd.textContent = state.series[lastIdx]?.axisLabel ?? '';

    svg.setAttribute(
      'aria-label',
      `График курса банки пива за ${state.period === '7d' ? '7 дней' : '30 дней'}, сейчас ${formatRubValue(state.displayRate)} рубля`,
    );

    updateTooltip();
  }

  let lastBroadcastRate = null;

  function applyLiveRate(val) {
    state.displayRate = val;
    const last = state.series[state.series.length - 1];
    if (last) last.value = val;
    updateTickerReadout(val);
    renderChart();
    syncConverterFromRate();
    const rounded = Math.round(val * 10) / 10;
    if (rounded !== lastBroadcastRate) {
      lastBroadcastRate = rounded;
      window.__bpRate = rounded;
      window.dispatchEvent(new CustomEvent('bp:rate', { detail: { rate: rounded } }));
    }
  }

  function flashRate(direction) {
    if (state.reducedMotion || direction === 0) return;
    rateEl.classList.remove('is-tick-up', 'is-tick-down');
    rateEl.classList.add(direction > 0 ? 'is-tick-up' : 'is-tick-down');
    if (state.tickResetTimerId) clearTimeout(state.tickResetTimerId);
    state.tickResetTimerId = setTimeout(() => {
      rateEl.classList.remove('is-tick-up', 'is-tick-down');
      state.tickResetTimerId = null;
    }, 700);
  }

  function animateToRate(nextRate) {
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }

    const startVal = state.displayRate;
    const diff = nextRate - startVal;
    state.targetRate = nextRate;

    if (Math.abs(diff) < 0.001 || state.reducedMotion) {
      applyLiveRate(nextRate);
      return;
    }

    flashRate(diff);
    const startTime = performance.now();

    function step(now) {
      if (state.destroyed) return;
      const elapsed = now - startTime;
      const t = clamp(elapsed / TWEEN_DURATION_MS, 0, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      applyLiveRate(startVal + diff * eased);
      if (t < 1) {
        state.rafId = requestAnimationFrame(step);
      } else {
        state.rafId = null;
        applyLiveRate(nextRate);
      }
    }

    state.rafId = requestAnimationFrame(step);
  }

  function setPeriod(period) {
    const normalized = period === '30d' ? '30d' : '7d';
    if (state.period === normalized) return;
    state.period = normalized;
    state.hoverIndex = null;
    state.series = buildSeries(normalized, state.displayRate);

    btn7d.classList.toggle('is-active', normalized === '7d');
    btn7d.setAttribute('aria-pressed', normalized === '7d' ? 'true' : 'false');
    btn30d.classList.toggle('is-active', normalized === '30d');
    btn30d.setAttribute('aria-pressed', normalized === '30d' ? 'true' : 'false');

    updateTickerReadout(state.displayRate);
    renderChart();
  }

  /* ---------------- Drift Scheduling ---------------- */
  function shouldRunDrift() {
    return !state.destroyed && !document.hidden && !state.reducedMotion;
  }

  function stopDrift() {
    if (state.driftTimerId !== null) {
      clearInterval(state.driftTimerId);
      state.driftTimerId = null;
    }
    card.classList.add('is-paused');
  }

  function startDrift() {
    stopDrift();
    if (!shouldRunDrift()) return;
    card.classList.remove('is-paused');
    state.driftTimerId = setInterval(() => {
      if (!shouldRunDrift()) {
        stopDrift();
        return;
      }
      const next = nextDriftRate(state.targetRate);
      animateToRate(next);
    }, DRIFT_INTERVAL_MS);
  }

  /* ---------------- Interaction Handlers ---------------- */
  function findNearestPointIndex(clientX) {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || state.coords.length === 0) return null;
    const x = ((clientX - rect.left) / rect.width) * state.chartWidth;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < state.coords.length; i++) {
      const dist = Math.abs(state.coords[i].x - x);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  function onChartPointerMove(e) {
    const idx = findNearestPointIndex(e.clientX);
    if (idx !== state.hoverIndex) {
      state.hoverIndex = idx;
      updateTooltip();
    }
  }

  function onChartPointerDown(e) {
    const idx = findNearestPointIndex(e.clientX);
    state.hoverIndex = idx;
    updateTooltip();
  }

  function onChartPointerLeave() {
    state.hoverIndex = null;
    updateTooltip();
  }

  function onChartKeyDown(e) {
    const maxIdx = state.series.length - 1;
    if (maxIdx < 0) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      state.hoverIndex = state.hoverIndex === null ? maxIdx : Math.max(0, state.hoverIndex - 1);
      updateTooltip();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      state.hoverIndex = state.hoverIndex === null ? maxIdx : Math.min(maxIdx, state.hoverIndex + 1);
      updateTooltip();
    } else if (e.key === 'Home') {
      e.preventDefault();
      state.hoverIndex = 0;
      updateTooltip();
    } else if (e.key === 'End') {
      e.preventDefault();
      state.hoverIndex = maxIdx;
      updateTooltip();
    } else if (e.key === 'Escape') {
      state.hoverIndex = null;
      updateTooltip();
    }
  }

  function onRubInput() {
    state.anchor = 'rub';
    updateAnchorStyles();
    const parsed = parseLocalizedNumber(rubInput.value);
    if (Number.isNaN(parsed)) {
      state.rubAmount = 0;
      state.cansAmount = 0;
      cansInput.value = '0';
    } else {
      state.rubAmount = parsed;
      state.cansAmount = parsed / state.displayRate;
      cansInput.value = formatCansInput(state.cansAmount);
    }
    updatePresetHighlight();
    updateSummary();
  }

  function onRubBlur() {
    if (rubInput.value.trim() === '') {
      rubInput.value = '0';
    } else {
      rubInput.value = formatRubInput(state.rubAmount);
    }
  }

  function onCansInput() {
    state.anchor = 'cans';
    updateAnchorStyles();
    const parsed = parseLocalizedNumber(cansInput.value);
    if (Number.isNaN(parsed)) {
      state.cansAmount = 0;
      state.rubAmount = 0;
      rubInput.value = '0';
    } else {
      state.cansAmount = parsed;
      state.rubAmount = parsed * state.displayRate;
      rubInput.value = formatRubInput(state.rubAmount);
    }
    updatePresetHighlight();
    updateSummary();
  }

  function onCansBlur() {
    if (cansInput.value.trim() === '') {
      cansInput.value = '0';
    } else {
      cansInput.value = formatCansInput(state.cansAmount);
    }
  }

  function onSwapClick() {
    state.swapFlipped = !state.swapFlipped;
    swapBtn.classList.toggle('is-flipped', state.swapFlipped);
    state.anchor = state.anchor === 'rub' ? 'cans' : 'rub';
    updateAnchorStyles();
    updatePresetHighlight();
    if (state.anchor === 'rub') {
      rubInput.focus();
      rubInput.select();
    } else {
      cansInput.focus();
      cansInput.select();
    }
  }

  function onPresetClick(e) {
    const amount = Number(e.currentTarget.dataset.amount);
    if (!Number.isFinite(amount)) return;
    state.anchor = 'cans';
    state.cansAmount = amount;
    state.rubAmount = amount * state.displayRate;
    cansInput.value = formatCansInput(state.cansAmount);
    rubInput.value = formatRubInput(state.rubAmount);
    updateAnchorStyles();
    updatePresetHighlight();
    updateSummary();
  }

  function onVisibilityChange() {
    if (document.hidden) {
      stopDrift();
    } else {
      startDrift();
    }
  }

  function onReducedMotionChange(e) {
    state.reducedMotion = Boolean(e.matches);
    if (state.reducedMotion) {
      if (state.rafId) {
        cancelAnimationFrame(state.rafId);
        state.rafId = null;
      }
      applyLiveRate(state.targetRate);
      stopDrift();
    } else {
      startDrift();
    }
  }

  function onBtn7dClick() {
    setPeriod('7d');
  }

  function onBtn30dClick() {
    setPeriod('30d');
  }

  /* Wire Listeners */
  btn7d.addEventListener('click', onBtn7dClick);
  btn30d.addEventListener('click', onBtn30dClick);
  svg.addEventListener('pointermove', onChartPointerMove);
  svg.addEventListener('pointerdown', onChartPointerDown);
  svg.addEventListener('pointerleave', onChartPointerLeave);
  svg.addEventListener('pointercancel', onChartPointerLeave);
  svg.addEventListener('keydown', onChartKeyDown);
  svg.addEventListener('blur', onChartPointerLeave);

  rubInput.addEventListener('input', onRubInput);
  rubInput.addEventListener('blur', onRubBlur);
  cansInput.addEventListener('input', onCansInput);
  cansInput.addEventListener('blur', onCansBlur);
  swapBtn.addEventListener('click', onSwapClick);
  for (const chip of chipButtons) {
    chip.addEventListener('click', onPresetClick);
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  if (reducedMotionMQ) {
    if (typeof reducedMotionMQ.addEventListener === 'function') {
      reducedMotionMQ.addEventListener('change', onReducedMotionChange);
    } else if (typeof reducedMotionMQ.addListener === 'function') {
      reducedMotionMQ.addListener(onReducedMotionChange);
    }
  }

  /* Responsive SVG Measurement */
  let resizeObserver = null;
  function measureChart() {
    const rect = chartWrap.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      state.chartWidth = rect.width;
      state.chartHeight = rect.height;
    }
    renderChart();
  }

  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(() => {
      if (!state.destroyed) measureChart();
    });
    resizeObserver.observe(chartWrap);
  } else {
    window.addEventListener('resize', measureChart);
  }

  /* Initial Render */
  updateTickerReadout(state.displayRate);
  updateAnchorStyles();
  updatePresetHighlight();
  updateSummary();
  measureChart();
  startDrift();

  function destroy() {
    state.destroyed = true;
    stopDrift();
    if (state.rafId) {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
    if (state.tickResetTimerId) {
      clearTimeout(state.tickResetTimerId);
      state.tickResetTimerId = null;
    }
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    } else {
      window.removeEventListener('resize', measureChart);
    }
    btn7d.removeEventListener('click', onBtn7dClick);
    btn30d.removeEventListener('click', onBtn30dClick);
    svg.removeEventListener('pointermove', onChartPointerMove);
    svg.removeEventListener('pointerdown', onChartPointerDown);
    svg.removeEventListener('pointerleave', onChartPointerLeave);
    svg.removeEventListener('pointercancel', onChartPointerLeave);
    svg.removeEventListener('keydown', onChartKeyDown);
    svg.removeEventListener('blur', onChartPointerLeave);
    rubInput.removeEventListener('input', onRubInput);
    rubInput.removeEventListener('blur', onRubBlur);
    cansInput.removeEventListener('input', onCansInput);
    cansInput.removeEventListener('blur', onCansBlur);
    swapBtn.removeEventListener('click', onSwapClick);
    for (const chip of chipButtons) {
      chip.removeEventListener('click', onPresetClick);
    }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (reducedMotionMQ) {
      if (typeof reducedMotionMQ.removeEventListener === 'function') {
        reducedMotionMQ.removeEventListener('change', onReducedMotionChange);
      } else if (typeof reducedMotionMQ.removeListener === 'function') {
        reducedMotionMQ.removeListener(onReducedMotionChange);
      }
    }
    delete containerEl.dataset.bxInitialized;
  }

  return {
    destroy,
    setPeriod,
    getRate: () => state.displayRate,
  };
}

function autoInit() {
  const mount = document.getElementById('beer-exchange-mount');
  if (mount) {
    initExchange(mount);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', autoInit, { once: true });
} else {
  autoInit();
}
