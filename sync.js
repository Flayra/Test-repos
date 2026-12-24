/* Copies saved shows to a branch of the GitHub repo, one file per show, and brings back what other devices saved.
   Reading needs no key. Writing needs a GitHub key limited to this repo, kept in this browser only. */
const Sync = (() => {
  const REPO = 'Flayra/Test-repos', BRANCH = 'collections', api = `https://api.github.com/repos/${REPO}`;
  // Never keep a key on an address shared with other people's pages, such as the preview service.
  const allowed = location.hostname === REPO.split('/')[0].toLowerCase() + '.github.io' || location.hostname === 'localhost';
  const getKey = () => { try { return (allowed && localStorage.getItem('github-key')) || ''; } catch { return ''; } };
  const setKey = k => (k ? localStorage.setItem('github-key', k) : localStorage.removeItem('github-key'));

  class Refused extends Error { constructor(status, message) { super(message); this.status = status; } }
  async function call(path, { method = 'GET', body, raw } = {}) {
    const key = getKey(), headers = { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    // GitHub refuses an address that ends in a slash, so the bare repo is just ''
    const r = await fetch(api + (path && '/' + path), { method, headers, cache: 'no-store', body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    if (!r.ok) {
      const said = await r.json().then(j => j.message, () => '');
      throw new Refused(r.status, `GitHub answered ${r.status}${said ? `, “${said}”` : ''}, to ${method} ${path.split('?')[0] || 'repo'}`);
    }
    return r.json();
  }
  const orMissing = p => p.catch(e => { if (e.status === 404) return null; throw e; });
  const base64 = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b); };
  const file = id => `contents/shows/${id}.json`;

  async function ensureBranch() {
    if (await orMissing(call('git/ref/heads/' + BRANCH))) return;
    const { default_branch } = await call('');
    const { object } = await call('git/ref/heads/' + default_branch);
    await call('git/refs', { method: 'POST', body: { ref: 'refs/heads/' + BRANCH, sha: object.sha } });
  }

  async function pass(isOpen) {
    const list = await orMissing(call(`contents/shows?ref=${BRANCH}`));
    const remote = new Map((list || []).filter(f => /^[a-z0-9]{4,40}\.json$/.test(f.name)).map(f => [f.name.slice(0, -5), f.sha]));
    const notes = new Map((await Store.notes()).map(n => [n.id, n]));

    for (const [id, sha] of remote) {
      const n = notes.get(id);
      if (n?.sha === sha || isOpen(id)) continue;
      const show = await call(`${file(id)}?ref=${BRANCH}`, { raw: true });
      const mine = await Store.get(id);
      if (show?.id !== id || (mine && !n?.dirty && !n?.gone && mine.changed > show.changed)) continue;
      if (id === 'favorites' && mine && n?.dirty && !n.gone) { // hearts from both devices belong together
        const has = new Set(show.hung.map(w => w.sizes[0][1]));
        await Store.receive(show, sha);
        await Store.put({ ...show, hung: [...show.hung, ...mine.hung.filter(w => !has.has(w.sizes[0][1]))] });
        continue;
      }
      // Changed here and elsewhere: keep both, unless they differ only in where they hang.
      // (Mediums don't count either: each device can look those up for itself.)
      const gist = s => JSON.stringify([s.title, s.artist, s.hung, s.storage, s.cover || ''], (k, v) => (k === 'medium' ? undefined : v));
      if (mine && n?.dirty && !n.gone && gist(mine) !== gist(show) && !isOpen(id)) await Store.put({ ...mine, id: Store.newId(), title: mine.title + ' (from this device)' });
      if (!isOpen(id)) await Store.receive(show, sha);
    }
    if (list) for (const n of notes.values()) { // deleted on another device
      if (n.sha && !remote.has(n.id) && !n.dirty && !n.gone && !isOpen(n.id) && Date.now() - n.at > 120000) await Store.forget(n.id);
    }
    if (!getKey()) return;

    let ready = !!list;
    for (const n of await Store.notes()) {
      if (n.gone) {
        if (remote.get(n.id) && remote.get(n.id) === n.sha) await orMissing(call(file(n.id), { method: 'DELETE', body: { message: 'Remove a show', sha: n.sha, branch: BRANCH } }));
        await Store.forget(n.id);
      } else if (n.dirty) {
        const show = await Store.get(n.id);
        if (!show) continue;
        if (!ready) { await ensureBranch(); ready = true; }
        const { content } = await call(file(n.id), { method: 'PUT', body: {
          message: `Save ${show.title}`, content: base64(JSON.stringify(show)), branch: BRANCH, ...(remote.has(n.id) && n.sha ? { sha: n.sha } : {}),
        } });
        await Store.sent(n.id, content.sha, n.rev);
      }
    }
  }

  let state = '', why = '', listen = () => {}, isOpen = () => false, running = null, again = false, timer;
  const tell = s => { state = s; listen(s); };
  function now() {
    clearTimeout(timer);
    if (running) { again = true; return running; }
    return (running = (async () => {
      why = ''; tell('busy');
      try {
        do { again = false; await pass(isOpen); } while (again);
        tell('done');
      } catch (e) {
        console.warn(e); why = e.message;
        tell(e.status === 401 ? 'key' : (e.status === 403 || e.status === 404) && getKey() ? 'denied' : 'later');
        if (e.status === 409 || e.status === 422) soon(4000);
      } finally { running = null; }
    })());
  }
  const soon = (ms = 1500) => { clearTimeout(timer); timer = setTimeout(now, ms); };
  addEventListener('online', () => soon());
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer && getKey()) now(); });
  return { allowed, getKey, setKey, now, soon, get state() { return state; }, get why() { return why; }, start(open, on) { isOpen = open; listen = on; now(); },
    keyPage: `https://github.com/settings/personal-access-tokens/new?name=Solo+show&description=Saves+my+collections&target_name=${REPO.split('/')[0]}&contents=write`, repo: REPO };
})();
