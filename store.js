/* Saved shows. Each is a full copy of its works and their order, so opening one never searches again. */
const Store = (() => {
  let db;
  const open = () => (db ??= new Promise((ok, no) => {
    const r = indexedDB.open('solo-show', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('shows', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => { db = null; no(r.error); };
  }));
  const run = async (mode, f) => {
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction('shows', mode), r = f(t.objectStore('shows'));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  const text = v => (typeof v === 'string' ? v.slice(0, 1000) : '');
  const https = u => typeof u === 'string' && u.startsWith('https://');
  const cleanWork = w => ({
    title: text(w.title) || 'Untitled', artist: text(w.artist), date: text(w.date), year: Number.isFinite(w.year) ? w.year : null,
    ar: w.ar, sizes: w.sizes.map(([s, u]) => [s, u]), thumb: https(w.thumb) ? w.thumb : w.sizes[0][1],
  });
  const cleanAbout = a => (Array.isArray(a?.text) ? { text: a.text.slice(0, 2).map(text), page: https(a.page) ? a.page : '' } : null);
  const sound = w => w && w.ar > 0 && Number.isFinite(w.ar) && Array.isArray(w.sizes) && w.sizes.length > 0
    && w.sizes.every(s => Array.isArray(s) && s[0] > 0 && https(s[1]));
  const clean = s => ({
    id: String(s.id), title: text(s.title) || 'Untitled show', artist: { name: text(s.artist?.name), born: +s.artist?.born || null, died: +s.artist?.died || null, about: cleanAbout(s.artist?.about) },
    saved: +s.saved || Date.now(), hung: s.hung.filter(sound).map(cleanWork), storage: s.storage.filter(sound).map(cleanWork),
  });
  const valid = s => s && /^[a-z0-9]{4,40}$/.test(s.id) && Array.isArray(s.hung) && Array.isArray(s.storage);
  let last = 0;
  return {
    newId: () => (last = Math.max(Date.now(), last + 1)).toString(36) + Math.random().toString(36).slice(2, 6),
    list: async () => (await run('readonly', s => s.getAll())).sort((a, b) => a.saved - b.saved),
    get: id => run('readonly', s => s.get(id)),
    put: show => { navigator.storage?.persist?.().catch(() => {}); const copy = clean(show); return run('readwrite', s => s.put(copy)); },
    remove: id => run('readwrite', s => s.delete(id)),
    // A backup adds shows; one that is already here stays as it is.
    restore: async raw => {
      const data = JSON.parse(raw), have = new Set((await Store.list()).map(s => s.id));
      if (!Array.isArray(data?.shows)) throw new Error('not a backup');
      const fresh = data.shows.filter(valid).filter(s => !have.has(s.id)).map(clean);
      await run('readwrite', s => { fresh.forEach(x => s.put(x)); });
      return fresh.length;
    },
  };
})();
