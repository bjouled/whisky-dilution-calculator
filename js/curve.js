/**
 * Interactive Whisky Dilution Curve (SVG + Pointer/Touch Scrubbing)
 *
 * Plots Resulting ABV (%) vs. Water Added (mL or fl oz) for the current dram.
 * - Shows exact OIML 20 °C curve alongside a subtle dashed Ideal linear reference curve
 *   when OIML volume contraction is active.
 * - Highlights classic tasting milestones (46%, 40%, 25% nosing).
 * - Supports silky pointer/touch dragging and keyboard arrows to scrub water / target ABV live.
 */

import { diluteForward, diluteReverse } from './oiml.js';
import { mlToUnit, unitToMl, mlToDrops, formatVolume } from './units.js';

const VB_W = 540;
const VB_H = 256;
const PAD = { top: 26, right: 24, bottom: 42, left: 48 };
const PLOT_W = VB_W - PAD.left - PAD.right;
const PLOT_H = VB_H - PAD.top - PAD.bottom;

function niceStep(range, targetTicks = 4) {
  if (range <= 0) return 1;
  const rough = range / targetTicks;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow;
  let step;
  if (norm <= 1.2) step = 1;
  else if (norm <= 2.2) step = 2;
  else if (norm <= 2.8) step = 2.5;
  else if (norm <= 5.5) step = 5;
  else step = 10;
  return step * pow;
}

export class DilutionCurveChart {
  constructor(container, { onScrubWaterMl, onScrubTargetAbv }) {
    this.container = container;
    this.onScrubWaterMl = onScrubWaterMl;
    this.onScrubTargetAbv = onScrubTargetAbv;
    this.state = null;
    this.maxWaterMl = 50;
    this.minAbv = 15;
    this.maxAbv = 65;
    this._dragging = false;

    this._renderScaffold();
    this._bindEvents();
  }

  _renderScaffold() {
    this.container.innerHTML = `
      <div class="curve-frame">
        <svg class="curve-svg" viewBox="0 0 ${VB_W} ${VB_H}" role="application" aria-label="Interactive dilution curve: drag or use left and right arrow keys to explore water dilution" tabindex="0">
          <defs>
            <linearGradient id="curve-area-grad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#E49B3F" stop-opacity="0.24"/>
              <stop offset="100%" stop-color="#E49B3F" stop-opacity="0.01"/>
            </linearGradient>
          </defs>

          <!-- Subtle horizontal reference lines & tasting benchmarks -->
          <g id="curve-grid-y"></g>
          <g id="curve-grid-x"></g>
          <g id="curve-milestones"></g>

          <!-- Axes -->
          <line x1="${PAD.left}" y1="${PAD.top + PLOT_H}" x2="${PAD.left + PLOT_W}" y2="${PAD.top + PLOT_H}" stroke="rgba(245,237,224,0.18)" stroke-width="1"/>
          <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top + PLOT_H}" stroke="rgba(245,237,224,0.18)" stroke-width="1"/>

          <!-- Area under primary curve -->
          <path id="curve-area" fill="url(#curve-area-grad)"/>

          <!-- Ideal linear comparison curve (visible when OIML 20°C is enabled) -->
          <path id="curve-ideal" fill="none" stroke="rgba(136, 210, 236, 0.55)" stroke-width="1.6" stroke-dasharray="4 4" opacity="0"/>

          <!-- Primary dilution curve -->
          <path id="curve-main" fill="none" stroke="#E49B3F" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>

          <!-- Crosshair guides for active point -->
          <line id="curve-cross-x" x1="0" y1="${PAD.top}" x2="0" y2="${PAD.top + PLOT_H}" stroke="rgba(245,237,224,0.28)" stroke-width="1" stroke-dasharray="3 3"/>
          <line id="curve-cross-y" x1="${PAD.left}" y1="0" x2="${PAD.left + PLOT_W}" y2="0" stroke="rgba(245,237,224,0.28)" stroke-width="1" stroke-dasharray="3 3"/>

          <!-- Active point marker -->
          <circle id="curve-halo" cx="0" cy="0" r="13" fill="#E49B3F" opacity="0.18"/>
          <circle id="curve-dot" cx="0" cy="0" r="5.5" fill="#F8E2BF" stroke="#120F0D" stroke-width="2.2"/>

          <!-- Floating precision callout -->
          <g id="curve-tooltip">
            <rect id="curve-tip-bg" x="0" y="0" width="136" height="36" rx="8" fill="#1F1915" stroke="rgba(228,155,63,0.42)" stroke-width="1"/>
            <text id="curve-tip-top" x="0" y="0" fill="#F5EDE0" font-size="11.5" font-weight="600" font-family="system-ui, -apple-system, sans-serif"></text>
            <text id="curve-tip-bot" x="0" y="0" fill="#A89B8C" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace"></text>
          </g>

          <!-- Axis labels -->
          <text id="curve-x-title" x="${PAD.left + PLOT_W / 2}" y="${VB_H - 7}" text-anchor="middle" fill="#A89B8C" font-size="10.5" font-family="system-ui, -apple-system, sans-serif">Water Added (mL)</text>
          <text x="14" y="${PAD.top + PLOT_H / 2}" text-anchor="middle" transform="rotate(-90 14 ${PAD.top + PLOT_H / 2})" fill="#A89B8C" font-size="10.5" font-family="system-ui, -apple-system, sans-serif">ABV (%)</text>

          <!-- Transparent interaction hit layer -->
          <rect id="curve-hit" x="${PAD.left}" y="${PAD.top}" width="${PLOT_W}" height="${PLOT_H}" fill="transparent" style="cursor: ew-resize; touch-action: none;"/>
        </svg>
      </div>
    `;

    this.svg = this.container.querySelector('.curve-svg');
    this.els = {
      gridY: this.container.querySelector('#curve-grid-y'),
      gridX: this.container.querySelector('#curve-grid-x'),
      milestones: this.container.querySelector('#curve-milestones'),
      area: this.container.querySelector('#curve-area'),
      idealPath: this.container.querySelector('#curve-ideal'),
      mainPath: this.container.querySelector('#curve-main'),
      crossX: this.container.querySelector('#curve-cross-x'),
      crossY: this.container.querySelector('#curve-cross-y'),
      halo: this.container.querySelector('#curve-halo'),
      dot: this.container.querySelector('#curve-dot'),
      tooltip: this.container.querySelector('#curve-tooltip'),
      tipBg: this.container.querySelector('#curve-tip-bg'),
      tipTop: this.container.querySelector('#curve-tip-top'),
      tipBot: this.container.querySelector('#curve-tip-bot'),
      xTitle: this.container.querySelector('#curve-x-title'),
      hit: this.container.querySelector('#curve-hit'),
    };
  }

