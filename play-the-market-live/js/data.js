// =====================================================================
// Play the Market Live: shared game data and formatting helpers.
// Loaded by both the TV (host.html) and the phones (index.html).
// =====================================================================

// ---------------------------------------------------------- the market
const SECTORS = {
  Tech: ['CYBER', 'AI', 'DATA', 'ROBO', 'DEV'],
  Food: ['GRAIN', 'DAIRY', 'SWEET', 'SNACK', 'GROW'],
  Health: ['MED', 'BIOT', 'SCAN', 'VACC', 'MIND'],
  Materials: ['ROCK', 'IRON', 'GOLD', 'TREE', 'CHEM'],
  Energy: ['CRUDE', 'PIPE', 'SOLR', 'WIND', 'GRID'],
  Industrial: ['SHIP', 'AERO', 'TRUK', 'FACT', 'WARE'],
};
const ROLL_ORDER = ['Tech', 'Food', 'Health', 'Materials', 'Energy', 'Industrial']; // die 1-6
const START = {
  CYBER: 85, AI: 240, DATA: 120, ROBO: 8, DEV: 45,
  GRAIN: 12, DAIRY: 25, SWEET: 60, SNACK: 35, GROW: 3,
  MED: 110, BIOT: 6, SCAN: 150, VACC: 40, MIND: 18,
  ROCK: 160, IRON: 180, GOLD: 300, TREE: 140, CHEM: 220,
  CRUDE: 90, PIPE: 55, SOLR: 15, WIND: 22, GRID: 75,
  SHIP: 65, AERO: 250, TRUK: 30, FACT: 100, WARE: 4,
};
const TICKERS = Object.keys(START);
const SECTOR_OF = {};
for (const s in SECTORS) for (const t of SECTORS[s]) SECTOR_OF[t] = s;

