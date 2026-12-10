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
export const saveSession = (s) => tx('readwrite', (st) => st.put(s));
export const getSession = (id) => tx('readonly', (st) => st.get(id));
export const deleteSession = (id) => tx('readwrite', (st) => st.delete(id));
export const listSessions = async () => (await tx('readonly', (st) => st.getAll())).sort((a, b) => b.created - a.created);
