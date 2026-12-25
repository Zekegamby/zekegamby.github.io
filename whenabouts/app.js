/* Whenabouts: the host's browser runs the game; everyone else sends guesses.
   Messages travel over free public MQTT relays, so there is no server to run. */
(() => {
'use strict';
const BROKERS = store('wb-brokers') || ['wss://mqtt.eclipseprojects.io:443/mqtt', 'wss://public.cloud.shiftr.io:443', 'wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const BASE = 'whenabouts-zg/v1/', RUSH = 15, Y0 = 1900, Y1 = new Date().getFullYear();
const TEAMS = [['Red', '#d92b1f'], ['Blue', '#1f63d6'], ['Green', '#1d8a4a'], ['Purple', '#7b3fc4'], ['Orange', '#e8730c'], ['Pink', '#e0489b']];
const COLORS = ['#d92b1f', '#1f63d6', '#1d8a4a', '#7b3fc4', '#e8730c', '#e0489b', '#0d8f98', '#8a5a2b', '#5c6b00', '#444'];
const app = document.getElementById('app');

/* ---------- helpers ---------- */
function store(k, v, s = localStorage) { try { if (v === undefined) return JSON.parse(s.getItem(k)); if (v === null) s.removeItem(k); else s.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
const sess = (k, v) => store(k, v, sessionStorage);
function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'cls') v.split(' ').filter(Boolean).forEach(c => e.classList.add(c));
    else if (k === 'vars') for (const a in v) e.style.setProperty(a, v[a]);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter(k => k != null && k !== false));
  return e;
}
const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'ABCDEFGHJKMNPQRSTUVWXYZ'[b % 23]).join('');
const fmt = n => Math.round(n).toLocaleString('en-US');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
let toastT; function toast(m) { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); }
const plain = s => { const d = new DOMParser().parseFromString(String(s || ''), 'text/html'); d.querySelectorAll('style,script,[style*="none"]').forEach(x => x.remove()); return (d.body.textContent || '').replace(/\s+/g, ' ').trim(); };
const okImg = u => /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(u || '');
const okLink = u => /^https:\/\/commons\.wikimedia\.org\//.test(u || '');
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

/* ---------- scoring ---------- */
function km(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); }
const yearPts = d => { d = Math.abs(d); return d === 0 ? 5000 : d === 1 ? 4950 : d === 2 ? 4800 : d === 3 ? 4600 : d === 4 ? 4300 : d === 5 ? 3900 : d <= 7 ? 3400 : d <= 10 ? 2500 : d <= 15 ? 2000 : d <= 20 ? 1000 : 0; };
const placePts = d => Math.round(5000 * Math.exp(-Math.max(0, d - 25) / 2000));   // coordinates are city-level, so 25 km counts as spot on

/* ---------- transport ---------- */
const net = {
  clients: [], up: 0,
  start(sub, onMsg, onUp) {
    this.stop(); this.at = Date.now();
    this.clients = BROKERS.map(url => {
      const c = mqtt.connect(url, { clientId: 'wb' + Math.random().toString(16).slice(2, 12), keepalive: 30, reconnectPeriod: 2500, connectTimeout: 9000, clean: true, ...(url.includes('shiftr') ? { username: 'public', password: 'public' } : {}) });
      c.on('connect', () => { c.subscribe(sub); this.count(); onUp && onUp(); });
      c.on('close', () => this.count()); c.on('error', () => {});
      c.on('message', (t, p) => { if (p.length > 60000) return; let m; try { m = JSON.parse(p.toString()); } catch (e) { return; } if (m && typeof m === 'object') onMsg(m); });
      return c;
    });
  },
  count() { this.up = this.clients.filter(c => c.connected).length; document.dispatchEvent(new Event('net')); },
  send(topic, m, retain) { const s = JSON.stringify(m); for (const c of this.clients) if (c.connected) c.publish(topic, s, { qos: 0, retain: !!retain }); },
  clear(topic) { for (const c of this.clients) if (c.connected) c.publish(topic, '', { retain: true }); },
  stop() { this.clients.forEach(c => c.end(true)); this.clients = []; this.up = 0; }
};

/* ---------- identity ---------- */
let me = sess('wb-me') || { id: rid(10) }; sess('wb-me', me);
let myName = store('wb-name') || '';
let S = null;          // latest public state, the same shape for host and guests
let role = null;       // 'host' | 'guest'
let deadline = 0, deadKey = '';

/* ---------- host engine ---------- */
let H = null, hostTimer = null, lastBeat = 0;
const alive = () => H.players.filter(p => !p.out && !p.tv);
const seen = {};       // id -> last ping
const isOn = p => p.id === me.id || Date.now() - (seen[p.id] || 0) < 16000;

