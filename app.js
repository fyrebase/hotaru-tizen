// Hotaru for Samsung TVs: a TizenBrew app module that browses and plays a Plex server.
// No build step, so the syntax has to run on Tizen 4's Chromium 56: no `?.`, `??`, object
// spread, `.at()`, or trailing commas in calls.

// `account`: the account's own token, for plex.tv's metadata (a person's bio), which doesn't
// take the server's token when the server is shared.
const cfg = { server: '', name: '', token: '', account: '' };
// boot() gives each install its own identifier, which plex.tv lists as a device of the account.
const CLIENT = { 'X-Plex-Client-Identifier': 'hotaru-tv', 'X-Plex-Product': 'Hotaru' };
const PLEX_TV = 'https://plex.tv/api/v2';

// Everything rides in the query, not headers: a custom header makes every request a CORS preflight.
function withParams(base, params) {
  const u = new URL(base);
  Object.keys(params).forEach((k) => u.searchParams.set(k, params[k]));
  return u.href;
}

const url = (path, params) => withParams(cfg.server + path, Object.assign({}, params, { 'X-Plex-Token': cfg.token }, CLIENT));

async function getJson(href, method) {
  const r = await fetch(href, { method: method || 'GET', headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('Plex answered ' + r.status);
  return r.json();
}

const plexTv = (path, params, method) => getJson(withParams(PLEX_TV + path, Object.assign({}, params, CLIENT)), method);

async function list(path) {
  const mc = (await getJson(url(path))).MediaContainer;
  const items = (mc.Directory || []).concat(mc.Metadata || []);
  const folders = recentFolders(path, mc.viewGroup);
  if (folders) items.unshift.apply(items, folders);
  if (path.endsWith(RECENT)) return Promise.all(oneEachShow(items).map(upNext));
  return path.endsWith(ADDED) ? oneEachShow(items) : items;
}

// A finished episode's card moves on to the episode after it, so OK plays what's next rather than
// the end credits again. An episode part way through, even a rewatch, stays put and resumes.
// One lookup per finished show, all at once; a failed one, or the show's last episode, leaves
// the card as it was. The lookup is of the episode's season, a dozen or so episodes; only after
// a season's last is it of the whole show, hundreds for a long one, as the Mac app always asks.
async function upNext(ep) {
  if (!ep.grandparentRatingKey || !ep.viewCount || ep.viewOffset) return ep;
  const next = await nextEpisode(ep);
  if (!next) return ep;
  return Object.assign(next, { thumb: ep.thumb, label: ep.label, sub: 'Next: ' + heading(next)[1] });
}

// A card's title and the detail under it. In a season, an episode is "Episode 2" over its
// title, which would be cut off as the card's title. Under a show's name, as in Recently
// Played, it's "S1 · E2 · Title". A card the app makes itself brings its own `sub`.
function label(item) {
  if (item.label) return [item.label, item.sub || heading(item)[1]];
  if (item.sub) return [item.title, item.sub];
  if (item.type === 'episode' && item.index != null) return ['Episode ' + item.index, item.title];
  return [item.title, item.type === 'episode' ? heading(item)[1] : item.year];
}

// Wrapped text never ends on a lone word (DESIGN.md): the last two words share a no-break space.
const noOrphan = (text) => text.replace(/ (\S+)$/, '\u00a0$1');

// The episode after `ep`, or null after the show's last.
async function nextEpisode(ep) {
  const eps = (path) => list('/library/metadata/' + path).catch(() => []);
  return (ep.parentRatingKey && nextAfter(await eps(ep.parentRatingKey + '/children'), ep)) || nextAfter(await eps(ep.grandparentRatingKey + '/allLeaves'), ep);
}

function nextAfter(eps, ep) {
  const at = eps.findIndex((e) => e.ratingKey === ep.ratingKey);
  return at < 0 ? null : eps[at + 1] || null;
}

// Most recently watched first; the filter drops never-watched items.
const RECENT = 'sort=lastViewedAt:desc&lastViewedAt%3E%3E=0&X-Plex-Container-Start=0&X-Plex-Container-Size=100';

// Newest first: for a TV library, newest episodes, so a show with a new one comes up with it.
const ADDED = 'sort=addedAt:desc&X-Plex-Container-Start=0&X-Plex-Container-Size=100';

// A movie or TV library's "all" listing opens with Recently Played and Recently Added folders.
// Shows are listed by episode, so each entry says where you are in the show, or what's new in it.
function recentFolders(path, viewGroup) {
  const id = /^\/library\/sections\/(\w+)\/all$/.exec(path);
  const type = { movie: 1, show: 4 }[viewGroup];
  if (!id || !type) return null;
  const all = `/library/sections/${id[1]}/all?type=${type}&`;
  return [
    { title: 'Recently Played', icon: 'history', key: all + RECENT },
    { title: 'Recently Added', icon: 'calendarPlus', key: all + ADDED }
  ];
}

// One card per show, its latest episode, under the show's name and poster: episode stills are 16:9.
function oneEachShow(items) {
  const seen = {};
  return items.filter((i) => {
    const show = i.grandparentRatingKey;
    if (!show) return true;
    if (seen[show]) return false;
    seen[show] = true;
    i.thumb = i.grandparentThumb || i.thumb;
    i.label = i.grandparentTitle;
    return true;
  });
}

// Lucide icons: for cards with no artwork, and on action buttons.
const lucide = (paths) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
  paths +
  '</svg>';
const ICONS = {
  history: lucide('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>'),
  play: lucide('<polygon points="6 3 20 12 6 21 6 3"/>'),
  rotateCcw: lucide('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'),
  calendarPlus: lucide('<path d="M8 2v4"/><path d="M16 2v4"/><path d="M21 13V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8"/><path d="M3 10h18"/><path d="M16 19h6"/><path d="M19 16v6"/>'),
  check: lucide('<path d="M20 6 9 17l-5-5"/>'),
  eye: lucide('<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>'),
  eyeClosed: lucide('<path d="m15 18-.722-3.25"/><path d="M2 8a10.645 10.645 0 0 0 20 0"/><path d="m20 15-1.726-2.05"/><path d="m4 15 1.726-2.05"/><path d="m9 18 .722-3.25"/>'),
  settings2: lucide('<path d="M20 7h-9"/><path d="M14 17H5"/><circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>'),
  monitorPlay: lucide('<path d="M15.033 9.44a.647.647 0 0 1 0 1.12l-4.065 2.352a.645.645 0 0 1-.968-.56V7.648a.645.645 0 0 1 .967-.56z"/><path d="M12 17v4"/><path d="M8 21h8"/><rect x="2" y="3" width="20" height="14" rx="2"/>'),
  captions: lucide('<rect width="18" height="14" x="3" y="5" rx="2" ry="2"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>'),
  trash: lucide('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>'),
  server: lucide('<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><path d="M6 6h.01M6 18h.01"/>')
};

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const tags = (list, n) => (list || []).slice(0, n).map((t) => t.tag).join(', ');

// Shows and seasons: "12 episodes", or "5 of 12 watched" part way through.
function episodes(a) {
  const n = a.leafCount;
  if (n == null) return '';
  const w = a.viewedLeafCount || 0;
  return w === 0 || w >= n ? plural(n, 'episode') : w + ' of ' + n + ' watched';
}

// Watched to the end; a show or season when every episode is (Item::watched in the Mac app).
function watched(a) {
  return a.leafCount != null ? a.leafCount > 0 && (a.viewedLeafCount || 0) >= a.leafCount : (a.viewCount || 0) > 0;
}

// Episodes and movies, and the shows and seasons holding them; not libraries or folders.
const canMarkWatched = (a) => !!a.ratingKey && (a.leafCount != null || !!a.Media);

// Mirrors on the item what scrobbling does on the server, so its menu and resume point follow at
// once; a show or season marks all its episodes.
function setWatched(a, on) {
  if (a.leafCount != null) a.viewedLeafCount = on ? a.leafCount : 0;
  else a.viewCount = on ? 1 : 0;
  a.viewOffset = 0;
}

// The facts line on a page: "2021 · TV-14 · 2 seasons · ★ 8.1 · Animation, Action".
function facts(a) {
  const m = Math.floor((a.duration || 0) / 60000);
  const runtime = a.type === 'movie' && m && (m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm');
  return [
    a.year,
    a.contentRating,
    runtime,
    a.type === 'show' && a.childCount && plural(a.childCount, 'season'),
    a.type === 'season' && episodes(a),
    a.audienceRating && '★ ' + a.audienceRating.toFixed(1),
    tags(a.Genre, 3)
  ]
    .filter(Boolean)
    .join(' · ');
}

function credits(a) {
  const by = (word, names) => names && word + ' ' + names;
  return [a.studio, by('Directed by', tags(a.Director, 2)), by('Written by', tags(a.Writer, 2)), by('Starring', tags(a.Role, 4))]
    .filter(Boolean)
    .join('  ·  ');
}

// A server's addresses, best first: on the network before remote, relayed last. A local HTTPS
// address is a plex.direct name, which some routers' DNS refuses to resolve to a private
// address, so its plain IP over HTTP follows it.
function candidates(connections) {
  const rank = (c) => (c.relay ? 2 : 0) + (c.local ? 0 : 1);
  return connections
    .slice()
    .sort((a, b) => rank(a) - rank(b))
    .reduce((out, c) => out.concat(c.uri, c.local && c.protocol === 'https' ? ['http://' + c.address + ':' + c.port] : []), []);
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// No AbortController before Chromium 66, so a slow address is outwaited rather than cancelled.
const answers = (base) =>
  Promise.race([fetch(base + '/identity').then((r) => r.ok, () => false), sleep(4000).then(() => false)]);

// The account's servers, each at its best address that answered. Every address is tried at
// once, so this takes as long as the slowest, at most 4 s.
async function servers(accountToken) {
  const resources = await plexTv('/resources', { includeHttps: 1, includeRelay: 1, 'X-Plex-Token': accountToken });
  const found = await Promise.all(
    resources
      .filter((r) => r.provides.split(',').includes('server'))
      .map(async (r) => {
        const tries = candidates(r.connections);
        const ok = await Promise.all(tries.map(answers));
        const at = tries[ok.indexOf(true)];
        // The server's own token: for a server shared with the account, the account's isn't accepted.
        return at && { name: r.name, url: at, token: r.accessToken || accountToken };
      })
  );
  return found.filter(Boolean);
}

// Libraries, keyed straight to their "all" listing, under Plex's collage of their latest additions.
// updatedAt in the path changes with the library, so a cached collage never goes stale.
async function sections() {
  return (await list('/library/sections')).map((d) =>
    Object.assign(d, {
      thumb: `/library/sections/${d.key}/composite/${d.updatedAt || 0}?width=480&height=720`,
      key: `/library/sections/${d.key}/all`
    })
  );
}

// 320 wide: a card is 288px at 1920, 305 focused, and every other poster shows smaller.
const poster = (thumb) => url('/photo/:/transcode', { width: 320, height: 480, minSize: 1, url: thumb });
const still = (thumb) => url('/photo/:/transcode', { width: 640, height: 360, minSize: 1, url: thumb });

// The codecs parameter `canPlayType` takes for Plex's codec names. HEVC is asked for at level
// 5.1, 4K's, and as Main 10 when the file is 10-bit, so a "yes" covers the file.
const CODECS = {
  h264: () => 'avc1.640028',
  hevc: (m) => (m.videoProfile === 'main 10' ? 'hvc1.2.4.L153.B0' : 'hvc1.1.6.L153.B0'),
  aac: () => 'mp4a.40.2',
  ac3: () => 'ac-3',
  eac3: () => 'ec-3',
  mp3: () => 'mp4a.69',
  flac: () => 'fLaC',
  opus: () => 'Opus',
  alac: () => 'alac'
};

// The type `canPlayType` takes for each container Plex names.
const CONTAINERS = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', mkv: 'video/x-matroska' };

// Whether the player says it can play the file as it is, sound included: Chrome plays an MP4 with
// AC-3 sound in silence, where the TV plays it whole. `canPlay` is the video element's
// canPlayType, passed in so this needs no DOM. A "yes" can still be wrong, MKV above all, so
// `play` falls back to Plex when a file played this way fails to start.
function directPlay(m, canPlay) {
  const p = m && m.Part && m.Part[0];
  const type = p && CONTAINERS[p.container];
  if (!type) return false;
  const codecs = [m.videoCodec, m.audioCodec].filter(Boolean).map((c) => CODECS[c] && CODECS[c](m));
  return codecs.length > 0 && codecs.every(Boolean) && canPlay(type + '; codecs="' + codecs.join(', ') + '"') !== '';
}

// Plays straight off the server what the player can take as it is; anything else, or anything
// with `viaPlex`, Plex remuxes to HLS, re-encoding only what the profile can't take. `session` is
// the HLS session to stop afterwards.
// ponytail: the Safari profile, as on the Mac, re-encodes HEVC; a Tizen profile could pass HEVC
// through what the player can't take whole, such as DTS sound.
function stream(item, canPlay, viaPlex) {
  const m = (item.Media || [])[0];
  if (!viaPlex && directPlay(m, canPlay)) return { src: url(m.Part[0].key) };
  const session = Date.now().toString(16) + Math.random().toString(16).slice(2, 8);
  const src = url('/video/:/transcode/universal/start.m3u8', {
    path: '/library/metadata/' + item.ratingKey,
    mediaIndex: 0,
    partIndex: 0,
    protocol: 'hls',
    fastSeek: 1,
    directPlay: 0,
    directStream: 1,
    directStreamAudio: 1,
    location: 'lan',
    // Not X-Plex-Session-Identifier: equal to `session` it makes PMS answer 400.
    session,
    'X-Plex-Platform': 'Safari'
  });
  return { src, session };
}

// Show, then "S1 · E2 · Title" for an episode; title, then year for anything else.
function heading(item) {
  if (!item.grandparentTitle) return [item.title, item.year || ''];
  const ep = [item.parentIndex != null && 'S' + item.parentIndex, item.index != null && 'E' + item.index, item.title];
  return [item.grandparentTitle, ep.filter(Boolean).join(' · ')];
}

const $ = (id) => document.getElementById(id);
const stack = []; // pages browsed into: { title, key, at }, the libraries first
let playing = null; // { item, session, hls }
let osdTimer;
let seekTo = null; // where Left, Right, Rew and FF are taking playback, until it seeks there
let seekTimer;

// A title set as a poster sets it: a lead-in small on a line of its own, either everything up to
// a colon ("Star Wars:") or a leading article ("The"), and the rest balanced over up to three
// lines, never breaking after a little word like "of". Each line is { text, small }.
// LINE is characters per line by eye for Anton SC at 160px, about 1290px of the 1424px beside
// the poster; a line of wide letters that still overflows shrinks the title to fit (fitTitle()).
const LITTLE = ['a', 'an', 'the', 'of', 'and', '&', 'in', 'on', 'to', 'for', 'at', 'or', 'by', 'with', 'from'];
const LINE = 22;
function titleLines(title) {
  const words = title.split(/\s+/).filter(Boolean);
  const colon = words.findIndex((w, i) => /:$/.test(w) && i < words.length - 1);
  const lead = colon >= 0 ? colon + 1 : words.length > 1 && /^(a|an|the)$/i.test(words[0]) ? 1 : 0;
  const rest = words.slice(lead);
  const len = (line) => line.join(' ').length;
  const cost = (lines) =>
    Math.max.apply(null, lines.map(len)) +
    lines.slice(0, -1).reduce((n, l) => n + (LITTLE.includes(l[l.length - 1].toLowerCase()) ? 100 : 0), 0);
  // Every way to break `ws` into `k` lines, the cheapest kept.
  const split = (ws, k) => {
    if (k === 1) return [ws];
    let best = null;
    for (let i = 1; i <= ws.length - k + 1; i++) {
      const lines = [ws.slice(0, i)].concat(split(ws.slice(i), k - 1));
      if (!best || cost(lines) < cost(best)) best = lines;
    }
    return best;
  };
  const k = Math.min(rest.length, Math.ceil(len(rest) / LINE), 3);
  const lines = rest.length ? split(rest, Math.max(k, 1)) : [];
  return (lead ? [{ text: words.slice(0, lead).join(' '), small: true }] : []).concat(
    lines.map((l) => ({ text: l.join(' '), small: false }))
  );
}

// The overlay's title shrinks, all its lines together, until its widest fits rather than end in
// "…". Measured once its face has loaded, as Anton SC comes from Google Fonts: loaded here, as
// fonts.ready can settle before the title's first layout asks for it. Without the face, as on a
// TV offline, it measures the fallback.
function fitTitle() {
  const t = $('osd-title');
  t.style.fontSize = '';
  const fit = () => {
    const over = Math.max.apply(null, Array.from(t.children).map((d) => d.scrollWidth / (d.clientWidth || 1)));
    if (over > 1) t.style.fontSize = Math.floor(parseFloat(getComputedStyle(t).fontSize) / over) + 'px';
  };
  document.fonts.load('160px "Anton SC"').then(fit, fit);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

const status = (text) => {
  $('status').textContent = text;
};

// A listing, and for a movie, show or season the item itself, which carries its details and
// backdrop. A movie's page lists nothing else.
async function load(path) {
  const id = /^\/library\/metadata\/(\d+)(\/.*)?$/.exec(path);
  if (!id) return { items: await list(path) };
  if (!id[2]) {
    const item = (await list(path))[0];
    return { items: [], about: item, cast: item && item.Role ? item : null };
  }
  // A show's seasons, a season's episodes, or all a show's episodes: the listing has a line of
  // summary at most, so fetch the item it lists too.
  const both = await Promise.all([list(path), list('/library/metadata/' + id[1])]);
  const about = both[1][0];
  // A season's page also lists its show's seasons, to switch between them, and its show's cast,
  // which Plex keeps on the show.
  const parent = about.type === 'season' && '/library/metadata/' + about.parentRatingKey;
  const more = parent && (await Promise.all([list(parent + '/children').catch(() => []), about.Role ? [] : list(parent).catch(() => [])]));
  const show = more && more[1][0];
  const cast = about.Role ? about : show && show.Role ? show : null;
  return { items: both[0], about: about, cast: cast, seasons: more && more[0].filter((s) => s.type === 'season') };
}

// A person's page: their bio and filmography from Plex's online metadata, with their films in
// the library the movie came from. Bio and filmography are left out when they can't be had: no
// account token from an older sign-in, or plex.tv not answering. Plex Discover isn't
// documented: this is how Plex's web app asks it, as Plezy (github.com/edde746/plezy) captured,
// by the cast entry's tagKey. The server's own /library/people/<id> has neither.
async function loadPerson(page) {
  const r = page.person;
  const discover = (path) =>
    getJson(withParams('https://discover.provider.plex.tv/library/people/' + r.tagKey + path, { 'X-Plex-Token': cfg.account }))
      .then((j) => j.MediaContainer);
  const known = cfg.account && r.tagKey;
  const bio = known ? discover('').then((mc) => (mc.Metadata || [])[0] || {}, () => ({})) : Promise.resolve(null);
  // Grouped as Discover groups them: Actor, Director, Writer and so on.
  const credits = known ? discover('/credits').then((mc) => mc.CreditGroup || [], () => []) : Promise.resolve([]);
  const films = list('/library/sections/' + page.section + '/all?' + (r.filter || 'actor=' + r.id)).catch(() => []);
  const all = await Promise.all([films, bio, credits]);
  return { items: all[0], person: { role: r, bio: all[1], credits: all[2] } };
}

// One of a person's filmography groups as a list, a line a title: its year, the title and the
// part they played. Only to read: nothing in it takes focus, so the D-pad scrolls through it a
// screenful at a time (move()). A title in the library is lit, matched by Plex's guid, which the
// library and Discover share; it's among the cards above, to open from there.
function creditList(group, owned) {
  const box = el('div', 'credits');
  const seen = {};
  (group.Credit || []).forEach((c) => {
    // One title, sent as an object, though Plex sends most such things as a list of one.
    const m = Array.isArray(c.Metadata) ? c.Metadata[0] : c.Metadata;
    if (!m || seen[m.guid || m.title]) return;
    seen[m.guid || m.title] = true;
    const mine = m.guid && owned.filter((i) => i.guid === m.guid)[0];
    const b = el('div', mine ? 'credit on' : 'credit');
    b.append(el('span', 'year', m.year ? String(m.year) : ''), el('span', 'title', m.title), el('span', 'part', c.role || ''));
    box.append(b);
  });
  return box;
}

function openPerson(r, about) {
  const top = stack[stack.length - 1];
  remember(top);
  stack.push({ title: r.tag, person: r, section: about.librarySectionID });
  show(stack[stack.length - 1]);
}

// The head of a person's page, laid out as a movie's details: their photo where the poster goes,
// then the part they played in the movie they were opened from, and the bio.
function personBlock(p) {
  const box = el('div', 'about');
  box.append(face(p.role, 'face big'));
  const text = el('div', 'about-text');
  text.append(el('div', 'person-name', p.role.tag));
  if (p.role.role) text.append(el('div', 'dim', 'As ' + p.role.role));
  if (p.bio && lifeLine(p.bio)) text.append(el('div', 'dim', lifeLine(p.bio)));
  // The whole bio, however long. The page opens at its top, the first film card being its first
  // focusable (focusCard()).
  if (p.bio && p.bio.summary) text.append(el('div', 'bio', noOrphan(p.bio.summary)));
  if (!p.bio) text.append(el('div', 'dim', 'Choose Switch server, under Settings, Plex, to show biographies.'));
  box.append(text);
  return box;
}

// "Born 5 June 1971 in Boston, Massachusetts, USA", and when they died; Plex Discover's dates
// are "1971-06-05". In the TV's own language and date order, read as UTC so the day stays put.
function lifeLine(bio) {
  const day = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const place = (bio.birthPlace || '').trim();
  const born = bio.bornAt ? 'Born ' + day(bio.bornAt) + (place ? ' in ' + place : '') : place && 'Born in ' + place;
  return [born, bio.diedAt && 'Died ' + day(bio.diedAt)].filter(Boolean).join(' · ');
}

async function show(page) {
  $('logo').hidden = page !== stack[0];
  $('browse').classList.toggle('home', page === stack[0]);
  // A person's name heads their bio instead (personBlock()).
  $('title').textContent = page.person ? '' : page.title;
  status('');
  const grid = $('grid');
  grid.classList.remove('in');
  backdrop(null);
  if (page.data && page.changes === changes && Date.now() - page.loaded < FRESH) {
    // Clear at once, not faded out, so render() fades the page in from nothing.
    grid.style.transition = 'none';
    void grid.offsetWidth;
    grid.style.transition = '';
    return render(page);
  }
  busy(true);
  try {
    page.data = page.person ? await loadPerson(page) : page.key ? await load(page.key) : await home();
  } catch (e) {
    await busy(false);
    return status(e.message);
  }
  page.loaded = Date.now();
  page.changes = changes;
  await busy(false);
  render(page);
}

// Back shows a page from what it fetched before, without asking Plex again: a library's listing
// is megabytes to fetch and parse. Only while nothing has been played or marked here since
// (`changes`), which a page's counts and Continue Watching follow, and for FRESH ms, so what
// other people add or watch turns up.
const FRESH = 5 * 60000;
let changes = 0;

// The spinner over whatever is loading, a page or the video (DESIGN.md): only once the load has
// taken 0.3s, so a quick one doesn't flash it, and then up for 0.9s at least. The first page
// after signing in has the breathing logo instead (#browse.launch), always, for 0.9s at least.
// busy(false) resolves as that hold ends and the spinner fades, for the page to fade in with it.
// A load that starts again during the hold keeps the spinner up.
let spinner = null; // { since, wait, done }
async function busy(on) {
  let s = spinner;
  if (on) {
    if (s) return void (s.done = false);
    s = spinner = { since: 0, done: false };
    if ($('browse').classList.contains('launch')) s.since = Date.now();
    else s.wait = setTimeout(() => {
      s.since = Date.now();
      $('spinner').classList.add('in');
    }, 300);
    return;
  }
  if (!s || s.done) return;
  clearTimeout(s.wait);
  s.done = true;
  if (s.since) await sleep(s.since + 900 - Date.now());
  if (spinner !== s || !s.done) return;
  spinner = null;
  $('spinner').classList.remove('in');
  $('browse').classList.remove('launch');
}

// The show's or movie's art, faint behind its page. Two images, so new art loads into the hidden
// one and crossfades with the one showing once it has loaded; none fades the art out.
let backdropWant = '';
function backdrop(art) {
  const imgs = Array.from(document.querySelectorAll('.backdrop'));
  // Full size on the home page, where it shows at 60%; behind any other page it's at 15%, where
  // half size looks the same and is a quarter as much to decode.
  const w = $('browse').classList.contains('home') ? 1920 : 960;
  const src = art ? url('/photo/:/transcode', { width: w, height: (w * 9) / 16, minSize: 1, url: art }) : '';
  backdropWant = src;
  if (!src) return imgs.forEach((i) => i.classList.remove('in'));
  const shown = imgs.filter((i) => i.classList.contains('in'))[0];
  if (shown && shown.getAttribute('src') === src) return;
  const next = imgs.filter((i) => i !== shown)[0];
  // Chromium 56 may not load again what an image already has, so that one shows at once.
  if (next.getAttribute('src') !== src) next.src = src;
  else if (next.complete) reveal(next);
}

// Shows a loaded backdrop, unless other art was asked for while it loaded.
function reveal(img) {
  if (img.getAttribute('src') !== backdropWant) return;
  document.querySelectorAll('.backdrop').forEach((i) => i.classList.toggle('in', i === img));
}

// A card's art loads once the card comes within a screen of view, and unloads once it's three
// screens away, so the TV holds a few screens of art however far a library is browsed. Chromium
// 56 ignores img.loading (Chrome 76 has it), so a library of 1,500 films asked Plex for every
// poster at once, and the TV decoded them all, about 1.4 MB each, while the D-pad moved. The
// gap between the two keeps a card at the edge from loading and unloading as the page moves.
// Cast photos, a row of a few dozen, load at once.
let nearView, farView;
function later(img, src) {
  if (!window.IntersectionObserver) return void (img.src = src);
  if (!nearView) {
    // intersectionRatio, as Chromium 56 has no isIntersecting (Chrome 58 has it).
    const watch = (margin, seen) =>
      new IntersectionObserver((entries) => entries.forEach((e) => seen(e.target, e.intersectionRatio > 0)), { root: $('grid'), rootMargin: margin });
    nearView = watch('100% 0px', (img, near) => {
      if (near && !img.getAttribute('src')) img.src = img.dataset.src;
    });
    farView = watch('300% 0px', (img, near) => {
      if (near || !img.getAttribute('src')) return;
      img.removeAttribute('src');
      // So it fades in again when it's back.
      img.classList.remove('in');
    });
  }
  img.dataset.src = src;
  nearView.observe(img);
  farView.observe(img);
}

// A card for `item`: its poster, or with `wide` its 16:9 still, its title and a line under it.
// `now`: its art loads at once, as in a windowed grid, which holds only the cards near view.
function cardFor(item, wide, now) {
  const card = el('button', wide ? 'card wide' : 'card');
  const img = new Image();
  img.onload = () => img.classList.add('in');
  const src = item.thumb && (wide ? still(item.thumb) : poster(item.thumb));
  if (src && now) img.src = src;
  else if (src) later(img, src);
  const art = el('div', 'art');
  if (item.icon) art.innerHTML = ICONS[item.icon];
  else art.append(img);
  // Left partway: how far, along the art's foot.
  if (item.viewOffset > 0 && item.duration > 0) {
    const bar = el('i', 'progress');
    const fill = el('i');
    fill.style.width = Math.min(100, (100 * item.viewOffset) / item.duration) + '%';
    bar.append(fill);
    art.append(bar);
  }
  const text = label(item);
  card.append(art, el('span', '', text[0]), el('span', 'dim', text[1] ? noOrphan(String(text[1])) : ' '));
  card.onclick = () => open(item);
  card.item = item;
  if (canMarkWatched(item)) {
    // Drawn as the card takes focus (boot()): the only time it shows, and a library is 1,500 cards.
    card.append(el('i', 'corner'));
    card.hold = () => cardMenu(item, card);
  }
  return card;
}

// The home page: the libraries, then a row each of Continue Watching and Recently Added.
async function home() {
  const items = await sections();
  const shelves = await Promise.all([continueWatching(items), recentlyAdded(items)]);
  return {
    items: items,
    shelves: [{ title: 'Continue Watching', items: shelves[0] }, { title: 'Recently Added', items: shelves[1] }]
  };
}

// Each movie and TV library's first 20 by `query` (RECENT or ADDED), as `then` makes them, all
// in one list. A library that fails to answer is left out rather than the home page.
async function fromEachLibrary(libraries, query, then) {
  const lists = libraries.map((lib) => {
    const type = { movie: 1, show: 4 }[lib.type];
    if (!type) return [];
    return list(lib.key + '?type=' + type + '&' + query.replace('Size=100', 'Size=20')).then(then, () => []);
  });
  return [].concat.apply([], await Promise.all(lists));
}

// Home's Continue Watching: of each library's last 20 played, the films left partway and, a card
// a show, the episode left partway or the one after the last watched, most recently played first.
async function continueWatching(libraries) {
  const all = await fromEachLibrary(libraries, RECENT, (items) =>
    Promise.all(oneEachShow(items).map((i) => upNext(i).then((x) => Object.assign(x, { playedAt: i.lastViewedAt }))))
  );
  return all.filter(resumable).sort((a, b) => (b.playedAt || 0) - (a.playedAt || 0));
}

// Home's Recently Added: films, and a card a show for its newest episode, newest first across the
// libraries, as each library's own Recently Added lists them.
async function recentlyAdded(libraries) {
  const all = await fromEachLibrary(libraries, ADDED, oneEachShow);
  return all.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 20);
}

// Worth continuing: left partway, or the next episode after one watched (upNext()).
const resumable = (i) => i.viewOffset > 0 || /^Next: /.test(i.sub || '');

// The home page: behind it, the art of what its rows hold, Continue Watching's and Recently
// Added's, one after another as often as Settings says, from a random start on each visit home,
// which render() makes. It asks Plex for nothing the rows didn't. Brighter than a page's backdrop, and
// shaded toward the foot so the cards stay readable (#browse.home in index.html). It holds while
// a video plays over it.
let homeArtAt = 0;
let homeArtTimer = null;
function homeArt(next) {
  const b = $('browse');
  clearTimeout(homeArtTimer);
  if (!b.classList.contains('home')) return;
  // Each wait read afresh, so a change in Settings takes from the next.
  homeArtTimer = setTimeout(() => homeArt(true), prefValue(prefOf('homeArtSecs')) * 1000);
  if (b.classList.contains('away')) return;
  const d = stack[0].data;
  if (!d || !d.shelves) return;
  const arts = [];
  d.shelves.forEach((shelf) => shelf.items.forEach((i) => {
    // An episode has its show's art.
    const art = i.grandparentArt || i.art;
    if (art && arts.indexOf(art) < 0) arts.push(art);
  }));
  if (!arts.length) return;
  homeArtAt = next ? homeArtAt + 1 : Math.floor(Math.random() * arts.length);
  // Turned off in Settings, it keeps time, so turned back on it shows at the next.
  backdrop(prefValue(prefOf('homeArt')) ? arts[homeArtAt % arts.length] : null);
}

function render(page) {
  const grid = $('grid');
  const d = page.data;
  if (nearView) [nearView, farView].forEach((o) => o.disconnect());
  grid.innerHTML = '';
  virt = null;
  // A person's page has no title, search or seasons to head it, so it starts at the screen's top.
  $('browse').classList.toggle('headless', !!d.person);
  $('browse').classList.toggle('detail', !!d.about);
  grid.scrollTop = 0;
  backdrop(d.about && d.about.art);
  if (page === stack[0]) homeArt(false);
  theme(d.about && (d.about.theme || d.about.parentTheme));
  seasonTabs(d.seasons && d.seasons.length > 1 && d.seasons, d.about);
  if (d.about) grid.append(aboutBlock(d.about));
  if (d.person) grid.append(personBlock(d.person));
  if (d.person && d.items.length) grid.append(el('div', 'season-head films-head', 'In your library'));
  // ponytail: every item fetched at once, though only those near view get cards (virtualGrid());
  // page with X-Plex-Container-Size if a big library's listing is slow to arrive.
  const items = d.items;
  // A library's whole listing gets the letter strip down its side and the search in the header.
  const indexed = /^\/library\/sections\/\w+\/all$/.test(page.key || '');
  grid.classList.toggle('indexed', indexed);
  $('search').hidden = !indexed;
  $('search').value = '';
  // All of a show's episodes come in season order, each season under its name.
  const allEps = /\/allLeaves$/.test(page.key || '');
  let season;
  // A page of nothing but cards, a library or a folder in one, is windowed.
  if (!d.about && !d.person && !d.shelves && items.length) virtualGrid(grid, items, indexed);
  else items.forEach((item) => {
    if (allEps && item.parentIndex !== season) {
      season = item.parentIndex;
      grid.append(el('div', 'season-head', item.parentTitle || 'Season ' + season));
    }
    // A show's or season's episodes show their 16:9 stills; Recently Played keeps to posters.
    grid.append(cardFor(item, d.about && item.type === 'episode'));
  });
  // Home: under the libraries, a row each for what's partway through and what's new.
  (d.shelves || []).forEach((shelf) => {
    if (!shelf.items.length) return;
    const row = el('div', 'cast shelf');
    shelf.items.forEach((item) => row.append(cardFor(item)));
    grid.append(el('div', 'season-head', shelf.title), row);
  });
  // The cast after what the page lists, a show's seasons or a season's episodes; a movie's page
  // lists nothing, so its cast follows its details.
  if (d.cast) grid.append(el('div', 'season-head', 'Cast'), castBlock(d.cast));
  if (d.person) {
    // Discover's Appearances are talk shows, award shows and archive footage, not parts played.
    d.person.credits.filter((g) => g.title !== 'Appearances').forEach((g) => g.Credit && g.Credit.length && grid.append(el('div', 'season-head', g.title), creditList(g, d.items)));
  }
  if (virt && indexed) filter();
  else letters(false);
  if (virt && !indexed) virtDraw();
  if (!d.items.length && !d.about && !d.person) status('Nothing here');
  // A page opens on its first card, or with none, a movie's Play; Back returns to where it was,
  // scrolled as it was at once, not scrolled from the top while the page fades in.
  const back = page.at >= 0 && page.scroll >= 0;
  if (back) {
    grid.scrollTop = page.scroll;
    if (virt) virtSync(page.scroll);
  }
  const was = (virt && page.item != null && virtCard(page.item)) || focusables()[page.at];
  const first = page.at >= 0 ? was : (virt ? virtCard(0) : grid.querySelector('.card')) || focusables()[0];
  if (back) focusStill(first);
  else if (d.person && !(page.at >= 0)) focusStill(first); // a person's page opens at its top, bio first
  else focusCard(first);
  requestAnimationFrame(() => grid.classList.add('in'));
}

// A season's page has its show's seasons top right, "S1", "S2", the one showing a raised key
// (DESIGN.md: a choice in its recessed track). Switching keeps one page on the stack, so Back
// goes to the show. `seasons`: the show's, or false for none.
// ponytail: a long title and a dozen seasons would meet; scroll the track sideways if one does.
function seasonTabs(seasons, current) {
  const track = $('seasons');
  track.innerHTML = '';
  track.hidden = !seasons;
  if (!seasons) return;
  seasons.forEach((s, i) => {
    const on = s.ratingKey === current.ratingKey;
    const b = el('button', on ? 'tab on' : 'tab', s.title.replace(/^Season /, 'S'));
    b.onclick = () => {
      if (on) return;
      stack[stack.length - 1] = { title: s.parentTitle + ' / ' + s.title, key: s.key, at: i };
      show(stack[stack.length - 1]);
    };
    track.append(b);
  });
}

// A show's theme tune, played once from its page and on through its seasons' pages, and stopped
// on leaving the show or playing something. ponytail: half the TV's volume; a setting if it
// sits wrong against shows.
function theme(path) {
  const a = $('theme');
  const src = path ? url(path) : '';
  if (a.getAttribute('src') === src || (!src && !a.hasAttribute('src'))) return;
  if (src) {
    a.src = src;
    a.volume = 0.5;
    a.play().catch(() => {});
  } else {
    a.pause();
    a.removeAttribute('src');
    a.load();
  }
}

// A movie's, show's or season's details, heading its page. A movie's page has nothing else on
// it, so it gets the poster and Play, and room for the whole summary.
function aboutBlock(a) {
  const movie = a.type === 'movie';
  const box = el('div', 'about');
  // The poster as a card has it: lit edge, drop shadow and all (.art).
  if (movie && a.thumb) {
    const img = new Image();
    img.onload = () => img.classList.add('in');
    img.src = poster(a.thumb);
    const art = el('div', 'art');
    art.append(img);
    const frame = el('div', 'about-poster');
    frame.append(art);
    box.append(frame);
  }
  const text = el('div', 'about-text');
  const lines = [
    ['dim', facts(a)],
    ['tagline', a.tagline],
    [movie ? 'summary long' : 'summary', a.summary],
    ['dim credits', credits(a)]
  ];
  lines.forEach((l) => l[1] && text.append(el('div', l[0], noOrphan(l[1]))));
  if (movie && a.Media) {
    const actions = el('div', 'actions');
    if (a.viewOffset > 0) {
      actions.append(key('Resume', 'play', () => play(a)), key('Play from Start', 'rotateCcw', () => play(a, true)));
    } else actions.append(key('Play', 'play', () => play(a)));
    text.append(actions);
  }
  box.append(text);
  return box;
}

// A movie's cast under its details, as its page's metadata lists them: a photo, the name and the
// part, initials where Plex has no photo. The photos come through the server's transcoder, which
// fetches Plex's own at the size shown. One row, everyone in it: each person is a button, so the
// D-pad lands on them like cards, and focusCard() scrolls the row along to the one focused. OK
// opens their page.
function castBlock(movie) {
  const box = el('div', 'cast');
  movie.Role.forEach((r) => {
    const person = el('button', 'person');
    person.append(face(r, 'face'), el('div', '', r.tag), el('div', 'dim', r.role));
    person.onclick = () => openPerson(r, movie);
    box.append(person);
  });
  return box;
}

// A cast entry's photo in its circle, or their initials where Plex has none.
function face(r, cls) {
  const initials = r.tag.split(' ').map((w) => w.charAt(0)).slice(0, 2).join('');
  const box = el('div', cls, r.thumb ? '' : initials);
  if (r.thumb) {
    const img = new Image();
    img.onload = () => img.classList.add('in');
    // At the size shown, 140px in a row and 300px on the person's page: a row can be 50 people,
    // and the TV holds each photo decoded.
    const px = cls === 'face' ? 140 : 300;
    img.src = url('/photo/:/transcode', { width: px, height: px, minSize: 1, url: r.thumb });
    box.append(img);
  }
  return box;
}

// An action button, raised in its own inset track (DESIGN.md).
function key(text, icon, onclick) {
  const track = el('span', 'track');
  const b = el('button', 'key');
  b.innerHTML = icon ? ICONS[icon] : '';
  b.append(text);
  b.onclick = onclick;
  track.append(b);
  return track;
}

// The letter a title files under: its sort title's first, "#" for anything but A to Z, so
// "The Last of Us" files under L.
function letterOf(item) {
  const c = (item.titleSort || item.title || '').charAt(0).toUpperCase();
  return c >= 'A' && c <= 'Z' ? c : '#';
}

// The strip down a library's side: "#" and A to Z, each with titles a button that jumps to the
// first of them, the rest dim. `firsts`: each letter's first card's place in the list, or false
// for no strip.
function letters(firsts) {
  const strip = $('letters');
  strip.innerHTML = '';
  strip.hidden = !firsts;
  if (!firsts) return;
  '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach((l) => {
    const b = el(firsts[l] != null ? 'button' : 'span', '', l);
    b.dataset.letter = l;
    if (firsts[l] != null) b.onclick = () => focusCard(virtCard(firsts[l]));
    strip.append(b);
  });
}

// Whether a word in `text` starts with `q`, both folded; `q` may run across words: "last of".
// Punctuation counts as a word break, so "sugar" finds "(Sugar)".
const matchesWord = (text, q) => (' ' + text.replace(/[^a-z0-9]+/g, ' ')).indexOf(' ' + q.replace(/[^a-z0-9]+/g, ' ')) >= 0;

// Lower case without accents, so "pok" finds "Pokémon".
const fold = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

// Shows the cards with a word in their title that starts with the search ("last" finds "The Last
// of Us", "s" doesn't), all of them when it's empty, and rebuilds the strip from what shows:
// each letter's first card, Plex listing them in sort order.
function filter() {
  const v = virt;
  if (!v) return;
  const q = fold($('search').value.trim());
  v.shown = q ? v.all.filter((e) => matchesWord(e.find, q)) : v.all;
  drawStrip();
  status(v.shown.length ? '' : 'No titles match');
  $('grid').scrollTop = 0;
  virtDraw();
}

// The strip for the cards the search leaves: each letter's first.
function drawStrip() {
  const firsts = {};
  virt.shown.forEach((e, i) => {
    if (e.letter && firsts[e.letter] == null) firsts[e.letter] = i;
  });
  letters(firsts);
}

// A page of nothing but cards keeps in the page only those within a screen of what shows, or of
// where the page is scrolling to. Every card there costs the TV on each D-pad press: with a
// library's 324, a press took 140 ms to draw, against 25 ms on the home page's 32. The cards sit
// in a box as tall as them all, each placed by its row and column, all being one size, so any
// can be there without the rest. `shown` is the list as the search leaves it, each entry
// { item, letter, find }; `cards` those in the page, by their place in `shown` (card.nth).
let virt = null; // { box, all, shown, cards, cols, rowH, target }
function virtualGrid(grid, items, indexed) {
  const all = items.map((item) => {
    const filed = indexed && !!item.ratingKey;
    return { item: item, letter: filed ? letterOf(item) : '', find: filed ? fold(item.title + ' ' + (item.originalTitle || '')) : '' };
  });
  virt = { box: el('div', 'virtual'), all: all, shown: all, cards: {}, target: 0 };
  grid.append(virt.box);
  virtMeasure();
}

// How many cards to a row and how tall a row is, from a card: the stylesheet decides both.
function virtMeasure() {
  const v = virt;
  const probe = v.box.appendChild(cardFor(v.all[0].item, false, true));
  v.cols = Math.max(1, Math.round(v.box.clientWidth / (probe.offsetWidth + 32)));
  v.rowH = probe.offsetHeight + 32;
  probe.remove();
}

// The cards anew, after the search or the measurements change.
function virtDraw() {
  const v = virt;
  Object.keys(v.cards).forEach((i) => v.cards[i].remove());
  v.cards = {};
  v.box.style.height = Math.ceil(v.shown.length / v.cols) * v.rowH + 'px';
  virtSync($('grid').scrollTop);
}

// The card `nth` in the list, made if it isn't in the page.
function virtCard(nth) {
  const v = virt;
  const e = v.shown[nth];
  if (!e) return null;
  if (!v.cards[nth]) {
    const card = (v.cards[nth] = cardFor(e.item, false, true));
    if (e.letter) card.dataset.letter = e.letter;
    place(card, nth);
    v.box.append(card);
  }
  return v.cards[nth];
}

// A windowed grid's card at `nth` in the list, by its row and column.
function place(card, nth) {
  card.nth = nth;
  card.style.left = (100 / virt.cols) * (nth % virt.cols) + '%';
  card.style.top = Math.floor(nth / virt.cols) * virt.rowH + 'px';
}

// The cards to have with the page scrolled to `top`, as [from, to) in the list: the rows on a
// screen `h` tall, and a screen's worth above and below.
const windowOf = (top, h, rowH, cols, n) => [Math.max(0, Math.floor((top - h) / rowH)) * cols, Math.min(n, Math.ceil((top + 2 * h) / rowH) * cols)];

// Brings the page's cards in line with where it's scrolled, and with `target`, where it's about
// to be: a smooth scroll takes a while to get there, and focus moves on before it does. The
// focused card stays whatever happens.
function virtSync(target) {
  const v = virt;
  const grid = $('grid');
  if (target != null) v.target = Math.max(0, Math.min(target, grid.scrollHeight - grid.clientHeight));
  const want = {};
  [grid.scrollTop, v.target].forEach((top) => {
    const w = windowOf(top, grid.clientHeight, v.rowH, v.cols, v.shown.length);
    for (let i = w[0]; i < w[1]; i++) want[i] = true;
  });
  Object.keys(v.cards).forEach((i) => {
    if (want[i] || v.cards[i] === document.activeElement) return;
    v.cards[i].remove();
    delete v.cards[i];
  });
  Object.keys(want).forEach((i) => virtCard(Number(i)));
}

// `nth` moved by whole rows back into a list of `n`, in its column: its top or its last card.
function sameColumn(nth, cols, n) {
  if (nth < 0) return ((nth % cols) + cols) % cols;
  return nth < n ? nth : nth - Math.ceil((nth - n + 1) / cols) * cols;
}

// Lights the strip's letter for the card in focus, so it shows where in the list you are.
function lightLetter(e) {
  const l = e.target.dataset.letter;
  if (l) Array.from($('letters').children).forEach((b) => b.classList.toggle('on', b.dataset.letter === l));
}

// Everything the D-pad can land on in the page: a season's page's seasons, the details' buttons,
// the cards, the strip, then the search. Cards the search hides are left out.
const shown = (selector) => Array.from(document.querySelectorAll(selector)).filter((b) => !b.hidden);
const focusables = () =>
  shown('#seasons button').concat(shown('#grid button'), shown('#letters button'), shown('#search'));

// The D-pad scrolls the page only by moving focus, and a show's details hold nothing to focus.
// So the top row shows the page from its top, details and all, unless details as long as a
// person's bio push it below the screen; anything lower centres in view. The letter strip
// doesn't scroll, so its letters only take focus.
// Focus without scrolling. Chromium 56 ignores focus()'s preventScroll (Chrome 64 has it), so
// whatever focusing scrolls, the page or the cast's row, is put back as it was.
function focusStill(b) {
  if (!b) return;
  const kept = [];
  for (let e = b.parentNode; e && e.nodeType === 1; e = e.parentNode) kept.push([e, e.scrollTop, e.scrollLeft]);
  b.focus({ preventScroll: true });
  kept.forEach((k) => {
    if (k[0].scrollTop !== k[1]) k[0].scrollTop = k[1];
    if (k[0].scrollLeft !== k[2]) k[0].scrollLeft = k[2];
  });
}

// `now`: scroll there at once, not smoothly.
function focusCard(card, now) {
  if (!card) return;
  focusStill(card);
  if (!$('grid').contains(card)) return;
  // Along the cast's row, the one focused stays 80px clear of the screen's edges, as the row's
  // ends are (.cast in index.html).
  const row = card.parentNode;
  if (row.classList.contains('cast')) {
    const r = card.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (r.left < box.left + 80) row.scrollLeft -= box.left + 80 - r.left;
    else if (r.right > box.right - 80) row.scrollLeft += r.right - (box.right - 80);
  }
  const grid = $('grid');
  const r = card.getBoundingClientRect();
  const g = grid.getBoundingClientRect();
  // Where the card's foot would be with the page at its top.
  const footAtTop = r.bottom - g.top + grid.scrollTop;
  // Below the top row: the page's first button, which is in it, ends above this one. A windowed
  // grid's first card may not be in the page, so there it's by the card's place in the list.
  const lower = virt && card.nth != null ? card.nth >= virt.cols : grid.querySelector('button:not([hidden])').getBoundingClientRect().bottom <= r.top;
  if (footAtTop > grid.clientHeight || lower) {
    scrollGrid(grid.scrollTop + (r.top + r.height / 2) - (g.top + grid.clientHeight / 2), now);
  } else scrollGrid(0, now);
}

// Scrolls the page to `top`, smoothly where the browser can, unless `now`. Worked out here, not by
// scrollIntoView({ block: 'center' }): Chromium 56 has neither 'center' nor Element.scrollTo.
function scrollGrid(top, now) {
  const grid = $('grid');
  if (virt) virtSync(top);
  if (grid.scrollTo && !now) grid.scrollTo({ top: top, behavior: 'smooth' });
  else grid.scrollTop = top;
}

// The list's first card, to return to from the search.
const firstCard = () => (virt ? virtCard(0) : shown('#grid button')[0]);

// Where a page was left, for coming back to it: what had focus, and how far it was scrolled.
function remember(page) {
  const cur = document.activeElement;
  page.at = focusables().indexOf(cur);
  // A windowed grid's card by its place in the list, as which cards are in the page changes.
  page.item = virt && cur.nth != null ? cur.nth : null;
  page.scroll = $('grid').scrollTop;
}

function open(item) {
  // A movie gets its page; an episode plays straight from its card.
  if (item.Media && item.type !== 'movie') return play(item);
  const top = stack[stack.length - 1];
  remember(top);
  // A season's page leads with its show. "All episodes" doesn't name the show, but it's opened
  // from the show's own page, whose title is the show.
  const parent = item.parentTitle || (/\/allLeaves$/.test(item.key) && top.title);
  stack.push({ title: parent ? parent + ' / ' + item.title : item.title, key: item.key });
  show(stack[stack.length - 1]);
}

function back() {
  // A search is cleared before the page is left, the TV's keyboard being the only other way.
  if (!$('search').hidden && $('search').value) {
    $('search').value = '';
    filter();
    return focusCard(firstCard());
  }
  if (stack.length > 1) {
    stack.pop();
    show(stack[stack.length - 1]);
  }
  // On the libraries, Back does nothing: holding Back returns to TizenBrew's menu, which
  // TizenBrew handles itself (history.back() from here doesn't reach it).
}

// D-pad: focus moves to the nearest button on screen in that direction, so the details' buttons,
// a grid's short last row and the letter strip need no special cases. Left and right stay
// within what overlaps the focus top to bottom: its row, or from a letter, the cards beside it.
// `now`: scroll at once, not smoothly, as holding Up or Down does (skipPage()).
function move(dir, now) {
  const all = focusables();
  const cur = document.activeElement;
  // A page with nothing to focus at all, a person with no films in the library, only scrolls.
  if (!all.length && (dir === 'up' || dir === 'down')) return scrollGrid($('grid').scrollTop + (dir === 'down' ? 0.8 : -0.8) * $('grid').clientHeight, now);
  if (all.indexOf(cur) < 0) return focusCard(all[0]);
  // What has nothing to focus, a person's bio above their films and their filmography below,
  // Up and Down read through a screenful at a time, keeping a fifth of the last in view: toward
  // the focused card while it's off the screen, and on past the page's first or last card. A
  // step toward the card goes no further than centres it, where moving on to it would anyway.
  const grid = $('grid');
  const step = 0.8 * grid.clientHeight;
  if ((dir === 'up' || dir === 'down') && grid.contains(cur)) {
    const r = cur.getBoundingClientRect();
    const g = grid.getBoundingClientRect();
    const centred = grid.scrollTop + (r.top + r.height / 2) - (g.top + grid.clientHeight / 2);
    if (dir === 'down' && r.bottom > g.bottom) return scrollGrid(Math.min(grid.scrollTop + step, centred), now);
    if (dir === 'up' && r.top < g.top) return scrollGrid(Math.max(grid.scrollTop - step, centred), now);
  }
  // Up and Down keep to the side focus is on, the strip or the page; Left and Right cross.
  const strip = $('letters');
  const side = (b) => dir === 'left' || dir === 'right' || strip.contains(b) === strip.contains(cur);
  const others = all.filter((b) => b !== cur && side(b)).map((b) => [b, b.getBoundingClientRect()]);
  const to = nearest(cur.getBoundingClientRect(), others, dir);
  if (!to && dir === 'left') return openSettings();
  if (!to && dir === 'up' && grid.contains(cur)) return scrollGrid(Math.max(0, grid.scrollTop - step), now);
  if (!to && dir === 'down' && grid.contains(cur)) return scrollGrid(grid.scrollTop + step, now);
  // Into the seasons, focus lands on the one showing, wherever the page's focus was.
  const tabs = $('seasons');
  const target = to && tabs.contains(to) && !tabs.contains(cur) ? tabs.querySelector('.on') : to;
  focusCard(target, now);
  if (target && target.classList.contains('card')) land(target, dir);
}

// Focus moved onto a card by the D-pad: the card tilts back from the way it came and settles,
// and a band of light sweeps across its art the same way, the Mac app's glimmer (glimmer() in
// its src/main.rs, switched off there). Both are transforms only, which Chromium 56 composites.
// Each can be turned off in Settings, General.
function land(card, dir) {
  card.classList.remove('go-left', 'go-right', 'go-up', 'go-down');
  void card.offsetWidth; // so the tilt starts again on a card it ran on before
  if (prefValue(prefOf('cardTilt'))) card.classList.add('go-' + dir);
  if (!prefValue(prefOf('cardGlimmer'))) return;
  const art = card.querySelector('.art');
  const old = art.querySelector('.glint');
  if (old) old.remove();
  const glint = el('i', dir === 'left' ? 'glint back' : 'glint');
  glint.addEventListener('animationend', () => glint.remove());
  art.append(glint);
}

// The candidate (as [thing, rect]) nearest `from` in `dir`, weighing distance off the line of
// travel double, so the next card in a row beats a nearer one in the next row.
function nearest(from, candidates, dir) {
  const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const a = mid(from);
  let best = null;
  let bestScore = Infinity;
  candidates.forEach((c) => {
    const b = mid(c[1]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const across = dir === 'left' || dir === 'right';
    const along = { left: -dx, right: dx, up: -dy, down: dy }[dir];
    const overlaps = c[1].top < from.top + from.height && c[1].top + c[1].height > from.top;
    if (along <= 1 || (across && !overlaps)) return;
    const score = along + 2 * Math.abs(across ? dy : dx);
    if (score < bestScore) [best, bestScore] = [c[0], score];
  });
  return best;
}

// `fromStart`: ignore the item's resume point. `viaPlex`: never straight off the server.
function play(item, fromStart, viaPlex) {
  const v = $('video');
  theme(null);
  const s = stream(item, (type) => v.canPlayType(type), viaPlex);
  // `tracks` stays null until the item's subtitle tracks are known; `track` -1 is off.
  const p = (playing = { item, fromStart, session: s.session, tracks: null, track: -1, cues: [] });
  playing.timer = setInterval(() => report(v.paused ? 'paused' : 'playing'), 10000);
  const full = metadata(item);
  full.then(subtitleTracks.bind(null, item)).then(
    (t) => (p.tracks = t),
    () => (p.tracks = [])
  );
  // The intro's range and where the credits start, in seconds: Plex's markers, else what
  // scan.py found. Up Next needs the episode after.
  if (item.type === 'episode') {
    full.then((f) => {
      const of = (type) => (f.Marker || []).filter((x) => x.type === type)[0];
      const m = of('intro');
      const c = of('credits');
      if (m) p.marker = p.intro = [m.startTimeOffset / 1000, m.endTimeOffset / 1000];
      if (c) p.credits = c.startTimeOffset / 1000;
    }, () => {});
    getJson(MARKERS).then((all) => {
      const s = all[item.ratingKey];
      if (!s) return;
      if (!p.marker && s[0] != null) p.intro = [s[0], s[1]];
      if (p.credits == null && s[2] != null) p.credits = s[2];
    }, () => {});
    nextEpisode(item).then((n) => (p.next = n), () => {});
  }
  offer('');
  requestAnimationFrame(() => drawSubtitles(p));
  // The library stops drawing under the picture: on the TV its layers showed through the video
  // when the overlay came up, and it cost the TV a page of cards behind every frame. Hidden, not
  // removed, so its scroll and focus are there to come back to.
  p.from = document.activeElement;
  $('browse').classList.add('away');
  $('player').hidden = false;
  // Tizen plays HLS itself; desktop browsers without it get hls.js.
  if (s.session && !v.canPlayType('application/vnd.apple.mpegurl') && window.Hls) {
    playing.hls = new Hls();
    playing.hls.loadSource(s.src);
    playing.hls.attachMedia(v);
  } else v.src = s.src;
  if (item.viewOffset && !fromStart) {
    v.addEventListener('loadedmetadata', () => (v.currentTime = item.viewOffset / 1000), { once: true });
  }
  busy(true);
  v.play().catch(() => busy(false));
  const h = heading(item);
  const t = $('osd-title');
  t.innerHTML = '';
  titleLines(h[0] || '').forEach((line) => t.append(el('div', line.small ? 'small' : '', line.text)));
  fitTitle();
  $('osd-sub').textContent = h[1];
  // The show's poster for an episode, the film's for a film.
  const art = item.grandparentThumb || item.thumb;
  $('osd-art').hidden = !art;
  $('osd-poster').classList.remove('in');
  if (art) $('osd-poster').src = poster(art);
  osd();
}

// Progress for Plex, as the Mac app sends it: every 10 s while playing or paused, and once on
// stopping. It's what resumes the item elsewhere, and Plex marks it watched past about 90%.
function timeline(item, state, ms) {
  return url('/:/timeline', {
    ratingKey: item.ratingKey,
    key: '/library/metadata/' + item.ratingKey,
    state,
    time: Math.round(ms),
    duration: item.duration || 0
  });
}

// Never at 0: that's a stream that failed to start, or one left before the resume seek, and
// reporting it would wipe the item's place. ponytail: best effort, the next tick retries.
function report(state) {
  const ms = $('video').currentTime * 1000;
  if (playing && ms > 0) fetch(timeline(playing.item, state, ms), { keepalive: true }).catch(() => {});
}

function stop() {
  if (!playing) return;
  const v = $('video');
  clearInterval(playing.timer);
  clearTimeout(seekTimer);
  seekTo = null;
  offer('');
  report('stopped');
  // The item's resume point as Plex now has it, so its card or page resumes from here without
  // fetching it again: cleared past about 90%, where Plex marks it watched.
  const it = playing.item;
  const ms = v.currentTime * 1000;
  if (ms > 0) {
    it.viewOffset = it.duration && ms > 0.9 * it.duration ? 0 : ms;
    changes++;
  }
  if (playing.hls) playing.hls.destroy();
  v.removeAttribute('src');
  v.load();
  // Plex refuses new streams of an item while a stale session for it lingers.
  if (playing.session) {
    fetch(url('/video/:/transcode/universal/stop', { session: playing.session }), { keepalive: true }).catch(() => {});
  }
  const from = playing.from;
  playing = null;
  busy(false);
  $('player').hidden = true;
  clearTimeout(osdTimer);
  overlay(false);
  $('browse').classList.remove('away');
  focusStill(from);
  $('subs').textContent = '';
  $('subs').hidden = true;
  $('menu').hidden = true;
  menuFocus = null;
  // A movie's page offers Resume or Play by where it was left.
  const top = stack[stack.length - 1];
  if (top && top.data && top.data.about === it) {
    remember(top);
    render(top);
  }
}

// An item's own record, with its files and their streams, which listings leave out, and its
// intro and credits markers where the server has found them (Plex Pass).
const metadata = async (item) => (await list('/library/metadata/' + item.ratingKey + '?includeMarkers=1'))[0] || {};

// Subtitles in a file of their own beside the video on Plex, SRT or WebVTT, as text the app
// draws, each with the file (part) it belongs to. Plex hands embedded tracks over only burned
// into the picture, re-encoding it.
function textStreams(full) {
  const out = [];
  (full.Media || []).forEach((m) =>
    (m.Part || []).forEach((part) =>
      (part.Stream || []).forEach((s) => {
        if (s.streamType === 3 && s.key && (s.codec === 'srt' || s.codec === 'vtt')) out.push({ part, stream: s });
      })
    )
  );
  return out;
}

// The item's subtitles on Plex, as { title, key }, then any found on OpenSubtitles and kept,
// as { title, text }. `full`: the item's metadata(), if it's to hand.
async function subtitleTracks(item, full) {
  const onPlex = textStreams(full || (await metadata(item))).map((x) => ({ title: x.stream.displayTitle || 'Subtitles', key: x.stream.key }));
  return onPlex.concat(savedSubtitles(item));
}

// Found subtitles live in localStorage as "subs:<ratingKey>:<title>", one per kind of track:
// picking another English result replaces the last. SAVED_ORDER lists them oldest first, so a
// full storage drops the oldest to make room (keepSubtitles()).
const SAVED = 'subs:';
const SAVED_ORDER = 'subsOrder';
const subtitleKeys = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.indexOf(SAVED) === 0);

// The saved subtitles to drop first, of `keys`: any from before the order was kept, then the
// oldest in `order`. Never `keep`, the one being saved; null when nothing else is left.
function oldestSubtitle(keys, order, keep) {
  const others = keys.filter((k) => k !== keep);
  const unlisted = others.filter((k) => order.indexOf(k) < 0);
  if (unlisted.length) return unlisted[0];
  return order.filter((k) => others.indexOf(k) >= 0)[0] || null;
}

// Saves a found subtitle as the newest, dropping the oldest until it fits. False if the storage
// refuses it for a reason other than room, or it can't fit even alone, which drops every other
// on the way. ponytail: a film's subtitles are ~100 KB of the TV's few MB, so that last never
// comes up; check the size against what's free first if it does.
function keepSubtitles(key, text) {
  let order = JSON.parse(localStorage.getItem(SAVED_ORDER) || '[]').filter((k) => k !== key).concat(key);
  for (;;) {
    try {
      localStorage.setItem(key, text);
      localStorage.setItem(SAVED_ORDER, JSON.stringify(order));
      return true;
    } catch (e) {
      const full = e.name === 'QuotaExceededError' || e.code === 22;
      const old = full && oldestSubtitle(subtitleKeys(), order, key);
      if (!old) {
        localStorage.removeItem(key);
        return false;
      }
      localStorage.removeItem(old);
      order = order.filter((k) => k !== old);
    }
  }
}
function savedSubtitles(item) {
  const prefix = SAVED + item.ratingKey + ':';
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.indexOf(prefix) === 0) out.push({ title: k.slice(prefix.length), text: localStorage.getItem(k) });
  }
  return out;
}