  _bindEvents() {
    const handlePointer = (clientX) => {
      if (!this.state) return;
      const rect = this.svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((clientX - rect.left) / rect.width) * VB_W;
      const clampedX = Math.max(PAD.left, Math.min(PAD.left + PLOT_W, svgX));
      const frac = (clampedX - PAD.left) / PLOT_W;
      const waterMl = Math.max(0, frac * this.maxWaterMl);

      if (this.state.mode === 'forward') {
        // Snap gently to nearest 0.05 mL (1 drop) for tactile precision
        const snapped = Math.round(waterMl / 0.05) * 0.05;
        this.onScrubWaterMl(Number(snapped.toFixed(2)));
      } else {
        const res = diluteForward({
          volumeMl: this.state.volumeMl,
          initialAbvPct: this.state.initialAbvPct,
          waterMl,
          useOiml: this.state.useOiml,
        });
        const clampedTarget = Math.max(
          5,
          Math.min(this.state.initialAbvPct, Math.round(res.finalAbvPct * 10) / 10)
        );
        this.onScrubTargetAbv(clampedTarget);
      }
    };

    this.els.hit.addEventListener('pointerdown', (e) => {
      this._dragging = true;
      this.els.hit.setPointerCapture(e.pointerId);
      this.svg.classList.add('is-scrubbing');
      handlePointer(e.clientX);
    });

    this.els.hit.addEventListener('pointermove', (e) => {
      if (!this._dragging) return;
      handlePointer(e.clientX);
    });

    const endDrag = (e) => {
      if (!this._dragging) return;
      this._dragging = false;
      this.svg.classList.remove('is-scrubbing');
      if (e.pointerId !== undefined && this.els.hit.hasPointerCapture(e.pointerId)) {
        this.els.hit.releasePointerCapture(e.pointerId);
      }
    };

    this.els.hit.addEventListener('pointerup', endDrag);
    this.els.hit.addEventListener('pointercancel', endDrag);

    // Keyboard accessibility for stepping along the dilution curve
    this.svg.addEventListener('keydown', (e) => {
      if (!this.state) return;
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      if (this.state.mode === 'forward') {
        const step = e.shiftKey ? 1.0 : 0.25; // 5 drops default, 20 drops with Shift
        const next = Math.max(0, Number((this.state.waterMl + dir * step).toFixed(2)));
        this.onScrubWaterMl(next);
      } else {
        const step = e.shiftKey ? 1.0 : 0.5;
        // Moving right adds more water -> lowers target ABV
        const next = Math.max(
          5,
          Math.min(this.state.initialAbvPct, Number((this.state.targetAbvPct - dir * step).toFixed(1)))
        );
        this.onScrubTargetAbv(next);
      }
    });
  }

