// Storage on the phone (IndexedDB). "kv" holds single items; "sessions" one record per finished workout.

let opening = null;

function open() {
  return opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('gym-tracker', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('kv');
      req.result.createObjectStore('sessions', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      req.result.onclose = () => { opening = null; };
      resolve(req.result);
    };
    req.onerror = () => { opening = null; reject(req.error); };
  });
}

// Everything done inside one call is saved completely or not at all.
async function tx(mode, work) {
  const attempt = async () => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(['kv', 'sessions'], mode);
      const result = work(t.objectStore('kv'), t.objectStore('sessions'));
      t.oncomplete = () => resolve(result);
      t.onabort = t.onerror = () => reject(t.error || new Error('Storage failed'));
    });
  };
  try {
    return await attempt();
  } catch (e) {
    if (e?.name === 'QuotaExceededError') throw e;
    opening = null; // iOS can drop the connection while the app sleeps: reconnect once
    return attempt();
  }
}

const KEYS = ['exercises', 'templates', 'active', 'settings'];

export async function load() {
  const r = await tx('readonly', (kv, sessions) => ({
    ...Object.fromEntries(KEYS.map(k => [k, kv.get(k)])), sessions: sessions.getAll(),
  }));
  return r.exercises.result ? Object.fromEntries(Object.entries(r).map(([k, q]) => [k, q.result])) : null;
}

export const put = values => tx('readwrite', kv => {
  for (const [k, v] of Object.entries(values)) kv.put(v, k);
});
export const putSession = s => tx('readwrite', (_, sessions) => { sessions.put(s); });
export const deleteSession = id => tx('readwrite', (_, sessions) => { sessions.delete(id); });
export const finishSession = s => tx('readwrite', (kv, sessions) => { sessions.put(s); kv.put(null, 'active'); });
export const replaceAll = data => tx('readwrite', (kv, sessions) => {
  for (const k of KEYS) kv.put(data[k], k);
  sessions.clear();
  for (const s of data.sessions) sessions.put(s);
});
