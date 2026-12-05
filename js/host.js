// =====================================================================
// Play the Market Live: the TV. Opens a room, keeps the list of players,
// runs the engine, draws the big screen and sends each phone its own view.
// =====================================================================

// ---------------------------------------------------------- lobby state
const lobby = {
  code: null,
  players: [],   // { id, name, token, connId, connected }
  vipId: null,   // the first player to join runs the menus
  status: 'Opening a room…',
};
let nextPlayerId = 1;
let net = null;
const connToPlayer = new Map();

function joinUrl() {
  const dir = location.pathname.replace(/[^/]*$/, '');
  return location.origin + dir + '?room=' + lobby.code + (LOCAL ? '&local=1' : '');
}
function shortUrl() {
  return (location.host + location.pathname.replace(/[^/]*$/, '')).replace(/\/$/, '');
}

// ---------------------------------------------------------- opening a room
function openRoom(code) {
  lobby.code = code || newRoomCode();
  net = Net.host(lobby.code, {
    onOpen() { lobby.status = ''; changed(); },
    onMessage: onMessage,
    onClose(connId) {
      const pid = connToPlayer.get(connId);
      connToPlayer.delete(connId);
      const lp = lobby.players.find(p => p.id === pid);
      if (lp && lp.connId === connId) { lp.connected = false; changed(); }
    },
    onError(text) {
      if (text === 'taken') { net.close(); openRoom(); return; } // pick another code
      lobby.status = text; changed();
    },
  });
}

// ---------------------------------------------------------- messages from phones
function onMessage(connId, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'hello') return hello(connId, msg);
  const pid = connToPlayer.get(connId);
  const lp = lobby.players.find(p => p.id === pid);
  if (!lp) return;
  const gp = G && byId(pid);
  const isVip = pid === lobby.vipId;
  switch (msg.t) {
    case 'answer': if (gp) answer(gp, msg.pid, msg.value); break;
    case 'trade': if (gp) { const r = trade(gp, msg.op, msg.ticker, msg.amount); sendTo(lp, { t: 'toast', text: r }); changed(); } break;
    case 'done': if (gp) markDone(gp); break;
    case 'vip': if (isVip) vipCommand(msg); break;
  }
}
function hello(connId, msg) {
  const name = String(msg.name || '').trim().slice(0, 14) || 'Player';
  // Coming back: same phone (token) gets its seat back
  let lp = lobby.players.find(p => p.token && p.token === msg.token);
  if (!lp && G && !G.over) {
    // During a game, a new phone may take over a disconnected seat with the same name
    lp = lobby.players.find(p => !p.connected && p.name.toLowerCase() === name.toLowerCase());
    if (!lp) return net.send(connId, { t: 'reject', reason: 'A game is already running in room ' + lobby.code + '. Wait for it to finish, or rejoin with the same name you used.' });
  }
  if (!lp) {
    if (lobby.players.length >= 8) return net.send(connId, { t: 'reject', reason: 'This room is full (8 players).' });
    let n = name, k = 2;
    while (lobby.players.some(p => p.name.toLowerCase() === n.toLowerCase())) n = name.slice(0, 12) + ' ' + k++;
    lp = { id: nextPlayerId++, name: n, token: msg.token || String(Math.random()), connId, connected: true };
    lobby.players.push(lp);
    if (!lobby.vipId) lobby.vipId = lp.id;
  }
  if (lp.connId && lp.connId !== connId) connToPlayer.delete(lp.connId);
  lp.connId = connId; lp.connected = true;
  connToPlayer.set(connId, lp.id);
  net.send(connId, { t: 'welcome', id: lp.id, name: lp.name, token: lp.token, code: lobby.code });
  changed();
}
function vipCommand(msg) {
  if (msg.cmd === 'set' && !G) {
    const k = msg.key, v = msg.value;
    const allowed = { bots: [0, 1, 2, 3, 4, 5], botStyle: ['casual', 'sharp', 'mixed'], rounding: ['rounded', 'exact'],
      tradeSeconds: [45, 60, 90, 120, 0], pace: ['auto', 'vip'], balanced: [true, false], cap: [true, false], rolled: [true, false], hypeEnd: [true, false] };
    if (allowed[k] && allowed[k].includes(v)) settings[k] = v;
  }
  if (msg.cmd === 'start' && (!G || G.over)) startGame();
  if (msg.cmd === 'next' && G) resume();
  if (msg.cmd === 'skip' && G) skipWaiting();
  if (msg.cmd === 'endtrade' && G) endTrading();
  if (msg.cmd === 'lobby' && G && G.over) { G = null; }
  changed();
}
function startGame() {
  if (!lobby.players.length) return;
  runGame(lobby.players.map(p => ({ id: p.id, name: p.name })));
}

