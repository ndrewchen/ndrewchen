// The VDOT calculator page. The chart is the main way in: click a curve to add a run there, hover a run to
// read its times, click a run to select it. Selected runs are compared in the pane below. Runs are saved
// in localStorage. All running math lives in vdot.js.
import {
  MILE, KM, RACES, MIN_VDOT, MAX_VDOT, vdotFromRace, raceTime, trainingPaces, vdotFromTrainingPace,
  formatTime, parseTime,
} from "./vdot.js";
import { DISTANCES, ZONE_NAMES, runToken, tokenToRun, sameRun } from "./links.js";

const STORE = "ndrewchen.vdot.v1";
// Run colors, in a fixed order. A run keeps its color for life.
const COLORS = ["#257de0", "#f47230", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#7b61e8", "#ec4647"];

// Rows of the race-times table: the official list without its near-duplicates (3 mi, 2 mi, 3200 m, 1600 m).
const TABLE_RACES = RACES.filter((r) => ["Marathon", "Half marathon", "15K", "10K", "5K", "3K", "Mile", "1500 m"].includes(r.name));
const TABS = ["equivalents", "training", "reps"];

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// ---- State ----------------------------------------------------------------------------------------

const finite = (n) => typeof n === "number" && Number.isFinite(n) && n > 0;
const validRun = (r) => r && typeof r.id === "string" && (r.kind === "race"
  ? finite(r.meters) && finite(r.time)
  : r.kind === "pace" && !!ZONE_NAMES[r.zone] && finite(r.pace) && (r.per === "mi" || r.per === "km"));

let state = load();
let lastRemoved = null;
// Set while you're looking at someone else's link: { count, added }. Nothing is saved until you keep it.
let preview = null;

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    const runs = s && (s.runs ?? s.entries);
    if (Array.isArray(runs)) {
      return {
        unit: s.unit === "km" ? "km" : "mi",
        lines: s.lines === "training" ? "training" : "races",
        tab: TABS.includes(s.tab) ? s.tab : "equivalents",
        repsFor: s.repsFor ?? null,
        // Keep only runs this version understands (older builds saved other kinds).
        runs: runs.filter(validRun).map((r) => ({
          ...r,
          selected: r.selected ?? r.shown ?? true,
          ...(r.kind === "race" && typeof r.distName !== "string"
            ? { distName: DISTANCES.find((d) => Math.abs(d.meters - r.meters) < 0.5)?.name ?? `${Math.round(r.meters)} m` }
            : {}),
        })),
      };
    }
  } catch { /* corrupt or blocked storage: start fresh */ }
  return { unit: "mi", lines: "races", tab: "equivalents", repsFor: null, runs: [] };
}
function writeStore(s) {
  try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* private mode: keep working unsaved */ }
}
function save() {
  if (!preview) writeStore(state);
  syncUrl();
}

// ---- Links ----------------------------------------------------------------------------------------
// The address bar always holds a link to what you're comparing: the selected runs, the unit, the curves,
// the comparison tab and any zoom. It lives in the #fragment, so it never reaches a server. For example
//   #run=5k+20:00&run=halfmarathon+1:35:00+Spring+half&run=easy+9:14/mi&unit=km
// A race is a distance and a time, a training run a type and a pace; any words after that are its name.


function linkHash() {
  const parts = state.runs.filter((r) => r.selected).map((r) => "run=" + runToken(r));
  if (!parts.length) return "";
  if (state.unit !== "mi") parts.push("unit=" + state.unit);
  if (state.lines !== "races") parts.push("curves=" + state.lines);
  if (state.tab !== "equivalents") parts.push("tab=" + state.tab);
  if (zoomed && view) parts.push(`vdot=${view.v0.toFixed(1)}-${view.v1.toFixed(1)}`);
  return "#" + parts.join("&");
}

function syncUrl() {
  const hash = linkHash();
  if (hash !== location.hash) history.replaceState(null, "", location.pathname + location.search + hash);
  const field = document.querySelector("#share-url");
  if (field && field.value !== location.href) {
    field.value = location.href;
    $("#share-status").textContent = "Link updated. Copy it again:";
  }
}

/**
 * Open the link in the address bar. A link to the runs you already have selected (your own page, reloaded)
 * opens as usual. Any other link opens as a preview: its runs, selected, above your own runs, which are
 * shown but not selected. Selecting runs and changing settings there isn't saved. Keeping the preview (or
 * adding a run during it) adds the link's new runs to yours, without touching your selection or settings.
 * Removing one of your own runs during a preview removes it from your saved runs too.
 */
function openLink() {
  const params = location.hash.slice(1).split("&").map((p) => p.split("=")).filter(([k, v]) => k && v != null);
  const shared = params.filter(([k]) => k === "run").map(([, v]) => tokenToRun(v)).filter((r) => r && evaluate(r));
  if (!shared.length) return false;
  const get = (k) => params.find(([key]) => key === k)?.[1];
  const range = /^([\d.]+)-([\d.]+)$/.exec(get("vdot") ?? "");
  if (range && Number(range[2]) > Number(range[1])) { view = clampView(Number(range[1]), Number(range[2])); zoomed = true; }
  else { view = null; zoomed = false; }
  lastRemoved = null;
  state = load();
  const mine = state.runs.filter((r) => r.selected);
  if (mine.length === shared.length && shared.every((s) => mine.some((m) => sameRun(m, s)))) {
    preview = null;
    return true;
  }
  for (const run of state.runs) run.selected = false;
  let added = 0;
  for (const run of shared.slice().reverse()) {
    const have = state.runs.find((r) => sameRun(r, run));
    if (have) {
      // Move it up with the link's other runs.
      state.runs.splice(state.runs.indexOf(have), 1);
      state.runs.unshift(have);
      have.selected = true;
    } else {
      addRun(run, { quiet: true });
      added++;
    }
  }
  // Anything the link leaves out is the default, so a link always opens the same way.
  state.unit = get("unit") === "km" ? "km" : "mi";
  state.lines = get("curves") === "training" ? "training" : "races";
  state.tab = TABS.includes(get("tab")) ? get("tab") : "equivalents";
  preview = { count: shared.length, added };
  return true;
}

function renderPreview() {
  $("#preview").hidden = !preview;
  if (!preview) return;
  const { count, added } = preview;
  const runs = count === 1 ? "1 run" : `${count} runs`;
  $("#preview-text").textContent = added
    ? `You're viewing a shared link with ${runs}, ${added === count ? (count === 1 ? "new" : "all new") : `${added} new`} to you. ` +
      "Saving adds the new runs to yours. Your own selection and settings stay as they were."
    : `You're viewing a shared link with ${count === 1 ? "1 of your runs" : `${count} of your runs`}.`;
  $("#preview-keep").hidden = !added;
}

