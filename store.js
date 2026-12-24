/* Saved shows. Each is a full copy of its works and their order, so opening one never searches again. */
const Store = (() => {
  let db;
  const open = () => (db ??= new Promise((ok, no) => {
    const r = indexedDB.open('solo-show', 2);
    r.onupgradeneeded = e => {
      if (e.oldVersion < 1) r.result.createObjectStore('shows', { keyPath: 'id' });
      // What the server has: {id, sha, dirty, gone, rev, at}. A show without a note hasn't been sent yet.
      if (e.oldVersion < 2) r.result.createObjectStore('notes', { keyPath: 'id' });
    };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null; }; ok(r.result); };
    r.onerror = () => { db = null; no(r.error); };
  }));
  // f gets both stores; whatever it does succeeds or fails as one.
  const run = async (mode, f) => {
    const d = await open();
    return new Promise((ok, no) => {
      const t = d.transaction(['shows', 'notes'], mode), r = f(t.objectStore('shows'), t.objectStore('notes'));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  const note = (n, id, change) => { const g = n.get(id); g.onsuccess = () => n.put({ id, sha: null, rev: 0, at: 0, ...g.result, ...change(g.result || { rev: 0 }) }); };
  const edited = o => ({ dirty: true, gone: false, rev: (o.rev || 0) + 1 });
  const text = v => (typeof v === 'string' ? v.slice(0, 1000) : '');
  const https = u => typeof u === 'string' && u.startsWith('https://');
  const cleanWork = w => ({
    title: text(w.title) || 'Untitled', artist: text(w.artist), date: text(w.date), year: Number.isFinite(w.year) ? w.year : null,
    ...(typeof w.medium === 'string' ? { medium: text(w.medium) } : {}), // absent until someone has looked
    ar: w.ar, sizes: w.sizes.map(([s, u]) => [s, u]), thumb: https(w.thumb) ? w.thumb : w.sizes[0][1],
  });
  const cleanAbout = a => (Array.isArray(a?.text) ? { text: a.text.slice(0, 2).map(text), page: https(a.page) ? a.page : '' } : null);
  const sound = w => w && w.ar > 0 && Number.isFinite(w.ar) && Array.isArray(w.sizes) && w.sizes.length > 0
    && w.sizes.every(s => Array.isArray(s) && s[0] > 0 && https(s[1]));
  const clean = s => ({
    id: String(s.id), title: text(s.title) || 'Untitled show', artist: { name: text(s.artist?.name), born: +s.artist?.born || null, died: +s.artist?.died || null, about: cleanAbout(s.artist?.about) },
    saved: +s.saved || Date.now(), changed: +s.changed || 0, place: Number.isFinite(s.place) ? s.place : +s.saved || Date.now(), hung: s.hung.filter(sound).map(cleanWork), storage: s.storage.filter(sound).map(cleanWork),
    cover: https(s.cover) ? s.cover : '', // the address of the work that stands for the show; none means the first
  });
  const valid = s => s && /^[a-z0-9]{4,40}$/.test(s.id) && Array.isArray(s.hung) && Array.isArray(s.storage);
  let last = 0;
  return {
    newId: () => (last = Math.max(Date.now(), last + 1)).toString(36) + Math.random().toString(36).slice(2, 6),
    list: async () => (await run('readonly', s => s.getAll())).map(s => ({ ...s, place: s.place ?? s.saved })).sort((a, b) => a.place - b.place || a.saved - b.saved),
    get: id => run('readonly', s => s.get(id)),
    put: show => { navigator.storage?.persist?.().catch(() => {}); const copy = { ...clean(show), changed: Date.now() }; return run('readwrite', (s, n) => { s.put(copy); note(n, copy.id, edited); }); },
    remove: id => run('readwrite', (s, n) => { s.delete(id); note(n, id, () => ({ gone: true, dirty: false })); }),
    // For Sync
    notes: async () => {
      const known = await run('readonly', (s, n) => n.getAll()), ids = await run('readonly', s => s.getAllKeys());
      return [...known, ...ids.filter(id => !known.some(k => k.id === id)).map(id => ({ id, sha: null, dirty: true, rev: 0, at: 0 }))];
    },
    receive: (show, sha) => { if (!valid(show)) throw new Error('damaged show'); const copy = clean(show); return run('readwrite', (s, n) => { s.put(copy); n.put({ id: copy.id, sha, dirty: false, gone: false, rev: 0, at: 0 }); }); },
    sent: (id, sha, rev) => run('readwrite', (s, n) => note(n, id, o => ({ sha, at: Date.now(), dirty: (o.rev || 0) !== rev }))),
    forget: id => run('readwrite', (s, n) => { s.delete(id); n.delete(id); }),
    // A backup adds shows; one that is already here stays as it is.
    restore: async raw => {
      const data = JSON.parse(raw), have = new Set((await Store.list()).map(s => s.id));
      if (!Array.isArray(data?.shows)) throw new Error('not a backup');
      const fresh = data.shows.filter(valid).filter(s => !have.has(s.id)).map(clean);
      await run('readwrite', (s, n) => { fresh.forEach(x => { s.put(x); note(n, x.id, edited); }); });
      return fresh.length;
    },
  };
})();
