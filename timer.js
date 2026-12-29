// Rest timer. It stores the moment rest ends rather than counting down, so it is
// still right after the phone was locked or the app was closed.
import { fmtClock } from './logic.js';

const KEY = 'gym-tracker-rest';
let rest = null, audio = null, lock = null, finished = false;
const el = document.getElementById('timer');

function save() {
  try { rest ? localStorage.setItem(KEY, JSON.stringify(rest)) : localStorage.removeItem(KEY); } catch { /* timer still runs */ }
}

function beep() {
  if (audio?.state !== 'running') return;
  [0, 0.3, 0.6].forEach((d, i) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + d;
    o.frequency.value = i === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.25);
  });
}

async function keepAwake() {
  if (!rest || finished || lock || !navigator.wakeLock || document.hidden) return;
  try {
    lock = await navigator.wakeLock.request('screen');
    lock.addEventListener('release', () => { lock = null; });
    if (!rest || finished) lock.release();
  } catch { /* not supported or low battery: fine without */ }
}

function tick() {
  el.hidden = !rest;
  document.body.classList.toggle('resting', !!rest);
  if (!rest) return;
  const ms = rest.endAt - Date.now(), left = Math.max(0, Math.ceil(ms / 1000));
  if (ms <= 0 && !finished) {
    finished = true;
    if (ms > -2000) beep();
    lock?.release();
  }
  el.classList.toggle('done', finished);
  el.querySelector('.clock').textContent = finished ? 'Go!' : fmtClock(left);
  el.querySelector('.what').textContent = finished ? 'Rest is over' : `Rest · ${rest.label}`;
  el.querySelector('.fill').style.width = `${Math.min(100, Math.max(0, ms / rest.total * 100))}%`;
}

// iOS only allows sound that was set up during a tap, so this runs on every "Log set".
function unlockSound() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'ambient'; // don't stop your music
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch { /* visual alert only */ }
}

export function startRest(seconds, label) {
  unlockSound();
  rest = seconds > 0 ? { endAt: Date.now() + seconds * 1000, total: seconds * 1000, label } : null;
  finished = false;
  save(); tick(); keepAwake();
}

export function addRest(seconds) {
  if (!rest) return;
  unlockSound();
  rest.endAt = Math.max(finished ? Date.now() : rest.endAt, Date.now()) + seconds * 1000;
  rest.total = Math.max(rest.total, rest.endAt - Date.now());
  finished = false;
  save(); tick(); keepAwake();
}

export function stopRest() {
  rest = null;
  lock?.release();
  save(); tick();
}

export function initTimer() {
  try { rest = JSON.parse(localStorage.getItem(KEY)); } catch { rest = null; }
  if (rest && Date.now() - rest.endAt > 10 * 60000) rest = null;
  setInterval(tick, 200);
  document.addEventListener('visibilitychange', () => { tick(); keepAwake(); });
  tick(); keepAwake();
}