/** Keep a preview: add the link's new runs to yours. Your own runs keep their selection; your settings stay. */
function keepPreview() {
  const saved = load();
  const mine = new Set(saved.runs.map((r) => r.id));
  saved.runs = [...state.runs.filter((r) => !mine.has(r.id)), ...saved.runs];
  state = saved;
  preview = null;
  lastRemoved = null;
  syncControls();
}

$("#preview-keep").addEventListener("click", () => {
  keepPreview();
  save(); render();
});
$("#preview-back").addEventListener("click", () => {
  preview = null;
  state = load();
  lastRemoved = null;
  view = null; zoomed = false;
  syncControls(); render(); syncUrl();
});
const per = () => (state.unit === "km" ? KM : MILE);
const unitLabel = () => (state.unit === "km" ? "/km" : "/mi");

// ---- Runs -----------------------------------------------------------------------------------------

/** A run's VDOT as { low, high } (equal unless it's an easy pace), or null if out of range. */
function evaluate(run) {
  let r = null;
  if (run.kind === "race") {
    const v = vdotFromRace(run.meters, run.time);
    r = { low: v, high: v };
  } else {
    const found = vdotFromTrainingPace(run.zone, run.pace, run.per === "km" ? KM : MILE);
    if (found) r = found.vdot != null ? { low: found.vdot, high: found.vdot } : found;
  }
  return r && r.low >= MIN_VDOT && r.high <= MAX_VDOT ? r : null;
}

function describe(run) {
  if (run.kind === "race") return `${run.distName} in ${formatTime(run.time)}`;
  return `${ZONE_NAMES[run.zone]} at ${formatTime(run.pace)}/${run.per}`;
}
const title = (run) => run.label || describe(run);
const isRange = (r) => r.high - r.low > 0.05;
const fmtVdot = (r) => (isRange(r) ? `${r.low.toFixed(1)}–${r.high.toFixed(1)}` : r.low.toFixed(1));

function addRun(run, { quiet = false } = {}) {
  if (!quiet && preview) keepPreview();  // so you won't lose the run you added
  const used = new Set(state.runs.map((r) => r.color));
  run.color = COLORS.find((c) => !used.has(c)) ?? COLORS[state.runs.length % COLORS.length];
  run.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  run.selected = true;
  state.runs.unshift(run);
  lastRemoved = null;
  const r = evaluate(run);
  if (r && view && (r.low < view.v0 || r.high > view.v1)) {
    view = clampView(Math.min(view.v0, r.low - 4), Math.max(view.v1, r.high + 4));
  }
  if (quiet) return;
  save();
  render();
}

function toggleRun(id) {
  const run = state.runs.find((r) => r.id === id);
  run.selected = !run.selected;
  save();
  render();
}

// ---- Entering a run exactly ------------------------------------------------------------------------

const form = $("#add-form");
const mode = () => document.querySelector('input[name="mode"]:checked').value;

// Time fields: digits fill from the right and colons appear on their own.
// Typing 2, 0, 0, 0 shows 0:02, 0:20, 2:00, 20:00, like a stopwatch. Pasting "1:35:00" works too.
function digitsToTime(digits) {
  if (!digits) return "";
  const d = digits.padStart(3, "0");
  const ss = d.slice(-2), rest = d.slice(0, -2);
  if (rest.length <= 2) return `${Number(rest)}:${ss}`;
  return `${Number(rest.slice(0, -2))}:${rest.slice(-2)}:${ss}`;
}
const toDigits = (text, maxDigits) => String(text).replace(/\D/g, "").replace(/^0+/, "").slice(0, maxDigits);

/** onEdit runs after every edit the person makes, so a linked field can follow. */
function attachTimeInput(input, maxDigits, onEdit = () => {}) {
  // A calculated value isn't something to type onto: the first keystroke in it starts over.
  input.addEventListener("beforeinput", (ev) => {
    if (!input.classList.contains("derived")) return;
    ev.preventDefault();
    // Deleting a calculated value would only wipe what was typed in the other field; ignore it.
    if (!ev.inputType.startsWith("insert")) return;
    const typed = ev.data ?? ev.dataTransfer?.getData("text") ?? "";
    input.value = digitsToTime(toDigits(typed, maxDigits));
    onEdit();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  input.addEventListener("input", () => {
    input.value = digitsToTime(toDigits(input.value, maxDigits));
    input.setSelectionRange(input.value.length, input.value.length);
    onEdit();
  });
  // Keep the caret at the end, where the next digit goes.
  const toEnd = () => requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
  input.addEventListener("focus", toEnd);
  input.addEventListener("click", toEnd);
}

/** A rounded time to suggest in an empty field: what a VDOT 45 runner would run. */
function suggestion(minutes) {
  const step = minutes < 10 ? 5 : 60; // seconds
  return formatTime((Math.round((minutes * 60) / step) * step) / 60);
}
const SUGGEST_VDOT = 45;

function raceMeters() {
  if ($("#race-distance").value !== "other") return DISTANCES[Number($("#race-distance").value)].meters;
  const n = parseFloat($("#custom-value").value);
  return n > 0 ? n * Number($("#custom-unit").value) : null;
}

// Race time and race pace are two views of one result. Whichever field the person typed in is the
// source; the other is calculated from it and shown muted. Changing the distance or pace unit
// recalculates the other field and never touches what was typed.
let raceSource = null; // "time", "pace" or null
const racePer = () => ($("#race-pace-unit").value === "km" ? KM : MILE);
const validMeters = (m) => m != null && m >= 400 && m <= 100000;

/** The race time in minutes from whichever field is the source, or null. */
function raceMinutes() {
  const m = raceMeters();
  if (!raceSource || !validMeters(m)) return null;
  const v = parseTime($(raceSource === "time" ? "#race-time" : "#race-pace").value);
  if (v == null) return null;
  return raceSource === "time" ? v : v * (m / racePer());
}

function syncRace() {
  const time = $("#race-time"), pace = $("#race-pace");
  time.classList.toggle("derived", raceSource === "pace");
  pace.classList.toggle("derived", raceSource === "time");
  if (!raceSource) return;
  const t = raceMinutes();
  const other = raceSource === "time" ? pace : time;
  other.value = t == null ? "" : formatTime(raceSource === "time" ? t / (raceMeters() / racePer()) : t);
}

function editRace(field) {
  const own = $(field === "time" ? "#race-time" : "#race-pace");
  raceSource = own.value ? field : null;
  if (!raceSource) $(field === "time" ? "#race-pace" : "#race-time").value = "";
  syncRace();
}

function updatePlaceholders() {
  const m = raceMeters();
  $("#race-time").placeholder = validMeters(m) ? suggestion(raceTime(SUGGEST_VDOT, m)) : "";
  $("#race-pace").placeholder = validMeters(m) ? suggestion(raceTime(SUGGEST_VDOT, m) / (m / racePer())) : "";
  const p = $("#pace-unit").value === "km" ? KM : MILE;
  const zone = $("#pace-zone").value;
  const pace = zone === "easy"
    ? (trainingPaces.easyFast(SUGGEST_VDOT, p) + trainingPaces.easySlow(SUGGEST_VDOT, p)) / 2
    : trainingPaces[zone](SUGGEST_VDOT, p);
  $("#pace-value").placeholder = suggestion(pace);
}

function setupForm() {
  const toggle = $("#add-toggle");
  toggle.addEventListener("click", () => {
    const open = $("#add-panel").hidden;
    $("#add-panel").hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) $(mode() === "race" ? "#race-time" : "#pace-value").focus();
  });

  attachTimeInput($("#race-time"), 6, () => editRace("time"));
  attachTimeInput($("#race-pace"), 4, () => editRace("pace"));
  attachTimeInput($("#pace-value"), 4);
  ["#race-distance", "#custom-value", "#custom-unit", "#pace-zone", "#pace-unit", "#race-pace-unit"].forEach((s) =>
    $(s).addEventListener("input", () => { updatePlaceholders(); syncRace(); }));

  const sel = $("#race-distance");
  sel.innerHTML = DISTANCES.map((d, i) => `<option value="${i}">${d.name}</option>`).join("") + `<option value="other">Other…</option>`;
  sel.value = "5";
  sel.addEventListener("change", () => ($("#custom-distance").hidden = sel.value !== "other"));
  updatePlaceholders();

  document.querySelectorAll('input[name="mode"]').forEach((r) =>
    r.addEventListener("change", () => {
      form.querySelectorAll("[data-mode]").forEach((f) => (f.hidden = f.dataset.mode !== mode()));
      clearError();
    }),
  );

  form.addEventListener("input", clearError);
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const run = readForm();
    if (!run) return;
    addRun(run);
    ["#race-time", "#race-pace", "#pace-value", "#run-label"].forEach((s) => ($(s).value = ""));
    raceSource = null;
    syncRace();
  });
}

