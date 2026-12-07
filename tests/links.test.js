// Checks running/vdot/links.js: every kind of run survives a trip through a share link.
// Run with: npm test   (plain Node, no dependencies)

import assert from "node:assert/strict";
import { MILE } from "../running/vdot/vdot.js";
import { DISTANCES, ZONE_NAMES, runToken, tokenToRun, sameRun } from "../running/vdot/links.js";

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

const race = (distName, meters, time, label = "") => ({ kind: "race", label, meters, distName, time });
const pace = (zone, minutes, per, label = "") => ({ kind: "pace", label, zone, pace: minutes, per });

function roundTrip(run) {
  const token = runToken(run);
  const back = tokenToRun(token);
  assert.ok(back, `${token} didn't parse`);
  assert.ok(sameRun(run, back), `${token} came back as ${JSON.stringify(back)}`);
  return back;
}

// Every preset distance, including the marathon, whose name is also a training pace.
for (const d of DISTANCES) {
  test(`${d.name} round-trips`, () => {
    const back = roundTrip(race(d.name, d.meters, 30));
    assert.equal(back.distName, d.name);
  });
}

test("a marathon race isn't read as marathon pace", () => {
  assert.equal(runToken(race("Marathon", 42195, 136.8)), "marathon+2:16:48");
  const back = tokenToRun("marathon+2:16:48");
  assert.equal(back.kind, "race");
  assert.equal(back.meters, 42195);
  assert.equal(back.time, 136.8);
});

test("the links that lost their marathon now keep both runs", () => {
  const runs = "run=marathon+2:16:48&run=halfmarathon+1:17:36".split("&").map((p) => tokenToRun(p.split("=")[1]));
  assert.deepEqual(runs.map((r) => r && r.distName), ["Marathon", "Half marathon"]);
});

for (const zone of Object.keys(ZONE_NAMES)) {
  for (const per of ["mi", "km"]) {
    test(`${zone} pace per ${per} round-trips`, () => {
      const back = roundTrip(pace(zone, 7.5, per));
      assert.equal(back.kind, "pace");
      assert.equal(back.zone, zone);
    });
  }
}

test("marathon pace stays a pace", () => {
  const back = tokenToRun("marathon+7:30/mi");
  assert.equal(back.kind, "pace");
  assert.equal(back.zone, "marathon");
});

test("custom distances round-trip", () => {
  roundTrip(race("25 km", 25000, 110));
  roundTrip(race("13.1 mi", 13.1 * MILE, 95));
  roundTrip(race("400 m", 400, 1.2));
});

test("names with spaces and symbols round-trip", () => {
  const back = roundTrip(race("5K", 5000, 19.5, "Spring 5K + PR: 100% / ok?"));
  assert.equal(back.label, "Spring 5K + PR: 100% / ok?");
  assert.equal(runToken(race("5K", 5000, 19.5, "Spring 5K")), "5k+19:30+Spring+5K");
});

test("hour-long times round-trip", () => {
  roundTrip(race("Half marathon", 21097.5, 95));
  roundTrip(race("Marathon", 42195, 4 * 60 + 5.5));
});

test("bad tokens are ignored, not thrown", () => {
  for (const token of ["", "5k", "5k+soon", "walk+9:00/mi", "easy+9:00", "lightyear+1:00", "5k+%E0%A4%A"]) {
    assert.equal(tokenToRun(token), null, token);
  }
});

console.log(`${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log("\n" + failures.join("\n\n"));
  process.exit(1);
}
