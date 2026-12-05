// =====================================================================
// Play the Market Live: the rules engine. Runs on the TV only.
// Phones never change game state directly: they send requests, and the
// engine checks them against the rules (see answer() and trade()).
// Calls changed() (defined in host.js) whenever anything visible changes.
// =====================================================================

const BOT_NAMES = ['Dana', 'Marco', 'Priya', 'Theo', 'Lena', 'Omar'];
// Order in which sharp computer traders like to play cards
const SHARP_PRIORITY = ['Trading Desk', 'Hype Cycle', 'Breaking News', 'Sector Spotlight', 'Front-Runner', 'Market Peek',
  'Insider Trading', 'Market Maker', 'Discount Broker', 'Dividend Portfolio', 'Tax Break', 'Earnings Call', 'Media Mogul',
  'SEC Investigation', 'Dividend', 'Premium Buyer', 'Short Sell', 'Under Investigation', 'Momentum', 'Short Squeeze',
  'Put Option', 'Dead Cat Bounce', 'Buyback', 'Circuit Breaker', 'Limit Order', 'Rumor Mill', 'Hit Piece',
  'Bubble Warning', 'Margin Call', 'Hostile Takeover', 'Retraction', 'Day Trader', 'Diamond Hands'];
const STEPS = ['Deal', 'Actions', 'Trade', 'Bell', 'Trade', 'After-Hours'];

let G = null; // the game in progress (null in the lobby)

// ---------------------------------------------------------- players
function newPlayer(id, name, human, style) {
  return { id, name, human, style, cash: 2000, shares: {}, hand: [], effect: null, effectLeft: 0, insiderTarget: null,
    bell: null, shorts: [], limit: null, investigated: false, known: {}, picks: [], soldThisWindow: new Set(),
    mmUsed: false, worthByDay: [], today: '', done: false, notices: [] };
}
const held = (p, t) => p.shares[t] || 0;
const live = () => TICKERS.filter(t => G.prices[t] !== null);
const valueOf = (p, t) => held(p, t) * (G.prices[t] || 0);
const holdingsValue = p => TICKERS.reduce((s, t) => s + valueOf(p, t), 0);
const worth = p => p.cash + holdingsValue(p) - p.shorts.reduce((s, [t, n]) => s + n * (G.prices[t] || 0), 0);
const others = p => G.players.filter(o => o !== p);
const byId = id => G.players.find(p => p.id === id);
function topHolding(p) {
  const h = live().filter(t => held(p, t) > 0);
  return h.length ? h.reduce((a, b) => (valueOf(p, a) >= valueOf(p, b) ? a : b)) : null;
}
function rivalHolding(p) {
  // The stock other players hold most of that this player does not own
  let best = null, bestV = -1;
  for (const t of live()) {
    if (held(p, t) > 0) continue;
    const v = others(p).reduce((s, o) => s + valueOf(o, t), 0);
    if (v > bestV) { bestV = v; best = t; }
  }
  return best || pick(live());
}

// ---------------------------------------------------------- log
// cls: 'day' (day header), 'act' (a card played or flipped), 'txt' (what it does), 'big' (notable), '' (price moves)
function log(text, cls) { G.log.push({ day: G.day, text, cls: cls || '' }); if (G.log.length > 400) G.log.shift(); }
function notice(p, text) { if (p.human) { p.notices.push({ id: ++G.seq, text }); if (p.notices.length > 5) p.notices.shift(); } }

// ---------------------------------------------------------- price changes
function roundPrice(x) {
  if (settings.rounding === 'exact') return Math.round(x * 100) / 100;
  if (x >= 10) return Math.floor(x + 0.5);
  return Math.floor(x * 10 + 0.5) / 10;
}
function move(t, p, rec, why) {
  const old = G.prices[t];
  if (old === null || old === undefined || !p) return;
  const nw = roundPrice(old * (1 + p / 100));
  if (rec && !(t in rec)) rec[t] = old;
  G.prices[t] = nw;
  G.arrows[t] = nw > old ? 1 : (nw < old ? -1 : (G.arrows[t] || 0));
  G.hist[t].push(nw);
  G.flash[t] = { dir: nw >= old ? 1 : -1, at: Date.now() };
  log(t + ' ' + pct(p) + '  ' + money(old) + ' → ' + money(nw) + (why ? '  (' + why + ')' : ''));
  checkLimits(t);
}
function setPrice(t, price, why) {
  const old = G.prices[t];
  if (old === null || old === undefined) return;
  G.prices[t] = roundPrice(price);
  G.hist[t].push(G.prices[t]);
  G.flash[t] = { dir: G.prices[t] >= old ? 1 : -1, at: Date.now() };
  log(t + ' restored ' + money(old) + ' → ' + money(G.prices[t]) + (why ? '  (' + why + ')' : ''));
  checkLimits(t);
}
function checkLimits(t) {
  const p = G.prices[t];
  if (p === null) return;
  if (p < 1) {
    log(t + ' goes bankrupt. Every share of it is erased. It relists at $5 next round.', 'big');
    for (const pl of G.players) pl.shares[t] = 0;
    G.prices[t] = null;
    G.relist.add(t);
    G.stats.bankrupt++;
  } else if (p >= 500) {
    G.prices[t] = p / 2;
    for (const pl of G.players) {
      pl.shares[t] = held(pl, t) * 2;
      for (const s of pl.shorts) if (s[0] === t) { s[1] *= 2; s[2] /= 2; }
    }
    log(t + ' splits 2-for-1 and is now ' + money(G.prices[t]) + '. Holders double their shares.', 'big');
    G.stats.splits++;
  }
}

