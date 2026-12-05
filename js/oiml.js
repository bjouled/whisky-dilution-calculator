/**
 * OIML R 22 (1975) International Alcoholometric Tables — 20 °C Reference Solver
 *
 * Implements the official 12-term polynomial for the density of ethanol-water
 * mixtures at t = 20 °C (where all (t - 20) temperature cross-terms vanish):
 *
 *   rho(p, 20 °C) = sum_{k=1..12} A_k * p^(k-1)   [kg/m^3]
 *
 * where p in [0, 1] is the ethanol mass fraction (ABW).
 */

export const OIML_A_COEFFS = Object.freeze([
   9.982012300e2,   // k = 1  (p^0)  pure water at 20 °C: 998.201230 kg/m^3
  -1.929769495e2,   // k = 2  (p^1)
   3.891238958e2,   // k = 3  (p^2)
  -1.668103923e3,   // k = 4  (p^3)
   1.352215441e4,   // k = 5  (p^4)
  -8.829278388e4,   // k = 6  (p^5)
   3.062874042e5,   // k = 7  (p^6)
  -6.138381234e5,   // k = 8  (p^7)
   7.470172998e5,   // k = 9  (p^8)
  -5.478461354e5,   // k = 10 (p^9)
   2.234460334e5,   // k = 11 (p^10)
  -3.903285426e4,   // k = 12 (p^11)
]);

/**
 * Evaluates ethanol-water mixture density at 20 °C using Horner's method.
 * @param {number} p Mass fraction of ethanol (ABW), in [0, 1].
 * @returns {number} Density in kg/m^3.
 */
export function densityAt20C(p) {
  const clamped = Math.max(0, Math.min(1, p));
  let acc = 0;
  for (let i = OIML_A_COEFFS.length - 1; i >= 0; i -= 1) {
    acc = acc * clamped + OIML_A_COEFFS[i];
  }
  return acc;
}

export const RHO_WATER_20 = OIML_A_COEFFS[0];        // 998.201230 kg/m^3
export const RHO_ETHANOL_20 = densityAt20C(1.0);     // 789.239123 kg/m^3

/**
 * Converts ethanol mass fraction (ABW) to volume fraction (ABV) at 20 °C.
 * @param {number} p Mass fraction in [0, 1].
 * @returns {number} Volume fraction in [0, 1].
 */
export function abwToAbv(p) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  return Math.max(0, Math.min(1, (p * densityAt20C(p)) / RHO_ETHANOL_20));
}

/**
 * Inverts abwToAbv(p) via bisection to full IEEE-754 double precision.
 * Since abwToAbv is strictly monotonically increasing on [0, 1], bisection
 * guarantees convergence to ~1e-16 without numerical instability.
 * @param {number} abvFraction Volume fraction in [0, 1].
 * @returns {number} Mass fraction (ABW) in [0, 1].
 */
