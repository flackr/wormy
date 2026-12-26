// Run from the game root with Node 24 after tools/phones.py.
// Real SDK sessions, Wormy client, broadcaster and simulation. In-memory JSON relay.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';
import {Session} from '../controller-plus/0.34.7/src/client.mjs';

let host, opens = 0, refuse = true, ended = false;
const seats = new Map();
globalThis.fetch = async (url, init) => {
  if (!url.endsWith('/relay/api/rooms')) return new Response(null, {status: 404});
  opens++;
  assert.equal(JSON.parse(init.body).maxPlayers, 3);
  if (refuse) return Response.json({error: 'room_limit'}, {status: 429});
  return Response.json({room: 'fixture', endpoint: 'ws://127.0.0.1/ws', qrSVG: '<svg/>'});
};
function roster() {
  const players = Array.from(seats, ([id, s]) => ({id, name: s.name, connected: s.readyState === 1}));
  host.receive({type: 'state', room: {players}});
}
globalThis.WebSocket = class extends EventTarget {
  readyState = 1;
  bufferedAmount = 0;
  constructor() {
    super();
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }
  receive(frame) {
    if (this.readyState === 1)
      this.dispatchEvent(new MessageEvent('message', {data: JSON.stringify({v: 1, ...frame})}));
  }
  send(raw) {
    const f = JSON.parse(raw);
    if (f.type === 'hello') {
      if (f.role === 'host') host = this;
      else {
        this.id = f.resume || 'p' + (seats.size + 1);
        this.name = f.name;
        seats.set(this.id, this);
      }
      this.receive({type: 'welcome', playerId: this.id, resume: this.id});
      roster();
    } else if (f.type === 'input') {
      host.receive({type: 'device-input', playerId: this.id, seq: f.seq,
        input: {axes: f.axes, buttons: f.buttons}});
    } else if (f.command === 'view') {
      seats.get(f.payload.playerId).receive({type: 'view', view: f.payload.view});
    } else if (f.command === 'remove') {
      seats.delete(f.payload.playerId);
      queueMicrotask(roster);
    } else if (f.command === 'end') ended = true;
  }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event('close'), {code: 1000, reason: ''}));
    if (this !== host) roster();
  }
};

const noop = () => {};
const nodes = {};
const el = id => nodes[id] ||= {value: id, hidden: false, setAttribute: noop,
  removeAttribute: noop, contains: noop, focus: noop, blur: noop};
Object.assign(globalThis, {
  window: globalThis, addEventListener: noop, requestAnimationFrame: noop,
  lobby: {LobbyClient: class {}}, document: {addEventListener: noop,
    getElementById: el, body: {classList: {remove: noop}}}
});
for (const name of ['levels', 'common', 'server', 'phones', 'client']) {
  const filename = resolve('js/wormy-' + name + '.js');
  vm.runInThisContext(readFileSync(filename, 'utf8'), {
    filename, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER
  });
}
let now = 1;
const room = {userId: 42, now: () => now, room: {name: 'Test'},
  description: {set: async () => {}}, mesh: {onPeerReady: () => noop, onPeerLeft: () => noop,
    onMessage: () => noop, getReadyPeerIds: () => []}};
const c = Object.create(wormy.Client.prototype);
wormy.Game.call(c);
Object.assign(c, {activeRoom_: room, flags: {}, layout: noop, syncConnectedPlayers_: noop,
  updatePeerPings_: noop, resetSoundTracking_: noop, updateSounds_: noop, redraw: noop, handleAudioUnlock_: noop,
  localPlayers_: [0, 1, 2].map(() => ({w: -1}))});