function hostNew(solo) {
  H = { code: rid(5), solo, phase: 'lobby', set: Object.assign({ mode: solo ? 'solo' : 'ffa', rounds: 5, time: 90, hard: false, teams: 2, best: false }, store('wb-set-' + (solo ? 's' : 'g')) || {}), players: [], round: 0, total: 0, g: {}, t: [] };
  addPlayer(me.id, myName || 'You');
  if (solo) H.players[0].name = myName || 'You';
  hostRun();
}
function hostRun() {
  role = 'host'; sess('wb-role', 'host');
  if (!H.solo) net.start(BASE + H.code + '/p', hostMsg, () => push());
  clearInterval(hostTimer); hostTimer = setInterval(hostTick, 400);
  location.hash = H.solo ? '' : H.code;
  push();
}
function addPlayer(id, name) {
  name = String(name || 'Player').trim().slice(0, 18) || 'Player';
  const old = H.players.find(p => p.id === id); if (old) return old;
  const same = H.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (same && !isOn(same)) {                      // same person back on a fresh tab
    if (H.g[same.id]) { H.g[id] = H.g[same.id]; delete H.g[same.id]; }
    same.id = id; return same;
  }
  let nm = name, i = 2; while (H.players.some(p => p.name.toLowerCase() === nm.toLowerCase())) nm = name + ' ' + i++;
  const p = { id, name: nm, team: 0, score: 0, out: 0 };
  p.team = smallest();
  if (H.phase !== 'lobby' && H.set.mode === 'royale') p.out = -1;   // arrived after the start: watches
  H.players.push(p); return p;
}
const smallest = () => { const n = Array(H.set.teams).fill(0); H.players.forEach(p => { if (p.team < H.set.teams && !p.tv) n[p.team]++; }); return n.indexOf(Math.min(...n)); };
function hostMsg(m) {
  const id = String(m.id || ''); if (!/^[A-Z]{10}$/.test(id) || !H) return;
  const known = H.players.find(p => p.id === id), was = known && isOn(known);
  if (m.t === 'bye') { if (known && H.phase === 'lobby') H.players = H.players.filter(p => p !== known); seen[id] = 0; return push(); }
  if (!known && m.t !== 'join') return;
  if (!known && H.players.length >= 60) return;
  const p = known || addPlayer(id, m.name); seen[id] = Date.now();
  if (m.t === 'team' && H.phase === 'lobby' && m.team >= 0 && m.team < H.set.teams) p.team = m.team | 0;
  else if (m.t === 'guess') return takeGuess(p, m);
  else if (known && was && m.t === 'ping') return;
  push();
}
function takeGuess(p, m) {
  if (H.phase !== 'guess' || m.round !== H.round || m.pid !== H.photo.pid || H.g[p.id] || p.out || p.tv) return push();
  const y = Math.max(Y0, Math.min(Y1, m.y | 0)), ok = Number.isFinite(m.lat) && Number.isFinite(m.lon) && Math.abs(m.lat) <= 90 && Math.abs(m.lon) <= 180;
  H.g[p.id] = { y, lat: ok ? m.lat : null, lon: ok ? m.lon : null, at: Date.now() };
  if (!+H.set.time && !H.end && alive().some(q => !H.g[q.id])) H.end = Date.now() + RUSH * 1000;   // no limit: the first guess starts the clock for the rest
  push();
}
function pickPhotos(n) {
  let used = store('wb-seen') || [], pool = shuffle(PHOTOS.filter(p => !used.includes(p[0]))), out = [];
  if (pool.length < n) { used = []; pool = shuffle(PHOTOS.slice()); }
  const far = p => out.every(q => km(p[2], p[3], q[2], q[3]) > 400);
  while (out.length < n && pool.length) { const i = Math.max(0, pool.findIndex(far)); out.push(pool.splice(i, 1)[0]); }
  return out;
}
async function lookUp(list) {
  const info = {};
  for (let i = 0; i < list.length; i += 40) {
    const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=1280&iiextmetadatafilter=Artist|LicenseShortName&pageids=' + list.slice(i, i + 40).map(p => p[0]).join('|');
    const r = await fetch(u); if (!r.ok) throw new Error('photo service ' + r.status);
    for (const pg of (await r.json()).query.pages) {
      const x = pg.imageinfo && pg.imageinfo[0]; if (!x) continue;
      info[pg.pageid] = { pid: pg.pageid, url: x.thumburl || x.url, w: x.thumbwidth || x.width, h: x.thumbheight || x.height, link: x.descriptionurl, by: plain(x.extmetadata?.Artist?.value).slice(0, 80), lic: plain(x.extmetadata?.LicenseShortName?.value).slice(0, 40) };
    }
  }
  return list.filter(p => info[p[0]]).map(p => Object.assign(info[p[0]], { year: p[1], lat: p[2], lon: p[3], place: p[4], cap: p[5] }));
}
let starting = false;
async function hostStart() {
  if (starting) return; starting = true;
  try {
    const st = H.set, n = alive().length;
    if (st.mode === 'teams' && new Set(alive().map(p => p.team)).size < 2) { toast('Put players on at least two teams first.'); return; }
    if (st.mode === 'royale' && n < 2 && !H.solo) { toast('Battle royale needs at least two players.'); return; }
    if (!n) { toast('Nobody is playing yet.'); return; }
    store('wb-set-' + (H.solo ? 's' : 'g'), st);
    let total = +st.rounds; if (st.mode === 'royale') { total = 0; for (let k = n; k > 1; k -= cut(k)) total++; }
    if (st.mode === 'survival') total = 20;
    toast('Loading photos…');
    H.deck = await lookUp(pickPhotos(Math.min(PHOTOS.length, total + 3)));   // three spares for swaps
    if (H.deck.length < 1) throw new Error('no photos');
    H.total = Math.min(total, H.deck.length); H.round = 0; H.t = Array(st.teams).fill(0);
    H.players.forEach(p => { p.score = 0; p.out = 0; });
    wake(); document.getElementById('toast').classList.remove('on'); nextRound();
  } catch (e) { console.warn(e); toast('Could not load the photos. Check the internet and try again.'); }
  finally { starting = false; }
}
const cut = k => Math.max(1, Math.floor(k / 4));
const barFor = r => Math.min(9000, 2500 + (r - 1) * 500);
function nextRound() {
  if (H.phase === 'result' && H.over) return finish();
  if (!H.deck.length) return finish();
  H.round++; deal();
}
function deal() {
  H.photo = H.deck.shift(); H.g = {}; H.result = null; H.over = false; H.phase = 'guess'; H.allAt = 0;
  H.end = +H.set.time ? Date.now() + H.set.time * 1000 + 2500 : 0;     // small allowance for the photo to load
  const used = store('wb-seen') || []; used.push(H.photo.pid); store('wb-seen', used.slice(-(PHOTOS.length - 12)));
  push();
}
function swap() { if (H.phase === 'guess' && H.deck.length) { deal(); toast('New photo'); } else toast('No spare photos left.'); }
function hostTick() {
  if (!H) return;
  if (H.phase === 'guess') {
    const need = alive().filter(isOn), all = need.length && need.every(p => H.g[p.id]);
    if (all && !H.allAt) H.allAt = Date.now();
    if ((all && Date.now() - H.allAt > 700) || (H.end && Date.now() > H.end + 1500)) return score();
  }
  if (Date.now() - lastBeat > 4000) push();
}
function score() {
  const ph = H.photo, st = H.set;
  const rows = alive().map(p => {
    const g = H.g[p.id]; if (!g) return { id: p.id, pts: 0, py: 0, pl: 0, at: Infinity };
    const d = g.lat == null ? null : km(g.lat, g.lon, ph.lat, ph.lon), py = yearPts(g.y - ph.year), pl = d == null ? 0 : placePts(d);
    return { id: p.id, y: g.y, lat: g.lat, lon: g.lon, km: d == null ? null : Math.round(d), py, pl, pts: py + pl, at: g.at };
  }).sort((a, b) => b.pts - a.pts || a.at - b.at);
  for (const r of rows) H.players.find(p => p.id === r.id).score += r.pts;
  let teamPts = null;
  if (st.mode === 'teams') {
    teamPts = H.t.map((_, i) => {
      const v = rows.filter(r => { const p = H.players.find(q => q.id === r.id); return p.team === i && (isOn(p) || r.y); }).map(r => r.pts);
      return v.length ? Math.round(st.best ? Math.max(...v) : v.reduce((a, b) => a + b) / v.length) : 0;
    });
    teamPts.forEach((v, i) => H.t[i] += v);
  }
  if (st.mode === 'royale') {
    const n = Math.min(cut(rows.length), rows.length - 1);
    rows.slice(rows.length - n).forEach(r => { r.out = true; H.players.find(p => p.id === r.id).out = H.round; });
    if (n > 0) H.over = rows.length - n <= 1; else H.over = true;
    H.total = H.round; for (let k = rows.length - n; k > 1; k -= cut(k)) H.total++;
  } else if (st.mode === 'survival') {
    if (rows[0].pts < barFor(H.round)) { rows[0].out = true; H.over = true; }
  }
  if (H.round >= H.total && st.mode !== 'royale') H.over = true;
  if (!H.deck.length) H.over = true;
  rows.forEach(r => delete r.at);
  H.result = { rows, teamPts, year: ph.year, lat: ph.lat, lon: ph.lon, place: ph.place, cap: ph.cap, by: ph.by, lic: ph.lic, link: ph.link };
  H.phase = 'result'; push();
}
function finish() { H.phase = 'end'; push(); }
function toLobby() { H.phase = 'lobby'; H.result = null; H.photo = null; H.players = H.players.filter(p => isOn(p)); H.players.forEach(p => { p.out = 0; p.score = 0; }); push(); }
function push() {
  if (!H) return; lastBeat = Date.now();
  const ph = H.photo;
  S = {
    n: Date.now(), code: H.code, solo: H.solo, phase: H.phase, set: H.set, round: H.round, total: H.total, t: H.t, over: !!H.over,
    left: H.phase === 'guess' && H.end ? Math.max(0, H.end - Date.now()) : null, bar: H.set.mode === 'survival' ? barFor(H.round) : null,
    photo: ph && H.phase !== 'lobby' ? { pid: ph.pid, url: ph.url, w: ph.w, h: ph.h } : null,
    next: H.phase !== 'lobby' && H.deck && H.deck[0] ? H.deck[0].url : null, result: H.phase === 'result' ? H.result : null,
    players: H.players.map(p => ({ id: p.id, name: p.name, team: p.team, score: p.score, out: p.out, tv: p.tv, on: isOn(p), done: !!H.g[p.id] }))
  };
  if (!H.solo) net.send(BASE + H.code + '/s', S, true);
  store('wb-host', { H, at: Date.now() }); gotState();
}