// Fixed-move Market cards, as first written in the rulebook
const FIXED_AS_WRITTEN = [
  ['AI Gold Rush', 'Sector News', { AI: 15, DATA: 10, ROBO: 5 }],
  ['Massive Data Breach', 'Sector News', { DATA: -15, DEV: -5, CYBER: 10 }],
  ['Bumper Harvest', 'Sector News', { GRAIN: -10, SNACK: 10, SWEET: 5 }],
  ['Contamination Recall', 'Sector News', { DAIRY: -15, SNACK: -10, GROW: 10 }],
  ['Outbreak Fears', 'Sector News', { VACC: 15, MED: 5, MIND: 5 }],
  ['Drug Trial Fails', 'Sector News', { BIOT: -20, SCAN: -5 }],
  ['Housing Boom', 'Sector News', { TREE: 10, ROCK: 10, IRON: 5 }],
  ['Mine Collapse', 'Sector News', { IRON: -15, ROCK: -10, GOLD: 5 }],
  ['Oil Shock', 'Sector News', { CRUDE: 15, PIPE: 10, SOLR: 5 }],
  ['Green Mandate', 'Sector News', { SOLR: 10, WIND: 10, CRUDE: -15 }],
  ['Port Strike', 'Sector News', { SHIP: -15, WARE: -5, TRUK: 10 }],
  ['Defense Contract', 'Sector News', { AERO: 15, FACT: 5 }],
  ['Pandemic Scare', 'Cross-Sector', { VACC: 15, BIOT: 10, AERO: -15, SHIP: -10 }],
  ['Chip Shortage', 'Cross-Sector', { AI: -10, ROBO: -10, FACT: -5, IRON: 5 }],
  ['Blackout', 'Cross-Sector', { GRID: -15, DATA: -10, SOLR: 10 }],
  ['Trade War', 'Cross-Sector', { SHIP: -10, GRAIN: -10, IRON: 10 }],
  ['Automation Wave', 'Cross-Sector', { ROBO: 15, WARE: 10, TRUK: -10 }],
  ['Flight to Safety', 'Cross-Sector', { GOLD: 15, AI: -10, AERO: -5 }],
  ['Fertilizer Shortage', 'Cross-Sector', { CHEM: 15, GRAIN: -10, GROW: -5 }],
  ['Hurricane Season', 'Cross-Sector', { PIPE: -15, TREE: 10, CRUDE: 5 }],
  ['Sugar Tax', 'Cross-Sector', { SWEET: -15, GROW: 10, MED: 5 }],
  ['Burnout Nation', 'Cross-Sector', { MIND: 15, DEV: -5 }],
];
// The rebalanced deck now printed on the cards: every stock gets good and bad news
const FIXED_BALANCED = [
  ['AI Gold Rush', 'Sector News', { AI: 15, DATA: 10, DEV: 5 }],
  ['Massive Data Breach', 'Sector News', { DATA: -15, DEV: -5, CYBER: 10 }],
  ['Bumper Harvest', 'Sector News', { GRAIN: -10, SNACK: 10, DAIRY: 10, SWEET: 5 }],
  ['Contamination Recall', 'Sector News', { DAIRY: -15, SNACK: -10, GROW: 10 }],
  ['Outbreak Fears', 'Sector News', { VACC: 15, MED: 5, MIND: 5 }],
  ['Drug Trial Fails', 'Sector News', { BIOT: -20, VACC: -10, SCAN: -5 }],
  ['Housing Boom', 'Sector News', { TREE: 10, ROCK: 10, IRON: 5, GOLD: -10 }],
  ['Mine Collapse', 'Sector News', { IRON: -15, ROCK: -10, GOLD: 5 }],
  ['Oil Shock', 'Sector News', { CRUDE: 15, PIPE: 10, SOLR: 5 }],
  ['Green Mandate', 'Sector News', { SOLR: 10, WIND: 10, CRUDE: -15, CHEM: -10 }],
  ['Port Strike', 'Sector News', { SHIP: -15, WARE: -5, TRUK: 10 }],
  ['Defense Contract', 'Sector News', { AERO: 15, GRID: 10, FACT: 5 }],
  ['Pandemic Scare', 'Cross-Sector', { VACC: 10, BIOT: 10, SHIP: 10, AERO: -15 }],
  ['Chip Shortage', 'Cross-Sector', { AI: -10, ROBO: -10, FACT: -5, IRON: 5 }],
  ['Blackout', 'Cross-Sector', { GRID: -15, DATA: -5, SOLR: 10 }],
  ['Trade War', 'Cross-Sector', { SHIP: -10, GRAIN: -10, TREE: -10, IRON: 10 }],
  ['Automation Wave', 'Cross-Sector', { ROBO: 15, WARE: 10, TRUK: -10 }],
  ['Flight to Safety', 'Cross-Sector', { GOLD: 15, AI: -10, AERO: -5 }],
  ['Fertilizer Shortage', 'Cross-Sector', { CHEM: 15, GRAIN: 10, GROW: -5 }],
  ['Hurricane Season', 'Cross-Sector', { PIPE: -15, SOLR: -10, TREE: 10, CRUDE: 5 }],
  ['Sugar Tax', 'Cross-Sector', { SWEET: -15, GROW: 10, MED: 5 }],
  ['Burnout Nation', 'Cross-Sector', { MIND: 15, DEV: -5 }],
];

