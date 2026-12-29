import { fmt, niceTicks } from './logic.js';

const W = 340, H = 220, L = 42, R = 14, T = 14, B = 26;
const date = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function chartHTML(points, metric) {
  const vs = points.map(p => p.v), ts = points.map(p => p.t);
  const ticks = niceTicks(Math.min(...vs), Math.max(...vs));
  const [lo, hi] = [ticks[0], ticks.at(-1)], [t0, t1] = [ts[0], ts.at(-1)];
  const x = t => t0 === t1 ? (L + W - R) / 2 : L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = v => H - B - (v - lo) / (hi - lo) * (H - T - B);
  const xy = points.map(p => [x(p.t), y(p.v)]);
  const dots = points.length <= 20 ? xy : [xy.at(-1)];
  return `<div class="chart" data-xy='${JSON.stringify(xy)}'>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric.label} over time, ${points.length} workouts. Values are listed below.">
      ${ticks.map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
        <text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`).join('')}
      <text x="${t0 === t1 ? x(t0) : L}" y="${H - 6}" text-anchor="${t0 === t1 ? 'middle' : 'start'}">${date(t0)}</text>
      ${t0 === t1 ? '' : `<text x="${W - R}" y="${H - 6}" text-anchor="end">${date(t1)}</text>`}
      <line class="cross" y1="${T}" y2="${H - B}" hidden/>
      <polyline class="line" points="${xy.map(p => p.join()).join(' ')}"/>
      ${dots.map(([a, b]) => `<circle class="dot" cx="${a}" cy="${b}" r="4"/>`).join('')}
      <circle class="dot focus" r="6" hidden/>
    </svg><div class="tip" hidden></div></div>`;
}

// Touch or drag anywhere on the chart to read the nearest workout.
export function wireChart(el, points, metric) {
  const xy = JSON.parse(el.dataset.xy), svg = el.querySelector('svg'), tip = el.querySelector('.tip');
  const cross = el.querySelector('.cross'), focus = el.querySelector('.focus');
  const show = ev => {
    const box = svg.getBoundingClientRect(), px = (ev.clientX - box.left) / box.width * W;
    const i = xy.reduce((best, p, j) => Math.abs(p[0] - px) < Math.abs(xy[best][0] - px) ? j : best, 0);
    const [cx, cy] = xy[i];
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx);
    focus.setAttribute('cx', cx); focus.setAttribute('cy', cy);
    for (const n of [cross, focus]) n.removeAttribute('hidden');
    tip.hidden = false;
    tip.textContent = `${fmt(points[i].v)} ${metric.unit} · ${date(points[i].t)}`;
    const half = tip.offsetWidth / 2, mid = cx / W * box.width;
    tip.style.left = `${Math.max(half, Math.min(box.width - half, mid))}px`;
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
}
