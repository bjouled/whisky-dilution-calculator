/**
 * Volume unit conversions and human-readable drop / teaspoon formatters.
 *
 * Canonical internal volume unit is milliliters (mL).
 * - 1 US fl oz = 29.5735295625 mL
 * - 1 pipette drop = 0.05 mL (20 drops per mL — standard pharmacopoeia & tasting pipette)
 * - 1 metric bar teaspoon = 5.0 mL (100 drops)
 */

export const ML_PER_FLOZ = 29.5735295625;
export const ML_PER_DROP = 0.05;
export const ML_PER_TSP = 5.0;

export function mlToUnit(ml, unit) {
  return unit === 'floz' ? ml / ML_PER_FLOZ : ml;
}

export function unitToMl(value, unit) {
  return unit === 'floz' ? value * ML_PER_FLOZ : value;
}

export function mlToDrops(ml) {
  return ml / ML_PER_DROP;
}

export function mlToTsp(ml) {
  return ml / ML_PER_TSP;
}

/**
 * Formats a volume in the active display unit with sensible precision.
 */
export function formatVolume(ml, unit, { compact = false } = {}) {
  const val = mlToUnit(ml, unit);
  if (unit === 'floz') {
    const decimals = val < 0.1 && val > 0 ? 3 : 2;
    return `${val.toFixed(decimals)}${compact ? ' oz' : ' fl oz'}`;
  }
  const decimals = val < 10 && val > 0 && Math.abs(val - Math.round(val)) > 0.005 ? 2 : 1;
  return `${val.toFixed(decimals)} mL`;
}

/**
 * Formats a numeric string for an input box in the active unit.
 */
export function formatInputVolume(ml, unit) {
  const val = mlToUnit(ml, unit);
  if (!Number.isFinite(val)) return '0';
  if (unit === 'floz') {
    return Number(val.toFixed(3)).toString();
  }
  return Number(val.toFixed(2)).toString();
}

/**
 * Breaks a water volume (mL) down into intuitive drops and teaspoons for bar/tasting use.
 */
export function formatDropTspBreakdown(waterMl) {
  if (waterMl <= 0.001) {
    return {
      drops: 0,
      tsp: 0,
      dropsLabel: '0 drops',
      tspLabel: '0 tsp',
      comboLabel: 'Neat (no water)',
    };
  }

  const totalDrops = Math.round(mlToDrops(waterMl));
  const totalTsp = mlToTsp(waterMl);
  const dropsLabel = `${totalDrops.toLocaleString()} ${totalDrops === 1 ? 'drop' : 'drops'}`;
  const tspLabel = `${totalTsp < 0.1 ? totalTsp.toFixed(2) : totalTsp.toFixed(2).replace(/\.?0+$/, '')} tsp`;

  let comboLabel;
  if (waterMl < 1.25) {
    comboLabel = dropsLabel;
  } else {
    const wholeTsp = Math.floor(waterMl / ML_PER_TSP);
    const remMl = waterMl - wholeTsp * ML_PER_TSP;
    const remDrops = Math.round(remMl / ML_PER_DROP);
    if (wholeTsp === 0) {
      comboLabel = `${dropsLabel} (${tspLabel})`;
    } else if (remDrops === 0) {
      comboLabel = `${wholeTsp} tsp`;
    } else {
      comboLabel = `${wholeTsp} tsp + ${remDrops} ${remDrops === 1 ? 'drop' : 'drops'}`;
    }
  }

  return {
    drops: totalDrops,
    tsp: totalTsp,
    dropsLabel,
    tspLabel,
    comboLabel,
  };
}

/**
 * Standard dram pour presets per unit.
 */
export function getPourPresets(unit) {
  if (unit === 'floz') {
    return [
      { label: '1 oz', ml: 1 * ML_PER_FLOZ },
      { label: '1.5 oz', ml: 1.5 * ML_PER_FLOZ },
      { label: '2 oz', ml: 2 * ML_PER_FLOZ },
      { label: '2.5 oz', ml: 2.5 * ML_PER_FLOZ },
    ];
  }
  return [
    { label: '25 mL', ml: 25 },
    { label: '35 mL', ml: 35 },
    { label: '50 mL', ml: 50 },
    { label: '60 mL', ml: 60 },
  ];
}
