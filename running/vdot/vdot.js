// VDOT math for the running tools page.
//
// Follows the official VDOT O2 calculator (https://vdoto2.com/calculator) so our numbers line up with
// it, including its rounded constants and its quirks. That calculator is built on Jack Daniels and
// Jimmy Gilbert's "Oxygen Power" (1979) and "Daniels' Running Formula". tests/vdot.test.js checks this
// file against outputs captured from the official calculator. Credits: running/vdot/index.html, "Sources".
//
// Units: distances in meters, times and paces in minutes (a pace is minutes per `per` meters).

export const MILE = 1609.344;
export const KM = 1000;

// Share of VO2max a runner can hold for a race lasting t minutes (Daniels and Gilbert).
const fractionOfMax = (t) =>
  0.8 + 0.298956 * Math.exp(-0.193261 * t) + 0.189439 * Math.exp(-0.012778 * t);

// Oxygen cost (ml/kg/min) of running at v meters per minute.
const oxygenCost = (v) => 0.182258 * v + 0.000104 * v * v - 4.6;

// Speed (m/min) for a given oxygen cost. This is the official calculator's fitted curve, not the exact
// inverse of oxygenCost; using it keeps training paces identical to theirs.
const speedAtOxygenCost = (vo2) => 29.54 + 5.000663 * vo2 - 0.007546 * vo2 * vo2;

// For races under 1200 m the official calculator scales speed down before applying the formula,
// because the Daniels-Gilbert curves were fit to longer races.
function effectiveSpeed(meters, minutes) {
  if (meters >= 1200) return meters / minutes;
  if (meters > 800) {
    const scale = 1600 / meters + 0.1 * ((1600 - meters) / 800);
    return 1600 / (minutes * scale);
  }
  return 1600 / (minutes * (800 / meters) * 2.1);
}

/** VDOT for a race of `meters` finished in `minutes`. */
export function vdotFromRace(meters, minutes) {
  return oxygenCost(effectiveSpeed(meters, minutes)) / fractionOfMax(minutes);
}

/**
 * Predicted race time in minutes at `meters` for a runner of the given VDOT.
 * Three Newton steps from a rough guess, exactly as the official calculator does. It is not solved to
 * full precision, and its derivative term differs slightly from the true one; both are kept on purpose
 * so predictions match the official ones to the second.
 */
export function raceTime(vdot, meters) {
  let t = meters / (4 * vdot);
  for (let step = 0; step < 3; step++) {
    const fast = Math.exp(-0.193261 * t);
    const slow = Math.exp(-0.012778 * t);
    const share = 0.298956 * fast + 0.189439 * slow + 0.8;
    const vo2 = vdot * share;
    const speed = -0.0075 * vo2 * vo2 + 5.000663 * vo2 + 29.54;
    const shareSlope = 0.298956 * fast * 0.19326 + 0.189439 * slow * 0.012778;
    const speedSlope = shareSlope * vdot * 5.000663 + share * shareSlope * vdot * -0.007546 * 3;
    t -= (t - meters / speed) / ((meters * speedSlope) / (speed * speed) + 1);
  }
  if (meters >= 1200) return t;
  return t / (meters / t / effectiveSpeed(meters, t));
}

/** Race pace in minutes per `per` meters. */
export const racePace = (vdot, meters, per = KM) => raceTime(vdot, meters) / (meters / per);

// Below VDOT 39 the official calculator trains from a blended VDOT, so slower runners' training
// paces aren't too slow to be useful.
const SLOW_VDOT = 39;
const isSlow = (v) => v > 0 && v < SLOW_VDOT;
const slowRunnerVdot = (v) => (v * 2) / 3 + 13;

const paceAtEffort = (vdot, share, per) => per / speedAtOxygenCost(vdot * share);

