/**
 * Procedural Web Audio sound effects for Wormy.
 *
 * Provides short, distinct synthesized effects for eating food and activating
 * each powerup (speed, burrow, reverse, freeze/pause), plus smooth ongoing
 * loops while speed, burrow, or freeze powers are active.
 */
wormy.SoundEngine = function() {
  var AudioCtx = window.AudioContext || window.webkitAudioContext;

  function clamp(val, min, max) {
    if (!isFinite(val)) return min;
    return Math.min(max, Math.max(min, val));
  }

  function SoundEngine(options) {
    var opts = options || {};
    this.enabled_ = opts.enabled !== undefined ? Boolean(opts.enabled) : true;
    this.ctx_ = null;
    this.masterGain_ = null;
    this.noiseBuffer_ = null;
    this.ongoing_ = {};
  }

  SoundEngine.prototype = {
    isSupported: function() {
      return Boolean(AudioCtx);
    },

    isEnabled: function() {
      return this.enabled_;
    },

    setEnabled: function(enabled) {
      this.enabled_ = Boolean(enabled);
      if (!this.enabled_) {
        this.stopAllOngoing();
      } else {
        this.unlock();
      }
    },

    ensureContext_: function() {
      if (!AudioCtx) return null;
      if (!this.ctx_) {
        try {
          this.ctx_ = new AudioCtx();
          this.masterGain_ = this.ctx_.createGain();
          this.masterGain_.gain.value = 0.45;
          this.masterGain_.connect(this.ctx_.destination);
        } catch (e) {
          this.ctx_ = null;
          this.masterGain_ = null;
          return null;
        }
      }
      return this.ctx_;
    },

    unlock: function() {
      if (!this.enabled_) return;
      var ctx = this.ensureContext_();
      if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try {
          var p = ctx.resume();
          if (p && typeof p.catch === 'function') {
            p.catch(function() {});
          }
        } catch (e) {
          // Ignore autoplay restriction errors before user gesture.
        }
      }
    },

    getReadyContext_: function() {
      if (!this.enabled_) return null;
      var ctx = this.ensureContext_();
      if (!ctx || !this.masterGain_) return null;
      if (ctx.state === 'suspended') {
        this.unlock();
        if (ctx.state !== 'running') return null;
      }
      return ctx;
    },

    getNoiseBuffer_: function(ctx) {
      if (this.noiseBuffer_ && this.noiseBuffer_.sampleRate === ctx.sampleRate) {
        return this.noiseBuffer_;
      }
      var length = Math.floor(ctx.sampleRate * 1.5);
      var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      var data = buffer.getChannelData(0);
      // Warm brown/pink-ish filtered noise for subterranean digging rumble.
      var last = 0;
      for (var i = 0; i < length; i++) {
        var white = Math.random() * 2 - 1;
        last = (last + 0.08 * white) / 1.08;
        data[i] = clamp(last * 3.2, -1, 1);
      }
      this.noiseBuffer_ = buffer;
      return buffer;
    },

    /**
     * Short, bright arcade chomp/pop when eating a food pellet.
     * Adds a quick upper sparkle note if the pellet granted a new powerup.
     */
    playEat: function(isPowerup, volumeScale) {
      var ctx = this.getReadyContext_();
      if (!ctx) return;
      var vol = clamp(volumeScale !== undefined ? volumeScale : 1, 0, 1);
      if (vol <= 0) return;

      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.045);
      if (isPowerup) {
        osc.frequency.setValueAtTime(880, now + 0.055);
        osc.frequency.exponentialRampToValueAtTime(1175, now + 0.115);
      }

      var dur = isPowerup ? 0.13 : 0.095;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.55 * vol, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(gain);
      gain.connect(this.masterGain_);
      osc.start(now);
      osc.stop(now + dur + 0.01);
    },

    /**
     * Upbeat short arpeggio when a worm starts (spawns or revives).
     */
    playSpawn: function(volumeScale) {
      var ctx = this.getReadyContext_();
      if (!ctx) return;
      var vol = clamp(volumeScale !== undefined ? volumeScale : 1, 0, 1);
      if (vol <= 0) return;

      var now = ctx.currentTime;
      var notes = [523.25, 659.25, 783.99]; // C5, E5, G5
      var stepDur = 0.055;
      for (var i = 0; i < notes.length; i++) {
        var t = now + i * stepDur;
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(notes[i], t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.32 * vol, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);

        osc.connect(gain);
        gain.connect(this.masterGain_);
        osc.start(t);
        osc.stop(t + 0.095);
      }
    },

    /**
     * Punchy low crash/thud when a worm crashes into a wall or worm.
     */
    playCrash: function(volumeScale) {
      var ctx = this.getReadyContext_();
      if (!ctx) return;
      var vol = clamp(volumeScale !== undefined ? volumeScale : 1, 0, 1);
      if (vol <= 0) return;

      var now = ctx.currentTime;

      var osc = ctx.createOscillator();
      var oscFilter = ctx.createBiquadFilter();
      var oscGain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(46, now + 0.21);

      oscFilter.type = 'lowpass';
      oscFilter.frequency.setValueAtTime(460, now);
      oscFilter.frequency.exponentialRampToValueAtTime(120, now + 0.21);

      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.linearRampToValueAtTime(0.45 * vol, now + 0.008);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.23);

      osc.connect(oscFilter);
      oscFilter.connect(oscGain);
      oscGain.connect(this.masterGain_);
      osc.start(now);
      osc.stop(now + 0.24);

      var noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer_(ctx);
      var noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(950, now);
      noiseFilter.frequency.exponentialRampToValueAtTime(140, now + 0.19);

      var noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(0.42 * vol, now + 0.006);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this.masterGain_);
      noise.start(now, Math.random() * 0.5, 0.22);
    },

    /**
     * Short, distinct activation sound for each powerup:
     *  1 = speed, 2 = burrow, 3 = reverse, 4 = freeze/pause
     */
    playPowerActivate: function(powerId, volumeScale) {
      var ctx = this.getReadyContext_();
      if (!ctx) return;
      var vol = clamp(volumeScale !== undefined ? volumeScale : 1, 0, 1);
      if (vol <= 0) return;

      if (powerId === 1) {
        this.playSpeedActivate_(ctx, vol);
      } else if (powerId === 2) {
        this.playBurrowActivate_(ctx, vol);
      } else if (powerId === 3) {
        this.playReverseActivate_(ctx, vol);
      } else if (powerId === 4) {
        this.playFreezeActivate_(ctx, vol);
      }
    },

    playSpeedActivate_: function(ctx, vol) {
      // Subtle, breezy upward boost sweep.
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var filter = ctx.createBiquadFilter();
      var gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.11);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);
      filter.frequency.exponentialRampToValueAtTime(1400, now + 0.11);
      filter.Q.value = 0.8;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.24 * vol, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain_);
      osc.start(now);
      osc.stop(now + 0.14);
    },

    playBurrowActivate_: function(ctx, vol) {
      // Subterranean downward plunge thump + gritty dirt crunch.
      var now = ctx.currentTime;

      var osc = ctx.createOscillator();
      var oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.14);

      oscGain.gain.setValueAtTime(0.0001, now);
      oscGain.gain.linearRampToValueAtTime(0.55 * vol, now + 0.01);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      osc.connect(oscGain);
      oscGain.connect(this.masterGain_);
      osc.start(now);
      osc.stop(now + 0.17);

      var noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer_(ctx);
      var filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(480, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 0.14);
      filter.Q.value = 1.4;

      var noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.0001, now);
      noiseGain.gain.linearRampToValueAtTime(0.5 * vol, now + 0.015);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.masterGain_);
      noise.start(now, Math.random() * 0.5, 0.18);
    },

    playReverseActivate_: function(ctx, vol) {
      // Snappy down-then-up u-turn / rewind zip.
      var now = ctx.currentTime;

      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(700, now);
      osc.frequency.exponentialRampToValueAtTime(280, now + 0.065);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.145);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.52 * vol, now + 0.01);
      gain.gain.setValueAtTime(0.45 * vol, now + 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

      osc.connect(gain);
      gain.connect(this.masterGain_);
      osc.start(now);
      osc.stop(now + 0.17);

      // Subtle square-wave accent at the reversal pivot.
      var accent = ctx.createOscillator();
      var accentGain = ctx.createGain();
      accent.type = 'square';
      accent.frequency.setValueAtTime(440, now + 0.06);
      accent.frequency.exponentialRampToValueAtTime(880, now + 0.13);

      accentGain.gain.setValueAtTime(0.0001, now + 0.06);
      accentGain.gain.linearRampToValueAtTime(0.16 * vol, now + 0.07);
      accentGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

      accent.connect(accentGain);
      accentGain.connect(this.masterGain_);
      accent.start(now + 0.06);
      accent.stop(now + 0.16);
    },

    playFreezeActivate_: function(ctx, vol) {
      // Crisp crystalline time-stop chime + brief braking dip.
      var now = ctx.currentTime;

      var freqs = [1046.5, 1567.98]; // C6 + G6
      for (var i = 0; i < freqs.length; i++) {
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freqs[i], now);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.985, now + 0.18);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime((i === 0 ? 0.34 : 0.22) * vol, now + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);

        osc.connect(gain);
        gain.connect(this.masterGain_);
        osc.start(now);
        osc.stop(now + 0.2);
      }

      var brake = ctx.createOscillator();
      var brakeGain = ctx.createGain();
      brake.type = 'triangle';
      brake.frequency.setValueAtTime(360, now);
      brake.frequency.exponentialRampToValueAtTime(140, now + 0.09);

      brakeGain.gain.setValueAtTime(0.0001, now);
      brakeGain.gain.linearRampToValueAtTime(0.24 * vol, now + 0.008);
      brakeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

      brake.connect(brakeGain);
      brakeGain.connect(this.masterGain_);
      brake.start(now);
      brake.stop(now + 0.11);
    },

    /**
     * Synchronizes ongoing looping sounds for active powers:
     *   activeMap = { 1: number|bool (speed), 2: number|bool (burrow), 4: number|bool (freeze) }
     * Numeric values in (0..1] scale the ongoing loop volume so both local
     * (1.0) and remote (e.g. 0.65) powerups are audible.
     */
    syncOngoingPowers: function(activeMap) {
      var ctx = this.getReadyContext_();
      if (!ctx) {
        this.stopAllOngoing();
        return;
      }
      var ongoingIds = [1, 2, 4];
      for (var i = 0; i < ongoingIds.length; i++) {
        var pid = ongoingIds[i];
        var raw = activeMap ? activeMap[pid] : 0;
        var level =
          typeof raw === 'number'
            ? clamp(raw, 0, 1)
            : raw
            ? 1
            : 0;
        if (level > 0 && !this.ongoing_[pid]) {
          this.startOngoing_(ctx, pid, level);
        } else if (level > 0 && this.ongoing_[pid]) {
          this.ongoing_[pid].setLevel(level);
        } else if (level <= 0 && this.ongoing_[pid]) {
          this.stopOngoing_(pid);
        }
      }
    },

    startOngoing_: function(ctx, powerId, level) {
      var handle = null;
      if (powerId === 1) {
        handle = this.createSpeedLoop_(ctx, level);
      } else if (powerId === 2) {
        handle = this.createBurrowLoop_(ctx, level);
      } else if (powerId === 4) {
        handle = this.createFreezeLoop_(ctx, level);
      }
      if (handle) {
        this.ongoing_[powerId] = handle;
      }
    },

    stopOngoing_: function(powerId) {
      var handle = this.ongoing_[powerId];
      if (!handle) return;
      delete this.ongoing_[powerId];
      handle.stop();
    },

    stopAllOngoing: function() {
      for (var key in this.ongoing_) {
        if (Object.prototype.hasOwnProperty.call(this.ongoing_, key)) {
          this.ongoing_[key].stop();
          delete this.ongoing_[key];
        }
      }
    },

    createLoopHandle_: function(ctx, outGain, baseGain, initialLevel, stoppables, nodes) {
      var now = ctx.currentTime;
      var currentLevel = clamp(initialLevel !== undefined ? initialLevel : 1, 0, 1);
      outGain.gain.setValueAtTime(0.0001, now);
      outGain.gain.linearRampToValueAtTime(
        Math.max(0.0001, baseGain * currentLevel),
        now + 0.05
      );
      var stopped = false;
      return {
        setLevel: function(nextLevel) {
          if (stopped) return;
          var clamped = clamp(nextLevel, 0, 1);
          if (Math.abs(clamped - currentLevel) < 0.01) return;
          currentLevel = clamped;
          try {
            var t = ctx.currentTime;
            outGain.gain.cancelScheduledValues(t);
            outGain.gain.setValueAtTime(Math.max(0.0001, outGain.gain.value), t);
            outGain.gain.linearRampToValueAtTime(
              Math.max(0.0001, baseGain * currentLevel),
              t + 0.05
            );
          } catch (e) {
            // Ignore audio param errors.
          }
        },
        stop: function() {
          if (stopped) return;
          stopped = true;
          try {
            var t = ctx.currentTime;
            outGain.gain.cancelScheduledValues(t);
            outGain.gain.setValueAtTime(Math.max(0.0001, outGain.gain.value), t);
            outGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
            var endAt = t + 0.07;
            for (var i = 0; i < stoppables.length; i++) {
              try {
                stoppables[i].stop(endAt);
              } catch (e) {
                // Already stopped.
              }
            }
            setTimeout(function() {
              for (var j = 0; j < nodes.length; j++) {
                try {
                  nodes[j].disconnect();
                } catch (e) {
                  // Ignore disconnect errors.
                }
              }
            }, 120);
          } catch (e) {
            // Ignore shutdown errors if context closed.
          }
        },
      };
    },

    createSpeedLoop_: function(ctx, level) {
      // Soft, airy pulsing speed hum.
      var now = ctx.currentTime;
      var osc1 = ctx.createOscillator();
      var osc2 = ctx.createOscillator();
      var osc2Gain = ctx.createGain();
      var filter = ctx.createBiquadFilter();
      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      var outGain = ctx.createGain();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(190, now);

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(380, now);
      osc2Gain.gain.setValueAtTime(0.35, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(460, now);
      filter.Q.value = 0.9;

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(9, now);
      lfoGain.gain.setValueAtTime(90, now);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      osc1.connect(filter);
      osc2.connect(osc2Gain);
      osc2Gain.connect(filter);
      filter.connect(outGain);
      outGain.connect(this.masterGain_);

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);

      return this.createLoopHandle_(
        ctx,
        outGain,
        0.085,
        level,
        [osc1, osc2, lfo],
        [osc1, osc2, osc2Gain, lfo, lfoGain, filter, outGain]
      );
    },

    createBurrowLoop_: function(ctx, level) {
      // Muffled subterranean digging rumble.
      var now = ctx.currentTime;
      var noise = ctx.createBufferSource();
      noise.buffer = this.getNoiseBuffer_(ctx);
      noise.loop = true;

      var filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(240, now);
      filter.Q.value = 1.4;

      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(6.5, now);
      lfoGain.gain.setValueAtTime(80, now);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      var sub = ctx.createOscillator();
      var subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(72, now);
      subGain.gain.setValueAtTime(0.35, now);

      var outGain = ctx.createGain();
      noise.connect(filter);
      filter.connect(outGain);
      sub.connect(subGain);
      subGain.connect(outGain);
      outGain.connect(this.masterGain_);

      noise.start(now);
      lfo.start(now);
      sub.start(now);

      return this.createLoopHandle_(
        ctx,
        outGain,
        0.26,
        level,
        [noise, lfo, sub],
        [noise, filter, lfo, lfoGain, sub, subGain, outGain]
      );
    },

    createFreezeLoop_: function(ctx, level) {
      // Shimmering suspended crystalline stasis hum.
      var now = ctx.currentTime;
      var osc1 = ctx.createOscillator();
      var osc2 = ctx.createOscillator();
      var osc2Gain = ctx.createGain();
      var tremoloGain = ctx.createGain();
      var lfo = ctx.createOscillator();
      var lfoGain = ctx.createGain();
      var outGain = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now); // C5

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(785.5, now); // G5 + slight shimmer detune
      osc2Gain.gain.setValueAtTime(0.6, now);

      tremoloGain.gain.setValueAtTime(0.8, now);
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(3.5, now);
      lfoGain.gain.setValueAtTime(0.2, now);

      lfo.connect(lfoGain);
      lfoGain.connect(tremoloGain.gain);

      osc1.connect(tremoloGain);
      osc2.connect(osc2Gain);
      osc2Gain.connect(tremoloGain);
      tremoloGain.connect(outGain);
      outGain.connect(this.masterGain_);

      osc1.start(now);
      osc2.start(now);
      lfo.start(now);

      return this.createLoopHandle_(
        ctx,
        outGain,
        0.12,
        level,
        [osc1, osc2, lfo],
        [osc1, osc2, osc2Gain, lfo, lfoGain, tremoloGain, outGain]
      );
    },
  };

  return SoundEngine;
}();