/* ---------- guest ---------- */
let lastHeard = 0, guestTimer = null, pending = null;
const tell = m => net.send(BASE + me.room + '/p', Object.assign({ id: me.id }, m));
function joinRoom(code) {
  role = 'guest'; me.room = code; sess('wb-me', me); sess('wb-role', 'guest'); S = null; lastHeard = Date.now(); location.hash = code;
  let firstN = 0; const hi = () => tell({ t: 'join', name: myName });
  net.start(BASE + code + '/s', m => {
    if (!m.players || !m.set || !Array.isArray(m.players)) return;
    if (S && m.n <= S.n) return;                      // copy from another relay, or old
    if (!S && Date.now() - m.n > 6 * 3600e3) return;  // leftover from a finished room
    if (!S && Math.abs(Date.now() - m.n) > 60000 && (!firstN || m.n <= firstN)) { firstN ||= m.n; return; }   // maybe an old saved copy: wait for a second, live one
    S = m; lastHeard = Date.now();
    const mine = S.players.find(p => p.id === me.id);
    if (!mine) hi();
    if (pending && (S.phase !== 'guess' || S.round !== pending.round || (mine && mine.done))) pending = null;
    gotState();
  }, hi);
  clearInterval(guestTimer); let k = 0;
  guestTimer = setInterval(() => { k++; if (pending) tell(pending); else if (!S && k % 2 === 0) hi(); else if (k % 3 === 0) tell({ t: 'ping' }); if (S && Date.now() - lastHeard > 15000) banner(true); if (!S) drawJoining(); }, 1800);
  drawJoining();
}
function sendGuess(g) {
  const m = { t: 'guess', round: S.round, pid: S.photo.pid, y: g.y, lat: g.lat, lon: g.lon };
  if (role === 'host') takeGuess(H.players.find(p => p.id === me.id), m); else { pending = m; tell(m); gotState(); }
}
function leave() {
  if (role === 'guest') tell({ t: 'bye' });
  else if (H && !H.solo) net.clear(BASE + H.code + '/s');
  clearInterval(guestTimer); clearInterval(hostTimer); store('wb-host', null); sess('wb-role', null); delete me.room; sess('wb-me', me);
  H = null; S = null; role = null; pending = null; screenKey = ''; kill(); setTimeout(() => net.stop(), 250);
  history.replaceState(null, '', location.pathname); drawHome();
}
let lock; async function wake() { try { lock = await navigator.wakeLock.request('screen'); } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S && S.phase !== 'lobby') { wake(); if (role === 'guest') tell({ t: 'ping' }); else push(); } });
let bannerOn = false; function banner(on) { if (on && !bannerOn) toast('Lost touch with the host. Trying to reconnect…'); bannerOn = on; if (on) setTimeout(() => bannerOn = false, 8000); }