// The TV's language, as two letters: "en".
const language = () => (navigator.language || 'en').split('-')[0];

// OpenSubtitles, searched through Plex: best match first, one made for this very file before
// the rest.
async function searchSubtitles(item, lang) {
  const path = '/library/metadata/' + item.ratingKey + '/subtitles';
  return rankFound((await getJson(url(path, { language: lang }))).MediaContainer.Stream || []);
}

const rankFound = (found) =>
  found.slice().sort((a, b) => !!b.perfectMatch - !!a.perfectMatch || (parseFloat(b.score) || 0) - (parseFloat(a.score) || 0));

// Keeps a subtitle `searchSubtitles` found and returns it as a track. A result downloads only
// once chosen, which has Plex fetch it in the background (~2 s), attach it to the item and select
// it. Plex keeps a found track only while it's selected, and the transcoder burns a selected
// track into the picture, re-encoding the video. So the text is taken, then the track
// unselected, which drops it again and leaves the shared server as it was.
async function downloadSubtitles(item, found) {
  const put = (path, params) =>
    fetch(url(path, params), { method: 'PUT' }).then((r) => {
      if (!r.ok) throw new Error('Plex answered ' + r.status);
    });
  const before = textStreams(await metadata(item)).map((x) => x.stream.key);
  await put('/library/metadata/' + item.ratingKey + '/subtitles', { key: found.key });
  for (let i = 0; i < 20; i++) {
    await sleep(1000);
    // The track Plex attached: one that wasn't there before, not a file beside the video.
    const added = textStreams(await metadata(item)).filter((x) => before.indexOf(x.stream.key) < 0)[0];
    if (!added) continue;
    let text;
    try {
      const r = await fetch(url(added.stream.key));
      if (!r.ok) throw new Error('Plex answered ' + r.status);
      text = await r.text();
    } finally {
      // Unselected whatever happened, so the server isn't left with it.
      await put('/library/parts/' + added.part.id, { subtitleStreamID: 0, allParts: 1 });
    }
    const title = found.displayTitle || 'Subtitles';
    // Shown this once even if it can't be kept.
    keepSubtitles(SAVED + item.ratingKey + ':' + title, text);
    return { title, text };
  }
  throw new Error("Plex didn't finish downloading them");
}

