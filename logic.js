// Pure functions: no screen, no storage. Everything here is covered by test/logic.test.mjs.

export const GROUPS = ['Bodyweight', 'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Other'];
export const DAY = 86400000;

const BIG = 150, SMALL = 90; // rest in seconds

// [id, name, group, rest]
const SEED = [
  ['pull-up', 'Pull-up', 'Bodyweight', BIG],
  ['dip', 'Dip', 'Bodyweight', BIG],
  ['incline-smith-press', 'Incline smith press', 'Chest', BIG],
  ['bench-press', 'Bench press', 'Chest', BIG],
  ['chest-press-machine', 'Chest press machine', 'Chest', BIG],
  ['pec-deck-fly', 'Pec deck fly', 'Chest', SMALL],
  ['cable-fly', 'Cable fly', 'Chest', SMALL],
  ['cs-row-seated', 'Chest-supported row (seated)', 'Back', BIG],
  ['cs-row-machine', 'Chest-supported row (machine)', 'Back', BIG],
  ['lat-pulldown', 'Lat pulldown', 'Back', BIG],
  ['cable-row', 'Cable row', 'Back', BIG],
  ['rope-lat-pullover', 'Rope lat pullover', 'Back', SMALL],
  ['overhead-press-machine', 'Overhead press machine', 'Shoulders', BIG],
  ['lateral-raise-cable', 'Lateral raise: cable', 'Shoulders', SMALL],
  ['lateral-raise-db', 'Lateral raise: DB', 'Shoulders', SMALL],
  ['lateral-raise-machine', 'Lateral raise: machine', 'Shoulders', SMALL],
  ['face-pull', 'Face pull', 'Shoulders', SMALL],
  ['rear-delt-fly', 'Rear delt fly', 'Shoulders', SMALL],
  ['db-rear-delt-fly', 'DB rear delt fly', 'Shoulders', SMALL],
  ['incline-db-curl', 'Incline DB curl', 'Biceps', SMALL],
  ['hammer-curl', 'Hammer curl', 'Biceps', SMALL],
  ['bayesian-curl', 'Bayesian curl', 'Biceps', SMALL],
  ['ez-skull-crusher', 'EZ-bar skull crusher', 'Triceps', SMALL],
  ['overhead-extension', 'Overhead extension', 'Triceps', SMALL],
  ['dip-machine', 'Dip machine', 'Triceps', SMALL],
  ['triceps-pushdown', 'Triceps pushdown', 'Triceps', SMALL],
  ['squat-machine', 'Squat machine', 'Legs', BIG],
  ['leg-press', 'Leg press', 'Legs', BIG],
  ['leg-extension', 'Leg extension', 'Legs', SMALL],
  ['rdl', 'RDL', 'Legs', BIG],
  ['hamstring-curl', 'Hamstring curl', 'Legs', SMALL],
  ['calf-raise', 'Calf raise', 'Legs', SMALL],
];

export function defaultData() {
  const exercises = SEED.map(([id, name, group, rest]) =>
    ({ id, name, group, rest, sets: 3, step: 2.5, bodyweight: group === 'Bodyweight' }));
  const ids = (...groups) => exercises.filter(e => groups.includes(e.group)).map(e => e.id);
  return {
    exercises,
    templates: [
      { id: 'day-1', name: 'Back & Chest', exerciseIds: ids('Bodyweight', 'Chest', 'Back') },
      { id: 'day-2', name: 'Shoulders & Arms', exerciseIds: ids('Shoulders', 'Biceps', 'Triceps') },
      { id: 'day-3', name: 'Legs', exerciseIds: ids('Legs') },
    ],
    sessions: [],
    active: null,
    settings: { lastBackup: null },
  };
}

// Accepts both "82.5" and "82,5": the iPhone keypad shows a comma in many regions.
export function parseNum(text) {
  const s = String(text).trim().replace(',', '.').replace('−', '-');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}

export const round2 = n => Math.round(n * 100) / 100;
export const fmt = n => String(round2(n)).replace('-', '−');

export function fmtWeight(w, bodyweight) {
  if (!bodyweight) return `${fmt(w)} kg`;
  return w === 0 ? 'BW' : `BW ${w > 0 ? '+' : '−'} ${fmt(Math.abs(w))} kg`;
}
export const fmtSet = (s, bw) => `${fmtWeight(s.w, bw)} × ${s.r} @ ${s.rir}`;
export const fmtClock = sec => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;

export const newestFirst = sessions => [...sessions].sort((a, b) => b.start - a.start);

export function lastEntry(sessions, exId) {
  for (const s of newestFirst(sessions)) {
    const e = s.entries.find(x => x.exId === exId && x.sets.length);
    if (e) return { start: s.start, sets: e.sets };
  }
  return null;
}

// What to pre-fill for the next set. Follows last session set by set, unless you
// changed the weight today: then it keeps today's weight.
export function suggestSet(today, last) {
  const i = today.length;
  const prev = today[i - 1];
  const ref = last && (last[i] || last[last.length - 1]);
  if (!ref) return prev ? { w: prev.w, r: prev.r, rir: prev.rir } : { w: null, r: 10, rir: 2 };
  const changed = prev && prev.w !== (last[i - 1] || last[last.length - 1]).w;
  return { w: changed ? prev.w : ref.w, r: ref.r, rir: ref.rir };
}