// ---------------------------------------------------------- Market cards
function buildMarketDeck() {
  const fixed = settings.balanced ? FIXED_BALANCED : FIXED_AS_WRITTEN;
  const deck = fixed.map(([name, family, moves]) => ({ name, family, kind: 'fixed', moves }));
  for (const s of ROLL_ORDER) deck.push({ name: s + ' Swing', family: 'Sector Swing', kind: 'swing', sector: s });
  for (const n of ['Bargain Hunting', 'Profit Taking', 'Earnings Season', 'Flash Crash', 'Meme Stock', 'Dividend Day'])
    deck.push({ name: n, family: 'Whole Market', kind: n });
  for (let i = 0; i < 5; i++) deck.push({ name: 'Quiet Session', family: 'Whole Market', kind: 'quiet' });
  return shuffle(deck);
}
function rolledStock() {
  // Roll a sector, then 1-5 for a stock in it; re-roll a 6 or a bankrupt stock
  for (;;) {
    const s = ROLL_ORDER[d6() - 1], r = d6();
    if (r <= 5 && G.prices[SECTORS[s][r - 1]] !== null) return SECTORS[s][r - 1];
  }
}
function applyMarket(card, slot) {
  log(slot + ': ' + card.name, 'act');
  log(marketSummary(card), 'txt');
  const rec = {};
  const k = card.kind;
  if (k === 'fixed') {
    for (const t in card.moves) move(t, card.moves[t], rec);
  } else if (k === 'swing') {
    const heads = rnd() < 0.5;
    log('Coin: ' + (heads ? 'heads' : 'tails'), 'big');
    for (const t of SECTORS[card.sector]) move(t, heads ? 10 : -10, rec);
  } else if (k === 'Bargain Hunting' || k === 'Profit Taking') {
    const want = k === 'Bargain Hunting' ? -1 : 1;
    const hits = live().filter(t => G.arrows[t] === want);
    if (!hits.length) log('No stocks are marked, so nothing moves.');
    for (const t of hits) move(t, k === 'Bargain Hunting' ? 10 : -10, rec);
  } else if (k === 'Earnings Season') {
    for (const s of ROLL_ORDER) {
      const lv = SECTORS[s].filter(t => G.prices[t] !== null);
      if (!lv.length) continue;
      let t;
      if (settings.rolled) { let r; do { r = d6(); } while (r > 5 || G.prices[SECTORS[s][r - 1]] === null); t = SECTORS[s][r - 1]; }
      else t = lv.reduce((a, b) => (G.prices[a] >= G.prices[b] ? a : b));
      const r = d6();
      move(t, r <= 2 ? -10 : (r <= 4 ? 5 : 15), rec, 'rolled ' + r);
    }
  } else if (k === 'Flash Crash') {
    if (settings.rolled) move(rolledStock(), -50, rec, 'rolled');
    else {
      const s = ROLL_ORDER[d6() - 1];
      const lv = SECTORS[s].filter(t => G.prices[t] !== null);
      log('Rolled ' + s + '.', 'big');
      if (lv.length) move(lv.reduce((a, b) => (G.prices[a] >= G.prices[b] ? a : b)), -50, rec);
    }
  } else if (k === 'Meme Stock') {
    if (settings.rolled) move(rolledStock(), 100, rec, 'rolled');
    else move(live().reduce((a, b) => (G.prices[a] <= G.prices[b] ? a : b)), 100, rec);
  } else if (k === 'Dividend Day') {
    const s = ROLL_ORDER[d6() - 1];
    log('Rolled ' + s + '.', 'big');
    for (const pl of G.players) {
      const v = SECTORS[s].reduce((a, t) => a + valueOf(pl, t), 0);
      const pay = Math.min(150, 0.05 * v);
      if (pay > 0) { pl.cash += pay; log(pl.name + ' collects ' + cash(pay) + '.'); }
    }
  } else {
    log('Nothing happens.');
  }
  return rec;
}
// What a player who has seen a Market card expects it to do (used by computer traders)
function preview(card) {
  if (!card) return {};
  if (card.kind === 'fixed') return Object.assign({}, card.moves);
  if (card.kind === 'Meme Stock' && !settings.rolled) {
    const t = live().reduce((a, b) => (G.prices[a] <= G.prices[b] ? a : b));
    return { [t]: 100 };
  }
  if (card.kind === 'Bargain Hunting') { const o = {}; live().forEach(t => { if (G.arrows[t] === -1) o[t] = 10; }); return o; }
  if (card.kind === 'Profit Taking') { const o = {}; live().forEach(t => { if (G.arrows[t] === 1) o[t] = -10; }); return o; }
  return {};
}