// SRT and WebVTT, whose cues are laid out the same way: a block per cue, its times on the line
// with "-->", which skips the cue number, or a WebVTT header or note.
function parseCues(src) {
  return src
    .replace(/\r\n/g, '\n')
    .split('\n\n')
    .map((block) => {
      const lines = block.split('\n');
      const at = lines.findIndex((l) => l.indexOf('-->') >= 0);
      if (at < 0) return null;
      const times = lines[at].split('-->');
      // WebVTT can follow the end time with cue settings: "align:start".
      const start = cueTime(times[0]);
      const end = cueTime(times[1].trim().split(/\s+/)[0]);
      // Drops styling: <i>…</i>, <font …>, and the {\an8} placement codes some SRT files carry.
      // A blank line ends a cue, so any left here is the file's own last newline.
      const text = lines
        .slice(at + 1)
        .filter((l) => l)
        .map((l) => l.replace(/<[^>]*>|\{[^}]*\}/g, ''))
        .join('\n');
      return isNaN(start) || isNaN(end) || !text.trim() ? null : { start, end, text };
    })
    .filter(Boolean);
}

// "01:02:03,456", or WebVTT's "01:02:03.456" and "02:03.456".
const cueTime = (s) =>
  s.trim().replace(',', '.').split(':').reverse().reduce((t, part, i) => t + parseFloat(part) * [1, 60, 3600][i], 0);