function fail(message, field) {
  $("#add-error").textContent = message;
  if (field) { field.classList.add("bad"); field.focus(); }
  return null;
}
function clearError() {
  $("#add-error").textContent = "";
  form.querySelectorAll(".bad").forEach((f) => f.classList.remove("bad"));
}

function readForm() {
  const label = $("#run-label").value.replace(/\s+/g, " ").trim().slice(0, 60);

  if (mode() === "race") {
    let meters, distName;
    if ($("#race-distance").value === "other") {
      const n = parseFloat($("#custom-value").value);
      if (!(n > 0)) return fail("Enter a distance.", $("#custom-value"));
      const unit = $("#custom-unit");
      meters = n * Number(unit.value);
      distName = `${n} ${unit.selectedOptions[0].text}`;
      if (!validMeters(meters)) return fail("Use a distance between 400 m and 100 km.", $("#custom-value"));
    } else {
      const d = DISTANCES[Number($("#race-distance").value)];
      meters = d.meters; distName = d.name;
    }
    if (!raceSource) return fail("Enter your time or your pace.", $("#race-time"));
    const typed = $(raceSource === "time" ? "#race-time" : "#race-pace");
    if (parseTime(typed.value) == null) return fail("Minutes and seconds go up to 59.", typed);
    // Whole seconds, like the times shown, so a run matches itself in a share link.
    const run = { kind: "race", label, meters, distName, time: Math.round(raceMinutes() * 60) / 60 };
    if (!evaluate(run)) return fail("That time gives a VDOT outside 10–100. Check the distance and time.", typed);
    return run;
  }

  const pace = parseTime($("#pace-value").value);
  if (!$("#pace-value").value) return fail("Enter a pace.", $("#pace-value"));
  if (pace == null) return fail("Seconds go up to 59.", $("#pace-value"));
  const run = { kind: "pace", label, zone: $("#pace-zone").value, pace, per: $("#pace-unit").value };
  if (!evaluate(run)) return fail("That pace is outside the VDOT 10–100 range for this type of run.", $("#pace-value"));
  return run;
}

// ---- Your runs (beside the chart) -----------------------------------------------------------------

function renderRuns() {
  const list = $("#runs");
  if (!state.runs.length) {
    list.innerHTML = `<li class="empty">No runs yet. Add one from the chart, or
      <button type="button" class="link" id="example">try an example</button>.</li>`;
    $("#example").addEventListener("click", () => {
      addRun({ kind: "race", label: "", meters: 21097.5, distName: "Half marathon", time: 95 });
      addRun({ kind: "race", label: "", meters: 5000, distName: "5K", time: 20 });
      resetView();
    });
  } else {
    list.innerHTML = state.runs.map((run) => {
      const r = evaluate(run);
      return `<li data-id="${run.id}">
        <button type="button" class="run" data-toggle="${run.id}" aria-pressed="${!!run.selected}" style="--c:${run.color}"
          title="${esc(describe(run))}"><span class="dot"></span><span class="name">${esc(title(run))}</span><span class="vdot">${r ? fmtVdot(r) : "–"}</span></button>
        <button type="button" class="icon-btn" data-remove="${run.id}" aria-label="Remove ${esc(title(run))}">✕</button>
      </li>`;
    }).join("");
  }
  $("#runs-hint").innerHTML = lastRemoved
    ? `${esc(lastRemoved.text)} <button type="button" class="link" id="undo">Undo</button>`
    : state.runs.length ? "Click a run to select it. Numbers are VDOT." : "";
  $("#undo")?.addEventListener("click", () => {
    state.runs = lastRemoved.runs;
    if (preview && lastRemoved.saved) { const saved = load(); saved.runs = lastRemoved.saved; writeStore(saved); }
    lastRemoved = null;
    if (!zoomed) view = null;
    save(); render();
  });
}