// ---------------------------------------------------------- trading
function maxBuyDollars(p, t) {
  // How much this player may spend on one stock right now, under the active rules
  let room = p.cash;
  if (settings.cap) room = Math.min(room, Math.max(0, 0.25 * worth(p) - valueOf(p, t)));
  if (p.effect === 'Day Trader') room = Math.min(room, Math.max(0, 500 - valueOf(p, t)));
  return room;
}
function buy(p, t, dollars, quiet) {
  const price = G.prices[t];
  if (price === null || price === undefined) return 0;
  const n = Math.floor(Math.min(dollars, maxBuyDollars(p, t)) / price + 1e-9);
  if (n <= 0) return 0;
  p.cash -= n * price;
  p.shares[t] = held(p, t) + n;
  if (!quiet) log(p.name + ' buys ' + n + ' ' + t + ' at ' + money(price) + '.');
  return n;
}
function canSell(p, t) {
  if (p.effect === 'Diamond Hands' && p.soldThisWindow.size && !p.soldThisWindow.has(t)) return false;
  return held(p, t) > 0 && G.prices[t] !== null;
}
function sell(p, t, n, quiet) {
  n = Math.min(n, held(p, t));
  if (n <= 0 || !canSell(p, t)) return 0;
  p.cash += n * G.prices[t];
  p.shares[t] -= n;
  p.soldThisWindow.add(t);
  if (!quiet) log(p.name + ' sells ' + n + ' ' + t + ' at ' + money(G.prices[t]) + '.');
  return n;
}
function setPortfolio(p, targets) {
  // Computer traders rebalance by selling out and buying their targets (trading is free)
  for (const t of TICKERS) if (held(p, t) > 0 && G.prices[t] !== null && !(t in targets)) sell(p, t, held(p, t), true);
  const w = worth(p);
  for (const t in targets) {
    const want = w * targets[t], have = valueOf(p, t);
    if (have > want + G.prices[t]) sell(p, t, Math.floor((have - want) / G.prices[t]), true);
  }
  for (const t of Object.keys(targets).sort((a, b) => targets[b] - targets[a])) {
    const want = w * targets[t] - valueOf(p, t);
    if (want > 0) buy(p, t, want, true);
  }
}
// A trade request from a phone. Returns a short message for that phone.
function trade(p, op, t, amount) {
  if (!G || !G.trading || !p.human || p.done) return 'Trading is closed.';
  if (!TICKERS.includes(t) || G.prices[t] === null) return 'That stock is not trading.';
  const price = G.prices[t];
  if (op === 'buy') {
    const dollars = amount === 'max' ? maxBuyDollars(p, t) : (amount === 1 ? price : Number(amount) || 0);
    const n = buy(p, t, dollars);
    return n ? 'Bought ' + n + ' ' + t + '.' : 'Not enough room to buy ' + t + '.';
  }
  if (op === 'sell') {
    const n0 = amount === 'all' ? held(p, t) : (amount === 1 ? 1 : Math.max(1, Math.ceil((Number(amount) || 0) / price)));
    const n = sell(p, t, n0);
    return n ? 'Sold ' + n + ' ' + t + '.' : (p.effect === 'Diamond Hands' && held(p, t) ? 'Diamond Hands: one stock per window.' : 'You have no ' + t + ' to sell.');
  }
  if (op === 'mm-buy' && p.effect === 'Market Maker' && !p.mmUsed && G.day > 0) {
    const pr = price * 0.9, n = Math.floor(Math.min(300, p.cash) / pr);
    if (n > 0) { p.cash -= n * pr; p.shares[t] = held(p, t) + n; p.mmUsed = true; log(p.name + ' buys ' + n + ' ' + t + ' at ' + money(pr) + ' with Market Maker.'); return 'Bought ' + n + ' ' + t + ' at 10% off.'; }
  }
  if (op === 'mm-sell' && p.effect === 'Market Maker' && !p.mmUsed && held(p, t) > 0 && G.day > 0) {
    const n = Math.min(held(p, t), Math.max(1, Math.floor(300 / price)));
    p.shares[t] -= n; p.cash += n * price * 1.1; p.mmUsed = true; log(p.name + ' sells ' + n + ' ' + t + ' at ' + money(price * 1.1) + ' with Market Maker.');
    return 'Sold ' + n + ' ' + t + ' at 10% over.';
  }
  return 'That trade is not allowed.';
}

// ---------------------------------------------------------- computer traders
function baseline(p) {
  const lv = live();
  if (p.style === 'sharp') { const o = {}; lv.forEach(t => (o[t] = 1 / lv.length)); return o; }
  const picks = p.picks.filter(t => G.prices[t] !== null);
  const use = picks.length ? picks : lv.slice(0, 5);
  const o = {}; use.forEach(t => (o[t] = 1 / use.length)); return o;
}
function knownEdges(p, slot) {
  // Sum of % moves this player knows are coming before the next unknown card
  const e = {};
  const add = (t, v) => { if (t && G.prices[t] !== null) e[t] = (e[t] || 0) + v; };
  if (p.style !== 'sharp') return e;
  if (slot === 'live') {
    if (p.bell && p.bell.plan) {
      const c = p.bell.card;
      if (c === 'Breaking News') add(p.bell.plan, p.effect === 'Media Mogul' ? 15 : 10);
      if (c === 'Hype Cycle') add(p.bell.plan, 15);
      if (c === 'Sector Spotlight') add(p.bell.plan, 10);
    }
    if (p.known.live) { const pv = preview(p.known.live); for (const t in pv) add(t, pv[t]); }
    if (p.effect === 'Insider Trading' && p.insiderTarget && p.insiderTarget.bell) {
      const b = p.insiderTarget.bell;
      if (b.plan && ['Breaking News', 'Hype Cycle', 'Sector Spotlight'].includes(b.card)) add(b.plan, 10);
    }
  } else if (p.known.after) {
    const pv = preview(p.known.after); for (const t in pv) add(t, pv[t]);
  }
  return e;
}
function botTrade(p, slot) {
  if (p.style !== 'sharp') return;
  const e = knownEdges(p, slot);
  let best = null;
  for (const t in e) if (e[t] > 0 && (best === null || e[t] > e[best])) best = t;
  if (best) {
    const f = settings.cap ? 0.25 : 1;
    const tg = f < 1 ? Object.assign({}, baseline(p)) : {};
    for (const t in tg) tg[t] *= (1 - f);
    tg[best] = (tg[best] || 0) + f;
    setPortfolio(p, tg);
    log(p.name + ' loads up on ' + best + '.', 'big');
  } else {
    setPortfolio(p, baseline(p));
  }
  if (p.effect === 'Market Maker' && !p.mmUsed) { p.cash += 30; p.mmUsed = true; }
}
function legal(p, c) {
  if (TYPE(c) === 'Access' && p.effect === 'Media Mogul') return 'Media Mogul blocks Access cards.';
  if (TYPE(c) === 'Buy/Sell' && p.effect === 'Trading Desk') return 'Trading Desk blocks Buy/Sell cards.';
  if (TYPE(c) === 'Buy/Sell' && p.investigated) return 'You are Under Investigation.';
  if ((TYPE(c) === 'Reaction' || c === 'Short Sell') && p.effect === 'Dividend Portfolio') return 'Dividend Portfolio blocks this card.';
  return '';
}
function botChooseCard(p) {
  const ok = p.hand.filter(c => !legal(p, c));
  if (!ok.length) return null;
  if (p.style === 'sharp') {
    let pri = SHARP_PRIORITY.slice();
    if (p.effect) pri = pri.filter(c => !PERSISTENT.has(c)).concat(pri.filter(c => PERSISTENT.has(c)));
    return ok.reduce((a, b) => (pri.indexOf(a) <= pri.indexOf(b) ? a : b));
  }
  return pick(ok);
}