// The text showing `t` seconds in, cues that overlap one above the other.
// ponytail: scans every cue, ~1,500 in a film, but only as playback passes a cue's start or end
// (cueSpan()). Binary search on start if it shows.
const cuesAt = (cues, t) =>
  cues
    .filter((c) => c.start <= t && t < c.end)
    .map((c) => c.text)
    .join('\n');

// The stretch around `t`, as [from, to), over which the same cues show: from the last start or
// end at or before `t` to the first after it.
function cueSpan(cues, t) {
  let from = -Infinity;
  let to = Infinity;
  cues.forEach((c) =>
    [c.start, c.end].forEach((x) => {
      if (x <= t) from = Math.max(from, x);
      else to = Math.min(to, x);
    })
  );
  return [from, to];
}

// Each frame while `p` plays: timeupdate comes only about every 250 ms, too coarse for subtitles.
// A frame within the stretch last drawn, of the same track, has nothing to do.
function drawSubtitles(p) {
  if (playing !== p) return;
  requestAnimationFrame(() => drawSubtitles(p));
  const t = $('video').currentTime;
  const d = p.drawn;
  if (d && d.cues === p.cues && t >= d.span[0] && t < d.span[1]) return;
  p.drawn = { cues: p.cues, span: cueSpan(p.cues, t) };
  const text = cuesAt(p.cues, t);
  $('subs').textContent = text;
  $('subs').hidden = !text;
}

