/* Browser storage: IndexedDB (one "docs" store), with a localStorage fallback
   for browsers/private modes where IndexedDB is unavailable. */
window.Store = (() => {
  const CFG = window.SOLWYN_CONFIG;
  let dbPromise = null;
  let useLocal = false;
  const LS_PREFIX = CFG.dbName + ':';

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(CFG.dbName, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('docs');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      } catch (err) { reject(err); }
    }).catch(err => {
      console.warn('IndexedDB unavailable, using localStorage', err);
      useLocal = true;
      return null;
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction('docs', mode);
      const result = fn(t.objectStore('docs'));
      t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage write was aborted.'));
    }));
  }

  async function get(key) {
    await open();
    if (useLocal) {
      const raw = localStorage.getItem(LS_PREFIX + key);
      return raw ? JSON.parse(raw) : undefined;
    }
    return tx('readonly', s => s.get(key));
  }

  async function set(key, value) {
    await open();
    if (useLocal) { localStorage.setItem(LS_PREFIX + key, JSON.stringify(value)); return; }
    return tx('readwrite', s => { s.put(value, key); });
  }

  async function setMany(obj) {
    await open();
    if (useLocal) { for (const [k, v] of Object.entries(obj)) localStorage.setItem(LS_PREFIX + k, JSON.stringify(v)); return; }
    return tx('readwrite', s => { for (const [k, v] of Object.entries(obj)) s.put(v, k); });
  }

  /** Every saved key that starts with prefix. */
  async function keys(prefix = '') {
    await open();
    if (useLocal) return Object.keys(localStorage).filter(k => k.startsWith(LS_PREFIX + prefix)).map(k => k.slice(LS_PREFIX.length));
    const all = await tx('readonly', s => s.getAllKeys());
    return (all || []).map(String).filter(k => k.startsWith(prefix));
  }

  async function clear() {
    await open();
    if (useLocal) {
      Object.keys(localStorage).filter(k => k.startsWith(LS_PREFIX)).forEach(k => localStorage.removeItem(k));
      return;
    }
    return tx('readwrite', s => { s.clear(); });
  }

  return { get, set, setMany, keys, clear };
})();
