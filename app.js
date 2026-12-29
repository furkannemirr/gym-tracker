import * as L from './logic.js';
import * as db from './db.js';
import { chartHTML, wireChart } from './chart.js';
import { startRest, addRest, stopRest, initTimer } from './timer.js';

const $ = s => document.querySelector(s);
const view = $('#view'), sheet = $('#sheet');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

let data;                       // everything that is saved
const ui = { tab: 'workout', openEx: null, sessionId: null, templateId: null, library: false, exId: null, metric: null };
const drafts = {};              // numbers typed but not logged yet, per exercise
let form = null;                // what the open sheet is editing

const exById = id => data.exercises.find(e => e.id === id);
const day = (t, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(t).toLocaleDateString('en-GB', o);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const toastEl = $('#toast');
let toastTimer;
function toast(msg) {
  (sheet.open ? sheet : document.body).append(toastEl); // an open sheet covers everything outside it
  toastEl.textContent = msg;
  toastEl.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('on'), 2800);
}

async function save(promise) {
  try { await promise; return true; } catch (e) {
    console.error(e);
    alert('Saving failed, so your last change is not stored. Export a backup from Settings, then close and reopen the app.');
    return false;
  }
}
const saveKeys = (...keys) => save(db.put(Object.fromEntries(keys.map(k => [k, data[k]]))));

/* ---------- Screens ---------- */

const header = (title, back, extra = '') => `<header>${back ? `<button class="back" data-act="${back}" aria-label="Back">‹</button>` : ''}<h1>${esc(title)}</h1>${extra}</header>`;

function stepper(id, label, value, step, mode = 'decimal') {
  return `<div class="field"><label for="${id}">${label}</label><div class="stepper">
    <button data-act="step" data-for="${id}" data-n="${-step}" aria-label="Less ${esc(label)}">−</button>
    <input id="${id}" type="text" inputmode="${mode}" autocomplete="off" value="${value == null ? '' : L.fmt(value)}" placeholder="0">
    <button data-act="step" data-for="${id}" data-n="${step}" aria-label="More ${esc(label)}">+</button></div></div>`;
}

function setFields(ex, d) {
  return `${stepper('f-w', ex.bodyweight ? 'Added kg (minus = assisted)' : 'Weight, kg', d.w, ex.step)}
    ${stepper('f-r', 'Reps', d.r, 1, 'numeric')}
    <div class="field"><span class="label" id="rir-l">Reps in reserve (RIR)</span><div class="chips" role="group" aria-labelledby="rir-l">
    ${[0, 1, 2, 3, 4, 5].map(n => `<button data-act="rir" data-n="${n}" aria-pressed="${d.rir === n}">${n}</button>`).join('')}</div></div>`;
}

function readSet(ex, rir) {
  const wText = $('#f-w').value.trim();
  const w = wText === '' && ex.bodyweight ? 0 : L.parseNum(wText), r = L.parseNum($('#f-r').value);
  if (!Number.isFinite(w) || (!ex.bodyweight && w <= 0) || Math.abs(w) > 1000) return toast('Enter the weight first');
  if (!Number.isInteger(r) || r < 1 || r > 1000) return toast('Reps must be a whole number, 1 or more');
  return { w: L.round2(w), r, rir };
}

function homeView() {
  const now = Date.now(), next = L.nextTemplate(data.templates, data.sessions, now);
  const week = data.sessions.filter(s => s.start >= L.weekStart(now)).length;
  const notInstalled = /iPhone|iPad/.test(navigator.userAgent) && navigator.standalone === false;
  return `${header('Workout')}
    ${notInstalled ? `<div class="note"><b>Install before you log.</b> Tap Share, then “Add to Home Screen”, and open the app from its icon. Safari keeps its own separate data.</div>` : ''}
    ${L.needsBackup(data, now) ? `<div class="note"><b>Time for a backup.</b> Your workouts exist only on this phone. <button class="btn" data-act="export">Export backup</button></div>` : ''}
    <p class="muted">${plural(week, 'workout')} this week</p>
    ${data.templates.map((t, i) => {
      const last = L.newestFirst(data.sessions).find(s => s.templateId === t.id);
      return `<button class="day ${t === next ? 'next' : ''}" data-act="start" data-id="${esc(t.id)}">
        <span class="num">${i + 1}</span><span><b>${esc(t.name)}</b><small>${t === next ? 'Up next · ' : ''}${plural(t.exerciseIds.length, 'exercise')} · ${last ? `last ${day(last.start)}` : 'not done yet'}</small></span></button>`;
    }).join('') || '<p class="muted">Add a training day in Settings.</p>'}`;
}