// ---------------------------------------------------------- asking players
// A phone player gets a prompt and the game waits for the answer.
// A computer trader (or a phone player the first player skips) uses botValue.
function ask(p, spec, botValue) {
  const fallback = () => (typeof botValue === 'function' ? botValue() : botValue);
  if (!p.human) return Promise.resolve(fallback());
  if (spec.kind === 'choice' && !spec.options.length) return Promise.resolve(null);
  return new Promise(resolve => {
    G.prompts[p.id] = Object.assign({ id: ++G.seq, resolve, fallback }, spec);
    changed();
  });
}
const choose = (p, title, text, options, botValue) => ask(p, { kind: 'choice', title, text, options }, botValue);
// An answer from a phone; checked against the open prompt
function answer(p, promptId, value) {
  const pr = G && G.prompts[p.id];
  if (!pr || pr.id !== promptId) return;
  let v;
  if (pr.kind === 'choice') {
    const o = pr.options[value];
    if (!o) return;
    v = o.value;
  } else if (pr.kind === 'hand') {
    if (!value || !p.hand.includes(value.card)) return;
    if (!value.discard && legal(p, value.card)) return;
    v = { card: value.card, discard: !!value.discard };
  } else return;
  delete G.prompts[p.id];
  pr.resolve(v);
  changed();
}
// The first player can let the computer decide for someone who is away
function skipWaiting() {
  for (const id of Object.keys(G.prompts)) {
    const pr = G.prompts[id];
    delete G.prompts[id];
    pr.resolve(pr.fallback());
    log(byId(Number(id)).name + ' was skipped; the computer chose for them.', 'big');
  }
  if (G.trading) endTrading();
  changed();
}
const stockOpts = ts => ts.map(t => ({ label: t, sub: money(G.prices[t]), value: t }));
const sectorOpts = () => ROLL_ORDER.map(s => ({ label: s, value: s }));
const playerOpts = list => list.map(o => ({ label: o.name, sub: cash(worth(o)), value: o.id }));

// A pause for everyone to read the TV. Auto pace moves on after ms;
// either way the first player's Next button moves on at once.
function pause(title, text, ms) {
  return new Promise(resolve => {
    G.banner = { title, text, next: true };
    G.pauseResolve = resolve;
    if (settings.pace === 'auto') G.pauseTimer = setTimeout(resume, ms);
    changed();
  });
}
function resume() {
  if (!G || !G.pauseResolve) return;
  clearTimeout(G.pauseTimer);
  const r = G.pauseResolve;
  G.pauseResolve = null;
  G.banner = Object.assign({}, G.banner, { next: false });
  r();
  changed();
}
function banner(title, text) { G.banner = { title, text, next: false }; changed(); }

// ---------------------------------------------------------- playing Action cards
async function resolveInstant(p, c) {
  const lv = live();
  if (TIMING(c) === 'Bell') {
    let plan = null;
    if (p.style === 'sharp') {
      const e = knownEdges(p, 'live');
      plan = Object.keys(e).sort((a, b) => e[b] - e[a])[0] || pick(lv);
      if (c === 'Sector Spotlight') { const s = SECTORS[SECTOR_OF[plan]].filter(t => G.prices[t] !== null); plan = s.reduce((a, b) => (G.prices[a] <= G.prices[b] ? a : b)); }
    }
    p.bell = { card: c, plan };
    return;
  }
  if (c === 'Under Investigation') {
    const v = await choose(p, 'Under Investigation', 'Who goes under investigation?', playerOpts(others(p)), () => pick(others(p)).id);
    const victim = byId(v);
    victim.investigated = true;
    log(victim.name + ' is under investigation: no Buy/Sell cards until they pay $150.', 'big');
    return;
  }
  if (PERSISTENT.has(c)) {
    if (p.effect) log(p.name + ' discards ' + p.effect + '.');
    p.effect = c;
    if (c === 'Insider Trading') {
      p.effectLeft = 2;
      const v = await choose(p, 'Insider Trading', 'Whose cards do you want to watch for 2 rounds?', playerOpts(others(p)), () => pick(others(p)).id);
      p.insiderTarget = byId(v);
      log(p.name + ' watches ' + p.insiderTarget.name + '.');
    }
    if (c === 'Trading Desk') p.known.live = G.slots.live;
    return;
  }
  switch (c) {
    case 'Market Peek': {
      const slot = await choose(p, 'Market Peek', 'Which face-down card do you want to see?', [{ label: 'Live', value: 'live' }, { label: 'After-Hours', value: 'after' }], 'live');
      p.known[slot] = G.slots[slot];
      log(p.name + ' looks at the ' + (slot === 'live' ? 'Live' : 'After-Hours') + ' card.');
      notice(p, 'You saw the ' + (slot === 'live' ? 'Live' : 'After-Hours') + ' card: ' + G.slots[slot].name + '. ' + marketSummary(G.slots[slot]));
      return;
    }
    case 'Front-Runner': {
      p.known.live = G.slots.live; p.known.after = G.slots.after;
      log(p.name + ' looks at the Live and After-Hours cards.');
      const swap = await choose(p, 'Front-Runner', 'Live is ' + G.slots.live.name + ' (' + marketSummary(G.slots.live) + ') After-Hours is ' + G.slots.after.name + ' (' + marketSummary(G.slots.after) + ') Swap them?',
        [{ label: 'Keep them', value: false }, { label: 'Swap them', value: true }], false);
      if (swap) { [G.slots.live, G.slots.after] = [G.slots.after, G.slots.live]; p.known = { live: G.slots.live, after: G.slots.after }; log(p.name + ' swaps the two cards.', 'big'); }
      return;
    }
    case 'Tax Break': {
      const n = new Set(lv.filter(t => held(p, t) > 0).map(t => SECTOR_OF[t])).size;
      p.cash += 20 * n; log(p.name + ' collects ' + cash(20 * n) + '.');
      return;
    }
    case 'Dividend': {
      const own = lv.filter(t => held(p, t) > 0);
      const t = await choose(p, 'Dividend', 'Collect 10% of your shares in which stock?', stockOpts(own), () => topHolding(p));
      if (t) { const pay = Math.min(150, 0.1 * valueOf(p, t)); p.cash += pay; log(p.name + ' collects ' + cash(pay) + ' from ' + t + '.'); }
      return;
    }
    case 'Premium Buyer': {
      const own = lv.filter(t => held(p, t) > 0);
      const t = await choose(p, 'Premium Buyer', 'Sell up to $500 worth of which stock at 20% above board price?', stockOpts(own), () => topHolding(p));
      if (t) {
        const n = Math.min(held(p, t), Math.max(1, Math.floor(500 / G.prices[t])));
        p.shares[t] -= n; p.cash += n * G.prices[t] * 1.2;
        log(p.name + ' sells ' + n + ' ' + t + ' at ' + money(G.prices[t] * 1.2) + '.');
      }
      return;
    }
    case 'Discount Broker': {
      const t = await choose(p, 'Discount Broker', 'Buy up to $500 worth of which stock at 20% below board price?', stockOpts(lv), () => topHolding(p) || pick(lv));
      const price = G.prices[t] * 0.8;
      const n = Math.floor(Math.min(500, p.cash) / price);
      p.cash -= n * price; p.shares[t] = held(p, t) + n;
      log(p.name + ' buys ' + n + ' ' + t + ' at ' + money(price) + '.');
      return;
    }
    case 'Short Sell': {
      const t = await choose(p, 'Short Sell', 'Short which stock? You take the price of up to $500 worth now and pay back their price after After-Hours.', stockOpts(lv), () => {
        const pv = preview(p.known.live);
        const fall = Object.keys(pv).filter(x => pv[x] < 0 && G.prices[x] !== null);
        return fall.length ? fall.reduce((a, b) => (pv[a] <= pv[b] ? a : b)) : pick(lv);
      });
      const n = Math.max(1, Math.floor(500 / G.prices[t]));
      p.cash += n * G.prices[t]; p.shorts.push([t, n, G.prices[t]]);
      log(p.name + ' shorts ' + n + ' ' + t + ' at ' + money(G.prices[t]) + '.');
      return;
    }
    case 'SEC Investigation': {
      const tg = others(p).filter(o => o.effect);
      if (!tg.length) { log('No other player has an Effect card in play.'); return; }
      const v = await choose(p, 'SEC Investigation', 'Whose Effect card do you discard?', tg.map(o => ({ label: o.name, sub: o.effect, value: o.id })), () => pick(tg).id);
      const victim = byId(v);
      if (victim.effect === 'Insider Trading') { victim.cash -= 100; log(victim.name + ' pays a $100 fine.', 'big'); }
      log(victim.name + ' loses ' + victim.effect + '.', 'big');
      victim.effect = null;
      return;
    }
  }
}