function removeRuns(keep, text) {
  // During a preview, a run of yours is removed from your saved runs too, and the preview stays.
  const saved = preview ? load() : null;
  lastRemoved = { runs: state.runs, saved: saved?.runs, text };
  state.runs = state.runs.filter(keep);
  if (saved) { saved.runs = saved.runs.filter(keep); writeStore(saved); }
  if (!state.runs.length && !zoomed) view = null;
  save(); render();
}

$("#runs").addEventListener("click", (ev) => {
  const toggle = ev.target.closest("[data-toggle]")?.dataset.toggle;
  if (toggle) return toggleRun(toggle);
  const id = ev.target.closest("[data-remove]")?.dataset.remove;
  if (!id) return;
  const run = state.runs.find((r) => r.id === id);
  removeRuns((r) => r.id !== id, `Removed ${title(run)}.`);
});
// Hovering a run in the list points it out on the chart.
$("#runs").addEventListener("pointerover", (ev) => {
  const id = ev.target.closest("li[data-id]")?.dataset.id;
  if (id) pointAt(id);
});
$("#runs").addEventListener("pointerleave", () => clearHover());

// ---- Chart: pace against VDOT ---------------------------------------------------------------------

const svg = $("#chart");
const tip = $("#tip");
const W = 720, H = 420, L = 52, R = 92, T = 12, B = 34;
let chart = null;

// The VDOT range in view. Pan and zoom change it; the pace axis always fits the curves in view.
const SPAN_MIN = 6, SPAN_MAX = MAX_VDOT - MIN_VDOT;
let view = null;
let zoomed = false;   // you've zoomed or panned away from the view fitted to your runs

function clampView(v0, v1) {
  const span = Math.min(Math.max(v1 - v0, SPAN_MIN), SPAN_MAX);
  const c = (v0 + v1) / 2;
  let a = c - span / 2, b = c + span / 2;
  if (a < MIN_VDOT) { b += MIN_VDOT - a; a = MIN_VDOT; }
  if (b > MAX_VDOT) { a -= b - MAX_VDOT; b = MAX_VDOT; }
  return { v0: a, v1: b };
}

/** A view around your runs, or a typical range when there are none. */
function fitView() {
  const rs = state.runs.map(evaluate).filter(Boolean);
  if (!rs.length) return clampView(30, 80);
  let lo = Math.min(...rs.map((r) => r.low)) - 6, hi = Math.max(...rs.map((r) => r.high)) + 6;
  if (hi - lo < 24) { const c = (lo + hi) / 2; lo = c - 12; hi = c + 12; }
  return clampView(lo, hi);
}

function setView(v, byYou = true) {
  if (byYou && view && Math.abs(v.v0 - view.v0) < 1e-6 && Math.abs(v.v1 - view.v1) < 1e-6) return;  // at a limit
  view = v;
  zoomed = byYou;
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; renderChart(); syncUrl(); });
}
let frame = 0;
const resetView = () => setView(fitView(), false);

/** Zoom by factor (below 1 zooms in), keeping VDOT vc where it is on screen. */
function zoomAt(vc, factor) {
  const span = Math.min(Math.max((view.v1 - view.v0) * factor, SPAN_MIN), SPAN_MAX);
  const frac = (vc - view.v0) / (view.v1 - view.v0);
  setView(clampView(vc - frac * span, vc - frac * span + span));
}
const panBy = (dv) => setView(clampView(view.v0 + dv, view.v1 + dv));

/** A round tick step that gives at most `max` ticks across `range`. */
function tickStep(range, steps, max) {
  return steps.find((s) => range / s <= max) ?? steps[steps.length - 1];
}

function chartLines() {
  const p = per();
  const race = (name, full, meters) => ({ name, full, meters, f: (v) => raceTime(v, meters) / (meters / p) });
  if (state.lines === "races") {
    return [race("Mile", "Mile", MILE), race("5K", "5K", 5000), race("10K", "10K", 10000),
      race("Half", "Half marathon", 21097.5), race("Marathon", "Marathon", 42195)];
  }
  const zone = (key) => ({ name: ZONE_NAMES[key], zone: key, f: (v) => trainingPaces[key](v, p) });
  return [zone("repetition"), zone("interval"), zone("threshold"), zone("marathon"),
    { name: "Easy", zone: "easy", f: (v) => trainingPaces.easyFast(v, p), g: (v) => trainingPaces.easySlow(v, p) }];
}

/** Where a run sits on the chart: its own point on its own curve, or a mark on the VDOT axis. */
function runMarker(run, X, Y) {
  const r = run.r;
  const p = per();
  if (run.kind === "race" && state.lines === "races") {
    return { x: X(r.low), y: Y(run.time / (run.meters / p)) };
  }
  if (run.kind === "pace" && state.lines === "training") {
    const y = Y(run.pace * (p / (run.per === "km" ? KM : MILE)));
    return isRange(r) ? { x: X(r.low), x2: X(r.high), y } : { x: X(r.low), y };
  }
  const y = H - B;
  return isRange(r) ? { x: X(r.low), x2: X(r.high), y, axis: true } : { x: X(r.low), y, axis: true };
}