function setRows(ex, sets, sid) {
  return `<ol class="sets">${sets.map((s, i) => `<li><button data-act="edit-set" data-sid="${esc(sid)}" data-ex="${esc(ex.id)}" data-i="${i}">
    <span>${i + 1}</span><b>${L.fmtWeight(s.w, ex.bodyweight)} × ${s.r}</b><span>${s.rir} RIR</span><em>Edit</em></button></li>`).join('')}</ol>`;
}

function activeView() {
  const a = data.active;
  let group = null;
  const cards = a.entries.map(entry => {
    const ex = exById(entry.exId), open = ui.openEx === ex.id, n = entry.sets.length;
    const last = L.lastEntry(data.sessions, ex.id);
    const heading = ex.group !== group ? `<h2>${esc(group = ex.group)}</h2>` : '';
    const lastLine = last ? `Last: ${L.fmtSet(last.sets[0], ex.bodyweight)} RIR` : 'No earlier session';
    let body = '';
    if (open) {
      const d = drafts[ex.id] ||= L.suggestSet(entry.sets, last?.sets);
      body = `<div class="body">
        ${last ? `<div class="last"><span>Last session · ${day(last.start)}</span><ol>${last.sets.map((s, i) => `<li class="${i === n ? 'now' : ''}">${L.fmtSet(s, ex.bodyweight)}</li>`).join('')}</ol><small>weight × reps @ RIR</small></div>` : ''}
        ${n ? setRows(ex, entry.sets, 'active') : ''}
        ${setFields(ex, d)}
        <button class="btn primary big" data-act="log" data-id="${esc(ex.id)}">Log set ${n + 1}</button></div>`;
    }
    return `${heading}<section class="ex ${open ? 'open' : ''}" data-card="${esc(ex.id)}">
      <button class="ex-head" data-act="toggle-ex" data-id="${esc(ex.id)}" aria-expanded="${open}">
      <span><b>${esc(ex.name)}</b>${open ? '' : `<small>${lastLine}</small>`}</span>
      <span class="count ${n >= ex.sets ? 'full' : ''}">${n}/${ex.sets}</span></button>${body}</section>`;
  }).join('');
  return `${header(a.name, null, '<button class="btn small primary" data-act="finish">Finish</button>')}
    <p class="muted">Started ${new Date(a.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Do only the exercises you want: anything without sets is left out.</p>
    ${cards}
    <button class="btn" data-act="add-ex">Add exercise</button>
    <button class="btn danger" data-act="discard">Discard workout</button>`;
}

function historyView() {
  const s = data.sessions.find(x => x.id === ui.sessionId);
  if (s) {
    return `${header(s.name, 'close-session')}
      <p class="muted">${day(s.start, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. Tap a set to correct it.</p>
      ${s.entries.map(e => { const ex = exById(e.exId); return `<section class="ex open"><div class="ex-head"><b>${esc(ex.name)}</b></div><div class="body">${setRows(ex, e.sets, s.id)}</div></section>`; }).join('')}
      <button class="btn danger" data-act="delete-session">Delete workout</button>`;
  }
  let month = '';
  return `${header('History')}${L.newestFirst(data.sessions).map(s => {
    const m = day(s.start, { month: 'long', year: 'numeric' });
    const head = m !== month ? `<h2>${month = m}</h2>` : '';
    return `${head}<button class="row" data-act="open-session" data-id="${esc(s.id)}"><span><b>${esc(s.name)}</b><small>${day(s.start)} · ${plural(s.entries.length, 'exercise')} · ${plural(s.entries.reduce((n, e) => n + e.sets.length, 0), 'set')}</small></span><i>›</i></button>`;
  }).join('') || '<p class="empty">No workouts yet. Finish your first one and it appears here.</p>'}`;
}

