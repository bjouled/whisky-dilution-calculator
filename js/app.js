import { diluteForward, diluteReverse, classifyStrength } from './oiml.js';
import {
  ML_PER_DROP,
  unitToMl,
  formatVolume,
  formatInputVolume,
  formatDropTspBreakdown,
  getPourPresets,
} from './units.js';
import { GlencairnVisual } from './glencairn.js';
import { DilutionCurveChart } from './curve.js';

const STORAGE_KEY = 'cask-and-drop-state-v1';

const DEFAULT_STATE = {
  mode: 'forward',      // 'forward' | 'reverse'
  unit: 'ml',           // 'ml' | 'floz'
  initialAbvPct: 58.4,  // % vol
  volumeMl: 50,         // canonical mL
  waterMl: 2.5,         // canonical mL (used in forward mode)
  targetAbvPct: 46.0,   // % vol (used in reverse mode)
  useOiml: true,        // OIML R 22 20 °C contraction toggle
};

function loadInitialState() {
  let state = { ...DEFAULT_STATE };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state = {
          ...state,
          mode: parsed.mode === 'reverse' ? 'reverse' : 'forward',
          unit: parsed.unit === 'floz' ? 'floz' : 'ml',
          initialAbvPct: clampNum(parsed.initialAbvPct, 5, 96, DEFAULT_STATE.initialAbvPct),
          volumeMl: clampNum(parsed.volumeMl, 0.5, 2000, DEFAULT_STATE.volumeMl),
          waterMl: clampNum(parsed.waterMl, 0, 2000, DEFAULT_STATE.waterMl),
          targetAbvPct: clampNum(parsed.targetAbvPct, 1, 95, DEFAULT_STATE.targetAbvPct),
          useOiml: typeof parsed.useOiml === 'boolean' ? parsed.useOiml : true,
        };
      }
    }
  } catch {
    // Ignore storage quota / private-mode errors
  }

  // Apply Android PWA shortcut URL parameters (?mode=forward|reverse&target=25&unit=floz)
  const params = new URLSearchParams(window.location.search);
  const qMode = params.get('mode');
  if (qMode === 'forward' || qMode === 'reverse') {
    state.mode = qMode;
  }
  const qTarget = parseFloat(params.get('target'));
  if (Number.isFinite(qTarget) && qTarget >= 5 && qTarget < 95) {
    state.targetAbvPct = qTarget;
    if (state.initialAbvPct <= qTarget) {
      state.initialAbvPct = Math.min(65, Math.max(58.4, qTarget + 12));
    }
  }
  const qUnit = params.get('unit');
  if (qUnit === 'ml' || qUnit === 'floz') {
    state.unit = qUnit;
  }

  return state;
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function hapticTap() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(10);
  }
}

class WhiskyApp {
  constructor() {
    this.state = loadInitialState();
    this.waterHistory = [];
    this.deferredInstallPrompt = null;
    this.lastResult = null;

    this._cacheElements();
    this.glencairn = new GlencairnVisual(this.els.glencairnMount);
    this.curve = new DilutionCurveChart(this.els.curveMount, {
      onScrubWaterMl: (waterMl) => {
        this.state.waterMl = waterMl;
        this._syncInputs({ skipCurveFocus: true });
        this._render();
      },
      onScrubTargetAbv: (targetAbv) => {
        this.state.targetAbvPct = targetAbv;
        this._syncInputs({ skipCurveFocus: true });
        this._render();
      },
    });

    this._bindEvents();
    this._renderPourPresets();
    this._syncInputs();
    this._render();
    this._initPwa();
  }