c.setClock(room.now);
c.phones_ = new wormy.Phones(c);
c.attachConnection_(c.startBroadcasterHost_(room, 0.4, null), false, []);
let row = 0;
server.findRun = n => n === 1 ? [45, 5, 1, 0] : [row += 10, 20, 1, 1];
async function tick(frames = 1) {
  await sleep(0);
  now += frames * c.gameInterval;
  server.step();
  c.step();
  await sleep(0);
}
const key = keyCode => c.handleKeyDown_({keyCode, preventDefault: noop});
const phone = () => new Session({endpoint: 'ws://127.0.0.1/ws', name: 'Mint', reconnect: false});
function press(s, ...keys) {
  const buttons = Array(16).fill(0);
  for (const k of keys) buttons[k] = 1;
  s.input({axes: [0,0,0,0], buttons}, true);
}
function tap(s, k) { press(s, k); press(s); }
const a = phone(), b = phone(), extra = phone();
try {
  await tick();
  assert.equal(opens, 0);
  key(13);
  await tick(6);
  assert.equal(c.localPlayers_[0].w, 0);
  el('phones').onclick();
  assert.equal(opens, 0);
  await el('phone-open').onclick();
  assert.equal(el('phone-open').textContent, 'Retry');
  refuse = false;
  await el('phone-open').onclick();
  assert.equal(el('phone-invite').hidden, false);
  let view;
  a.on('view', f => view = f.view);
  await a.connect();
  await b.connect();
  await extra.connect();
  tap(extra, 0); // keyboard and both reserved slots are protected
  assert.equal(view.move, 'dpad');
  assert.equal(view.buttons[0].label, 'Join');
  tap(a, 0);
  tap(b, 0);
  await tick(6);
  assert.deepEqual(c.localPlayers_.map(p => p.w), [0, 2, 1]);
  const worms = () => c.state_.p;
  assert.deepEqual(worms().map(w => w.n), ['name0', 'P3 Mint', 'P2 Mint']);
  tap(a, 14); // reversal
  assert.equal(c.localPlayers_[2].sentDir, -1);
  press(a, 12);
  press(a, 12);
  tap(b, 13);
  key(85); // cannot evict a phone
  c.handleTouchStartButton_(el('touch'), 0, {preventDefault: noop, stopPropagation: noop});
  await tick(2);
  assert.deepEqual(worms().map(w => w.t[0][3]), [0, 0, 2]);
  assert.deepEqual(server.state_.p, worms());
  press(a, 14);
  press(a, 13);
  assert.equal(c.localPlayers_[2].turnQueue.length, 1);
  a.socket.close();
  assert.equal(c.localPlayers_[2].turnQueue.length, 0);
  const score = worms()[1].l;
  await a.connect();
  press(a, 13);
  assert.equal(c.localPlayers_[2].turnQueue.length, 0);
  press(a);
  assert.equal(worms()[1].l, score);
  host.close();
  assert.match(el('phone-status').textContent, /Reconnecting/);
  await sleep(600);
  assert.match(el('phone-status').textContent, /3 paired/);
  press(a);
  await tick(2);
  // Supply identical charged Reverse fixtures, then exercise the real power logic.
  for (const game of [c, server]) Object.assign(game.state_.p[1], {p: 3, e: 1});
  press(a, 12);
  press(a, 15);
  tap(a, 0);
  assert.equal(c.localPlayers_[2].turnQueue.length, 0);
  await tick(2);
  assert.equal(worms()[1].t[0][3], 3);
  assert.deepEqual(server.state_.p, worms());
  tap(a, 1);
  assert.equal(view.buttons[1].label, 'Confirm');
  tap(a, 1);
  await tick(2);
  assert.deepEqual(c.localPlayers_.map(p => p.w), [0, 2, -1]);
  press(b);
  await tick(43); // P2 runs into the bottom wall
  assert.equal(worms()[2].s, 1);
  tap(b, 0);
  await tick();
  assert.equal(worms()[2].s, 1);
  await tick(24);
  tap(b, 0);
  await tick(2);
  assert.equal(worms()[2].s, 0);
  c.phones_.close();
  await tick(2);
  assert.equal(ended, true);
  assert.deepEqual(c.localPlayers_.map(p => p.w), [0, -1, -1]);
  console.log('PASS: opt-in, retry, D-pad, ownership, simulation, queue, resume, leave, close');
} finally {
  a.close();
  b.close();
  extra.close();
  c.phones_.close();
  c.stop();
  server.close();
}
