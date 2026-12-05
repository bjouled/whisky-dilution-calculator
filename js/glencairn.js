/**
 * Bespoke Glencairn Glass SVG visual.
 *
 * Renders an authentic crystal Glencairn nosing glass with:
 * - Dynamic liquid fill level scaled organically to the bowl's real geometry
 * - ABV-driven colour transition (burnished mahogany cask strength -> golden honey)
 * - Subtle OIML 20 °C contracted meniscus reference marker when volume contraction occurs
 * - Animated falling crystal droplet & surface ripple on quick water additions
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

// Glencairn bowl internal geometry inside a 200x268 viewBox
// Rim: y = 44 (x = 64..136, width 72)
// Waist/belly max width: y = 148 (x = 34..166, width 132)
// Bowl bottom: y = 204 (rounded base)
const BOWL_TOP_Y = 46;
const BOWL_BOT_Y = 204;

// Approximate half-width of the Glencairn bowl at a given y in [44, 204]
function bowlHalfWidthAt(y) {
  const t = Math.max(0, Math.min(1, (y - BOWL_TOP_Y) / (BOWL_BOT_Y - BOWL_TOP_Y)));
  if (t < 0.65) {
    // Taper outward from rim (36) to widest belly (66)
    const u = t / 0.65;
    const ease = 0.5 - 0.5 * Math.cos(Math.PI * u);
    return 35 + 30.5 * ease;
  }
  // Curve inward smoothly at the bottom of the bowl
  const u = (t - 0.65) / 0.35;
  return 65.5 * Math.sqrt(Math.max(0.05, 1 - u * u * 0.88));
}

/**
 * Maps final volume in mL to a visually authentic liquid fill fraction in [0.06, 0.86].
 * A classic 50 mL dram fills right up to the wide belly (~46% height); 120 mL reaches
 * high into the tulip chimney without overflowing.
 */