export function weekStart(ts) { // Monday 00:00, local time
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

// A new week starts at the first day; within a week, follow on from the last workout.
export function nextTemplate(templates, sessions, now) {
  const last = newestFirst(sessions).find(s => s.start >= weekStart(now) && templates.some(t => t.id === s.templateId));
  if (!last) return templates[0] || null;
  return templates[(templates.findIndex(t => t.id === last.templateId) + 1) % templates.length];
}

// Epley formula, counting reps in reserve as reps you could have done.
export function e1rm({ w, r, rir }) {
  const reps = r + rir;
  return reps <= 1 ? w : w * (1 + reps / 30);
}

const max = (sets, f) => Math.max(...sets.map(f));
const sum = (sets, f) => sets.reduce((a, s) => a + f(s), 0);

export function metricsFor(ex) {
  return ex.bodyweight
    ? [{ id: 'reps', label: 'Best set', unit: 'reps', f: s => max(s, x => x.r) },
       { id: 'total', label: 'Total reps', unit: 'reps', f: s => sum(s, x => x.r) },
       { id: 'added', label: 'Added weight', unit: 'kg', f: s => max(s, x => x.w) }]
    : [{ id: 'e1rm', label: 'Est. 1RM', unit: 'kg', f: s => max(s, e1rm) },
       { id: 'top', label: 'Top weight', unit: 'kg', f: s => max(s, x => x.w) },
       { id: 'volume', label: 'Volume', unit: 'kg', f: s => sum(s, x => x.w * x.r) }];
}

export function series(sessions, exId, metric) {
  return newestFirst(sessions).reverse().flatMap(s => {
    const e = s.entries.find(x => x.exId === exId && x.sets.length);
    return e ? [{ t: s.start, v: metric.f(e.sets), sets: e.sets }] : [];
  });
}

export function niceTicks(lo, hi, count = 4) {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const ticks = [];
  for (let i = Math.floor(lo / step); ; i++) {
    ticks.push(Number((i * step).toFixed(6)));
    if (i * step >= hi) return ticks;
  }
}

export function needsBackup(data, now) {
  const since = data.sessions.filter(s => s.end > (data.settings.lastBackup || 0));
  if (since.length < 3) return false;
  const from = data.settings.lastBackup || Math.min(...since.map(s => s.start));
  return now - from > 14 * DAY || (!data.settings.lastBackup && since.length >= 3);
}

export const toBackup = (data, now) =>
  JSON.stringify({ app: 'gym-tracker', version: 1, exportedAt: now, ...data }, null, 1);

// Checks every field, so a damaged or wrong file can never replace good data.
export function parseBackup(text) {
  const bad = why => { throw new Error(`This backup can't be used: ${why}.`); };
  let d;
  try { d = JSON.parse(text); } catch { bad('it is not a valid backup file'); }
  if (!d || d.app !== 'gym-tracker') bad('it was not made by this app');
  if (d.version !== 1) bad('it comes from a different version of the app');
  const list = (x, n) => Array.isArray(x) ? x : bad(`${n} are missing`);
  const str = (x, n) => typeof x === 'string' && x ? x : bad(`${n} is damaged`);
  const num = (x, n, lo = -Infinity, hi = Infinity) =>
    Number.isFinite(x) && x >= lo && x <= hi ? x : bad(`${n} is damaged`);
  const unique = (xs, n) => new Set(xs.map(x => x.id)).size === xs.length ? xs : bad(`${n} are duplicated`);

  const exercises = unique(list(d.exercises, 'exercises').map(e => ({
    id: str(e?.id, 'an exercise'), name: str(e.name, 'an exercise'),
    group: GROUPS.includes(e.group) ? e.group : 'Other',
    rest: num(e.rest, 'a rest time', 0, 3600), sets: num(e.sets, 'a set count', 1, 20),
    step: num(e.step, 'a weight step', 0.1, 100), bodyweight: !!e.bodyweight,
  })), 'exercises');
  const known = new Set(exercises.map(e => e.id));
  const ref = id => known.has(id) ? id : bad('it refers to an unknown exercise');
  const session = s => ({
    id: str(s?.id, 'a workout'), templateId: str(s.templateId, 'a workout'), name: str(s.name, 'a workout'),
    start: num(s.start, 'a date', 0, 8e15), end: s.end == null ? null : num(s.end, 'a date', 0, 8e15),
    entries: list(s.entries, 'workout exercises').map(e => ({
      exId: ref(e?.exId),
      sets: list(e.sets, 'sets').map(x => ({
        w: num(x?.w, 'a weight', -1000, 5000), r: num(x.r, 'a rep count', 1, 1000),
        rir: num(x.rir, 'an RIR value', 0, 20), t: num(x.t, 'a date', 0, 8e15),
      })),
    })),
  });
  return {
    exercises,
    templates: unique(list(d.templates, 'training days').map(t => ({
      id: str(t?.id, 'a training day'), name: str(t.name, 'a training day'),
      exerciseIds: list(t.exerciseIds, 'exercises').map(ref),
    })), 'training days'),
    sessions: unique(list(d.sessions, 'workouts').map(s => {
      const x = session(s);
      return { ...x, end: x.end ?? x.start };
    }), 'workouts'),
    active: d.active ? { ...session(d.active), end: null } : null,
    settings: { lastBackup: Number.isFinite(d.exportedAt) ? d.exportedAt : null },
  };
}