// The Mac app's eye in a card's corner, shown on the focused card as the Mac shows it under the
// pointer: open and green when watched, closed and dim when not.
function drawEye(card, item) {
  const eye = card.querySelector('.corner');
  const on = watched(item);
  eye.className = on ? 'corner on' : 'corner';
  eye.innerHTML = ICONS[on ? 'eye' : 'eyeClosed'];
  // Marked either way, it has no resume point left (setWatched()), so no progress to show.
  const bar = card.querySelector('.progress');
  if (bar && !(item.viewOffset > 0)) bar.remove();
}

// OK held on a card: what to do with its item. The row's eye shows what picking it turns it to.
function cardMenu(item, card) {
  const on = !watched(item);
  const row = { text: on ? 'Mark as Watched' : 'Mark as Unwatched', icon: on ? 'eye' : 'eyeClosed' };
  row.pick = () => markWatched(item, on, card);
  const rows = [row];
  // A film or episode left partway can also start over, where OK resumes it or opens its page.
  if (item.Media && item.viewOffset > 0) {
    rows.unshift({ text: 'Play from Start', icon: 'rotateCcw', pick: () => {
      closeMenu();
      play(item, true);
    } });
  }
  rows.push({ text: 'Delete', icon: 'trash', pick: (e) => deleteItem(item, card, e.currentTarget) });
  showMenu(label(item)[0], rows);
  // Over the page dimmed, under the card's own art: a copy, already loaded, so no fade.
  const art = card.querySelector('.art').cloneNode(true);
  Array.from(art.querySelectorAll('.glint')).forEach((g) => g.remove());
  Array.from(art.querySelectorAll('img')).forEach((img) => img.classList.add('in'));
  $('menu-art').className = card.classList.contains('wide') ? 'wide' : '';
  $('menu-art').append(art);
  $('menu').classList.add('card-menu');
  $('browse').classList.add('pushed');
}