  _cacheElements() {
    const q = (id) => document.getElementById(id);
    this.els = {
      btnInstall: q('btn-install'),
      unitMl: q('unit-ml'),
      unitFloz: q('unit-floz'),
      tabForward: q('tab-forward'),
      tabReverse: q('tab-reverse'),
      panelForward: q('panel-forward'),
      panelReverse: q('panel-reverse'),

      glencairnMount: q('glencairn-mount'),
      contractionGlassNote: q('contraction-glass-note'),
      curveMount: q('curve-mount'),
      curveSub: q('curve-sub'),
      legendMainLabel: q('legend-main-label'),
      legendIdealItem: q('legend-ideal-item'),

      heroEyebrow: q('hero-eyebrow'),
      heroValue: q('hero-value'),
      heroUnit: q('hero-unit'),
      heroSecondary: q('hero-secondary'),
      errorBanner: q('error-banner'),
      zoneStrip: q('zone-strip'),
      zoneLabel: q('zone-label'),
      zoneNote: q('zone-note'),

      stat1Label: q('stat-1-label'),
      stat1Value: q('stat-1-value'),
      stat1Sub: q('stat-1-sub'),
      stat2Label: q('stat-2-label'),
      stat2Value: q('stat-2-value'),
      stat2Sub: q('stat-2-sub'),
      statOimlWrap: q('stat-oiml-wrap'),
      statOimlValue: q('stat-oiml-value'),
      statOimlSub: q('stat-oiml-sub'),
      btnTransferForward: q('btn-transfer-forward'),

      inputInitAbv: q('input-initial-abv'),
      sliderInitAbv: q('slider-initial-abv'),
      inputPourVol: q('input-pour-vol'),
      suffixPourVol: q('suffix-pour-vol'),
      pourPresets: q('pour-presets'),

      inputWaterAdded: q('input-water-added'),
      suffixWaterAdded: q('suffix-water-added'),
      btnMinusDrop: q('btn-minus-drop'),
      btnUndoWater: q('btn-undo-water'),
      btnResetWater: q('btn-reset-water'),

      inputTargetAbv: q('input-target-abv'),
      sliderTargetAbv: q('slider-target-abv'),
      targetPresets: q('target-presets'),

      toggleOiml: q('toggle-oiml'),
      offlineDot: q('offline-dot'),
      offlineText: q('offline-text'),
      updateBanner: q('update-banner'),
      btnUpdateReload: q('btn-update-reload'),
      btnUpdateDismiss: q('btn-update-dismiss'),
    };
  }

