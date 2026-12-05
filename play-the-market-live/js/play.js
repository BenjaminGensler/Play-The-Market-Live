// =====================================================================
// Play the Market Live: the phone controller.
// Joins a room by code, shows this player's private view (hand, cash,
// choices, trading) and sends requests to the TV, which runs the game.
// =====================================================================

const params = new URLSearchParams(location.search);
let link = null;          // connection to the TV
let S = null;             // latest state from the TV
let me = { id: null, name: '', code: '' };
let status = 'idle';      // idle, connecting, open, lost, no-room, no-lib, rejected
let rejectReason = '';
let selected = null;      // stock picked in the trading list
let openSector = 'Tech';  // which sector is open in the trading list
let toastText = '', toastTimer = null;
const seenNotices = new Set();

// Seat details survive a refresh. In test mode (?local=1) each tab acts as its own phone.
function box() { return LOCAL ? sessionStorage : localStorage; }
function store(k, v) { try { box().setItem('ptm-live-' + k, v); } catch (e) { /* private mode: fine */ } }
function load(k) { try { return box().getItem('ptm-live-' + k) || ''; } catch (e) { return ''; } }
function token() { let t = load('token'); if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); store('token', t); } return t; }

// ---------------------------------------------------------- joining
function join(code, name) {
  code = code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
  name = name.trim().slice(0, 14);
  if (code.length !== 4 || !name) return;
  me.code = code; me.name = name;
  store('code', code); store('name', name);
  status = 'connecting'; render();
  if (link) link.close();
  link = Net.join(code, {
    onStatus(s) {
      if (s === 'open') link.send({ t: 'hello', name: me.name, token: token() });
      if (status === 'rejected') return;
      status = s; render();
    },
    onMessage(m) {
      if (m.t === 'welcome') { me.id = m.id; me.name = m.name; store('name', m.name); }
      else if (m.t === 'reject') { status = 'rejected'; rejectReason = m.reason; link.close(); }
      else if (m.t === 'toast') toast(m.text);
      else if (m.t === 'state') {
        S = m;
        settings.rounding = m.settings.rounding;   // so prices format the same as on the TV
        settings.rolled = m.settings.rolled;
        if (selected === null && S.prices) selected = 'AI';
        for (const n of (S.me && S.me.notices) || []) if (!seenNotices.has(n.id)) { seenNotices.add(n.id); toast(n.text, 6000); }
        if (navigator.vibrate && S.prompt && S.prompt.id !== lastPromptId) navigator.vibrate(60);
        lastPromptId = S.prompt ? S.prompt.id : null;
      }
      render();
    },
  });
}
let lastPromptId = null;
const send = msg => { if (link) link.send(msg); };

function toast(text, ms) {
  toastText = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastText = ''; render(); }, ms || 2200);
  render();
}

