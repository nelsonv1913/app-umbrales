// Almacenamiento local (IndexedDB) de pruebas y atletas, con respaldo en memoria si no está disponible.
const open = () => new Promise((res, rej) => {
  const r = indexedDB.open('umbrales', 2);
  r.onupgradeneeded = () => { const db = r.result; for (const n of ['sessions', 'athletes']) if (!db.objectStoreNames.contains(n)) db.createObjectStore(n, { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (store, mode, fn) => { const db = await open(); return new Promise((res, rej) => {
  const t = db.transaction(store, mode); const out = fn(t.objectStore(store));
  t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); }); };
function table(name) {
  const mem = new Map();
  const safe = (f, fb) => async (...a) => { try { return await f(...a); } catch (e) { return fb(...a); } };
  return {
    save: safe((o) => tx(name, 'readwrite', (s) => s.put(o)), (o) => { mem.set(o.id, o); }),
    get: safe((id) => tx(name, 'readonly', (s) => s.get(id)), (id) => mem.get(id)),
    del: safe((id) => tx(name, 'readwrite', (s) => s.delete(id)), (id) => { mem.delete(id); }),
    all: safe(() => tx(name, 'readonly', (s) => s.getAll()), () => [...mem.values()]),
  };
}
export const sessions = table('sessions');
export const athletes = table('athletes');
