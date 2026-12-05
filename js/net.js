// =====================================================================
// Play the Market Live: the link between the TV and the phones.
//
// Normal mode uses PeerJS (WebRTC). The TV registers a peer named after
// the room code; each phone connects to it directly. PeerJS's free public
// server only introduces the devices; game messages go straight between them.
//
// Test mode (?local=1) uses BroadcastChannel instead, so several tabs in
// one browser can play without any network. Used for automated testing.
// =====================================================================
const NET_PREFIX = 'play-the-market-live-';
const LOCAL = new URLSearchParams(location.search).has('local');

const Net = {
  // ------------------------------------------------------------ TV side
  // handlers: onOpen(code), onMessage(connId, msg), onClose(connId), onError(text)
  host(code, handlers) {
    if (LOCAL) return Net._localHost(code, handlers);
    if (typeof Peer === 'undefined') { handlers.onError('The connection library did not load. Check the internet connection and reload.'); return null; }
    const peer = new Peer(NET_PREFIX + code);
    const conns = new Map();
    peer.on('open', () => handlers.onOpen(code));
    peer.on('connection', conn => {
      conn.on('open', () => conns.set(conn.peer, conn));
      conn.on('data', data => handlers.onMessage(conn.peer, data));
      conn.on('close', () => { conns.delete(conn.peer); handlers.onClose(conn.peer); });
      conn.on('error', () => { conns.delete(conn.peer); handlers.onClose(conn.peer); });
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* retried below */ } });
    peer.on('error', err => {
      // A taken room code: let the caller pick another one
      if (err.type === 'unavailable-id') handlers.onError('taken');
      else if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') handlers.onError('Lost touch with the connection service. Retrying…');
    });
    return {
      send(connId, msg) { const c = conns.get(connId); if (c && c.open) c.send(msg); },
      close() { peer.destroy(); },
    };
  },

  // ------------------------------------------------------------ phone side
  // handlers: onMessage(msg), onStatus('connecting' | 'open' | 'lost' | 'no-room')
  join(code, handlers) {
    if (LOCAL) return Net._localJoin(code, handlers);
    if (typeof Peer === 'undefined') { handlers.onStatus('no-lib'); return null; }
    let peer = null, conn = null, closed = false, tries = 0;
    const connect = () => {
      if (closed) return;
      handlers.onStatus('connecting');
      if (!peer || peer.destroyed) {
        peer = new Peer();
        peer.on('open', () => openConn());
        peer.on('error', err => {
          if (err.type === 'peer-unavailable') { handlers.onStatus('no-room'); return; }
          retry();
        });
        peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { retry(); } });
      } else openConn();
    };
    const openConn = () => {
      conn = peer.connect(NET_PREFIX + code, { reliable: true });
      conn.on('open', () => { tries = 0; handlers.onStatus('open'); });
      conn.on('data', data => handlers.onMessage(data));
      conn.on('close', () => { handlers.onStatus('lost'); retry(); });
      conn.on('error', () => { handlers.onStatus('lost'); retry(); });
    };
    let timer = null;
    const retry = () => {
      if (closed || timer) return;
      tries++;
      timer = setTimeout(() => { timer = null; connect(); }, Math.min(5000, 1000 * tries));
    };
    connect();
    return {
      send(msg) { if (conn && conn.open) conn.send(msg); },
      close() { closed = true; if (peer) peer.destroy(); },
    };
  },

  // ------------------------------------------------------------ test mode
  _localHost(code, handlers) {
    const ch = new BroadcastChannel(NET_PREFIX + code);
    ch.onmessage = e => {
      const m = e.data;
      if (m.to !== 'host') return;
      if (m.bye) handlers.onClose(m.from); else handlers.onMessage(m.from, m.payload);
    };
    setTimeout(() => handlers.onOpen(code), 0);
    return { send(connId, msg) { ch.postMessage({ to: connId, payload: msg }); }, close() { ch.close(); } };
  },
  _localJoin(code, handlers) {
    const id = 'phone-' + Math.random().toString(36).slice(2, 9);
    const ch = new BroadcastChannel(NET_PREFIX + code);
    ch.onmessage = e => { if (e.data.to === id) handlers.onMessage(e.data.payload); };
    setTimeout(() => handlers.onStatus('open'), 0);
    addEventListener('pagehide', () => ch.postMessage({ to: 'host', from: id, bye: true }));
    return { send(msg) { ch.postMessage({ to: 'host', from: id, payload: msg }); }, close() { ch.close(); } };
  },
};

// Room codes: four letters, skipping ones that are easy to confuse
function newRoomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 4; i++) s += letters[Math.floor(Math.random() * letters.length)];
  return s;
}
