/**
 * Wormy multiplayer worm game.
 *
 * Author: Robert Flack (flackr@gmail.com)
 */

wormy.Client = function() {
  function $(id) {
    return document.getElementById(id);
  }

  var requestAnimFrame =
      window.requestAnimationFrame ||
      window.webkitRequestAnimationFrame ||
      window.mozRequestAnimationFrame ||
      window.oRequestAnimationFrame ||
      window.msRequestAnimationFrame ||
      function(callback) {
        window.setTimeout(callback, 0);
      };

  window.performance = window.performance ||
      {'now': function() { return (new Date()).getTime(); }};

  var DEFAULT_LOBBY_SERVER_URL = 'https://lobby.serializer.ca';
  var SETTINGS_STORAGE_KEY = 'wormy:settings';
  var VALID_VOICE_MODES = ['off', 'listen', 'voice-activity', 'push-to-talk', 'open'];
  var DEFAULT_SETTINGS = {
    gridLines: false,
    visualEffects: true,
    sounds: true,
    voiceMode: 'listen',
    vadMode: 'auto',
    vadThreshold: 0.01,
    voiceMuted: false,
    voiceMasterVolume: 1.0,
    peerAudio: {},
  };

  function loadSettings() {
    var settings = {
      gridLines: DEFAULT_SETTINGS.gridLines,
      visualEffects: DEFAULT_SETTINGS.visualEffects,
      sounds: DEFAULT_SETTINGS.sounds,
      voiceMode: DEFAULT_SETTINGS.voiceMode,
      vadMode: DEFAULT_SETTINGS.vadMode,
      vadThreshold: DEFAULT_SETTINGS.vadThreshold,
      voiceMuted: DEFAULT_SETTINGS.voiceMuted,
      voiceMasterVolume: DEFAULT_SETTINGS.voiceMasterVolume,
      peerAudio: {},
    };
    try {
      if (typeof window.localStorage === 'undefined') return settings;
      var raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return settings;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return settings;
      if (typeof parsed.gridLines === 'boolean') {
        settings.gridLines = parsed.gridLines;
      }
      if (typeof parsed.visualEffects === 'boolean') {
        settings.visualEffects = parsed.visualEffects;
      }
      if (typeof parsed.sounds === 'boolean') {
        settings.sounds = parsed.sounds;
      }
      if (
        typeof parsed.voiceMode === 'string' &&
        VALID_VOICE_MODES.indexOf(parsed.voiceMode) !== -1
      ) {
        settings.voiceMode = parsed.voiceMode;
      }
      if (parsed.vadMode === 'manual' || parsed.vadMode === 'auto') {
        settings.vadMode = parsed.vadMode;
      }
      if (typeof parsed.vadThreshold === 'number' && isFinite(parsed.vadThreshold)) {
        settings.vadThreshold = Math.max(0.005, Math.min(0.2, parsed.vadThreshold));
      }
      if (typeof parsed.voiceMuted === 'boolean') {
        settings.voiceMuted = parsed.voiceMuted;
      }
      if (typeof parsed.voiceMasterVolume === 'number' && isFinite(parsed.voiceMasterVolume)) {
        settings.voiceMasterVolume = Math.max(0, Math.min(2, parsed.voiceMasterVolume));
      }
      if (parsed.peerAudio && typeof parsed.peerAudio === 'object') {
        for (var uid in parsed.peerAudio) {
          if (!Object.prototype.hasOwnProperty.call(parsed.peerAudio, uid)) continue;
          var entry = parsed.peerAudio[uid];
          if (!entry || typeof entry !== 'object') continue;
          var vol =
            typeof entry.volume === 'number' && isFinite(entry.volume)
              ? Math.max(0, Math.min(2, entry.volume))
              : 1.0;
          settings.peerAudio[uid] = {
            volume: vol,
            muted: Boolean(entry.muted),
          };
        }
      }
    } catch (e) {
      // Ignore localStorage / JSON parse errors.
    }
    return settings;
  }

  function saveSettings(settings) {
    try {
      if (typeof window.localStorage === 'undefined') return;
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      // Ignore storage quota or private mode errors.
    }
  }

  function getQueryParam(name) {
    try {
      var params = new URLSearchParams(window.location.search);
      return params.get(name);
    } catch (e) {
      return null;
    }
  }

  function getLobbyServerUrl() {
    var override = getQueryParam('server');
    if (override && /^https?:\/\//i.test(override.trim())) {
      return override.trim().replace(/\/$/, '');
    }
    return DEFAULT_LOBBY_SERVER_URL;
  }

  function getLogLevelFromUrl() {
    var raw = (getQueryParam('log') || '').trim().toLowerCase();
    if (
      raw === 'silent' ||
      raw === 'error' ||
      raw === 'warn' ||
      raw === 'info' ||
      raw === 'debug'
    ) {
      return raw;
    }
    return 'info';
  }

  function getRoomCodeFromUrl() {
    var fromQuery = (getQueryParam('room') || '').trim();
    if (fromQuery) return fromQuery;
    var hash = (window.location.hash || '').replace(/^#/, '').trim();
    if (!hash) return '';
    if (hash.indexOf('room=') === 0) {
      return decodeURIComponent(hash.slice(5)).trim();
    }
    if (hash.indexOf('=') === -1) {
      return decodeURIComponent(hash).trim();
    }
    return '';
  }

  function setRoomCodeInUrl(code) {
    try {
      var url = new URL(window.location.href);
      if (code) {
        url.searchParams.set('room', code);
      } else {
        url.searchParams.delete('room');
      }
      if (url.hash) {
        url.hash = '';
      }
      window.history.replaceState({}, '', url.toString());
    } catch (e) {
      // Ignore history API errors in restricted contexts.
    }
  }

  function parseRoomMetadata(description, fallbackSpeed) {
    var defaultSpeed = fallbackSpeed !== undefined ? fallbackSpeed : 4;
    var meta = {
      speed: defaultSpeed,
      level: 1,
      playing: null,
    };
    if (typeof description !== 'string' || !description.trim()) {
      return meta;
    }
    var trimmed = description.trim();
    if (trimmed.charAt(0) === '{') {
      try {
        var parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') {
          if (typeof parsed.speed === 'number' && isFinite(parsed.speed)) {
            meta.speed = Math.max(0, Math.min(10, parsed.speed));
          }
          if (typeof parsed.level === 'number' && isFinite(parsed.level)) {
            meta.level = Math.max(1, Math.floor(parsed.level));
          }
          if (typeof parsed.playing === 'number' && isFinite(parsed.playing)) {
            meta.playing = Math.max(0, Math.floor(parsed.playing));
          }
          return meta;
        }
      } catch (e) {
        // Fall through to legacy plain-text parsing.
      }
    }
    var match = trimmed.match(/speed\s*[:=]\s*(\d+(?:\.\d+)?)/i);
    if (match) {
      var val = parseFloat(match[1]);
      if (isFinite(val)) {
        meta.speed = Math.max(0, Math.min(10, val));
      }
    }
    var levelMatch = trimmed.match(/level\s*[:=]\s*(\d+)/i);
    if (levelMatch) {
      var lv = parseInt(levelMatch[1], 10);
      if (isFinite(lv) && lv >= 1) {
        meta.level = lv;
      }
    }
    return meta;
  }

  function formatRoomMetadata(meta) {
    return JSON.stringify({
      speed: Math.round(Math.max(0, Math.min(10, meta.speed)) * 10) / 10,
      level: Math.max(1, Math.floor(meta.level || 1)),
      playing: Math.max(0, Math.floor(meta.playing || 0)),
    });
  }

  function parseRoomSpeed(description, fallback) {
    return parseRoomMetadata(description, fallback).speed;
  }

  var lobbyClient = new lobby.LobbyClient({
    serverUrl: getLobbyServerUrl(),
    persistSession: true,
    logLevel: getLogLevelFromUrl(),
  });

  var pageHidden = function() {
    return document.hidden ||
           document.mozHidden ||
           document.msHidden ||
           document.webkitHidden;
  }

  function hexToInt(hex) {
    var hexChars = "123456789abcdef";
    var val = 0;
    for (var i = 0; i < hex.length; i++) {
      val = val * 16 + hexChars.indexOf(hex[i]) + 1;
    }
    return val;
  }

  function hexToRgb(hex) {
    if (hex[0] == '#')
      hex = hex.substr(1);
    if (hex.length == 3)
      hex = hex[0]+hex[0]+hex[1]+hex[1]+hex[2]+hex[2];
    var rgb=[0,0,0];
    for (var i=0; i < 3; i++) {
      rgb[i] = hexToInt(hex.substr(i*2, 2));
    }
    return rgb;
  }

  var drawStyle = ['#000', // Background colour.
                   '#800', // Wall colour.
                   '#760', // Food colour.
                   // Player colours.
                   '#f08018', '#f00', '#0f0', '#55f',
                   '#f0f', '#c8a020', '#aaa', '#f8f',
                   '#080', '#80a', '#fb6', '#88f',
                   '#a06', '#0ee', '#9a4', '#22f'];
  // Powerup food colours: 0=plain, 1=speed(yellow), 2=burrow(red), 3=reverse(green), 4=freeze(blue)
  var foodDrawStyle = ['#f0f', '#ff0', '#f00', '#0f0', '#55f'];
  var spriteSize = 32;
  var spriteColour = '#ff1de0';

  // Controls are keyCode values for Up, Right, Down, Left, Join, Quit, Power...
  var controls = [[38, 39, 40, 37, 13, 8, 16, 17, 96],
                  [87, 68, 83, 65, 69, 81, 90, 67],
                  [73, 76, 75, 74, 79, 85, 78, 190]];

  function merge(a, b) {
    var r = {};
    for (var i in a)
      r[i] = a[i];
    for (var i in b)
      r[i] = b[i];
    return r;
  }

  var Client = function() {
    wormy.Game.apply(this);

    this.oos = true;
    this.dialog = null;
    this.socket = undefined;
    this.connection_ = null;
    this.activeRoom_ = null;
    this.activeState_ = null;
    this.hostTransport_ = null;
    this.roomUnsubs_ = [];
    this.gameListTimer_ = null;
    this.copyResetTimer_ = null;
    this.canvas = document.getElementById('gameCanvas');
    this.lastOosTime_ = 0;
    this.hiddenAt_ = 0;
    this.wasReconnecting_ = false;
    this.lastPublishedDescription_ = null;
    this.wormPlayers_ = {};
    this.settings_ = loadSettings();
    this.soundEngine_ = new wormy.SoundEngine({ enabled: this.settings_.sounds });
    this.fx_ = new wormy.VisualEffects();
    this.bgCanvas_ = null;
    this.bgKey_ = null;
    this.blinkCache_ = {};
    this.prevWormAudioState_ = null;
    this.voiceReceiveOnly_ = false;
    this.voiceConnectSeq_ = 0;
    this.voiceAudioUnlocked_ = false;
    this.voicePeersByUserId_ = {};
    this.appliedPeerAudioClientIds_ = {};
    this.voicePopoverUid_ = null;
    this.voicePopoverName_ = '';
    this.lobbySettingsOnly_ = false;
    this.flags = {
      retro: false,
    };
    this.stepping_ = false;
    this.localPlayers_ = [];
    for (var i = 0; i < controls.length; i++)
      this.localPlayers_.push({
        w: -1,
        turnQueue: [],
        sentHeadRow: -1,
        sentHeadCol: -1,
        sentHeadLayer: -1,
        sentDir: -1,
      });
    this.panel = $('gameinfo');
    this.phones_ = new wormy.Phones(this);

    this.initialize();
    this.layout();
    this.loadLevel(1);
    this.showDialog($('lobby'));

    window.addEventListener('resize', bind(this, this.layout));
    window.addEventListener('blur', bind(this, this.handleWindowBlur_));
    document.addEventListener('keydown', bind(this, this.handleKeyDown_));
    document.addEventListener('keyup', bind(this, this.handleKeyUp_));
    document.addEventListener('pointerdown', bind(this, this.handleAudioUnlock_));
    var dpad = $('dpad');
    var dpadButtons = [
        dpad.querySelector('.up'),
        dpad.querySelector('.right'),
        dpad.querySelector('.down'),
        dpad.querySelector('.left'),
        $('dpad-overlay').querySelector('.power')
    ];

    document.body.addEventListener('touchstart', bind(this, this.handleTouchStart_));
    for (var i = 0; i < dpadButtons.length; i++) {
      dpadButtons[i].addEventListener('touchstart', bind(this, this.handleTouchStartButton_, dpadButtons[i], i));
      dpadButtons[i].addEventListener('touchend', bind(this, this.handleTouchEndButton_, dpadButtons[i], i));
    }
    document.addEventListener('visibilitychange', bind(this, this.handleBackground_));
    document.addEventListener('webkitvisibilitychange', bind(this, this.handleBackground_));
    document.addEventListener('mozvisibilitychange', bind(this, this.handleBackground_));
    document.addEventListener('msvisibilitychange', bind(this, this.handleBackground_));
//    document.addEventListener('click', bind(this, this.handleClick_));
  }

  Client.prototype = merge(wormy.Game.prototype, {
    initialize: function() {
      var s = new Image();
      var self = this;
      s.crossOrigin = '';
      s.src = 'gfx/wormy.png';
      s.onload = function() {
        var players = drawStyle.length - 3;
        var spriteSheet = document.createElement('canvas');
        spriteSheet.width = s.width;
        spriteSheet.height = spriteSize * (players + 2);
        var ctx = spriteSheet.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(s, 0, 0, s.width, s.height);
        for (var i = 0; i < players; i++) {
          var data = ctx.getImageData(0, spriteSize, s.width, spriteSize);
          self.colourizeImageData(data, hexToRgb(spriteColour),
                                        hexToRgb(drawStyle[i + 3]));
          ctx.putImageData(data, 0, (i + 2) * spriteSize);
        }
        // Keep powerup food pellets (column 5, rows 2..5) in their canonical
        // powerup colours (e.g. bright yellow for Speed even though player 0 is orange).
        for (var pIdx = 1; pIdx < foodDrawStyle.length; pIdx++) {
          var foodData = ctx.getImageData(5 * spriteSize, spriteSize, spriteSize, spriteSize);
          self.colourizeImageData(foodData, hexToRgb(spriteColour),
                                            hexToRgb(foodDrawStyle[pIdx]));
          ctx.putImageData(foodData, 5 * spriteSize, (pIdx + 1) * spriteSize);
        }
        // The spriteSheet is now structured as follows:
        //  - row 0 has the common sprites: 0:background, 1:wall, 2:food
        //  - for each player i, row i+2 has sprites in that player color:
        //    - 0:tail, 1:body, 2:corner, 3:head, 4:dead-head, 5:food, 6:closed-eye head, 7:half-open-eye head
        self.spriteSheet = spriteSheet;
        if (self.fx_) {
          self.fx_.setGroundTexture(spriteSheet);
        }
        if (self.state_) {
          self.canvasState = null;
          self.requestDraw();
        }
      };

      var storage = (window.chrome && chrome.storage && chrome.storage.local) ||
          window.localStorage;
      if (typeof(Storage)!=="undefined" && storage) {
        for (var i = 0; i < this.localPlayers_.length; i++) {
          var name = 'name' + i;
          var el = $(name);
          if (el) {
            if (storage[name])
              el.value = storage[name];
            el.onchange = function() {
              storage[this.id] = this.value;
            }
          }
        }
      }

      $('create-game').addEventListener('click', this.createGame.bind(this));
      if ($('game-speed') && $('game-speed-value')) {
        $('game-speed-value').textContent = $('game-speed').value;
        $('game-speed').addEventListener('input', function() {
          $('game-speed-value').textContent = this.value;
        });
      }
      if ($('login-redirect-btn')) {
        $('login-redirect-btn').addEventListener('click', this.startRedirectAuth_.bind(this));
      }
      if ($('logout-btn')) {
        $('logout-btn').addEventListener('click', this.logout_.bind(this));
      }
      if ($('refresh-games')) {
        $('refresh-games').addEventListener('click', this.updateGameList.bind(this));
      }
      if ($('join-code-form')) {
        $('join-code-form').addEventListener('submit', function(e) {
          e.preventDefault();
          var input = $('join-code-input');
          var code = input ? input.value.trim() : '';
          if (!code) return;
          if (input) input.value = '';
          self.connectGameByCode(code);
        });
      }
      if ($('copy-invite-btn')) {
        $('copy-invite-btn').addEventListener('click', this.copyInviteLink_.bind(this));
      }
      if ($('leave-game-btn')) {
        $('leave-game-btn').addEventListener('click', this.disconnect.bind(this));
      }
      if ($('reconnecting-badge')) {
        $('reconnecting-badge').addEventListener('click', function() {
          if (self.activeRoom_ && self.activeRoom_.connectionStatus === 'disconnected') {
            self.activeRoom_.reconnect();
          }
        });
      }
      if ($('room-status-bar')) {
        $('room-status-bar').addEventListener('touchstart', function(e) {
          e.stopPropagation();
        });
      }

      this.initializeDialog($('lobby'));
      this.initializeSettings_();
      this.initializeLobby();
    },

    initializeSettings_: function() {
      var self = this;
      var gridEl = $('setting-grid-lines');
      var fxEl = $('setting-visual-effects');
      var soundsEl = $('setting-sounds');
      var voiceModeEl = $('setting-voice-mode');
      var vadModeEl = $('setting-vad-mode');
      var vadEl = $('setting-vad-threshold');

      if (gridEl) {
        gridEl.checked = Boolean(this.settings_.gridLines);
        gridEl.addEventListener('change', function() {
          self.settings_.gridLines = Boolean(gridEl.checked);
          saveSettings(self.settings_);
          self.canvasState = null;
          self.requestDraw();
        });
      }

      if (fxEl) {
        fxEl.checked = Boolean(this.settings_.visualEffects);
        fxEl.addEventListener('change', function() {
          self.settings_.visualEffects = Boolean(fxEl.checked);
          saveSettings(self.settings_);
          if (!self.settings_.visualEffects && self.fx_) {
            self.fx_.clearExtraEffects();
          }
          self.canvasState = null;
          self.requestDraw();
        });
      }

      if (soundsEl) {
        soundsEl.checked = Boolean(this.settings_.sounds);
        soundsEl.addEventListener('change', function() {
          self.settings_.sounds = Boolean(soundsEl.checked);
          saveSettings(self.settings_);
          self.soundEngine_.setEnabled(self.settings_.sounds);
        });
      }

      if (voiceModeEl) {
        voiceModeEl.value = this.settings_.voiceMode;
        voiceModeEl.addEventListener('change', function() {
          var mode = voiceModeEl.value;
          if (VALID_VOICE_MODES.indexOf(mode) === -1) mode = 'off';
          self.settings_.voiceMode = mode;
          saveSettings(self.settings_);
          self.updateSettingsUi_();
          void self.applyVoiceSettings_();
        });
      }

      if (vadModeEl) {
        vadModeEl.value = this.settings_.vadMode;
        vadModeEl.addEventListener('change', function() {
          var vadMode = vadModeEl.value === 'manual' ? 'manual' : 'auto';
          self.settings_.vadMode = vadMode;
          saveSettings(self.settings_);
          self.updateVadDisplay_();
          if (
            self.activeRoom_ &&
            self.activeRoom_.voice &&
            self.activeRoom_.voice.connected &&
            !self.voiceReceiveOnly_
          ) {
            self.activeRoom_.voice.setVadConfig({
              mode: vadMode,
              threshold: self.settings_.vadThreshold,
            });
          }
        });
      }

      if (vadEl) {
        vadEl.value = String(this.settings_.vadThreshold);
        vadEl.addEventListener('input', function() {
          var val = parseFloat(vadEl.value);
          if (!isFinite(val)) val = DEFAULT_SETTINGS.vadThreshold;
          val = Math.max(0.005, Math.min(0.2, val));
          self.settings_.vadMode = 'manual';
          self.settings_.vadThreshold = val;
          saveSettings(self.settings_);
          self.updateVadDisplay_();
          if (
            self.activeRoom_ &&
            self.activeRoom_.voice &&
            self.activeRoom_.voice.connected &&
            !self.voiceReceiveOnly_
          ) {
            self.activeRoom_.voice.setVadConfig({
              mode: 'manual',
              threshold: val,
            });
          }
        });
      }

      if ($('settings-btn')) {
        $('settings-btn').addEventListener('click', function(e) {
          e.stopPropagation();
          if (self.dialog === $('lobby')) {
            self.hideDialog();
          } else {
            self.openSettingsDialog_();
          }
        });
      }

      if ($('close-settings-btn')) {
        $('close-settings-btn').addEventListener('click', function(e) {
          e.stopPropagation();
          self.hideDialog();
        });
      }

      if ($('voice-mute-btn')) {
        $('voice-mute-btn').addEventListener('click', function(e) {
          e.stopPropagation();
          var room = self.activeRoom_;
          if (!room || !room.voice || !room.voice.connected || self.voiceReceiveOnly_) {
            return;
          }
          var nextMuted = !room.voice.muted;
          self.settings_.voiceMuted = nextMuted;
          saveSettings(self.settings_);
          room.voice.setMuted(nextMuted);
          self.updateVoiceUi_();
        });
      }

      var pttBtn = $('voice-ptt-btn');
      if (pttBtn) {
        var pressPtt = function(e) {
          e.preventDefault();
          e.stopPropagation();
          self.setPushToTalkActive_(true);
        };
        var releasePtt = function(e) {
          if (e) e.stopPropagation();
          self.setPushToTalkActive_(false);
        };
        pttBtn.addEventListener('pointerdown', pressPtt);
        pttBtn.addEventListener('pointerup', releasePtt);
        pttBtn.addEventListener('pointerleave', releasePtt);
        pttBtn.addEventListener('pointercancel', releasePtt);
      }

      this.initializeVoicePopover_();
      this.updateSettingsUi_();
    },

    initializeVoicePopover_: function() {
      var self = this;
      var playersEl = $('players');
      if (playersEl) {
        playersEl.addEventListener('touchstart', function(e) {
          if (e.target && e.target.closest && e.target.closest('.voice-indicator')) {
            e.stopPropagation();
          }
        });
        playersEl.addEventListener('click', function(e) {
          var btn = e.target && e.target.closest ? e.target.closest('.voice-indicator') : null;
          if (!btn) return;
          e.stopPropagation();
          var row = btn.closest('.player');
          if (!row) return;
          var uid = row.getAttribute('data-user-id');
          if (!uid) return;
          var nameEl = row.getElementsByClassName('name')[0];
          var name = nameEl ? nameEl.textContent : 'Player';
          if (self.voicePopoverUid_ === uid) {
            self.hideVoiceVolumePopover_();
          } else {
            self.openVoiceVolumePopover_(btn, uid, name);
          }
        });
      }

      var popover = $('voice-volume-popover');
      if (popover) {
        popover.addEventListener('click', function(e) {
          e.stopPropagation();
        });
        popover.addEventListener('touchstart', function(e) {
          e.stopPropagation();
        });
      }

      document.addEventListener('click', function() {
        if (self.voicePopoverUid_ !== null) {
          self.hideVoiceVolumePopover_();
        }
      });

      var volInput = $('voice-popover-volume');
      if (volInput) {
        volInput.addEventListener('input', function() {
          var uid = self.voicePopoverUid_;
          if (!uid) return;
          var val = parseFloat(volInput.value);
          if (!isFinite(val)) val = 1.0;
          val = Math.max(0, Math.min(2, val));
          var room = self.activeRoom_;
          var isLocal = Boolean(room && String(room.userId) === uid);
          if (isLocal) {
            self.settings_.voiceMasterVolume = val;
            saveSettings(self.settings_);
            if (room && room.voice && room.voice.connected) {
              room.voice.setMasterVolume(val);
            }
          } else {
            self.setPeerAudioByUserId_(uid, { volume: val, muted: val === 0 });
          }
          self.refreshVoiceVolumePopover_();
          self.updateVoiceIndicators_();
        });
      }

      var muteBtn = $('voice-popover-mute-btn');
      if (muteBtn) {
        muteBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          var uid = self.voicePopoverUid_;
          if (!uid) return;
          var room = self.activeRoom_;
          var isLocal = Boolean(room && String(room.userId) === uid);
          if (isLocal) {
            if (room && room.voice && room.voice.connected && !self.voiceReceiveOnly_) {
              var nextMuted = !room.voice.muted;
              self.settings_.voiceMuted = nextMuted;
              saveSettings(self.settings_);
              room.voice.setMuted(nextMuted);
              self.updateVoiceUi_();
            }
          } else {
            var current = self.getEffectivePeerAudio_(uid);
            var nextPeerMuted = !current.muted;
            var nextVol = !nextPeerMuted && current.volume <= 0 ? 1.0 : current.volume;
            self.setPeerAudioByUserId_(uid, { volume: nextVol, muted: nextPeerMuted });
          }
          self.refreshVoiceVolumePopover_();
          self.updateVoiceIndicators_();
        });
      }

      var settingsBtn = $('voice-popover-settings-btn');
      if (settingsBtn) {
        settingsBtn.addEventListener('click', function(e) {
          e.stopPropagation();
          self.hideVoiceVolumePopover_();
          self.openSettingsDialog_();
        });
      }
    },

    getPeerClientIdsByUserId_: function(uid) {
      var ids = [];
      var seen = {};
      var peer = this.voicePeersByUserId_[uid];
      if (peer && Array.isArray(peer.clientIds)) {
        for (var i = 0; i < peer.clientIds.length; i++) {
          if (!seen[peer.clientIds[i]]) {
            seen[peer.clientIds[i]] = true;
            ids.push(peer.clientIds[i]);
          }
        }
      }
      var room = this.activeRoom_;
      if (room && typeof room.getPeers === 'function') {
        var roomPeers = room.getPeers();
        for (var j = 0; j < roomPeers.length; j++) {
          if (String(roomPeers[j].userId) === uid && !seen[roomPeers[j].clientId]) {
            seen[roomPeers[j].clientId] = true;
            ids.push(roomPeers[j].clientId);
          }
        }
      }
      return ids;
    },

    getEffectivePeerAudio_: function(uid) {
      var saved = this.settings_.peerAudio[uid];
      var peer = this.voicePeersByUserId_[uid];
      var volume =
        peer && typeof peer.volume === 'number'
          ? peer.volume
          : saved && typeof saved.volume === 'number'
          ? saved.volume
          : 1.0;
      var muted =
        peer && typeof peer.localMuted === 'boolean'
          ? peer.localMuted
          : Boolean(saved && saved.muted);
      return { volume: volume, muted: muted };
    },

    setPeerAudioByUserId_: function(uid, patch) {
      var current = this.getEffectivePeerAudio_(uid);
      var next = {
        volume:
          patch.volume !== undefined
            ? Math.max(0, Math.min(2, patch.volume))
            : current.volume,
        muted: patch.muted !== undefined ? Boolean(patch.muted) : current.muted,
      };
      this.settings_.peerAudio[uid] = next;
      saveSettings(this.settings_);
      if (this.voicePeersByUserId_[uid]) {
        this.voicePeersByUserId_[uid].volume = next.volume;
        this.voicePeersByUserId_[uid].localMuted = next.muted;
      }
      var room = this.activeRoom_;
      if (room && room.voice && typeof room.voice.setPeerAudio === 'function') {
        var clientIds = this.getPeerClientIdsByUserId_(uid);
        for (var i = 0; i < clientIds.length; i++) {
          room.voice.setPeerAudio(clientIds[i], {
            volume: next.volume,
            muted: next.muted,
          });
          this.appliedPeerAudioClientIds_[clientIds[i]] = true;
        }
      }
    },

    applyAllSavedPeerAudio_: function() {
      var room = this.activeRoom_;
      if (!room || !room.voice || typeof room.voice.setPeerAudio !== 'function') return;
      for (var uid in this.voicePeersByUserId_) {
        if (!Object.prototype.hasOwnProperty.call(this.voicePeersByUserId_, uid)) continue;
        var saved = this.settings_.peerAudio[uid];
        if (!saved) continue;
        var cids = this.voicePeersByUserId_[uid].clientIds || [];
        for (var i = 0; i < cids.length; i++) {
          room.voice.setPeerAudio(cids[i], {
            volume: saved.volume,
            muted: saved.muted,
          });
          this.appliedPeerAudioClientIds_[cids[i]] = true;
        }
      }
    },

    openVoiceVolumePopover_: function(anchorEl, uid, name) {
      var popover = $('voice-volume-popover');
      if (!popover) return;
      this.voicePopoverUid_ = uid;
      this.voicePopoverName_ = name || 'Player';
      this.refreshVoiceVolumePopover_();
      popover.removeAttribute('hidden');

      var rect = anchorEl.getBoundingClientRect();
      var popRect = popover.getBoundingClientRect();
      var left = Math.max(
        8,
        Math.min(window.innerWidth - popRect.width - 8, rect.left)
      );
      var bottom = window.innerHeight - rect.top + 6;
      if (rect.top - popRect.height - 6 < 8) {
        popover.style.bottom = '';
        popover.style.top = Math.min(window.innerHeight - popRect.height - 8, rect.bottom + 6) + 'px';
      } else {
        popover.style.top = '';
        popover.style.bottom = bottom + 'px';
      }
      popover.style.left = left + 'px';
    },

    refreshVoiceVolumePopover_: function() {
      var popover = $('voice-volume-popover');
      if (!popover || !this.voicePopoverUid_) return;
      var uid = this.voicePopoverUid_;
      var room = this.activeRoom_;
      var voice = room && room.voice ? room.voice : null;
      var isLocal = Boolean(room && String(room.userId) === uid);

      var nameEl = $('voice-popover-name');
      var statusEl = $('voice-popover-status');
      var labelEl = $('voice-popover-slider-label');
      var volInput = $('voice-popover-volume');
      var volVal = $('voice-popover-volume-value');
      var muteBtn = $('voice-popover-mute-btn');
      var settingsBtn = $('voice-popover-settings-btn');

      if (nameEl) {
        nameEl.textContent = this.voicePopoverName_;
      }

      if (isLocal) {
        var connected = Boolean(voice && voice.connected);
        if (labelEl) labelEl.textContent = 'Voice vol:';
        var masterVol = connected ? voice.masterVolume : this.settings_.voiceMasterVolume;
        if (volInput && document.activeElement !== volInput) {
          volInput.value = String(masterVol);
        }
        if (volVal) volVal.textContent = Math.round(masterVol * 100) + '%';
        if (statusEl) {
          if (!connected) statusEl.textContent = 'Voice off';
          else if (this.voiceReceiveOnly_) statusEl.textContent = 'Listen only';
          else if (voice.muted) statusEl.textContent = 'Mic muted';
          else if (voice.isSpeaking) statusEl.textContent = 'Speaking';
          else statusEl.textContent = 'Connected';
        }
        if (muteBtn) {
          if (connected && !this.voiceReceiveOnly_) {
            muteBtn.removeAttribute('hidden');
            muteBtn.textContent = voice.muted ? 'Unmute mic' : 'Mute mic';
            if (voice.muted) muteBtn.classList.add('voice-muted');
            else muteBtn.classList.remove('voice-muted');
          } else {
            muteBtn.setAttribute('hidden', true);
          }
        }
        if (settingsBtn) {
          settingsBtn.removeAttribute('hidden');
        }
      } else {
        var peer = this.voicePeersByUserId_[uid];
        var eff = this.getEffectivePeerAudio_(uid);
        if (labelEl) labelEl.textContent = 'Volume:';
        if (volInput && document.activeElement !== volInput) {
          volInput.value = String(eff.volume);
        }
        if (volVal) volVal.textContent = Math.round(eff.volume * 100) + '%';
        if (statusEl) {
          if (!peer || !peer.voiceJoined) statusEl.textContent = 'Voice off';
          else if (eff.muted || eff.volume <= 0) statusEl.textContent = 'Muted by you';
          else if (peer.speaking) statusEl.textContent = 'Speaking';
          else if (peer.remoteMuted) statusEl.textContent = 'Muted';
          else statusEl.textContent = 'In voice';
        }
        if (muteBtn) {
          muteBtn.removeAttribute('hidden');
          var isMuted = eff.muted || eff.volume <= 0;
          muteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
          if (isMuted) muteBtn.classList.add('voice-muted');
          else muteBtn.classList.remove('voice-muted');
        }
        if (settingsBtn) {
          if (!voice || !voice.connected) {
            settingsBtn.removeAttribute('hidden');
          } else {
            settingsBtn.setAttribute('hidden', true);
          }
        }
      }
    },

    hideVoiceVolumePopover_: function() {
      this.voicePopoverUid_ = null;
      this.voicePopoverName_ = '';
      var popover = $('voice-volume-popover');
      if (popover) {
        popover.setAttribute('hidden', true);
      }
    },

    updateVadDisplay_: function(liveThreshold) {
      var isAuto = this.settings_.vadMode === 'auto';
      var vadModeEl = $('setting-vad-mode');
      if (vadModeEl) {
        vadModeEl.value = isAuto ? 'auto' : 'manual';
      }
      var vadEl = $('setting-vad-threshold');
      if (vadEl) {
        vadEl.disabled = isAuto;
      }
      var voice = this.activeRoom_ && this.activeRoom_.voice;
      var autoThreshold =
        typeof liveThreshold === 'number' && isFinite(liveThreshold)
          ? liveThreshold
          : voice &&
              typeof voice.effectiveVadThreshold === 'number' &&
              isFinite(voice.effectiveVadThreshold)
            ? voice.effectiveVadThreshold
            : null;
      var displayedVal =
        isAuto && autoThreshold !== null
          ? autoThreshold
          : this.settings_.vadThreshold;
      var valEl = $('setting-vad-threshold-value');
      if (valEl) {
        if (isAuto) {
          valEl.textContent =
            autoThreshold !== null ? 'Auto · ' + autoThreshold.toFixed(3) : 'Auto';
        } else {
          valEl.textContent = this.settings_.vadThreshold.toFixed(3);
        }
      }
      var marker = $('voice-threshold-marker');
      if (marker) {
        var pct = Math.min(100, Math.max(0, (displayedVal / 0.25) * 100));
        marker.style.left = pct + '%';
      }
    },

    updateSettingsUi_: function() {
      var vadRow = $('setting-vad-row');
      if (vadRow) {
        if (this.settings_.voiceMode === 'voice-activity') {
          vadRow.removeAttribute('hidden');
        } else {
          vadRow.setAttribute('hidden', true);
        }
      }
      this.updateVadDisplay_();
      this.updateVoiceUi_();
    },

    setVoiceStatusMessage_: function(message, isError) {
      var el = $('voice-status-message');
      if (!el) return;
      el.textContent = message || '';
      if (isError) {
        el.classList.add('error');
      } else {
        el.classList.remove('error');
      }
    },

    updateVoiceMeter_: function(rms, speaking, effectiveThreshold) {
      if (
        this.settings_.vadMode === 'auto' &&
        typeof effectiveThreshold === 'number' &&
        isFinite(effectiveThreshold)
      ) {
        this.updateVadDisplay_(effectiveThreshold);
      }
      var fill = $('voice-level-fill');
      var label = $('voice-speaking-label');
      if (fill) {
        var pct = Math.min(100, Math.max(0, Math.round((rms / 0.25) * 100)));
        fill.style.width = pct + '%';
        if (speaking) {
          fill.classList.add('speaking');
        } else {
          fill.classList.remove('speaking');
        }
      }
      if (label) {
        if (speaking) {
          label.textContent = 'Transmitting';
          label.classList.add('speaking');
        } else if (
          this.activeRoom_ &&
          this.activeRoom_.voice &&
          this.activeRoom_.voice.connected &&
          !this.voiceReceiveOnly_
        ) {
          label.textContent = this.activeRoom_.voice.muted ? 'Muted' : 'Silent';
          label.classList.remove('speaking');
        } else {
          label.textContent = '';
          label.classList.remove('speaking');
        }
      }
    },

    updateVoiceUi_: function() {
      var room = this.activeRoom_;
      var voice = room && room.voice ? room.voice : null;
      var connected = Boolean(voice && voice.connected);
      var mode = this.settings_.voiceMode;

      var muteBtn = $('voice-mute-btn');
      if (muteBtn) {
        if (connected && !this.voiceReceiveOnly_) {
          muteBtn.removeAttribute('hidden');
          var muteLabel = voice.muted ? 'Unmute microphone' : 'Mute microphone';
          muteBtn.title = muteLabel;
          muteBtn.setAttribute('aria-label', muteLabel);
          if (voice.muted) {
            muteBtn.classList.add('voice-muted');
          } else {
            muteBtn.classList.remove('voice-muted');
          }
        } else {
          muteBtn.setAttribute('hidden', true);
          muteBtn.classList.remove('voice-muted');
        }
      }

      var pttBtn = $('voice-ptt-btn');
      if (pttBtn) {
        if (connected && !this.voiceReceiveOnly_ && voice.mode === 'push-to-talk') {
          pttBtn.removeAttribute('hidden');
          if (voice.pushToTalkActive) {
            pttBtn.classList.add('voice-active-ptt');
          } else {
            pttBtn.classList.remove('voice-active-ptt');
          }
        } else {
          pttBtn.setAttribute('hidden', true);
          pttBtn.classList.remove('voice-active-ptt');
        }
      }

      var statusEl = $('voice-status-message');
      if (statusEl && !statusEl.classList.contains('error')) {
        if (mode === 'off') {
          this.setVoiceStatusMessage_('', false);
        } else if (!room) {
          this.setVoiceStatusMessage_(
            'Voice chat will connect automatically when you join a room.',
            false
          );
        } else if (!connected) {
          this.setVoiceStatusMessage_('Connecting voice...', false);
        } else if (this.voiceReceiveOnly_) {
          this.setVoiceStatusMessage_('Connected (listen only).', false);
        } else if (voice.muted) {
          this.setVoiceStatusMessage_('Connected (microphone muted).', false);
        } else if (mode === 'push-to-talk') {
          this.setVoiceStatusMessage_(
            'Connected — hold Space or the Talk button to transmit.',
            false
          );
        } else if (mode === 'open') {
          this.setVoiceStatusMessage_('Connected (open microphone).', false);
        } else {
          this.setVoiceStatusMessage_('Connected (voice activation).', false);
        }
      }
    },

    setPushToTalkActive_: function(active) {
      var room = this.activeRoom_;
      if (
        !room ||
        !room.voice ||
        !room.voice.connected ||
        this.voiceReceiveOnly_ ||
        room.voice.mode !== 'push-to-talk'
      ) {
        return;
      }
      room.voice.setPushToTalkActive(Boolean(active));
      this.updateVoiceUi_();
    },

    applyVoiceSettings_: async function() {
      var seq = ++this.voiceConnectSeq_;
      var room = this.activeRoom_;
      var mode = this.settings_.voiceMode;
      this.setVoiceStatusMessage_('', false);

      if (!room || !room.voice) {
        this.updateVoiceMeter_(0, false);
        this.updateVoiceUi_();
        return;
      }

      if (mode === 'off') {
        if (room.voice.connected) {
          room.voice.disconnect();
        }
        this.voiceReceiveOnly_ = false;
        this.updateVoiceMeter_(0, false);
        this.updateVoiceUi_();
        this.updateVoiceIndicators_();
        return;
      }

      var wantReceiveOnly = mode === 'listen';
      if (room.voice.connected) {
        if (this.voiceReceiveOnly_ === wantReceiveOnly) {
          if (!wantReceiveOnly) {
            room.voice.setMode(mode);
            room.voice.setMuted(Boolean(this.settings_.voiceMuted));
            room.voice.setVadConfig({
              mode: this.settings_.vadMode,
              threshold: this.settings_.vadThreshold,
            });
          }
          this.updateVadDisplay_();
          this.updateVoiceUi_();
          this.updateVoiceIndicators_();
          return;
        }
        room.voice.disconnect();
        this.voiceReceiveOnly_ = false;
      }

      this.updateVoiceUi_();
      try {
        if (wantReceiveOnly) {
          await room.voice.connect({
            receiveOnly: true,
            masterVolume: this.settings_.voiceMasterVolume,
          });
        } else {
          await room.voice.connect({
            mode: mode,
            muted: Boolean(this.settings_.voiceMuted),
            masterVolume: this.settings_.voiceMasterVolume,
            vadMode: this.settings_.vadMode,
            vadThreshold: this.settings_.vadThreshold,
            vadHoldMs: 300,
          });
        }
        if (seq !== this.voiceConnectSeq_ || this.activeRoom_ !== room) {
          return;
        }
        this.voiceReceiveOnly_ = wantReceiveOnly;
        this.voiceAudioUnlocked_ = false;
        this.applyAllSavedPeerAudio_();
        this.setVoiceStatusMessage_('', false);
        this.updateVadDisplay_();
        this.updateVoiceUi_();
        this.updateVoiceIndicators_();
        this.refreshVoiceVolumePopover_();
      } catch (err) {
        if (seq !== this.voiceConnectSeq_) return;
        this.voiceReceiveOnly_ = false;
        this.updateVoiceMeter_(0, false);
        this.setVoiceStatusMessage_(
          'Voice error: ' + (err && err.message ? err.message : String(err)),
          true
        );
        this.updateVoiceUi_();
      }
    },

    handleVoiceParticipants_: function(peers) {
      var byUid = {};
      var room = this.activeRoom_;
      if (Array.isArray(peers)) {
        for (var i = 0; i < peers.length; i++) {
          var p = peers[i];
          if (p && p.userId !== undefined && p.userId !== null) {
            var key = String(p.userId);
            if (
              p.clientId &&
              this.settings_.peerAudio[key] &&
              !this.appliedPeerAudioClientIds_[p.clientId] &&
              room &&
              room.voice &&
              typeof room.voice.setPeerAudio === 'function'
            ) {
              var saved = this.settings_.peerAudio[key];
              this.appliedPeerAudioClientIds_[p.clientId] = true;
              room.voice.setPeerAudio(p.clientId, {
                volume: saved.volume,
                muted: saved.muted,
              });
            }
            var existing = byUid[key];
            if (!existing) {
              byUid[key] = {
                voiceJoined: Boolean(p.voiceJoined),
                speaking: Boolean(p.speaking),
                remoteMuted: Boolean(p.remoteMuted),
                localMuted: Boolean(p.muted),
                volume: typeof p.volume === 'number' ? p.volume : 1.0,
                clientIds: p.clientId ? [p.clientId] : [],
              };
            } else {
              if (p.clientId && existing.clientIds.indexOf(p.clientId) === -1) {
                existing.clientIds.push(p.clientId);
              }
              if (p.voiceJoined) existing.voiceJoined = true;
              if (p.speaking) existing.speaking = true;
              if (p.voiceJoined && !p.remoteMuted) existing.remoteMuted = false;
              if (typeof p.volume === 'number') existing.volume = p.volume;
              existing.localMuted = Boolean(p.muted);
            }
          }
        }
      }
      this.voicePeersByUserId_ = byUid;
      this.updateVoiceIndicators_();
      this.refreshVoiceVolumePopover_();
    },

    updateVoiceIndicators_: function() {
      var playersEl = $('players');
      if (!playersEl) return;
      var room = this.activeRoom_;
      var voice = room && room.voice ? room.voice : null;
      var localUid = room ? String(room.userId) : null;
      var rows = playersEl.getElementsByClassName('player');
      for (var i = 0; i < rows.length; i++) {
        var indicator = rows[i].getElementsByClassName('voice-indicator')[0];
        if (!indicator) continue;
        var uid = rows[i].getAttribute('data-user-id');
        var stateClass = 'off';
        var title = 'Voice off — click for voice controls';
        if (uid && localUid && uid === localUid) {
          if (!voice || !voice.connected) {
            stateClass = 'off';
            title = 'Voice off — click for voice controls';
          } else if (voice.isSpeaking) {
            stateClass = 'speaking';
            title = 'Speaking — click for voice controls';
          } else if (voice.muted || this.voiceReceiveOnly_) {
            stateClass = 'muted';
            title = voice.muted
              ? 'Mic muted — click for voice controls'
              : 'Listen only — click for voice controls';
          } else {
            stateClass = 'joined';
            title = 'In voice — click for voice controls';
          }
        } else if (uid) {
          var peer = this.voicePeersByUserId_[uid];
          var eff = this.getEffectivePeerAudio_(uid);
          if (!peer || !peer.voiceJoined) {
            stateClass = 'off';
            title = 'Voice off — click to adjust volume';
          } else if (eff.muted || eff.volume <= 0) {
            stateClass = 'muted';
            title = 'Muted by you — click to adjust volume';
          } else if (peer.speaking) {
            stateClass = 'speaking';
            title = 'Speaking — click to adjust volume';
          } else if (peer.remoteMuted) {
            stateClass = 'muted';
            title = 'Muted — click to adjust volume';
          } else {
            stateClass = 'joined';
            title = 'In voice — click to adjust volume';
          }
        }
        var key = stateClass + '|' + title;
        if (indicator.getAttribute('data-voice-state') !== key) {
          indicator.setAttribute('data-voice-state', key);
          indicator.className = 'voice-indicator ' + stateClass;
          indicator.title = title;
        }
      }
    },

    setLobbySettingsMode_: function(settingsOnly) {
      this.lobbySettingsOnly_ = Boolean(settingsOnly);
      var lobbyEl = $('lobby');
      if (!lobbyEl) return;
      var userBar = lobbyEl.querySelector('.lobby-user-bar');
      var tabs = lobbyEl.querySelector('.tabs');
      var header = $('settings-ingame-header');
      var authEl = $('lobby-auth');
      var mainEl = $('lobby-main');
      if (this.lobbySettingsOnly_) {
        if (authEl) authEl.setAttribute('hidden', true);
        if (mainEl) mainEl.removeAttribute('hidden');
        if (userBar) userBar.setAttribute('hidden', true);
        if (tabs) tabs.setAttribute('hidden', true);
        if (header) header.removeAttribute('hidden');
        if (typeof lobbyEl.setActiveTab === 'function') {
          lobbyEl.setActiveTab(2);
        }
      } else {
        if (userBar) userBar.removeAttribute('hidden');
        if (tabs) tabs.removeAttribute('hidden');
        if (header) header.setAttribute('hidden', true);
        if (lobbyClient.session) {
          if (authEl) authEl.setAttribute('hidden', true);
          if (mainEl) mainEl.removeAttribute('hidden');
        } else {
          if (mainEl) mainEl.setAttribute('hidden', true);
          if (authEl) authEl.removeAttribute('hidden');
        }
      }
    },

    openSettingsDialog_: function() {
      this.hideVoiceVolumePopover_();
      var lobbyEl = $('lobby');
      if (!lobbyEl) return;
      this.initializeDialog(lobbyEl);
      this.setLobbySettingsMode_(Boolean(this.activeRoom_));
      if (typeof lobbyEl.setActiveTab === 'function') {
        lobbyEl.setActiveTab(2);
      }
      this.updateSettingsUi_();
      this.showDialog(lobbyEl, Boolean(this.activeRoom_));
    },

    handleAudioUnlock_: function() {
      this.soundEngine_.unlock();
      if (
        !this.voiceAudioUnlocked_ &&
        this.activeRoom_ &&
        this.activeRoom_.voice &&
        this.activeRoom_.voice.connected
      ) {
        this.voiceAudioUnlocked_ = true;
        this.activeRoom_.voice.setMasterVolume(this.activeRoom_.voice.masterVolume);
      }
    },

    handleWindowBlur_: function() {
      this.setPushToTalkActive_(false);
    },

    snapshotWormAudioState_: function() {
      var snap = [];
      if (this.state_ && this.state_.p) {
        for (var i = 0; i < this.state_.p.length; i++) {
          var w = this.state_.p[i];
          snap.push(
            w
              ? { s: w.s, l: w.l, p: w.p, f: w.f, e: w.e }
              : null
          );
        }
      }
      return snap;
    },

    resetSoundTracking_: function() {
      this.soundEngine_.stopAllOngoing();
      this.prevWormAudioState_ = this.snapshotWormAudioState_();
    },

    updateSounds_: function() {
      if (!this.state_ || !this.state_.p) return;
      var localWormSet = {};
      for (var k = 0; k < this.localPlayers_.length; k++) {
        if (this.localPlayers_[k].w >= 0) {
          localWormSet[this.localPlayers_[k].w] = true;
        }
      }

      if (this.prevWormAudioState_) {
        for (var i = 0; i < this.state_.p.length; i++) {
          var prev =
            i < this.prevWormAudioState_.length ? this.prevWormAudioState_[i] : null;
          var curr = this.state_.p[i];
          if (!curr) continue;
          var vol = localWormSet[i] ? 1.0 : 0.7;
          if (curr.s === 0 && (!prev || prev.s !== 0)) {
            this.soundEngine_.playSpawn(vol);
            continue;
          }
          if (prev && prev.s === 0 && curr.s === 1) {
            this.soundEngine_.playCrash(vol);
            continue;
          }
          if (prev && prev.s === 0 && curr.s === 0) {
            if (curr.l > prev.l) {
              var pickedNewPower = curr.p > 0 && curr.p !== prev.p;
              this.soundEngine_.playEat(pickedNewPower, vol);
            }
            if (curr.p === 1 || curr.p === 2 || curr.p === 4) {
              var becameActive = curr.f === 1 && !(prev.p === curr.p && prev.f === 1);
              var briefActivation =
                !becameActive &&
                prev.p === curr.p &&
                prev.f === 0 &&
                curr.f === 0 &&
                this.powers[curr.p] &&
                prev.e - curr.e >= this.powers[curr.p].activation - 0.05;
              if (becameActive || briefActivation) {
                this.soundEngine_.playPowerActivate(curr.p, vol);
              }
            }
            if (curr.p === 3 && prev.p === 3 && prev.e - curr.e > 0.5) {
              this.soundEngine_.playPowerActivate(3, vol);
            }
          }
        }
      }

      var activeOngoing = { 1: 0, 2: 0, 4: 0 };
      for (var wIdx = 0; wIdx < this.state_.p.length; wIdx++) {
        var w = this.state_.p[wIdx];
        if (
          w &&
          w.s === 0 &&
          w.f === 1 &&
          (w.p === 1 || w.p === 2 || w.p === 4)
        ) {
          var level = localWormSet[wIdx] ? 1.0 : 0.65;
          if (level > activeOngoing[w.p]) {
            activeOngoing[w.p] = level;
          }
        }
      }
      this.soundEngine_.syncOngoingPowers(activeOngoing);
      this.prevWormAudioState_ = this.snapshotWormAudioState_();
    },

    showLobbyError_: function(message) {
      var el = $('lobby-error');
      if (el) {
        el.textContent = message || '';
      }
    },

    updateInviteBanner_: function() {
      var banner = $('invite-banner');
      if (!banner) return;
      var code = getRoomCodeFromUrl();
      if (code) {
        banner.textContent = 'You were invited to room ' + code + ' — sign in to join.';
        banner.removeAttribute('hidden');
      } else {
        banner.textContent = '';
        banner.setAttribute('hidden', true);
      }
    },

    setLobbyAuthUi_: function(auth) {
      var authEl = $('lobby-auth');
      var mainEl = $('lobby-main');
      var badge = $('lobby-user-badge');
      if (auth) {
        if (badge) {
          badge.textContent = auth.user.alias + ' (@' + auth.user.username + ')';
        }
        if (authEl) authEl.setAttribute('hidden', true);
        if (mainEl) mainEl.removeAttribute('hidden');
        // Pre-fill Player 1 name with the user's Lobby alias if not yet customized.
        var storage = (window.chrome && chrome.storage && chrome.storage.local) ||
            window.localStorage;
        if ($('name0') && (!storage || !storage['name0'])) {
          $('name0').value = auth.user.alias;
        }
      } else {
        if (badge) badge.textContent = '';
        if (mainEl) mainEl.setAttribute('hidden', true);
        if (authEl) authEl.removeAttribute('hidden');
        this.updateInviteBanner_();
      }
    },

    initializeLobby: function() {
      var self = this;
      this.setLobbyAuthUi_(null);
      this.showLobbyError_('');
      this.gameListTimer_ = setInterval(function() {
        if (lobbyClient.session && !self.activeRoom_) {
          self.updateGameList();
        }
      }, 8000);

      (async function() {
        try {
          var auth =
              (await lobbyClient.handleRedirectCallback()) ||
              (await lobbyClient.restoreSession());
          if (auth) {
            await self.onAuthenticated_(auth);
          }
        } catch (err) {
          self.showLobbyError_(err && err.message ? err.message : String(err));
        }
      })();
    },

    startRedirectAuth_: async function() {
      try {
        this.showLobbyError_('');
        await lobbyClient.startRedirectAuth({ scopes: ['profile', 'rooms'] });
      } catch (err) {
        this.showLobbyError_(err && err.message ? err.message : String(err));
      }
    },

    onAuthenticated_: async function(auth) {
      this.showLobbyError_('');
      this.setLobbyAuthUi_(auth);
      var inviteCode = getRoomCodeFromUrl();
      if (inviteCode) {
        await this.enterRoom_({ code: inviteCode });
        if (this.activeRoom_) {
          return;
        }
      }
      await this.updateGameList();
    },

    logout_: async function() {
      await this.disconnect();
      setRoomCodeInUrl(null);
      try {
        await lobbyClient.logout();
      } catch (err) {
        // Ignore logout network errors; local session is cleared.
      }
      this.showLobbyError_('');
      this.setLobbyAuthUi_(null);
      this.showDialog($('lobby'));
    },

    updateGameList: async function() {
      // Only update game list if authenticated and not currently in a game.
      if (this.activeRoom_ || !lobbyClient.session)
        return;
      try {
        var rooms = await lobbyClient.listRooms();
        var gameTbl = $('wormy-game-list');
        var rows = gameTbl.getElementsByTagName('tr');
        while (rows.length > 1) {
          rows[1].parentNode.removeChild(rows[1]);
        }
        if (rooms.length === 0) {
          var emptyRow = document.createElement('tr');
          emptyRow.className = 'empty-row';
          var td = document.createElement('td');
          td.colSpan = 6;
          td.textContent = 'No open rooms yet — create one or join by code.';
          emptyRow.appendChild(td);
          gameTbl.appendChild(emptyRow);
          return;
        }
        rooms.sort(function(a, b) {
          var aCount = typeof a.active_players === 'number' ? a.active_players : 0;
          var bCount = typeof b.active_players === 'number' ? b.active_players : 0;
          if (bCount !== aCount) return bCount - aCount;
          return 0;
        });
        var self = this;
        for (var i = 0; i < rooms.length; i++) {
          var room = rooms[i];
          var meta = parseRoomMetadata(room.description, 4);
          var activePlayers =
            typeof room.active_players === 'number' ? room.active_players : 0;
          var gameRow = $('gameItem').cloneNode(true);
          gameRow.removeAttribute('id');
          gameRow.querySelector('.name').textContent = room.name;
          var playersEl = gameRow.querySelector('.players');
          if (playersEl) {
            if (activePlayers > 0) {
              var label = String(activePlayers);
              if (meta.playing !== null && meta.playing > 0) {
                label += ' (' + meta.playing + ' playing)';
              }
              playersEl.textContent = label;
              playersEl.classList.add('has-players');
            } else {
              playersEl.textContent = 'Empty';
              playersEl.classList.add('empty-room');
            }
          }
          var levelEl = gameRow.querySelector('.level');
          if (levelEl) {
            levelEl.textContent = 'Lv ' + meta.level;
          }
          gameRow.querySelector('.speed').textContent = String(meta.speed);
          var visEl = gameRow.querySelector('.visibility');
          if (visEl) {
            visEl.textContent = room.visibility || 'public';
          }
          gameRow
            .querySelector('.join')
            .addEventListener('click', self.connectGame.bind(self, room.id));
          gameTbl.appendChild(gameRow);
        }
      } catch (err) {
        this.showLobbyError_(err && err.message ? err.message : String(err));
      }
    },

    updateRoomStatusBar_: function() {
      var bar = $('room-status-bar');
      if (!bar) return;
      if (!this.activeRoom_) {
        bar.setAttribute('hidden', true);
        return;
      }
      bar.removeAttribute('hidden');
      if ($('room-status-title')) {
        $('room-status-title').textContent = this.activeRoom_.room.name;
      }
      if ($('room-level-badge')) {
        var displayLevel =
          typeof this.level === 'number' && isFinite(this.level)
            ? this.level + 1
            : parseRoomMetadata(this.activeRoom_.room.description, 4).level;
        $('room-level-badge').textContent = 'Level ' + displayLevel;
      }
      if ($('room-code-badge')) {
        $('room-code-badge').textContent = this.activeRoom_.room.code
          ? 'Code: ' + this.activeRoom_.room.code
          : '';
      }
      if ($('copy-invite-btn')) {
        if (this.activeRoom_.room.code) {
          $('copy-invite-btn').removeAttribute('hidden');
        } else {
          $('copy-invite-btn').setAttribute('hidden', true);
        }
      }
      if ($('room-role-badge')) {
        $('room-role-badge').textContent = this.activeRoom_.isBroadcaster
          ? 'Host (epoch ' + this.activeRoom_.epoch + ')'
          : 'Peer (epoch ' + this.activeRoom_.epoch + ')';
      }
    },

    updateConnectionBadge_: function(event) {
      var badge = $('reconnecting-badge');
      var text = $('reconnecting-text');
      if (!badge || !text) return;
      var status = (event && event.status) ||
          (this.activeRoom_ ? this.activeRoom_.connectionStatus : 'connected');
      if (status === 'reconnecting') {
        var suffix = event && event.attempt > 1 ? ' (attempt ' + event.attempt + ')' : '';
        text.textContent = 'Reconnecting' + suffix + '...';
        badge.classList.remove('disconnected');
        badge.classList.add('reconnecting');
        badge.removeAttribute('hidden');
      } else if (status === 'disconnected' && this.activeRoom_) {
        text.textContent = 'Disconnected — click to retry';
        badge.classList.remove('reconnecting');
        badge.classList.add('disconnected');
        badge.removeAttribute('hidden');
      } else {
        badge.setAttribute('hidden', true);
      }
    },

    copyInviteLink_: async function() {
      var btn = $('copy-invite-btn');
      var shareUrl = window.location.href;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(shareUrl);
          if (btn) {
            btn.classList.add('copied');
            btn.title = 'Invite link copied!';
            btn.setAttribute('aria-label', 'Invite link copied');
            clearTimeout(this.copyResetTimer_);
            this.copyResetTimer_ = setTimeout(function() {
              btn.classList.remove('copied');
              btn.title = 'Copy invite link';
              btn.setAttribute('aria-label', 'Copy invite link');
            }, 1500);
          }
          return;
        }
      } catch (e) {
        // Fall through to prompt.
      }
      window.prompt('Share this room invite link:', shareUrl);
    },

    teardownTransport_: function() {
      if (this.connection_) {
        this.connection_.close();
        this.connection_ = null;
      }
      this.socket = undefined;
      if (window.server) {
        window.server.close();
        delete window.server;
      }
      if (this.hostTransport_) {
        this.hostTransport_.close();
        this.hostTransport_ = null;
      }
    },

    disconnect: async function() {
      this.phones_.close();
      this.stop();
      this.soundEngine_.stopAllOngoing();
      if (this.fx_) {
        this.fx_.clear();
      }
      this.prevWormAudioState_ = null;
      this.voiceConnectSeq_++;
      this.voiceReceiveOnly_ = false;
      this.voicePeersByUserId_ = {};
      this.appliedPeerAudioClientIds_ = {};
      this.hideVoiceVolumePopover_();
      this.teardownTransport_();
      for (var i = 0; i < this.roomUnsubs_.length; i++) {
        this.roomUnsubs_[i]();
      }
      this.roomUnsubs_ = [];
      var room = this.activeRoom_;
      this.activeRoom_ = null;
      this.activeState_ = null;
      this.setClock(null);
      this.lastPublishedDescription_ = null;
      this.lastOosTime_ = 0;
      this.hiddenAt_ = 0;
      this.wasReconnecting_ = false;
      this.wormPlayers_ = {};
      if (room) {
        try {
          await room.leave();
        } catch (e) {
          // Ignore leave errors.
        }
      }
      for (var j = 0; j < this.localPlayers_.length; j++) {
        this.localPlayers_[j].w = -1;
        this.localPlayers_[j].requested = 0;
        this.resetTurnQueue_(j);
      }
      this.resetPlayers([]);
      this.updateRespawnBanner_();
      setRoomCodeInUrl(null);
      this.updateRoomStatusBar_();
      this.updateConnectionBadge_({ status: 'connected' });
      this.updateVoiceMeter_(0, false);
      this.setVoiceStatusMessage_('', false);
      this.updateVoiceUi_();
      this.setLobbySettingsMode_(false);
      var lobbyEl = $('lobby');
      if (lobbyEl && typeof lobbyEl.setActiveTab === 'function') {
        lobbyEl.setActiveTab(0);
      }
      this.showDialog(lobbyEl);
      if (lobbyClient.session) {
        void this.updateGameList();
      }
    },

    createGame: async function() {
      if (!lobbyClient.session) {
        this.showLobbyError_('Please sign in first.');
        return;
      }
      var name = ($('game-name').value || '').trim() || 'A wormy game';
      var speedValue = parseFloat($('game-speed').value);
      if (!isFinite(speedValue)) speedValue = 4;
      var visibilityEl = $('game-visibility');
      var visibility = visibilityEl ? visibilityEl.value : 'public';

      this.showLobbyError_('');
      this.showDialog($('loading'));
      try {
        var created = await lobbyClient.createRoom({
          name: name,
          description: formatRoomMetadata({
            speed: speedValue,
            level: 1,
            playing: 0,
          }),
          visibility: visibility,
          persistenceMode: 'p2p_only',
        });
        await this.enterRoom_({ roomId: created.id }, speedValue / 10);
      } catch (err) {
        this.showDialog($('lobby'));
        this.showLobbyError_(err && err.message ? err.message : String(err));
      }
    },

    colourizeImageData: function(data, oldColour, colour) {
      var oldColourBrightness =
          (oldColour[0] + oldColour[1] + oldColour[2]) / 3;
      for (var x = 0; x < data.width; x++) {
        for (var y = 0; y < data.height; y++) {
          var src_i = (y * data.width + x) * 4;
          var dst_i = (y * data.width + x) * 4;
          // Compute average intensity.
          var bright = (data.data[src_i] +
                        data.data[src_i + 1] +
                        data.data[src_i + 2]) / 3;
          var factor = bright / oldColourBrightness
          var c = [factor * oldColour[0],
                   factor * oldColour[1],
                   factor * oldColour[2]];
          if (Math.abs(c[0] - data.data[src_i] < 30) &&
              Math.abs(c[1] - data.data[src_i + 1] < 30) &&
              Math.abs(c[2] - data.data[src_i + 2] < 30) &&
              data.data[src_i + 3] > 50) {
            for (var i = 0; i < 3; i++)
              data.data[dst_i + i] =
                  (bright / oldColourBrightness) * colour[i];
          }
        }
      }
    },

    initializeDialog: function(dialog) {
      if (dialog.getAttribute('ready'))
        return true;
      var self = this;
      // Touches on a dialog should be allowed to turn into mouse events. Stop
      // the propagation so the main handler doesn't catch the event.
      dialog.addEventListener('touchstart', function(evt) {
        document.body.classList.add('touch');
        self.handleTouchPositionDpad_(evt);
        evt.stopPropagation();
      });
      var tabContainer = dialog.querySelector('.tabs');
      if (tabContainer) {
        var tabParent = tabContainer.parentElement;
        var tabOffset = Array.prototype.indexOf.call(tabParent.children, tabContainer);
        var enabledTabs = 0;
        var tabs = tabContainer.children;
        for (var i = 0; i < tabs.length; ++i) {
          if (tabs[i].getAttribute('disabled'))
            tabParent.children[tabOffset + i + 1].style.display = 'none';
          else
            enabledTabs++;
        }
        if (enabledTabs <= 1)
          tabContainer.style.display = 'none';

        var setActiveTab = function(index) {
          // Set classes
          for (var i = 0; i < tabs.length; ++i) {
            if (i == index) continue;
            tabs[i].removeAttribute('active');
            tabParent.children[tabOffset + i + 1].style.display = 'none';
          }
          tabs[index].setAttribute('active', true);
          tabParent.children[tabOffset + index + 1].style.display = '';
        };
        for (var i = 0; i < tabs.length; ++i)
          tabs[i].addEventListener('click', setActiveTab.bind(null, i));
        dialog.setActiveTab = setActiveTab;
        setActiveTab(0);
      }
      dialog.setAttribute('ready', true);
    },

    showDialog: function(dialog, autoHide) {
      this.phones_.hide();
      this.initializeDialog(dialog);
      if (!dialog.listeners && autoHide) {
        var self = this;
        var stopProp = function(e) {
          e.stopPropagation();
        }
        dialog.listeners = [
          [document, {
            'click': bind(this, this.hideDialog),
            'touchstart': bind(this, this.hideDialog),
            'keydown': function(e) {
              if (e.keyCode == 27 || (e.keyCode == 13 && dialog.id === 'instructions'))
                self.hideDialog();
            },
          }], [dialog, {
            'click': stopProp,
            'touchstart': stopProp,
          }],
        ];

        for (var i = 0; i < dialog.listeners.length; i++) {
          for (var j in dialog.listeners[i][1]) {
            dialog.listeners[i][0].addEventListener(
                j, dialog.listeners[i][1][j]);
          }
        }
      }
      if (this.dialog)
        this.hideDialog();
      $('dialogs').removeAttribute('hidden');
      this.dialog = dialog;
      this.dialog.removeAttribute('hidden');
      this.dialog.focus();
    },

    hideDialog: function() {
      if (this.dialog && this.dialog.listeners) {
        for (var i = 0; i < this.dialog.listeners.length; i++) {
          for (var j in this.dialog.listeners[i][1]) {
            this.dialog.listeners[i][0].removeEventListener(
                j, this.dialog.listeners[i][1][j]);
          }
        }
        this.dialog.listeners = null;
      }
      if (this.dialog) {
        var closingLobbySettings =
          this.dialog === $('lobby') && this.lobbySettingsOnly_;
        $('dialogs').setAttribute('hidden', true);
        this.dialog.setAttribute('hidden', true);
        this.dialog = null;
        if (closingLobbySettings) {
          this.setLobbySettingsMode_(false);
        }
      }
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    },

    onFrameStepped: function() {
      this.flushAllTurnQueues_();
    },

    step: function() {
      var simStepped = false;
      if (this.started && !this.stepping_) {
        this.stepping_ = true;
        try {
          if (wormy.Game.prototype.step.call(this)) {
            simStepped = true;
            this.updateSounds_();
          }
        } finally {
          this.stepping_ = false;
        }
      }
      var fxNeedsRedraw =
        this.started && this.fx_ && !this.flags.retro
          ? this.fx_.update(
              this.state_,
              Boolean(this.settings_.visualEffects),
              simStepped
            )
          : false;
      if (simStepped) {
        var moved = false;
        for (var i = 0; i < this.state_.p.length; i++) {
          // Only redraw if a worm moved.
          if ((this.state_.f % this.moveInterval) == 0 ||
              this.state_.p[i].m) {
            moved = true;
            break;
          }
        }
        if (moved || fxNeedsRedraw) {
          this.redraw(false);
        }
      } else if (fxNeedsRedraw) {
        this.redraw(true);
      }
    },

    requestDraw: function() {
      if (this.drawRequested) return;
      requestAnimFrame(bind(this, this.redraw));
      this.drawRequested = true;
    },

    dispatchAtCurrentFrame_: function(cmd) {
      if (!this.socket) return;
      var evt = { f: this.frame, d: cmd };
      this.socket.emit('i', evt);
      this.addEvent(evt);
    },

    // Dispatches a command and acts on it on this frame.
    dispatchImmediateCommand: function(cmd, offset) {
      if (this.started && !this.stepping_) {
        this.step();
      }
      var evt = {f:this.frame + (offset ? offset : 0), d:cmd};
      this.socket.emit('i', evt);
      this.addEvent(evt);
    },

    // Dispatches a command which the server will re-dispatch on the frame it
    // is received on. This is useful for things for which there may be a race
    // condition such as joining as a new worm where the order the server sees
    // the messages rules join order.
    dispatchDelayedCommand: function(cmd) {
      // The server will replay the message to us at the frame it is received.
      this.socket.emit('d', cmd);
    },

    changeDirection: function(player, newdir, offset) {
      offset = offset || 0;
      this.dispatchImmediateCommand(
          {t:'m', p:this.localPlayers_[player].w, d:newdir}, offset);
    },

    resetTurnQueue_: function(localNo) {
      if (this.localPlayers_[localNo]) {
        this.localPlayers_[localNo].turnQueue = [];
        this.localPlayers_[localNo].sentHeadRow = -1;
        this.localPlayers_[localNo].sentHeadCol = -1;
        this.localPlayers_[localNo].sentHeadLayer = -1;
        this.localPlayers_[localNo].sentDir = -1;
      }
    },

    flushAllTurnQueues_: function() {
      for (var i = 0; i < this.localPlayers_.length; i++) {
        this.flushTurnQueue_(i);
      }
    },

    flushTurnQueue_: function(i) {
      var lp = this.localPlayers_[i];
      if (!lp || lp.w < 0 || !this.state_ || !this.state_.p) return;
      var worm = this.state_.p[lp.w];
      if (!worm || worm.s != 0 || !worm.t || worm.t.length === 0) {
        this.resetTurnQueue_(i);
        return;
      }

      var head = worm.t[0];
      // Once the worm has stepped off the tile where our last turn was dispatched,
      // clear sentHead so the next queued turn can dispatch immediately.
      if (
        lp.sentHeadRow !== head[0] ||
        lp.sentHeadCol !== head[1] ||
        lp.sentHeadLayer !== head[2]
      ) {
        lp.sentHeadRow = -1;
        lp.sentHeadCol = -1;
        lp.sentHeadLayer = -1;
        lp.sentDir = -1;
      }

      // If frozen (manually or auto-frozen), discard queued movement turns so
      // manual in-place pivots respond immediately.
      if (worm.p == 4 && worm.f != 0) {
        lp.turnQueue.length = 0;
        return;
      }

      if (lp.turnQueue.length === 0) return;
      if (lp.sentHeadRow >= 0) return;

      var nextDir = lp.turnQueue[0];
      if (worm.t.length > 1 && (nextDir + 2) % 4 == worm.t[1][3]) {
        if (worm.t[0][3] === worm.t[1][3]) {
          // Invalid 180-degree reversal into own neck: drop stale queued entry.
          lp.turnQueue.shift();
          if (lp.turnQueue.length > 0) {
            this.flushTurnQueue_(i);
          }
        }
        // Otherwise worm is already pivoted (e.g. just released Freeze); wait 1 step.
        return;
      }
      if (nextDir === worm.t[0][3]) {
        lp.turnQueue.shift();
        if (lp.turnQueue.length > 0) {
          this.flushTurnQueue_(i);
        }
        return;
      }

      lp.turnQueue.shift();
      lp.sentHeadRow = head[0];
      lp.sentHeadCol = head[1];
      lp.sentHeadLayer = head[2];
      lp.sentDir = nextDir;
      this.dispatchAtCurrentFrame_({ t: 'm', p: lp.w, d: nextDir });
    },

    // Called when a worm is created or reclaimed, you take control immediately.
    takeControl: function(playerNo, localNo) {
      this.localPlayers_[localNo].w = playerNo;
      this.localPlayers_[localNo].requested = 0;
      this.resetTurnQueue_(localNo);
      this.syncConnectedPlayers_();
    },

    resetWorm_: function(worm) {
      // Only reset if the worm is dead, has no tail, and respawn cooldown has elapsed.
      var wormState = this.state_ && this.state_.p ? this.state_.p[worm] : null;
      if (wormState && this.getRespawnCooldownFrames(wormState) > 0) {
        return;
      }
      if (!wormState || (wormState.s == 1 && wormState.t.length == 0)) {
        for (var i = 0; i < this.localPlayers_.length; i++) {
          if (this.localPlayers_[i].w == worm) {
            this.resetTurnQueue_(i);
          }
        }
        this.dispatchDelayedCommand({t: 'r', p: worm});
      }
    },

    handleDirection: function(i, j) {
      if (this.started && !this.stepping_) {
        this.step();
      }
      var lp = this.localPlayers_[i];
      var worm =
        lp && lp.w >= 0 && this.state_ && this.state_.p
          ? this.state_.p[lp.w]
          : null;
      if (!worm || worm.s != 0 || !worm.t || worm.t.length === 0) {
        console.log('Not moving worm because worm not controlled');
        return;
      }

      // Freeze powerup lets the worm pivot in place on the current frame.
      if (worm.p == 4 && worm.f != 0) {
        if (worm.t[0][3] === j) return;
        if (worm.t.length > 1 && (j + 2) % 4 == worm.t[1][3]) return;
        this.resetTurnQueue_(i);
        this.dispatchAtCurrentFrame_({ t: 'm', p: lp.w, d: j });
        return;
      }

      var head = worm.t[0];
      if (
        lp.sentHeadRow !== head[0] ||
        lp.sentHeadCol !== head[1] ||
        lp.sentHeadLayer !== head[2]
      ) {
        lp.sentHeadRow = -1;
        lp.sentHeadCol = -1;
        lp.sentHeadLayer = -1;
        lp.sentDir = -1;
      }

      var prevDir =
        lp.turnQueue.length > 0
          ? lp.turnQueue[lp.turnQueue.length - 1]
          : lp.sentDir >= 0
          ? lp.sentDir
          : worm.t[0][3];

      if (j === prevDir) return;
      if (worm.t.length > 1 && (j + 2) % 4 == prevDir) return;

      var maxQueuedTurns = 4;
      if (lp.turnQueue.length >= maxQueuedTurns) return;

      lp.turnQueue.push(j);
      this.flushTurnQueue_(i);
    },

    handleClick_: function(e) {
      e.preventDefault();
      this.handlePointerAt(e.pageX, e.pageY);
    },

    handleTouchStart_: function(e) {
      document.body.classList.add('touch');
      this.handleTouchPositionDpad_(e);
      e.preventDefault();
      if (e.touches.length == 1) {
        this.handlePointerAt(e.touches[0].pageX, e.touches[0].pageY);
      }
    },

    startLocal_: function(i, name) {
      // Protect a seat while waiting for control. A refused spawn has no reply.
      this.localPlayers_[i].requested = performance.now() + 3000;
      this.socket.emit('start', [i, name]);
    },

    powerLocal_: function(i) {
      var index = this.localPlayers_[i].w;
      var worm = this.state_.p[index];
      if (!worm || worm.s !== 0) return;
      if (worm.p == 3) this.resetTurnQueue_(i);
      this.dispatchImmediateCommand({t: 'p', p: index, f: 1 - worm.f});
    },

    handlePointerAt: function(x, y) {
      if (this.localPlayers_[0].phone) return;
      if (!this.connection_) return;
      var i = 0;
      if (this.localPlayers_[i].w >= 0) {
        if (this.state_.p[this.localPlayers_[i].w].s == 1) {
          this.resetWorm_(this.localPlayers_[i].w);
          return;
        }
      } else {
        this.startLocal_(i, $('name'+i).value);
        return;
      }
    },

    handleTouchPositionDpad_: function(evt) {
      if (evt.touches.length != 1) return;
      if ($('dpad-overlay').offsetWidth < 0.3 * document.body.clientWidth) {
        if (evt.touches[0].pageX > document.body.clientWidth / 2) {
          $('dpad-overlay').classList.remove('left');
        } else {
          $('dpad-overlay').classList.add('left');
        }
      }
    },

    handleTouchStartButton_: function(el, direction, evt) {
      if (this.localPlayers_[0].phone) {
        evt.preventDefault();
        evt.stopPropagation();
        return;
      }
      if (direction < 4) {
        this.handleDirection(0, direction);
      } else {
        if (this.connection_) {
          if (this.localPlayers_[0].w >= 0) {
            if (this.state_.p[this.localPlayers_[0].w].s == 1) {
              // If the worm is currently dead, then reset.
              this.resetWorm_(this.localPlayers_[0].w);
            } else {
              // Use powerup.
              this.powerLocal_(0);
            }
          } else {
            // If the player is not yet playing, start.
            this.startLocal_(0, $('name0').value);
            this.hideDialog();
          }
        }
      }
      el.setAttribute('active', true);
      evt.preventDefault();
      evt.stopPropagation();
    },

    handleTouchEndButton_: function(el, direction, evt) {
      el.removeAttribute('active');
    },

    handleKeyDown_: function(e) {
      this.handleAudioUnlock_();
      if (
        (e.code === 'Space' || e.keyCode === 32) &&
        this.activeRoom_ &&
        this.activeRoom_.voice &&
        this.activeRoom_.voice.connected &&
        !this.voiceReceiveOnly_ &&
        this.activeRoom_.voice.mode === 'push-to-talk'
      ) {
        var tag = document.activeElement ? document.activeElement.tagName : '';
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          if (!e.repeat) {
            this.setPushToTalkActive_(true);
          }
          return;
        }
      }
      if (this.dialog)
        return;
      if (e.keyCode == 27 && this.voicePopoverUid_ !== null) {
        this.hideVoiceVolumePopover_();
        return;
      }
      document.body.classList.remove('touch');
      if (e.keyCode == 82) {
        this.flags.retro = !this.flags.retro;
        this.canvasState = null;
        this.requestDraw();
      } else if (e.keyCode == 27) {
        this.stop();
        this.disconnect();
      } else if (this.connection_) {
        for (var i = 0; i < controls.length; i++) {
          if (this.localPlayers_[i].phone) continue;
          if (this.localPlayers_[i].w >= 0) {
            for (var j = 0; j < controls[i].length; j++) {
              if (e.keyCode == controls[i][j]) {
                e.preventDefault();
                if (j < 4) {
                  if (e.repeat) return;
                  this.handleDirection(i, j);
                  return;
                } else if (j == 4) {
                  // If the player is already playing and dead, revive.
                  if (!this.state_.p[this.localPlayers_[i].w] ||
                      this.state_.p[this.localPlayers_[i].w].s == 1) {
                    this.resetWorm_(this.localPlayers_[i].w);
                    return;
                  }
                } else if (j == 5) { // Disconnect.
                  this.dispatchDelayedCommand({t: 'd', p: i});
                  this.localPlayers_[i].w = -1;
                  this.resetTurnQueue_(i);
                } else if (j >= 6) { // Use power.
                  if (e.repeat) return;
                  this.powerLocal_(i);
                }
              }
            }
          } else if (e.keyCode == controls[i][4]) {
            e.preventDefault();
            this.startLocal_(i, $('name'+i).value);
          }    
        }
      }
    },

    handleKeyUp_: function(e) {
      if (e.code === 'Space' || e.keyCode === 32) {
        this.setPushToTalkActive_(false);
      }
    },

    handleBackground_: function() {
      if (pageHidden()) {
        this.phones_.pause();
        this.hiddenAt_ = performance.now();
        this.soundEngine_.stopAllOngoing();
        this.setPushToTalkActive_(false);
        if (this.started) {
          this.stop();
        }
      } else if (this.connection_) {
        var hiddenMs = this.hiddenAt_ ? performance.now() - this.hiddenAt_ : 0;
        this.hiddenAt_ = 0;
        this.start();
        if (this.socket && (this.oos || hiddenMs > 1500)) {
          this.socket.emit('load');
        }
      }
    },

    resetPlayers: function(playerData) {
      this.wormPlayers_ = {};
      var playersEl = $('players');
      while (playersEl.firstChild) {
        playersEl.removeChild(playersEl.firstChild);
      }
      for (var i = 0; i < playerData.length; i++) {
        this.wormPlayers_[playerData[i][0]] = {
          wormIndex: playerData[i][0],
          name: playerData[i][1],
          userId: playerData[i].length > 2 ? playerData[i][2] : null,
        };
      }
      this.syncConnectedPlayers_();
    },

    playerJoined: function(playerNo, name, userId) {
      this.wormPlayers_[playerNo] = {
        wormIndex: playerNo,
        name: name,
        userId: userId !== undefined ? userId : null,
      };
      this.syncConnectedPlayers_();
    },

    playerQuit: function(playerNo) {
      delete this.wormPlayers_[playerNo];
      this.syncConnectedPlayers_();
    },

    getPeerRttByUserId_: function(uid) {
      var room = this.activeRoom_;
      if (!room || uid === null || uid === undefined) return null;
      var broadcasterId = room.broadcasterClientId;
      if (!broadcasterId || typeof room.getPairPing !== 'function') {
        return null;
      }
      var targetUid = String(uid);
      if (String(room.userId) === targetUid) {
        return room.getPairPing(room.clientId, broadcasterId);
      }
      var peers = typeof room.getPeers === 'function' ? room.getPeers() : [];
      for (var i = 0; i < peers.length; i++) {
        if (String(peers[i].userId) === targetUid) {
          var rtt = room.getPairPing(peers[i].clientId, broadcasterId);
          if (typeof rtt === 'number') {
            return rtt;
          }
        }
      }
      return null;
    },

    updatePeerPings_: function() {
      var playersEl = $('players');
      if (!playersEl) return;
      var players = playersEl.getElementsByClassName('player');
      for (var i = 0; i < players.length; i++) {
        var row = players[i];
        var pingEl = row.getElementsByClassName('ping')[0];
        if (!pingEl) continue;
        var uid = row.getAttribute('data-user-id');
        var rtt = this.getPeerRttByUserId_(uid);
        pingEl.textContent = rtt !== null ? rtt + 'ms' : '';
      }
    },

    syncConnectedPlayers_: function() {
      var playersEl = $('players');
      if (!playersEl) return;

      var existingWormRows = {};
      var existingWaitingRows = {};
      var existing = Array.prototype.slice.call(
        playersEl.getElementsByClassName('player'),
        0
      );
      for (var e = 0; e < existing.length; e++) {
        if (existing[e].classList.contains('waiting')) {
          existingWaitingRows[existing[e].getAttribute('data-user-id')] = existing[e];
        } else {
          existingWormRows[existing[e].getAttribute('number')] = existing[e];
        }
      }

      var activeUserIds = {};
      var seenWormKeys = {};
      for (var key in this.wormPlayers_) {
        if (!Object.prototype.hasOwnProperty.call(this.wormPlayers_, key)) continue;
        var info = this.wormPlayers_[key];
        var playerNo = info.wormIndex;
        seenWormKeys[String(playerNo)] = true;
        var uid = info.userId;
        if (
          (uid === null || uid === undefined) &&
          this.state_ &&
          this.state_.p &&
          this.state_.p[playerNo] &&
          typeof this.state_.p[playerNo].uid === 'string'
        ) {
          uid = this.state_.p[playerNo].uid.split(':')[0];
        }
        if (uid !== null && uid !== undefined) {
          activeUserIds[String(uid)] = true;
        }

        var row = existingWormRows[String(playerNo)];
        if (!row) {
          row = $('player').cloneNode(true);
          row.setAttribute('number', playerNo);
          row.removeAttribute('id');
          row.style.borderLeftColor = drawStyle[playerNo + 3];
          row.getElementsByClassName('name')[0].style.color =
            drawStyle[playerNo + 3];
          row.getElementsByClassName('bar')[0].style.backgroundColor =
            drawStyle[playerNo + 3];
          playersEl.appendChild(row);
        }
        if (uid !== null && uid !== undefined) {
          row.setAttribute('data-user-id', String(uid));
        } else {
          row.removeAttribute('data-user-id');
        }
        row.getElementsByClassName('name')[0].textContent = info.name;
        row.local = false;
        for (var l = 0; l < this.localPlayers_.length; l++) {
          if (this.localPlayers_[l].w == playerNo) {
            row.local = true;
            break;
          }
        }
        row.classList.toggle('local', row.local);
        var wormRtt = this.getPeerRttByUserId_(uid);
        row.getElementsByClassName('ping')[0].textContent =
          wormRtt !== null ? wormRtt + 'ms' : '';
      }

      // Remove stale worm rows.
      for (var wormKey in existingWormRows) {
        if (
          Object.prototype.hasOwnProperty.call(existingWormRows, wormKey) &&
          !seenWormKeys[wormKey]
        ) {
          playersEl.removeChild(existingWormRows[wormKey]);
        }
      }

      // Collect all connected Lobby users (local + room peers) who haven't spawned a worm yet.
      var waitingUsers = {};
      if (this.activeRoom_) {
        var localUid = String(this.activeRoom_.userId);
        var localAlias =
          (lobbyClient.session &&
            lobbyClient.session.user &&
            (lobbyClient.session.user.alias || lobbyClient.session.user.username)) ||
          ($('name0') ? $('name0').value : 'You');
        if (!activeUserIds[localUid]) {
          waitingUsers[localUid] = {
            userId: localUid,
            alias: localAlias + ' (you)',
            isLocal: true,
          };
        }
        var peers = this.activeRoom_.getPeers ? this.activeRoom_.getPeers() : [];
        for (var p = 0; p < peers.length; p++) {
          var peer = peers[p];
          var peerUid = String(peer.userId);
          if (activeUserIds[peerUid] || waitingUsers[peerUid]) continue;
          waitingUsers[peerUid] = {
            userId: peerUid,
            alias: peer.alias || peer.username || 'Player',
            isLocal: false,
          };
        }
      }

      // Add/update waiting player rows.
      for (var wUid in waitingUsers) {
        if (!Object.prototype.hasOwnProperty.call(waitingUsers, wUid)) continue;
        var wInfo = waitingUsers[wUid];
        var wRow = existingWaitingRows[wUid];
        if (!wRow) {
          wRow = $('waitingPlayer').cloneNode(true);
          wRow.removeAttribute('id');
          wRow.setAttribute('data-user-id', wUid);
          playersEl.appendChild(wRow);
        }
        wRow.local = wInfo.isLocal;
        wRow.waiting = true;
        wRow.classList.toggle('local', wInfo.isLocal);
        wRow.getElementsByClassName('name')[0].textContent = wInfo.alias;
        var statusText = wInfo.isLocal
          ? document.body.classList.contains('touch')
            ? 'Tap center to join'
            : 'Enter to join'
          : 'Waiting';
        wRow.getElementsByClassName('status-text')[0].textContent = statusText;
        var pingVal = this.getPeerRttByUserId_(wUid);
        wRow.getElementsByClassName('ping')[0].textContent =
          pingVal !== null ? pingVal + 'ms' : '';
      }

      // Remove waiting rows for users who spawned a worm or left.
      for (var oldUid in existingWaitingRows) {
        if (
          Object.prototype.hasOwnProperty.call(existingWaitingRows, oldUid) &&
          !waitingUsers[oldUid]
        ) {
          playersEl.removeChild(existingWaitingRows[oldUid]);
        }
      }
      this.updateVoiceIndicators_();
    },

    updateRespawnBanner_: function() {
      var banner = $('respawn-banner');
      if (!banner) return;
      if (!this.activeRoom_ || !this.state_ || !this.state_.p) {
        banner.setAttribute('hidden', true);
        return;
      }
      var waiting = [];
      for (var i = 0; i < this.localPlayers_.length; i++) {
        var wIdx = this.localPlayers_[i].w;
        if (wIdx < 0 || wIdx >= this.state_.p.length) continue;
        var w = this.state_.p[wIdx];
        if (!w || w.s !== 1) continue;
        var sec = this.getRespawnCooldownSeconds(w);
        if (sec > 0) {
          waiting.push({
            name: w.n || ('Player ' + (i + 1)),
            sec: sec,
            qd: w.qd || 0,
          });
        }
      }
      if (waiting.length === 0) {
        banner.setAttribute('hidden', true);
        return;
      }
      var text;
      if (waiting.length === 1) {
        text = 'Respawn in ' + waiting[0].sec + 's';
        if (waiting[0].qd >= 2) {
          text += ' \u2014 stay alive longer to reset wait';
        }
      } else {
        var parts = [];
        for (var k = 0; k < waiting.length; k++) {
          parts.push(waiting[k].name + ': respawn in ' + waiting[k].sec + 's');
        }
        text = parts.join(' \u00b7 ');
      }
      if (banner.textContent !== text) {
        banner.textContent = text;
      }
      banner.removeAttribute('hidden');
    },

    updateScores: function() {
      this.syncConnectedPlayers_();
      this.updateRespawnBanner_();
      var playerScore = function(playerNode) {
        if (playerNode.classList.contains('waiting')) {
          return playerNode.local ? -10 : -20;
        }
        return (playerNode.local ? 100 : 0) + (playerNode.progress || 0);
      };
      var goal = this.getEndGoal();
      var players = Array.prototype.slice.call(
        $('players').getElementsByClassName('player'),
        0
      );
      if (players.length == 0) return;
      var parentNode = players[0].parentNode;
      var inorder = true;
      for (var i = 0; i < players.length; i++) {
        if (!players[i].classList.contains('waiting')) {
          var pno = parseInt(players[i].getAttribute('number'), 10);
          var progress = 0;
          var energy = 0;
          var powerup = 0;
          var usingPower = false;
          var isDead = false;
          var cooldownFrames = 0;
          var cooldownTotal = 0;
          var cooldownSec = 0;
          if (this.state_.p.length > pno && this.state_.p[pno]) {
            var worm = this.state_.p[pno];
            if (worm.t) {
              progress = worm.t.length / goal;
            }
            energy = worm.e || 0;
            powerup = worm.p || 0;
            usingPower = Boolean(worm.s === 0 && worm.f === 1 && powerup > 0);
            isDead = worm.s !== 0;
            if (isDead) {
              cooldownFrames = this.getRespawnCooldownFrames(worm);
              cooldownTotal = worm.rt || cooldownFrames;
              cooldownSec = this.getRespawnCooldownSeconds(worm);
            }
          }
          if (progress > 1) progress = 1;
          var pct = Math.round(100 * progress);
          var energyPct = Math.round(100 * Math.max(0, Math.min(1, energy)));
          var powerBadge = players[i].getElementsByClassName('power-badge')[0];
          if (powerBadge) {
            powerBadge.setAttribute('data-power', String(powerup));
            var powerFill = powerBadge.getElementsByClassName('power-fill')[0];
            if (powerFill) {
              powerFill.style.height = (powerup > 0 ? energyPct : 0) + '%';
            }
            var powerDef = this.powers[powerup];
            var isReady = Boolean(
              powerup > 0 && powerDef && energy >= powerDef.activation
            );
            powerBadge.classList.toggle('ready', isReady);
            powerBadge.classList.toggle('active', usingPower);
            var powerLabel =
              powerup > 0 && powerDef
                ? powerDef.name.charAt(0).toUpperCase() +
                  powerDef.name.slice(1) +
                  ' (' +
                  energyPct +
                  '%)'
                : 'No powerup';
            if (powerBadge.title !== powerLabel) {
              powerBadge.title = powerLabel;
            }
          }
          var meterEl = players[i].getElementsByClassName('length-meter')[0];
          var pbar = players[i].getElementsByClassName('bar')[0];
          var pctEl = players[i].getElementsByClassName('length-pct')[0];
          var onCooldown = Boolean(isDead && cooldownSec > 0);
          if (onCooldown) {
            var cdPct = cooldownTotal > 0
              ? Math.max(0, Math.min(100, Math.round((100 * cooldownFrames) / cooldownTotal)))
              : 100;
            if (pbar) {
              pbar.style.width = cdPct + '%';
            }
            if (pctEl) {
              pctEl.textContent = cooldownSec + 's';
            }
            if (meterEl) {
              var cdTitle = 'Respawn in ' + cooldownSec + 's (repeated quick deaths increase wait time)';
              if (meterEl.title !== cdTitle) meterEl.title = cdTitle;
            }
          } else {
            if (pbar) {
              pbar.style.width = pct + '%';
            }
            if (pctEl) {
              pctEl.textContent = pct + '%';
            }
            if (meterEl && meterEl.title) {
              meterEl.title = '';
            }
          }
          players[i].classList.toggle('dead', isDead);
          players[i].classList.toggle('respawn-cooldown', onCooldown);
          players[i].progress = progress;
        }
        if (i > 0 && playerScore(players[i - 1]) < playerScore(players[i]))
          inorder = false;
      }
      if (!inorder) {
        players.sort(function(a, b) {
          return playerScore(b) - playerScore(a);
        });
        for (var i = 0; i < players.length; i++)
          players[i].parentNode.removeChild(players[i]);
        for (var i = 0; i < players.length; i++)
          parentNode.appendChild(players[i]);
      }
    },

    connectGame: function(roomId) {
      void this.enterRoom_({ roomId: roomId });
    },

    connectGameByCode: function(code) {
      void this.enterRoom_({ code: code });
    },

    getActiveLocalWorms_: function() {
      var list = [];
      for (var i = 0; i < this.localPlayers_.length; i++) {
        if (this.localPlayers_[i].w >= 0) {
          var nameEl = $('name' + i);
          var phone = this.localPlayers_[i].phone;
          var name = phone ? phone.wormName : nameEl ? nameEl.value : 'Player';
          list.push([i, this.localPlayers_[i].w, name]);
        }
      }
      return list;
    },

    resolveRoomSpeed_: function(room, fallbackSpeed) {
      if (fallbackSpeed !== undefined && isFinite(fallbackSpeed)) {
        return fallbackSpeed;
      }
      if (this.activeState_) {
        var fromState = this.activeState_.config.speed.get();
        if (typeof fromState === 'number' && isFinite(fromState)) {
          return fromState;
        }
      }
      return parseRoomSpeed(room.room.description, 4) / 10;
    },

    handleHostStatusChange_: function(status) {
      var room = this.activeRoom_;
      if (!room || !room.isBroadcaster) return;
      var desc = formatRoomMetadata({
        speed: status.speed * 10,
        level: status.level + 1,
        playing: status.activeWorms,
      });
      if (desc === this.lastPublishedDescription_) return;
      this.lastPublishedDescription_ = desc;
      room.description.set(desc).catch(function() {});
    },

    startBroadcasterHost_: function(room, speed, initialState) {
      var self = this;
      this.lastPublishedDescription_ = null;
      this.hostTransport_ = new LobbyServerTransport(room);
      window.server = new wormy.Server(
        this.hostTransport_,
        room.room.name,
        speed,
        {
          clockNow: function() {
            return room.now();
          },
          initialState: initialState,
          onStatusChange: function(status) {
            self.handleHostStatusChange_(status);
          },
        }
      );
      var localAlias =
        (lobbyClient.session &&
          lobbyClient.session.user &&
          (lobbyClient.session.user.alias || lobbyClient.session.user.username)) ||
        '';
      return this.hostTransport_.createLocalConnection(room.userId, localAlias);
    },

    enterRoom_: async function(joinOptions, initialSpeed) {
      if (!lobbyClient.session) {
        this.showLobbyError_('Please sign in first.');
        return;
      }
      if (this.activeRoom_) {
        await this.disconnect();
      }
      this.showLobbyError_('');
      this.showDialog($('loading'));
      try {
        var room = await lobbyClient.joinRoom(joinOptions);
        var state = room.defineState({ config: { speed: 0.4 } });
        this.activeRoom_ = room;
        this.activeState_ = state;
        // Drive Wormy's game clock from Lobby's synchronized server clock.
        this.setClock(function() {
          return room.now();
        });

        var self = this;
        this.roomUnsubs_ = [
          room.onBroadcasterChange(function(broadcasterId, epoch) {
            void self.handleBroadcasterChange_(broadcasterId, epoch);
          }),
          room.onConnectionChange(function(ev) {
            self.updateConnectionBadge_(ev);
            if (ev.status === 'reconnecting') {
              self.wasReconnecting_ = true;
            } else if (ev.status === 'connected' && self.wasReconnecting_) {
              self.wasReconnecting_ = false;
              if (!room.isBroadcaster && self.socket) {
                var activeWorms = self.getActiveLocalWorms_();
                if (activeWorms.length > 0) {
                  self.socket.emit('reclaim', activeWorms);
                } else {
                  self.socket.emit('load');
                }
              }
            }
          }),
          room.description.on(function() {
            self.updateRoomStatusBar_();
          }),
          room.mesh.onPeerReady(function() {
            self.syncConnectedPlayers_();
          }),
          room.mesh.onPeerLeft(function() {
            self.syncConnectedPlayers_();
          }),
          room.onPeerPingUpdate(function() {
            self.updatePeerPings_();
          }),
        ];
        if (room.voice && typeof room.voice.on === 'function') {
          this.roomUnsubs_.push(
            room.voice.on('statechange', function() {
              self.updateVoiceUi_();
              self.updateVoiceIndicators_();
              self.refreshVoiceVolumePopover_();
            }),
            room.voice.on('participants', function(peers) {
              self.handleVoiceParticipants_(peers);
            }),
            room.voice.on('level', function(rms, speaking, effectiveThreshold) {
              self.updateVoiceMeter_(rms, speaking, effectiveThreshold);
            })
          );
          if (typeof room.voice.getParticipants === 'function') {
            this.handleVoiceParticipants_(room.voice.getParticipants());
          }
        }

        setRoomCodeInUrl(room.room.code || null);
        this.updateRoomStatusBar_();
        this.updateConnectionBadge_({
          status: room.connectionStatus,
          attempt: 0,
        });
        this.syncConnectedPlayers_();
        void this.applyVoiceSettings_();

        if (room.isBroadcaster) {
          var speed = this.resolveRoomSpeed_(room, initialSpeed);
          state.ordered.config.set({ speed: speed }).catch(function() {});
          var localConn = this.startBroadcasterHost_(room, speed, null);
          this.connectClient(localConn);
        } else {
          if (typeof room.waitForBroadcaster === 'function') {
            await room.waitForBroadcaster();
          } else if (room.broadcasterClientId) {
            await room.waitForMesh([room.broadcasterClientId]);
          }
          if (this.activeRoom_ !== room) return;
          if (this.connection_) {
            // Connection already established by handleBroadcasterChange_ during wait.
            if (this.dialog === $('connecting')) {
              this.hideDialog();
            }
            return;
          }
          if (room.isBroadcaster) {
            // Promoted while waiting for mesh!
            var promotedSpeed = this.resolveRoomSpeed_(room, initialSpeed);
            state.ordered.config.set({ speed: promotedSpeed }).catch(function() {});
            var promotedConn = this.startBroadcasterHost_(
              room,
              promotedSpeed,
              null
            );
            this.connectClient(promotedConn);
          } else {
            this.connectClient(new LobbyClientConnection(room));
          }
        }
      } catch (err) {
        setRoomCodeInUrl(null);
        await this.disconnect();
        this.showLobbyError_(err && err.message ? err.message : String(err));
      }
    },

    handleBroadcasterChange_: async function(broadcasterId, _epoch) {
      var room = this.activeRoom_;
      if (!room) return;
      this.updateRoomStatusBar_();
      this.updatePeerPings_();

      if (room.isBroadcaster) {
        if (window.server) return;
        var hadConnection = Boolean(this.connection_);
        // Take over hosting from the client's current live simulation state!
        var reclaimedWorms = this.getActiveLocalWorms_();
        var snapshot =
          this.state_ && this.baseGameState_ && !this.oos
            ? {
                level: this.level,
                gameInterval: this.gameInterval,
                frame: this.frame,
                gameStartTime: this.gameStartTime_,
                baseGameState: this.baseGameState_,
                moves: this.moves_,
                state: this.state_,
              }
            : null;
        this.teardownTransport_();
        var speed = this.resolveRoomSpeed_(room);
        var localConn = this.startBroadcasterHost_(room, speed, snapshot);
        if (!hadConnection || this.dialog === $('connecting')) {
          this.connectClient(localConn);
        } else {
          this.attachConnection_(localConn, true, reclaimedWorms);
        }
      } else if (broadcasterId) {
        var prevWorms = this.getActiveLocalWorms_();
        var wasHosting = Boolean(window.server);
        if (wasHosting) {
          this.teardownTransport_();
        }
        if (typeof room.waitForBroadcaster === 'function') {
          await room.waitForBroadcaster();
        } else {
          await room.waitForMesh([broadcasterId]);
        }
        if (this.activeRoom_ !== room || room.isBroadcaster) return;
        if (!this.connection_ || this.dialog === $('connecting')) {
          this.connectClient(new LobbyClientConnection(room));
        } else if (wasHosting) {
          this.attachConnection_(new LobbyClientConnection(room), true, prevWorms);
        } else if (this.socket) {
          if (prevWorms.length > 0) {
            this.socket.emit('reclaim', prevWorms);
          } else {
            this.socket.emit('load');
          }
        }
      }
    },

    connectClient: function(connection) {
      this.hideDialog();
      var self = this;
      setTimeout(function() {
        if (!self.activeRoom_ || self.dialog) return;
        for (var i = 0; i < self.localPlayers_.length; i++) {
          if (self.localPlayers_[i].w >= 0) return;
        }
        self.showDialog($('instructions'), true);
      }, 200);
      this.attachConnection_(connection, false, []);
    },

    attachConnection_: function(connection, preserveLocalPlayers, reclaimedWorms) {
      this.connection_ = connection;
      this.socket = new SocketAdapter(this.connection_);
      if (!preserveLocalPlayers) {
        for (var i = 0; i < this.localPlayers_.length; i++)
          this.localPlayers_[i].w = -1;
      }

      var self = this;
      this.socket.on('load', function(data) {
        self.stop();
        self.frame = data.f;
        self.gameStartTime_ = data.st;
        if (data.i) {
          self.gameInterval = data.i;
        }
        self.reset(data.s);
        self.resetSoundTracking_();
        if (self.fx_) {
          self.fx_.clear();
        }
        for (var l = 0; l < self.localPlayers_.length; l++) {
          self.resetTurnQueue_(l);
        }
        self.layout();
        self.resetPlayers(data.p);
        self.updateRoomStatusBar_();
        self.oos = false;
        self.start();
      });
      this.socket.on('control', function(data) {
        self.takeControl(data[0], data[1]);
      });
      this.socket.on('c', function(data) {
        if (data.t == 'j') {
          self.playerJoined(data.p, data.n, data.u);
        } else if (data.t == 'q') {
          self.playerQuit(data.p);
        }
      });
      this.socket.on('d', bind(this, this.eventReceived));
      if (reclaimedWorms && reclaimedWorms.length > 0) {
        this.socket.emit('reclaim', reclaimedWorms);
      } else {
        this.socket.emit('load');
      }
      this.updatePeerPings_();
    },

    eventReceived: function(evt) {
      if (!this.addEvent(evt)) {
        var now = performance.now();
        if (!this.oos || now - this.lastOosTime_ > 1000) {
          console.log(
            'out of sync (local f# ' + this.frame + ', evt f# ' + evt.f + ')'
          );
          this.socket.emit('oos', [this.frame, evt.f]);
          this.oos = true;
          this.lastOosTime_ = now;
        }
      }
    },

    layout: function() {
      this.canvasState = null;
      var w = document.body.clientWidth;
      var h = document.body.clientHeight;
      var minPanelHeight = 86;

      var canvasSize = this.computeViewingSize(w, h - minPanelHeight);
      var devicePixelRatio = 1;
      if (window.devicePixelRatio) {
        var ctx = this.canvas.getContext('2d');
        devicePixelRatio = window.devicePixelRatio;
        if (ctx.webkitBackingStorePixelRatio) {
          devicePixelRatio =
              devicePixelRatio / ctx.webkitBackingStorePixelRatio;
        }
      }
      this.canvas.setAttribute('width', canvasSize[0] * devicePixelRatio);
      this.canvas.setAttribute('height', canvasSize[1] * devicePixelRatio);
      this.canvas.style.width = canvasSize[0] + 'px';
      this.canvas.style.height = canvasSize[1] + 'px';
      this.canvas.style.marginLeft = ((w - canvasSize[0]) / 2) + 'px';
      var panelHeight = h - canvasSize[1];
      this.panel.style.height = panelHeight + 'px';
      this.requestDraw();
    },

    computeViewingSize: function(w, h) {
      // We can't compute the size until the level is loaded.
      if (!this.state_ || !this.state_.l)
        return [w, h];

      var x1 = 0;
      var x2 = this.state_.l[0].length;
      var y1 = 0;
      var y2 = this.state_.l.length;

      var blockSize = Math.floor(Math.min(
          w / (x2 - x1),
          h / (y2 - y1)));
      return [(x2 - x1) * blockSize, (y2 - y1) * blockSize];
    },

    redraw: function(skipScores) {
      this.drawRequested = false;
      var x1 = 0;
      var x2 = this.state_.l[0].length;
      var y1 = 0;
      var y2 = this.state_.l.length;

      var w = this.canvas.getAttribute('width');
      var h = this.canvas.getAttribute('height');

      var blockSize = Math.floor(Math.min(
          w / (x2 - x1),
          h / (y2 - y1)));
      var dx = Math.floor((w - blockSize*(x2 - x1)) / 2);
      var dy = Math.floor((h - blockSize*(y2 - y1)) / 2);
      var ctx = this.canvas.getContext("2d");

      this.draw(ctx, this.state_,
                this.flags.retro ? null : this.spriteSheet,
                x1, y1, x2, y2, dx, dy, blockSize);
      // Minimap eventually?
      // this.draw(this.baseGameState_, 0, 0, 80, 50, 80, 50);
      if (skipScores !== true) {
        this.updateScores();
      }
    },

    isWormBlinking_: function(wormIndex, stateF) {
      var stepInterval = this.moveInterval || 2;
      var moveStep = Math.floor(stateF / stepInterval);
      var msPerStep = Math.max(16, (this.gameInterval || 85) * stepInterval);
      var minSteps = Math.max(10, Math.round(5000 / msPerStep));
      var maxSteps = Math.max(minSteps + 1, Math.round(10000 / msPerStep));
      var level = typeof this.level === 'number' ? this.level : 0;
      var key = level + '|' + minSteps + '|' + maxSteps;
      var seed = (level + 1) * 1009 + (wormIndex + 1) * 9176;

      function nextDelta(idx) {
        var h = ((seed * 374761393) ^ (idx * 668265263)) | 0;
        h = Math.imul
          ? Math.imul(h ^ (h >>> 13), 1274126177)
          : ((h ^ (h >>> 13)) * 1274126177) | 0;
        var r = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        return minSteps + Math.floor(r * (maxSteps - minSteps + 1));
      }

      var entry = this.blinkCache_[wormIndex];
      if (!entry || entry.key !== key || moveStep < entry.prevStep) {
        entry = {
          key: key,
          index: 0,
          prevStep: 0,
          nextStep: nextDelta(0),
        };
        this.blinkCache_[wormIndex] = entry;
      }
      while (entry.nextStep < moveStep) {
        entry.prevStep = entry.nextStep;
        entry.index++;
        entry.nextStep += nextDelta(entry.index);
      }
      return moveStep === entry.nextStep;
    },

    drawSprite: function(ctx, spriteSheet, blockSize, spriteX, spriteY, blockX, blockY) {
      ctx.drawImage(spriteSheet,
        spriteX * spriteSize, spriteY * spriteSize, spriteSize, spriteSize,
        blockX * blockSize, blockY * blockSize, blockSize, blockSize);
    },

    drawTileGrid_: function(ctx, col, row, blockSize) {
      if (!this.settings_ || !this.settings_.gridLines) return;
      var x = col * blockSize;
      var y = row * blockSize;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      if (row > 0) {
        ctx.fillRect(x, y, blockSize, 1);
      }
      if (col > 0) {
        var topOffset = row > 0 ? 1 : 0;
        ctx.fillRect(x, y + topOffset, 1, blockSize - topOffset);
      }
    },

    ensureBackgroundCanvas_: function(state, spriteSheet, x1, y1, x2, y2, dx, dy, blockSize, w, h) {
      var bgKey = [
        this.level,
        w,
        h,
        dx,
        dy,
        blockSize,
        spriteSheet ? 1 : 0,
        this.settings_ && this.settings_.gridLines ? 1 : 0,
      ].join('|');
      if (this.bgCanvas_ && this.canvasState && this.bgKey_ === bgKey) {
        return this.bgCanvas_;
      }
      if (!this.bgCanvas_) {
        this.bgCanvas_ = document.createElement('canvas');
      }
      this.bgCanvas_.width = w;
      this.bgCanvas_.height = h;
      var bgCtx = this.bgCanvas_.getContext('2d');
      bgCtx.clearRect(0, 0, w, h);
      bgCtx.save();
      bgCtx.translate(dx, dy);
      if (spriteSheet) {
        for (var i = 0; i < x2 - x1; i++) {
          for (var j = 0; j < y2 - y1; j++) {
            var s = state.l[y1 + j][x1 + i][1];
            this.drawSprite(bgCtx, spriteSheet, blockSize, s == 1 ? 1 : 0, 0, i, j);
            this.drawTileGrid_(bgCtx, i, j, blockSize);
          }
        }
      } else {
        for (var i = 0; i < x2 - x1; i++) {
          for (var j = 0; j < y2 - y1; j++) {
            var s = state.l[y1 + j][x1 + i][1];
            bgCtx.fillStyle = drawStyle[s == 1 ? 1 : 0];
            bgCtx.fillRect(i * blockSize, j * blockSize, blockSize, blockSize);
            this.drawTileGrid_(bgCtx, i, j, blockSize);
          }
        }
      }
      bgCtx.restore();
      this.bgKey_ = bgKey;
      this.canvasState = true;
      return this.bgCanvas_;
    },

    draw: function(ctx, state, spriteSheet, x1, y1, x2, y2, dx, dy, blockSize) {
      var w = ctx.canvas.width;
      var h = ctx.canvas.height;
      var bg = this.ensureBackgroundCanvas_(
        state,
        spriteSheet,
        x1,
        y1,
        x2,
        y2,
        dx,
        dy,
        blockSize,
        w,
        h
      );

      // Blit pristine pre-rendered background each frame so effects/particles can
      // never leave permanent damage or artifacts on adjacent tiles.
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bg, 0, 0);

      ctx.translate(dx, dy);
      ctx.beginPath();
      ctx.rect(0, 0, (x2 - x1) * blockSize, (y2 - y1) * blockSize);
      ctx.clip();

      if (spriteSheet) {
        // Draw underground worms (layer 0), then disturbed ground & chasms,
        // then food and surface worms (layer 1), then extra particle/lightning fx.
        for (var layer = 0; layer < 2; layer++) {
          if (layer == 1) {
            ctx.globalAlpha = 1;
            if (this.fx_) {
              this.fx_.drawGroundEffects(ctx, state, blockSize);
            }
            for (var f = 0; f < state.food.length; f++) {
              this.drawSprite(ctx, spriteSheet, blockSize, 5, (1 + state.food[f][2]), state.food[f][1], state.food[f][0]);
            }
          }
          ctx.globalAlpha = layer == 0 ? 0.3 : 1;
          for (var i = 0; i < state.p.length; i++) {
            for (var j = 0; j < state.p[i].t.length; j++) {
              if (state.p[i].t[j][2] != layer)
                continue;
              ctx.save();
              ctx.translate(state.p[i].t[j][1] * blockSize + blockSize/2,
                            state.p[i].t[j][0] * blockSize + blockSize/2);
              var rotate = state.p[i].t[j][3];
              var sprite = 1;
              if (j == 0) {
                // If we are greater than 1 length, use rotation from previous
                // piece to avoid continuity problems.
                if (state.p[i].t.length > j + 1) {
                  rotate = state.p[i].t[j + 1][3];
                }
                if (rotate == 3)
                  ctx.scale(1, -1);
                if (state.p[i].s == 0)
                  sprite = this.isWormBlinking_(i, state.f) ? 6 : 3;
                else
                  sprite = 4;
              } else if (j == state.p[i].t.length - 1) {
                if (state.p[i].p == 3 && state.p[i].s == 0) {
                  // Reverse ability: closed-eye head while charging, half-open eye
                  // once charged enough to activate, waking into full head on reverse.
                  var revActivation = this.powers[3] ? this.powers[3].activation : 1;
                  sprite = state.p[i].e >= revActivation ? 7 : 6;
                  rotate = (rotate + 2) % 4;
                  if (rotate == 3)
                    ctx.scale(1, -1);
                } else {
                  sprite = 0;
                }
              } else if (state.p[i].t[j + 1][3] != state.p[i].t[j][3]) {
                sprite = 2;
                if ((state.p[i].t[j][3] + 1) % 4 ==
                        state.p[i].t[j + 1][3])
                  rotate += 1;
                else
                  rotate += 2;
              }
              ctx.rotate(Math.PI / 2 * rotate);
              // As a special case we draw the tail sprite under the head for
              // length 1 to avoid a discontinuous snake.
              if (state.p[i].t.length == 1) {
                if (state.p[i].p == 3 && state.p[i].s == 0) {
                  var revAct1 = this.powers[3] ? this.powers[3].activation : 1;
                  ctx.save();
                  ctx.translate(0, blockSize);
                  ctx.rotate(Math.PI);
                  this.drawSprite(ctx, spriteSheet, blockSize,
                                 state.p[i].e >= revAct1 ? 7 : 6, (2 + i),
                                 -0.5, -0.5);
                  ctx.restore();
                } else {
                  this.drawSprite(ctx, spriteSheet, blockSize,
                                 0, (2 + i), // Player
                                 -0.5, 0.5);
                }
              }
              this.drawSprite(ctx, spriteSheet, blockSize,
                            sprite, (2 + i), // Player
                            -0.5, -0.5);
              if (this.fx_) {
                this.fx_.drawWormSegmentOverlay(ctx, state.p[i], j, blockSize);
              }
              ctx.restore();
            }
          }
        }
        ctx.globalAlpha = 1;
        if (this.fx_) {
          this.fx_.drawBurrowRoofs(ctx, state, blockSize);
          this.fx_.drawExtraEffects(
            ctx,
            state,
            blockSize,
            Boolean(this.settings_.visualEffects)
          );
        }
      } else {
        // Retro mode: solid color blocks only, no special effects.
        for (var f = 0; f < state.food.length; f++) {
          ctx.fillStyle = foodDrawStyle[state.food[f][2] || 0] || drawStyle[2];
          ctx.fillRect(state.food[f][1] * blockSize,
                       state.food[f][0] * blockSize,
                       blockSize,
                       blockSize);
        }
        for (var layer = 0; layer < 2; layer++) {
          ctx.globalAlpha = layer == 0 ? 0.3 : 1;
          for (var i = 0; i < state.p.length; i++) {
            ctx.fillStyle = drawStyle[3 + i] || '#fff';
            for (var j = 0; j < state.p[i].t.length; j++) {
              if (state.p[i].t[j][2] != layer)
                continue;
              ctx.fillRect(state.p[i].t[j][1] * blockSize,
                           state.p[i].t[j][0] * blockSize,
                           blockSize,
                           blockSize);
            }
          }
        }
      }
      ctx.restore();
    },

  });

  return Client;
}();

document.addEventListener('DOMContentLoaded', function() {
  window.client = new wormy.Client();
});