/* ---------- screens ---------- */
let screenKey = '', maps = [], ui = {};
function kill() { maps.forEach(m => m.remove()); maps = []; ui = {}; document.querySelectorAll('dialog').forEach(d => d.remove()); }
function show(...els) { kill(); app.replaceChildren(...els); scrollTo(0, 0); }
const mine = () => S.players.find(p => p.id === me.id);
const color = p => S.set.mode === 'teams' ? TEAMS[p.team % 6][1] : COLORS[Math.max(0, S.players.findIndex(q => q.id === p.id)) % COLORS.length];

function gotState() {
  if (S.phase === 'guess') {
    const k = S.round + ':' + S.photo.pid, d = S.left == null ? 0 : Date.now() + S.left;
    if (k === deadKey && !deadline && d) { const f = S.players.find(p => p.done); if (f && f.id !== me.id && playing()) toast(`${f.name} locked in. ${RUSH} seconds left!`); }
    if (k !== deadKey || Math.abs(d - deadline) > 1500 || !d) { deadline = d; deadKey = k; }
  }
  if (S.next && okImg(S.next)) { new Image().src = S.next; }
  const key = S.phase + ':' + (S.phase === 'guess' ? S.round + ':' + S.photo.pid + ':' + !!playing() : S.phase === 'result' ? S.round : JSON.stringify([S.players, S.set, S.t]));
  if (key === screenKey) return patch();
  screenKey = key;
  ({ lobby: drawLobby, guess: drawGuess, result: drawResult, end: drawEnd })[S.phase]?.(); patch();
}
const playing = () => { const p = mine(); return p && !p.out && !p.tv; };