function renderChart() {
  const lines = chartLines();
  const runs = state.runs.map((run) => ({ ...run, r: evaluate(run) })).filter((run) => run.r);
  if (!view) view = fitView();
  const { v0, v1 } = view;
  const vs = Array.from({ length: 61 }, (_, i) => v0 + ((v1 - v0) * i) / 60);
  const all = lines.flatMap((l) => vs.flatMap((v) => [l.f(v), l.g ? l.g(v) : l.f(v)]));
  // Runs drawn at their own pace (an 800 m, a 100 km race, …) can sit off the curves: fit them too.
  const p0 = per();
  for (const run of runs) {
    if (run.r.high < v0 || run.r.low > v1) continue;
    if (run.kind === "race" && state.lines === "races") all.push(run.time / (run.meters / p0));
    if (run.kind === "pace" && state.lines === "training") all.push(run.pace * (p0 / (run.per === "km" ? KM : MILE)));
  }
  const pad = (Math.max(...all) - Math.min(...all)) * 0.04;
  const yLo = Math.min(...all) - pad, yHi = Math.max(...all) + pad;
  const X = (v) => L + ((v - v0) / (v1 - v0)) * (W - L - R);
  const Xinv = (px) => v0 + ((px - L) / (W - L - R)) * (v1 - v0);
  const Y = (p) => T + ((p - yLo) / (yHi - yLo)) * (H - T - B);
  const Yinv = (py) => yLo + ((py - T) / (H - T - B)) * (yHi - yLo);

  const out = [];
  out.push(`<defs><clipPath id="plot"><rect x="${L}" y="${T - 6}" width="${W - L - R}" height="${H - T - B + 12}"/></clipPath></defs>`);
  const step = tickStep(yHi - yLo, [1 / 6, 0.25, 0.5, 1, 2, 5], 9);
  for (let i = Math.ceil(yLo / step); i * step <= yHi; i++) {
    const p = i * step;
    out.push(`<line x1="${L}" x2="${W - R}" y1="${Y(p)}" y2="${Y(p)}" style="stroke:var(--line)"/>`,
      `<text x="${L - 8}" y="${Y(p) + 4}" text-anchor="end">${formatTime(p)}</text>`);
  }
  const vStep = tickStep(v1 - v0, [1, 2, 5, 10], 12);
  for (let v = Math.ceil(v0 / vStep) * vStep; v <= v1 + 1e-9; v += vStep) out.push(`<text x="${X(v)}" y="${H - B + 16}" text-anchor="middle">${v}</text>`);
  out.push(`<line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" style="stroke:var(--line)"/>`,
    `<text x="${(L + W - R) / 2}" y="${H - 2}" text-anchor="middle">VDOT</text>`,
    `<text x="12" y="${(T + H - B) / 2}" text-anchor="middle" transform="rotate(-90 12 ${(T + H - B) / 2})">Pace ${unitLabel()}</text>`,
    `<g clip-path="url(#plot)">`);

  // Selected runs: a line (or band) at their VDOT, under the curves.
  for (const run of runs.filter((r) => r.selected)) {
    if (isRange(run.r)) out.push(`<rect x="${X(run.r.low)}" y="${T}" width="${X(run.r.high) - X(run.r.low)}" height="${H - T - B}" fill="${run.color}" opacity="0.12"/>`);
    else out.push(`<line x1="${X(run.r.low)}" x2="${X(run.r.low)}" y1="${T}" y2="${H - B}" stroke="${run.color}" stroke-opacity="0.45" stroke-width="1.5"/>`);
  }

  // The curves, labeled at the right.
  const labels = [];
  for (const l of lines) {
    const pts = vs.map((v) => `${X(v).toFixed(1)},${Y(l.f(v)).toFixed(1)}`);
    if (l.g) {
      const back = vs.slice().reverse().map((v) => `${X(v).toFixed(1)},${Y(l.g(v)).toFixed(1)}`);
      out.push(`<polygon points="${pts.concat(back).join(" ")}" style="fill:var(--fg)" opacity="0.08"/>`);
      labels.push({ name: l.name, y: Y((l.f(v1) + l.g(v1)) / 2) });
    } else {
      out.push(`<polyline points="${pts.join(" ")}" fill="none" style="stroke:var(--fg)" stroke-opacity="0.5" stroke-width="1.5" stroke-linejoin="round"/>`);
      labels.push({ name: l.name, y: Y(l.f(v1)) });
    }
  }
  out.push(`</g>`);
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 13);
  labels.forEach((l) => out.push(`<text x="${W - R + 8}" y="${l.y + 4}">${l.name}</text>`));

  // Selected runs: where they cross every curve.
  out.push(`<g clip-path="url(#plot)">`);
  for (const run of runs.filter((r) => r.selected)) {
    for (const l of lines) {
      if (l.g) continue;
      for (const v of isRange(run.r) ? [run.r.low, run.r.high] : [run.r.low]) {
        out.push(`<circle cx="${X(v)}" cy="${Y(l.f(v))}" r="2.5" fill="${run.color}"/>`);
      }
    }
  }

  // Every run's own marker: filled when selected, hollow when not. Runs out of view get an arrow at the edge.
  const markers = [];
  const off = { left: [], right: [] };
  for (const run of runs) {
    const m = { ...runMarker(run, X, Y), run };
    if ((m.x2 ?? m.x) < L - 1) { off.left.push(run); continue; }
    if (m.x > W - R + 1) { off.right.push(run); continue; }
    markers.push(m);
    const fill = run.selected ? run.color : "var(--bg)";
    if (m.x2 != null) {
      out.push(`<line x1="${m.x}" x2="${m.x2}" y1="${m.y}" y2="${m.y}" stroke="${run.color}" stroke-width="${run.selected ? 5 : 3}" stroke-linecap="round" ${run.selected ? "" : 'stroke-dasharray="1 5"'}/>`);
    } else {
      out.push(`<circle cx="${m.x}" cy="${m.y}" r="${m.axis ? 4.5 : 5.5}" style="fill:${fill}" stroke="${run.color}" stroke-width="2"/>`);
    }
  }
  out.push(`</g>`);
  off.left.forEach((run, i) => out.push(`<path d="M${L + 2} ${H - B - 10 - i * 12}l8 -5v10z" fill="${run.color}"><title>${esc(title(run))}</title></path>`));
  off.right.forEach((run, i) => out.push(`<path d="M${W - R - 2} ${H - B - 10 - i * 12}l-8 -5v10z" fill="${run.color}"><title>${esc(title(run))}</title></path>`));
  out.push(`<g id="overlay"></g>`);
  svg.innerHTML = out.join("");
  $("#zoom-reset").hidden = !zoomed;
  svg.setAttribute("aria-label", `${state.lines === "races" ? "Race pace" : "Training pace"} against VDOT from ${Math.round(v0)} to ${Math.round(v1)}, with ${markers.length} of your ${runs.length} runs in view`);
  chart = { X, Xinv, Y, Yinv, v0, v1, lines, markers };
  clearHover();
}

// ---- Chart interaction ----------------------------------------------------------------------------

function svgPoint(ev) {
  const box = svg.getBoundingClientRect();
  return { px: ((ev.clientX - box.left) / box.width) * W, py: ((ev.clientY - box.top) / box.height) * H };
}

function distToSegment(px, py, m) {
  const x = Math.max(Math.min(px, Math.max(m.x, m.x2)), Math.min(m.x, m.x2));
  return Math.hypot(px - x, py - m.y);
}

/** The run marker under the pointer, if any. */
function hitRun(px, py) {
  let best = null, bestD = 11;
  for (const m of chart.markers) {
    const d = m.x2 != null ? distToSegment(px, py, m) : Math.hypot(px - m.x, py - m.y);
    if (d < bestD) { best = m; bestD = d; }
  }
  return best;
}

