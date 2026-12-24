/* Finds an artist and their works in open collections. No keys, no server.
   Work: {title, artist, medium, date, year, ar, sizes:[[width,url]…] ascending, thumb, rank} */
const Sources = (() => {
  const getJSON = async (url, ms = 20000, tries = 3) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    const wait = +r.headers.get('retry-after');
    if (r.status === 429 && tries > 1 && wait > 0 && wait <= 5) { // asked to slow down, briefly: do
      await new Promise(ok => setTimeout(ok, wait * 1000 + 200));
      return getJSON(url, ms, tries - 1);
    }
    if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
    return r.json();
  };
  const q = (base, params) => `${base}?${new URLSearchParams(params)}`;
  const plain = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const sparql = async query =>
    (await getJSON(q('https://query.wikidata.org/sparql', { query, format: 'json' }), 45000)).results.bindings;
  const yearOf = iso => { const m = /^(-?\d+)-/.exec(iso || ''); return m ? +m[1] : null; };
  const wikidata = p => getJSON(q('https://www.wikidata.org/w/api.php', { format: 'json', origin: '*', ...p }));

  // Of everyone the name could mean, take the one with the most pictures. If none has any,
  // the best-known artist among them comes back marked `none`, so we can still say who they are.
  async function findArtist(name) {
    const pick = async ids => {
      if (!ids.length) return null;
      const [a] = await sparql(`SELECT ?a ?aLabel ?born ?died (SAMPLE(?p) AS ?page) (COUNT(DISTINCT ?w) AS ?n) WHERE {
        VALUES ?a { ${ids.map(i => 'wd:' + i).join(' ')} } ?w wdt:P170 ?a; wdt:P18 ?i.
        OPTIONAL { ?a wdt:P569 ?born } OPTIONAL { ?a wdt:P570 ?died }
        OPTIONAL { ?p schema:about ?a; schema:isPartOf <https://en.wikipedia.org/> }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,nl,it,es" }
      } GROUP BY ?a ?aLabel ?born ?died ORDER BY DESC(?n) LIMIT 1`);
      return a && { id: a.a.value.split('/').pop(), name: a.aLabel.value, born: yearOf(a.born?.value), died: yearOf(a.died?.value), page: a.page?.value || null };
    };
    const person = async ids => {
      if (!ids.length) return null;
      const [a] = await sparql(`SELECT ?a ?aLabel ?born ?died ?page ?links WHERE {
        VALUES ?a { ${ids.map(i => 'wd:' + i).join(' ')} } ?a wdt:P31 wd:Q5; wikibase:sitelinks ?links.
        FILTER EXISTS { { ?a wdt:P106/wdt:P279* wd:Q3391743 } UNION { ?a wdt:P106 wd:Q483501 } }
        OPTIONAL { ?a wdt:P569 ?born } OPTIONAL { ?a wdt:P570 ?died }
        OPTIONAL { ?page schema:about ?a; schema:isPartOf <https://en.wikipedia.org/> }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,nl,it,es" }
      } ORDER BY DESC(?links) LIMIT 1`);
      return a && { none: true, id: a.a.value.split('/').pop(), name: a.aLabel.value, born: yearOf(a.born?.value), died: yearOf(a.died?.value), page: a.page?.value || null };
    };
    const who = ids => person(ids).catch(e => { console.warn(e); return null; });
    let hit, close = [];
    try {
      const { search } = await wikidata({ action: 'wbsearchentities', search: name, language: 'en', uselang: 'en', limit: 20 });
      close = search.map(s => s.id);
      hit = await pick(close);
    } catch (e) { // name search is down or throttled: match names exactly in the query service instead
      console.warn(e);
      const title = name.toLowerCase().replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase());
      const forms = [...new Set([name, title, title.replace(/ (Van|Der|Den|De|Di|Da|Del|La|Le|Von) /g, c => c.toLowerCase())])];
      const ids = await sparql(`SELECT DISTINCT ?a WHERE { VALUES ?l { ${forms.map(f => JSON.stringify(f) + '@en').join(' ')} } ?a rdfs:label|skos:altLabel ?l } LIMIT 50`);
      const exact = ids.map(b => b.a.value.split('/').pop()).filter(id => /^Q\d+$/.test(id));
      return (await pick(exact)) || who(exact);
    }
    if (hit || (hit = await who(close))) return hit;
    // A surname alone, or words out of order: search among people. Then the same, allowing for misspelling.
    const words = plain(name).split(' ').filter(Boolean);
    if (!words.length) return null;
    for (const loose of [words, words.map(w => (w.length > 3 ? w + '~' : w))]) {
      const found = await wikidata({ action: 'query', list: 'search', srsearch: `${loose.join(' ')} haswbstatement:P31=Q5`, srlimit: 20 });
      close = (found.query?.search || []).map(s => s.title);
      if ((hit = (await pick(close)) || (await who(close)))) return hit;
    }
    return null;
  }

  // The first two paragraphs of the artist's Wikipedia article, trimmed to fit on a wall.
  async function about(artist) {
    const page = artist.page || (await findArtist(artist.name))?.page;
    if (!page?.startsWith('https://en.wikipedia.org/wiki/')) return { text: [], page: '' };
    const name = page.split('/wiki/')[1];
    let words;
    try {
      const { query } = await getJSON(q('https://en.wikipedia.org/w/api.php', {
        action: 'query', format: 'json', origin: '*', prop: 'extracts', exintro: 1, explaintext: 1, redirects: 1, titles: decodeURIComponent(name),
      }));
      words = Object.values(query.pages)[0]?.extract;
    } catch (e) { // busy: the summary service has the first paragraph
      console.warn(e);
      words = (await getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/' + name)).extract;
    }
    const text = (words || '').split(/\n+/).map(p => {
      // Pronunciations read badly on a wall
      p = p.replace(/\([^()]*(\[[^\]]*\]|\blisten\b)[^()]*\)/g, '').replace(/\s+/g, ' ').replace(/ ([,.;])/g, '$1').trim();
      if (p.length <= 520) return p;
      const ends = [...p.matchAll(/[a-z\d)”"][.!?]["”]?(?= [A-Z])/g)].map(m => m.index + m[0].length).filter(n => n > 120);
      return p.slice(0, ends.filter(n => n <= 520).pop() || ends[0] || p.length);
    }).filter(p => p.length > 40).slice(0, 2);
    return { text, page };
  }

  function dateText(iso, precision, circa) {
    const y = yearOf(iso);
    if (y === null) return '';
    const era = y < 0 ? ' BC' : '', n = Math.abs(y);
    const t = precision >= 9 ? n + era : precision === 8 ? `${Math.floor(n / 10) * 10}s${era}` : precision === 7 ? `${ordinal(Math.ceil(n / 100))} century${era}` : '';
    return t && (circa ? 'c. ' + t : t);
  }
  const ordinal = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');

  const cap = s => s && s[0].toUpperCase() + s.slice(1);
  const and = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l.at(-1) : l[0] || '');
  // "Oil on canvas", from separate notes of what a work is made with and what it is made on
  const SUPPORT = /^(.*canvas|.*panel|.*paper|.*board|.*wood|wood.*|linen|copper|silk|parchment|vellum|jute|plaster|wall)$/i;
  function phrase(parts, kinds) {
    const made = new Set(), on = new Set();
    for (const { label, part } of parts) {
      if (!label || /^Q\d+$/.test(label) || (part && part !== 'Q861259')) continue; // other parts are frames and the like
      (part || SUPPORT.test(label) ? on : made).add(label.replace(/^(oil|acrylic|tempera|gouache|watercolou?r|pastel) paint$/i, '$1'));
    }
    if (made.size > 1) made.delete('paint');
    const wet = s => (/oil|tempera|acrylic|watercolou?r|gouache|ink|paint/i.test(s) ? 0 : 1);
    // With no paint or pencil noted, plaster or wood is what it's made of, not what it's painted on
    if (!made.size && !parts.some(p => p.part)) for (const o of on) if (/plaster|wood|copper|silk/i.test(o)) { on.delete(o); made.add(o); }
    const first = and([...made].sort((a, b) => wet(a) - wet(b)).slice(0, 4)), last = and([...on].slice(0, 2));
    if (first || last) return cap([first, last && 'on ' + last].filter(Boolean).join(' '));
    const kind = kinds.find(k => !/series|collection|album|set of/i.test(k) && /drawing|print|watercolou?r|etching|engraving|lithograph|woodcut|photograph|sketch|fresco|mural|pastel/i.test(k)) || '';
    return cap(/impression of a print/i.test(kind) ? 'print' : kind.replace(/^(etching|engraving|lithograph|woodcut) print$/i, '$1'));
  }

  // What each of an artist's works is made of, by Wikidata id and by picture file. '' means nobody has noted it.
  const fileOf = url => { try { return decodeURIComponent(url.split('/').pop()).replace(/_/g, ' '); } catch { return ''; } };
  async function mediums(id, ms) {
    const get = query => getJSON(q('https://query.wikidata.org/sparql', { query, format: 'json' }), ms);
    const { results } = await get(`SELECT ?w ?i ?m ?mLabel ?part ?kindLabel WITH {
      SELECT ?w ?links (SAMPLE(?x) AS ?i) WHERE { ?w wdt:P170 wd:${id}; wdt:P18 ?x; wikibase:sitelinks ?links } GROUP BY ?w ?links ORDER BY DESC(?links) LIMIT 240
    } AS %top WHERE {
      INCLUDE %top.
      OPTIONAL { ?w wdt:P31 ?kind }
      OPTIONAL { ?w p:P186 ?s. ?s ps:P186 ?m. OPTIONAL { ?s pq:P518 ?part } }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" }
    }`);
    const works = new Map();
    for (const r of results.bindings) {
      const w = works.get(r.w.value) || { file: fileOf(r.i.value), parts: [], kinds: [] };
      works.set(r.w.value, w);
      if (r.m) w.parts.push({ label: r.mLabel?.value, part: r.part?.value.split('/').pop() });
      if (r.kindLabel) w.kinds.push(r.kindLabel.value);
    }
    const found = new Map();
    for (const [w, { file, parts, kinds }] of works) { const p = phrase(parts, kinds); found.set(w.split('/').pop(), p); if (!found.get(file)) found.set(file, p); }
    return found;
  }

  // For shows saved before mediums were kept: fills in what can be found, and says whether anything changed.
  async function addMediums(works) {
    const byArtist = new Map();
    for (const w of works) if (w.medium === undefined) byArtist.set(w.artist, [...(byArtist.get(w.artist) || []), w]);
    let changed = false;
    for (const [name, list] of [...byArtist].slice(0, 12)) { // a long Favorites catches up over a few visits
      const at = host => list.filter(w => new URL(w.sizes[0][1]).hostname.endsWith(host));
      const fill = (some, find) => some.forEach(w => { w.medium = find(w) || ''; changed = true; });
      const commons = at('wikimedia.org');
      if (commons.length) try {
        const a = await findArtist(name);
        if (a && !a.none) {
          const found = await mediums(a.id, 30000);
          fill(commons, w => { const p = new URL(w.sizes[0][1]).pathname.split('/'); return found.get(fileOf(p[p.indexOf('thumb') + 1 ? p.length - 2 : p.length - 1])); });
        }
      } catch (e) { console.warn(e); }
      for (const [host, from] of [['artic.edu', fromChicago], ['clevelandart.org', fromCleveland], ['metmuseum.org', fromMet]]) {
        const some = at(host);
        if (some.length) try {
          const found = new Map((await from(name)).map(w => [w.sizes[0][1], w.medium]));
          fill(some, w => found.get(w.sizes[0][1]));
        } catch (e) { console.warn(e); }
      }
    }
    return changed;
  }

  async function fromWikimedia(artist) {
    const asked = mediums(artist.id, 5000).catch(e => { console.warn(e); return null; });
    // The named subquery matters: without it this takes a minute for a prolific artist.
    const rows = await sparql(`SELECT ?w ?wLabel ?img ?links ?d ?p ?c WITH {
      SELECT ?w ?links (SAMPLE(?i) AS ?img) WHERE { ?w wdt:P170 wd:${artist.id}; wdt:P18 ?i; wikibase:sitelinks ?links } GROUP BY ?w ?links ORDER BY DESC(?links) LIMIT 240
    } AS %top WHERE {
      INCLUDE %top.
      OPTIONAL { ?w p:P571 ?s. ?s psv:P571 ?v. ?v wikibase:timeValue ?d; wikibase:timePrecision ?p. OPTIONAL { ?s pq:P1480 ?c } }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,fr,de,nl,it,es,pt,ja" }
    }`);
    rows.sort((a, b) => b.links.value - a.links.value);
    const works = new Map(), files = new Set();
    for (const r of rows) {
      const file = decodeURIComponent(r.img.value.split('/').pop()).replace(/_/g, ' ');
      if (works.has(r.w.value) || files.has(file)) continue;
      files.add(file);
      const title = r.wLabel?.value || '';
      works.set(r.w.value, {
        qid: r.w.value.split('/').pop(), file, title: /^Q\d+$/.test(title) || !title ? 'Untitled' : title, artist: artist.name, year: yearOf(r.d?.value),
        date: dateText(r.d?.value, +r.p?.value, r.c?.value.endsWith('Q5727902')), rank: +r.links.value,
      });
    }
    const found = await asked;
    if (found) for (const w of works.values()) w.medium = found.get(w.qid) || '';
    const list = [...works.values()], info = new Map(), batches = [];
    for (let i = 0; i < list.length; i += 50) batches.push(list.slice(i, i + 50));
    await Promise.allSettled(batches.map(async b => {
      const { query } = await getJSON(q('https://commons.wikimedia.org/w/api.php', {
        action: 'query', format: 'json', origin: '*', prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: 960, titles: b.map(w => 'File:' + w.file).join('|'),
      }));
      const back = new Map((query.normalized || []).map(n => [n.to, n.from]));
      for (const p of Object.values(query.pages)) if (p.imageinfo) info.set((back.get(p.title) || p.title).slice(5), p.imageinfo[0]);
    }));
    if (!info.size) return measure(list.slice(0, 60));
    return list.flatMap(w => {
      let i = info.get(w.file);
      if (!i || !/jpeg|png|tiff|webp/.test(i.mime)) return [];
      i = { ...i, url: i.url.split('?')[0], thumburl: i.thumburl.split('?')[0] }; // no tracking tags in saved addresses
      // Widths Wikimedia keeps ready-made; other widths can be refused.
      const sizes = i.width > 960 ? [960, 1280, 1920, 3840].filter(s => s < i.width).map(s => [s, i.thumburl.replace(/960px-(?!.*960px-)/, s + 'px-')]) : [];
      if (!/tiff/.test(i.mime) && i.width <= 5000) sizes.push([i.width, i.url]);
      return sizes.length ? [{ ...w, ar: i.width / i.height, long: Math.max(i.width, i.height), sizes,
        thumb: i.width > 960 ? i.thumburl.replace(/960px-(?!.*960px-)/, '330px-') : sizes[0][1] }] : [];
    });
  }

  // When Commons won't describe its files, work out the addresses and measure the pictures themselves.
  async function measure(list) {
    const out = [], queue = [...list.entries()];
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let next; (next = queue.shift());) {
        const [n, w] = next, file = w.file.replace(/ /g, '_'), h = md5(file), name = encodeURIComponent(file);
        if (!/\.(jpe?g|png)$/i.test(file)) continue;
        const at = s => `https://upload.wikimedia.org/wikipedia/commons/thumb/${h[0]}/${h.slice(0, 2)}/${name}/${s}px-${name}`;
        try {
          const im = new Image(); im.src = at(960); await im.decode();
          out[n] = { ...w, ar: im.naturalWidth / im.naturalHeight, long: 1920, thumb: at(960), sizes: [960, 1920, 3840].map(s => [s, at(s)]) };
        } catch {}
      }
    }));
    return out.filter(Boolean);
  }
  // Commons files live in folders named by the MD5 of the file name.
  function md5(text) {
    const b = [...new TextEncoder().encode(text)], bits = b.length * 8, rot = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    b.push(128); while (b.length % 64 !== 56) b.push(0);
    for (let i = 0; i < 8; i++) b.push(i < 4 ? (bits >>> (8 * i)) & 255 : 0);
    let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let o = 0; o < b.length; o += 64) {
      const m = Array.from({ length: 16 }, (_, i) => b[o + i * 4] | b[o + i * 4 + 1] << 8 | b[o + i * 4 + 2] << 16 | b[o + i * 4 + 3] << 24);
      let [A, B, C, D] = h;
      for (let i = 0; i < 64; i++) {
        const k = i >> 4;
        const f = [(B & C) | (~B & D), (D & B) | (~D & C), B ^ C ^ D, C ^ (B | ~D)][k], g = [i, 5 * i + 1, 3 * i + 5, 7 * i][k] % 16;
        const x = (A + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + m[g]) | 0, r = rot[k * 4 + i % 4];
        [A, D, C, B] = [D, C, B, (B + (x << r | x >>> (32 - r))) | 0];
      }
      h = h.map((v, i) => (v + [A, B, C, D][i]) | 0);
    }
    return h.map(v => [0, 8, 16, 24].map(s => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
  }

  // Museums file copies and followers under the master's name; leave those out.
  const isBy = (credit, name) => {
    if (!credit || /\b(after|follower|workshop|circle|school|attributed|imitator|copy|style|manner|formerly)\b/i.test(credit)) return false;
    const c = plain(credit).split(' '), n = plain(name).split(' ');
    return n.every(t => c.includes(t)) || (c.length > 1 && c.every(t => n.includes(t)));
  };

  async function fromChicago(name) {
    const { data } = await getJSON(q('https://api.artic.edu/api/v1/artworks/search', {
      q: name, 'query[term][is_public_domain]': 'true', limit: 80, fields: 'title,medium_display,date_display,date_start,artist_title,image_id,thumbnail',
    }));
    const works = data.filter(d => d.image_id && d.thumbnail?.width && isBy(d.artist_title, name)).map(d => ({
      title: d.title, artist: name, medium: cap(d.medium_display || ''), date: d.date_display || '', year: d.date_start, ar: d.thumbnail.width / d.thumbnail.height,
      long: Math.max(d.thumbnail.width, d.thumbnail.height), thumb: `https://www.artic.edu/iiif/2/${d.image_id}/full/400,/0/default.jpg`,
      sizes: [843, 1686].filter(s => s <= d.thumbnail.width).map(s => [s, `https://www.artic.edu/iiif/2/${d.image_id}/full/${s},/0/default.jpg`]),
    })).filter(w => w.sizes.length);
    if (!works.length) return works;
    const im = new Image(); im.src = works[0].thumb;
    await im.decode(); // Chicago sometimes refuses pictures to other sites; if so, leave its works out
    return works;
  }

  async function fromCleveland(name) {
    const { data } = await getJSON(q('https://openaccess-api.clevelandart.org/api/artworks/', { artists: name, has_image: 1, cc0: 1, limit: 80 }));
    return data.filter(d => d.images?.web && d.creators?.some(c => isBy(c.description?.split('(')[0], name) && !/after|follower|workshop/i.test(c.qualifier || ''))).map(d => {
      const sizes = [d.images.web, d.images.print].filter(Boolean).map(i => [+i.width, i.url]);
      const big = d.images.print || d.images.web;
      return { title: d.title, artist: name, medium: cap(d.technique || ''), date: d.creation_date || '', year: d.creation_date_earliest, ar: big.width / big.height, long: Math.max(big.width, big.height), sizes, thumb: d.images.web.url, qid: qid(d.external_resources?.wikidata) };
    });
  }

  async function fromMet(name) {
    const api = 'https://collectionapi.metmuseum.org/public/collection/v1/';
    const { objectIDs } = await getJSON(q(api.replace('v1/', 'v1.1/') + 'search', { artistOrCulture: true, hasImages: true, q: name, offset: 0, limit: 40 }));
    const got = await Promise.allSettled((objectIDs || []).slice(0, 40).map(async id => {
      const d = await getJSON(api + 'objects/' + id);
      if (!d.isPublicDomain || !d.primaryImage || d.artistPrefix || !isBy(d.artistDisplayName, name)) return null;
      const im = new Image(); // the Met doesn't publish proportions, so measure the small one
      im.src = d.primaryImageSmall || d.primaryImage;
      await im.decode();
      return { title: d.title, artist: name, medium: cap(d.medium || ''), date: d.objectDate || '', year: d.objectBeginDate || null, ar: im.naturalWidth / im.naturalHeight, long: 3000, thumb: im.src, qid: qid(d.objectWikidata_URL),
        sizes: [[im.naturalWidth, im.src], [Math.max(3000, im.naturalWidth + 1), d.primaryImage]] };
    }));
    return got.map(g => g.value).filter(Boolean);
  }

  const qid = v => /Q\d+/.exec([v].flat().join(' '))?.[0] || null;
  const sameWork = (a, b) => (a.qid && a.qid === b.qid) || plain(a.title).replace(/^(the|a|an) /, '') === plain(b.title).replace(/^(the|a|an) /, '')
    && (a.year == null || b.year == null || Math.abs(a.year - b.year) <= 3);

  /* Resolves to {artist, works, late}. `works` is best-known first; `late` resolves to
     works from museums that were slower than we were willing to wait. */
  async function show(name) {
    let artist = null, main = [], failed = false, shut = 0;
    try { artist = await findArtist(name); } catch (e) { console.warn(e); failed = true; }
    const words = artist ? about(artist).catch(e => { console.warn(e); return null; }) : null;
    const known = artist?.name || name;
    const museums = [fromChicago, fromCleveland, fromMet].map(f => f(known).catch(e => { console.warn(e); shut++; return []; }));
    if (artist && !artist.none) try { main = await fromWikimedia(artist); } catch (e) { console.warn(e); failed = true; }

    const kept = [];
    const add = list => {
      const fresh = [];
      for (const w of list) {
        const twin = kept.find(k => sameWork(k, w));
        if (!twin) { kept.push(w); fresh.push(w); } else if (!twin.medium && w.medium) twin.medium = w.medium;
      }
      return fresh;
    };
    const sharp = main.filter(w => w.long >= 1600);
    if (sharp.length < 12) sharp.push(...main.filter(w => w.long < 1600 && w.long >= 900));
    kept.push(...sharp);
    const famous = sharp.filter(w => w.rank > 0), rest = sharp.filter(w => !w.rank);

    const patience = new Promise(r => setTimeout(r, sharp.length >= 12 ? 1500 : 20000));
    const early = [], late = [];
    await Promise.race([patience, Promise.all(museums.map(m => m.then(l => early.push(...l))))]);
    const inTime = add(early.splice(0));
    // anything pushed into `early` after this point is a late arrival
    const lateDone = Promise.all(museums).then(() => (late.push(...add(early)), late));
    return { artist: artist || { name: inTime[0]?.artist || name }, works: [...famous, ...inTime, ...rest], late: lateDone, words,
      failed: failed || shut === museums.length }; // one museum being shut doesn't mean the search didn't work
  }
  /* Artists with full galleries, for when someone's own work can't be shown. Keys are Wikidata ids
     (movements and kinds of work first, then countries); every name here has plenty of free pictures. */
  const KIN = [[2, {
    'Q39427 Q3505455 Q147516': 'Hieronymus Bosch, Odilon Redon, Henri Rousseau, Giuseppe Arcimboldo', // surrealism, magic realism
    'Q177725 Q217213': 'Wassily Kandinsky, Paul Klee, Claude Monet', // abstract expressionism, action painting
    'Q128115 Q182331': 'Wassily Kandinsky, Piet Mondrian, Paul Klee, Kazimir Malevich', // abstract, op art
    'Q134147': 'Henri de Toulouse-Lautrec, Alphonse Mucha, Hokusai', // pop art
    'Q80113 Q589655': 'Egon Schiele, Edvard Munch, Ernst Ludwig Kirchner, Franz Marc', // expressionism, neo-expressionism
    'Q42934': 'Juan Gris, Robert Delaunay, Paul Cézanne', // cubism
    'Q17514 Q17516': 'Henri de Toulouse-Lautrec, Francisco Goya, Egon Schiele', // graffiti, street art
    'Q2642826 Q10857409 Q749832': 'Winslow Homer, Thomas Eakins, Gustave Courbet', // realism, hyperrealism
    'Q40415': 'Claude Monet, Berthe Morisot, Joaquín Sorolla', // impressionism
    'Q10373653 Q18761202': 'John Singer Sargent, J. M. W. Turner, Winslow Homer', // watercolor
  }], [1, {
    'Q30': 'Winslow Homer, John Singer Sargent, Thomas Eakins, George Bellows',
    'Q145 Q21 Q27': 'J. M. W. Turner, John Constable, James McNeill Whistler',
    'Q408 Q664': 'Arthur Streeton, Tom Roberts, J. M. W. Turner',
    'Q16': 'Tom Thomson, Winslow Homer',
    'Q183': 'Caspar David Friedrich, Franz Marc, August Macke',
    'Q40': 'Gustav Klimt, Egon Schiele',
    'Q142': 'Claude Monet, Paul Cézanne, Edgar Degas',
    'Q29': 'Francisco Goya, Joaquín Sorolla, Diego Velázquez',
    'Q38': 'Caravaggio, Amedeo Modigliani, Canaletto',
    'Q55 Q29999': 'Johannes Vermeer, Vincent van Gogh, Rembrandt',
    'Q31': 'James Ensor, Pieter Brueghel the Elder',
    'Q36': 'Jacek Malczewski, Olga Boznańska',
    'Q159 Q34266 Q15180 Q212': 'Ilya Repin, Isaac Levitan, Ivan Aivazovsky',
    'Q17': 'Hokusai, Hiroshige, Kitagawa Utamaro',
    'Q148 Q13426199 Q865': 'Hokusai, Claude Monet',
    'Q34': 'Anders Zorn, Carl Larsson',
    'Q35 Q20': 'Edvard Munch, Vilhelm Hammershøi',
  }]];
  const ANYONE = 'Claude Monet, John Singer Sargent, Hokusai';

  // For the entrance: everyone above, and more whose galleries are just as full.
  const EVERYONE = [...new Set([...KIN.flatMap(([, group]) => Object.values(group)), ANYONE,
    'Mary Cassatt, Édouard Manet, Pierre-Auguste Renoir, Camille Pissarro, Paul Gauguin, Georges Seurat, John William Waterhouse, Dante Gabriel Rossetti',
    'William Blake, Childe Hassam, Frederic Edwin Church, Maurice Prendergast, Frans Hals, Artemisia Gentileschi, Leonardo da Vinci, Sandro Botticelli',
    'Titian, El Greco, Albrecht Dürer, Suzanne Valadon, Félix Vallotton, Umberto Boccioni, Theo van Doesburg, Paula Modersohn-Becker, Gustave Caillebotte',
    'Pierre Bonnard, Édouard Vuillard, Lawrence Alma-Tadema, Raphael, Jean Siméon Chardin, Albert Bierstadt, Thomas Moran, George Inness, Jan van Eyck',
    'Hans Holbein the Younger, Jacob van Ruisdael, Rachel Ruysch, Élisabeth Vigée Le Brun, Rosa Bonheur, Eugène Delacroix, Jean-Auguste-Dominique Ingres',
    'Peder Severin Krøyer, Ivan Shishkin, Paul Signac, Lovis Corinth, Henry Ossawa Tanner, Akseli Gallen-Kallela, Helene Schjerfbeck, László Mednyánszky, Francisco de Zurbarán',
  ].flatMap(s => s.split(', ')))];

  // Three of them who share the most with this artist.
  async function alike({ id, name }) {
    const score = new Map(), names = s => s.split(', ');
    const rows = !/^Q\d+$/.test(id || '') ? [] : await sparql(`SELECT DISTINCT ?p ?t ?tLabel WHERE {
      VALUES ?p { wdt:P135 wdt:P136 wdt:P106 wdt:P27 wdt:P737 } wd:${id} ?p ?t
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul" } }`).catch(e => { console.warn(e); return []; }); // then anyone will do
    const credit = (n, points) => score.set(n, (score.get(n) || 0) + points);
    const traits = new Set(rows.map(r => r.t.value.split('/').pop()));
    const all = new Set(KIN.flatMap(([, group]) => Object.values(group).flatMap(names)));
    for (const r of rows) if (r.p.value.endsWith('/P737') && all.has(r.tLabel?.value)) credit(r.tLabel.value, 3); // named as an influence
    for (const [points, group] of KIN) for (const [ids, who] of Object.entries(group))
      if (ids.split(' ').some(i => traits.has(i))) names(who).forEach((n, i) => credit(n, points - i * .1));
    names(ANYONE).forEach((n, i) => credit(n, .03 - i * .01));
    return [...score].sort((a, b) => b[1] - a[1]).map(s => s[0]).filter(n => plain(n) !== plain(name)).slice(0, 3);
  }

  return { show, about, alike, addMediums, everyone: EVERYONE };
})();