export function abvToAbw(abvFraction) {
  if (abvFraction <= 0) return 0;
  if (abvFraction >= 1) return 1;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 64; i += 1) {
    const mid = 0.5 * (lo + hi);
    if (abwToAbv(mid) < abvFraction) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Forward dilution: given initial whisky volume, initial ABV (%), and added water (mL),
 * computes final ABV, final volume, and OIML 20 °C volume contraction.
 */
export function diluteForward({ volumeMl, initialAbvPct, waterMl, useOiml = true }) {
  const safeVol = Math.max(0, Number(volumeMl) || 0);
  const safeAbv = Math.max(0, Math.min(100, Number(initialAbvPct) || 0));
  const safeWater = Math.max(0, Number(waterMl) || 0);

  if (safeVol <= 0) {
    return {
      valid: false,
      error: 'Enter a pour volume greater than 0.',
      finalAbvPct: 0,
      idealAbvPct: 0,
      finalVolumeMl: 0,
      idealVolumeMl: 0,
      waterMl: safeWater,
      contractionMl: 0,
      contractionPct: 0,
      densityFinal: RHO_WATER_20,
      usProof: 0,
    };
  }

  const idealVolumeMl = safeVol + safeWater;
  const idealAbvPct = idealVolumeMl > 0 ? (safeAbv * safeVol) / idealVolumeMl : 0;

  if (!useOiml || safeWater === 0 || safeAbv === 0) {
    const p0 = abvToAbw(safeAbv / 100);
    return {
      valid: true,
      error: null,
      finalAbvPct: idealAbvPct,
      idealAbvPct,
      finalVolumeMl: idealVolumeMl,
      idealVolumeMl,
      waterMl: safeWater,
      contractionMl: 0,
      contractionPct: 0,
      densityFinal: densityAt20C(p0),
      usProof: idealAbvPct * 2,
    };
  }

  const p0 = abvToAbw(safeAbv / 100);
  const rho0 = densityAt20C(p0);
  const massWhisky = safeVol * (rho0 / 1000);          // grams
  const massEthanol = massWhisky * p0;                 // grams
  const massWater = safeWater * (RHO_WATER_20 / 1000); // grams
  const massTotal = massWhisky + massWater;

  const pFinal = massEthanol / massTotal;
  const rhoFinal = densityAt20C(pFinal);
  const finalVolumeMl = massTotal / (rhoFinal / 1000);
  const finalAbvPct = abwToAbv(pFinal) * 100;
  const contractionMl = Math.max(0, idealVolumeMl - finalVolumeMl);
  const contractionPct = idealVolumeMl > 0 ? (contractionMl / idealVolumeMl) * 100 : 0;

  return {
    valid: true,
    error: null,
    finalAbvPct,
    idealAbvPct,
    finalVolumeMl,
    idealVolumeMl,
    waterMl: safeWater,
    contractionMl,
    contractionPct,
    densityFinal: rhoFinal,
    usProof: finalAbvPct * 2,
  };
}

/**
 * Reverse dilution: given initial whisky volume, initial ABV (%), and desired target ABV (%),
 * computes required water volume (mL), final volume, and OIML 20 °C contraction delta.
 */
export function diluteReverse({ volumeMl, initialAbvPct, targetAbvPct, useOiml = true }) {
  const safeVol = Math.max(0, Number(volumeMl) || 0);
  const safeInit = Math.max(0, Math.min(100, Number(initialAbvPct) || 0));
  const safeTarget = Math.max(0, Math.min(100, Number(targetAbvPct) || 0));

  if (safeVol <= 0) {
    return {
      valid: false,
      error: 'Enter a pour volume greater than 0.',
      waterMl: 0,
      idealWaterMl: 0,
      extraWaterMl: 0,
      finalVolumeMl: 0,
      idealVolumeMl: 0,
      finalAbvPct: safeTarget,
      contractionMl: 0,
      contractionPct: 0,
      usProof: safeTarget * 2,
    };
  }

  if (safeInit <= 0 || safeTarget <= 0) {
    return {
      valid: false,
      error: 'ABV values must be above 0%.',
      waterMl: 0,
      idealWaterMl: 0,
      extraWaterMl: 0,
      finalVolumeMl: safeVol,
      idealVolumeMl: safeVol,
      finalAbvPct: safeInit,
      contractionMl: 0,
      contractionPct: 0,
      usProof: safeInit * 2,
    };
  }

  if (safeTarget > safeInit) {
    return {
      valid: false,
      error: `Target ABV (${safeTarget.toFixed(1)}%) cannot exceed starting ABV (${safeInit.toFixed(1)}%).`,
      waterMl: 0,
      idealWaterMl: 0,
      extraWaterMl: 0,
      finalVolumeMl: safeVol,
      idealVolumeMl: safeVol,
      finalAbvPct: safeInit,
      contractionMl: 0,
      contractionPct: 0,
      usProof: safeInit * 2,
    };
  }

  if (Math.abs(safeTarget - safeInit) < 1e-9) {
    return {
      valid: true,
      error: null,
      waterMl: 0,
      idealWaterMl: 0,
      extraWaterMl: 0,
      finalVolumeMl: safeVol,
      idealVolumeMl: safeVol,
      finalAbvPct: safeInit,
      contractionMl: 0,
      contractionPct: 0,
      usProof: safeInit * 2,
    };
  }

  const idealWaterMl = safeVol * (safeInit / safeTarget - 1);

  if (!useOiml) {
    const finalVolumeMl = safeVol + idealWaterMl;
    return {
      valid: true,
      error: null,
      waterMl: idealWaterMl,
      idealWaterMl,
      extraWaterMl: 0,
      finalVolumeMl,
      idealVolumeMl: finalVolumeMl,
      finalAbvPct: safeTarget,
      contractionMl: 0,
      contractionPct: 0,
      usProof: safeTarget * 2,
    };
  }

  const p0 = abvToAbw(safeInit / 100);
  const rho0 = densityAt20C(p0);
  const massWhisky = safeVol * (rho0 / 1000);
  const massEthanol = massWhisky * p0;

  const pTarget = abvToAbw(safeTarget / 100);
  const rhoTarget = densityAt20C(pTarget);
  const massTotal = massEthanol / pTarget;
  const massWaterNeeded = Math.max(0, massTotal - massWhisky);

  const waterMl = massWaterNeeded / (RHO_WATER_20 / 1000);
  const finalVolumeMl = massTotal / (rhoTarget / 1000);
  const idealVolumeMl = safeVol + waterMl;
  const contractionMl = Math.max(0, idealVolumeMl - finalVolumeMl);
  const contractionPct = idealVolumeMl > 0 ? (contractionMl / idealVolumeMl) * 100 : 0;
  const extraWaterMl = Math.max(0, waterMl - idealWaterMl);

  return {
    valid: true,
    error: null,
    waterMl,
    idealWaterMl,
    extraWaterMl,
    finalVolumeMl,
    idealVolumeMl,
    finalAbvPct: safeTarget,
    contractionMl,
    contractionPct,
    usProof: safeTarget * 2,
  };
}

/**
 * Classifies whisky strength into tasting zones for contextual guidance.
 */
export function classifyStrength(abvPct) {
  if (abvPct >= 62) {
    return {
      tier: 'hazmat',
      label: 'High Cask Strength',
      note: 'Intense cask heat; a few drops open volatile esters.',
    };
  }
  if (abvPct >= 53) {
    return {
      tier: 'cask',
      label: 'Cask Strength',
      note: 'Concentrated oils and oak spice; responds well to pipette drops.',
    };
  }
  if (abvPct >= 47) {
    return {
      tier: 'full',
      label: 'Full Proof',
      note: 'Generous weight and warmth with rounded palate tension.',
    };
  }
  if (abvPct >= 42.5) {
    return {
      tier: 'classic',
      label: 'Classic Dram',
      note: 'Balanced drinking strength for neat aroma and finish.',
    };
  }
  if (abvPct >= 35) {
    return {
      tier: 'soft',
      label: 'Open & Aromatic',
      note: 'Softened alcohol prickle; delicate malt and floral lift.',
    };
  }
  if (abvPct >= 20) {
    return {
      tier: 'nosing',
      label: 'Blender’s Nosing Zone',
      note: 'Classic 20–35% tasting strength used by master blenders.',
    };
  }
  return {
    tier: 'light',
    label: 'Lengthened Pour',
    note: 'Mizuwari / highball strength for crisp refreshment.',
  };
}