/** The curve point under the pointer, if any: { line, v, pace }. */
function hitCurve(px, py) {
  if (px < L || px > W - R || py < T || py > H - B) return null;
  const v = chart.Xinv(px);
  let best = null, bestD = 12;
  for (const l of chart.lines) {
    if (l.g) continue;
    const d = Math.abs(py - chart.Y(l.f(v)));
    if (d < bestD) { best = { line: l, v, pace: l.f(v) }; bestD = d; }
  }
  if (best) return best;
  const band = chart.lines.find((l) => l.g);
  if (band && py >= chart.Y(band.f(v)) - 3 && py <= chart.Y(band.g(v)) + 3) {
    const pace = Math.min(Math.max(chart.Yinv(py), band.f(v)), band.g(v));
    return { line: band, v, pace };
  }
  return null;
}

/** The run a click on this curve point would add, with times rounded to the second. */
function runAt(hit) {
  const round = (m) => Math.round(m * 60) / 60;
  if (hit.line.meters) return { kind: "race", label: "", meters: hit.line.meters, distName: hit.line.full, time: round(raceTime(hit.v, hit.line.meters)) };
  return { kind: "pace", label: "", zone: hit.line.zone, pace: round(hit.pace), per: state.unit };
}

function placeTip(html, x, y) {
  tip.innerHTML = html;
  tip.style.left = `${(x / W) * 100}%`;
  tip.style.top = `${(y / H) * 100}%`;
  tip.classList.toggle("flip", x > W * 0.55);
  tip.hidden = false;
}

/** Exact times for a run, on the curves now showing. */
function runTipHtml(run) {
  const lines = chart.lines.slice().reverse().map((l) => {
    if (l.g) return `Easy ${formatTime(trainingPaces.easyFast(run.r.high, per()))}–${formatTime(trainingPaces.easySlow(run.r.low, per()))}${unitLabel()}`;
    if (l.meters) {
      const own = run.kind === "race" && Math.abs(run.meters - l.meters) < 5;
      const time = own ? formatTime(run.time) : cellText(run.r, (v) => raceTime(v, l.meters));
      return `${l.full} ${time}${own ? " (yours)" : ""}`;
    }
    return `${l.name} ${cellText(run.r, l.f)}${unitLabel()}`;
  });
  return `<b>${esc(title(run))}</b> · VDOT ${fmtVdot(run.r)}<br>${lines.join("<br>")}<br><span class="muted">${act()} to ${run.selected ? "deselect" : "select"}</span>`;
}

function setHot(id) {
  document.querySelectorAll("#runs li").forEach((li) => li.classList.toggle("hot", li.dataset.id === id));
}

function drawOverlay(parts) {
  const g = $("#overlay");
  if (g) g.innerHTML = parts.join("");
}

function pointAt(id) {
  const m = chart?.markers.find((mk) => mk.run.id === id);
  setHot(id);
  if (!m) { tip.hidden = true; drawOverlay([]); return; }
  const cx = m.x2 != null ? (m.x + m.x2) / 2 : m.x;
  drawOverlay([`<circle cx="${cx}" cy="${m.y}" r="10" fill="none" stroke="${m.run.color}" stroke-width="2"/>`]);
  placeTip(runTipHtml(m.run), cx, m.y);
}

function clearHover() {
  armed = null;
  tip.hidden = true;
  drawOverlay([]);
  setHot(null);
  svg.classList.remove("pick");
  $("#readout").textContent = "";
}

// Touch screens have no hover, so the first tap on a curve or run shows its tip, and a second tap there acts.
let lastPointer = "mouse";
let armed = null;  // { px, py } of a tap that showed a tip
const act = () => (lastPointer === "touch" ? "Tap again" : "Click");

svg.addEventListener("pointermove", (ev) => {
  if (!chart || drag || ev.pointerType === "touch") return;
  lastPointer = ev.pointerType;
  const { px, py } = svgPoint(ev);
  hoverAt(px, py);
});

function hoverAt(px, py) {
  const m = hitRun(px, py);
  if (m) {
    pointAt(m.run.id);
    svg.classList.add("pick");
    return;
  }
  setHot(null);
  if (px < L || px > W - R) { clearHover(); return; }
  const v = chart.Xinv(px);
  const parts = [`<line x1="${px}" x2="${px}" y1="${T}" y2="${H - B}" style="stroke:var(--muted)" stroke-dasharray="3 3"/>`];
  $("#readout").textContent = `VDOT ${v.toFixed(1)} · ` + chart.lines.slice().reverse()
    .map((l) => `${l.name} ${formatTime(l.f(v))}${l.g ? "–" + formatTime(l.g(v)) : ""}`).join(" · ") + ` ${unitLabel()}`;
  const hit = hitCurve(px, py);
  svg.classList.toggle("pick", !!hit);
  if (!hit) { tip.hidden = true; drawOverlay(parts); return; }
  const y = chart.Y(hit.pace);
  parts.push(`<circle cx="${px}" cy="${y}" r="5" style="fill:var(--fg)"/>`);
  drawOverlay(parts);
  const run = runAt(hit);
  const what = run.kind === "race"
    ? `<b>${hit.line.full} ${formatTime(run.time)}</b> · ${formatTime(hit.pace)}${unitLabel()}`
    : `<b>${hit.line.name} ${formatTime(run.pace)}${unitLabel()}</b>`;
  const r = evaluate(run);
  placeTip(`${what}<br>VDOT ${r ? fmtVdot(r) : v.toFixed(1)}<br><span class="muted">${act()} to add this run</span>`, px, y);
}
svg.addEventListener("pointerleave", (ev) => { if (ev.pointerType !== "touch") clearHover(); });
document.addEventListener("pointerdown", (ev) => { if (ev.pointerType === "touch" && !svg.contains(ev.target)) clearHover(); });
svg.addEventListener("click", (ev) => {
  if (!chart) return;
  if (dragged) { dragged = false; return; }
  const { px, py } = svgPoint(ev);
  if (lastPointer === "touch") {
    if (!armed || Math.hypot(px - armed.px, py - armed.py) > 14) {
      hoverAt(px, py);
      armed = { px, py };
      return;
    }
    armed = null;
  }
  const m = hitRun(px, py);
  if (m) return toggleRun(m.run.id);
  const hit = hitCurve(px, py);
  if (hit) {
    const run = runAt(hit);
    if (evaluate(run)) addRun(run);
  }
});

// ---- Pan and zoom ---------------------------------------------------------------------------------
// Scroll or pinch to zoom the VDOT axis, drag to pan it; the pace axis fits whatever is in view.
// Reset fits the view to your runs. On touch screens, vertical swipes still scroll the page.

const pointers = new Map();
let drag = null;      // { x, v0, v1 } for a one-finger pan, { dist, mid, span } for a pinch
let dragged = false;  // the last press moved, so its click shouldn't add a run

const vPerPx = () => (view.v1 - view.v0) / (W - L - R);