function progressView() {
  const done = new Set(data.sessions.flatMap(s => s.entries.map(e => e.exId)));
  const list = data.exercises.filter(e => done.has(e.id));
  if (!list.length) return `${header('Progress')}<p class="empty">Charts appear after your first finished workout.</p>`;
  const ex = list.find(e => e.id === ui.exId) || list[0];
  const metrics = L.metricsFor(ex), metric = metrics.find(m => m.id === ui.metric) || metrics[0];
  const pts = L.series(data.sessions, ex.id, metric);
  const best = pts.reduce((a, b) => b.v > a.v ? b : a);
  return `${header('Progress')}
    <label class="label" for="pick-ex">Exercise</label>
    <select id="pick-ex">${L.GROUPS.map(g => { const xs = list.filter(e => e.group === g); return xs.length ? `<optgroup label="${g}">${xs.map(e => `<option value="${esc(e.id)}" ${e === ex ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</optgroup>` : ''; }).join('')}</select>
    <div class="chips seg" role="group" aria-label="Measure">${metrics.map(m => `<button data-act="metric" data-id="${m.id}" aria-pressed="${m === metric}">${m.label}</button>`).join('')}</div>
    <div class="stats"><div><small>Latest</small><b>${L.fmt(pts.at(-1).v)}</b> ${metric.unit}</div><div><small>Best · ${day(best.t, { day: 'numeric', month: 'short' })}</small><b>${L.fmt(best.v)}</b> ${metric.unit}</div></div>
    ${chartHTML(pts, metric)}
    ${pts.length === 1 ? '<p class="muted">One more session and you’ll see a trend line.</p>' : ''}
    ${metric.id === 'e1rm' ? '<p class="muted">Estimated from weight, reps and RIR (Epley formula). Most reliable for sets under about 10 reps.</p>' : ''}
    ${metric.id === 'volume' ? '<p class="muted">Weight × reps, added up over all sets.</p>' : ''}
    <h2>Sessions</h2>
    ${[...pts].reverse().map(p => `<div class="row"><span><b>${L.fmt(p.v)} ${metric.unit}</b><small>${day(p.t, { day: 'numeric', month: 'short', year: 'numeric' })} · ${p.sets.map(s => L.fmtSet(s, ex.bodyweight)).join(', ')}</small></span></div>`).join('')}`;
}

function settingsView() {
  const t = data.templates.find(x => x.id === ui.templateId);
  if (t) {
    return `${header(t.name, 'close-template')}
      <label class="label" for="t-name">Name</label><input id="t-name" class="text" maxlength="40" value="${esc(t.name)}">
      <h2>Exercises</h2>
      ${t.exerciseIds.map((id, i) => `<div class="row edit"><button class="name" data-act="edit-ex" data-id="${esc(id)}">${esc(exById(id).name)}</button>
        <button class="icon" data-act="move" data-i="${i}" data-n="-1" ${i ? '' : 'disabled'} aria-label="Move up">↑</button>
        <button class="icon" data-act="move" data-i="${i}" data-n="1" ${i < t.exerciseIds.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button>
        <button class="icon" data-act="remove-ex" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')}
      <button class="btn" data-act="add-ex">Add exercise</button>
      <button class="btn danger" data-act="delete-template">Delete this day</button>`;
  }
  if (ui.library) {
    return `${header('Exercises', 'close-library')}
      ${L.GROUPS.map(g => { const xs = data.exercises.filter(e => e.group === g); return xs.length ? `<h2>${g}</h2>${xs.map(e => `<button class="row" data-act="edit-ex" data-id="${esc(e.id)}"><span><b>${esc(e.name)}</b><small>${plural(e.sets, 'set')} · ${L.fmtClock(e.rest)} rest · ${L.fmt(e.step)} kg steps</small></span><i>›</i></button>`).join('')}` : ''; }).join('')}
      <button class="btn" data-act="new-ex">New exercise</button>`;
  }
  return `${header('Settings')}
    <h2>Training days</h2>
    ${data.templates.map(x => `<button class="row" data-act="open-template" data-id="${esc(x.id)}"><span><b>${esc(x.name)}</b><small>${plural(x.exerciseIds.length, 'exercise')}</small></span><i>›</i></button>`).join('')}
    <button class="btn" data-act="new-template">New training day</button>
    <h2>Exercises</h2>
    <button class="row" data-act="open-library"><span><b>All exercises</b><small>Rest time, sets and weight steps</small></span><i>›</i></button>
    <h2>Backup</h2>
    <p class="muted">Your data lives only on this phone, and deleting the app deletes it. Last backup: ${data.settings.lastBackup ? day(data.settings.lastBackup, { day: 'numeric', month: 'long', year: 'numeric' }) : 'never'}.</p>
    <button class="btn primary" data-act="export">Export backup</button>
    <button class="btn" data-act="import">Import backup</button>`;
}

