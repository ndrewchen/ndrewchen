// Checks running/vdot/vdot.js against the official VDOT O2 calculator (https://vdoto2.com/calculator).
// Run with: npm test   (plain Node, no dependencies)
//
// tests/fixtures/vdoto2.json holds two kinds of reference values:
//   formula: raw numbers from the official calculator's own Formula functions. We must match these to
//            floating-point precision.
//   ui:      what its page displayed, rounded to the second. We must round to the same text.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MILE, KM, RACES, vdotFromRace, raceTime, racePace, trainingPaces, vdotFromTrainingPace,
  heatPenalty, altitudePenalty, fahrenheitToCelsius, feetToMeters, formatTime, parseTime,
} from "../running/vdot/vdot.js";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/vdoto2.json", import.meta.url)));

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failures.push(`${name}\n    ${err.message.split("\n").join("\n    ")}`);
  }
}
const close = (actual, expected, label, tol = 1e-9) =>
  assert.ok(
    Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)),
    `${label}: got ${actual}, official ${expected}`,
  );

// --- Matches the official formula exactly -------------------------------------------------------

for (const [meters, minutes, expected] of fixtures.formula.vdotFromRace) {
  test(`VDOT for ${meters} m in ${minutes} min`, () =>
    close(vdotFromRace(meters, minutes), expected, "vdot"));
}

for (const [vdot, meters, expected] of fixtures.formula.raceTime) {
  test(`race time at VDOT ${vdot} for ${meters} m`, () =>
    close(raceTime(vdot, meters), expected, "minutes"));
}

for (const p of fixtures.formula.paces) {
  test(`training paces at VDOT ${p.v}`, () => {
    close(trainingPaces.easySlow(p.v, KM), p.eSlowKm, "easy slow /km");
    close(trainingPaces.easyFast(p.v, KM), p.eFastKm, "easy fast /km");
    close(trainingPaces.marathon(p.v, KM), p.mKm, "marathon /km");
    close(trainingPaces.threshold(p.v, KM), p.tKm, "threshold /km");
    close(trainingPaces.interval(p.v, KM), p.iKm, "interval /km");
    close(trainingPaces.repetition(p.v, KM), p.rKm, "repetition /km");
    close(trainingPaces.repetition(p.v, 400), p.r400, "repetition 400 m");
    close(trainingPaces.fastReps(p.v, 200), p.fr200, "fast reps 200 m");
    close(trainingPaces.threshold(p.v, MILE), p.tMi, "threshold /mi");
  });
}

// --- Matches what the official page shows -------------------------------------------------------

const [plain, hot, high] = fixtures.ui;
const raceByName = Object.fromEntries(RACES.map((r) => [r.name, r.meters]));

test("5K in 20:00: VDOT, equivalents and training paces as displayed", () => {
  const v = vdotFromRace(5000, 20);
  assert.equal(v.toFixed(1), plain.vdot);
  for (const [name, shown] of Object.entries(plain.equivalents)) {
    assert.equal(formatTime(raceTime(v, raceByName[name])), shown, name);
  }
  for (const [zone, shown] of Object.entries(plain.trainingPerMile)) {
    assert.equal(formatTime(trainingPaces[zone](v, MILE)), shown, `${zone} /mi`);
  }
  for (const [zone, shown] of Object.entries(plain.trainingPerKm)) {
    assert.equal(formatTime(trainingPaces[zone](v, KM)), shown, `${zone} /km`);
  }
  assert.equal(formatTime(trainingPaces.threshold(v, 800)), plain.trainingReps.threshold800);
  assert.equal(formatTime(trainingPaces.interval(v, 400)), plain.trainingReps.interval400);
  assert.equal(formatTime(trainingPaces.repetition(v, 400)), plain.trainingReps.repetition400);
  assert.equal(formatTime(trainingPaces.fastReps(v, 200)), plain.trainingReps.fastReps200);
});

test("5K in 20:00 at 80 °F: heat-adjusted time, VDOT and equivalents", () => {
  const t = 20 + heatPenalty(20, fahrenheitToCelsius(80));
  assert.equal(formatTime(t), hot.adjustedTime);
  const v = vdotFromRace(5000, t);
  assert.equal(v.toFixed(1), hot.vdot);
  for (const [name, shown] of Object.entries(hot.equivalents)) {
    assert.equal(formatTime(raceTime(v, raceByName[name])), shown, name);
  }
});

test("5K in 20:00 at 7000 ft: altitude-adjusted time, VDOT and equivalents", () => {
  const t = 20 + altitudePenalty(20, feetToMeters(7000));
  assert.equal(formatTime(t), high.adjustedTime);
  const v = vdotFromRace(5000, t);
  assert.equal(v.toFixed(1), high.vdot);
  for (const [name, shown] of Object.entries(high.equivalents)) {
    assert.equal(formatTime(raceTime(v, raceByName[name])), shown, name);
  }
});

test("cool weather and low altitude add nothing", () => {
  assert.equal(heatPenalty(20, 10), 0);
  assert.equal(altitudePenalty(20, 500), 0);
});

// --- Our own additions: reverse queries and parsing ----------------------------------------------

for (const zone of ["marathon", "threshold", "interval", "repetition"]) {
  for (const v of [32, 38.5, 45, 60, 80]) {
    test(`${zone} pace round-trips to VDOT ${v}`, () => {
      const pace = trainingPaces[zone](v, MILE);
      close(vdotFromTrainingPace(zone, pace, MILE).vdot, v, "vdot", 1e-6);
    });
  }
}

test("an easy pace maps to the VDOT range it is easy for", () => {
  const v = 49.8;
  const { low, high } = vdotFromTrainingPace("easy", trainingPaces.easySlow(v, KM), KM);
  close(high, v, "slow end of easy belongs to the top of the range", 1e-6);
  assert.ok(low < v, "and to slower runners below it");
  close(trainingPaces.easyFast(low, KM), trainingPaces.easySlow(v, KM), "low end", 1e-6);
});

test("paces outside VDOT 10 to 100 give no answer", () => {
  assert.equal(vdotFromTrainingPace("threshold", 1, KM), null);
  assert.equal(vdotFromTrainingPace("threshold", 30, KM), null);
});

test("race pace is race time over distance", () => {
  close(racePace(50, 10000, KM), raceTime(50, 10000) / 10, "pace");
});

test("parseTime and formatTime", () => {
  assert.equal(parseTime("20:00"), 20);
  assert.equal(parseTime("1:35:00"), 95);
  assert.equal(parseTime(" 5:30 "), 5.5);
  assert.equal(parseTime("5:75"), null);
  assert.equal(parseTime("abc"), null);
  assert.equal(parseTime("20"), null);
  assert.equal(formatTime(95), "1:35:00");
  assert.equal(formatTime(5.5), "5:30");
  assert.equal(formatTime(59.9999), "1:00:00");
});

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\n" + failures.join("\n\n"));
  process.exit(1);
}