svg.addEventListener("pointerdown", (ev) => {
  if (ev.button !== 0) return;
  lastPointer = ev.pointerType;
  pointers.set(ev.pointerId, svgPoint(ev));
  dragged = false;
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    drag = { pinch: true, dist: Math.hypot(a.px - b.px, a.py - b.py) || 1, span: view.v1 - view.v0, mid: chart.Xinv((a.px + b.px) / 2) };
  } else {
    drag = { x: svgPoint(ev).px, v0: view.v0, v1: view.v1, moved: false, id: ev.pointerId };
  }
});
window.addEventListener("pointermove", (ev) => {
  if (!drag || !pointers.has(ev.pointerId)) return;
  pointers.set(ev.pointerId, svgPoint(ev));
  if (drag.pinch) {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const span = Math.min(Math.max(drag.span * drag.dist / (Math.hypot(a.px - b.px, a.py - b.py) || 1), SPAN_MIN), SPAN_MAX);
    // Keep the VDOT that started under the fingers' midpoint under it.
    const v0 = drag.mid - (((a.px + b.px) / 2 - L) / (W - L - R)) * span;
    dragged = true;
    tip.hidden = true;
    return setView(clampView(v0, v0 + span));
  }
  const dx = pointers.get(drag.id).px - drag.x;
  if (!drag.moved && Math.abs(dx) < 5) return;
  if (!drag.moved) { drag.moved = dragged = true; try { svg.setPointerCapture(ev.pointerId); } catch {} svg.classList.add("panning"); tip.hidden = true; }
  const dv = -dx * (drag.v1 - drag.v0) / (W - L - R);
  setView(clampView(drag.v0 + dv, drag.v1 + dv));
});
const endPointer = (ev) => {
  pointers.delete(ev.pointerId);
  if (pointers.size === 0) { drag = null; svg.classList.remove("panning"); }
  else if (drag?.pinch) { const [id, p] = [...pointers.entries()][0]; drag = { x: p.px, v0: view.v0, v1: view.v1, moved: true, id }; }
};
window.addEventListener("pointerup", endPointer);
window.addEventListener("pointercancel", endPointer);

svg.addEventListener("wheel", (ev) => {
  if (!chart) return;
  const { px } = svgPoint(ev);
  ev.preventDefault();
  if (Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
    // A sideways trackpad swipe pans.
    panBy(ev.deltaX * vPerPx() * (W / svg.getBoundingClientRect().width));
  } else {
    // Scrolling (or a trackpad pinch) zooms around the pointer. Line-mode wheels report lines, not pixels.
    const dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    zoomAt(chart.Xinv(Math.min(Math.max(px, L), W - R)), Math.exp(Math.max(-60, Math.min(60, dy)) * 0.004));
  }
}, { passive: false });

svg.addEventListener("keydown", (ev) => {
  const span = view.v1 - view.v0;
  const actions = {
    ArrowLeft: () => panBy(-span * 0.1), ArrowRight: () => panBy(span * 0.1),
    "+": () => zoomAt((view.v0 + view.v1) / 2, 0.8), "=": () => zoomAt((view.v0 + view.v1) / 2, 0.8),
    "-": () => zoomAt((view.v0 + view.v1) / 2, 1.25), "0": resetView,
  };
  if (actions[ev.key]) { ev.preventDefault(); actions[ev.key](); }
});

$("#zoom-reset").addEventListener("click", resetView);

// ---- Comparison pane ------------------------------------------------------------------------------

/** A value for a run. f(vdot) is evaluated at both ends of its VDOT range. */
function cellText(r, f) {
  const fast = f(r.high), slow = f(r.low);
  return Math.abs(fast - slow) * 60 < 0.5 ? formatTime(fast) : `${formatTime(fast)}–${formatTime(slow)}`;
}
const mid = (r, f) => (f(r.low) + f(r.high)) / 2;
function diffCell(a, b, f) {
  const d = mid(b.r, f) - mid(a.r, f);
  const approx = isRange(a.r) || isRange(b.r) ? "≈" : "";
  if (Math.abs(d) * 60 < 0.5) return "same";
  return `${approx}${d > 0 ? "+" : "−"}${formatTime(Math.abs(d))}`;
}
const head = (run) => `<th scope="col"><span class="swatch" style="background:${run.color}"></span>${esc(title(run))}<small>VDOT ${fmtVdot(run.r)}</small></th>`;

function renderTabs() {
  for (const t of TABS) {
    $(`#tab-${t}`).setAttribute("aria-selected", String(state.tab === t));
    $(`#tab-${t}`).tabIndex = state.tab === t ? 0 : -1;
    $(`#panel-${t}`).hidden = state.tab !== t;
  }
}
for (const t of TABS) {
  $(`#tab-${t}`).addEventListener("click", () => { state.tab = t; save(); renderTabs(); });
  $(`#tab-${t}`).addEventListener("keydown", (ev) => {
    const i = TABS.indexOf(t) + (ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0);
    if (i === TABS.indexOf(t) || i < 0 || i >= TABS.length) return;
    state.tab = TABS[i]; save(); renderTabs(); $(`#tab-${TABS[i]}`).focus();
  });
}