function render(top) {
  const screens = { workout: () => data.active ? activeView() : homeView(), history: historyView, progress: progressView, settings: settingsView };
  view.innerHTML = screens[ui.tab]();
  document.querySelectorAll('nav button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === ui.tab));
  const chart = view.querySelector('.chart');
  if (chart) {
    const ex = exById($('#pick-ex').value), ms = L.metricsFor(ex), m = ms.find(x => x.id === ui.metric) || ms[0];
    wireChart(chart, L.series(data.sessions, ex.id, m), m);
  }
  if (top) scrollTo(0, 0);
}

/* ---------- Sheets ---------- */

function openSheet(title, html, f) {
  form = f;
  sheet.innerHTML = `<div class="sheet-head"><h2>${esc(title)}</h2><button data-act="close-sheet" aria-label="Close">✕</button></div>${html}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const closeSheet = () => { sheet.close(); };
sheet.addEventListener('close', () => { form = null; sheet.innerHTML = ''; });
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });

function pickerSheet() {
  const used = ui.tab === 'workout' ? data.active.entries.map(e => e.exId) : data.templates.find(t => t.id === ui.templateId).exerciseIds;
  const free = data.exercises.filter(e => !used.includes(e.id));
  openSheet('Add exercise', `<button class="btn primary" data-act="new-ex">New exercise</button>
    ${L.GROUPS.map(g => { const xs = free.filter(e => e.group === g); return xs.length ? `<h3>${g}</h3>${xs.map(e => `<button class="row" data-act="pick-ex" data-id="${esc(e.id)}"><b>${esc(e.name)}</b></button>`).join('')}` : ''; }).join('')}`, { type: 'picker' });
}

function exerciseSheet(ex, addAfter) {
  const e = ex || { name: '', group: 'Other', sets: 3, rest: 90, step: 2.5, bodyweight: false };
  const used = ex && (data.sessions.some(s => s.entries.some(x => x.exId === ex.id)) || data.active?.entries.some(x => x.exId === ex.id));
  openSheet(ex ? 'Edit exercise' : 'New exercise', `
    <label class="label" for="e-name">Name</label><input id="e-name" class="text" maxlength="60" value="${esc(e.name)}">
    <label class="label" for="e-group">Muscle group</label><select id="e-group">${L.GROUPS.map(g => `<option ${g === e.group ? 'selected' : ''}>${g}</option>`).join('')}</select>
    ${stepper('e-sets', 'Sets', e.sets, 1, 'numeric')}
    ${stepper('e-rest', 'Rest, seconds', e.rest, 15, 'numeric')}
    <label class="label" for="e-step">Weight step, kg</label><select id="e-step">${[...new Set([0.5, 1, 1.25, 2, 2.5, 5, 10, e.step])].sort((a, b) => a - b).map(n => `<option value="${n}" ${n === e.step ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="e-bw" ${e.bodyweight ? 'checked' : ''}> Bodyweight exercise (log only added weight)</label>
    <button class="btn primary big" data-act="save-ex">Save</button>
    ${ex ? (used ? '<p class="muted">This exercise has logged sets, so it can’t be deleted. You can remove it from a training day instead.</p>' : '<button class="btn danger" data-act="delete-ex">Delete exercise</button>') : ''}`,
    { type: 'exercise', id: ex?.id, addAfter });
}

async function addToCurrent(id) {
  if (ui.tab === 'workout') {
    data.active.entries.push({ exId: id, sets: [] });
    ui.openEx = id;
    await saveKeys('active');
  } else {
    data.templates.find(t => t.id === ui.templateId).exerciseIds.push(id);
    await saveKeys('templates');
  }
}

const sessionOf = sid => sid === 'active' ? data.active : data.sessions.find(s => s.id === sid);
const saveSession = s => s === data.active ? saveKeys('active') : save(db.putSession(s));

/* ---------- Backup ---------- */

async function exportBackup() {
  const now = Date.now();
  const d = new Date(now), stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const file = new File([L.toBackup(data, now)], `gym-backup-${stamp}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) {
      if (e.name !== 'AbortError') toast('Export failed. Please try again.');
      return;
    }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  data.settings.lastBackup = now;
  await saveKeys('settings');
  toast('Backup exported');
  render();
}

$('#import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let next;
  try { next = L.parseBackup(await file.text()); } catch (err) { return alert(`${err.message} Nothing was changed.`); }
  if (!confirm(`Replace everything on this phone (${plural(data.sessions.length, 'workout')}) with this backup (${plural(next.sessions.length, 'workout')})? This can't be undone.`)) return;
  if (!await save(db.replaceAll(next))) return;
  data = next;
  for (const k in drafts) delete drafts[k];
  Object.assign(ui, { openEx: null, sessionId: null, templateId: null, exId: null });
  stopRest();
  toast('Backup restored');
  render(true);
});

/* ---------- Actions: each button has data-act="name" ---------- */

let lastLog = 0;
const actions = {
  tab: b => { Object.assign(ui, { tab: b.dataset.tab, sessionId: null, templateId: null, library: false }); render(true); },
  'rest-add': b => addRest(Number(b.dataset.n)),
  'rest-stop': stopRest,

  start: async b => {
    if (data.active) return;
    const t = data.templates.find(x => x.id === b.dataset.id);
    data.active = { id: uid(), templateId: t.id, name: t.name, start: Date.now(), end: null, entries: t.exerciseIds.map(exId => ({ exId, sets: [] })) };
    ui.openEx = null;
    for (const k in drafts) delete drafts[k];
    render(true);
    await saveKeys('active');
  },
  'toggle-ex': b => {
    ui.openEx = ui.openEx === b.dataset.id ? null : b.dataset.id;
    render();
    if (ui.openEx) view.querySelector('.ex.open').scrollIntoView({ block: 'start' });
  },
  step: b => {
    const input = document.getElementById(b.dataset.for), n = Number(b.dataset.n);
    let v = L.round2((L.parseNum(input.value) || 0) + n);
    const bw = form?.type === 'set' ? form.ex.bodyweight : exById(ui.openEx)?.bodyweight;
    if (input.id === 'f-r' || input.id === 'e-sets') v = Math.max(1, v);
    else if (!(input.id === 'f-w' && bw)) v = Math.max(0, v);
    input.value = L.fmt(v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  },
  rir: b => {
    const n = Number(b.dataset.n);
    if (form) form.rir = n; else drafts[ui.openEx].rir = n;
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  },
  log: async b => {
    if (Date.now() - lastLog < 700) return; // ignore an accidental double tap
    const ex = exById(b.dataset.id), set = readSet(ex, drafts[ex.id].rir);
    if (!set) return;
    lastLog = Date.now();
    const entry = data.active.entries.find(e => e.exId === ex.id);
    entry.sets.push({ ...set, t: Date.now() });
    delete drafts[ex.id];
    startRest(ex.rest, ex.name);
    render();
    if (await saveKeys('active')) toast(`Set ${entry.sets.length} saved`);
  },
  finish: async () => {
    const a = data.active, entries = a.entries.filter(e => e.sets.length);
    if (!entries.length) return toast('Log a set first, or discard the workout');
    const sets = entries.flatMap(e => e.sets);
    if (!confirm(`Finish this workout with ${plural(sets.length, 'set')}?`)) return;
    const done = { ...a, entries, end: Math.max(...sets.map(s => s.t)) };
    if (!await save(db.finishSession(done))) return;
    data.sessions.push(done);
    data.active = null;
    stopRest();
    toast('Workout saved');
    render(true);
  },
  discard: async () => {
    const n = data.active.entries.reduce((k, e) => k + e.sets.length, 0);
    if (n && !confirm(`Discard this workout and its ${plural(n, 'set')}? This can't be undone.`)) return;
    data.active = null;
    stopRest();
    render(true);
    await saveKeys('active');
  },

  'edit-set': b => {
    const { sid, ex: exId, i } = b.dataset, ex = exById(exId);
    const set = sessionOf(sid).entries.find(e => e.exId === exId).sets[i];
    // The logging form behind uses the same field ids, so take it off the page while editing.
    view.querySelectorAll('#f-w, #f-r').forEach(n => n.removeAttribute('id'));
    openSheet(`${ex.name}, set ${Number(i) + 1}`, `${setFields(ex, set)}<button class="btn primary big" data-act="save-set">Save</button><button class="btn danger" data-act="delete-set">Delete set</button>`,
      { type: 'set', sid, ex, i: Number(i), rir: set.rir });
  },
  'save-set': async () => {
    const f = form, v = readSet(f.ex, f.rir);
    if (!v) return;
    const s = sessionOf(f.sid), sets = s.entries.find(e => e.exId === f.ex.id).sets;
    Object.assign(sets[f.i], v);
    if (f.sid === 'active') delete drafts[f.ex.id];
    closeSheet(); render();
    if (await saveSession(s)) toast('Set updated');
  },
  'delete-set': async () => {
    const f = form, s = sessionOf(f.sid), entry = s.entries.find(e => e.exId === f.ex.id);
    if (!confirm('Delete this set?')) return;
    entry.sets.splice(f.i, 1);
    if (f.sid === 'active') delete drafts[f.ex.id];
    else s.entries = s.entries.filter(e => e.sets.length);
    closeSheet();
    if (s !== data.active && !s.entries.length) {
      data.sessions = data.sessions.filter(x => x !== s);
      ui.sessionId = null;
      render(true);
      await save(db.deleteSession(s.id));
    } else { render(); await saveSession(s); }
  },
  'close-sheet': closeSheet,

  'open-session': b => { ui.sessionId = b.dataset.id; render(true); },
  'close-session': () => { ui.sessionId = null; render(true); },
  'delete-session': async () => {
    if (!confirm('Delete this whole workout? This can\'t be undone.')) return;
    const id = ui.sessionId;
    data.sessions = data.sessions.filter(s => s.id !== id);
    ui.sessionId = null;
    render(true);
    await save(db.deleteSession(id));
  },

  metric: b => { ui.metric = b.dataset.id; render(); },

  'open-template': b => { ui.templateId = b.dataset.id; render(true); },
  'close-template': () => { ui.templateId = null; render(true); },
  'new-template': async () => {
    const t = { id: uid(), name: 'New day', exerciseIds: [] };
    data.templates.push(t);
    ui.templateId = t.id;
    render(true);
    await saveKeys('templates');
  },
  'delete-template': async () => {
    if (!confirm('Delete this training day? Past workouts are kept.')) return;
    data.templates = data.templates.filter(t => t.id !== ui.templateId);
    ui.templateId = null;
    render(true);
    await saveKeys('templates');
  },
  move: async b => {
    const ids = data.templates.find(t => t.id === ui.templateId).exerciseIds, i = Number(b.dataset.i), j = i + Number(b.dataset.n);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    render();
    await saveKeys('templates');
  },
  'remove-ex': async b => {
    data.templates.find(t => t.id === ui.templateId).exerciseIds.splice(Number(b.dataset.i), 1);
    render();
    await saveKeys('templates');
  },
  'open-library': () => { ui.library = true; render(true); },
  'close-library': () => { ui.library = false; render(true); },
  'add-ex': pickerSheet,
  'pick-ex': async b => { closeSheet(); const p = addToCurrent(b.dataset.id); render(); await p; },
  'new-ex': () => exerciseSheet(null, form?.type === 'picker'),
  'edit-ex': b => exerciseSheet(exById(b.dataset.id)),
  'save-ex': async () => {
    const name = $('#e-name').value.trim(), sets = L.parseNum($('#e-sets').value), rest = L.parseNum($('#e-rest').value);
    if (!name) return toast('Enter a name');
    if (!Number.isInteger(sets) || sets < 1 || sets > 20) return toast('Sets must be 1 to 20');
    if (!Number.isInteger(rest) || rest < 0 || rest > 3600) return toast('Rest must be 0 to 3600 seconds');
    const v = { name, sets, rest, group: $('#e-group').value, step: Number($('#e-step').value), bodyweight: $('#e-bw').checked };
    const f = form, id = f.id || uid();
    if (f.id) Object.assign(exById(id), v); else data.exercises.push({ id, ...v });
    closeSheet();
    await saveKeys('exercises');
    if (f.addAfter) await addToCurrent(id);
    render();
  },
  'delete-ex': async () => {
    if (!confirm('Delete this exercise from the app?')) return;
    const id = form.id;
    data.exercises = data.exercises.filter(e => e.id !== id);
    data.templates.forEach(t => { t.exerciseIds = t.exerciseIds.filter(x => x !== id); });
    closeSheet(); render();
    await saveKeys('exercises', 'templates');
  },

  export: exportBackup,
  import: () => $('#import-file').click(),
};

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && data) actions[b.dataset.act](b);
});
// Closing a set sheet without saving: put the logging form's fields back.
sheet.addEventListener('close', () => { if (ui.tab === 'workout' && data.active) render(); });