// ---------------------------------------------------------- Action cards
// name: [type, timing, copies, card text, cost (Effects only)]
const ACTIONS = {
  'Breaking News': ['Reporter', 'Bell', 3, 'A stock of your choice +10%.'],
  'Hit Piece': ['Reporter', 'Bell', 3, 'A stock of your choice -10%.'],
  'Earnings Call': ['Reporter', 'Bell', 2, 'Choose a stock and roll: 1 is -15%, 2 is -5%, 3-4 is +5%, 5 is +10%, 6 is +20%.'],
  'Rumor Mill': ['Reporter', 'Bell', 2, 'Choose a stock and flip a coin: heads +15%, tails -15%.'],
  'Sector Spotlight': ['Reporter', 'Bell', 2, 'Choose a sector: its cheapest stock +10%, its priciest -5%.'],
  'Hype Cycle': ['Reporter', 'Bell', 1, 'A stock +15% now. It drops 10% when the next Pre-Market card flips.'],
  'Retraction': ['Reporter', 'Bell', 1, 'Cancel one Reporter card resolved this round and restore the price it changed.'],
  'Market Peek': ['Access', 'Instant', 4, 'Look at one face-down Market card: Live or After-Hours.'],
  'Front-Runner': ['Access', 'Instant', 2, 'Look at the Live and After-Hours cards. You may swap them.'],
  'Short Squeeze': ['Reaction', 'Bell', 2, 'A stock the Live card lowered: restore its old price, then raise it by the same percentage.'],
  'Circuit Breaker': ['Reaction', 'Bell', 1, 'Choose a sector. Restore the prices the Live card changed in it.'],
  'Momentum': ['Reaction', 'Bell', 2, 'A stock the Live card moved moves the same percentage again.'],
  'Dead Cat Bounce': ['Reaction', 'Bell', 2, 'A stock marked with a down arrow +15%.'],
  'Bubble Warning': ['Reaction', 'Bell', 2, 'A stock marked with an up arrow -15%.'],
  'Buyback': ['Reaction', 'Bell', 1, 'A stock you own gains 5% for every $250 worth you hold, up to +15%.'],
  'Put Option': ['Reaction', 'Bell', 2, 'A stock you own that the Live card lowered: the bank pays back your loss, up to $200.'],
  'Premium Buyer': ['Buy/Sell', 'Instant', 2, 'Sell up to $500 worth of one stock at 20% above board price.'],
  'Discount Broker': ['Buy/Sell', 'Instant', 2, 'Buy up to $500 worth of one stock at 20% below board price.'],
  'Dividend': ['Buy/Sell', 'Instant', 2, 'Collect 10% of the value of your shares in one stock, up to $150.'],
  'Tax Break': ['Buy/Sell', 'Instant', 2, 'Collect $20 for each sector you hold shares in.'],
  'Short Sell': ['Buy/Sell', 'Instant', 2, 'Name a stock: take the price of up to $500 worth now, pay back their new price after After-Hours.'],
  'Hostile Takeover': ['Buy/Sell', 'Bell', 1, 'Name a player and a stock. They sell you up to $300 worth at board price.'],
  'Margin Call': ['Buy/Sell', 'Bell', 2, 'Name a player. They sell $300 worth of shares to the bank at 10% below board price.'],
  'Limit Order': ['Buy/Sell', 'Bell', 1, 'Name a stock you own. If After-Hours lowers it, you sell at the price before that card.'],
  'Insider Trading': ['Effect', 'Effect', 2, 'Name a player. See their hand and face-down Bell card.', 'Lasts 2 rounds.'],
  'Media Mogul': ['Effect', 'Effect', 1, 'Your Breaking News and Hit Piece move a stock 15% instead of 10%.', 'You cannot play Access cards.'],
  'Trading Desk': ['Effect', 'Effect', 1, 'See the Live card before each first trading window.', 'You cannot play Buy/Sell cards.'],
  'Market Maker': ['Effect', 'Effect', 1, 'Once per trading window, trade up to $300 worth at 10% better than board price.', 'Pay $20 each After-Hours.'],
  'Dividend Portfolio': ['Effect', 'Effect', 1, 'Each After-Hours, collect $20 per sector where you hold $300 worth or more.', 'No Reaction cards or Short Sell.'],
  'Day Trader': ['Effect', 'Effect', 1, 'Draw 2 Action cards instead of 1 and keep one.', 'No buying more of a stock once you hold $500 of it.'],
  'Diamond Hands': ['Effect', 'Effect', 1, 'Hostile Takeover and Margin Call cannot target you.', 'Sell only one stock per trading window.'],
  'SEC Investigation': ['Effect', 'Instant', 2, 'Discard one Effect card in play. If it was Insider Trading, its owner pays $100.'],
  'Under Investigation': ['Effect', 'Effect', 2, 'Play on another player: no Buy/Sell cards until they pay $150 at After-Hours.'],
};
const TYPE = n => ACTIONS[n][0];
const TIMING = n => ACTIONS[n][1];
const PERSISTENT = new Set(['Insider Trading', 'Media Mogul', 'Trading Desk', 'Market Maker', 'Dividend Portfolio', 'Day Trader', 'Diamond Hands']);

// ---------------------------------------------------------- settings
// The TV owns these; phones receive a copy with every update.
const settings = {
  bots: 2,              // computer traders added to fill seats
  botStyle: 'mixed',    // casual, sharp or mixed
  rounding: 'rounded',  // rounded or exact
  tradeSeconds: 90,     // length of each trading window (0 = until everyone taps Done)
  pace: 'auto',         // auto: the TV moves on by itself; vip: wait for the first player's Next button
  balanced: true,       // rebalanced Market deck (the printed version)
  cap: false,           // fix: at most 25% of net worth in one stock
  rolled: false,        // fix: Meme Stock, Flash Crash, Earnings Season hit a rolled stock
  hypeEnd: false,       // fix: Hype Cycle played on day 8 drops at the closing bell
};