/** Training paces in minutes per `per` meters (1000 for /km, MILE for /mi). */
export const trainingPaces = {
  easySlow: (v, per = KM) => paceAtEffort(isSlow(v) ? slowRunnerVdot(v) : v, 0.62, per),
  easyFast: (v, per = KM) => paceAtEffort(isSlow(v) ? slowRunnerVdot(v) : v, 0.7, per),
  marathon: (v, per = KM) => racePace(v, 42195, per),
  threshold: (v, per = KM) =>
    paceAtEffort(isSlow(v) ? (slowRunnerVdot(v) + v) / 2 : v, 0.88, per),
  interval: (v, per = KM) => paceAtEffort(isSlow(v) ? slowRunnerVdot(v) : v, 0.975, per),
  // Repetition: 6 seconds per 400 m faster than interval pace.
  repetition: (v, per = KM) => trainingPaces.interval(v, per) - (per / 400) * 0.1,
  // Fast reps: 4 seconds per 200 m faster than repetition pace.
  fastReps: (v, per = KM) => trainingPaces.repetition(v, per) - (per / 200) * (4 / 60),
};

export const ZONES = [
  { key: "easy", name: "Easy", short: "E" },
  { key: "marathon", name: "Marathon", short: "M" },
  { key: "threshold", name: "Threshold", short: "T" },
  { key: "interval", name: "Interval", short: "I" },
  { key: "repetition", name: "Repetition", short: "R" },
  { key: "fastReps", name: "Fast reps", short: "FR" },
];

export const MIN_VDOT = 10;
export const MAX_VDOT = 100; // The official calculator rejects anything above 100.

// Every pace function falls as VDOT rises, so bisection finds the VDOT for any pace.
function solveVdot(paceAt, pace) {
  let lo = MIN_VDOT;
  let hi = MAX_VDOT;
  if (pace > paceAt(lo) || pace < paceAt(hi)) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (paceAt(mid) > pace) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The reverse query: which VDOT does a training pace belong to?
 * For easy pace, which is a range, returns { low, high }: the pace is easy for any VDOT in it.
 * Otherwise returns { vdot }. Returns null if the pace is outside the VDOT 10 to 100 range.
 */
export function vdotFromTrainingPace(zone, pace, per = KM) {
  if (zone === "easy") {
    const low = solveVdot((v) => trainingPaces.easyFast(v, per), pace);
    const high = solveVdot((v) => trainingPaces.easySlow(v, per), pace);
    if (low == null && high == null) return null;
    return { low: low ?? MIN_VDOT, high: high ?? MAX_VDOT };
  }
  const vdot = solveVdot((v) => trainingPaces[zone](v, per), pace);
  return vdot == null ? null : { vdot };
}

// Conditions, as in the official calculator's "Advanced features". Each returns the minutes that heat
// or altitude adds to a race of `minutes`; never negative.

/** Heat: 1/6 of a second per minute of racing for each degree Celsius above 15. */
export const heatPenalty = (minutes, celsius) => Math.max(0, ((celsius - 15) * 0.16667 * minutes) / 60);

/** Altitude: (0.4% per 100 m) minus 3%, as a share of race time. */
export const altitudePenalty = (minutes, meters) => Math.max(0, minutes * ((meters * 0.004 - 3) / 100));

export const fahrenheitToCelsius = (f) => ((f - 32) * 5) / 9;
export const feetToMeters = (ft) => ft * 0.3048;

// The official calculator's equivalent-race list, longest first.
export const RACES = [
  { name: "Marathon", meters: 42195 },
  { name: "Half marathon", meters: 21097.5 },
  { name: "15K", meters: 15000 },
  { name: "10K", meters: 10000 },
  { name: "5K", meters: 5000 },
  { name: "3 mi", meters: 3 * MILE },
  { name: "2 mi", meters: 2 * MILE },
  { name: "3200 m", meters: 3200 },
  { name: "3K", meters: 3000 },
  { name: "Mile", meters: MILE },
  { name: "1600 m", meters: 1600 },
  { name: "1500 m", meters: 1500 },
];

/** Minutes to "h:mm:ss" or "m:ss", rounded to the nearest second like the official calculator. */
export function formatTime(minutes) {
  if (!Number.isFinite(minutes)) return "–";
  const total = Math.round(minutes * 60);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** "1:35:00", "42:30" or "5:30" to minutes; null if it isn't a time. */
export function parseTime(text) {
  const parts = String(text).trim().split(":");
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const n = parts.map(Number);
  if (n.slice(1).some((x) => x >= 60)) return null;
  const minutes = n.length === 3 ? n[0] * 60 + n[1] + n[2] / 60 : n[0] + n[1] / 60;
  return minutes > 0 ? minutes : null;
}