async function resolveBell(p) {
  const c = p.bell.card, plan = p.bell.plan;
  const lv = live();
  const own = topHolding(p);
  const rec = {};
  const who = c + ', ' + p.name;
  const mogul = p.effect === 'Media Mogul' ? 5 : 0;
  log(p.name + ' flips ' + c + '.', 'act');
  log(actionText(c), 'txt');
  p.today = 'Bell card: ' + c;
  G.flipping = { name: p.name, card: c };
  banner(p.name + ' flips ' + c, ACTIONS[c][3]);
  const planOr = def => (plan && G.prices[plan] !== null ? plan : def);
  const liveMoved = dir => Object.keys(G.liveRec).filter(t => G.prices[t] !== null && (dir > 0 ? G.prices[t] > G.liveRec[t] : dir < 0 ? G.prices[t] < G.liveRec[t] : G.prices[t] !== G.liveRec[t]));
  switch (c) {
    case 'Breaking News': {
      const t = await choose(p, 'Breaking News', 'Which stock gets the good news (+' + (10 + mogul) + '%)?', stockOpts(lv), () => planOr(own || pick(lv)));
      move(t, 10 + mogul, rec, who); break;
    }
    case 'Hit Piece': {
      const t = await choose(p, 'Hit Piece', 'Which stock gets the bad news (-' + (10 + mogul) + '%)?', stockOpts(lv), () => rivalHolding(p));
      move(t, -(10 + mogul), rec, who); break;
    }
    case 'Earnings Call': {
      const t = await choose(p, 'Earnings Call', 'Which stock reports? Then the TV rolls.', stockOpts(lv), () => own || pick(lv));
      const r = d6(); move(t, [-15, -5, 5, 5, 10, 20][r - 1], rec, who + ', rolled ' + r); break;
    }
    case 'Rumor Mill': {
      const t = await choose(p, 'Rumor Mill', 'Which stock is the rumor about? Then the TV flips a coin.', stockOpts(lv), () => own || pick(lv));
      move(t, rnd() < 0.5 ? 15 : -15, rec, who); break;
    }
    case 'Sector Spotlight': {
      const s = await choose(p, 'Sector Spotlight', 'Which sector? Its cheapest stock +10%, its priciest -5%.', sectorOpts(), () => SECTOR_OF[planOr(own || pick(lv))]);
      const ls = SECTORS[s].filter(t => G.prices[t] !== null);
      if (ls.length) {
        move(ls.reduce((a, b) => (G.prices[a] <= G.prices[b] ? a : b)), 10, rec, who);
        move(ls.reduce((a, b) => (G.prices[a] >= G.prices[b] ? a : b)), -5, rec, who);
      }
      break;
    }
    case 'Hype Cycle': {
      const t = await choose(p, 'Hype Cycle', 'Which stock gets hyped (+15% now, -10% at the next Pre-Market)?', stockOpts(lv), () => planOr(own || pick(lv)));
      move(t, 15, rec, who); G.hype.add(t); break;
    }
    case 'Retraction': {
      const opts = G.reporterLog.map((r, i) => ({ label: r.card + ' by ' + r.who, sub: Object.keys(r.rec).join(', '), value: i }));
      if (!opts.length) { log('There is no Reporter card to cancel.'); break; }
      const i = await choose(p, 'Retraction', 'Cancel which Reporter card?', opts, () => {
        let worst = null, loss = 0;
        G.reporterLog.forEach((r, k) => { const l = Object.keys(r.rec).reduce((s, t) => s + held(p, t) * (r.rec[t] - (G.prices[t] || 0)), 0); if (l > loss) { loss = l; worst = k; } });
        return worst === null ? 0 : worst;
      });
      if (i !== null && i !== undefined) for (const t in G.reporterLog[i].rec) setPrice(t, G.reporterLog[i].rec[t], who);
      break;
    }
    case 'Short Squeeze': {
      const down = liveMoved(-1);
      if (!down.length) { log('The Live card lowered nothing, so this card does nothing.'); break; }
      const t = await choose(p, 'Short Squeeze', 'Which stock that the Live card lowered?', stockOpts(down), () => down.reduce((a, b) => (valueOf(p, a) >= valueOf(p, b) ? a : b)));
      const old = G.liveRec[t], drop = Math.round((old - G.prices[t]) / old * 100);
      setPrice(t, old, who); move(t, drop, rec, who); break;
    }
    case 'Circuit Breaker': {
      const changedT = Object.keys(G.liveRec).filter(t => G.prices[t] !== null);
      if (!changedT.length) { log('The Live card moved nothing, so this card does nothing.'); break; }
      const secs = [...new Set(changedT.map(t => SECTOR_OF[t]))];
      const s = await choose(p, 'Circuit Breaker', 'Restore the Live card\'s changes in which sector?', secs.map(x => ({ label: x, value: x })), () => {
        let best = secs[0], loss = -Infinity;
        for (const x of secs) { const l = changedT.filter(t => SECTOR_OF[t] === x).reduce((a, t) => a + held(p, t) * (G.liveRec[t] - G.prices[t]), 0); if (l > loss) { loss = l; best = x; } }
        return best;
      });
      for (const t of changedT) if (SECTOR_OF[t] === s) setPrice(t, G.liveRec[t], who);
      break;
    }
    case 'Momentum': {
      const mv = liveMoved(0);
      if (!mv.length) { log('The Live card moved nothing, so this card does nothing.'); break; }
      const t = await choose(p, 'Momentum', 'Which stock moves the same percentage again?', stockOpts(mv), () => {
        const upMv = mv.filter(x => G.prices[x] > G.liveRec[x]);
        const pool = upMv.length ? upMv : mv;
        return pool.reduce((a, b) => (valueOf(p, a) >= valueOf(p, b) ? a : b));
      });
      move(t, Math.round((G.prices[t] - G.liveRec[t]) / G.liveRec[t] * 100), rec, who); break;
    }
    case 'Dead Cat Bounce': {
      const down = lv.filter(t => G.arrows[t] === -1);
      if (!down.length) { log('No stock has a down arrow, so this card does nothing.'); break; }
      const t = await choose(p, 'Dead Cat Bounce', 'Which down-arrow stock bounces +15%?', stockOpts(down), () => down.reduce((a, b) => (valueOf(p, a) >= valueOf(p, b) ? a : b)));
      move(t, 15, rec, who); break;
    }
    case 'Bubble Warning': {
      const up = lv.filter(t => G.arrows[t] === 1);
      if (!up.length) { log('No stock has an up arrow, so this card does nothing.'); break; }
      const t = await choose(p, 'Bubble Warning', 'Which up-arrow stock falls 15%?', stockOpts(up), () => { const n = up.filter(x => !held(p, x)); return n.length ? pick(n) : pick(up); });
      move(t, -15, rec, who); break;
    }
    case 'Buyback': {
      const ownL = lv.filter(t => held(p, t) > 0);
      if (!ownL.length) { log(p.name + ' owns no stocks, so this card does nothing.'); break; }
      const t = await choose(p, 'Buyback', 'Which of your stocks? +5% for every $250 you hold, up to +15%.', ownL.map(x => ({ label: x, sub: cash(valueOf(p, x)) + ' held', value: x })), () => own);
      move(t, Math.min(15, 5 * Math.floor(valueOf(p, t) / 250)), rec, who); break;
    }
    case 'Put Option': {
      const down = liveMoved(-1).filter(t => held(p, t) > 0);
      if (!down.length) { log('The Live card lowered none of ' + p.name + '\'s stocks, so this card does nothing.'); break; }
      const t = await choose(p, 'Put Option', 'Which of your stocks did the Live card lower?', stockOpts(down), () => down.reduce((a, b) => (held(p, a) * (G.liveRec[a] - G.prices[a]) >= held(p, b) * (G.liveRec[b] - G.prices[b]) ? a : b)));
      const pay = Math.min(200, held(p, t) * (G.liveRec[t] - G.prices[t])); p.cash += pay;
      log(p.name + ' collects ' + cash(pay) + ' from the bank.', 'big'); break;
    }
    case 'Hostile Takeover': {
      const tg = others(p).filter(o => o.effect !== 'Diamond Hands' && topHolding(o));
      if (!tg.length) { log('Nobody can be targeted.'); break; }
      const v = await choose(p, 'Hostile Takeover', 'Take shares from whom?', playerOpts(tg), () => pick(tg).id);
      const victim = byId(v);
      const vs = live().filter(t => held(victim, t) > 0);
      const t = await choose(p, 'Hostile Takeover', 'Which of ' + victim.name + '\'s stocks? They sell you up to $300 worth at board price.', stockOpts(vs), () => topHolding(victim));
      const n = Math.min(held(victim, t), Math.floor(Math.min(300, p.cash) / G.prices[t]));
      victim.shares[t] -= n; p.shares[t] = held(p, t) + n; victim.cash += n * G.prices[t]; p.cash -= n * G.prices[t];
      log(victim.name + ' sells ' + n + ' ' + t + ' to ' + p.name + '.', 'big');
      notice(victim, p.name + '\'s Hostile Takeover made you sell ' + n + ' ' + t + '.');
      break;
    }
    case 'Margin Call': {
      const tg = others(p).filter(o => o.effect !== 'Diamond Hands');
      if (!tg.length) { log('Nobody can be targeted.'); break; }
      const v = await choose(p, 'Margin Call', 'Who gets the margin call?', playerOpts(tg), () => tg.reduce((a, b) => (worth(a) >= worth(b) ? a : b)).id);
      const victim = byId(v);
      let left = 300, sold = 0;
      for (const t of live().sort((a, b) => valueOf(victim, b) - valueOf(victim, a))) {
        while (left > 0 && held(victim, t) > 0) { victim.shares[t]--; victim.cash += G.prices[t] * 0.9; left -= G.prices[t]; sold += G.prices[t]; }
      }
      log(victim.name + ' sells ' + cash(sold) + ' of shares to the bank at 10% below board price.', 'big');
      notice(victim, p.name + '\'s Margin Call sold ' + cash(sold) + ' of your largest holdings at 10% below board price.');
      break;
    }
    case 'Limit Order': {
      const ownL = lv.filter(t => held(p, t) > 0);
      if (!ownL.length) { log(p.name + ' owns no stocks, so this card does nothing.'); break; }
      p.limit = await choose(p, 'Limit Order', 'Protect which stock from tonight\'s After-Hours card?', stockOpts(ownL), () => own);
      log(p.name + ' places a limit order.'); break;
    }
  }
  if (TYPE(c) === 'Reporter' && c !== 'Retraction' && Object.keys(rec).length) G.reporterLog.push({ card: c, who: p.name, rec });
  G.flipping = null;
}

