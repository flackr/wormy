// Optional phone seats. Only the explicit Connect action loads SDK code.
wormy.Phones = function(client) {
  function el(id) { return document.getElementById('phone-' + id); }
  var toggle = document.getElementById('phones');
  var slots = client.localPlayers_;
  var room, players, timer, timeout, attempt = 0;
  var dirs = [12, 15, 13, 14]; // Up, right, down, left.

  function show(visible) {
    el('panel').hidden = !visible;
    toggle.setAttribute('aria-expanded', String(visible));
    if (visible) el('hide').focus();
    else if (el('panel').contains(document.activeElement)) document.activeElement.blur();
  }

  function status(message, badge) {
    if (el('status').textContent !== message) el('status').textContent = message;
    var title = badge ? 'Phones · ' + badge : 'Phones';
    if (toggle.textContent !== title) toggle.textContent = title;
  }

  function neutral(p) {
    if (slots[p.index]) slots[p.index].turnQueue.length = 0;
    p.confirm = 0;
    p.release = true;
    p.buttons = [];
    p.last = '';
  }

  function pause() {
    if (players) players.forEach(neutral);
  }

  function owns(p, w) {
    return p.started && w && w.s !== 2 && w.n === p.wormName &&
        w.uid === client.activeRoom_.userId + ':' + p.index;
  }

  function release(slot, i) {
    var p = slot.phone;
    slot.phone = null;
    var w = client.state_.p[slot.w];
    if (w && w.s !== 2 && !owns(p, w)) return;
    client.resetTurnQueue_(i);
    // Leave takes a local index. Even a pending start can arrive before it.
    if (client.socket && p.started && (slot.w >= 0 || slot.requested)) {
      client.dispatchDelayedCommand({t: 'd', p: i});
    }
  }

  function close(message) {
    attempt++;
    clearTimeout(timeout);
    clearInterval(timer);
    var old = room;
    room = null;
    if (players) players.close();
    players = null;
    slots.forEach(function(slot, i) { if (slot.phone) release(slot, i); });
    el('invite').hidden = true;
    el('qr').removeAttribute('src');
    el('code').textContent = el('seats').textContent = '';
    el('open').hidden = false;
    el('stop').hidden = true;
    el('open').textContent = message ? 'Retry' : 'Connect phones';
    status(message || 'Uses the online Controller+ service. Your phone name appears in the game.',
        message ? 'Retry' : '');
    if (old) old.close();
  }

  function ready() {
    return client.activeRoom_ && client.connection_ && client.socket && client.started &&
        !client.oos && !client.wasReconnecting_ && !document.hidden;
  }

  function available(slot, i) {
    if (slot.phone || slot.w >= 0 || slot.requested > performance.now()) return false;
    // The server also searches rollback history for reclaimable owners.
    var key = client.activeRoom_.userId + ':' + i;
    return !client.state_.p.some(function(w) { return w && w.uid === key && w.s !== 2; }) &&
        !client.moves_.some(function(frame) {
          return frame.some(function(e) { return e.t === 'a' && e.uid === key; });
        });
  }

  function action(p) {
    if (!ready()) return 'Wait';
    var slot = slots[p.index];
    if (!slot) return 'Full';
    if (slot.w < 0) {
      if (slot.requested > performance.now()) return 'Joining';
      return p.started ? 'Retry join' : 'Join';
    }
    var w = client.state_.p[slot.w];
    if (!owns(p, w)) return 'Wait';
    if (w.s === 1) {
      var seconds = client.getRespawnCooldownSeconds(w);
      return seconds ? 'Wait ' + seconds + 's' : w.t.length ? 'Wait' : 'Respawn';
    }
    return ['No power', 'Speed', 'Burrow', 'Reverse', 'Freeze'][w.p];
  }

  function update() {
    if (!players) return;
    var count = 0, rows = [];
    slots.forEach(function(slot, i) {
      var p = slot.phone;
      if (!p) return;
      if (players.get(p.id) !== p) return release(slot, i);
      // A late keyboard assignment always wins.
      var w = client.state_.p[slot.w];
      if (slot.w >= 0 && (!p.started || (w && w.s !== 2 && !owns(p, w)))) {
        slot.phone = null;
        p.index = undefined;
        p.started = false;
      }
    });
    players.forEach(function(p) {
      if (p.source !== 'phone' || p.leaving) return;
      var live = players.online && p.connected;
      if (!live) neutral(p);
      if (live && ready() && p.index === undefined) {
        for (var i = slots.length - 1; i >= 0; i--) {
          if (!available(slots[i], i)) continue;
          p.index = i;
          slots[i].phone = p;
          break;
        }
      }
      var seat = p.index === undefined ? 'Waiting' : 'P' + (p.index + 1);
      var label = !live ? 'Reserved' : p.release ? 'Tap to sync' : action(p);
      rows.push(seat + ' · ' + p.name + ' · ' + label);
      if (!live) return;
      count++;
      var leave = p.confirm > performance.now() ? 'Confirm' : 'Leave';
      var key = seat + label + leave;
      if (key === p.last) return;
      room.view(p.id, {
        kind: 'gamepad', title: 'Wormy', modes: ['gamepad'], layout: 'compact', move: 'dpad',
        buttons: [{id: 'face.south', label: label}, {id: 'face.east', label: leave}],
        instruments: {lcd: ['WORMY / ' + seat, label === 'Full' ? 'Wait for a seat' : 'D-pad to turn',
            leave === 'Confirm' ? 'Tap again to quit' : label]}
      });
      p.last = key;
    });
    var roster = rows.join('\n');
    if (el('seats').textContent !== roster) el('seats').textContent = roster;
    el('invite').hidden = !players.online;
    if (!players.online) status('Connection lost. Reconnecting…', 'Reconnecting');
    else if (!ready()) status('Waiting for Wormy…', 'Waiting');
    else if (count) status(count + ' paired · Choose Auto layout on your phone.', count);
    else status('Waiting for phones…', 'Waiting');
  }

  function input(event) {
    var p = players.get(event.playerId);
    if (!p || p.source !== 'phone' || !p.connected || p.leaving || !players.online) return;
    var b = event.input.buttons, prev = p.buttons || [];
    p.buttons = b.slice();
    function pressed(k) { return b[k] >= 0.5 && !(prev[k] >= 0.5); }
    if (p.release) {
      p.release = b.some(function(x) { return x >= 0.5; });
      if (!p.release) update();
      return;
    }
    if (event.recovered || !ready()) return;
    if (pressed(1)) {
      if (p.confirm > performance.now()) {
        p.leaving = true;
        room.remove(p.id);
      } else {
        p.confirm = performance.now() + 3000;
      }
      return update();
    }
    var i = p.index, slot = slots[i];
    if (!slot || slot.phone !== p) return;
    var label = action(p);
    if (pressed(0)) {
      p.confirm = 0;
      if (label === 'Join' || label === 'Retry join') {
        p.started = true;
        p.wormName = ('P' + (i + 1) + ' ' + p.name).slice(0, 20);
        client.startLocal_(i, p.wormName);
      } else if (label === 'Respawn') client.resetWorm_(slot.w);
      else if (['Speed', 'Burrow', 'Reverse', 'Freeze'].indexOf(label) >= 0)
        client.powerLocal_(i);
      return update();
    }
    var dir = dirs.findIndex(pressed);
    if (dir >= 0 && slot.w >= 0 && label !== 'Wait' && client.state_.p[slot.w].s === 0) {
      p.confirm = 0;
      client.handleDirection(i, dir);
    }
  }

  function failed() {
    close('Cannot connect. Check the installed SDK and network, then retry.');
  }

  async function open() {
    if (el('open').hidden || !client.activeRoom_) return;
    var id = ++attempt;
    el('open').hidden = true;
    el('stop').hidden = false;
    status('Connecting to Controller+…', 'Connecting');
    timeout = setTimeout(failed, 20000);
    try {
      var sdk = await import('../controller-plus/0.34.7/src/relay-host.mjs');
      if (id !== attempt) return;
      var result = await sdk.createRoom({
        game: {id: 'wormy', name: 'Wormy'}, maxPlayers: 3, localControllers: false
      });
      if (id !== attempt) return result.close();
      clearTimeout(timeout);
      room = result;
      // An image keeps service-supplied SVG out of the game's DOM.
      el('qr').src = 'data:image/svg+xml,' + encodeURIComponent(room.qrSVG);
      el('code').textContent = room.joinCode ? 'ENTER CODE · ' + room.joinCode : '';
      players = sdk.trackPlayers(room, {changed: update});
      room.on('input', input);
      room.on('reconnect', function(event) {
        var p = players.get(event.playerId);
        if (p) neutral(p);
      });
      room.on('error', function() {
        if (room === result && (result.session.finalError || result.session.ready)) failed();
      });
      room.session.on('disconnected', function() {
        if (room === result && result.session.finalError) failed();
      });
      timer = setInterval(update, 200);
      update();
    } catch (err) {
      if (id === attempt) failed();
    }
  }

  this.close = function() { close(); show(false); };
  this.hide = function() { show(false); };
  this.pause = pause;
  toggle.onclick = function() { show(el('panel').hidden); toggle.blur(); };
  el('hide').onclick = this.hide;
  el('open').onclick = open;
  el('stop').onclick = this.close;
  el('panel').ontouchstart = function(e) { e.stopPropagation(); };
  toggle.onkeydown = el('panel').onkeydown = function(e) {
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };
  window.addEventListener('pagehide', this.close);
  close();
};