// ---------------------------------------------------------- what each phone sees
function sendTo(lp, msg) { if (lp && lp.connected && lp.connId) net.send(lp.connId, msg); }
function phoneView(lp) {
  const base = { t: 'state', code: lobby.code, settings: Object.assign({}, settings), vip: lp.id === lobby.vipId,
    lobby: lobby.players.map(p => ({ name: p.name, connected: p.connected, vip: p.id === lobby.vipId })) };
  if (!G) return Object.assign(base, { screen: 'lobby' });
  const p = byId(lp.id);
  if (!p) return Object.assign(base, { screen: 'watching' });
  const pr = G.prompts[p.id];
  const watch = p.effect === 'Insider Trading' && p.insiderTarget ? p.insiderTarget : null;
  const waiting = Object.keys(G.prompts).map(id => byId(Number(id)).name);
  return Object.assign(base, {
    screen: G.over ? 'results' : 'game',
    day: G.day, lastDay: G.lastDay, step: G.step,
    prices: G.prices, arrows: G.arrows, hype: [...G.hype],
    trading: G.trading, tradeLeft: G.tradeEnds ? Math.max(0, Math.round((G.tradeEnds - Date.now()) / 1000)) : null, done: p.done,
    banner: G.banner, waiting,
    slots: {
      pre: G.slots.pre && G.flipped.pre ? cardView(G.slots.pre) : null,
      live: G.slots.live && G.flipped.live ? cardView(G.slots.live) : null,
      after: G.slots.after && G.flipped.after ? cardView(G.slots.after) : null,
    },
    known: { live: !G.flipped.live && p.known.live ? cardView(p.known.live) : null, after: !G.flipped.after && p.known.after ? cardView(p.known.after) : null },
    me: {
      id: p.id, name: p.name, cash: p.cash, worth: worth(p), shares: p.shares, shorts: p.shorts,
      hand: p.hand.map(c => ({ card: c, why: legal(p, c) })), effect: p.effect, effectLeft: p.effectLeft,
      investigated: p.investigated, bell: p.bell ? p.bell.card : null, mmReady: p.effect === 'Market Maker' && !p.mmUsed && G.day > 0,
      maxBuy: Object.fromEntries(TICKERS.map(t => [t, G.prices[t] === null ? 0 : maxBuyDollars(p, t)])),
      notices: p.notices,
    },
    prompt: pr ? { id: pr.id, kind: pr.kind, title: pr.title, text: pr.text, options: pr.options ? pr.options.map(o => ({ label: o.label, sub: o.sub })) : null } : null,
    insider: watch ? { name: watch.name, hand: watch.hand, bell: watch.bell && !G.flipped.live ? watch.bell.card : null } : null,
    players: G.players.map(o => ({ name: o.name, bot: !o.human, worth: worth(o), cash: o.cash, effect: o.effect, today: o.today, done: o.done,
      shares: o.shares })),
    log: G.log.slice(-14),
    results: G.over ? results() : null,
  });
}
function results() {
  return {
    ranking: G.players.slice().sort((a, b) => worth(b) - worth(a)).map(p => ({ name: p.name, bot: !p.human, worth: worth(p) })),
    worthByDay: G.players.map(p => ({ name: p.name, values: p.worthByDay })),
    bankrupt: G.stats.bankrupt, splits: G.stats.splits,
  };
}