function volumeToFillFraction(finalVolumeMl) {
  if (finalVolumeMl <= 0) return 0;
  // Smooth saturating curve calibrated around Glencairn 175 mL brim capacity
  const capacityMl = 165;
  const ratio = Math.max(0, finalVolumeMl) / capacityMl;
  const curved = Math.pow(Math.min(1, ratio), 0.72);
  return Math.max(0.07, Math.min(0.88, curved * 0.88));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function hsl(h, s, l) {
  return `hsl(${h.toFixed(1)}, ${s.toFixed(1)}%, ${l.toFixed(1)}%)`;
}

/**
 * Computes rich whisky liquid gradient stops based on ABV and water fraction.
 * High ABV cask strength leans deep copper-mahogany; diluted whisky brightens to warm gold.
 */
function whiskyColors(abvPct, waterRatio) {
  const strength = Math.max(0, Math.min(1, (abvPct - 18) / 48));
  const clarity = Math.max(0, Math.min(1, waterRatio));

  const topHue = lerp(45, 36, strength);
  const topSat = lerp(74, 86, strength) - clarity * 6;
  const topLight = lerp(68, 56, strength) + clarity * 4;

  const midHue = lerp(39, 27, strength);
  const midSat = lerp(76, 84, strength);
  const midLight = lerp(52, 41, strength) + clarity * 3;

  const botHue = lerp(30, 18, strength);
  const botSat = lerp(74, 82, strength);
  const botLight = lerp(31, 21, strength) + clarity * 2;

  const meniscusLight = Math.min(86, topLight + 14);

  return {
    top: hsl(topHue, topSat, topLight),
    mid: hsl(midHue, midSat, midLight),
    bot: hsl(botHue, botSat, botLight),
    meniscus: hsl(topHue + 2, Math.min(92, topSat + 4), meniscusLight),
    glow: hsl(midHue, 82, 50),
  };
}

export class GlencairnVisual {
  constructor(container) {
    this.container = container;
    this._rippleTimer = null;
    this._renderScaffold();
  }

  _renderScaffold() {
    this.container.innerHTML = `
      <svg class="glencairn-svg" viewBox="0 0 200 268" width="200" height="268" role="img" aria-labelledby="glencairn-title glencairn-desc">
        <title id="glencairn-title">Glencairn Whisky Glass</title>
        <desc id="glencairn-desc">Live visualization of dram volume, colour, and dilution level.</desc>
        <defs>
          <clipPath id="gc-bowl-clip">
            <path d="M 65 44 C 57 82, 34 106, 34 148 C 34 185, 63 204, 100 204 C 137 204, 166 185, 166 148 C 166 106, 143 82, 135 44 Z"/>
          </clipPath>
          <linearGradient id="gc-liquid-grad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop id="gc-stop-top" offset="0%" stop-color="#F2B854"/>
            <stop id="gc-stop-mid" offset="48%" stop-color="#CC7222"/>
            <stop id="gc-stop-bot" offset="100%" stop-color="#7B320C"/>
          </linearGradient>
          <radialGradient id="gc-aura-grad" cx="50%" cy="55%" r="50%">
            <stop id="gc-aura-stop" offset="0%" stop-color="#D88A30" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#D88A30" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="gc-glass-edge" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#F8EFE2" stop-opacity="0.82"/>
            <stop offset="45%" stop-color="#C9B396" stop-opacity="0.38"/>
            <stop offset="100%" stop-color="#F5E9D8" stop-opacity="0.72"/>
          </linearGradient>
          <linearGradient id="gc-base-fill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#F5E6D3" stop-opacity="0.20"/>
            <stop offset="55%" stop-color="#B69977" stop-opacity="0.09"/>
            <stop offset="100%" stop-color="#F5E6D3" stop-opacity="0.24"/>
          </linearGradient>
          <linearGradient id="gc-drop-grad" x1="25%" y1="10%" x2="80%" y2="100%">
            <stop offset="0%" stop-color="#ECF9FF"/>
            <stop offset="50%" stop-color="#87D2EC"/>
            <stop offset="100%" stop-color="#3F93B6"/>
          </linearGradient>
        </defs>

        <!-- Warm ambient glow behind bowl -->
        <ellipse id="gc-aura" cx="100" cy="158" rx="76" ry="62" fill="url(#gc-aura-grad)"/>

        <!-- Subtle shadow beneath glass foot -->
        <ellipse cx="100" cy="249" rx="44" ry="7" fill="#060403" opacity="0.65"/>

        <!-- Falling crystal water droplet (animated when user taps drop/tsp) -->
        <g id="gc-falling-drop" class="gc-drop" opacity="0">
          <path d="M 100 8 C 100 8, 107 19, 107 24 C 107 28, 103.9 31, 100 31 C 96.1 31, 93 28, 93 24 C 93 19, 100 8, 100 8 Z" fill="url(#gc-drop-grad)"/>
          <ellipse cx="97.8" cy="22" rx="1.6" ry="3" transform="rotate(-16 97.8 22)" fill="#FFFFFF" opacity="0.75"/>
        </g>

        <!-- Liquid body clipped inside the Glencairn bowl -->
        <g clip-path="url(#gc-bowl-clip)">
          <rect id="gc-liquid-rect" x="26" y="138" width="148" height="72" fill="url(#gc-liquid-grad)" class="gc-liquid-motion"/>

          <!-- Subtle louche swirl layer that shimmers gently on water addition -->
          <ellipse id="gc-swirl" cx="100" cy="156" rx="42" ry="12" fill="#FFF2D6" opacity="0" class="gc-swirl"/>

          <!-- OIML pre-contraction dashed reference line (only visible when OIML contraction > 0.05 mL) -->
          <line id="gc-ideal-line" x1="34" y1="136" x2="166" y2="136" stroke="#88D2EC" stroke-width="1" stroke-dasharray="3 3" opacity="0"/>

          <!-- Meniscus ellipses -->
          <ellipse id="gc-meniscus-outer" cx="100" cy="138" rx="64" ry="7.2" fill="#FAD88B" opacity="0.68" class="gc-liquid-motion"/>
          <ellipse id="gc-meniscus-inner" cx="100" cy="138" rx="44" ry="3.8" fill="#FFF4D4" opacity="0.34" class="gc-liquid-motion"/>

          <!-- Concentric droplet impact ripple -->
          <ellipse id="gc-ripple" cx="100" cy="138" rx="10" ry="2.2" fill="none" stroke="#EAF8FF" stroke-width="1.5" opacity="0"/>
        </g>

        <!-- Inner glass depth sheen -->
        <path d="M 65 44 C 57 82, 34 106, 34 148 C 34 185, 63 204, 100 204 C 137 204, 166 185, 166 148 C 166 106, 143 82, 135 44 Z" fill="#F8EFE2" fill-opacity="0.035"/>

        <!-- Heavy solid Glencairn crystal base -->
        <path d="M 76 201 C 75 214, 65 224, 59 233 C 56 238, 63 244, 100 244 C 137 244, 144 238, 141 233 C 135 224, 125 214, 124 201 C 116 204, 108 205, 100 205 C 92 205, 84 204, 76 201 Z" fill="url(#gc-base-fill)" stroke="url(#gc-glass-edge)" stroke-width="2" stroke-linejoin="round"/>
        <ellipse cx="100" cy="236" rx="35" ry="4.5" fill="none" stroke="#F5E9D8" stroke-opacity="0.22" stroke-width="1.2"/>

        <!-- Glass bowl outline -->
        <path d="M 65 44 C 57 82, 34 106, 34 148 C 34 185, 63 204, 100 204 C 137 204, 166 185, 166 148 C 166 106, 143 82, 135 44" fill="none" stroke="url(#gc-glass-edge)" stroke-width="2.2" stroke-linecap="round"/>

        <!-- Tulip rim -->
        <ellipse cx="100" cy="44" rx="35" ry="5.5" fill="none" stroke="url(#gc-glass-edge)" stroke-width="2"/>
        <ellipse cx="100" cy="44" rx="33" ry="4.2" fill="none" stroke="#FFF8EE" stroke-opacity="0.22" stroke-width="0.8"/>

        <!-- Left & right crystal specular highlights -->
        <path d="M 52 114 C 44 134, 45 159, 57 177" fill="none" stroke="#FFF7EB" stroke-opacity="0.34" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M 68 62 C 65 78, 60 92, 55 103" fill="none" stroke="#FFF7EB" stroke-opacity="0.22" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M 150 124 C 154 140, 152 158, 143 172" fill="none" stroke="#F8E2BF" stroke-opacity="0.16" stroke-width="1.6" stroke-linecap="round"/>

        <!-- Calibration ticks on side of glass (25 mL, 50 mL, 100 mL) -->
        <g class="gc-ticks" opacity="0.52">
          <line x1="168" y1="166" x2="175" y2="166" stroke="#A89B8C" stroke-width="1"/>
          <text x="178" y="169" fill="#A89B8C" font-size="8.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">25</text>
          <line x1="170" y1="142" x2="177" y2="142" stroke="#A89B8C" stroke-width="1"/>
          <text x="180" y="145" fill="#A89B8C" font-size="8.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">50</text>
          <line x1="162" y1="108" x2="169" y2="108" stroke="#A89B8C" stroke-width="1"/>
          <text x="172" y="111" fill="#A89B8C" font-size="8.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">100</text>
        </g>
      </svg>
    `;

    this.els = {
      liquidRect: this.container.querySelector('#gc-liquid-rect'),
      meniscusOuter: this.container.querySelector('#gc-meniscus-outer'),
      meniscusInner: this.container.querySelector('#gc-meniscus-inner'),
      idealLine: this.container.querySelector('#gc-ideal-line'),
      stopTop: this.container.querySelector('#gc-stop-top'),
      stopMid: this.container.querySelector('#gc-stop-mid'),
      stopBot: this.container.querySelector('#gc-stop-bot'),
      auraStop: this.container.querySelector('#gc-aura-stop'),
      fallingDrop: this.container.querySelector('#gc-falling-drop'),
      ripple: this.container.querySelector('#gc-ripple'),
      swirl: this.container.querySelector('#gc-swirl'),
      desc: this.container.querySelector('#glencairn-desc'),
    };
  }

  /**
   * Updates the glass liquid level, whisky amber hue, and optional OIML contraction line.
   */
  update({ finalVolumeMl, idealVolumeMl, finalAbvPct, waterMl, useOiml }) {
    const fill = volumeToFillFraction(finalVolumeMl);
    const surfaceY = BOWL_BOT_Y - fill * (BOWL_BOT_Y - BOWL_TOP_Y);
    const halfW = bowlHalfWidthAt(surfaceY);
    const rxOuter = Math.max(14, halfW + 1.5);
    const ryOuter = Math.max(3.5, Math.min(8.5, halfW * 0.115));

    this.els.liquidRect.setAttribute('y', surfaceY.toFixed(2));
    this.els.liquidRect.setAttribute('height', Math.max(0, BOWL_BOT_Y - surfaceY + 4).toFixed(2));

    this.els.meniscusOuter.setAttribute('cy', surfaceY.toFixed(2));
    this.els.meniscusOuter.setAttribute('rx', rxOuter.toFixed(2));
    this.els.meniscusOuter.setAttribute('ry', ryOuter.toFixed(2));

    this.els.meniscusInner.setAttribute('cy', surfaceY.toFixed(2));
    this.els.meniscusInner.setAttribute('rx', (rxOuter * 0.66).toFixed(2));
    this.els.meniscusInner.setAttribute('ry', (ryOuter * 0.52).toFixed(2));

    this.els.ripple.setAttribute('cy', surfaceY.toFixed(2));
    this.els.swirl.setAttribute('cy', Math.min(BOWL_BOT_Y - 12, surfaceY + 18).toFixed(2));

    const waterRatio = finalVolumeMl > 0 ? Math.min(1, waterMl / finalVolumeMl) : 0;
    const colors = whiskyColors(finalAbvPct, waterRatio);
    this.els.stopTop.setAttribute('stop-color', colors.top);
    this.els.stopMid.setAttribute('stop-color', colors.mid);
    this.els.stopBot.setAttribute('stop-color', colors.bot);
    this.els.meniscusOuter.setAttribute('fill', colors.meniscus);
    this.els.auraStop.setAttribute('stop-color', colors.glow);

    // Show subtle dashed uncontracted level when OIML contraction is noticeable
    const contractionMl = Math.max(0, (idealVolumeMl || finalVolumeMl) - finalVolumeMl);
    if (useOiml && contractionMl >= 0.08) {
      const idealFill = volumeToFillFraction(idealVolumeMl);
      const idealY = Math.min(surfaceY - 2, BOWL_BOT_Y - idealFill * (BOWL_BOT_Y - BOWL_TOP_Y));
      const idealHalfW = bowlHalfWidthAt(idealY);
      this.els.idealLine.setAttribute('y1', idealY.toFixed(2));
      this.els.idealLine.setAttribute('y2', idealY.toFixed(2));
      this.els.idealLine.setAttribute('x1', (100 - idealHalfW + 3).toFixed(2));
      this.els.idealLine.setAttribute('x2', (100 + idealHalfW - 3).toFixed(2));
      this.els.idealLine.setAttribute('opacity', '0.68');
    } else {
      this.els.idealLine.setAttribute('opacity', '0');
    }

    this.els.desc.textContent = `Glencairn glass containing ${finalVolumeMl.toFixed(1)} mL of whisky at ${finalAbvPct.toFixed(1)}% ABV.`;
  }

  /**
   * Triggers a crisp falling water drop + concentric surface ripple animation.
   */
  triggerDropAnimation() {
    const { fallingDrop, ripple, swirl } = this.els;
    fallingDrop.classList.remove('is-dropping');
    ripple.classList.remove('is-rippling');
    swirl.classList.remove('is-swirling');
    // Force reflow for repeated rapid taps
    void fallingDrop.getBoundingClientRect();
    fallingDrop.classList.add('is-dropping');
    ripple.classList.add('is-rippling');
    swirl.classList.add('is-swirling');

    clearTimeout(this._rippleTimer);
    this._rippleTimer = setTimeout(() => {
      fallingDrop.classList.remove('is-dropping');
      ripple.classList.remove('is-rippling');
      swirl.classList.remove('is-swirling');
    }, 700);
  }
}