// Shown at once; if Plex refuses, the page reloads to show what it has.
function markWatched(item, on, card) {
  closeMenu();
  setWatched(item, on);
  changes++;
  drawEye(card, item);
  const href = url('/:/' + (on ? 'scrobble' : 'unscrobble'), { identifier: 'com.plexapp.plugins.library', key: item.ratingKey });
  fetch(href)
    .then((r) => {
      if (!r.ok) throw new Error('Plex answered ' + r.status);
    })
    .catch((e) => {
      const top = stack[stack.length - 1];
      remember(top);
      show(top).then(() => status("Couldn't mark it: " + e.message));
    });
}

// Deletes the item and its files from the server, on a second press, as Sign out asks; moving
// off the row forgets the first. A show or season says how many episodes go with it. The page
// drops its card; Plex refuses unless the server allows media deletion and this is its owner.
function deleteItem(item, card, b) {
  if (deleting) return;
  if (!b.dataset.sure) {
    b.dataset.sure = 1;
    b.classList.add('danger');
    b.lastChild.textContent = item.leafCount ? 'Delete ' + plural(item.leafCount, 'Episode') + '?' : 'Confirm Delete';
    b.onblur = () => {
      delete b.dataset.sure;
      b.classList.remove('danger');
      b.lastChild.textContent = 'Delete';
    };
    return;
  }
  // The menu stays up, deaf to keys, a ring turning in the row, until Plex answers.
  deleting = true;
  b.replaceChild(el('i', 'ring'), b.firstChild);
  b.lastChild.textContent = 'Deleting\u2026';
  const done = () => {
    deleting = false;
    b.onblur = null;
    closeMenu();
  };
  fetch(url('/library/metadata/' + item.ratingKey), { method: 'DELETE' })
    .then((r) => {
      if (r.status === 401 || r.status === 403) throw new Error('turn on Allow media deletion in the server\'s settings');
      if (!r.ok) throw new Error('Plex answered ' + r.status);
      done();
      changes++;
      dropCard(card);
    })
    .catch((e) => {
      done();
      status("Couldn't delete it: " + e.message);
    });
}
let deleting = false;

// A deleted item's card out of the page, those after it moving up one, and focus on the one now
// in its place, or the one before at the end. The page's listing is fetched afresh on coming
// back to it, as `changes` has moved on.
// ponytail: a heading left over nothing stays (a season's last episode in all of a show's, a
// home row's last card) until the page is next shown; remove it with its card if that grates.
function dropCard(card) {
  const v = virt;
  let next;
  if (v && card.nth != null) {
    const n = card.nth;
    v.all.splice(v.all.indexOf(v.shown[n]), 1);
    if (v.shown !== v.all) v.shown.splice(n, 1);
    const cards = {};
    Object.keys(v.cards).forEach((key) => {
      const c = v.cards[key];
      const i = Number(key);
      if (i === n) return c.remove();
      place(c, i > n ? i - 1 : i);
      cards[c.nth] = c;
    });
    v.cards = cards;
    v.box.style.height = Math.ceil(v.shown.length / v.cols) * v.rowH + 'px';
    if ($('grid').classList.contains('indexed')) drawStrip();
    virtSync();
    next = virtCard(Math.min(n, v.shown.length - 1));
  } else {
    next = [card.nextElementSibling, card.previousElementSibling].filter((c) => c && c.classList.contains('card'))[0];
    card.remove();
  }
  focusStill(next || focusables()[0]);
}

// Up (S on a keyboard): Off, the item's subtitle tracks, and a search of OpenSubtitles, over the
// picture as it plays, the track showing checked and focused.
function subtitleMenu() {
  const p = playing;
  if (!p.tracks) return flash('Looking for subtitles…');
  const rows = [{ text: 'Off', on: p.track < 0, pick: () => setTrack(-1) }]
    .concat(p.tracks.map((t, i) => ({ text: t.title, on: p.track === i, pick: () => setTrack(i) })))
    .concat([{ text: 'Find on OpenSubtitles…', pick: findSubtitles }]);
  showMenu('Subtitles', rows, p.track + 1);
}

// The menu's rows: { text, sub, on, icon, pick }, or a line of text alone without `pick`.
let menuFocus = null;
function showMenu(title, rows, focus) {
  $('menu').className = '';
  $('browse').classList.remove('pushed');
  $('menu-art').innerHTML = '';
  $('menu-title').textContent = title;
  const list = $('menu-list');
  list.innerHTML = '';
  rows.forEach((r) => {
    if (!r.pick) return list.append(el('div', 'dim note', r.text));
    // A row's own icon shows always, the eye green open; the check only on the row that's on.
    const b = el('button', (r.on ? 'on' : '') + (r.icon ? ' icon' : '') + (r.icon === 'eye' ? ' green' : ''));
    b.innerHTML = ICONS[r.icon || 'check'];
    b.append(r.text);
    if (r.sub) b.append(el('span', 'dim sub', r.sub));
    b.onclick = r.pick;
    list.append(b);
  });
  // Where focus was in the page, to hand it back on closing.
  menuFocus = menuFocus || document.activeElement;
  $('menu').hidden = false;
  const buttons = list.querySelectorAll('button');
  if (buttons.length) (buttons[focus] || buttons[0]).focus();
}

// The search: results in the TV's language, best first. Picking one downloads it through Plex,
// keeps it, and shows it.
function findSubtitles() {
  const p = playing;
  const open = () => playing === p && !$('menu').hidden;
  showMenu('Subtitles', [{ text: 'Searching OpenSubtitles…' }]);
  searchSubtitles(p.item, language()).then(
    (found) => {
      if (!open()) return;
      if (!found.length) return showMenu('Subtitles', [{ text: 'Nothing found on OpenSubtitles' }]);
      const rows = found.map((f) => ({
        text: f.displayTitle || 'Subtitles',
        // The release it was made for: "Shelter.2026.1080p.AMZN.WEB-DL.DDP5.1.H.264-KyoGo".
        sub: (f.perfectMatch ? 'Exact match · ' : '') + (f.title || ''),
        pick: () => pickFound(p, f)
      }));
      showMenu('Subtitles', rows);
    },
    (e) => open() && showMenu('Subtitles', [{ text: "Couldn't search: " + e.message }])
  );
}

function pickFound(p, found) {
  closeMenu();
  flash('Downloading subtitles…', 25000);
  downloadSubtitles(p.item, found).then(
    (t) => {
      if (playing !== p) return;
      // It replaces one kept earlier of the same kind.
      p.tracks = p.tracks.filter((x) => !(x.text && x.title === t.title)).concat(t);
      setTrack(p.tracks.indexOf(t));
      flash('Subtitles: ' + t.title);
    },
    (e) => playing === p && flash(e.message)
  );
}

function closeMenu() {
  $('menu').hidden = true;
  $('browse').classList.remove('pushed');
  focusStill(menuFocus);
  menuFocus = null;
}

// Up and Down move through the list, OK picks, Back or S closes it; playback carries on.
function menuKey(k) {
  if (deleting) return;
  const rows = Array.from($('menu-list').querySelectorAll('button'));
  const at = rows.indexOf(document.activeElement);
  const next = rows[at + ({ up: -1, down: 1 }[k] || 0)];
  if ((k === 'up' || k === 'down') && next) next.focus();
  // Only a row: with none focused, the page's own button would take the click.
  if (k === 'enter' && at >= 0) rows[at].click();
  if (k === 'back' || k === 'subs') closeMenu();
}

// Shows subtitle track `i`, or none at -1.
function setTrack(i) {
  const p = playing;
  closeMenu();
  p.track = i;
  p.cues = [];
  if (i < 0) return;
  const t = p.tracks[i];
  if (t.text) {
    p.cues = parseCues(t.text);
    return;
  }
  fetch(url(t.key))
    .then((r) => {
      if (!r.ok) throw new Error();
      return r.text();
    })
    // Still the track asked for: not turned off or on to another since.
    .then((text) => p.tracks[p.track] === t && (p.cues = parseCues(text)))
    .catch(() => playing === p && flash("Couldn't load subtitles"));
}

// A short message over the picture, gone after `ms` (2 s) or when the next replaces it.
let flashTimer;
function flash(text, ms) {
  $('flash').textContent = text;
  $('flash').classList.add('in');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => $('flash').classList.remove('in'), ms || 2000);
}

const pad = (n) => (n < 10 ? '0' : '') + n;
function clock(s) {
  s = Math.floor(s || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60);
}

function time() {
  const v = $('video');
  const at = seekTo != null ? seekTo : v.currentTime;
  // Plex's length where it has one: the player's runs long for HLS from Plex, or is open-ended.
  const ms = playing && playing.item.duration;
  const length = ms > 0 ? ms / 1000 : v.duration;
  $('osd-time').textContent = clock(at) + ' / ' + clock(length);
  // The bar follows a seek still adding up, as the clock does.
  const done = length > 0 && length < Infinity ? Math.min(100, (100 * at) / length) + '%' : '0';
  $('scrub-fill').style.width = done;
  $('scrub-knob').style.left = done;
}

// `scrub`: Left, Right, Rew or FF pressed, which shows the seek bar alone, without the title and
// poster; any other key brings them back.
function osd(scrub) {
  time();
  overlay(true, !scrub);
  $('osd').classList.toggle('scrub', !!scrub);
  clearTimeout(osdTimer);
  // Paused, it stays as long as Settings says, to read; playing, it gets out of the way.
  const secs = $('video').paused ? prefValue(prefOf('pausedOverlay')) : 3;
  osdTimer = setTimeout(() => overlay(false), secs * 1000);
}

// The playing overlay, and the spinner moved top right while its title is up, clear of it.
function overlay(on, titled) {
  $('osd').classList.toggle('in', on);
  $('spinner').classList.toggle('aside', on && !!titled);
}