// ---------------------------------------------------------- screens
function joinHTML() {
  const code = (params.get('room') || load('code') || '').toUpperCase();
  return '<main class="join"><h1>PLAY THE<br>MARKET</h1><p class="sub">THE STOCK MARKET PARTY GAME</p>' +
    '<form id="joinform" class="form" autocomplete="off">' +
    '<label for="code">Room code</label><input id="code" name="code" maxlength="4" value="' + esc(code) + '" placeholder="ABCD" autocapitalize="characters" inputmode="text" required>' +
    '<label for="name">Your name</label><input id="name" name="name" maxlength="14" value="' + esc(load('name')) + '" placeholder="Name" required>' +
    '<button class="btn go big" type="submit">Join the room</button></form>' +
    (status === 'no-room' ? '<p class="err">No room with that code. Check the code on the TV.</p>' : '') +
    (status === 'rejected' ? '<p class="err">' + esc(rejectReason) + '</p>' : '') +
    (status === 'no-lib' ? '<p class="err">The connection library did not load. Check your internet connection and reload.</p>' : '') +
    '<p class="note">Playing on a TV or laptop? <a href="host.html' + (LOCAL ? '?local=1' : '') + '">Open the game screen here</a> and everyone joins from their phones.</p></main>';
}
function connectingHTML() {
  return '<main class="center"><div class="spinner" aria-hidden="true"></div><h2>' + (status === 'lost' ? 'Reconnecting to room ' : 'Joining room ') + esc(me.code) + '…</h2>' +
    '<p class="note">Keep this page open. If it takes long, check that the TV still shows the game.</p><button class="btn" data-leave="1">Use another code</button></main>';
}
function seg(key, vals) {
  return '<div class="seg">' + vals.map(([v, l]) => '<button type="button" data-set="' + key + '" data-val=\'' + JSON.stringify(v) + '\' aria-pressed="' + (S.settings[key] === v) + '">' + l + '</button>').join('') + '</div>';
}
function lobbyHTML() {
  let h = '<main class="stack"><header class="hello"><div class="label">ROOM ' + esc(S.code) + '</div><h2>You\'re in, ' + esc(me.name) + '</h2></header>' +
    '<section class="card"><div class="label">TRADERS</div>' + S.lobby.map(p => '<div class="row"><span>' + esc(p.name) + (p.vip ? ' <em>runs the menu</em>' : '') + '</span><span>' + (p.connected ? '' : 'reconnecting') + '</span></div>').join('') +
    '<div class="row muted"><span>+ ' + S.settings.bots + ' computer trader' + (S.settings.bots === 1 ? '' : 's') + '</span></div></section>';
  if (!S.vip) return h + '<p class="note center-text">Waiting for the first player to start the game.</p></main>';
  const fix = (k, title, d) => '<button type="button" class="fix" data-set="' + k + '" data-val=\'' + JSON.stringify(!S.settings[k]) + '\' aria-pressed="' + S.settings[k] + '"><span class="box">' + (S.settings[k] ? '✓' : '') + '</span><span><b>' + title + '</b><span class="d">' + d + '</span></span></button>';
  return h + '<section class="card"><div class="label">GAME SETTINGS (YOU RUN THE MENU)</div>' +
    '<div class="field"><span>Computer traders</span>' + seg('bots', [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]) + '</div>' +
    '<div class="field"><span>How they play</span>' + seg('botStyle', [['casual', 'Casual'], ['sharp', 'Sharp'], ['mixed', 'Mixed']]) + '</div>' +
    '<div class="field"><span>Trading window</span>' + seg('tradeSeconds', [[45, '45s'], [60, '60s'], [90, '90s'], [120, '2 min'], [0, 'No limit']]) + '</div>' +
    '<div class="field"><span>Pace</span>' + seg('pace', [['auto', 'TV moves on by itself'], ['vip', 'Wait for my Next']]) + '</div>' +
    '<div class="field"><span>Prices</span>' + seg('rounding', [['rounded', 'Rounded'], ['exact', 'Exact']]) + '</div>' +
    '<div class="field"><span>Rules</span>' +
    fix('balanced', 'Rebalanced Market deck', 'The deck printed on the cards. Off uses the first version.') +
    fix('cap', '25% cap per stock', 'No stock may be more than a quarter of your net worth when you buy.') +
    fix('rolled', 'Rolled picks', 'Meme Stock, Flash Crash and Earnings Season hit a rolled stock.') +
    fix('hypeEnd', 'Hype Cycle closes out', 'A Hype Cycle played on day 8 drops at the closing bell.') + '</div></section>' +
    '<button class="btn go big" data-vip="start"' + (S.lobby.length ? '' : ' disabled') + '>Everybody\'s in: start the game</button></main>';
}
function promptHTML() {
  const pr = S.prompt;
  if (!pr) return '';
  if (pr.kind === 'hand') return '<section class="prompt hot"><h3>' + esc(pr.title) + '</h3><p>' + esc(pr.text) + '</p></section>';
  return '<section class="prompt hot"><h3>' + esc(pr.title) + '</h3><p>' + esc(pr.text) + '</p><div class="opts">' +
    pr.options.map((o, i) => '<button type="button" class="btn opt" data-choice="' + i + '">' + esc(o.label) + (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</button>').join('') + '</div></section>';
}
function handHTML() {
  const playing = S.prompt && S.prompt.kind === 'hand';
  return '<section><div class="label">YOUR HAND</div><div class="hand">' + S.me.hand.map(h => actionCardHTML(h.card,
    (playing && h.why ? '<div class="why">' + esc(h.why) + '</div>' : '') +
    (playing ? '<div class="aa"><button type="button" class="play" data-play="' + esc(h.card) + '"' + (h.why ? ' disabled' : '') + '>Play</button><button type="button" data-discard="' + esc(h.card) + '">Discard</button></div>' : ''))).join('') + '</div></section>';
}
function tradeHTML() {
  const t = selected, price = S.prices[t];
  const have = (S.me.shares[t] || 0), room = S.me.maxBuy[t] || 0;
  const canBuy = price !== null && room >= price, canSell = have > 0;
  const list = ROLL_ORDER.map(s => '<div class="sec"><button type="button" class="sec-head" data-sector="' + s + '" aria-expanded="' + (openSector === s) + '">' + s + '<span>' + (openSector === s ? '−' : '+') + '</span></button>' +
    (openSector === s ? '<div class="sec-body">' + SECTORS[s].map(x => {
      const p = S.prices[x];
      if (p === null) return '<div class="srow dead"><span>' + x + '</span><span>bankrupt</span></div>';
      const ch = Math.round((p / START[x] - 1) * 100), mine = S.me.shares[x] || 0;
      const ar = S.arrows[x] === 1 ? '<span class="up">▲</span>' : S.arrows[x] === -1 ? '<span class="down">▼</span>' : '';
      return '<button type="button" class="srow' + (x === t ? ' sel' : '') + '" data-stock="' + x + '"><span class="tk">' + x + ' ' + ar + '</span><span class="px">' + money(p) + '</span><span class="' + (ch > 0 ? 'up' : ch < 0 ? 'down' : 'muted') + '">' + (ch > 0 ? '+' : '') + ch + '%</span><span class="mine">' + (mine ? mine + ' sh' : '') + '</span></button>';
    }).join('') + '</div>' : '') + '</div>').join('');
  const left = S.tradeLeft !== null ? Math.floor(S.tradeLeft / 60) + ':' + String(S.tradeLeft % 60).padStart(2, '0') : '';
  return '<section class="trade card"><div class="trade-head"><div class="label">TRADING IS OPEN</div><div class="timer">' + left + '</div></div>' +
    (price === null || price === undefined ? '<p class="note">Pick a stock below.</p>' :
      '<div class="selected"><b>' + t + '</b><span class="px">' + money(price) + '</span><span class="note">You hold ' + have + ' (' + cash(have * price) + ')</span></div>' +
      '<div class="grid4">' +
      '<button class="btn" data-trade="buy" data-amt="1"' + (canBuy ? '' : ' disabled') + '>Buy 1</button>' +
      '<button class="btn" data-trade="buy" data-amt="100"' + (canBuy ? '' : ' disabled') + '>Buy $100</button>' +
      '<button class="btn" data-trade="buy" data-amt="500"' + (canBuy ? '' : ' disabled') + '>Buy $500</button>' +
      '<button class="btn" data-trade="buy" data-amt="max"' + (canBuy ? '' : ' disabled') + '>Buy max</button>' +
      '<button class="btn" data-trade="sell" data-amt="1"' + (canSell ? '' : ' disabled') + '>Sell 1</button>' +
      '<button class="btn" data-trade="sell" data-amt="100"' + (canSell ? '' : ' disabled') + '>Sell $100</button>' +
      '<button class="btn" data-trade="sell" data-amt="500"' + (canSell ? '' : ' disabled') + '>Sell $500</button>' +
      '<button class="btn" data-trade="sell" data-amt="all"' + (canSell ? '' : ' disabled') + '>Sell all</button></div>' +
      (S.me.mmReady ? '<div class="grid2"><button class="btn" data-trade="mm-buy" data-amt="0">Market Maker buy (10% off)</button><button class="btn" data-trade="mm-sell" data-amt="0"' + (canSell ? '' : ' disabled') + '>Market Maker sell (10% over)</button></div>' : '') +
      (S.settings.cap ? '<p class="note">25% cap: you can put ' + cash(Math.max(0, room)) + ' more into ' + t + '.</p>' : '')) +
    '<div class="stocklist">' + list + '</div>' +
    '<button class="btn go big" data-done="1">I\'m done trading</button></section>';
}
function sheetHTML() {
  const rows = TICKERS.filter(t => (S.me.shares[t] || 0) > 0).map(t => '<div class="row"><span>' + S.me.shares[t] + ' ' + t + '</span><span>' + cash(S.me.shares[t] * (S.prices[t] || 0)) + '</span></div>');
  const shorts = S.me.shorts.map(([t, n, e]) => '<div class="row"><span>Short ' + n + ' ' + t + ' from ' + money(e) + '</span><span>' + cash(-n * (S.prices[t] || 0)) + '</span></div>');
  return '<section class="card"><div class="label">YOUR SHEET</div><div class="row"><span>Cash</span><span>' + cash(S.me.cash) + '</span></div>' + rows.join('') + shorts.join('') +
    '<div class="row total"><b>Net worth</b><b>' + cash(S.me.worth) + '</b></div>' +
    (S.me.effect ? '<div class="pill">EFFECT · ' + esc(S.me.effect.toUpperCase()) + (S.me.effect === 'Insider Trading' ? ' · ' + S.me.effectLeft + ' LEFT' : '') + '</div>' : '') +
    (S.me.investigated ? '<p class="note down">Under Investigation: no Buy/Sell cards until you pay $150 at After-Hours.</p>' : '') +
    (S.me.bell ? '<p class="note">Face down for the bell: <b>' + esc(S.me.bell) + '</b></p>' : '') + '</section>';
}
function secretsHTML() {
  let h = '';
  const k = S.known;
  if (k.live || k.after) h += '<section><div class="label">ONLY YOU CAN SEE THESE</div><div class="known">' + (k.live ? marketCardHTML(k.live, 'LIVE', 'seen') : '') + (k.after ? marketCardHTML(k.after, 'AFTER-HOURS', 'seen') : '') + '</div></section>';
  if (S.insider) h += '<section class="spy"><div class="label">INSIDER TRADING: ' + esc(S.insider.name.toUpperCase()) + '\'S HAND</div><div class="hand">' + S.insider.hand.map(c => actionCardHTML(c)).join('') + '</div>' +
    (S.insider.bell ? '<div class="label">THEIR FACE-DOWN BELL CARD</div><div class="hand">' + actionCardHTML(S.insider.bell) + '</div>' : '') + '</section>';
  return h;
}
function rivalsHTML() {
  return '<section class="card"><div class="label">EVERYONE\'S SHEETS</div>' + S.players.slice().sort((a, b) => b.worth - a.worth).map(p => {
    const hs = TICKERS.filter(t => (p.shares[t] || 0) > 0).sort((a, b) => p.shares[b] * (S.prices[b] || 0) - p.shares[a] * (S.prices[a] || 0));
    return '<div class="rival"><div class="row"><b>' + esc(p.name) + (p.bot ? ' <em>computer</em>' : '') + '</b><span>' + cash(p.worth) + '</span></div>' +
      '<div class="small">' + esc(p.today || 'No card yet today') + (p.effect ? ' · ' + esc(p.effect) : '') + '</div>' +
      '<div class="small muted">' + (hs.length ? hs.slice(0, 8).map(t => p.shares[t] + ' ' + t).join(', ') + (hs.length > 8 ? ' …' : '') : 'No shares') + '</div></div>';
  }).join('') + '</section>';
}
function vipBarHTML() {
  if (!S.vip) return '';
  const b = [];
  if (S.banner && S.banner.next) b.push('<button class="btn go" data-vip="next">Next</button>');
  if (S.trading) b.push('<button class="btn" data-vip="endtrade">End trading for everyone</button>');
  const others = S.waiting.filter(n => n !== S.me.name);
  if (others.length) b.push('<button class="btn" data-vip="skip">Let the computer play for ' + esc(others.join(', ')) + '</button>');
  return b.length ? '<section class="vipbar"><div class="label">YOU RUN THE MENU</div><div class="opts">' + b.join('') + '</div></section>' : '';
}
function gameHTML() {
  const steps = ['DEAL', 'ACTIONS', 'TRADE', 'BELL', 'TRADE', 'AFTER-HOURS'];
  let main = '';
  if (S.prompt) main += promptHTML();
  else if (S.trading && !S.done) main += '';
  else if (S.trading && S.done) main += '<section class="prompt"><h3>Done trading</h3><p>Waiting for the others' + (S.tradeLeft !== null ? ', or ' + S.tradeLeft + ' seconds' : '') + '.</p></section>';
  else main += '<section class="prompt"><h3>' + esc(S.banner ? S.banner.title : 'Watch the TV') + '</h3><p>' + esc(S.banner ? S.banner.text : '') + '</p>' + (S.waiting.length ? '<p class="note">Waiting for ' + esc(S.waiting.join(', ')) + '.</p>' : '') + '</section>';
  if (S.trading && !S.done) main += tradeHTML();
  return '<header class="bar"><div><div class="label">' + (S.day ? 'DAY ' + S.day + '/' + S.lastDay + ' · ' + (steps[S.step] || '') : 'OPENING BUY') + '</div><b class="name">' + esc(S.me.name) + '</b></div>' +
    '<div class="worth"><div class="label">NET WORTH</div><b>' + cash(S.me.worth) + '</b><div class="small">Cash ' + cash(S.me.cash) + '</div></div></header>' +
    '<main class="stack">' + vipBarHTML() + main + handHTML() + secretsHTML() + sheetHTML() + rivalsHTML() + '</main>';
}
function resultsHTML() {
  const r = S.results;
  const place = r.ranking.findIndex(p => p.name === S.me.name) + 1;
  return '<main class="stack"><header class="hello"><div class="label">CLOSING BELL</div><h2>' + (place === 1 ? 'You win!' : 'You finished #' + place) + '</h2></header>' +
    '<section class="card">' + r.ranking.map((p, i) => '<div class="row"><span>' + (i + 1) + '. ' + esc(p.name) + (p.bot ? ' <em>computer</em>' : '') + '</span><b>' + cash(p.worth) + '</b></div>').join('') + '</section>' +
    (S.vip ? '<button class="btn go big" data-vip="start">Play again with the same traders</button><button class="btn big" data-vip="lobby">Back to the menu</button>' : '<p class="note center-text">The first player can start a new game.</p>') + '</main>';
}
function render() {
  const app = document.getElementById('app');
  const y = scrollY;
  let html;
  if (status === 'idle' || status === 'no-room' || status === 'rejected' || status === 'no-lib') html = joinHTML();
  else if (!S || status === 'connecting' || status === 'lost') html = connectingHTML();
  else if (S.screen === 'lobby') html = lobbyHTML();
  else if (S.screen === 'results') html = resultsHTML();
  else if (S.screen === 'watching') html = '<main class="center"><h2>A game is running</h2><p class="note">You will be able to join the next one.</p></main>';
  else html = gameHTML();
  const full = html + (toastText ? '<div class="toast" role="status">' + esc(toastText) + '</div>' : '');
  if (full === lastHTML) return;
  // Keep typed text on the join form if it re-renders
  const typed = { code: document.getElementById('code')?.value, name: document.getElementById('name')?.value };
  app.innerHTML = full;
  lastHTML = full;
  if (typed.code !== undefined && document.getElementById('code')) { document.getElementById('code').value = typed.code; document.getElementById('name').value = typed.name; }
  scrollTo(0, y);
}
let lastHTML = '';
function renderForce() { lastHTML = ''; render(); }

// ---------------------------------------------------------- taps
document.addEventListener('submit', e => {
  if (e.target.id !== 'joinform') return;
  e.preventDefault();
  join(e.target.code.value, e.target.name.value);
});
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.leave) { if (link) link.close(); status = 'idle'; S = null; renderForce(); return; }
  if (d.set) { send({ t: 'vip', cmd: 'set', key: d.set, value: JSON.parse(d.val) }); return; }
  if (d.vip) { send({ t: 'vip', cmd: d.vip }); return; }
  if (d.choice !== undefined && S.prompt) { send({ t: 'answer', pid: S.prompt.id, value: Number(d.choice) }); return; }
  if (d.play && S.prompt) { send({ t: 'answer', pid: S.prompt.id, value: { card: d.play, discard: false } }); return; }
  if (d.discard && S.prompt) { send({ t: 'answer', pid: S.prompt.id, value: { card: d.discard, discard: true } }); return; }
  if (d.sector) { openSector = openSector === d.sector ? null : d.sector; renderForce(); return; }
  if (d.stock) { selected = d.stock; renderForce(); return; }
  if (d.trade) { const a = d.amt; send({ t: 'trade', op: d.trade, ticker: selected, amount: a === 'max' || a === 'all' ? a : Number(a) }); return; }
  if (d.done) { send({ t: 'done' }); return; }
});

// Rejoin automatically after a refresh if this phone was in a room
if (params.get('room') && load('name') && load('code') === params.get('room').toUpperCase()) join(load('code'), load('name'));
else render();