  _x(waterMl) {
    return PAD.left + (Math.max(0, Math.min(this.maxWaterMl, waterMl)) / this.maxWaterMl) * PLOT_W;
  }

  _y(abvPct) {
    const span = Math.max(1, this.maxAbv - this.minAbv);
    const norm = (Math.max(this.minAbv, Math.min(this.maxAbv, abvPct)) - this.minAbv) / span;
    return PAD.top + PLOT_H * (1 - norm);
  }

  update(state, result) {
    this.state = state;
    const { volumeMl, initialAbvPct, unit, useOiml } = state;
    const currentWaterMl = Math.max(0, result.waterMl || 0);
    const currentAbv = result.valid ? result.finalAbvPct : initialAbvPct;

    // Choose a smart horizontal range so the curve spans from neat down to ~22% ABV
    // while always leaving room beyond the current dilution point.
    const safeInit = Math.max(5, initialAbvPct);
    const refLowAbv = Math.max(12, Math.min(24, safeInit * 0.42));
    const revHorizon = diluteReverse({
      volumeMl: Math.max(1, volumeMl),
      initialAbvPct: safeInit,
      targetAbvPct: refLowAbv,
      useOiml,
    });
    const baseHorizonMl = revHorizon.valid ? revHorizon.waterMl : Math.max(25, volumeMl);
    const desiredMaxMl = Math.max(10, baseHorizonMl, currentWaterMl * 1.25);

    // Round horizon cleanly in display units
    const desiredMaxDisplay = mlToUnit(desiredMaxMl, unit);
    const xTickStepDisplay = niceStep(desiredMaxDisplay, 4);
    const maxDisplay = Math.ceil(desiredMaxDisplay / xTickStepDisplay) * xTickStepDisplay;
    this.maxWaterMl = Math.max(1, unitToMl(maxDisplay, unit));

    // Y-axis bounds
    const endPoint = diluteForward({
      volumeMl: Math.max(1, volumeMl),
      initialAbvPct: safeInit,
      waterMl: this.maxWaterMl,
      useOiml,
    });
    this.maxAbv = Math.min(100, Math.ceil((safeInit + 2) / 5) * 5);
    this.minAbv = Math.max(0, Math.floor((Math.min(endPoint.finalAbvPct, currentAbv) - 3) / 5) * 5);
    if (this.maxAbv - this.minAbv < 15) {
      this.minAbv = Math.max(0, this.maxAbv - 20);
    }

    // Build curve paths
    const samples = 72;
    const mainPts = [];
    const idealPts = [];
    for (let i = 0; i <= samples; i += 1) {
      const wMl = (i / samples) * this.maxWaterMl;
      const r = diluteForward({
        volumeMl: Math.max(1, volumeMl),
        initialAbvPct: safeInit,
        waterMl: wMl,
        useOiml,
      });
      const px = this._x(wMl);
      mainPts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${this._y(r.finalAbvPct).toFixed(2)}`);
      idealPts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${this._y(r.idealAbvPct).toFixed(2)}`);
    }

    const mainD = mainPts.join(' ');
    this.els.mainPath.setAttribute('d', mainD);
    this.els.area.setAttribute(
      'd',
      `${mainD} L ${(PAD.left + PLOT_W).toFixed(2)} ${(PAD.top + PLOT_H).toFixed(2)} L ${PAD.left.toFixed(2)} ${(PAD.top + PLOT_H).toFixed(2)} Z`
    );

    if (useOiml) {
      this.els.idealPath.setAttribute('d', idealPts.join(' '));
      this.els.idealPath.setAttribute('opacity', '0.85');
    } else {
      this.els.idealPath.setAttribute('opacity', '0');
    }

    // Render Y ticks
    const yStep = niceStep(this.maxAbv - this.minAbv, 4);
    let yHtml = '';
    for (let v = Math.ceil(this.minAbv / yStep) * yStep; v <= this.maxAbv + 0.01; v += yStep) {
      const py = this._y(v);
      yHtml += `
        <line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${PAD.left + PLOT_W}" y2="${py.toFixed(1)}" stroke="rgba(245,237,224,0.07)" stroke-width="1"/>
        <text x="${PAD.left - 8}" y="${(py + 3.5).toFixed(1)}" text-anchor="end" fill="#8D8072" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${Math.round(v)}%</text>
      `;
    }
    this.els.gridY.innerHTML = yHtml;