// ---------------------------------------------------------- the day
function drawAction() {
  if (!G.adeck.length) { G.adeck = shuffle(G.adiscard); G.adiscard = []; log('The Action deck is reshuffled.'); }
  return G.adeck.pop();
}
async function drawUp(p) {
  while (p.hand.length < 3) {
    let c = drawAction();
    if (p.effect === 'Day Trader') {
      const c2 = drawAction();
      const keep = await choose(p, 'Day Trader', 'Keep one of these two cards.', [{ label: c, sub: TYPE(c) + ': ' + ACTIONS[c][3], value: c }, { label: c2, sub: TYPE(c2) + ': ' + ACTIONS[c2][3], value: c2 }],
        SHARP_PRIORITY.indexOf(c) <= SHARP_PRIORITY.indexOf(c2) ? c : c2);
      G.adiscard.push(keep === c ? c2 : c);
      c = keep;
    }
    p.hand.push(c);
  }
}
// Trading window: everyone trades at once on their phone until all tap Done or time runs out
function tradeWindow(which, title) {
  G.step = which === 'opening' ? -1 : (which === 'live' ? 2 : 4);
  for (const p of G.players) { p.soldThisWindow = new Set(); p.mmUsed = false; p.done = !p.human; }
  if (which !== 'opening') for (const p of G.players) if (!p.human) botTrade(p, which);
  G.trading = which;
  const secs = settings.tradeSeconds ? (which === 'opening' ? Math.max(120, settings.tradeSeconds) : settings.tradeSeconds) : 0;
  G.tradeEnds = secs ? Date.now() + secs * 1000 : null;
  banner(title, which === 'opening' ? 'Everyone buys at the starting prices on their phone.' : which === 'live' ? 'Buy and sell before the bell.' : 'Last trades before tonight\'s After-Hours card.');
  return new Promise(resolve => {
    G.tradeResolve = resolve;
    G.tradeTick = setInterval(() => {
      if (G.tradeEnds && Date.now() >= G.tradeEnds) endTrading(); else changed();
    }, 1000);
  });
}
function markDone(p) { if (!G || !G.trading || !p.human) return; p.done = true; if (G.players.every(x => x.done)) endTrading(); else changed(); }
function endTrading() {
  if (!G || !G.trading) return;
  clearInterval(G.tradeTick);
  G.trading = false;
  G.tradeEnds = null;
  const r = G.tradeResolve; G.tradeResolve = null;
  if (r) r();
  changed();
}