function playerKey(k) {
  const v = $('video');
  // The subtitle list takes the D-pad, OK and Back for itself, so Back closes the list rather
  // than the video; the media keys still work the player.
  if (!$('menu').hidden && ['up', 'down', 'left', 'right', 'enter', 'back', 'subs'].includes(k)) return menuKey(k);
  // Back puts the overlay away first, and leaves the video only from the bare picture; Stop
  // always leaves it.
  if (k === 'back' && $('osd').classList.contains('in')) {
    clearTimeout(osdTimer);
    return overlay(false);
  }
  if (k === 'back' || k === 'stop') return stop();
  if (k === 'up' || k === 'subs') return subtitleMenu();
  // OK takes the offer showing, Skip Intro or Up Next; Play/Pause still pauses.
  if (k === 'enter' && playing.offer === 'intro') {
    v.currentTime = playing.intro[1];
    return offer('');
  }
  if (k === 'enter' && playing.offer === 'next') {
    const next = playing.next;
    stop();
    return play(next);
  }
  if (k === 'enter' || k === 'playpause') v.paused ? v.play() : v.pause();
  if (k === 'play') v.play();
  if (k === 'pause') v.pause();
  const step = prefOf('seekStep').choices[prefValue(prefOf('seekStep'))][1];
  const jump = { left: -step, right: step, rew: -30, ff: 30 }[k];
  // Presses add up on the clock and seek once they stop: every seek of a file straight off the
  // server waits on the network, so seeking on each press makes the presses queue.
  if (jump) {
    seekTo = Math.max(0, Math.min((seekTo != null ? seekTo : v.currentTime) + jump, v.duration || Infinity));
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => {
      v.currentTime = seekTo;
      seekTo = null;
    }, 600);
  }
  osd(jump);
}

// The NAS's copy of what scan.py found: { ratingKey: [introStart, introEnd, creditsStart] }.
// ponytail: the NAS's address fixed; a setting if it moves.
const MARKERS = 'http://192.168.1.16:8090/markers.json';

// Skip Intro: shown while playback is inside the intro's range, which OK then jumps past. Up
// Next: shown from where the credits start, which OK leaves for the next episode. Both are only
// offered, never taken on their own. offer() puts `text` on the key OK presses over the
// picture, or hides it.
function offer(text) {
  const o = $('offer');
  o.classList.toggle('in', !!text);
  if (text) o.querySelector('.key').textContent = text;
}

function offers() {
  const p = playing;
  if (!p) return;
  const t = $('video').currentTime;
  const r = p.intro;
  const now = seekTo != null ? null : r && t >= r[0] && t < r[1] - 1 ? 'intro' : p.next && p.credits != null && t >= p.credits ? 'next' : null;
  if (now === p.offer) return;
  p.offer = now;
  offer(now === 'intro' ? 'Skip Intro' : now === 'next' ? 'Up Next: ' + heading(p.next)[1] : '');
}

// The sign-in screen: a message, the code if any, and buttons to choose from, the first focused.
function signinScreen(msg, code, choices) {
  $('browse').hidden = true;
  $('signin').hidden = false;
  $('signin-msg').textContent = msg;
  $('code').textContent = code || '';
  const list = $('choices');
  list.innerHTML = '';
  (choices || []).forEach((c) => list.append(key(c[0], null, c[1])));
  const first = list.querySelector('button');
  if (first) first.focus();
}

// How subtitles look, as in the Mac app's Settings (its src/prefs.rs, under the same names), kept
// in localStorage. Sizes are in px, which at 1080 lines match the Mac's points at its usual size.
// Its sliders step by 1; a remote needs bigger steps for the wide ranges.
const SUBTITLE_PREFS = [
  { name: 'subtitleColor', label: 'Text color', detail: 'The color subtitles are drawn in.', def: 0, min: 0, max: 2, choices: [['White', '#fff'], ['Yellow', '#ffd60a'], ['Cyan', '#64d2ff']] },
  // The TV's own, where the Mac sizes subtitles to its window instead.
  { name: 'subtitleSize', label: 'Text size', detail: 'How big subtitles are drawn.', def: 44, min: 28, max: 72, step: 2, unit: 'px' },
  { name: 'subtitleLineHeight', label: 'Line height', detail: 'Space between lines of text.', def: 160, min: 100, max: 200, step: 5, unit: '%' },
  { name: 'subtitleOpacity', label: 'Background', detail: 'How solid the box behind is.', def: 60, min: 0, max: 100, step: 5, unit: '%' },
  { name: 'subtitlePadding', label: 'Padding', detail: 'Space around the text in the box.', def: 8, min: 0, max: 48, step: 2, unit: 'px' },
  { name: 'subtitleRadius', label: 'Rounded corners', detail: "How round the box's corners are.", def: 2, min: 0, max: 16, step: 1, unit: 'px' }
];

// The cards' landing effects (land()), on unless turned off.
const CARD_PREFS = [
  { name: 'cardTilt', label: 'Tilt cards', detail: 'A card leans in from the way the D-pad moved.', def: 1, min: 0, max: 1, toggle: true },
  { name: 'cardGlimmer', label: 'Card glimmer', detail: 'A band of light sweeps a card as it takes focus.', def: 1, min: 0, max: 1, toggle: true },
  // ponytail: still saved as cardEdge, from when it was the edges alone, so it keeps its setting.
  { name: 'cardEdge', label: 'Lit edges and shadows', detail: 'A rim of light along the top of each card, and a soft shadow under it.', def: 1, min: 0, max: 1, toggle: true }
];
const HOME_PREFS = [
  { name: 'homeArt', label: 'Background art', detail: 'Behind the home page, art from Continue Watching and Recently Added, crossfading from one to the next.', def: 1, min: 0, max: 1, toggle: true },
  { name: 'homeArtSecs', label: 'Change art every', detail: 'How long each piece of art stays before the next.', def: 15, min: 5, max: 60, step: 5, unit: 's' }
];
const PLAYER_PREFS = [
  { name: 'seekStep', label: 'Left and Right skip', detail: 'How far each press of Left or Right jumps, back or ahead.', def: 0, min: 0, max: 3, choices: [['10s', 10], ['20s', 20], ['30s', 30], ['60s', 60]] },
  { name: 'pausedOverlay', label: 'Hide the controls after', detail: 'When paused, the title and seek bar stay up this long.', def: 30, min: 5, max: 120, step: 5, unit: 's' }
];
const prefOf = (name) => SUBTITLE_PREFS.concat(CARD_PREFS, HOME_PREFS, PLAYER_PREFS).filter((p) => p.name === name)[0];

function prefValue(p) {
  const saved = localStorage.getItem(p.name);
  const v = Number(saved);
  return saved !== null && v >= p.min && v <= p.max ? v : p.def;
}

// Sets the subtitle settings as CSS variables, which every .subs-box draws with.
function subtitleStyle() {
  const v = {};
  SUBTITLE_PREFS.forEach((p) => (v[p.name] = prefValue(p)));
  const s = document.documentElement.style;
  s.setProperty('--subs-size', v.subtitleSize + 'px');
  s.setProperty('--subs-color', prefOf('subtitleColor').choices[v.subtitleColor][1]);
  s.setProperty('--subs-line', v.subtitleLineHeight / 100);
  s.setProperty('--subs-bg', 'rgba(0, 0, 0, ' + v.subtitleOpacity / 100 + ')');
  // As the Mac pads it: this either side, half above and below, where the leading adds to it.
  s.setProperty('--subs-padding', v.subtitlePadding / 2 + 'px ' + v.subtitlePadding + 'px');
  s.setProperty('--subs-radius', v.subtitleRadius + 'px');
  // Not a subtitle style, but set here so it follows Settings at once and from boot.
  document.documentElement.classList.toggle('flat', !prefValue(prefOf('cardEdge')));
}

// Settings, laid out as the Mac app's (its src/settings.rs): its pages down a sidebar, the one
// showing on a lighter panel beside it, each setting a row with what it does under its name and
// its control on the right. It slides in over the page on Left from wherever there's nothing
// further left. In the sidebar, Up and Down change page and Right enters it; in a page, the
// D-pad moves between its controls, Left and Right change a setting, and Back or Left past the
// first returns to the sidebar. Back from the sidebar closes it, handing focus back.
const SETTINGS_PAGES = [
  { title: 'General', icon: 'settings2', draw: generalPage },
  { title: 'Playback', icon: 'monitorPlay', draw: (page) => prefRows(page, PLAYER_PREFS) },
  { title: 'Subtitles', icon: 'captions', draw: subtitlesPage },
  { title: 'Plex', icon: 'server', draw: plexPage }
];
let settingsFrom = null;
let settingsAt = 0;

function openSettings() {
  const nav = $('settings-nav');
  nav.innerHTML = '';
  SETTINGS_PAGES.forEach((page, i) => {
    const b = el('button');
    b.innerHTML = ICONS[page.icon];
    b.append(page.title);
    b.onclick = () => focusFirst($('settings-page'));
    b.dataset.page = i;
    nav.append(b);
  });
  settingsFrom = document.activeElement;
  $('settings').classList.add('in');
  showSettingsPage(settingsAt);
  nav.children[settingsAt].focus();
}

function closeSettings() {
  $('settings').classList.remove('in');
  focusStill(settingsFrom);
  settingsFrom = null;
}

function showSettingsPage(i) {
  settingsAt = i;
  Array.from($('settings-nav').children).forEach((b, j) => b.classList.toggle('on', j === i));
  const page = $('settings-page');
  page.innerHTML = '';
  page.scrollTop = 0;
  page.append(el('h2', '', SETTINGS_PAGES[i].title));
  SETTINGS_PAGES[i].draw(page);
}

const focusFirst = (box) => {
  const b = box.querySelector('button');
  if (b) b.focus();
};

// The home page's art, then the card effects under a heading that says once what they all cost.
function generalPage(page) {
  groupHead(page, 'Home');
  prefRows(page, HOME_PREFS);
  groupHead(page, 'Card effects', 'Each costs a slower TV some smoothness. Turn them off if moving between cards stutters.');
  prefRows(page, CARD_PREFS);
}
// The Mac's: a sample over a stand-in for a bright picture, then the settings, the text's and the box's.
function subtitlesPage(page) {
  const sample = el('div', 'sample');
  sample.append(el('span', 'subs-box', 'Subtitles will look like this,\nover one line or two.'));
  page.append(sample);
  groupHead(page, 'Text');
  prefRows(page, SUBTITLE_PREFS.slice(0, 3));
  groupHead(page, 'Box');
  prefRows(page, SUBTITLE_PREFS.slice(3));
}

// A heading over a group of rows, and a line on what they share.
function groupHead(page, title, detail) {
  const head = el('div', 'group');
  head.append(el('div', '', title));
  if (detail) head.append(el('div', 'dim', detail));
  page.append(head);
}

// Each group's rows in a list of their own, so the hairline stops at its last.
function prefRows(page, prefs) {
  const list = page.appendChild(el('div'));
  prefs.forEach((p) => {
    const b = el('button', 'row');
    b.dataset.pref = p.name;
    const text = el('span', 'text');
    text.append(el('span', '', p.label), el('span', 'dim', p.detail));
    b.append(text, el('span', 'control'));
    list.append(b);
    drawSetting(b);
  });
}

function setPref(b, v) {
  const p = prefOf(b.dataset.pref);
  localStorage.setItem(p.name, Math.max(p.min, Math.min(p.max, v)));
  subtitleStyle();
  drawSetting(b);
}

// The Mac's: the server and its address, then its actions, each a raised key in its own track.
// Switching keeps this server until another is chosen; signing out forgets it, so it sits apart,
// dim, and asks for a second press, forgotten once focus leaves it.
function plexPage(page) {
  const who = el('div', 'account');
  who.append(el('div', '', cfg.name || 'Plex server'), el('div', 'dim', cfg.server));
  const actions = el('div', 'actions');
  const then = (fn) => () => {
    closeSettings();
    fn();
  };
  const out = key('Sign out', null, () => {
    if (b.dataset.sure) return then(signOut)();
    b.dataset.sure = 1;
    b.textContent = 'Press again to sign out';
  });
  const b = out.firstChild;
  b.classList.add('dim');
  b.onblur = () => {
    delete b.dataset.sure;
    b.textContent = 'Sign out';
  };
  const apart = el('div', 'actions');
  apart.append(out);
  actions.append(key('Switch server', null, then(signIn)));
  page.append(who, actions, apart);
}

// A setting row's control, as on the Mac: a switch for on or off, the colours as a choice in its
// track, the chosen one a raised key (DESIGN.md), the rest as a slider and its value.
function drawSetting(b) {
  const p = prefOf(b.dataset.pref);
  const v = prefValue(p);
  const control = b.querySelector('.control');
  control.innerHTML = '';
  if (p.toggle) {
    const sw = el('span', v ? 'switch on' : 'switch');
    sw.append(el('span', 'knob'));
    return control.append(sw);
  }
  if (p.choices) {
    const track = el('span', 'track');
    p.choices.forEach((c, i) => track.append(el('span', i === v ? 'tab on' : 'tab', c[0])));
    return control.append(track);
  }
  const slider = el('span', 'slider');
  const done = (100 * (v - p.min)) / (p.max - p.min) + '%';
  const fill = el('span', 'fill');
  const knob = el('span', 'knob');
  fill.style.width = done;
  knob.style.left = done;
  slider.append(fill, knob);
  control.append(slider, el('span', 'value dim', v + p.unit));
}

