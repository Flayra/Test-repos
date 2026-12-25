{
  const $ = s => document.querySelector(s), root = document.documentElement;
  const entrance = $('#entrance'), ask = $('#ask'), nameBox = $('#name'), status = $('#status'), walk = $('#walk'), collections = $('#collections');
  const viewing = $('#viewing'), stage = $('#stage'), frame = $('#frame');
  let picture = $('#picture');
  const ROOM = 60, calm = matchMedia('(prefers-reduced-motion:reduce)');
  const icons = {
    heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5C5 15.6 2.8 12.3 2.8 8.9 2.8 6 5 4 7.5 4c1.9 0 3.5 1 4.5 2.8C13 5 14.6 4 16.5 4 19 4 21.2 6 21.2 8.9c0 3.4-2.2 6.7-9.2 11.6Z"/></svg>',
    face: '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="wire" d="M6 9l6-6 6 6"/><path d="M3.5 9h17v11.5h-17Z"/><path class="inner" d="M7 12.5h10V17H7Z"/></svg>',
  };
  Object.assign(icons, Object.fromEntries(Object.entries({
    lights: '<circle cx="12" cy="12" r="8"/><path class="fill" d="M12 4a8 8 0 0 1 0 16Z"/>',
    full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    back: '<path d="M5 5l14 14M19 5 5 19"/>',
    get: '<path d="M12 4v11.5M7 11l5 5 5-5M4.5 20h15"/>',
  }).map(([k, p]) => [k, `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`])));
  document.querySelectorAll('[data-icon]').forEach(b => (b.innerHTML = icons[b.dataset.icon]));
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });

  // `saved` is the open saved show {id, title, …} or null while looking at a fresh search.
  let visit = 0, pool = [], artist = null, room = 0, hung = [], here = -1, saved = null, storage = [];

  /* ---------- lights, full screen, stillness ---------- */
  const setLights = v => {
    root.dataset.room = v;
    try { localStorage.setItem('room', v); } catch {}
    const b = $('[data-do=lights]'); b.title = v === 'dark' ? 'White room' : 'Black room'; b.setAttribute('aria-label', b.title);
  };
  let lamp; try { lamp = localStorage.getItem('room'); } catch {}
  setLights(lamp === 'light' ? 'light' : 'dark');
  const act = {
    lights: () => setLights(root.dataset.room === 'dark' ? 'light' : 'dark'),
    full: () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.())?.catch(() => {}),
    leave: () => { location.hash = saved ? 'collections' : ''; }, // out of a saved show, back among the others
    collections: () => { location.hash = 'collections'; },
    back: () => walkAway(),
    save: () => keep(),
    arrange: () => openArrange(),
    cover: () => { setCover(hung[seen]); keep(); },
    heart: () => heart(hung[seen]),
    get: () => download(hung[seen]),
  };
  if (!root.requestFullscreen) document.querySelectorAll('[data-do=full]').forEach(b => b.remove());
  document.addEventListener('click', e => act[e.target.closest('[data-do]')?.dataset.do]?.());

  let stillTimer;
  const stir = () => {
    root.classList.remove('still');
    clearTimeout(stillTimer);
    if (walk.hidden) return;
    stillTimer = setTimeout(() => root.classList.add('still'), 2500);
  };
  // A finger on the wall is walking, so only a tap brings the controls back; a mouse does it by moving.
  ['pointermove', 'pointerdown'].forEach(t => addEventListener(t, e => { if (e.pointerType !== 'touch') stir(); }));
  walk.addEventListener('click', e => { if (!e.target.closest('button')) stir(); });
  // Focus outlines are for the keyboard
  addEventListener('pointerdown', () => root.classList.add('by-hand'), true);
  addEventListener('keydown', () => { root.classList.remove('by-hand'); stir(); }, true);

  /* ---------- entrance ---------- */
  ask.addEventListener('submit', e => {
    e.preventDefault();
    const n = nameBox.value.trim();
    if (!n) return;
    const h = '#' + encodeURIComponent(n);
    if (location.hash === h) enter(); else location.hash = h;
  });
  addEventListener('hashchange', enter);

  // Copyright usually lasts 70 years after the artist's death.
  const inCopyright = ({ born, died }) => { const now = new Date().getFullYear(); return died ? died + 70 >= now : born > now - 100; };

  // Say what really happened: [message, a link or button that helps]
  function whyEmpty({ failed, artist: a }) {
    if (failed) {
      const again = el('button', '', 'Try again');
      again.type = 'button'; again.onclick = enter;
      return [navigator.onLine ? 'The art collections aren’t answering.' : 'You’re offline.', again];
    }
    if (!a.none) return ['No artist found by that name. Check the spelling, or they may not be in the open collections.'];
    let link = null;
    if (a.page?.startsWith('https://en.wikipedia.org/wiki/')) {
      link = el('a', '', 'Read about them');
      link.href = a.page; link.target = '_blank'; link.rel = 'noopener';
    }
    return [inCopyright(a) ? `${a.name}’s work is still in copyright, so there are no free pictures to show.` : `No free pictures of ${a.name}’s work yet.`, link];
  }

  const toArtist = n => { const l = el('a', '', n); l.href = '#' + encodeURIComponent(n); return l; };
  // Other galleries to walk, when this one is bare
  async function suggest(box, a, mine) {
    const names = await Sources.alike(a);
    if (mine !== visit || !names.length) return;
    box.replaceChildren(el('span', '', 'Try next'), ...names.map(toArtist));
  }

  // A few artists on the wall at each visit, dealt from a shuffled deck so nobody comes round
  // again until everyone has been up. Artists you already have a show of are passed over.
  const tonight = $('#tonight');
  async function deal() {
    const mine = visit, KEY = 'deck';
    const have = new Set((await Store.list().catch(() => [])).map(s => s.artist.name));
    if (mine !== visit) return;
    let deck = [];
    try { deck = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
    deck = Array.isArray(deck) ? deck.filter(n => Sources.everyone.includes(n)) : [];
    const up = [];
    for (let left = Sources.everyone.length * 2; up.length < 5 && left; left--) {
      if (!deck.length) {
        deck = [...Sources.everyone];
        for (let i = deck.length - 1; i; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
      }
      const n = deck.pop();
      if (!have.has(n) && !up.includes(n)) up.push(n);
    }
    try { localStorage.setItem(KEY, JSON.stringify(deck)); } catch {}
    tonight.replaceChildren(...up.map(toArtist));
    tonight.hidden = !up.length;
  }
  nameBox.addEventListener('input', () => tonight.classList.toggle('typing', !!nameBox.value.trim()));

  function showEntrance(message, extra) {
    walk.hidden = true; walk.replaceChildren(); hung = []; saved = null;
    entrance.hidden = false; collections.hidden = true;
    controls();
    $('#alike').replaceChildren();
    tonight.hidden = true; tonight.classList.remove('typing');
    if (!message) deal();
    status.replaceChildren(message || '', ...(extra ? [' ', extra] : []));
    document.title = 'Solo show';
    stir();
  }

  /* ---------- picking up where you left off ---------- */
  // Phones close pages they can't see, and some then reopen them at the front door. So on the way out the page
  // notes where you were: in this tab, and for the next tab opened without an address within half a day.
  const PLACE = 'place', HALF_DAY = 12 * 36e5;
  let resume = null, entered = false;
  function notePlace() {
    if (resume) return; // still on the way back to the last one
    const p = { hash: location.hash, when: Date.now() };
    if (!collections.hidden) p.top = collections.scrollTop;
    if (!walk.hidden && hung.length) {
      const i = viewing.open ? seen : here;
      Object.assign(p, { work: hung[i] && face(hung[i]), end: i < 0 && walk.scrollLeft > innerWidth, framed: viewing.open, arranging: arrange.open && !!saved, top: arrange.scrollTop });
      // A fresh search is kept whole, so coming back never searches again
      if (!saved) p.search = { artist, pool: pool.map(bare), room, partial };
    }
    for (const box of ['sessionStorage', 'localStorage']) {
      try { window[box].setItem(PLACE, JSON.stringify(p)); }
      catch { try { window[box].setItem(PLACE, JSON.stringify({ ...p, search: undefined })); } catch {} }
    }
  }
  function recall() {
    const read = box => { try { return JSON.parse(window[box].getItem(PLACE)); } catch { return null; } };
    const fresh = p => p && Date.now() - p.when < HALF_DAY;
    const tab = read('sessionStorage'), last = read('localStorage');
    if (!location.hash && fresh(tab || last)) history.replaceState(null, '', (tab || last).hash || location.pathname);
    resume = [tab, last].find(p => fresh(p) && p.hash && p.hash === location.hash) || null;
  }
  function standAgain() { // stand where you stood
    const p = resume; resume = null;
    if (!p) return;
    const i = p.work ? hung.findIndex(w => face(w) === p.work) : -1;
    if (i >= 0) { walk.scrollLeft = goal = spot(hung[i]); look(); }
    else if (p.end) walk.scrollLeft = goal = limit();
    if (i >= 0 && p.framed) view(i);
    if (p.arranging) { openArrange(); arrange.scrollTop = p.top; }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) notePlace(); });
  addEventListener('pagehide', notePlace);

  async function enter() {
    const mine = ++visit;
    if (entered) resume = null;
    entered = true;
    let wanted = location.hash.slice(1);
    try { wanted = decodeURIComponent(wanted); } catch {}
    if (viewing.open) viewing.close();
    if (arrange.open) arrange.close();
    if (wanted === 'collections') return showCollections(mine);
    if (wanted.startsWith('show=')) return openSaved(wanted.slice(5), mine);
    if (resume?.search?.pool?.length) {
      ({ artist, pool, partial } = resume.search);
      saved = null; nameBox.value = wanted;
      entrance.hidden = collections.hidden = true; walk.hidden = false;
      controls(); document.title = artist.name;
      hang(resume.search.room); stir(); standAgain();
      if (!artist.about) Sources.about(artist).then(a => addAbout(a, mine)).catch(e => console.warn(e));
      if (pool.length < 12 && !partial) suggest(walk.querySelector('.end'), artist, mine);
      return;
    }
    showEntrance(wanted ? 'Hanging the pictures…' : '');
    nameBox.value = wanted;
    if (!wanted) return nameBox.focus();
    let show = await Sources.show(wanted);
    if (mine === visit && show.failed && !show.works.length && navigator.onLine) { // often only a moment's trouble
      status.textContent = 'The collections are busy. Trying again…';
      await new Promise(ok => setTimeout(ok, 4000));
      if (mine === visit) show = await Sources.show(wanted);
    }
    if (mine !== visit) return;
    if (!show.works.length) {
      resume = null;
      showEntrance(...whyEmpty(show));
      if (show.artist.none) suggest($('#alike'), show.artist, mine);
      return nameBox.focus();
    }
    ({ artist, works: pool } = show); partial = show.failed;
    delete artist.none;
    nameBox.blur();
    entrance.hidden = true; walk.hidden = false;
    controls();
    document.title = artist.name;
    hang(0);
    stir(); standAgain();
    show.words?.then(a => addAbout(a, mine));
    if (pool.length < 12 && !partial) suggest(walk.querySelector('.end'), artist, mine);
    show.late.then(more => { if (mine === visit && !saved && more.length) { pool.push(...more); drawEnd(); } });
  }

  /* ---------- the walk ---------- */
  const label = (box, w) => box.replaceChildren(el('b', '', w.title), el('span', '', [w.artist, w.date].filter(Boolean).join(', ')), ...(w.medium ? [el('span', '', w.medium)] : []));
  const fit = (ar, W, H) => { const h = Math.min(H, W / ar); return [h * ar, h]; };
  const narrow = () => innerWidth <= 700 || innerHeight > innerWidth;
  const srcset = w => w.sizes.map(([s, u]) => `${u.replace(/,/g, '%2C').replace(/ /g, '%20')} ${s}w`).join(', ');

  const near = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    near.unobserve(e.target);
    const img = e.target.querySelector('img'), w = e.target.work;
    img.onload = () => img.classList.add('in');
    const spare = w.sizes.map(s => s[1]).reverse();
    img.onerror = () => {
      if (spare.length) { img.removeAttribute('srcset'); img.src = spare.shift(); return; }
      // A saved show keeps its place for a picture that's unreachable; a fresh search closes the gap.
      if (saved) return e.target.firstChild.classList.add('missing');
      const i = hung.indexOf(w);
      if (i < 0) return;
      const before = e.target.offsetLeft < walk.scrollLeft, gone = e.target.offsetWidth;
      hung.splice(i, 1); e.target.remove();
      if (before) { walk.scrollLeft -= gone; goal = walk.scrollLeft; }
      here = -1; look();
    };
    img.srcset = srcset(w);
  }), { root: walk, rootMargin: '0px 200% 0px 200%' });

  const byYear = (a, b) => (a.year ?? 9999) - (b.year ?? 9999);

  // The sides the phone keeps for its camera and clock, in pixels
  const sides = () => { const c = getComputedStyle(viewing); return [parseFloat(c.scrollPaddingLeft) || 0, parseFloat(c.scrollPaddingRight) || 0]; };
  function size() {
    const [L, R] = sides(), fw = Math.round(Math.max(6, Math.min(innerWidth, innerHeight) * .013));
    walk.style.setProperty('--fw', fw + 'px');
    for (const w of hung) {
      const [x, y] = narrow() ? fit(w.ar, (innerWidth - L - R) * .92 - 2 * fw, innerHeight * .62 - 2 * fw)
        : fit(w.ar, innerWidth * .68 - 2 * fw, Math.min(innerHeight * .74, innerHeight * .91 - 116) - 2 * fw); // clear of the controls
      w.node.firstChild.style.cssText = `width:${x}px;height:${y}px`;
      w.node.querySelector('img').sizes = Math.round(x) + 'px';
    }
  }

  function hang(n) {
    room = n;
    near.disconnect();
    // A room holds the best-known works not yet seen, hung in the order they were made.
    // A saved show has one room, hung exactly as it was left.
    if (!saved) hung = pool.slice(n * ROOM, (n + 1) * ROOM).sort(byYear);
    const intro = el('header', 'intro');
    intro.append(el('h1', '', saved ? saved.title : artist.name));
    const life = artist.born && artist.died ? `${artist.born}–${artist.died}` : artist.born ? `Born ${artist.born}` : '';
    const line = [saved && saved.title !== artist.name ? artist.name : '', life, n ? `Room ${n + 1}` : ''].filter(Boolean).join(', ');
    if (line) intro.append(el('p', 'life', line));
    const note = scarce();
    if (note) intro.append(el('p', 'life scarce', note));
    if (!n) drawAbout(intro);
    const nodes = hung.map(w => {
      const node = el('article', 'work'), hook = el('button', 'hang'), img = el('img'), text = el('div', 'label');
      hook.setAttribute('aria-label', `View ${w.title} framed`);
      img.alt = w.title; img.draggable = false;
      hook.append(img); hook.onclick = () => view(hung.indexOf(w));
      hook.onfocus = () => { if (hook.matches(':focus-visible')) goTo(hung.indexOf(w)); };
      label(text, w);
      node.append(hook, text);
      node.work = w; w.node = node;
      return node;
    });
    walk.replaceChildren(intro, ...nodes, el('footer', 'end'));
    drawCover();
    drawEnd(); size();
    walk.scrollLeft = goal = 0; here = -1; moving = false;
    nodes.forEach(x => near.observe(x));
    walk.focus({ preventScroll: true });
    look();
  }

  // Why a room is bare. Not in a saved show: there, a short wall is the visitor's choice.
  let partial = false;
  function scarce() {
    if (saved) return '';
    if (partial) return 'Some collections aren’t answering, so pictures may be missing.';
    return pool.length < 12 && inCopyright(artist) ? 'Most of this work is still in copyright, so few pictures can be shown.' : '';
  }

  function drawAbout(intro) {
    const { text, page } = artist.about || {};
    if (!text?.length) return;
    const box = el('div', 'about'), from = el('a', '', 'From Wikipedia');
    from.href = page; from.target = '_blank'; from.rel = 'noopener';
    box.append(...text.map(t => el('p', '', t)), from);
    intro.append(box);
  }
  function addAbout(about, mine) {
    if (mine !== visit || !about) return;
    artist.about = about;
    if (saved) keep();
    const intro = walk.querySelector('.intro');
    if (!intro || room || !about.text.length || intro.querySelector('.about')) return;
    const was = intro.offsetWidth, x = walk.scrollLeft;
    drawAbout(intro);
    const grew = intro.offsetWidth - was; // don't move the picture someone is already looking at
    if (x > was / 2 && grew) { walk.scrollLeft = x + grew; at += grew; goal += grew; }
  }

  function drawEnd() {
    const end = walk.querySelector('.end');
    if (!end) return;
    end.replaceChildren();
    if (!saved && pool.length > (room + 1) * ROOM) {
      const b = el('button', '', 'Next room'); b.onclick = () => hang(room + 1); end.append(b);
    }
  }

  let goal = 0, moving = false;
  const limit = () => walk.scrollWidth - walk.clientWidth;
  function stride() {
    if (!moving) return;
    const gap = goal - at;
    at += calm.matches ? gap : gap * .1;
    if (Math.abs(goal - at) < .5) { at = goal; moving = false; }
    walk.scrollLeft = at;
    if (moving) requestAnimationFrame(stride);
  }
  let at = 0;
  const moveTo = x => {
    goal = Math.max(0, Math.min(limit(), x));
    if (!moving) { at = walk.scrollLeft; moving = true; requestAnimationFrame(stride); }
  };
  const spot = w => { // on a narrow screen the picture itself is centred; on a wide one, the picture with its label
    const [L, R] = sides(), x = narrow() ? w.node.firstChild : w.node;
    return Math.max(0, Math.min(limit(), x.offsetLeft + x.offsetWidth / 2 - (innerWidth + L - R) / 2));
  };
  const goTo = i => moveTo(i < 0 ? 0 : i >= hung.length ? limit() : spot(hung[i]));

  // Walking goes from picture to picture, never to somewhere between: one swipe, one push of the wheel, one key
  const stops = () => [0, ...hung.map(spot), limit()];
  function walkOn(d) {
    const ref = moving ? goal : walk.scrollLeft;
    moveTo(d > 0 ? stops().find(x => x > ref + 4) ?? limit() : stops().findLast(x => x < ref - 4) ?? 0);
  }
  $('#to-left').onclick = () => walkOn(-1); $('#to-right').onclick = () => walkOn(1);

  let swipe = null, swiped = false;
  walk.addEventListener('pointerdown', e => {
    swiped = false;
    swipe = e.button || !e.isPrimary ? null : { x: e.clientX, y: e.clientY };
  });
  addEventListener('pointermove', e => {
    if (!swipe || !e.isPrimary) return;
    const dx = e.clientX - swipe.x;
    if (Math.hypot(dx, e.clientY - swipe.y) > 12) swiped = true;
    if (Math.abs(dx) < 28 || Math.abs(dx) < Math.abs(e.clientY - swipe.y)) return;
    swipe = null; walkOn(dx < 0 ? 1 : -1);
  });
  ['pointerup', 'pointercancel'].forEach(t => addEventListener(t, () => { swipe = null; }));
  walk.addEventListener('click', e => { if (swiped) { swiped = false; e.stopPropagation(); e.preventDefault(); } }, true); // a swipe isn't a tap

  let pushed = 0, lastPush = 0, sum = 0, strength = 0;
  walk.addEventListener('wheel', e => {
    if (e.ctrlKey) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!e.deltaX && e.target.closest('.about')?.scrollHeight > e.target.closest('.about')?.clientHeight) return; // reading
    e.preventDefault();
    const now = e.timeStamp, quiet = now - lastPush > 140, size = Math.abs(d);
    // A trackpad keeps coasting after the fingers leave, so wait for it to rest, or for a clearly new push
    if (quiet) sum = 0;
    const fresh = quiet || now - pushed > 1200 || (now - pushed > 450 && size > strength * 1.6 + 8);
    lastPush = now; strength = size;
    if (now - pushed < 300 || (pushed && !fresh && sum === Infinity)) return;
    if (sum === Infinity) sum = 0;
    sum += e.deltaMode ? d * 40 : d;
    if (Math.abs(sum) < 24) return;
    walkOn(Math.sign(sum)); pushed = now; sum = Infinity;
  }, { passive: false });

  function look() { // the work you're standing in front of is the one that's lit
    const mid = walk.scrollLeft + innerWidth / 2;
    let best = -1, d = innerWidth * .6;
    hung.forEach((w, i) => { const x = Math.abs(w.node.offsetLeft + w.node.offsetWidth / 2 - mid); if (x < d) { d = x; best = i; } });
    if (walk.scrollLeft > limit() - 40) stir();
    $('#to-left').disabled = walk.scrollLeft < 4; $('#to-right').disabled = walk.scrollLeft > limit() - 4;
    if (best === here) return;
    here = best;
    hung.forEach((w, i) => w.node.classList.toggle('here', i === best));
  }
  let queued = false;
  walk.addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; look(); }); } });

  /* ---------- alone with one work ---------- */
  // Only the picture, as large as it fits, never cropped. S is how close you are: `far` shows it whole, closer
  // than that, dragging looks around, and further back leaves more wall around it. X, Y: how far it's moved from the middle.
  // Tap for the marks, tap twice to come closer or step back, swipe for the next work, swipe down or tap the wall to walk away.
  let seen = 0, base = [0, 0], far = 1, S = 1, X = 0, Y = 0, back = true;
  let further = 1; // stepped back from the whole picture, by pinching: 1 is as large as fits, down to HALL
  const GAP = 12, HALL = .5, MARK = 48; // a slim strip of wall above and below; how big one mark is
  let under = false; // the marks hang to the right of the picture, or under it when that leaves the picture much larger
  const foot = () => MARK + 8 + (parseFloat(getComputedStyle(viewing).scrollPaddingBottom) || 0);
  const reach = () => [Math.max(0, base[0] * S - innerWidth) / 2, Math.max(0, base[1] * S - innerHeight) / 2];
  const aside = () => { // only as far as it must, to keep clear of the phone's camera and clock
    const [L, R] = sides(), half = base[0] * Math.min(S, far) / 2, W = innerWidth / 2;
    return Math.max(0, half - (W - L)) - Math.max(0, half - (W - R));
  };
  const rise = () => under ? Math.max(0, base[1] * Math.min(S, far) / 2 - (innerHeight / 2 - foot())) : 0;
  function dock(pull) { // the marks stay beside the picture, never on it
    const card = $('#card'), n = [...card.children].filter(b => !b.hidden).length * MARK;
    const right = innerWidth / 2 + X + pull + base[0] * S / 2, bottom = innerHeight / 2 + Y + base[1] * S / 2;
    const row = under || innerWidth - right >= n + 24;
    card.classList.toggle('column', !row);
    const x = under ? innerWidth / 2 + X + pull - n / 2 : right + (row ? 12 : 4), y = under ? bottom + 4 : bottom - (row ? MARK : n);
    card.style.transform = `translate(${x}px,${Math.max(GAP, y)}px)`;
    viewing.classList.toggle('near', S > far * 1.02);
  }
  const place = (pull = 0) => { // pull: a finger dragging past the edge moves the picture a little, then lets it go
    const [rx, ry] = reach(), out = far < 1 ? Math.max(0, Math.min(1, (1 - S) / (1 - far))) : 0;
    X = rx ? Math.max(-rx, Math.min(rx, X)) : aside() * out; const up = rise() * out;
    Y = Math.max(-ry - up, Math.min(ry ? ry : -up, Y)); dock(pull);
    frame.style.transform = `translate(${X + pull}px,${Y}px) scale(${S})`;
    frame.style.opacity = pull && hung[seen + (pull < 0 ? 1 : -1)] ? Math.max(.25, 1 - Math.abs(pull) / innerWidth * 1.3) : '';
  };
  const deepest = () => Math.max(2.5, Math.min(8, 2 * hung[seen].sizes.at(-1)[0] / base[0]));
  const zoom = (s, px = innerWidth / 2, py = innerHeight / 2) => {
    s = Math.max(far * HALL, Math.min(deepest(), s)); further = Math.min(1, s / far);
    const mx = px - innerWidth / 2, my = py - innerHeight / 2;
    X = mx - (mx - X) / S * s; Y = my - (my - Y) / S * s; S = s; place();
  };
  const near2 = () => Math.max(1, far * 1.6);
  const stand = () => { S = back ? far * further : near2(); X = 0; Y = reach()[1] * .3; place(); };

  function mount() {
    const w = hung[seen], W = innerWidth, H = innerHeight, [L, R] = sides(), fill = Math.max(W / w.ar, H);
    base = [fill * w.ar, fill];
    const beside = fit(w.ar, W - L - R - (R >= MARK + 8 ? 0 : 2 * (MARK + 8)), H - 2 * GAP)[0], over = fit(w.ar, W - L - R, H - GAP - foot())[0];
    under = over > beside * 1.1 || (R < MARK + 8 && beside / w.ar < 410); // beside a very low picture they'd meet the arrow
    const whole = under ? over : beside;
    far = whole / base[0];
    frame.style.width = base[0] + 'px'; frame.style.height = base[1] + 'px';
    frame.style.left = (W - base[0]) / 2 + 'px'; frame.style.top = (H - base[1]) / 2 + 'px';
  }

  // Walking up: the picture comes out of its frame on the wall and grows until it's all you see. Walking away puts it back.
  const PACE = 240;
  const onWall = () => { // where it hangs, as a move of the big picture
    const f = hung[seen].node.firstChild, q = f.getBoundingClientRect(), b = f.clientLeft;
    frame.style.transform = `translate(${q.left + q.width / 2 - innerWidth / 2}px,${q.top + q.height / 2 - innerHeight / 2}px) scale(${(q.width - 2 * b) / base[0]})`;
  };
  const lift = w => { walk.querySelector('.lifted')?.classList.remove('lifted'); w?.node.classList.add('lifted'); };
  let away = 0;
  function walkAway() {
    if (away || !viewing.open) return;
    if (!hung[seen]) return viewing.close();
    slide?.finish(); frame.classList.remove('held'); reveal(false);
    lift(hung[seen]); onWall(); viewing.classList.add('leaving');
    away = setTimeout(() => viewing.close(), calm.matches ? 0 : PACE);
  }
  viewing.addEventListener('cancel', e => { e.preventDefault(); walkAway(); });

  // The marks come when called, and leave by themselves
  let leaving;
  const reveal = (on = true, ms = 3000) => {
    clearTimeout(leaving); viewing.classList.toggle('shown', on);
    if (on) leaving = setTimeout(() => reveal(false), ms);
  };
  $('#card').addEventListener('click', () => reveal());

  function present(i) {
    seen = i;
    const w = hung[i];
    drawCover(); mount(); stand();
    $('#prev').disabled = i === 0; $('#next').disabled = i === hung.length - 1;
    // Start with what the wall already loaded, then swap in the full-detail file.
    picture.alt = w.title;
    const spare = w.sizes.map(x => x[1]); // if one size won't load, try the others before giving up
    picture.onerror = () => { if (hung[seen] === w && spare.length) picture.src = spare.shift(); };
    picture.src = w.node.querySelector('img').currentSrc || w.sizes[0][1];
    const best = w.sizes.at(-1)[1], fine = new Image();
    fine.src = best;
    fine.decode().then(() => { if (hung[seen] === w && viewing.open) picture.src = best; }).catch(() => {});
    walk.scrollLeft = goal = spot(w); moving = false;
  }

  function view(i) {
    if (i < 0 || viewing.open) return;
    back = true; further = 1;
    frame.classList.add('held');
    viewing.showModal(); present(i); stage.focus?.(); reveal(true, 1800);
    lift(hung[i]); onWall(); frame.getBoundingClientRect(); // begin where it hangs
    frame.classList.remove('held'); stand();
  }
  // The old picture slides on the way the finger sent it, fading as it goes; the new one follows it in.
  // Never waits for the last turn to finish, so quick swipes keep up.
  let slide = null;
  function turn(d) {
    const to = seen + d;
    if (to < 0 || to >= hung.length) return;
    const now = getComputedStyle(frame), from = now.transform, seenAs = now.opacity, W = innerWidth, time = calm.matches ? 1 : 580;
    slide?.cancel();
    const old = el('div', 'going');
    old.style.cssText = frame.style.cssText; old.style.transform = from; old.style.opacity = 0;
    picture.removeAttribute('id'); picture.onerror = null; old.append(picture);
    const fresh = Object.assign(el('img'), { id: 'picture', draggable: false });
    picture = fresh; frame.append(fresh); frame.before(old);
    old.animate([{ transform: `translate(0px,0px) ${from}`, opacity: seenAs }, { transform: `translate(${-d * W * .6}px,0px) ${from}`, opacity: 0 }],
      { duration: time, easing: 'cubic-bezier(.3,.4,.3,1)' }).finished.catch(() => {}).then(() => old.remove());
    frame.classList.add('held'); present(to); lift(hung[to]);
    const home = frame.style.transform;
    frame.style.opacity = 0;
    const come = () => {
      if (picture !== fresh || fresh.shownYet) return;
      fresh.shownYet = true; frame.style.opacity = ''; frame.getBoundingClientRect(); frame.classList.remove('held');
      if (!viewing.open || viewing.classList.contains('leaving')) return;
      slide = frame.animate([{ transform: `translate(${d * W * .5}px,0px) ${home}`, opacity: 0 }, { transform: `translate(0px,0px) ${home}`, opacity: 1 }],
        { duration: time, easing: 'cubic-bezier(.25,.5,.25,1)' });
    };
    fresh.decode().then(come, come); setTimeout(come, 160); // a slow picture doesn't hold things up
  }
  viewing.addEventListener('close', () => {
    clearTimeout(away); away = 0; viewing.classList.remove('leaving'); lift();
    slide?.cancel(); stage.querySelectorAll('.going').forEach(x => x.remove()); frame.style.opacity = ''; frame.classList.remove('held'); picture.removeAttribute('src'); reveal(false); letGo();
    hung[seen]?.node.firstChild.focus({ preventScroll: true }); stir();
  });
  $('#prev').onclick = () => turn(-1); $('#next').onclick = () => turn(1);

  const fingers = new Map();
  let start = null, spread = 0, pull = 0, tapped = 0, lastTap = null;
  const letGo = () => { clearTimeout(tapped); tapped = 0; fingers.clear(); pull = 0; };
  const whole = () => S <= far * 1.02;
  const step = e => { back = !whole(); if (back) stand(); else zoom(near2(), e.clientX, e.clientY); }; // up to where you tapped, or back
  stage.addEventListener('pointerdown', e => {
    if (e.button) return;
    if (!fingers.size) { start = { x: e.clientX, y: e.clientY, moved: false }; pull = 0; }
    fingers.set(e.pointerId, e); stage.setPointerCapture(e.pointerId);
    spread = 0;
  });
  stage.addEventListener('pointermove', e => {
    const was = fingers.get(e.pointerId);
    if (!was) { if (e.pointerType === 'mouse') reveal(); return; }
    fingers.set(e.pointerId, e);
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) start.moved = true;
    if (!start.moved && fingers.size < 2) return;
    slide?.finish();
    frame.classList.add('held');
    if (fingers.size === 2) {
      start.moved = start.pinch = true; pull = 0;
      const [a, b] = [...fingers.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (spread) zoom(S * d / spread, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      spread = d;
    } else {
      const [rx] = reach(), dx = e.clientX - was.clientX, inside = Math.max(-rx, Math.min(rx, X + (rx ? dx : 0)));
      // Whatever the picture can't move is pulling towards the next work
      pull += dx - (rx ? inside - X : 0);
      X = inside; Y += e.clientY - was.clientY; place(hung[seen + (pull < 0 ? 1 : -1)] ? pull : pull * .25); // follows the finger; at either end, it holds back
    }
  });
  const release = e => {
    if (!fingers.delete(e.pointerId)) return;
    spread = 0;
    if (fingers.size) return;
    frame.classList.remove('held');
    const pulled = pull; pull = 0;
    if (start.pinch) back = whole();
    if (start.moved || e.type === 'pointercancel') {
      const down = e.clientY - start.y, d = pulled < 0 ? 1 : -1;
      if (e.type !== 'pointercancel' && !start.pinch && Math.abs(pulled) > 40 && Math.abs(pulled) > Math.abs(down) && hung[seen + d]) return turn(d); // carries on from under the finger
      place();
      if (e.type === 'pointercancel' || start.pinch) return;
      if (whole() && down > 70 && down > Math.abs(e.clientX - start.x)) walkAway();
      return;
    }
    if (tapped && lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { clearTimeout(tapped); tapped = 0; return step(e); }
    const q = frame.getBoundingClientRect(); // a tap on the bare wall walks away
    if (e.clientX < q.left || e.clientX > q.right || e.clientY < q.top || e.clientY > q.bottom) return walkAway();
    clearTimeout(tapped); lastTap = { x: e.clientX, y: e.clientY };
    const on = e.pointerType === 'mouse' || !viewing.classList.contains('shown');
    tapped = setTimeout(() => { tapped = 0; if (viewing.open) reveal(on); }, 260); // could be the first of two
  };
  stage.addEventListener('pointerup', release); stage.addEventListener('pointercancel', release);
  let settle;
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    frame.classList.add('held'); clearTimeout(settle); settle = setTimeout(() => frame.classList.remove('held'), 150);
    zoom(S * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .002)), e.clientX, e.clientY);
  }, { passive: false });

  // The largest file there is. A phone offers its own sheet, where a picture can go to Photos; a computer just saves it.
  async function download(w) {
    const b = $('#card .get');
    if (!w || b.classList.contains('busy')) return;
    const url = w.sizes.at(-1)[1];
    if (!/(wikimedia\.org|artic\.edu)$/.test(new URL(url).hostname)) return open(url, '_blank', 'noopener'); // the others only let a picture be looked at
    b.classList.add('busy');
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(res.status);
      const blob = await res.blob(), kind = { 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }[blob.type] || 'jpg';
      const name = [w.artist, w.title].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|\s]+/g, ' ').trim().slice(0, 120) + '.' + kind;
      const file = new File([blob], name, { type: blob.type || 'image/jpeg' });
      if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
        try { return await navigator.share({ files: [file] }); }
        catch (e) { if (e.name === 'AbortError') return; } // too long since the tap: save it as a file instead
      }
      const a = el('a'); a.href = URL.createObjectURL(blob); a.download = name;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (e) { console.warn(e); open(url, '_blank', 'noopener'); } // didn't come: show the file itself
    finally { b.classList.remove('busy'); }
  }

  /* ---------- saving and arranging ---------- */
  const arrange = $('#arrange'), wall = $('#wall'), store = $('#store'), title = $('#show-name');
  function controls() {
    const inside = !walk.hidden;
    $('#ways-on').hidden = !inside;
    $('#controls [data-do=leave]').hidden = !entrance.hidden;
    $('#controls [data-do=arrange]').hidden = !inside || !saved;
    $('#controls [data-do=save]').hidden = !inside || !!saved;
    $('#card .face').hidden = !saved;
    for (const k of ['lights', 'full']) { const b = $(`#controls [data-do=${k}]`); if (b) b.hidden = !inside; }
  }
  const trouble = e => {
    console.warn(e);
    alert('This browser couldn’t save the show. Private windows and full storage both cause this.');
  };

  // Writes run one after another so the last change always wins.
  let writing = Promise.resolve();
  function keep() {
    if (!saved) {
      storage = pool.filter(w => !hung.includes(w));
      saved = { id: Store.newId(), title: artist.name, saved: Date.now() };
      history.replaceState(null, '', '#show=' + saved.id);
      controls(); drawEnd();
    }
    const copy = structuredClone({ ...saved, artist, hung: hung.map(bare), storage: storage.map(bare) });
    return (writing = writing.then(() => Store.put(copy)).then(() => Sync.soon()).catch(trouble));
  }
  const bare = ({ node, ...w }) => w;

  async function openSaved(id, mine) {
    await writing;
    let s; try { s = await Store.get(id); } catch (e) { console.warn(e); }
    if (!s) { // perhaps saved on another device
      await Sync.now();
      try { s = await Store.get(id); } catch {}
    }
    if (mine !== visit) return;
    if (!s) { resume = null; showEntrance('That show isn’t saved in this browser.'); nameBox.value = ''; return; }
    entrance.hidden = collections.hidden = true; walk.hidden = false;
    ({ artist, hung, storage } = s); saved = { id: s.id, title: s.title, saved: s.saved, place: s.place, cover: s.cover }; pool = [];
    document.title = s.title;
    controls(); hang(0); stir();
    if (stepTo) view(hung.findIndex(w => face(w) === stepTo));
    stepTo = '';
    standAgain();
    // Shows saved before there was a wall text fetch it once, then keep it.
    if (!artist.about) Sources.about(artist).then(a => addAbout(a, mine)).catch(e => console.warn(e));
    // The same goes for what each work is made of.
    if (await Sources.addMediums([...hung, ...storage]).catch(e => { console.warn(e); }) && mine === visit && saved) {
      keep();
      for (const w of hung) label(w.node.querySelector('.label'), w);
    }
  }

  // Where the shows are kept, in plain words
  async function drawWhere() {
    let waiting = 0; try { waiting = (await Store.notes()).filter(n => n.dirty || n.gone).length; } catch {}
    const on = !!Sync.getKey();
    $('#where').textContent = !Sync.allowed ? 'Kept in this browser'
      : Sync.state === 'key' ? 'GitHub key expired. Reconnect'
      : Sync.state === 'denied' && on ? 'GitHub key can’t write. Reconnect'
      : !on ? (waiting ? 'Only in this browser. Connect GitHub' : 'Connect GitHub')
      : Sync.state === 'busy' ? 'Saving…'
      : waiting ? `Not on GitHub yet${Sync.why ? `. Reason: ${Sync.why}` : ''}` : 'Saved to GitHub';
    $('#link-form').hidden = !Sync.allowed;
  }
  const link = $('#link');
  $('#key-page').href = Sync.keyPage; $('#repo-name').textContent = Sync.repo;
  $('#connect').onclick = () => { $('#key').value = ''; $('#key-news').textContent = ''; $('#key-forget').hidden = !Sync.getKey(); link.showModal(); };
  $('#key-close').onclick = () => link.close();
  $('#key-forget').onclick = () => { Sync.setKey(''); link.close(); drawWhere(); };
  $('#link-form').onsubmit = async e => {
    e.preventDefault();
    const key = $('#key').value.trim(), news = $('#key-news');
    if (!/^github_pat_\w+$/.test(key)) { news.textContent = 'That isn’t a fine-grained key. It should start with github_pat_.'; return; }
    const before = Sync.getKey();
    try { Sync.setKey(key); } catch { news.textContent = 'This browser won’t keep the key. Private windows can cause this.'; return; }
    news.textContent = 'Connecting…';
    await Sync.now(); if (Sync.state !== 'done') await Sync.now();
    if (Sync.state === 'done') { link.close(); return showCollections(visit); }
    if (Sync.state === 'later') { news.textContent = `The key is kept, but saving didn’t work yet. Reason: ${Sync.why}`; return; }
    Sync.setKey(before);
    news.textContent = Sync.state === 'key' ? 'GitHub didn’t accept that key. Copy it again in full.' : 'That key can’t write to the repo. Check that it’s selected and Contents is Read and write.';
  };

  let shelf = '', stepTo = '';
  const shelfOf = shows => JSON.stringify(shows.map(s => [s.id, s.place, s.title, s.cover, s.hung]));

  async function showCollections(mine, quiet) {
    await writing;
    let shows = [], reached = true;
    try { shows = await Store.list(); } catch (e) { console.warn(e); reached = false; }
    if (mine !== visit) return;
    walk.hidden = entrance.hidden = true; walk.replaceChildren(); hung = []; saved = null;
    shelf = shelfOf(shows);
    collections.hidden = false;
    document.title = 'Collections';
    controls(); stir(); drawWhere(); if (!quiet) Sync.soon(0);
    if (!quiet || !reached) $('#news').textContent = reached ? '' : 'This browser won’t let the page keep saved shows. Private windows can cause this.';
    $('#none').hidden = !!shows.length; $('#backup').hidden = !shows.length;
    $('#shelf-how').hidden = shows.length < 2;
    $('#saved').replaceChildren(...shows.map(s => {
      const li = el('li'), a = el('a'), first = coverOf(s, s.hung), rest = s.hung.filter(w => w !== first);
      a.href = '#show=' + s.id; li.show = { id: s.id, title: s.title, place: s.place };
      li.style.setProperty('--ar', first ? Math.max(.4, Math.min(3, first.ar)) : 1);
      const small = (w, cls) => {
        const img = el('img', cls); img.alt = ''; img.loading = 'lazy';
        const from = [cls ? w.sizes[0][1] : w.thumb, w.thumb, w.sizes[0][1]];
        img.onerror = () => { from.shift(); if (from.length) img.src = from[0]; else if (cls) img.replaceWith(el('span', cls)); else img.remove(); };
        img.src = from[0]; return img;
      };
      const more = el('span', 'more'); more.append(...rest.slice(0, 6).map(w => { const i = small(w, ''); i.addEventListener('click', () => { stepTo = face(w); }); return i; }));
      a.append(first ? small(first, 'cover') : el('span', 'cover'), el('b', '', s.title));
      if (s.title !== s.artist.name) a.append(s.artist.name);
      if (rest.length) a.append(more);
      li.append(a); return li;
    }));
    if (!quiet) $('#collections-name').focus({ preventScroll: true });
    if (resume) { collections.scrollTop = resume.top || 0; resume = null; }
  }
  $('#backup').onclick = async () => {
    const a = el('a'); a.download = 'solo-shows.json';
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ shows: await Store.list() })], { type: 'application/json' }));
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  };
  $('#restore').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    link.close();
    try {
      const n = await Store.restore(await f.text());
      await showCollections(visit); Sync.soon();
      $('#news').textContent = n ? `Restored ${n} ${n === 1 ? 'show' : 'shows'}.` : 'Every show in that backup is already here.';
    } catch (err) { console.warn(err); $('#news').textContent = 'That file isn’t a backup of saved shows.'; }
    e.target.value = '';
  };

  function card(w, up) {
    const li = el('li', 'card'), pic = el('button', 'pic'), img = el('img');
    img.loading = 'lazy'; img.alt = ''; img.src = w.thumb || w.sizes[0][1];
    img.onerror = () => { img.onerror = null; img.src = w.sizes[0][1]; };
    pic.append(img); pic.setAttribute('aria-label', up ? w.title : `Hang ${w.title}`);
    li.style.setProperty('--ar', w.ar); li.work = w;
    li.append(pic, el('p', '', [w.title, w.date].filter(Boolean).join(', ')));
    if (up) {
      const off = el('button', 'off'); off.setAttribute('aria-label', `Take down ${w.title}`);
      off.onclick = () => swap(w, false);
      li.append(off);
      pic.onclick = () => { arrange.close(); leaveArrange(); view(hung.indexOf(w)); };
    } else pic.onclick = () => swap(w, true);
    return li;
  }
  function drawArrange() {
    wall.replaceChildren(...hung.map(w => card(w, true)));
    store.replaceChildren(...storage.map(w => card(w, false)));
    $('#stored').hidden = !storage.length;
    drawCover();
  }
  // The cover: chosen, or the first picture on the wall if none is chosen or the chosen one is down
  const face = w => w.sizes[0][1];
  const coverOf = (show, works) => works.find(w => face(w) === show?.cover) || works[0];
  function drawCover() { // the two marks up close
    $('#to-favorites').hidden = !loved.size;
    const w = hung[seen];
    if (!w) return;
    const mark = (b, on, yes, no) => { b.setAttribute('aria-pressed', on); b.title = on ? yes : no; b.setAttribute('aria-label', b.title); };
    mark($('#card .heart'), loved.has(face(w)), 'Remove from Favorites', 'Add to Favorites');
    mark($('#card .face'), w === coverOf(saved, hung), 'Cover', 'Use as cover');
  }
  function setCover(w) {
    if (!saved) keep();
    saved.cover = face(w); drawCover();
    say(`${w.title} is the cover`);
  }

  // Favorites is a saved show like any other, filled by the hearts.
  const FAV = 'favorites', inFavorites = () => saved?.id === FAV;
  let loved = new Set();
  async function readLoved() {
    try { loved = new Set(((await Store.get(FAV))?.hung || []).map(face)); } catch (e) { console.warn(e); }
    drawCover();
  }
  function heart(w) {
    if (!w) return;
    if (inFavorites()) return takeOff(w);
    const on = !loved.has(face(w)), work = bare(w);
    on ? loved.add(face(w)) : loved.delete(face(w)); drawCover();
    say(on ? `${w.title} added to Favorites` : `${w.title} removed from Favorites`);
    writing = writing.then(async () => {
      const f = await Store.get(FAV) || { id: FAV, title: 'Favorites', artist: { name: 'Favorites', about: { text: [], page: '' } }, saved: Date.now(), place: 0, hung: [], storage: [] };
      const others = list => list.filter(x => face(x) !== face(work));
      f.hung = on ? [...others(f.hung), work] : others(f.hung); f.storage = others(f.storage);
      await (f.hung.length || f.storage.length ? Store.put(f) : Store.remove(FAV));
      Sync.soon();
    }).catch(e => { trouble(e); readLoved(); });
  }
  const say = t => ($('#said').textContent = t);
  let touched = false;
  const changed = () => { touched = true; keep(); };
  function swap(w, up) {
    if (!saved) keep();
    const from = up ? storage : hung, to = up ? hung : storage, i = from.indexOf(w);
    if (i < 0) return;
    from.splice(i, 1); up ? to.push(w) : to.unshift(w);
    // Move just the two cards so the page doesn't jump.
    const list = up ? store : wall, next = list.children[i + 1] || list.children[i - 1];
    list.children[i].remove(); up ? wall.append(card(w, true)) : store.prepend(card(w, false));
    $('#stored').hidden = !storage.length;
    drawCover();
    if (inFavorites()) up ? loved.add(face(w)) : loved.delete(face(w));
    next?.querySelector('.pic').focus({ preventScroll: true });
    say(up ? `${w.title} hung` : `${w.title} taken down`); changed();
  }
  let stood = null;
  function openArrange() {
    if (!saved) storage = pool.filter(w => !hung.includes(w));
    stood = hung[here] || null; touched = false;
    title.value = saved ? saved.title : artist.name;
    disarm(); $('#discard').hidden = !saved;
    drawArrange(); arrange.showModal(); arrange.scrollTop = 0; $('#done').focus();
  }
  arrange.addEventListener('close', () => leaveArrange());
  function leaveArrange() {
    drop();
    if (!touched || walk.hidden || !saved) return;
    touched = false;
    document.title = saved.title;
    hang(0);
    if (hung.includes(stood)) { walk.scrollLeft = goal = spot(stood); look(); }
  }
  $('#done').onclick = () => arrange.close();
  title.onchange = () => { if (!saved) keep(); saved.title = title.value.trim() || artist.name; title.value = saved.title; changed(); };
  title.onkeydown = e => { if (e.key === 'Enter') title.blur(); };
  $('#by-date').onclick = () => { hung.sort(byYear); drawArrange(); say('Sorted by date'); changed(); };
  const discard = $('#discard');
  const disarm = () => { discard.textContent = 'Delete show'; discard.armed = false; };
  discard.onblur = disarm;
  discard.onclick = async () => {
    if (!discard.armed) { discard.armed = true; discard.textContent = 'Delete for good?'; return; }
    const { id } = saved;
    await writing;
    try { await Store.remove(id); } catch (e) { return trouble(e); }
    saved = null; Sync.soon();
    if (id === FAV) loved.clear();
    touched = false; arrange.close(); act.collections();
  };

  function takeOff(w) {
    const i = hung.indexOf(w);
    if (i < 0) return;
    const before = w.node.offsetLeft < walk.scrollLeft, gone = w.node.offsetWidth;
    hung.splice(i, 1); storage.unshift(w); w.node.remove(); here = -1; keep();
    if (inFavorites()) loved.delete(face(w));
    if (!viewing.open) { if (before) walk.scrollLeft = goal = walk.scrollLeft - gone; return look(); }
    if (!hung.length) { viewing.close(); return look(); }
    present(Math.min(seen, hung.length - 1)); look();
  }

  // Reordering a list by dragging or with the arrow keys; paintings and collections share it.
  // A mouse drags at once; a touch screen needs a short hold, so the page still scrolls.
  let drag = null, justDropped = false;
  function reorderable(list, { grip, scroller, top, moved }) {
    const item = e => { const g = e.target.closest(grip); return g && list.contains(g) ? g.closest('li') : null; };
    list.addEventListener('pointerdown', e => {
      justDropped = false;
      const li = item(e);
      if (!li || e.button || drag) return;
      drag = { li, list, scroller, top, moved, id: e.pointerId, x: e.clientX, y: e.clientY, live: false };
      if (e.pointerType === 'touch') drag.hold = setTimeout(pick, 300);
    });
    list.addEventListener('dragstart', e => e.preventDefault());
    list.addEventListener('contextmenu', e => { if (drag) e.preventDefault(); });
    list.addEventListener('click', e => { if (justDropped) { e.preventDefault(); e.stopPropagation(); justDropped = false; } }, true);
    list.addEventListener('keydown', e => {
      const li = item(e);
      const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp', on = e.key === 'ArrowRight' || e.key === 'ArrowDown';
      if (!li || (!back && !on)) return;
      e.preventDefault(); e.stopPropagation();
      const other = back ? li.previousElementSibling : li.nextElementSibling, held = document.activeElement;
      if (!other) return;
      other[back ? 'before' : 'after'](li); held.focus(); moved(li);
    });
  }
  function pick() {
    const from = drag.li.querySelector('img, .cover'), box = from.getBoundingClientRect(), g = from.cloneNode();
    g.className = ''; g.id = 'ghost'; g.style.width = box.width + 'px'; g.style.height = box.height + 'px';
    drag.dx = drag.x - box.left; drag.dy = drag.y - box.top; drag.live = true; drag.ghost = g;
    drag.before = [...drag.list.children].indexOf(drag.li);
    drag.li.classList.add('lifted'); drag.scroller.append(g); follow(); creep();
  }
  function follow() {
    const { li, list, ghost, x, y } = drag;
    ghost.style.transform = `translate(${x - drag.dx}px,${y - drag.dy}px)`;
    const over = document.elementFromPoint(x, y)?.closest('li');
    if (!over || over === li || over.parentElement !== list) return;
    const r = over.getBoundingClientRect();
    over[x < r.left + r.width / 2 ? 'before' : 'after'](li);
  }
  function creep() { // scroll when held near the top or bottom
    if (!drag?.live) return;
    const top = drag.top() + 40, d = drag.y < top ? drag.y - top : drag.y > innerHeight - 70 ? drag.y - innerHeight + 70 : 0;
    if (d) { drag.scroller.scrollTop += d / 6; follow(); }
    requestAnimationFrame(creep);
  }
  addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const far = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6;
    if (!drag.live) {
      if (!far) return;
      if (e.pointerType === 'touch') return drop();
      pick();
    }
    drag.x = e.clientX; drag.y = e.clientY; follow();
  });
  addEventListener('touchmove', e => { if (drag?.live) e.preventDefault(); }, { passive: false });
  function drop() {
    if (!drag) return;
    const { li, list, live, hold, ghost, before, moved } = drag;
    clearTimeout(hold); drag = null;
    if (!live) return;
    justDropped = true;
    ghost.remove(); li.classList.remove('lifted');
    if ([...list.children].indexOf(li) !== before) moved(li);
  }
  addEventListener('pointerup', drop); addEventListener('pointercancel', drop);

  reorderable(wall, { grip: '.pic', scroller: arrange, top: () => $('#arrange header').offsetHeight, moved(li) {
    hung = [...wall.children].map(c => c.work); drawCover();
    say(`${li.work.title}, position ${hung.indexOf(li.work) + 1} of ${hung.length}`); changed();
  } });
  wall.addEventListener('keydown', e => {
    const li = e.target.closest('.pic')?.parentElement;
    if (li && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); swap(li.work, false); }
  });

  // A show moves by taking a position between its new neighbours, so only that show changes.
  const shelfList = $('#saved');
  reorderable(shelfList, { grip: 'a', scroller: collections, top: () => 0, moved(li) {
    const all = [...shelfList.children].map(c => c.show), i = all.indexOf(li.show), a = all[i - 1]?.place, b = all[i + 1]?.place;
    let shift = [li.show];
    li.show.place = a === undefined ? b - 60000 : b === undefined ? a + 60000 : (a + b) / 2;
    if (li.show.place === a || li.show.place === b) { shift = all; all.forEach((s, n) => (s.place = all.length * -60000 + n * 60000)); }
    $('#shelf-said').textContent = `${li.show.title}, position ${i + 1} of ${all.length}`;
    const places = shift.map(s => [s.id, s.place]);
    writing = writing.then(async () => { for (const [id, place] of places) { const s = await Store.get(id); if (s) await Store.put({ ...s, place }); } }).then(() => Sync.soon()).catch(trouble);
  } });
  /* ---------- keys and resizing ---------- */
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || !entrance.hidden || arrange.open) return;
    const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (e.key === 'l') act.lights();
    else if (e.key === 'f') act.full();
    else if (e.key === 'h' && viewing.open) heart(hung[seen]);
    else if (walk.hidden) return;
    else if (viewing.open) {
      if (d) turn(d); else if (e.key === '+' || e.key === '=') zoom(S * 1.5); else if (e.key === '-') zoom(S / 1.5); else return;
    } else if (d) {
      walkOn(d);
    } else if (e.key === 'Home') goTo(-1); else if (e.key === 'End') goTo(hung.length); else return;
    e.preventDefault();
  });
  addEventListener('resize', () => {
    if (!hung.length) return;
    const keep = viewing.open ? seen : here;
    size();
    if (keep >= 0) { moving = false; walk.scrollLeft = goal = spot(hung[keep]); }
    if (viewing.open) { mount(); stand(); }
  });

  /* ---------- keeping up to date ---------- */
  // Opened from a Home Screen icon, the page can be woken for weeks without ever loading again. So whenever it's
  // opened or come back to, see whether there's a newer one, and if so load it and return to the same spot.
  const marks = html => (html.match(/[\w-]+\.(?:js|css)\?v=\w+/g) || []).sort().join();
  const mine = marks([...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(x => x.getAttribute('src') || x.getAttribute('href')).join(' '));
  const busy = () => link.open || drag || arrange.open || (!entrance.hidden && nameBox.value) || (viewing.open && S > far * 1.02) || document.hidden;
  async function update() {
    if (!navigator.onLine || !mine) return;
    try {
      const r = await fetch(location.pathname, { cache: 'reload' }); // also renews the copy the browser keeps
      const now = r.ok ? marks(await r.text()) : '';
      if (!now || now === mine || sessionStorage.getItem('tried') === now || busy()) return;
      sessionStorage.setItem('tried', now); // once for each new version, so it can never go round in circles
      await writing;
      location.reload();
    } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
  addEventListener('pageshow', e => { if (e.persisted) update(); });

  // Enter pressed before this script had loaded: the browser put the name in the address instead.
  const early = new URLSearchParams(location.search).get('artist')?.trim();
  if (early) history.replaceState(null, '', location.pathname + '#' + encodeURIComponent(early));
  recall();
  enter();
  update();
  // Someone may already be on the way out of the room, so ask the address, not the screen
  const browsing = () => location.hash === '#collections' && !collections.hidden && !link.open && !drag;
  readLoved();
  Sync.start(id => saved?.id === id, async state => {
    if (state === 'done') { await writing; await readLoved(); }
    if (!browsing()) return;
    if (state !== 'done') return drawWhere();
    // Redraw only if another device changed something, so nothing flickers while browsing
    const now = shelfOf(await Store.list());
    if (browsing() && now !== shelf) {
      const y = collections.scrollTop, held = document.activeElement?.getAttribute('href');
      await showCollections(visit, true);
      collections.scrollTop = y;
      if (held) $(`#saved a[href="${held}"]`)?.focus({ preventScroll: true });
    }
    drawWhere();
  });
}
