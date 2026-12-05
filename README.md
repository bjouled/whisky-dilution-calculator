# Cask & Drop — Whisky Dilution Calculator PWA

An offline-first Android Progressive Web App for whisky enthusiasts, blenders, and cask-strength tasters.

**Live App:** https://bjouled.github.io/whisky-dilution-calculator/

## Features

- **Dual Calculation Modes**
  - **Add Water → ABV (Forward):** Calculate resulting ABV, US Proof, and final dram volume as you add drops or teaspoons of water.
  - **Target ABV → Water (Reverse):** Enter a desired drinking or nosing strength (e.g., 46%, 40%, 25% master blender nosing) to get the exact water required in `mL` / `fl oz`, drops, and teaspoons—with one-tap handoff into Forward mode for drop-by-drop fine-tuning.
- **Tactile Drop & Teaspoon Controls:** Quick `+1 drop` (`0.05 mL`), `+5 drops`, `+10 drops`, `+½ tsp` (`2.5 mL`), `+1 tsp` (`5.0 mL`), `−1 drop`, `Undo`, and `Reset Neat` controls with optional haptic feedback on Android.
- **Volume Units:** Instant switching between `mL` and US `fl oz` (`29.5735 mL`) without losing precision.
- **Optional OIML R 22 (1975) 20 °C Volume Contraction:** Uses the exact 12-term OIML alcoholometric density polynomial at 20 °C to model real ethanol–water hydrogen-bond volume shrinkage, showing the exact volume contraction ($\Delta V$) and divergence vs. simple linear dilution.
- **Glencairn Glass Visual:** Live SVG Glencairn nosing glass with volume-calibrated fill level, ABV-driven amber colour shift, falling droplet & surface ripple animation, and an optional pre-contraction meniscus reference line.
- **Interactive Dilution Curve:** Touch, mouse, and keyboard-scrubbable ABV vs. Water curve displaying OIML 20 °C alongside an ideal linear reference overlay and tasting strength benchmarks (`46%`, `40%`, `25%`).
- **Offline-First Android PWA:** Custom `any` and `maskable` icons, four Android home-screen app shortcuts (`Add Water`, `Target ABV`, `Nosing 25%`, `46% Dram`), zero external runtime dependencies, and a cache-first Service Worker (`sw.js`) that handles shortcut query strings offline.

## Installing on Android

1. Open https://bjouled.github.io/whisky-dilution-calculator/ in Chrome on Android.
2. Tap the **Install** button in the top bar (or Chrome menu → **Install app** / **Add to Home screen**).
3. Long-press the **Cask & Drop** home-screen icon to jump directly into **Add Water**, **Target ABV**, **Nosing 25%**, or **46% Dram** shortcuts—even in airplane mode.

## Local Development & Tests

No build step is required; serve the repository root over any static HTTP server:

```bash
python3 -m http.server 8080
```

Run the OIML R 22 math & unit conversion test suite with Node.js:

```bash
node --test tests/oiml.test.mjs
```