function settingsKey(k) {
  const cur = document.activeElement;
  const nav = $('settings-nav');
  if (nav.contains(cur)) {
    if (k === 'back') return closeSettings();
    if (k === 'right' || k === 'enter') return focusFirst($('settings-page'));
    const b = nav.children[settingsAt + ({ up: -1, down: 1 }[k] || 0)];
    if (b && b !== cur) {
      b.focus();
      showSettingsPage(Number(b.dataset.page));
    }
    return;
  }
  if (k === 'back') return nav.children[settingsAt].focus();
  const p = cur.dataset.pref && prefOf(cur.dataset.pref);
  // A switch flips on OK; Left and Right also turn it off and on.
  if (p && p.toggle && k === 'enter') return setPref(cur, 1 - prefValue(p));
  if (k === 'enter') return cur.click();
  if (p && (k === 'left' || k === 'right')) return setPref(cur, prefValue(p) + (k === 'left' ? -1 : 1) * (p.step || 1));
  const others = Array.from($('settings-page').querySelectorAll('button'))
    .filter((b) => b !== cur)
    .map((b) => [b, b.getBoundingClientRect()]);
  const to = nearest(cur.getBoundingClientRect(), others, k);
  if (to) to.focus();
  else if (k === 'left') nav.children[settingsAt].focus();
}

// Forgets the server and its token, which only this browser's storage holds, and asks for a new
// sign-in; Back there no longer returns to the libraries.
function signOut() {
  ['plexUrl', 'plexServer', 'plexToken', 'plexAccount'].forEach((name) => localStorage.removeItem(name));
  Object.assign(cfg, { server: '', name: '', token: '', account: '' });
  signIn();
}

// Signing in through plex.tv/link: show a code, poll until it's entered, then pick a server.
// The saved server stays until a new one is chosen, so Back leaves sign-in unchanged.
let signins = 0;
async function signIn() {
  theme(null);
  const run = ++signins;
  const live = () => run === signins && !$('signin').hidden;
  signinScreen('Getting a code\u2026');
  try {
    let pin = await plexTv('/pins', {}, 'POST');
    const expires = Date.now() + pin.expiresIn * 1000;
    if (!live()) return;
    signinScreen('On your phone or computer, go to plex.tv/link and enter this\u00a0code', pin.code);
    while (!pin.authToken) {
      await sleep(2000);
      if (!live()) return;
      if (Date.now() > expires) return signIn();
      pin = await plexTv('/pins/' + pin.id, { code: pin.code });
    }
    if (!live()) return;
    signinScreen('Finding your\u00a0servers\u2026');
    cfg.account = pin.authToken;
    localStorage.setItem('plexAccount', cfg.account);
    const found = await servers(pin.authToken);
    if (!live()) return;
    if (!found.length) throw new Error('No Plex server on this account\u00a0answered');
    if (found.length === 1) return use(found[0]);
    signinScreen('Choose a\u00a0server', '', found.map((s) => [s.name, () => use(s)]));
  } catch (e) {
    if (live()) signinScreen(e.message, '', [['Try again', signIn]]);
  }
}

function use(server) {
  Object.assign(cfg, { server: server.url, name: server.name, token: server.token });
  localStorage.setItem('plexUrl', cfg.server);
  localStorage.setItem('plexServer', cfg.name);
  localStorage.setItem('plexToken', cfg.token);
  browse();
}

function browse() {
  $('signin').hidden = true;
  $('browse').hidden = false;
  $('browse').classList.add('launch');
  stack.length = 0;
  stack.push({ title: cfg.name || 'Libraries' });
  show(stack[0]);
}

// Tizen remote key codes, with their desktop keyboard equivalents for testing.
const KEYS = {
  37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'enter',
  10009: 'back', 27: 'back', 8: 'back',
  10252: 'playpause', 32: 'playpause', 415: 'play', 19: 'pause', 413: 'stop', 412: 'rew', 417: 'ff', 83: 'subs'
};

// OK held on a card for half a second opens its menu; let go sooner and the card opens as ever.
// `hold`: the timer while OK is down, then true once the menu is up, until OK comes up. Repeats
// of OK in between go nowhere, so holding it doesn't pick the menu's first row.
let hold = null;
function onKeyUp(e) {
  if (KEYS[e.keyCode] === held) held = null;
  if (KEYS[e.keyCode] !== 'enter' || !hold) return;
  if (hold !== true) {
    clearTimeout(hold);
    document.activeElement.click();
  }
  hold = null;
}

function onKey(e) {
  const k = KEYS[e.keyCode];
  if (!k) return;
  // A key held down: Chromium 56 sets e.repeat, but a TV's remote may not, so another keydown
  // soon after, with no keyup between, counts too. Soon, in case a keyup goes astray.
  const repeat = e.repeat || (held === k && Date.now() - heldAt < 400);
  // Pressed twice quickly, let go between: the second press of Up or Down goes to the end.
  const double = !repeat && tapped === k && Date.now() - tappedAt < DOUBLE_WITHIN;
  if (!repeat) {
    tapped = double ? null : k;
    tappedAt = Date.now();
  }
  held = k;
  heldAt = Date.now();
  if (k === 'enter' && hold) return e.preventDefault();
  if (playing) {
    e.preventDefault();
    return playerKey(k);
  }
  if (!$('signin').hidden) {
    const buttons = Array.from($('choices').querySelectorAll('button'));
    const next = { up: -1, down: 1 }[k];
    if (next) {
      e.preventDefault();
      const b = buttons[buttons.indexOf(document.activeElement) + next];
      if (b) b.focus();
    } else if (k === 'back' && cfg.server) {
      e.preventDefault();
      browse();
    }
    return;
  }
  if (!$('menu').hidden) {
    e.preventDefault();
    return menuKey(k);
  }
  if ($('settings').classList.contains('in')) {
    e.preventDefault();
    return settingsKey(k);
  }
  // In the search, keys type, move the caret or work the TV's keyboard: Backspace deletes rather
  // than going back, S and Space type. Down, or Back other than Backspace, returns to the cards.
  if (e.target === $('search')) {
    if (k === 'down' || (k === 'back' && e.keyCode !== 8)) {
      e.preventDefault();
      focusCard(firstCard());
    }
    return;
  }
  if (k === 'enter') {
    const b = document.activeElement;
    if (!b.hold) return; // the focused button's own click
    e.preventDefault();
    hold = setTimeout(() => {
      hold = true;
      b.hold();
    }, 500);
    return;
  }
  e.preventDefault();
  if (k === 'back') return back();
  if (repeat && (k === 'up' || k === 'down')) return skipPage(k);
  if (double && (k === 'up' || k === 'down')) return skipPage(k, true);
  if (k === 'left' || k === 'right' || k === 'up' || k === 'down') move(k);
}

// Up or Down held: a page at a time, every PAGE_EVERY ms, at once rather than smoothly, as each
// repeat cut the last smooth scroll short and the page crept. From a card, focus goes to the
// card in the same column a screen up or down, and the page moves by as much, so focus stays put
// on the screen while the cards flip past. What has no card a page away steps as a press does:
// through a person's bio, past a row of their films, along a movie's Play and cast.
// Up or Down pressed twice within DOUBLE_WITHIN ms (`end`): to the page's very top or bottom at
// once, focus on the column's first or last card if it was on a card, kept where it was if not.
const PAGE_EVERY = 300;
const DOUBLE_WITHIN = 300;
let held = null;
let heldAt = 0;
let tapped = null;
let tappedAt = 0;
let skipped = 0;
function skipPage(dir, end) {
  const cur = document.activeElement;
  const grid = $('grid');
  // The letter strip, the seasons and the search step as ever.
  if (!grid.contains(cur) && focusables().length) return move(dir);
  if (!end && Date.now() - skipped < PAGE_EVERY) return;
  skipped = Date.now();
  const onCard = grid.contains(cur) && cur.classList.contains('card');
  const from = cur.getBoundingClientRect();
  const g = grid.getBoundingClientRect();
  const offScreen = from.bottom <= g.top || from.top >= g.bottom;
  if (!end && (!onCard || offScreen)) return move(dir, true);
  // In a windowed grid the card a screen away, or at the end, needn't be in the page, so it's
  // found by its place in the list.
  if (virt && onCard && cur.nth != null) {
    const c = virt.cols;
    const n = virt.shown.length;
    if (end) {
      focusStill(virtCard(dir === 'down' ? sameColumn(cur.nth + n * c, c, n) : cur.nth % c));
      return scrollGrid(dir === 'down' ? grid.scrollHeight : 0, true);
    }
    const rows = Math.max(1, Math.round(grid.clientHeight / virt.rowH));
    const to = sameColumn(cur.nth + (dir === 'down' ? rows : -rows) * c, c, n);
    if (to === cur.nth) return move(dir, true);
    focusStill(virtCard(to));
    grid.scrollTop += ((to - cur.nth) / c) * virt.rowH;
    return virtSync(grid.scrollTop);
  }
  // The card in the focused one's column a screen away, or at the end, the first or last.
  const x = from.left + from.width / 2;
  const want = from.top + (dir === 'down' ? 1 : -1) * grid.clientHeight;
  let to = onCard ? [cur, from] : null;
  let best = Infinity;
  if (onCard) shown('#grid .card').forEach((c) => {
    const r = c.getBoundingClientRect();
    if (Math.abs(r.left + r.width / 2 - x) > r.width / 2) return;
    const off = end ? (dir === 'down' ? -r.top : r.top) : Math.abs(r.top - want);
    if (off < best) {
      best = off;
      to = [c, r];
    }
  });
  if (end) {
    if (to) focusStill(to[0]);
    return scrollGrid(dir === 'down' ? grid.scrollHeight : 0, true);
  }
  if (to[0] === cur) return move(dir, true);
  grid.scrollTop += to[1].top - from.top;
  focusStill(to[0]);
}

// The time of day in the header and the playing overlay, in the TV's own format: "9:41 PM" or
// "21:41". Checked each second, so it turns over with the minute, and formatted only then:
// toLocaleTimeString is slow on the TV.
let minute;
function tick() {
  const m = Math.floor(Date.now() / 60000);
  if (m === minute) return;
  minute = m;
  const now = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  $('clock').textContent = $('osd-clock').textContent = now;
}

function boot() {
  cfg.server = localStorage.getItem('plexUrl') || '';
  cfg.name = localStorage.getItem('plexServer') || '';
  cfg.token = localStorage.getItem('plexToken') || '';
  cfg.account = localStorage.getItem('plexAccount') || '';
  if (!localStorage.getItem('clientId')) localStorage.setItem('clientId', 'hotaru-tv-' + Math.random().toString(16).slice(2));
  CLIENT['X-Plex-Client-Identifier'] = localStorage.getItem('clientId');
  subtitleStyle();
  // TizenBrew registers the media keys from package.json; installed as a .wgt, the app does.
  if (window.tizen && tizen.tvinputdevice) ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward'].forEach((k) => {
    try { tizen.tvinputdevice.registerKey(k); } catch (e) {}
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKeyUp);
  $('grid').addEventListener('focusin', lightLetter);
  $('grid').addEventListener('focusin', (e) => e.target.hold && drawEye(e.target, e.target.item));
  $('search').addEventListener('input', filter);
  $('grid').addEventListener('scroll', () => virt && virtSync());
  // A window resized on a desktop changes how many cards fit a row; the TV's keyboard only the
  // page's height.
  addEventListener('resize', () => {
    if (!virt) return;
    const nth = document.activeElement.nth;
    virtMeasure();
    virtDraw();
    if (nth != null) focusStill(virtCard(nth));
  });
  document.querySelectorAll('.backdrop').forEach((i) => (i.onload = () => reveal(i)));
  $('osd-poster').onload = () => $('osd-poster').classList.add('in');
  tick();
  setInterval(tick, 1000);
  const v = $('video');
  // hls.js only where the browser can't play HLS itself: the TV can, and is spared fetching and
  // parsing it at every start.
  if (!v.canPlayType('application/vnd.apple.mpegurl')) {
    document.head.appendChild(el('script')).src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
  }
  // osd() draws the time as the overlay comes up; hidden, it needn't keep up.
  v.ontimeupdate = () => {
    offers();
    if ($('osd').classList.contains('in')) time();
  };
  v.onended = stop;
  v.onplaying = () => {
    busy(false);
    if (playing) playing.started = true;
  };
  // Buffering, or seeking: the spinner, once it has taken 0.3s.
  v.onwaiting = v.onseeking = () => playing && busy(true);
  v.onseeked = () => busy(false);
  v.onerror = () => {
    const p = playing;
    stop();
    // A file the player said it could take but couldn't, before it ever played: through Plex
    // instead, which a stream with a session already is.
    if (p && !p.session && !p.started) return play(p.item, p.fromStart, true);
    status("That didn't play");
  };
  addEventListener('pagehide', stop);
  cfg.server && cfg.token ? browse() : signIn();
}

if (typeof document !== 'undefined') boot();
if (typeof module === 'object') module.exports = { cfg, url, stream, heading, clock, candidates, recentFolders, oneEachShow, nextAfter, upNext, label, timeline, facts, credits, nearest, letterOf, fold, matchesWord, windowOf, sameColumn, parseCues, cuesAt, cueSpan, textStreams, rankFound, oldestSubtitle, keepSubtitles, resumable, titleLines, watched, canMarkWatched, setWatched, lifeLine, RECENT, ADDED };