function drawHome() {
  const m = location.hash.slice(1).toUpperCase(), invited = /^[A-Z]{5}$/.test(m) ? m : '';
  const name = h('input.field', { id: 'name', maxlength: 18, autocomplete: 'given-name', placeholder: 'Your first name', value: myName });
  const code = h('input.field.code', { id: 'code', maxlength: 5, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'CODE', value: invited, 'aria-label': 'Room code' });
  const need = () => { myName = name.value.trim().slice(0, 18); store('wb-name', myName); if (!myName) { toast('Type your name first.'); name.focus(); return false; } return true; };
  const join = () => { const c = code.value.trim().toUpperCase(); if (!need()) return; if (!/^[A-Z]{5}$/.test(c)) { toast('The room code is five letters.'); code.focus(); return; } joinRoom(c); };
  const form = h('form.join', { onsubmit: e => { e.preventDefault(); join(); } }, code, h('button.btn', { cls: invited ? '' : 'alt', type: 'submit' }, 'Join'));
  const pic = (f, x) => h('.slide', null, h('i', { style: `background-image:url("https://commons.wikimedia.org/wiki/Special:FilePath/${f}?width=500")` }));
  show(h('main.page.home', null,
    h('div', null, h('h1', null, 'Whenabouts'), h('p.lead', null, 'Look at a photo. Guess where it was taken, and what year.')),
    h('.slides', { 'aria-hidden': 'true' }, pic('Mulberry_Street_NYC_c1900_LOC_3g04637u_edit.jpg'), pic('Fremont_Street_1952.JPG')),
    h('.stack', null, h('label.lab', null, 'Your name', name), form,
      h('button.btn', { cls: invited ? 'soft' : '', id: 'host', onclick: () => { if (need()) hostNew(false); } }, 'Start a group game'),
      h('button.btn.soft', { id: 'solo', onclick: () => { myName = name.value.trim(); store('wb-name', myName); hostNew(true); } }, 'Play solo'),
      h('p.hint', { style: 'font-size:13px' }, 'Photos from Wikimedia Commons. City names from ', h('a', { href: 'https://www.geonames.org', target: '_blank', rel: 'noopener', style: 'color:inherit' }, 'GeoNames'), ' (CC BY 4.0).'))));
}
function drawJoining() {
  if (ui.joining) { ui.joining.textContent = net.up ? 'Looking for room ' + me.room + '. If this takes more than a few seconds, check the code and that the host still has the game open.' : netSlow() ? NONET : 'Connecting…'; return; }
  show(h('main.page.stack', null, h('h1.big', null, 'Joining…'), ui.joining = h('p', null, 'Connecting…'), h('button.btn.soft', { onclick: leave }, 'Back')));
  const j = app.querySelector('p'); ui.joining = j;
}
function seg(label, key, opts, hint) {
  return h('.opt', null, h('b', null, label), h('.seg', { role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', 'data-k': key + v, 'aria-pressed': String(H.set[key] === v), onclick: () => { H.set[key] = v; if (key === 'teams' || v === 'teams') H.players.forEach((p, i) => p.team = i % H.set.teams); push(); } }, t))), hint && h('p.hint', null, hint));
}
const NOLIM = `Once the first person locks in, everyone else has ${RUSH} seconds.`;
const MODE = { ffa: 'Everyone plays for themselves. Highest total wins.', teams: 'Any number per team. Uneven teams are fine.', royale: 'The lowest score is knocked out each round until one player is left. Big groups lose a few at a time.', solo: 'A set number of photos. Beat your best score.', survival: 'Beat a target score to stay in. It starts at 2,500 and rises 500 a round.' };
function drawLobby() {
  shapes('countries').catch(() => {}); if (S.set.hard) shapes('land').catch(() => {});
  const host = role === 'host', st = S.set, url = location.origin + location.pathname + '#' + S.code, kids = [];
  if (!S.solo) {
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    kids.push(h('section.panel.wide', null, h('.room', null, h('img', { src: qr.createDataURL(6, 8), alt: 'QR code to join this room' }), h('div', null, h('p.hint', null, 'Room code'), h('p.big', null, S.code), h('p.hint', null, 'Scan, or open ' + location.host + location.pathname.replace(/\/(index\.html)?$/, '')),
      h('button.btn.sm.alt', { style: 'margin-top:10px', onclick: async () => { try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ title: 'Whenabouts', url }); else { await navigator.clipboard.writeText(url); toast('Link copied'); } } catch (e) {} } }, 'Send the link')), h('p.hint', { id: 'net', style: 'width:100%' }))));
  }
  if (host) kids.push(h('section.panel', null, h('h2', null, S.solo ? 'Solo game' : 'Game'),
    seg('Mode', 'mode', S.solo ? [['solo', 'Classic'], ['survival', 'Survival']] : [['ffa', 'Free for all'], ['teams', 'Teams'], ['royale', 'Battle royale']], MODE[st.mode]),
    st.mode === 'teams' && seg('Teams', 'teams', [2, 3, 4, 5, 6].map(n => [n, n])),
    st.mode === 'teams' && seg('Team score', 'best', [[false, 'Average'], [true, 'Best guess']]),
    seg('Map', 'hard', [[false, 'Normal'], [true, 'Hard']], st.hard ? 'Blank map: coastlines only. No names, no borders.' : 'Countries and cities are labelled.'),
    !['royale', 'survival'].includes(st.mode) && seg('Photos', 'rounds', [3, 5, 10, 15].map(n => [n, n])),
    seg('Time per photo', 'time', [[30, '30 s'], [60, '1 min'], [90, '90 s'], [180, '3 min'], [0, 'No limit']], !+st.time && !S.solo && NOLIM)));
  else kids.push(h('section.panel', null, h('h2', null, { ffa: 'Free for all', teams: 'Teams', royale: 'Battle royale' }[st.mode]), h('p', null, MODE[st.mode]), h('p.hint', { style: 'margin-top:8px' }, (st.hard ? 'Hard map' : 'Normal map') + ' · ' + (+st.time ? st.time + ' seconds a photo' : 'no time limit. ' + NOLIM))));
  if (!S.solo) {
    const ps = S.players.filter(p => !p.tv), list = st.mode !== 'teams'
      ? h('ul.who', null, ps.map(p => h('li', { cls: (p.on ? '' : 'off ') + (p.id === me.id ? 'me' : '') }, p.name)))
      : h('.teams', null, TEAMS.slice(0, st.teams).map(([n, c], i) => h('.team', { vars: { '--t': c } }, h('header', null, n, !mine()?.tv && mine()?.team !== i && h('button.btn.sm.alt', { 'data-team': i, onclick: () => { if (role === 'host') { H.players.find(p => p.id === me.id).team = i; push(); } else tell({ t: 'team', team: i }); } }, 'Join')), ps.filter(p => p.team === i).map(p => h('p', { cls: p.id === me.id ? 'me' : '' }, p.name)))));
    kids.push(h('section.panel', null, h('h2', null, plural(ps.length, 'player')), list,
      host && h('.seg', { style: 'margin-top:16px' }, st.mode === 'teams' && h('button', { onclick: () => { shuffle(H.players.filter(p => !p.tv)).forEach((p, i) => p.team = i % H.set.teams); push(); } }, 'Shuffle teams'),
        h('button', { 'aria-pressed': String(!!mine()?.tv), onclick: () => { const p = H.players.find(q => q.id === me.id); p.tv = !p.tv; push(); } }, 'Just show on this screen')),
      host && mine()?.tv && h('p.hint', { style: 'margin-top:8px' }, 'This screen shows the photos and scores but does not guess. Good for a TV.')));
  }
  kids.push(h('.stack.wide', null, host ? h('button.btn', { id: 'start', onclick: hostStart }, 'Start') : h('p.wait', null, 'Waiting for the host to start.'), h('button.btn.soft', { onclick: leave }, 'Leave')));
  const y = scrollY; show(h('main.page.lobby', null, kids)); scrollTo(0, y); drawNet();
}
function drawNet() { const e = document.getElementById('net'); if (e) e.textContent = net.up ? `Connected (${net.up} of ${BROKERS.length} relays). The host’s screen has to stay open during the game.` : netSlow() ? NONET : 'Connecting…'; }
const NONET = 'Can’t connect from this network yet. Try turning off any VPN, or switch between Wi-Fi and mobile data.', netSlow = () => net.at && Date.now() - net.at > 12000;
setInterval(drawNet, 3000);
document.addEventListener('net', drawNet);

