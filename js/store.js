// Almacenamiento local en IndexedDB.
const DBN = 'umbrales', ST = 'sessions';
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DBN, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(ST, { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => {
  const t = db.transaction(ST, mode); const out = fn(t.objectStore(ST));
  t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); }); };
// Si IndexedDB no está disponible (modo restringido), se usa memoria hasta cerrar la página.
const mem = new Map();
const safe = (fn, fb) => async (...a) => { try { return await fn(...a); } catch (e) { return fb(...a); } };
const _save = (s) => tx('readwrite', (st) => st.put(s));
export const saveSession = safe(_save, (s) => { mem.set(s.id, s); });
export const getSession = safe((id) => tx('readonly', (st) => st.get(id)), (id) => mem.get(id));
export const deleteSession = safe((id) => tx('readwrite', (st) => st.delete(id)), (id) => { mem.delete(id); });
export const listSessions = safe(async () => (await tx('readonly', (st) => st.getAll())).sort((a, b) => b.created - a.created), () => [...mem.values()].sort((a, b) => b.created - a.created));