    // Render X ticks in display unit
    let xHtml = '';
    for (let u = 0; u <= maxDisplay + xTickStepDisplay * 0.01; u += xTickStepDisplay) {
      const wMl = unitToMl(u, unit);
      if (wMl > this.maxWaterMl * 1.005) break;
      const px = this._x(wMl);
      const label = unit === 'floz'
        ? (u === 0 ? '0' : Number(u.toFixed(2)).toString())
        : Math.round(u).toString();
      xHtml += `
        <line x1="${px.toFixed(1)}" y1="${PAD.top + PLOT_H}" x2="${px.toFixed(1)}" y2="${PAD.top + PLOT_H + 5}" stroke="rgba(245,237,224,0.22)" stroke-width="1"/>
        <text x="${px.toFixed(1)}" y="${PAD.top + PLOT_H + 18}" text-anchor="middle" fill="#8D8072" font-size="10" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${label}</text>
      `;
    }
    this.els.gridX.innerHTML = xHtml;
    this.els.xTitle.textContent = unit === 'floz' ? 'Water Added (fl oz)' : 'Water Added (mL)';

    // Position active point & tooltip first so milestone labels can avoid overlapping it
    const ax = this._x(currentWaterMl);
    const ay = this._y(currentAbv);

    this.els.crossX.setAttribute('x1', ax.toFixed(2));
    this.els.crossX.setAttribute('x2', ax.toFixed(2));
    this.els.crossY.setAttribute('y1', ay.toFixed(2));
    this.els.crossY.setAttribute('y2', ay.toFixed(2));

    this.els.halo.setAttribute('cx', ax.toFixed(2));
    this.els.halo.setAttribute('cy', ay.toFixed(2));
    this.els.dot.setAttribute('cx', ax.toFixed(2));
    this.els.dot.setAttribute('cy', ay.toFixed(2));

    const drops = Math.round(mlToDrops(currentWaterMl));
    const topStr = `${currentAbv.toFixed(1)}% ABV`;
    const botStr = `${formatVolume(currentWaterMl, unit, { compact: true })} · ${drops} dr`;

    const tipW = 136;
    const tipH = 36;
    let tipX = ax + 12;
    if (tipX + tipW > PAD.left + PLOT_W) {
      tipX = ax - tipW - 12;
    }
    tipX = Math.max(PAD.left + 4, Math.min(PAD.left + PLOT_W - tipW - 4, tipX));
    let tipY = ay - tipH - 10;
    if (tipY < PAD.top + 2) {
      tipY = Math.min(PAD.top + PLOT_H - tipH - 4, ay + 14);
    }

    this.els.tipBg.setAttribute('x', tipX.toFixed(1));
    this.els.tipBg.setAttribute('y', tipY.toFixed(1));
    this.els.tipBg.setAttribute('width', tipW);
    this.els.tipTop.setAttribute('x', (tipX + 10).toFixed(1));
    this.els.tipTop.setAttribute('y', (tipY + 15).toFixed(1));
    this.els.tipTop.textContent = topStr;
    this.els.tipBot.setAttribute('x', (tipX + 10).toFixed(1));
    this.els.tipBot.setAttribute('y', (tipY + 29).toFixed(1));
    this.els.tipBot.textContent = botStr;

    // Subtle whisky milestone reference guides (46%, 40%, 25% nosing)
    const benchmarks = [
      { abv: 46, tag: '46% Classic' },
      { abv: 40, tag: '40% Std' },
      { abv: 25, tag: '25% Nosing' },
    ];
    let mHtml = '';
    for (const bm of benchmarks) {
      if (bm.abv < safeInit - 1 && bm.abv > this.minAbv + 1 && bm.abv < this.maxAbv - 1) {
        const py = this._y(bm.abv);
        const labelXLeft = PAD.left + PLOT_W - 68;
        const labelYTop = py - 14;
        const overlapsTooltip =
          tipX + tipW > labelXLeft - 6 &&
          tipX < PAD.left + PLOT_W &&
          tipY + tipH > labelYTop - 2 &&
          tipY < py + 4;
        mHtml += `
          <line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${PAD.left + PLOT_W}" y2="${py.toFixed(1)}" stroke="rgba(228,155,63,0.16)" stroke-width="1" stroke-dasharray="2 4"/>
          ${overlapsTooltip ? '' : `<text x="${PAD.left + PLOT_W - 4}" y="${(py - 4).toFixed(1)}" text-anchor="end" fill="rgba(228,155,63,0.62)" font-size="9" font-family="system-ui, -apple-system, sans-serif">${bm.tag}</text>`}
        `;
      }
    }
    this.els.milestones.innerHTML = mHtml;
  }
}
