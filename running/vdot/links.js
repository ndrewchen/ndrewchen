// Share links: the runs in a link, written so a person can read them. A race is a distance slug and a time,
// a training run a type and a pace; any words after that are its name. Words are joined with "+":
//   5k+20:00   halfmarathon+1:35:00+Spring+half   easy+9:14/mi   25km+1:50:00
// The page puts these in the URL's #fragment as run=... (see app.js).
import { MILE, formatTime, parseTime } from "./vdot.js";

// Distances offered when entering a race.
export const DISTANCES = [
  { name: "Marathon", meters: 42195 },
  { name: "Half marathon", meters: 21097.5 },
  { name: "15K", meters: 15000 },
  { name: "10K", meters: 10000 },
  { name: "8K", meters: 8000 },
  { name: "5K", meters: 5000 },
  { name: "3K", meters: 3000 },
  { name: "2 mi", meters: 2 * MILE },
  { name: "Mile", meters: MILE },
  { name: "1500 m", meters: 1500 },
  { name: "800 m", meters: 800 },
];

export const ZONE_NAMES = { easy: "Easy", marathon: "Marathon", threshold: "Threshold", interval: "Interval", repetition: "Repetition" };

const slug = (name) => name.toLowerCase().replace(/\s+/g, "");
const enc = (s) => encodeURIComponent(s).replace(/%3A/g, ":").replace(/%2F/g, "/").replace(/%20/g, "+");
const dec = (s) => decodeURIComponent(s.replace(/\+/g, " "));

export function runToken(run) {
  const words = run.kind === "race"
    ? [slug(DISTANCES.find((d) => Math.abs(d.meters - run.meters) < 0.5)?.name ?? run.distName), formatTime(run.time)]
    : [run.zone, `${formatTime(run.pace)}/${run.per}`];
  if (run.label) words.push(run.label);
  return words.map(enc).join("+");
}

/** The run a link token describes, or null if it isn't one. */
export function tokenToRun(token) {
  let text;
  try { text = dec(token); } catch { return null; }  // a mangled %-escape
  const [what, value, ...rest] = text.trim().split(/\s+/);
  const label = rest.join(" ");
  // "marathon" names both a race and a training pace, so the value decides: a pace ends in /mi or /km.
  const paced = /^([\d:.]+)\/(mi|km)$/i.exec(value ?? "");
  if (paced) {
    const zone = what?.toLowerCase();
    const pace = ZONE_NAMES[zone] && parseTime(paced[1]);
    return pace ? { kind: "pace", label, zone, pace, per: paced[2].toLowerCase() } : null;
  }
  const time = parseTime(value ?? "");
  if (!time) return null;
  const preset = DISTANCES.find((d) => slug(d.name) === what?.toLowerCase());
  if (preset) return { kind: "race", label, meters: preset.meters, distName: preset.name, time };
  const custom = /^(\d+(?:\.\d+)?)(km|mi|m)$/i.exec(what ?? "");
  if (!custom) return null;
  const unit = custom[2].toLowerCase();
  const meters = Number(custom[1]) * { km: 1000, mi: MILE, m: 1 }[unit];
  return { kind: "race", label, meters, distName: `${custom[1]} ${unit}`, time };
}

export const sameRun = (a, b) => a.kind === b.kind && (a.label || "") === (b.label || "") && (a.kind === "race"
  ? Math.abs(a.meters - b.meters) < 0.5 && Math.abs(a.time - b.time) < 1 / 120
  : a.zone === b.zone && a.per === b.per && Math.abs(a.pace - b.pace) < 1 / 120);