/* maps */
const topo = {}; const shapes = kind => topo[kind] ||= fetch(`vendor/${kind}-50m.json`).then(r => r.json()).then(t => {
  // coastlines that cross the date line are unrolled and drawn on both edges of the map
  const f = topojson.feature(t, t.objects[kind]);
  return (f.features || [f]).filter(x => x.geometry).map(ft => { const g = ft.geometry, out = []; let best = 0, at = null;
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    let crossed = false;
    const rings = poly.map(ring => {
      let o = 0; const q = ring.map((c, i) => { if (i) { const d = c[0] - ring[i - 1][0]; if (d > 180) o -= 360; else if (d < -180) o += 360; } if (o) crossed = true; return [c[0] + o, c[1]]; });
      const a = q[0], z = q[q.length - 1]; if (Math.abs(z[0] - a[0]) > 300) q.push([z[0], -89], [a[0], -89], a.slice());
      return q;
    });
    let A = 0, cx = 0, cy = 0; const q = rings[0]; for (let i = 0; i < q.length - 1; i++) { const k = q[i][0] * q[i + 1][1] - q[i + 1][0] * q[i][1]; A += k; cx += (q[i][0] + q[i + 1][0]) * k; cy += (q[i][1] + q[i + 1][1]) * k; }
    if (Math.abs(A) > best) { best = Math.abs(A); at = [cy / (3 * A), cx / (3 * A)]; }
    for (const s of crossed ? [-360, 0, 360] : [0]) out.push(rings.map(q => q.map(c => [c[0] + s, c[1]])));
  }
  return { type: 'Feature', properties: { name: ft.properties?.name || '', size: best, at }, geometry: { type: 'MultiPolygon', coordinates: out } }; });
}).catch(e => { delete topo[kind]; throw e; });
/* labels: most important first, skipping any that would overlap */
function labels(m, feats) {
  const lands = feats.filter(f => f.properties.at && f.properties.name !== 'Antarctica').map(f => ({ t: f.properties.name.replace('United States of America', 'United States'), ll: f.properties.at, size: f.properties.size })).sort((a, b) => b.size - a.size);
  const group = L.layerGroup().addTo(m);
  const draw = () => {
    const z = m.getZoom(), sz = m.getSize(), boxes = [], out = [];
    const put = (t, ll, cls, px, dy) => {
      const p = m.latLngToContainerPoint(ll), w = t.length * px * .56 + 10, b = [p.x - w / 2, p.y - px * .7 + dy, p.x + w / 2, p.y + px * .7 + dy];
      if (b[0] < 2 || b[1] < 2 || b[2] > sz.x - 2 || b[3] > sz.y - 2 || boxes.some(o => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) return;
      boxes.push(b); out.push([t, ll, cls]);
    };
    const px = z < 3 ? 12 : 14, k = 2 ** z;
    for (const c of lands) if (Math.sqrt(c.size) * k > 38) put(c.t, c.ll, 'cn', px, 0);
    const n = z < 2.5 ? 0 : z < 3.5 ? 45 : z < 4.5 ? 160 : z < 5.5 ? 420 : CITIES.length;
    for (let i = 0; i < n && i < CITIES.length && out.length < 110; i++) { const c = CITIES[i]; put(c[0], [c[1], c[2]], 'ct', 12, 9); }
    group.clearLayers();
    for (const [t, ll, cls] of out) { const e = document.createElement('span'); e.textContent = t; L.marker(ll, { interactive: false, keyboard: false, pane: 'names', icon: L.divIcon({ className: 'lbl ' + cls, html: e, iconSize: [0, 0] }) }).addTo(group); }
  };
  m.on('moveend resize', draw); draw();
}
function worldMap(el, hard) {
  const m = L.map(el, { zoomControl: false, attributionControl: false, minZoom: 0, maxZoom: 7, zoomSnap: .25, worldCopyJump: false, maxBounds: [[-85, -200], [85, 200]], maxBoundsViscosity: .8, preferCanvas: true });
  maps.push(m); m.setView([20, 10], innerWidth < 860 ? .75 : 1.25);
  m.createPane('names').style.cssText = 'z-index:450;pointer-events:none';
  const load = (n = 0) => shapes(hard ? 'land' : 'countries').then(fs => {
    if (!maps.includes(m)) return;
    L.geoJSON({ type: 'FeatureCollection', features: fs }, { interactive: false, smoothFactor: 1.2, style: hard ? { stroke: false, fillColor: '#f0e6cf', fillOpacity: 1 } : { color: '#b39a6c', weight: 1, fillColor: '#f0e6cf', fillOpacity: 1 } }).addTo(m);
    if (!hard) labels(m, fs);
  }).catch(() => { if (n < 4) setTimeout(() => load(n + 1), 1500); else toast('The map did not load. Check the internet.'); });
  load();
  setTimeout(() => m.invalidateSize(), 60); return m;
}
const dot = (c, s = 22) => L.divIcon({ className: '', html: `<div class="pin" style="--c:${c};width:${s}px;height:${s}px"></div>`, iconSize: [s, s] });

let guess = { key: '' };
function drawGuess() {
  const key = S.round + ':' + S.photo.pid; if (guess.key !== key) guess = { key, y: 1963, lat: null, lon: null, touched: false };
  const play = playing(), photo = h('.pane.photo', null, h('div')), els = [];
  els.push(h('.top', null, ui.round = h('span', null, S.set.mode === 'survival' ? `Round ${S.round}. Need ${fmt(S.bar)}` : `Photo ${S.round} of ${S.total}`), ui.count = h('span'), ui.time = h('span.time', { 'aria-label': 'Time left' }), h('button.menu', { onclick: openMenu }, 'Menu')), photo);
  const g = h('main.game', { cls: play ? '' : 'tv' }, els); ui.dock = h('.dock');
  let mapEl;
  if (play) {
    mapEl = h('.pane.map', { cls: S.set.hard ? 'hard' : '' }, h('div'), h('button.swap', { onclick: () => { const b = g.classList.toggle('mapbig'); ui.swap.textContent = b ? 'Bigger photo' : 'Bigger map'; maps.forEach(m => m.invalidateSize()); fit(); } }, 'Bigger map'));
    ui.swap = null; g.append(mapEl); ui.swap0 = mapEl.lastChild;
  }
  g.append(ui.dock); show(g);
  Object.assign(ui, { round: g.querySelector('.top span'), count: g.querySelectorAll('.top span')[1], time: g.querySelector('.time'), dock: g.querySelector('.dock'), swap: g.querySelector('.swap') });
  if (!play) g.style.gridTemplateRows = 'auto minmax(0,1fr) auto';
  // photo viewer: Leaflet on a flat plane gives pinch, drag and wheel zoom
  const w = S.photo.w || 1280, ht = S.photo.h || 900, b = [[0, 0], [ht, w]];
  const pm = L.map(photo.firstChild, { crs: L.CRS.Simple, zoomControl: false, attributionControl: false, zoomSnap: 0, zoomDelta: .5, minZoom: -5, maxZoom: 3, maxBounds: b, maxBoundsViscosity: 1 });
  maps.push(pm);
  const fit = () => { pm.setMinZoom(-5); pm.invalidateSize(); pm.fitBounds(b, { animate: false }); pm.setMinZoom(pm.getZoom()); };
  if (okImg(S.photo.url)) L.imageOverlay(S.photo.url, b, { alt: 'Photo to place and date' }).on('error', () => toast(role === 'host' ? 'This photo did not load. Use Menu, then Swap photo.' : 'This photo did not load on your phone.')).addTo(pm);
  fit(); setTimeout(fit, 80); ui.fit = fit;
  if (play) {
    const wm = worldMap(mapEl.firstChild, S.set.hard); let mk;
    const put = () => { const ll = [guess.lat, guess.lon]; mk ? mk.setLatLng(ll) : mk = L.marker(ll, { icon: dot('#d92b1f', 26), keyboard: false }).addTo(wm); if (ui.go) { ui.go.disabled = false; ui.go.textContent = 'Lock in guess'; } };
    wm.on('click', e => { if (sent()) return; guess.lat = Math.max(-85, Math.min(85, e.latlng.lat)); guess.lon = Math.max(-180, Math.min(180, e.latlng.lng)); guess.touched = true; put(); });
    ui.drawDock = () => {
      const out = h('output', null, guess.y), r = h('input', { type: 'range', id: 'year', min: Y0, max: Y1, value: guess.y, 'aria-label': 'Year' });
      const set = v => { guess.y = Math.max(Y0, Math.min(Y1, +v)); guess.touched = true; r.value = guess.y; out.textContent = guess.y; };
      r.addEventListener('input', () => set(r.value));
      ui.go = h('button.btn', { id: 'go', disabled: guess.lat == null, onclick: () => sendGuess(guess) }, guess.lat == null ? 'Tap the map to drop a pin' : 'Lock in guess');
      ui.dock.replaceChildren(h('.year', null, h('button', { onclick: () => set(guess.y - 1), 'aria-label': 'One year earlier' }, '−'), r, h('button', { onclick: () => set(guess.y + 1), 'aria-label': 'One year later' }, '+'), out), ui.go);
    };
    if (guess.lat != null) put();
  }
  ui.mode = '';
}
const sent = () => !!(mine()?.done || pending);
function patch() {
  if (!S || S.phase !== 'guess' || !ui.dock) return;
  const need = S.players.filter(p => !p.out && !p.tv && p.on), done = need.filter(p => p.done).length;
  ui.count.textContent = S.solo ? '' : `${done}/${need.length} in`;
  const mode = !playing() ? 'watch' : sent() ? 'sent' : 'play';
  if (mode === 'play') { if (ui.mode !== 'play') ui.drawDock(); }
  else {
    const left = need.filter(p => !p.done && p.id !== me.id).map(p => p.name);
    ui.dock.replaceChildren(h('p.wait', null, mode === 'watch' ? (mine()?.tv ? `${done} of ${need.length} guesses in` : 'You’re out, so you’re watching this one.') : `Locked in: ${guess.y}. ` + (left.length ? 'Waiting for ' + (left.length > 3 ? left.length + ' players' : left.join(', ')) + '.' : '')));
  }
  ui.mode = mode;
}
setInterval(() => {
  if (!S || S.phase !== 'guess' || !ui.time) return;
  if (!deadline) { ui.time.textContent = ''; return; }
  const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  ui.time.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); ui.time.classList.toggle('low', s <= 10);
  if (deadline - Date.now() < 700 && playing() && !sent() && guess.touched) sendGuess(guess);
}, 250);
function openMenu() {
  const d = h('dialog'), b = (t, f, c = 'soft') => h('button.btn', { cls: c, onclick: () => { d.close(); d.remove(); f(); } }, t);
  d.append(h('h2', null, S.solo ? 'Menu' : 'Room ' + S.code), h('.stack', null,
    role === 'host' && S.phase === 'guess' && b('Swap photo', swap), role === 'host' && S.phase === 'guess' && !S.solo && b('End this round now', () => H.phase === 'guess' && score()),
    role === 'host' && b('End game', finish), b('Leave', leave), b('Keep playing', () => {}, 'alt')));
  document.body.append(d); d.showModal();
}
function ranked() {
  const r = S.set.mode === 'royale';
  return S.players.filter(p => !p.tv).slice().sort((a, b) => r ? (b.out > 0 ? b.out : b.out ? -1 : 1e9) - (a.out > 0 ? a.out : a.out ? -1 : 1e9) || b.score - a.score : b.score - a.score);
}
const rowEl = (n, name, small, p, psmall, o = {}) => h('li', { cls: (o.me ? 'me ' : '') + (o.out ? 'out' : ''), vars: o.c ? { '--t': o.c } : null }, h('span.n', null, n), h('div', null, h('b', null, name), small && h('small', null, small)), h('div.p', null, p, psmall && h('small', null, psmall)));
const dist = k => k == null ? 'no pin' : k <= 25 ? 'spot on' : fmt(k * .6214) + ' mi (' + fmt(k) + ' km) off';
function drawResult() {
  const R = S.result, rows = R.rows, by = id => S.players.find(p => p.id === id) || { name: '?', id }, st = S.set;
  const hero = h('.hero', null, h('div')), outs = rows.filter(r => r.out).map(r => by(r.id).name);
  let head = null;
  if (st.mode === 'royale') head = outs.length ? 'Knocked out: ' + outs.join(', ') : null;
  if (st.mode === 'survival') head = rows[0]?.out ? `Out! You needed ${fmt(S.bar)}.` : `Through! You needed ${fmt(S.bar)}.`;
  const standings = !S.solo && st.mode !== 'royale' && S.round > 1 && (st.mode === 'teams'
    ? h('ol.rows', null, S.t.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(([v, i], n) => rowEl(n + 1, TEAMS[i][0], null, fmt(v), null, { c: TEAMS[i][1] })))
    : h('ol.rows', null, ranked().map((p, i) => rowEl(i + 1, p.name, null, fmt(p.score), null, { c: color(p), me: p.id === me.id }))));
  show(h('main.res', null, hero, h('.page.stack', null,
    h('.answer', null, h('img', { src: okImg(S.photo.url) ? S.photo.url : '', alt: '' }), h('div', null, h('h2', null, R.year), h('p', null, h('b', null, R.place)))),
    h('p', null, R.cap + '.'), h('p.hint', null, 'Photo: ' + (R.by || 'Wikimedia Commons') + (R.lic ? ', ' + R.lic : '') + ' ', okLink(R.link) && h('a', { href: R.link, target: '_blank', rel: 'noopener' }, 'source')),
    head && h('h2.big', { style: 'font-size:32px' }, head),
    R.teamPts && h('ol.rows', null, R.teamPts.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map(([v, i], n) => rowEl(n + 1, TEAMS[i][0], 'This photo', fmt(v), null, { c: TEAMS[i][1] }))),
    h('ol.rows', null, rows.map((r, i) => { const p = by(r.id); return rowEl(S.solo ? '' : i + 1, p.name, r.y ? `${r.y} (${r.y === R.year ? 'exact' : Math.abs(r.y - R.year) + ' off'}) · ${dist(r.km)}` : 'No guess', fmt(r.pts), r.y ? `${fmt(r.py)} + ${fmt(r.pl)}` : null, { c: color(p), me: !S.solo && r.id === me.id, out: r.out }); })),
    standings && h('h3', { style: 'margin-top:10px;font-size:20px' }, 'Totals'), standings,
    S.solo && st.mode === 'solo' && h('p.wait', null, 'Total so far: ' + fmt(S.players[0].score)),
    h('.host', null, role === 'host' ? h('button.btn', { id: 'next', onclick: nextRound }, S.over ? 'See the final result' : 'Next photo') : h('p.wait', null, 'Waiting for the host.')))));
  const m = worldMap(hero.firstChild, false), ans = [R.lat, R.lon], pts = [ans], svg = L.svg();
  rows.forEach(r => { if (r.lat == null) return; const c = color(by(r.id)), g = [r.lat, r.lon]; pts.push(g); L.polyline([g, ans], { color: c, weight: 2, dashArray: '5 6', interactive: false, renderer: svg }).addTo(m); const mk = L.marker(g, { icon: dot(c, 18), interactive: true }).addTo(m); const tip = document.createElement('span'); tip.textContent = by(r.id).name; mk.bindTooltip(tip, { permanent: rows.length <= 8 && !S.solo, direction: 'top', offset: [0, -8], className: 'nm' }); });
  L.marker(ans, { icon: L.divIcon({ className: '', html: '<div class="star" style="width:34px;height:34px">★</div>', iconSize: [34, 34] }), zIndexOffset: 1000 }).addTo(m);
  setTimeout(() => { if (maps.includes(m)) { m.invalidateSize(); pts.length > 1 ? m.fitBounds(pts, { padding: [44, 44], maxZoom: 7, animate: false }) : m.setView(ans, 4); } }, 80);
}
function drawEnd() {
  const st = S.set, r = ranked(); let title, sub = '', list;
  if (S.solo) {
    const p = r[0], k = 'wb-best-' + st.mode + (st.mode === 'solo' ? st.rounds : '') + (st.hard ? 'h' : ''), best = store(k) || 0, v = st.mode === 'survival' ? S.round - (H.result && !H.result.rows[0]?.out ? 0 : 1) : p.score;
    title = st.mode === 'survival' ? 'Survived ' + plural(v, 'round') : fmt(v) + ' points'; sub = v > best ? 'A new personal best.' : 'Your best is ' + (st.mode === 'survival' ? plural(best, 'round') : fmt(best)) + '.';
    if (v > best) store(k, v); if (st.mode === 'solo') sub = 'Out of ' + fmt(S.round * 10000) + '. ' + sub;
  } else if (st.mode === 'teams') {
    const t = S.t.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]); title = t[0][0] === t[1][0] ? 'It’s a tie!' : TEAMS[t[0][1]][0] + ' team wins!';
    list = [h('ol.rows', null, t.map(([v, i], n) => rowEl(n + 1, TEAMS[i][0], S.players.filter(p => p.team === i && !p.tv).map(p => p.name).join(', '), fmt(v), null, { c: TEAMS[i][1] }))), h('h3', { style: 'font-size:20px' }, 'Best players')];
  } else title = r[0] ? r[0].name + ' wins!' : 'Game over';
  show(h('main.page.stack', { style: 'gap:18px' }, h('h1.big', { style: 'font-size:clamp(46px,14vw,96px)' }, title), sub && h('p.lead', null, sub), list,
    !S.solo && h('ol.rows', null, r.map((p, i) => rowEl(i + 1, p.name, st.mode === 'royale' ? (p.out > 0 ? 'Out in round ' + p.out : p.out ? 'Joined late' : 'Last one standing') : null, fmt(p.score), null, { c: color(p), me: p.id === me.id }))),
    role === 'host' ? h('button.btn', { id: 'again', onclick: toLobby }, 'Play again') : h('p.wait', null, 'Waiting for the host to start another.'), h('button.btn.soft', { onclick: leave }, 'Leave')));
}
addEventListener('resize', () => { maps.forEach(m => m.invalidateSize()); ui.fit && ui.fit(); });

/* ---------- boot: pick up where a reload left off ---------- */
const saved = store('wb-host');
if (sess('wb-role') === 'host' && saved && Date.now() - saved.at < 6 * 3600e3) { H = saved.H; H.players.forEach(p => seen[p.id] = Date.now()); hostRun(); }
else if (sess('wb-role') === 'guest' && me.room && myName) joinRoom(me.room);
else drawHome();
})();
