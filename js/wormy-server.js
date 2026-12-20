/**
 * Wormy multiplayer worm game.
 *
 * Author: Robert Flack (flackr@gmail.com)
 */

// TODO(flackr): Adjust server buffer to half as before.
wormy.Server = function() {

  var maxPlayers = 16;
  var maxPlayerNameLength = 20;
  var idleFrames = 25 * 5; // 25 seconds considered idle.
  var reconnectGraceFrames = 200; // ~17s grace window for disconnected peers to reclaim their snake.
  var coolDownFrames = 20; // 4 seconds between reconnects.

  function makeOwnerKey(userId, localIndex) {
    if (userId === null || userId === undefined) return null;
    return String(userId) + ':' + localIndex;
  }

  function parseOwnerKey(uid) {
    if (typeof uid !== 'string') return null;
    var sep = uid.lastIndexOf(':');
    if (sep <= 0) return null;
    var rawUserId = uid.slice(0, sep);
    var localIndex = parseInt(uid.slice(sep + 1), 10);
    if (!isFinite(localIndex) || localIndex < 0) return null;
    var numericUserId = Number(rawUserId);
    return {
      userId: isFinite(numericUserId) ? numericUserId : rawUserId,
      localIndex: localIndex,
    };
  }

  var Server = function(server, name, speed, options) {
    wormy.Game.apply(this);
    // Tick via setTimeout rather than requestAnimationFrame so the broadcaster
    // host continues advancing frames even if its browser tab is backgrounded.
    this.useTimeoutLoop_ = true;
    var opts = options || {};
    var initialState =
      opts.initialState || (opts.state && opts.baseGameState ? opts : null);
    this.speed_ = isFinite(speed) ? speed : 0.4;
    this.onStatusChange_ =
      typeof opts.onStatusChange === 'function' ? opts.onStatusChange : null;
    if (typeof opts.clockNow === 'function') {
      this.setClock(opts.clockNow);
    }

    // Set speed (0.0 - 1.0) to 125ms to 32ms.
    this.gameInterval = (32 - 125) * this.speed_ + 125;
    this.server_ = server;
    this.game_ = null;
    this.clients = [];
    this.worms = [];
    this.ownerRespawnPenalty_ = {};
    this.frame = 0;
    this.gameStartTime_ = this.now();

    if (initialState && initialState.state && initialState.baseGameState) {
      this.level = initialState.level || 0;
      this.gameInterval = initialState.gameInterval || this.gameInterval;
      this.frame = initialState.frame || 0;
      this.gameStartTime_ =
        initialState.gameStartTime !== undefined
          ? initialState.gameStartTime
          : this.now();
      this.baseGameState_ = clone(initialState.baseGameState);
      this.moves_ = clone(initialState.moves || []);
      while (this.moves_.length < this.playAt + 1) {
        this.moves_.push([]);
      }
      this.state_ = clone(initialState.state);
      this.foodCount = (this.state_.food || []).length;
      this.start();
      this.notifyStatusChange_();
    } else {
      this.loadLevel(0);
    }

    this.server_.addEventListener('connection', this.onConnection.bind(this));
  };

  Server.prototype = {
    __proto__: wormy.Game.prototype,

    close: function() {
      this.stop();
      this.server_.close();
      if (this.game_)
        this.game_.close();
    },

    serverStatus: function() {
      var activeMap = {};
      var playerCount = 0;
      if (this.state_ && this.state_.p) {
        for (var i = 0; i < this.state_.p.length; i++) {
          if (this.state_.p[i] && this.state_.p[i].s != 2) {
            activeMap[i] = true;
            playerCount++;
          }
        }
      }
      if (this.moves_) {
        for (var m = 0; m < this.moves_.length; m++) {
          var frameMoves = this.moves_[m];
          for (var k = 0; k < frameMoves.length; k++) {
            var ev = frameMoves[k];
            if (ev.t == 'a' && !activeMap[ev.p]) {
              activeMap[ev.p] = true;
              playerCount++;
            }
          }
        }
      }
      return {
        players: playerCount,
        level: this.level || 0,
        speed: this.speed_,
      };
    },

    notifyStatusChange_: function() {
      if (!this.onStatusChange_) return;
      var status = this.serverStatus();
      this.onStatusChange_({
        level: status.level,
        activeWorms: status.players,
        speed: status.speed,
      });
    },

    findWormByOwner: function(ownerKey) {
      if (!ownerKey) return -1;
      if (this.state_ && this.state_.p) {
        for (var i = 0; i < this.state_.p.length; i++) {
          if (
            this.state_.p[i] &&
            this.state_.p[i].s != 2 &&
            this.state_.p[i].uid === ownerKey
          ) {
            return i;
          }
        }
      }
      if (this.moves_) {
        for (var m = 0; m < this.moves_.length; m++) {
          var frameMoves = this.moves_[m];
          for (var k = 0; k < frameMoves.length; k++) {
            var ev = frameMoves[k];
            if (ev.t == 'a' && ev.uid === ownerKey) {
              return ev.p;
            }
          }
        }
      }
      return -1;
    },

    findWormsForUser: function(userId) {
      if (userId === null || userId === undefined) return [];
      var prefix = String(userId) + ':';
      var found = {};
      var results = [];
      if (this.state_ && this.state_.p) {
        for (var i = 0; i < this.state_.p.length; i++) {
          var p = this.state_.p[i];
          if (p && p.s != 2 && typeof p.uid === 'string' && p.uid.indexOf(prefix) === 0) {
            var parsed = parseOwnerKey(p.uid);
            if (parsed) {
              found[i] = true;
              results.push({
                wormIndex: i,
                localIndex: parsed.localIndex,
                name: p.n || '',
              });
            }
          }
        }
      }
      if (this.moves_) {
        for (var m = 0; m < this.moves_.length; m++) {
          var frameMoves = this.moves_[m];
          for (var k = 0; k < frameMoves.length; k++) {
            var ev = frameMoves[k];
            if (
              ev.t == 'a' &&
              !found[ev.p] &&
              typeof ev.uid === 'string' &&
              ev.uid.indexOf(prefix) === 0
            ) {
              var evParsed = parseOwnerKey(ev.uid);
              if (evParsed) {
                found[ev.p] = true;
                results.push({
                  wormIndex: ev.p,
                  localIndex: evParsed.localIndex,
                  name: ev.n || '',
                });
              }
            }
          }
        }
      }
      return results;
    },

    assignWormToClient: function(clientIdx, localIndex, wormIndex, wormName) {
      var client = this.clients[clientIdx];
      if (!client) return;
      // Detach this worm from any other connected socket (e.g. stale tab/reconnect).
      for (var c = 0; c < this.clients.length; c++) {
        if (c === clientIdx) continue;
        for (var w = 0; w < this.clients[c].worms.length; w++) {
          if (this.clients[c].worms[w] === wormIndex) {
            this.clients[c].worms[w] = -1;
            this.clients[c].s.emit('control', [-1, w]);
          }
        }
      }
      while (client.worms.length <= localIndex) client.worms.push(-1);
      while (client.wormNames.length <= localIndex) client.wormNames.push('');
      while (client.coolDown.length <= localIndex) client.coolDown.push(0);
      client.worms[localIndex] = wormIndex;
      client.wormNames[localIndex] = wormName || client.wormNames[localIndex] || '';
      this.setPlayerIdle(wormIndex, false);
    },

    reattachUserWorms_: function(clientIdx) {
      var client = this.clients[clientIdx];
      if (!client || client.userId === null || client.userId === undefined) {
        return [];
      }
      var owned = this.findWormsForUser(client.userId);
      for (var k = 0; k < owned.length; k++) {
        var name = owned[k].name || client.alias || 'Player';
        this.assignWormToClient(
          clientIdx,
          owned[k].localIndex,
          owned[k].wormIndex,
          name
        );
      }
      return owned;
    },

    emitAssignedControls_: function(clientIdx) {
      var client = this.clients[clientIdx];
      if (!client) return;
      for (var j = 0; j < client.worms.length; j++) {
        if (client.worms[j] >= 0) {
          client.s.emit('control', [client.worms[j], j]);
        }
      }
    },

    step: function() {
      var prevFrame = this.frame;
      var updated = wormy.Game.prototype.step.call(this);
      if (updated) {
        if (
          Math.floor(this.frame / 30) > Math.floor(prevFrame / 30) &&
          this.foodCount < this.computeMaxFood()
        ) {
          this.spawnFood();
        }
        if (Math.floor(this.frame / 60) > Math.floor(prevFrame / 60)) {
          this.disconnectIdleWorms();
        }
      }
      return updated;
    },

    computeMaxFood: function() {
      var aliveWorms = 0;
      for (var i = 0; i < this.state_.p.length; i++) {
        if (this.state_.p[i].s == 0)
          aliveWorms++;
      }
      if (aliveWorms <= 2)
        return 1;
      if (aliveWorms <= 5)
        return 2;
      return 3;
    },

    takeControl: function(playerNo, callback) {
      // Using extra data here to correlate player to socket.
      callback(playerNo);
    },

    isWinner: function(playerNo) {
      // A player wins when they are at least 100 long and 3 times longer than
      // the second longest snake.
      if (this.state_.p[playerNo].t.length >= this.getEndGoal())
        return true;
      return false;
    },

    spawnFood: function() {
      var l = this.findRun(1);
      if (l) {
        this.foodCount++;
        var powerup = 0;
        // 50% of the time choose a random powerup.
        if (Math.random() < 0.5)
          powerup = Math.floor(Math.random() * (this.powers.length - 1)) + 1;
        this.deliverDelayedCommand({
            t: 'f',
            fx: l[1],
            fy: l[0],
            ft: powerup});
      }
    },

    foodEaten: function(playerNo) {
      this.foodCount--;
      // Increase score maybe?
      if (playerNo >= 0 && this.isWinner(playerNo)) {
        this.loadLevel(this.level + 1);
      }
    },

    setPlayerIdle: function(playerNo, isIdle) {
      while (this.worms.length <= playerNo)
        this.worms.push({});
      this.worms[playerNo].idle = isIdle ? this.frame : undefined;
    },

    recordOwnerPenalty_: function(ownerKey, wormState, treatAliveAsQuickLeave) {
      if (!ownerKey || !wormState) return { rf: 0, qd: 0 };
      var rf = 0;
      var qd = 0;
      if (treatAliveAsQuickLeave && wormState.s == 0) {
        var simWorm = {
          sf: wormState.sf,
          qd: wormState.qd || 0,
          rf: 0,
          rt: 0,
        };
        this.applyQuickDeathPenalty_(simWorm, this.frame);
        rf = simWorm.rf || 0;
        qd = simWorm.qd || 0;
      } else {
        rf = wormState.rf || 0;
        qd = wormState.qd || 0;
      }
      if (rf > this.frame || qd > 0) {
        this.ownerRespawnPenalty_[ownerKey] = { rf: rf, qd: qd };
      } else {
        delete this.ownerRespawnPenalty_[ownerKey];
      }
      return { rf: rf, qd: qd };
    },

    disconnectIdleWorms: function() {
      var accounted = [];
      var reaped = false;
      for (var i = 0; i < this.clients.length; i++) {
        for (var j = 0; j < this.clients[i].worms.length; j++) {
          if (this.clients[i].worms[j] >= 0) {
            var pno = this.clients[i].worms[j];
            accounted.push(pno);
            var ownedWorm = this.state_.p.length > pno ? this.state_.p[pno] : null;
            var onRespawnCooldown = Boolean(
              ownedWorm && this.getRespawnCooldownFrames(ownedWorm, this.frame) > 0
            );
            if (this.worms.length > pno &&
                this.worms[pno].idle !== undefined) {
              if ((ownedWorm && ownedWorm.s == 0) || onRespawnCooldown)
                this.setPlayerIdle(pno, false);
              else if (this.frame - this.worms[pno].idle > idleFrames) {
                var reapedOwner =
                  (ownedWorm && ownedWorm.uid) ||
                  makeOwnerKey(this.clients[i].userId, j);
                this.recordOwnerPenalty_(reapedOwner, ownedWorm, false);
                this.clients[i].worms[j] = -1;
                this.clients[i].s.emit('control', [-1, j]);
                this.deliverControlCommand({
                  t: 'q',
                  p: pno,
                });
                this.deliverDelayedCommand({
                  t: 'd',
                  p: pno,
                });
                this.setPlayerIdle(pno, false);
                reaped = true;
              }
            } else if (ownedWorm &&
                       ownedWorm.s != 0 &&
                       ownedWorm.t.length == 0 &&
                       !onRespawnCooldown) {
              this.setPlayerIdle(pno, true);
            }
          }
        }
      }

      // Give unowned worms (e.g. disconnected user or post-failover peer) a reconnect
      // grace window before reaping them.
      for (var i = 0; i < this.state_.p.length; i++) {
        if (accounted.indexOf(i) == -1 && this.state_.p[i].s != 2) {
          if (this.worms.length <= i || this.worms[i].idle === undefined) {
            this.setPlayerIdle(i, true);
          } else if (this.frame - this.worms[i].idle > reconnectGraceFrames) {
            if (this.state_.p[i] && this.state_.p[i].uid) {
              this.recordOwnerPenalty_(this.state_.p[i].uid, this.state_.p[i], false);
            }
            this.deliverControlCommand({
              t: 'q',
              p: i,
            });
            this.deliverDelayedCommand({
              t: 'd',
              p: i,
            });
            this.setPlayerIdle(i, false);
            reaped = true;
          }
        }
      }
      if (reaped) {
        this.notifyStatusChange_();
      }
    },

    resetClient: function(socket) {
      if (this.started) {
        this.step();
      }
      var players = [];
      var included = {};
      for (var i = 0; i < this.clients.length; i++) {
        for (var j = 0; j < this.clients[i].worms.length; j++) {
          var pno = this.clients[i].worms[j];
          if (pno >= 0 && !included[pno]) {
            included[pno] = true;
            players.push([
              pno,
              this.clients[i].wormNames[j],
              this.clients[i].userId,
            ]);
          }
        }
      }
      // Also include active worms temporarily unowned (e.g. within reconnect grace window).
      if (this.state_ && this.state_.p) {
        for (var k = 0; k < this.state_.p.length; k++) {
          var worm = this.state_.p[k];
          if (worm && worm.s != 2 && !included[k]) {
            included[k] = true;
            var parsed = parseOwnerKey(worm.uid);
            players.push([k, worm.n || ('Player ' + (k + 1)), parsed ? parsed.userId : null]);
          }
        }
      }

      socket.emit('load', {
          f: this.frame,
          st: this.gameStartTime_,
          i: this.gameInterval,
          s: {
            base: this.compressGameState(this.level, this.baseGameState_),
            moves: this.moves_,
          },
          p: players,
        });
    },

    loadLevel: function(level) {
      wormy.Game.prototype.loadLevel.call(this, level);
      this.moves_ = [];
      while (this.moves_.length < this.playAt + 1)
        this.moves_.push([]);
      this.ownerRespawnPenalty_ = {};
      for (var i = 0; i < this.clients.length; i++) {
        for (var j = 0; j < this.clients[i].coolDown.length; j++)
          this.clients[i].coolDown[j] = 0;
        this.resetClient(this.clients[i].s);
      }
      this.spawnFood();
      this.start();
      this.notifyStatusChange_();
    },

    // Searches for a run of squares of length at random. Gives up after too
    // failed attempts.
    findRun: function(runLength) {
      for (var i = 0; i < 10; i++) {
        var d = Math.floor(Math.random()*this.moveVectors.length);
        var x = Math.floor(Math.random()*this.state_.l[0].length);
        var y = Math.floor(Math.random()*this.state_.l.length);
        var j = 0;
        var w = this.state_.l[0].length;
        var h = this.state_.l.length;
        for (j = 0; j < runLength; j++) {
          if (this.state_.l[(y + j*this.moveVectors[d][0] + h) % h]
                           [(x + j*this.moveVectors[d][1] + w) % w][1] != 0) break;
        }
        if (j == runLength) {
          return [y, x, 1, d];
        }
      }
      return null;
    },

    createNewWormEvent: function() {
      var assigned = {};
      for (var c = 0; c < this.clients.length; c++) {
        for (var w = 0; w < this.clients[c].worms.length; w++) {
          if (this.clients[c].worms[w] >= 0) {
            assigned[this.clients[c].worms[w]] = true;
          }
        }
      }
      if (this.moves_) {
        for (var m = 0; m < this.moves_.length; m++) {
          var frameMoves = this.moves_[m];
          for (var k = 0; k < frameMoves.length; k++) {
            if (frameMoves[k].t == 'a') {
              assigned[frameMoves[k].p] = true;
            }
          }
        }
      }
      var i;
      for (i = 0; i < maxPlayers; i++) {
        if (assigned[i]) continue;
        if (i >= this.state_.p.length) break;
        if (this.state_.p[i].s == 2 && this.state_.p[i].t.length == 0)
          break;
      }
      if (i >= maxPlayers) {
        console.log('INFO: Cannot create new player, player limit reached.');
        return false;
      }
      var loc = this.findRun(10);
      if (!loc) {
        console.log('WARNING: Failed to find spawn location for player.');
        return false;
      }
      return {
        t: 'a',
        p: i,
        c: 0, // This control property informs the player which worm they get.
        l: loc,
      };
    },

    clientIndex: function(socket) {
      for (var i = 0; i < this.clients.length; i++) {
        if (this.clients[i].s == socket)
          return i;
      }
      return -1;
    },

    deliverControlCommand: function(cmd) {
      for (var i = 0; i < this.clients.length; i++) {
        this.clients[i].s.emit('c', cmd);
      }
    },

    deliverDelayedCommand: function(cmd) {
      if (this.started) {
        this.step();
      }
      // Delayed events happen on this frame.
      var evt = {f:this.frame, d:cmd};
      this.addEvent(evt);
      for (var i = 0; i < this.clients.length; i++) {
        this.clients[i].s.emit('d', evt);
      }
    },

    deliverImmediateCommand: function(socket, evt) {
      if (this.started) {
        this.step();
      }
      if (this.addEvent(evt)) {
        for (var i = 0; i < this.clients.length; i++) {
          if (this.clients[i].s != socket)
            this.clients[i].s.emit('d', evt);
        }
      } else {
        // If the event doesn't get delivered then we have to tell the client
        // they're out of sync.
        console.log('WARNING: Lag or out of sync: sent event for f# ' + evt.f + ' on f# ' + this.frame);
        this.resetClient(socket);
        var idx = this.clientIndex(socket);
        if (idx >= 0) {
          this.emitAssignedControls_(idx);
        }
      }
    },

    updatePlayerList: function() {
      var playerList = [];
      for (var i = 0; i < this.clients.length; i++) {
        if (this.clients[i] && this.clients[i].wormNames) {
          for (var j = 0; j < this.clients[i].wormNames.length; j++) {
            playerList.push(this.clients[i].wormNames[j]);
          }
        }
      }
      if (this.game_) {
        this.game_.update({players: playerList.length});
      }
    },

    onConnection: function(connection) {
      this.addClient(connection);
    },

    addClient: function(c) {
      var self = this;
      var socket = new SocketAdapter(c);
      var addr = this.clients.length;
      var clientEntry = {
        s: socket,
        userId: c.userId !== undefined ? c.userId : null,
        clientId: c.clientId || null,
        alias: c.alias || '',
        ping: null,
        worms: [],
        wormNames: [],
        coolDown: [],
      };
      self.clients.push(clientEntry);
      // Immediately associate any existing snakes owned by this Lobby userId.
      var initialIdx = self.clients.length - 1;
      self.reattachUserWorms_(initialIdx);

      socket.on('load', function() {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        self.reattachUserWorms_(i);
        self.resetClient(socket);
        self.emitAssignedControls_(i);
      });

      socket.on('oos', function(data) {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        console.log(
          'INFO: Resyncing out-of-sync client ' +
            addr +
            ' (' +
            JSON.stringify(data) +
            ' vs server f# ' +
            self.frame +
            ')'
        );
        self.reattachUserWorms_(i);
        self.resetClient(socket);
        self.emitAssignedControls_(i);
      });

      socket.on('reclaim', function(data) {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        self.reattachUserWorms_(i);
        if (Array.isArray(data)) {
          var userId = self.clients[i].userId;
          for (var k = 0; k < data.length; k++) {
            var localIndex = data[k][0];
            var wormIndex = data[k][1];
            var wormName = String(data[k][2] || '').substr(0, maxPlayerNameLength);
            if (
              wormIndex >= 0 &&
              wormIndex < self.state_.p.length &&
              self.state_.p[wormIndex].s != 2
            ) {
              var expectedKey = makeOwnerKey(userId, localIndex);
              var wormUid = self.state_.p[wormIndex].uid;
              if (!wormUid || wormUid === expectedKey) {
                if (!wormUid && expectedKey) {
                  self.state_.p[wormIndex].uid = expectedKey;
                  if (self.baseGameState_.p[wormIndex]) {
                    self.baseGameState_.p[wormIndex].uid = expectedKey;
                  }
                }
                self.assignWormToClient(i, localIndex, wormIndex, wormName);
              }
            }
          }
        }
        self.resetClient(socket);
        self.emitAssignedControls_(i);
      });

      socket.on('start', function(data) {
        var localIndex = data[0];
        var playerName = String(data[1] || '').substr(0, maxPlayerNameLength);
        var i = self.clientIndex(socket);
        if (i < 0) return;
        while (self.clients[i].worms.length <= localIndex)
          self.clients[i].worms.push(-1);
        while (self.clients[i].wormNames.length <= localIndex)
          self.clients[i].wormNames.push('');
        while (self.clients[i].coolDown.length <= localIndex)
          self.clients[i].coolDown.push(0);

        // Client is not allowed to spawn yet.
        if (self.clients[i].coolDown[localIndex] > self.frame)
          return;

        // The client can only control 1 worm per local index.
        if (self.clients[i].worms[localIndex] != -1) {
          console.log('WARNING: Client '+addr+' already controlling '+self.clients[i].worms[localIndex]+' as worm '+localIndex);
          socket.emit('control', [self.clients[i].worms[localIndex], localIndex]);
          return;
        }

        // If this userId already owns a live/recoverable snake for this localIndex, reclaim it!
        var ownerKey = makeOwnerKey(self.clients[i].userId, localIndex);
        var ownerPenalty = ownerKey ? self.ownerRespawnPenalty_[ownerKey] : null;
        var existingWorm = self.findWormByOwner(ownerKey);
        if (existingWorm >= 0) {
          var existingName =
            (self.state_.p[existingWorm] && self.state_.p[existingWorm].n) ||
            playerName;
          self.assignWormToClient(i, localIndex, existingWorm, existingName);
          socket.emit('control', [existingWorm, localIndex]);
          if (
            self.state_.p[existingWorm] &&
            self.state_.p[existingWorm].s == 1 &&
            self.state_.p[existingWorm].t.length == 0 &&
            self.getRespawnCooldownFrames(self.state_.p[existingWorm], self.frame) <= 0
          ) {
            var reviveLoc = self.findRun(10);
            if (reviveLoc) {
              self.deliverDelayedCommand({ t: 'r', p: existingWorm, l: reviveLoc });
            }
          }
          return;
        }

        // Enforce carried-over quick-death respawn cooldown across leave/rejoin.
        if (ownerPenalty && ownerPenalty.rf > self.frame) {
          return;
        }

        // Create addplayer message for current player.
        var evt = self.createNewWormEvent();
        if (evt) {
          evt.n = playerName;
          if (ownerKey) {
            evt.uid = ownerKey;
          }
          if (ownerPenalty && ownerPenalty.qd > 0) {
            evt.qd = ownerPenalty.qd;
            delete self.ownerRespawnPenalty_[ownerKey];
          }
          socket.emit('control', [evt.p, localIndex]);
          self.deliverControlCommand({
            t: 'j',
            p: evt.p,
            n: playerName,
            u: self.clients[i].userId,
          });
          // Deliver message.
          self.deliverDelayedCommand(evt);
          // Save controlled worm.
          self.assignWormToClient(i, localIndex, evt.p, playerName);
          self.updatePlayerList();
          self.notifyStatusChange_();
        } else {
          console.log('WARNING: Could not find location for '+addr+' worm '+localIndex);
        }
      });

      socket.on('d', function(data) {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        if (data.t == 'd') {
          var j = data.p;
          if (j < 0 || j >= self.clients[i].worms.length)
            return;
          data.p = self.clients[i].worms[j];
          if (data.p < 0)
            return;
          var leaveWorm = self.state_.p[data.p];
          var leaveOwnerKey =
            (leaveWorm && leaveWorm.uid) ||
            makeOwnerKey(self.clients[i].userId, j);
          var penalty = self.recordOwnerPenalty_(leaveOwnerKey, leaveWorm, true);
          self.clients[i].coolDown[j] = Math.max(
            self.frame + coolDownFrames,
            penalty.rf || 0
          );
          // Track immediately that they no longer control this worm.
          self.clients[i].worms[j] = -1;
          socket.emit('control', [-1, j]);
          self.deliverControlCommand({
            t: 'q',
            p: data.p,
          });
          self.deliverDelayedCommand(data);
          self.notifyStatusChange_();
          return;
        }
        // Don't allow commands for other players.
        if (data.p === undefined || self.clients[i].worms.indexOf(data.p) == -1) {
          // At this point the client is probably out of sync.
          self.resetClient(socket);
          return;
        }
        if (data.t == 'r') {
          if (!self.state_.p[data.p] ||
              self.state_.p[data.p].s != 1 ||
              self.state_.p[data.p].t.length != 0 ||
              self.getRespawnCooldownFrames(self.state_.p[data.p], self.frame) > 0)
            return;
          data.l = self.findRun(10);
          if (!data.l) return;
        }
        self.deliverDelayedCommand(data);
      });

      socket.on('i', function(evt) {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        // Don't allow commands for other players.
        if (!evt || !evt.d || evt.d.p === undefined || self.clients[i].worms.indexOf(evt.d.p) == -1) {
          // At this point the client is probably out of sync.
          self.resetClient(socket);
          return;
        }
        self.deliverImmediateCommand(socket, evt);
      });

      socket.on('disconnect', function() {
        var i = self.clientIndex(socket);
        if (i < 0) return;
        var removed = self.clients.splice(i, 1)[0];
        var wormlist = removed.worms || [];
        if (removed.userId !== null && removed.userId !== undefined) {
          // Keep the user's snake(s) alive for reconnectGraceFrames so reconnecting
          // with the same Lobby userId automatically resumes control.
          for (var w = 0; w < wormlist.length; w++) {
            if (wormlist[w] >= 0) {
              self.setPlayerIdle(wormlist[w], true);
            }
          }
          console.log(
            'INFO: Client ' +
              addr +
              ' (user ' +
              removed.userId +
              ') disconnected; preserving worms ' +
              wormlist.join() +
              ' for reconnect grace period'
          );
        } else {
          for (var k = 0; k < wormlist.length; k++) {
            if (wormlist[k] >= 0) {
              self.deliverControlCommand({
                t: 'q',
                p: wormlist[k],
              });
              self.deliverDelayedCommand({t: 'd', p: wormlist[k]});
            }
          }
          self.notifyStatusChange_();
          console.log('INFO: Client '+addr+' disconnected, killing worms '+wormlist.join());
        }
      });
    },
  };

  return Server;
}();