async function playDay() {
  const d = G.day, order = G.players.slice(G.dealer).concat(G.players.slice(0, G.dealer));
  // 1. Deal
  G.step = 0;
  for (const t of [...G.relist]) { G.prices[t] = 5; G.hist[t].push(5); G.relist.delete(t); log(t + ' relists at $5.', 'big'); }
  if (G.mdeck.length < 3) { G.mdeck = buildMarketDeck(); log('The Market deck is reshuffled.'); }
  G.slots = { pre: G.mdeck.pop(), live: G.mdeck.pop(), after: G.mdeck.pop() };
  G.flipped = { pre: true, live: false, after: false };
  G.reporterLog = []; G.liveRec = {};
  for (const p of G.players) { p.known = {}; p.bell = null; p.limit = null; p.today = ''; }
  log('Day ' + d + ': ' + G.players[G.dealer].name + ' rings the bell today.', 'day');
  const preRec = applyMarket(G.slots.pre, 'Pre-Market');
  for (const t of [...G.hype]) move(t, -10, preRec, 'Hype Cycle drop');
  G.hype.clear();
  for (const t of Object.keys(G.arrows)) if (!(t in preRec)) delete G.arrows[t];
  await pause('Day ' + d + ' · Pre-Market: ' + G.slots.pre.name, marketSummary(G.slots.pre), 9000);

  // 2. Action cards: everyone picks at once, then cards resolve in turn order from the dealer
  G.step = 1;
  for (const p of G.players) if (p.effect === 'Trading Desk') p.known.live = G.slots.live;
  banner('Play an Action card', 'Pick a card on your phone, or discard one.');
  const picks = await Promise.all(G.players.map(p => {
    if (!p.human) { const c = botChooseCard(p); return Promise.resolve(c ? { card: c, discard: false } : null); }
    return ask(p, { kind: 'hand', title: 'Play an Action card', text: 'Play one card or discard one. Bell cards go face down and you pick their target at the bell.' },
      () => { const c = botChooseCard(p); return c ? { card: c, discard: false } : { card: p.hand[0], discard: true }; });
  }));
  for (const p of order) {
    const r = picks[G.players.indexOf(p)];
    if (!r || !p.hand.includes(r.card)) {
      const x = p.hand.shift(); if (x) G.adiscard.push(x);
      log(p.name + ' cannot play any card in hand, so discards one face down.', 'act');
      p.today = 'Discarded';
    } else {
      p.hand.splice(p.hand.indexOf(r.card), 1);
      G.adiscard.push(r.card);
      if (r.discard) { log(p.name + ' discards a card.', 'act'); p.today = 'Discarded'; }
      else if (TIMING(r.card) === 'Bell') { log(p.name + ' plays a Bell card face down. It is revealed at the bell.', 'act'); p.today = 'Bell card face down'; }
      else {
        log(p.name + ' plays ' + r.card + '.', 'act'); log(actionText(r.card), 'txt'); p.today = 'Played ' + r.card;
        banner(p.name + ' plays ' + r.card, ACTIONS[r.card][3]);
        await resolveInstant(p, r.card);
      }
      if (!r.discard && TIMING(r.card) === 'Bell') await resolveInstant(p, r.card);
    }
    await drawUp(p);
  }
  for (const p of G.players) if (p.effect === 'Trading Desk') { p.known.live = G.slots.live; notice(p, 'Trading Desk: the Live card is ' + G.slots.live.name + '. ' + marketSummary(G.slots.live)); }

  // 3. First trading window
  await tradeWindow('live', 'Day ' + d + ' · First trading window');

  // 4. The bell: Live card, then Bell cards in turn order
  G.step = 3;
  G.flipped.live = true;
  G.liveRec = applyMarket(G.slots.live, 'Live');
  await pause('Ding! Live: ' + G.slots.live.name, marketSummary(G.slots.live), 8000);
  for (const p of order) if (p.bell) {
    await resolveBell(p);
    await pause(p.name + ' flipped ' + p.bell.card, actionText(p.bell.card), 5000);
  }

  // 5. Second trading window
  await tradeWindow('after', 'Day ' + d + ' · Second trading window');

  // 6. After-Hours card, then limit orders, shorts and Effect upkeep
  G.step = 5;
  G.flipped.after = true;
  const before = Object.assign({}, G.prices);
  applyMarket(G.slots.after, 'After-Hours');
  for (const p of G.players) {
    const t = p.limit;
    if (t && G.prices[t] !== null && before[t] && G.prices[t] < before[t] && held(p, t) > 0) {
      p.cash += held(p, t) * before[t];
      log(p.name + '\'s limit order sells ' + held(p, t) + ' ' + t + ' at ' + money(before[t]) + '.', 'big');
      p.shares[t] = 0;
    }
    for (const [t, n, entry] of p.shorts) {
      const now = G.prices[t] === null ? 0 : G.prices[t];
      p.cash -= n * now;
      log(p.name + ' closes a short on ' + t + ': ' + (entry >= now ? 'gains ' : 'loses ') + cash(Math.abs(n * (entry - now))) + '.', 'big');
    }
    p.shorts = [];
    if (p.effect === 'Market Maker') { p.cash -= 20; log(p.name + ' pays $20 for Market Maker.'); }
    if (p.effect === 'Dividend Portfolio') {
      const secs = new Set(live().filter(t => valueOf(p, t) >= 300).map(t => SECTOR_OF[t]));
      if (secs.size) { p.cash += 20 * secs.size; log(p.name + ' collects ' + cash(20 * secs.size) + ' from Dividend Portfolio.'); }
    }
    if (p.effect === 'Insider Trading') { p.effectLeft--; if (p.effectLeft <= 0) { p.effect = null; p.insiderTarget = null; log(p.name + '\'s Insider Trading ends.'); } }
  }
  // Investigations: everyone under investigation decides at once
  await Promise.all(G.players.filter(p => p.investigated && p.cash >= 150).map(async p => {
    const pay = await choose(p, 'Under Investigation', 'Pay $150 now to clear the investigation?', [{ label: 'Pay $150', value: true }, { label: 'Not now', value: false }], true);
    if (pay) { p.cash -= 150; p.investigated = false; log(p.name + ' pays $150 and is cleared.'); }
  }));
  if (d === G.lastDay && settings.hypeEnd) for (const t of [...G.hype]) { move(t, -10, null, 'Hype Cycle drop at the closing bell'); G.hype.delete(t); }
  for (const p of G.players) p.worthByDay.push(worth(p));
  await pause('After-Hours: ' + G.slots.after.name, marketSummary(G.slots.after), 8000);
}