document.addEventListener('input', e => {
  const d = !form && drafts[ui.openEx];
  if (d && e.target.id === 'f-w') d.w = Number.isFinite(L.parseNum(e.target.value)) ? L.parseNum(e.target.value) : null;
  if (d && e.target.id === 'f-r') d.r = Number.isFinite(L.parseNum(e.target.value)) ? L.parseNum(e.target.value) : null;
});
document.addEventListener('focusin', e => { if (e.target.matches('.stepper input')) e.target.select(); });
document.addEventListener('change', async e => {
  if (e.target.id === 'pick-ex') { ui.exId = e.target.value; ui.metric = null; render(); }
  if (e.target.id === 't-name') {
    const t = data.templates.find(x => x.id === ui.templateId);
    t.name = e.target.value.trim() || t.name;
    view.querySelector('h1').textContent = t.name;
    await saveKeys('templates');
  }
});

/* ---------- Start ---------- */

try {
  data = await db.load();
  if (!data) await db.replaceAll(data = L.defaultData());
  initTimer();
  render(true);
  navigator.storage?.persist?.();
} catch (e) {
  console.error(e);
  view.innerHTML = '<p class="empty">The app couldn’t open its storage. Close it fully and open it again. If you’re in a private tab, use a normal one.</p>';
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.error);