// ---------------------------------------------------------- helpers
const rnd = () => Math.random();
const d6 = () => 1 + Math.floor(rnd() * 6);
const pick = a => a[Math.floor(rnd() * a.length)];
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function money(x) {
  if (x === null || x === undefined) return '—';
  const neg = x < 0; x = Math.abs(x);
  const s = x < 10 || settings.rounding === 'exact' ? x.toFixed(2) : Math.round(x).toLocaleString('en-US');
  return (neg ? '-$' : '$') + s;
}
const cash = x => (x < 0 ? '-$' : '$') + Math.round(Math.abs(x)).toLocaleString('en-US');
const pct = p => (p > 0 ? '+' : '') + p + '%';

// What a Market card does, in words (depends on the rolled-picks setting)
function marketText(c) {
  const r = settings.rolled;
  switch (c.kind) {
    case 'swing': return 'Flip a coin. Every ' + c.sector + ' stock +10% (heads) or -10% (tails).';
    case 'Bargain Hunting': return 'Every stock marked with a down arrow +10%.';
    case 'Profit Taking': return 'Every stock marked with an up arrow -10%.';
    case 'Earnings Season': return (r ? 'Roll a stock in each sector' : "Roll for each sector's most expensive stock") + ': 1-2 is -10%, 3-4 is +5%, 5-6 is +15%.';
    case 'Flash Crash': return r ? 'Roll a sector, then a stock. It loses half its value.' : 'Roll for a sector. Its most expensive stock loses half its value.';
    case 'Meme Stock': return r ? 'Roll a sector, then a stock. It doubles.' : 'The cheapest stock on the board doubles.';
    case 'Dividend Day': return 'Roll for a sector. Everyone collects 5% of the value of their shares in it, up to $150.';
    case 'quiet': return 'Nothing happens.';
    default: return '';
  }
}
function marketSummary(c) {
  if (!c) return '';
  if (c.kind === 'fixed') return Object.keys(c.moves).map(t => t + ' ' + pct(c.moves[t])).join(', ') + '.';
  return marketText(c);
}
// A Market card as sent to screens: name, family, and either ticker rows or a sentence
function cardView(c) {
  if (!c) return null;
  return { name: c.name, family: c.family, rows: c.kind === 'fixed' ? Object.entries(c.moves) : null, text: c.kind === 'fixed' ? '' : marketText(c) };
}
function actionText(c) { const a = ACTIONS[c]; return a[3] + (a[4] ? ' Cost: ' + a[4] : ''); }

// Action card face, used on phones (hand, Insider Trading view) and on the TV
function actionCardHTML(c, extra) {
  const a = ACTIONS[c];
  return '<div class="acard"><div class="ah"><span>' + a[0].toUpperCase() + '</span><span>' + a[1].toUpperCase() + '</span></div><div class="ab">' +
    '<div class="at">' + esc(c) + '</div><div class="ax">' + esc(a[3]) + '</div>' + (a[4] ? '<div class="ac"><b>COST</b>' + esc(a[4]) + '</div>' : '') +
    (extra || '') + '</div></div>';
}
// Market card face (slot on the TV, peeked card on a phone)
function marketCardHTML(v, slotName, cls) {
  const body = v.rows
    ? '<div class="mrows">' + v.rows.map(([t, p]) => '<span><b>' + t + '</b><b class="' + (p > 0 ? 'u' : 'd') + '">' + pct(p) + '</b></span>').join('') + '</div>'
    : '<div class="mtext">' + esc(v.text) + '</div>';
  return '<div class="mcard ' + (cls || '') + '"><div class="slot-name">' + esc(slotName) + ' &middot; ' + esc(v.family.toUpperCase()) + '</div><div class="mtitle">' + esc(v.name) + '</div>' + body + '</div>';
}
// A face-down Market card
function marketBackHTML(slotName) {
  return '<div class="mcard back"><div class="slot-name">' + esc(slotName) + '</div><div class="candles"><i style="height:40%"></i><i style="height:65%"></i><i class="h" style="height:50%"></i><i style="height:90%"></i><i style="height:75%"></i></div></div>';
}