  _persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore storage failures
    }
  }

  _pushWaterHistory() {
    this.waterHistory.push(this.state.waterMl);
    if (this.waterHistory.length > 25) {
      this.waterHistory.shift();
    }
    this.els.btnUndoWater.disabled = this.waterHistory.length === 0;
  }

  _bindEvents() {
    // Unit toggle
    [this.els.unitMl, this.els.unitFloz].forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextUnit = btn.dataset.unit;
        if (nextUnit === this.state.unit) return;
        this.state.unit = nextUnit;
        this._renderPourPresets();
        this._syncInputs();
        this._render();
      });
    });

    // Mode switcher
    [this.els.tabForward, this.els.tabReverse].forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextMode = tab.dataset.mode;
        if (nextMode === this.state.mode) return;
        this.state.mode = nextMode;
        if (nextMode === 'reverse' && this.state.targetAbvPct >= this.state.initialAbvPct) {
          this.state.targetAbvPct = Math.max(20, Number((this.state.initialAbvPct - 8).toFixed(1)));
        }
        this._syncInputs();
        this._render();
      });
    });

    // Starting ABV
    this.els.inputInitAbv.addEventListener('input', () => {
      const val = parseFloat(this.els.inputInitAbv.value);
      if (!Number.isFinite(val)) return;
      this.state.initialAbvPct = Math.max(1, Math.min(96, val));
      this.els.sliderInitAbv.value = Math.max(30, Math.min(75, this.state.initialAbvPct));
      this._render();
    });

    this.els.sliderInitAbv.addEventListener('input', () => {
      this.state.initialAbvPct = parseFloat(this.els.sliderInitAbv.value);
      this.els.inputInitAbv.value = this.state.initialAbvPct.toFixed(1);
      this._render();
    });

    document.querySelectorAll('[data-init-abv]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.state.initialAbvPct = parseFloat(chip.dataset.initAbv);
        this._syncInputs();
        this._render();
      });
    });

    // Pour volume
    this.els.inputPourVol.addEventListener('input', () => {
      const val = parseFloat(this.els.inputPourVol.value);
      if (!Number.isFinite(val) || val < 0) return;
      this.state.volumeMl = Math.min(2000, unitToMl(val, this.state.unit));
      this._render();
    });

    // Water added (Forward mode)
    this.els.inputWaterAdded.addEventListener('input', () => {
      const val = parseFloat(this.els.inputWaterAdded.value);
      if (!Number.isFinite(val) || val < 0) return;
      this.state.waterMl = Math.min(2000, unitToMl(val, this.state.unit));
      this._render();
    });

    // Quick drop / tsp increment buttons
    document.querySelectorAll('[data-add-ml]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const deltaMl = parseFloat(btn.dataset.addMl);
        this._pushWaterHistory();
        this.state.waterMl = Number(Math.min(2000, this.state.waterMl + deltaMl).toFixed(2));
        this._syncInputs();
        this._render();
        this.glencairn.triggerDropAnimation();
        hapticTap();
      });
    });

    this.els.btnMinusDrop.addEventListener('click', () => {
      if (this.state.waterMl <= 0) return;
      this._pushWaterHistory();
      this.state.waterMl = Number(Math.max(0, this.state.waterMl - ML_PER_DROP).toFixed(2));
      this._syncInputs();
      this._render();
      hapticTap();
    });

    this.els.btnUndoWater.addEventListener('click', () => {
      if (this.waterHistory.length === 0) return;
      this.state.waterMl = this.waterHistory.pop();
      this.els.btnUndoWater.disabled = this.waterHistory.length === 0;
      this._syncInputs();
      this._render();
    });

    this.els.btnResetWater.addEventListener('click', () => {
      if (this.state.waterMl === 0) return;
      this._pushWaterHistory();
      this.state.waterMl = 0;
      this._syncInputs();
      this._render();
    });

    // Target ABV (Reverse mode)
    this.els.inputTargetAbv.addEventListener('input', () => {
      const val = parseFloat(this.els.inputTargetAbv.value);
      if (!Number.isFinite(val)) return;
      this.state.targetAbvPct = Math.max(1, Math.min(95, val));
      this.els.sliderTargetAbv.value = Math.max(15, Math.min(70, this.state.targetAbvPct));
      this._render();
    });

    this.els.sliderTargetAbv.addEventListener('input', () => {
      this.state.targetAbvPct = parseFloat(this.els.sliderTargetAbv.value);
      this.els.inputTargetAbv.value = this.state.targetAbvPct.toFixed(1);
      this._render();
    });

    document.querySelectorAll('[data-target-abv]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.state.targetAbvPct = parseFloat(chip.dataset.targetAbv);
        this._syncInputs();
        this._render();
      });
    });

    // Transfer required water from Reverse -> Forward mode for drop-by-drop fine tuning
    this.els.btnTransferForward.addEventListener('click', () => {
      if (!this.lastResult || !this.lastResult.valid) return;
      this._pushWaterHistory();
      this.state.waterMl = Number(this.lastResult.waterMl.toFixed(2));
      this.state.mode = 'forward';
      this._syncInputs();
      this._render();
      this.glencairn.triggerDropAnimation();
    });

    // OIML 20°C toggle
    this.els.toggleOiml.addEventListener('change', () => {
      this.state.useOiml = this.els.toggleOiml.checked;
      this._render();
    });
  }

  _renderPourPresets() {
    const presets = getPourPresets(this.state.unit);
    this.els.pourPresets.innerHTML = '';
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.textContent = p.label;
      btn.dataset.pourMl = p.ml.toFixed(4);
      btn.addEventListener('click', () => {
        this.state.volumeMl = Number(p.ml.toFixed(2));
        this._syncInputs();
        this._render();
      });
      this.els.pourPresets.appendChild(btn);
    }
  }

  _syncInputs() {
    const { mode, unit, initialAbvPct, volumeMl, waterMl, targetAbvPct, useOiml } = this.state;

    // Unit toggle buttons
    this.els.unitMl.classList.toggle('is-active', unit === 'ml');
    this.els.unitMl.setAttribute('aria-pressed', String(unit === 'ml'));
    this.els.unitFloz.classList.toggle('is-active', unit === 'floz');
    this.els.unitFloz.setAttribute('aria-pressed', String(unit === 'floz'));

    const unitSuffix = unit === 'floz' ? 'fl oz' : 'mL';
    this.els.suffixPourVol.textContent = unitSuffix;
    this.els.suffixWaterAdded.textContent = unitSuffix;

    // Mode tabs & panels
    const isForward = mode === 'forward';
    this.els.tabForward.classList.toggle('is-active', isForward);
    this.els.tabForward.setAttribute('aria-selected', String(isForward));
    this.els.tabReverse.classList.toggle('is-active', !isForward);
    this.els.tabReverse.setAttribute('aria-selected', String(!isForward));
    this.els.panelForward.hidden = !isForward;
    this.els.panelReverse.hidden = isForward;

    // Numeric fields & sliders
    this.els.inputInitAbv.value = Number(initialAbvPct.toFixed(1));
    this.els.sliderInitAbv.value = Math.max(30, Math.min(75, initialAbvPct));
    this.els.inputPourVol.value = formatInputVolume(volumeMl, unit);
    this.els.inputWaterAdded.value = formatInputVolume(waterMl, unit);
    this.els.inputTargetAbv.value = Number(targetAbvPct.toFixed(1));
    this.els.sliderTargetAbv.max = Math.max(20, Math.min(75, Math.floor(initialAbvPct * 10) / 10));
    this.els.sliderTargetAbv.value = Math.max(15, Math.min(Number(this.els.sliderTargetAbv.max), targetAbvPct));

    this.els.toggleOiml.checked = useOiml;
  }

  _updateActiveChips() {
    const { initialAbvPct, volumeMl, targetAbvPct } = this.state;

    document.querySelectorAll('[data-init-abv]').forEach((chip) => {
      const val = parseFloat(chip.dataset.initAbv);
      chip.classList.toggle('is-active', Math.abs(val - initialAbvPct) < 0.05);
    });

    this.els.pourPresets.querySelectorAll('[data-pour-ml]').forEach((chip) => {
      const val = parseFloat(chip.dataset.pourMl);
      chip.classList.toggle('is-active', Math.abs(val - volumeMl) < 0.25);
    });

    document.querySelectorAll('[data-target-abv]').forEach((chip) => {
      const val = parseFloat(chip.dataset.targetAbv);
      chip.disabled = val > initialAbvPct;
      chip.classList.toggle('is-active', !chip.disabled && Math.abs(val - targetAbvPct) < 0.05);
    });
  }

  _render() {
    const { mode, unit, initialAbvPct, volumeMl, waterMl, targetAbvPct, useOiml } = this.state;

    const result =
      mode === 'forward'
        ? diluteForward({ volumeMl, initialAbvPct, waterMl, useOiml })
        : diluteReverse({ volumeMl, initialAbvPct, targetAbvPct, useOiml });

    this.lastResult = result;
    this._updateActiveChips();
    this._persist();

    // Update target slider ceiling when initial ABV changes
    const maxTargetSlider = Math.max(15, Math.min(75, initialAbvPct));
    this.els.sliderTargetAbv.max = maxTargetSlider.toFixed(1);

    // Handle validation state
    if (!result.valid) {
      this.els.errorBanner.hidden = false;
      this.els.errorBanner.textContent = result.error;
    } else {
      this.els.errorBanner.hidden = true;
    }

    const activeWaterMl = result.valid ? result.waterMl : 0;
    const breakdown = formatDropTspBreakdown(activeWaterMl);
    const finalAbv = result.valid ? result.finalAbvPct : initialAbvPct;
    const finalVol = result.valid ? result.finalVolumeMl : volumeMl;
    const idealVol = result.valid ? result.idealVolumeMl : volumeMl;
    const waterSharePct = finalVol > 0 ? (activeWaterMl / idealVol) * 100 : 0;

    if (mode === 'forward') {
      this.els.heroEyebrow.textContent = 'Resulting Strength';
      this.els.heroValue.textContent = finalAbv.toFixed(1);
      this.els.heroUnit.textContent = '% ABV';
      const abvDrop = Math.max(0, initialAbvPct - finalAbv);
      this.els.heroSecondary.textContent =
        activeWaterMl > 0
          ? `${result.usProof.toFixed(1)} US Proof · −${abvDrop.toFixed(1)}% from neat`
          : `${result.usProof.toFixed(1)} US Proof · Neat dram`;

      this.els.stat1Label.textContent = 'Water Added';
      this.els.stat1Value.textContent = formatVolume(activeWaterMl, unit);
      this.els.stat1Sub.textContent = breakdown.comboLabel;

      this.els.stat2Label.textContent = 'Final Dram';
      this.els.stat2Value.textContent = formatVolume(finalVol, unit);
      this.els.stat2Sub.textContent =
        activeWaterMl > 0 ? `${waterSharePct.toFixed(1)}% water by pour` : 'Undiluted pour';

      this.els.btnTransferForward.hidden = true;
      this.els.curveSub.textContent = 'Drag across the curve to scrub water added';
    } else {
      this.els.heroEyebrow.textContent = 'Water Required';
      if (result.valid) {
        const displayVal = formatVolume(activeWaterMl, unit);
        const parts = displayVal.split(' ');
        this.els.heroValue.textContent = parts[0];
        this.els.heroUnit.textContent = parts.slice(1).join(' ');
        this.els.heroSecondary.textContent = `${breakdown.comboLabel} · ${breakdown.dropsLabel}`;
      } else {
        this.els.heroValue.textContent = '—';
        this.els.heroUnit.textContent = unit === 'floz' ? 'fl oz' : 'mL';
        this.els.heroSecondary.textContent = 'Adjust target below starting ABV';
      }

      this.els.stat1Label.textContent = 'Target Strength';
      this.els.stat1Value.textContent = `${finalAbv.toFixed(1)}% ABV`;
      this.els.stat1Sub.textContent = `${(finalAbv * 2).toFixed(1)} US Proof`;

      this.els.stat2Label.textContent = 'Final Dram';
      this.els.stat2Value.textContent = formatVolume(finalVol, unit);
      this.els.stat2Sub.textContent =
        activeWaterMl > 0 ? `${breakdown.tspLabel} · ${waterSharePct.toFixed(1)}% water` : 'Already at target';

      this.els.btnTransferForward.hidden = !(result.valid && activeWaterMl > 0);
      this.els.curveSub.textContent = 'Drag across the curve to dial in your target ABV';
    }

    // Tasting zone badge
    const zone = classifyStrength(finalAbv);
    this.els.zoneLabel.textContent = zone.label;
    this.els.zoneNote.textContent = zone.note;

    // OIML 20°C contraction readout
    if (useOiml) {
      this.els.statOimlWrap.hidden = false;
      const contractionMl = result.valid ? result.contractionMl : 0;
      const contractionDrops = Math.round(contractionMl / ML_PER_DROP);
      if (contractionMl >= 0.005) {
        this.els.statOimlValue.textContent = `−${formatVolume(contractionMl, unit)} (${result.contractionPct.toFixed(2)}%)`;
        if (mode === 'forward') {
          const abvDiff = result.finalAbvPct - result.idealAbvPct;
          this.els.statOimlSub.textContent = `+${abvDiff.toFixed(2)}% ABV higher than ideal linear mix`;
        } else {
          const extraDrops = Math.round((result.extraWaterMl || 0) / ML_PER_DROP);
          this.els.statOimlSub.textContent = `+${formatVolume(result.extraWaterMl || 0, unit)} (+${extraDrops} drops) vs. linear formula`;
        }
      } else {
        this.els.statOimlValue.textContent = '0.0 mL';
        this.els.statOimlSub.textContent =
          activeWaterMl === 0
            ? 'Add water to observe ethanol–water contraction'
            : `Negligible (< 1 drop · ${contractionDrops} dr)`;
      }
    } else {
      this.els.statOimlWrap.hidden = true;
    }

    // Update glass caption & curve legend
    const showContractionLine = useOiml && result.valid && result.contractionMl >= 0.08;
    this.els.contractionGlassNote.hidden = !showContractionLine;
    this.els.legendMainLabel.textContent = useOiml ? 'OIML 20 °C' : 'Ideal linear';
    this.els.legendIdealItem.hidden = !useOiml;

    // Update Glencairn visual & interactive dilution curve
    this.glencairn.update({
      finalVolumeMl: finalVol,
      idealVolumeMl: idealVol,
      finalAbvPct: finalAbv,
      waterMl: activeWaterMl,
      useOiml,
    });
    this.curve.update(this.state, result);
  }

  _initPwa() {
    // Offline / online badge
    const syncNetworkStatus = () => {
      const online = navigator.onLine;
      this.els.offlineDot.classList.toggle('is-offline', !online);
      this.els.offlineText.textContent = online ? 'Offline-ready PWA' : 'Working offline';
    };
    window.addEventListener('online', syncNetworkStatus);
    window.addEventListener('offline', syncNetworkStatus);
    syncNetworkStatus();

    // Android / Chromium install prompt capture
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredInstallPrompt = event;
      this.els.btnInstall.hidden = false;
    });

    this.els.btnInstall.addEventListener('click', async () => {
      if (!this.deferredInstallPrompt) return;
      this.deferredInstallPrompt.prompt();
      try {
        await this.deferredInstallPrompt.userChoice;
      } finally {
        this.deferredInstallPrompt = null;
        this.els.btnInstall.hidden = true;
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      this.els.btnInstall.hidden = true;
    });

    // Register offline-first Service Worker & handle in-app update banner
    if ('serviceWorker' in navigator) {
      let waitingWorker = null;
      let reloading = false;
      let lastUpdateCheck = 0;

      const showUpdateBanner = (worker) => {
        if (!worker) return;
        waitingWorker = worker;
        this.els.updateBanner.hidden = false;
      };

      this.els.btnUpdateReload.addEventListener('click', () => {
        if (waitingWorker) {
          this.els.btnUpdateReload.disabled = true;
          this.els.btnUpdateReload.textContent = 'Updating…';
          waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      });

      this.els.btnUpdateDismiss.addEventListener('click', () => {
        this.els.updateBanner.hidden = true;
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });

      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('./sw.js', { scope: './', updateViaCache: 'none' })
          .then((reg) => {
            if (reg.waiting && navigator.serviceWorker.controller) {
              showUpdateBanner(reg.waiting);
            }

            reg.addEventListener('updatefound', () => {
              const incoming = reg.installing;
              if (!incoming) return;
              incoming.addEventListener('statechange', () => {
                if (incoming.state === 'installed' && navigator.serviceWorker.controller) {
                  showUpdateBanner(incoming);
                }
              });
            });

            const checkForUpdate = () => {
              if (!navigator.onLine) return;
              const now = Date.now();
              if (now - lastUpdateCheck < 60_000) return;
              lastUpdateCheck = now;
              reg.update().catch(() => {});
            };

            document.addEventListener('visibilitychange', () => {
              if (document.visibilityState === 'visible') {
                checkForUpdate();
              }
            });
            window.addEventListener('online', checkForUpdate);
          })
          .catch((err) => {
            console.warn('Service worker registration failed:', err);
          });
      });
    }
  }
}

new WhiskyApp();
