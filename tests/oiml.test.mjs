import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RHO_WATER_20,
  RHO_ETHANOL_20,
  densityAt20C,
  abwToAbv,
  abvToAbw,
  diluteForward,
  diluteReverse,
} from '../js/oiml.js';
import {
  ML_PER_FLOZ,
  mlToUnit,
  unitToMl,
  formatDropTspBreakdown,
} from '../js/units.js';

test('OIML R 22 reference densities at 20 °C match standard tables', () => {
  assert.ok(Math.abs(RHO_WATER_20 - 998.20123) < 1e-5);
  assert.ok(Math.abs(RHO_ETHANOL_20 - 789.239123) < 1e-4);

  // 50% ABV at 20 °C -> ABW ~ 42.426%, rho ~ 930.142 kg/m^3
  const p50 = abvToAbw(0.50);
  assert.ok(Math.abs(p50 - 0.424257) < 1e-4);
  assert.ok(Math.abs(densityAt20C(p50) - 930.142) < 0.01);

  // 40% ABV at 20 °C -> ABW ~ 33.300%, rho ~ 948.045 kg/m^3
  const p40 = abvToAbw(0.40);
  assert.ok(Math.abs(p40 - 0.33300) < 1e-4);
  assert.ok(Math.abs(densityAt20C(p40) - 948.045) < 0.01);
});

test('abwToAbv and abvToAbw round-trip across [0, 1]', () => {
  for (let i = 0; i <= 100; i += 5) {
    const abv = i / 100;
    const abw = abvToAbw(abv);
    const back = abwToAbv(abw);
    assert.ok(Math.abs(back - abv) < 1e-12, `Failed round-trip at ${abv}`);
  }
});

test('Forward and reverse OIML dilutions are exact inverses', () => {
  const cases = [
    { volumeMl: 50, initialAbvPct: 60, targetAbvPct: 40 },
    { volumeMl: 35, initialAbvPct: 58.4, targetAbvPct: 46 },
    { volumeMl: 60, initialAbvPct: 64.2, targetAbvPct: 25 },
    { volumeMl: 25, initialAbvPct: 46, targetAbvPct: 43 },
  ];

  for (const c of cases) {
    const rev = diluteReverse({ ...c, useOiml: true });
    assert.equal(rev.valid, true);
    assert.ok(rev.waterMl > rev.idealWaterMl, 'OIML should require slightly more water than ideal');
    assert.ok(rev.contractionMl > 0, 'OIML should show positive contraction');

    const fwd = diluteForward({
      volumeMl: c.volumeMl,
      initialAbvPct: c.initialAbvPct,
      waterMl: rev.waterMl,
      useOiml: true,
    });
    assert.equal(fwd.valid, true);
    assert.ok(
      Math.abs(fwd.finalAbvPct - c.targetAbvPct) < 1e-9,
      `Forward/reverse mismatch: got ${fwd.finalAbvPct}, expected ${c.targetAbvPct}`
    );
    assert.ok(
      Math.abs(fwd.finalVolumeMl - rev.finalVolumeMl) < 1e-9,
      'Final volumes should match'
    );
  }
});

test('Ideal mode ignores volume contraction', () => {
  const rev = diluteReverse({ volumeMl: 50, initialAbvPct: 60, targetAbvPct: 40, useOiml: false });
  assert.ok(Math.abs(rev.waterMl - 25) < 1e-12);
  assert.equal(rev.contractionMl, 0);

  const fwd = diluteForward({ volumeMl: 50, initialAbvPct: 60, waterMl: 25, useOiml: false });
  assert.ok(Math.abs(fwd.finalAbvPct - 40) < 1e-12);
  assert.ok(Math.abs(fwd.finalVolumeMl - 75) < 1e-12);
});

test('Reverse mode rejects target ABV above initial ABV', () => {
  const res = diluteReverse({ volumeMl: 50, initialAbvPct: 46, targetAbvPct: 52, useOiml: true });
  assert.equal(res.valid, false);
  assert.ok(res.error);
});

test('Unit conversions and drop/tsp breakdown are consistent', () => {
  assert.ok(Math.abs(unitToMl(mlToUnit(50, 'floz'), 'floz') - 50) < 1e-12);
  assert.ok(Math.abs(unitToMl(1, 'floz') - ML_PER_FLOZ) < 1e-12);

  const b1 = formatDropTspBreakdown(0.25);
  assert.equal(b1.drops, 5);
  assert.equal(b1.dropsLabel, '5 drops');

  const b2 = formatDropTspBreakdown(5.25);
  assert.equal(b2.drops, 105);
  assert.equal(b2.comboLabel, '1 tsp + 5 drops');
});