function renderTables(selected) {
  const pair = selected.length === 2;
  const dot = (run) => `<span class="swatch" style="background:${run.color}"></span>`;
  const diffHead = pair ? `<th scope="col" title="${esc(title(selected[1]))} minus ${esc(title(selected[0]))}; + means slower">Difference<small>${dot(selected[1])}minus ${dot(selected[0])}</small></th>` : "";

  // Only shown when there's nothing to compare yet.
  $("#summary").hidden = selected.length > 0;
  $("#summary").textContent = state.runs.length ? "Select a run to see its times here." : "Add a run to see its equivalent times and training paces here.";
  for (const id of ["#equivalents", "#training", "#reps", "#reps-for-row"]) $(id).hidden = !selected.length;
  if (!selected.length) return;

  // Race times: the main distances, plus any other distance a selected race was run at.
  const rows = TABLE_RACES.map((r) => ({ name: r.name, meters: r.meters }));
  for (const run of selected) {
    if (run.kind === "race" && !rows.some((r) => Math.abs(r.meters - run.meters) < 5)) rows.push({ name: run.distName, meters: run.meters });
  }
  rows.sort((a, b) => b.meters - a.meters);
  const p = per();
  $("#equivalents").innerHTML =
    `<thead><tr><th scope="col">Race</th>${selected.map(head).join("")}${diffHead}</tr></thead><tbody>` +
    rows.map((row) => {
      const tf = (v) => raceTime(v, row.meters);
      const cells = selected.map((run) => {
        // Like the official calculator: at the distance you raced, show the time you ran.
        const own = run.kind === "race" && Math.abs(run.meters - row.meters) < 5;
        const time = own ? formatTime(run.time) : cellText(run.r, tf);
        const pace = own ? formatTime(run.time / (row.meters / p)) : cellText(run.r, (v) => tf(v) / (row.meters / p));
        return `<td${own ? ' title="Your race"' : ""}>${own ? `<b>${time}</b>` : time}<span class="sub">${pace}${unitLabel()}</span></td>`;
      });
      return `<tr><th scope="row">${esc(row.name)}</th>${cells.join("")}${pair ? `<td class="diff">${diffCell(selected[0], selected[1], tf)}</td>` : ""}</tr>`;
    }).join("") + "</tbody>";

  // Training paces
  const zones = [
    ["Easy", null],
    ["Marathon", (v) => trainingPaces.marathon(v, p)],
    ["Threshold", (v) => trainingPaces.threshold(v, p)],
    ["Interval", (v) => trainingPaces.interval(v, p)],
    ["Repetition", (v) => trainingPaces.repetition(v, p)],
    ["Fast reps", (v) => trainingPaces.fastReps(v, p)],
  ];
  const easyCell = (r) => `${formatTime(trainingPaces.easyFast(r.high, p))}–${formatTime(trainingPaces.easySlow(r.low, p))}`;
  const easyMid = (v) => (trainingPaces.easyFast(v, p) + trainingPaces.easySlow(v, p)) / 2;
  $("#training").innerHTML =
    `<thead><tr><th scope="col">Pace ${unitLabel()}</th>${selected.map(head).join("")}${diffHead}</tr></thead><tbody>` +
    zones.map(([name, f]) => {
      const cells = selected.map((run) => `<td>${f ? cellText(run.r, f) : easyCell(run.r)}</td>`).join("");
      return `<tr><th scope="row">${name}</th>${cells}${pair ? `<td class="diff">${diffCell(selected[0], selected[1], f ?? easyMid)}</td>` : ""}</tr>`;
    }).join("") + "</tbody>";

  // Rep times, for one run at a time
  if (!selected.some((run) => run.id === state.repsFor)) state.repsFor = selected[0].id;
  const target = selected.find((run) => run.id === state.repsFor);
  $("#reps-for-row").innerHTML = selected.length > 1
    ? `For <select id="reps-for" aria-label="Run">${selected.map((run) => `<option value="${run.id}" ${run === target ? "selected" : ""}>${esc(title(run))}</option>`).join("")}</select>`
    : `For ${esc(title(target))}`;
  $("#reps-for")?.addEventListener("change", (ev) => { state.repsFor = ev.target.value; save(); render(); });
  // Which distances each pace is used for, as in the official calculator.
  const reps = [
    ["200 m", 200, { i: 1, r: 1, fr: 1 }], ["300 m", 300, { i: 1, r: 1, fr: 1 }], ["400 m", 400, { i: 1, r: 1, fr: 1 }],
    ["600 m", 600, { t: 1, i: 1, r: 1, fr: 1 }], ["800 m", 800, { t: 1, i: 1, r: 1 }], ["1000 m", 1000, { t: 1, i: 1, r: 1 }],
    ["1200 m", 1200, { t: 1, i: 1, r: 1 }], ["Mile", MILE, { t: 1, i: 1 }],
  ];
  const repCell = (on, f) => `<td>${on ? cellText(target.r, f) : "–"}</td>`;
  $("#reps").innerHTML =
    `<thead><tr><th scope="col">Rep</th><th scope="col">Threshold</th><th scope="col">Interval</th><th scope="col">Repetition</th><th scope="col">Fast reps</th></tr></thead><tbody>` +
    reps.map(([name, m, use]) => `<tr><th scope="row">${name}</th>` +
      repCell(use.t, (v) => trainingPaces.threshold(v, m)) +
      repCell(use.i, (v) => trainingPaces.interval(v, m)) +
      repCell(use.r, (v) => trainingPaces.repetition(v, m)) +
      repCell(use.fr, (v) => trainingPaces.fastReps(v, m)) + "</tr>").join("") + "</tbody>";
}

// ---- Sharing --------------------------------------------------------------------------------------

/** Copy text, falling back to the older copy command where the Clipboard API is missing or refused. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the fallback */ }
  const area = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
  area.style.cssText = "position:fixed;opacity:0;pointer-events:none";
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* not supported */ }
  area.remove();
  return ok;
}

// Share: phones get the system share sheet. Everywhere else, a box under "Your runs" shows the link and
// says whether it was copied; if it wasn't, the link is selected so you can copy it yourself.
$("#share").addEventListener("click", async () => {
  syncUrl();
  const url = location.origin + location.pathname + location.hash;  // no ?utm_… or other tracking
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ title: document.title, url }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const box = $("#share-box"), field = $("#share-url");
  field.value = url;
  box.hidden = false;
  const copied = await copyText(url);
  $("#share-status").textContent = copied ? "Link copied." : "Copy this link:";
  if (!copied) { field.focus(); field.select(); }
});
$("#share-close").addEventListener("click", () => ($("#share-box").hidden = true));
$("#share-url").addEventListener("focus", (ev) => ev.target.select());

// ---- Wiring ---------------------------------------------------------------------------------------

function render() {
  $("#share").hidden = !state.runs.some((r) => r.selected);
  if ($("#share").hidden) $("#share-box").hidden = true;
  renderPreview();
  renderRuns();
  renderChart();
  renderTabs();
  renderTables(state.runs.filter((run) => run.selected).map((run) => ({ ...run, r: evaluate(run) })).filter((run) => run.r));
}

for (const name of ["unit", "lines"]) {
  document.querySelectorAll(`input[name="${name}"]`).forEach((r) => {
    r.checked = r.value === state[name];
    r.addEventListener("change", () => { state[name] = r.value; save(); render(); });
  });
}
function syncControls() {
  for (const name of ["unit", "lines"]) {
    document.querySelectorAll(`input[name="${name}"]`).forEach((r) => (r.checked = r.value === state[name]));
  }
  $("#pace-unit").value = $("#race-pace-unit").value = state.unit;
  updatePlaceholders();
  syncRace();
}
if (openLink()) save();
syncControls();
setupForm();
render();
syncUrl();
// A link pasted into this tab's address bar.
window.addEventListener("hashchange", () => {
  if (!openLink()) return;
  save(); syncControls(); render();
});
