import { esc, h } from './dom.js';

// Lightweight SVG charts (no external libraries). Values are in cents; `fmt` formats them for labels.

const W = 640;
const PAD = { top: 16, right: 16, bottom: 28, left: 64 };

function niceTicks(min, max, count = 4) {
  if (min === max) { max = min + 1; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

function shortMoney(cents) {
  const zl = cents / 100;
  const abs = Math.abs(zl);
  if (abs >= 1e6) return `${(zl / 1e6).toFixed(1).replace('.', ',')} mln`;
  if (abs >= 1e3) return `${(zl / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace('.', ',')} tys.`;
  return String(Math.round(zl));
}

function frame(height, ticks, y, labels, x, bandWidth) {
  let s = '';
  for (const t of ticks) {
    const yy = y(t);
    s += `<line class="chart__grid${t === 0 ? ' chart__grid--zero' : ''}" x1="${PAD.left}" x2="${W - PAD.right}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="chart__axis" x="${PAD.left - 8}" y="${yy + 4}" text-anchor="end">${esc(shortMoney(t))}</text>`;
  }
  labels.forEach((l, i) => {
    s += `<text class="chart__axis" x="${x(i) + bandWidth / 2}" y="${height - 8}" text-anchor="middle">${esc(l)}</text>`;
  });
  return s;
}

function legend(series) {
  if (series.length < 2) return null;
  return h('ul', { class: 'chart-legend' }, series.map((s) => h('li', {}, h('span', { class: 'chart-legend__swatch', style: `background:${s.color}` }), s.name)));
}

function wrap(svg, height, title, series, tableRows) {
  const box = h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart__title' }, title),
    legend(series),
    h('div', { class: 'chart__canvas', html: `<svg viewBox="0 0 ${W} ${height}" role="img" aria-label="${esc(title)}" preserveAspectRatio="xMidYMid meet">${svg}</svg>` }));
  if (tableRows) {
    box.append(h('details', { class: 'chart__table' }, h('summary', {}, 'Pokaż dane w tabeli'), tableRows));
  }
  return box;
}

function dataTable(labels, series, fmt) {
  return h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), series.map((s) => h('th', { scope: 'col', class: 'num' }, s.name)))),
    h('tbody', {}, labels.map((l, i) => h('tr', {}, h('th', { scope: 'row' }, l), series.map((s) => h('td', { class: 'num' }, s.values[i] === null ? '—' : fmt(s.values[i]))))))));
}

/** Grouped vertical bars. series: [{ name, color, values: number[] }] */
export function barChart({ title, labels, series, fmt, height = 240 }) {
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const plotH = height - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;
  const band = (W - PAD.left - PAD.right) / labels.length;
  const x = (i) => PAD.left + i * band;
  const barW = Math.max(4, Math.min(28, (band - 8) / series.length - 2));
  let svg = frame(height, ticks, y, labels, x, band);
  labels.forEach((label, i) => {
    const groupW = series.length * (barW + 2) - 2;
    series.forEach((s, j) => {
      const v = s.values[i];
      if (v === null || v === 0) return;
      const bx = x(i) + (band - groupW) / 2 + j * (barW + 2);
      const top = Math.min(y(v), y(0));
      const hgt = Math.max(1, Math.abs(y(v) - y(0)));
      svg += `<rect class="chart__bar" x="${bx}" y="${top}" width="${barW}" height="${hgt}" rx="3" fill="${s.color}" data-tip="${esc(`${label} · ${s.name}: ${fmt(v)}`)}"/>`;
    });
  });
  return wrap(svg, height, title, series, dataTable(labels, series, fmt));
}

/** Multi-series line chart with point markers. null values break the line. */
export function lineChart({ title, labels, series, fmt, height = 260 }) {
  const all = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (!all.length) return emptyChart(title);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const [min, max] = [ticks[0], ticks[ticks.length - 1]];
  const plotH = height - PAD.top - PAD.bottom;
  const y = (v) => PAD.top + plotH - ((v - min) / (max - min)) * plotH;
  const band = (W - PAD.left - PAD.right) / labels.length;
  const x = (i) => PAD.left + i * band;
  let svg = frame(height, ticks, y, labels, x, band);
  for (const s of series) {
    let d = '';
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${x(i) + band / 2},${y(v)} `;
      pen = true;
    });
    svg += `<path class="chart__line" d="${d}" stroke="${s.color}" style="color:${s.color}"/>`;
    s.values.forEach((v, i) => {
      if (v === null) return;
      svg += `<circle class="chart__dot" cx="${x(i) + band / 2}" cy="${y(v)}" r="4" fill="${s.color}" data-tip="${esc(`${labels[i]} · ${s.name}: ${fmt(v)}`)}"/>`;
    });
  }
  return wrap(svg, height, title, series, dataTable(labels, series, fmt));
}

/** Horizontal bars sorted by value, for category structure. items: [{ label, value, color }] */
export function hBarChart({ title, items, fmt }) {
  const list = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  if (!list.length) return emptyChart(title);
  const total = list.reduce((s, i) => s + i.value, 0);
  const max = list[0].value;
  return h('figure', { class: 'chart' },
    h('figcaption', { class: 'chart__title' }, title),
    h('ul', { class: 'hbars' }, list.map((i) => h('li', { class: 'hbars__row' },
      h('span', { class: 'hbars__label' }, i.label),
      h('span', { class: 'hbars__track' }, h('span', { class: 'hbars__fill', style: `width:${Math.max(1, (i.value / max) * 100)}%;background:${i.color};color:${i.color}` })),
      h('span', { class: 'hbars__value' }, `${fmt(i.value)} · ${Math.round((i.value / total) * 100)}%`)))));
}

export function emptyChart(title) {
  return h('figure', { class: 'chart chart--empty' }, h('figcaption', { class: 'chart__title' }, title), h('p', { class: 'muted' }, 'Brak danych do wykresu. Dodaj wpisy, a wykres pojawi się automatycznie.'));
}

/** One tooltip element for all charts, driven by data-tip attributes. */
export function installChartTooltip() {
  const tip = h('div', { class: 'chart-tip', role: 'status', 'aria-live': 'polite' });
  document.body.append(tip);
  const show = (target, cx, cy) => {
    tip.textContent = target.getAttribute('data-tip');
    tip.style.left = `${Math.min(cx + 12, window.innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${cy - 36}px`;
    tip.classList.add('is-visible');
  };
  document.addEventListener('pointermove', (e) => {
    const t = e.target.closest?.('[data-tip]');
    if (t) show(t, e.clientX, e.clientY);
    else tip.classList.remove('is-visible');
  });
}