// ---------------------------------------------------------- change → redraw and send
let pendingRender = false;
function changed() {
  if (pendingRender) return;
  pendingRender = true;
  setTimeout(() => {
    pendingRender = false;
    renderTV();
    for (const lp of lobby.players) sendTo(lp, phoneView(lp));
  }, 60);
}

// ---------------------------------------------------------- the TV picture
const COLORS = ['#2fbf71', '#ef5b5f', '#6cb6ff', '#f2c94c', '#c58af9', '#f08c4a', '#5ad1d1', '#e48ac0', '#b4d455', '#d9a066', '#8fa3ff', '#ff9e9e', '#a0e8af', '#ffd3a8'];
function spark(t) {
  const h = G.hist[t].slice(-24).filter(x => x !== null && x !== undefined);
  if (h.length < 2) return '<svg viewBox="0 0 100 22" preserveAspectRatio="none"><line x1="0" y1="11" x2="100" y2="11" stroke="#2a302d" stroke-width="2"></line></svg>';
  const lo = Math.min(...h), hi = Math.max(...h), span = hi - lo || 1;
  const pts = h.map((v, i) => (i / (h.length - 1) * 100).toFixed(1) + ',' + (19 - (v - lo) / span * 16).toFixed(1)).join(' ');
  return '<svg viewBox="0 0 100 22" preserveAspectRatio="none"><polyline points="' + pts + '" fill="none" stroke="' + (h[h.length - 1] >= h[0] ? '#2fbf71' : '#ef5b5f') + '" stroke-width="2" vector-effect="non-scaling-stroke"></polyline></svg>';
}
function boardHTML() {
  const now = Date.now();
  return '<div class="board">' + ROLL_ORDER.map((s, i) => '<div class="sector"><div class="sector-name"><b>' + s.toUpperCase() + '</b><em>ROLL ' + (i + 1) + '</em></div>' +
    SECTORS[s].map(t => {
      const p = G.prices[t];
      if (p === null) return '<div class="stock dead"><div class="tk">' + t + '</div><div class="px">BANKRUPT</div><div class="chg">relists at $5</div></div>';
      const ch = Math.round((p / START[t] - 1) * 100);
      const f = G.flash[t] && now - G.flash[t].at < 2500 ? (G.flash[t].dir > 0 ? ' flash-up' : ' flash-down') : '';
      const arrow = G.arrows[t] === 1 ? '<span class="up">▲</span>' : G.arrows[t] === -1 ? '<span class="down">▼</span>' : '';
      return '<div class="stock' + f + '"><div class="tk"><span>' + t + ' ' + arrow + (G.hype.has(t) ? ' <span class="star">★</span>' : '') + '</span></div>' +
        '<div class="px">' + money(p) + '</div>' + spark(t) +
        '<div class="chg"><span class="' + (ch > 0 ? 'up' : ch < 0 ? 'down' : '') + '">' + (ch > 0 ? '+' : '') + ch + '%</span><span>from ' + money(START[t]) + '</span></div></div>';
    }).join('') + '</div>').join('') + '</div>';
}
function slotsHTML() {
  const names = { pre: 'PRE-MARKET', live: 'LIVE', after: 'AFTER-HOURS' };
  return '<div class="slots">' + ['pre', 'live', 'after'].map(k => {
    const c = G.slots[k];
    if (c && G.flipped[k]) return marketCardHTML(cardView(c), names[k]);
    return marketBackHTML(names[k] + (c ? ' · FACE DOWN' : ''));
  }).join('') + '</div>';
}
function playersHTML() {
  const ranked = G.players.slice().sort((a, b) => worth(b) - worth(a));
  return '<div class="players">' + ranked.map((p, i) => {
    const lp = lobby.players.find(x => x.id === p.id);
    const waiting = G.prompts[p.id] || (G.trading && !p.done);
    const status = !p.human ? 'COMPUTER' : lp && !lp.connected ? 'RECONNECTING' : waiting ? (G.trading ? 'TRADING' : 'THINKING') : (G.trading ? 'DONE' : '');
    return '<div class="prow' + (waiting ? ' waiting' : '') + '"><span class="rank">' + (i + 1) + '</span>' +
      '<span class="pname"><i style="background:' + COLORS[G.players.indexOf(p) % COLORS.length] + '"></i>' + esc(p.name) + '</span>' +
      '<span class="pworth">' + cash(worth(p)) + '</span>' +
      '<span class="pstatus">' + esc(status) + '</span>' +
      '<span class="ptoday">' + esc(p.today || '') + (p.effect ? ' · <b>' + esc(p.effect) + '</b>' : '') + (p.investigated ? ' · <b class="down">INVESTIGATED</b>' : '') + '</span></div>';
  }).join('') + '</div>';
}
function bannerHTML() {
  const b = G.banner;
  let extra = '';
  if (G.trading) {
    const left = G.tradeEnds ? Math.max(0, Math.round((G.tradeEnds - Date.now()) / 1000)) : null;
    const done = G.players.filter(p => p.human && p.done).length, humans = G.players.filter(p => p.human).length;
    extra = '<div class="clock">' + (left !== null ? Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') : 'NO LIMIT') + '</div><div class="bsub">' + done + ' of ' + humans + ' traders done</div>';
  } else {
    const waiting = Object.keys(G.prompts).map(id => byId(Number(id)).name);
    if (waiting.length) extra = '<div class="bsub">Waiting for ' + esc(waiting.join(', ')) + '…</div>';
  }
  return '<div class="banner"><div class="btitle">' + esc(b ? b.title : '') + '</div><div class="btext">' + esc(b ? b.text : '') + '</div>' + extra + '</div>';
}
function tapeHTML() {
  return '<div class="tape">' + G.log.slice(-9).map(e => '<div class="t k-' + (e.cls || 'move') + '">' + esc(e.text) + '</div>').join('') + '</div>';
}
function lobbyHTML() {
  const url = lobby.code ? joinUrl() : '';
  let qr = '';
  if (url && typeof qrcode !== 'undefined') { const q = qrcode(0, 'M'); q.addData(url); q.make(); qr = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }); }
  return '<div class="lobby">' +
    '<div class="lobby-left"><h1>PLAY THE<br>MARKET</h1><p class="sub">THE STOCK MARKET PARTY GAME</p>' +
    '<div class="howto"><div>1. On your phone, go to <b>' + esc(shortUrl()) + '</b></div><div>2. Enter room code</div><div class="code">' + esc(lobby.code || '····') + '</div>' +
    (lobby.status ? '<div class="status">' + esc(lobby.status) + '</div>' : '') + '</div></div>' +
    '<div class="lobby-right"><div class="qr">' + (qr || '<div class="noqr">Scan code unavailable. Use the address on the left.</div>') + '</div><div class="label">OR SCAN TO JOIN</div>' +
    '<div class="joined"><div class="label">TRADERS (' + lobby.players.length + '/8)</div>' +
    (lobby.players.length ? lobby.players.map((p, i) => '<div class="jp"><i style="background:' + COLORS[i % COLORS.length] + '"></i>' + esc(p.name) + (p.id === lobby.vipId ? ' <span class="vip">RUNS THE MENU</span>' : '') + (p.connected ? '' : ' <span class="off">(reconnecting)</span>') + '</div>').join('') : '<div class="jp muted">Nobody yet</div>') +
    '<div class="jp muted">+ ' + settings.bots + ' computer trader' + (settings.bots === 1 ? '' : 's') + '</div></div>' +
    '<div class="label">' + (lobby.players.length ? 'THE FIRST PLAYER STARTS THE GAME FROM THEIR PHONE' : 'THE FIRST PLAYER TO JOIN RUNS THE MENU') + '</div></div></div>';
}
function resultsHTML() {
  const r = results();
  const days = G.players[0].worthByDay.length;
  const all = G.players.flatMap(p => p.worthByDay);
  const lo = Math.min(...all) * 0.95, hi = Math.max(...all) * 1.05;
  const W = 900, H = 420, L = 80, R = 20, T = 20, B = 40;
  const x = i => L + i / Math.max(1, days - 1) * (W - L - R), y = v => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  let grid = '';
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="#2a302d"></line><text x="' + (L - 10) + '" y="' + (y(v) + 6) + '" fill="#9aa39e" font-size="16" text-anchor="end" font-family="IBM Plex Mono, monospace">' + cash(v) + '</text>'; }
  for (let i = 0; i < days; i++) grid += '<text x="' + x(i) + '" y="' + (H - 10) + '" fill="#9aa39e" font-size="16" text-anchor="middle" font-family="IBM Plex Mono, monospace">' + (i === 0 ? 'Start' : 'D' + i) + '</text>';
  const lines = G.players.map((p, i) => '<polyline points="' + p.worthByDay.map((v, k) => x(k) + ',' + y(v)).join(' ') + '" fill="none" stroke="' + COLORS[i % COLORS.length] + '" stroke-width="4"></polyline>').join('');
  return '<div class="results"><div class="res-left"><div class="label">CLOSING BELL</div><h1>' + esc(r.ranking[0].name.toUpperCase()) + ' WINS</h1>' +
    '<div class="rank-list">' + r.ranking.map((p, i) => '<div class="rr"><span class="rank">' + (i + 1) + '</span><span class="pname">' + esc(p.name) + (p.bot ? ' <em>computer</em>' : '') + '</span><span class="pworth">' + cash(p.worth) + '</span></div>').join('') + '</div>' +
    '<div class="label">THE FIRST PLAYER CAN START A NEW GAME FROM THEIR PHONE</div></div>' +
    '<div class="res-right"><div class="label">NET WORTH BY DAY</div><svg viewBox="0 0 ' + W + ' ' + H + '" class="chart">' + grid + lines + '</svg>' +
    '<div class="legend">' + G.players.map((p, i) => '<span><i style="background:' + COLORS[i % COLORS.length] + '"></i>' + esc(p.name) + '</span>').join('') + '</div></div></div>';
}
function renderTV() {
  const tv = document.getElementById('tv');
  let html;
  if (!G) html = lobbyHTML();
  else if (G.over) html = resultsHTML();
  else html = '<header class="top"><div class="brand">PLAY THE MARKET</div>' +
    '<div class="day">' + (G.day ? 'DAY ' + G.day + ' / ' + G.lastDay : 'OPENING BUY') + '</div>' +
    '<ol class="steps">' + STEPS.map((s, i) => '<li class="' + (G.step === i ? 'on' : '') + '">' + s.toUpperCase() + '</li>').join('') + '</ol>' +
    '<div class="roomtag">ROOM <b>' + esc(lobby.code) + '</b></div></header>' +
    '<div class="main"><section class="left">' + boardHTML() + '</section>' +
    '<section class="right">' + slotsHTML() + bannerHTML() + playersHTML() + tapeHTML() + '</section></div>';
  tv.innerHTML = html;
  if (G && Object.values(G.flash).some(f => Date.now() - f.at < 2500)) setTimeout(changed, 2600); // let flashes fade
}

// ---------------------------------------------------------- fit the 1920x1080 picture to any screen
function fit() {
  const tv = document.getElementById('tv');
  const s = Math.min(innerWidth / 1920, innerHeight / 1080);
  tv.style.transform = 'translate(' + ((innerWidth - 1920 * s) / 2) + 'px,' + ((innerHeight - 1080 * s) / 2) + 'px) scale(' + s + ')';
}
addEventListener('resize', fit);
fit();
// Keep the TV from sleeping where the browser allows it
if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
openRoom(new URLSearchParams(location.search).get('room'));
changed();