// ---------------------------------------------------------- whole game
// humans: [{id, name}] from the lobby
async function runGame(humans) {
  const players = humans.map(h => newPlayer(h.id, h.name, true, 'human'));
  const n = Math.max(settings.bots, players.length < 2 ? 2 - players.length : 0);
  for (let i = 0; i < n; i++) {
    const style = settings.botStyle === 'mixed' ? (i % 2 === 0 ? 'sharp' : 'casual') : settings.botStyle;
    players.push(newPlayer(1000 + i, BOT_NAMES[i % BOT_NAMES.length], false, style));
  }
  const adeck = [];
  for (const k in ACTIONS) for (let i = 0; i < ACTIONS[k][2]; i++) adeck.push(k);
  G = { players, prices: Object.assign({}, START), hist: {}, arrows: {}, flash: {}, relist: new Set(), hype: new Set(),
    mdeck: buildMarketDeck(), adeck: shuffle(adeck), adiscard: [], slots: { pre: null, live: null, after: null },
    flipped: { pre: false, live: false, after: false }, liveRec: {}, reporterLog: [], log: [], day: 0, lastDay: 8,
    dealer: 0, step: -1, trading: false, tradeEnds: null, prompts: {}, banner: null, seq: 0, flipping: null,
    stats: { bankrupt: 0, splits: 0 }, over: false };
  for (const t of TICKERS) G.hist[t] = [START[t]];
  // Opening hands and the opening buy
  for (const p of G.players) {
    for (let i = 0; i < 3; i++) p.hand.push(drawAction());
    p.picks = shuffle(TICKERS.slice()).slice(0, 5);
    if (!p.human) setPortfolio(p, baseline(p));
  }
  log('Opening buy at the starting prices.', 'day');
  await tradeWindow('opening', 'Opening buy');
  for (const p of G.players) p.worthByDay.push(worth(p));
  for (G.day = 1; G.day <= G.lastDay; G.day++) {
    G.dealer = (G.day - 1) % G.players.length;
    await playDay();
  }
  G.day = G.lastDay;
  G.over = true;
  G.banner = null;
  log('Closing bell. Everyone sells at board prices.', 'day');
  changed();
}
