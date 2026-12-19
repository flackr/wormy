/**
 * Visual effects renderer for Wormy powerups.
 *
 * Simple effects (always enabled):
 *  - Burrow (2): cave-mouth half-hole drawn on the surface tile just before
 *    going underground or just after resurfacing (dark pit underneath the worm,
 *    ground-textured earthen cave roof arching overtop of the worm), plus
 *    disturbed ground markings above underground segments.
 *  - Reverse (3): handled via closed-eye sleeping head sprite drawn as the tail.
 *  - Freeze (4): icy shine/glaze while actively frozen.
 *
 * Extra visual effects (toggled via "Visual effects" setting):
 *  - Speed (1): lightning bolts coursing along the worm's body (exaggerated when active).
 *  - Burrow (2): brownish square dirt pellets flying off from the worm's head & body.
 *  - Freeze (4): frost mist/crystals visibly wafting off the worm's body.
 */
wormy.VisualEffects = function() {
  var SPRITE_SIZE = 32;
  var MAX_PARTICLES = 280;
  var MAX_BOLTS = 32;
  var MOVE_VECTORS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // dx, dy for 0:Up, 1:Right, 2:Down, 3:Left

  var DIRT_COLORS = ['#6d3d18', '#522c10', '#8c5627', '#3f200a', '#7c4a21'];
  var FROST_COLORS = ['#e0f2fe', '#bae6fd', '#7dd3fc', '#ffffff'];

  function tileHash(row, col) {
    var h = (row * 374761393 + col * 668265263) ^ 0x5bd1e995;
    h = Math.imul ? Math.imul(h ^ (h >>> 13), 1274126177) : ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  /**
   * Returns 0 while energy < activation, then ramps smoothly up to 1.0
   * at Math.max(0.8, activation).
   */
  function getInactiveChargeIntensity(powerId, energy) {
    var powers = wormy.Game && wormy.Game.prototype && wormy.Game.prototype.powers;
    var activation =
      powers && powers[powerId] && typeof powers[powerId].activation === 'number'
        ? powers[powerId].activation
        : 0.2;
    if (energy < activation) return 0;
    var fullAt = Math.max(0.8, activation);
    if (energy >= fullAt || fullAt <= activation) return 1;
    var t = (energy - activation) / (fullAt - activation);
    return 0.2 + 0.8 * t;
  }

  /**
   * Builds a 48x32 half-hole sprite drawn UNDER the surface worm on the tile
   * where it enters or exits underground (oriented for movement UP: dir = 0,
   * moving toward y = 0). Shows the dark pit opening and dirt rim on the
   * forward half of the tile while leaving the back half transparent.
   */
  function buildHalfHoleSprite() {
    if (typeof document === 'undefined') return null;
    var canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = SPRITE_SIZE;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Outer fractured brown dirt rim arching around the hole mouth.
    ctx.fillStyle = '#472811';
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(46, 0);
    ctx.lineTo(45, 11);
    ctx.lineTo(40, 18);
    ctx.lineTo(32, 22);
    ctx.lineTo(24, 23);
    ctx.lineTo(16, 22);
    ctx.lineTo(8, 18);
    ctx.lineTo(3, 11);
    ctx.closePath();
    ctx.fill();

    // Deep dark pit cavity flush with the forward edge (y = 0).
    var grad = ctx.createLinearGradient(24, 20, 24, 0);
    grad.addColorStop(0, '#241206');
    grad.addColorStop(0.5, '#0d0501');
    grad.addColorStop(1, '#020100');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(5, 0);
    ctx.lineTo(43, 0);
    ctx.lineTo(42, 10);
    ctx.lineTo(37, 16);
    ctx.lineTo(30, 19);
    ctx.lineTo(18, 19);
    ctx.lineTo(11, 16);
    ctx.lineTo(6, 10);
    ctx.closePath();
    ctx.fill();

    // Sunlit earth lip along the curved rim + small radial soil cracks.
    ctx.strokeStyle = '#a47a4d';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(3, 11);
    ctx.lineTo(8, 18);
    ctx.lineTo(16, 22);
    ctx.lineTo(32, 22);
    ctx.lineTo(40, 18);
    ctx.lineTo(45, 11);
    ctx.stroke();

    ctx.strokeStyle = '#241307';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(4, 13); ctx.lineTo(0, 17);
    ctx.moveTo(9, 19); ctx.lineTo(5, 25);
    ctx.moveTo(39, 19); ctx.lineTo(43, 25);
    ctx.moveTo(44, 13); ctx.lineTo(48, 17);
    ctx.stroke();

    return canvas;
  }

  /**
   * Builds a 48x32 earthen cave-mouth roof sprite drawn OVERTOP of the surface
   * worm on the entry/exit tile (oriented for movement UP: dir = 0, moving
   * toward y = 0). Connects flush to the ground edge at y = 0 and arches over
   * the worm with a shadowed cave-mouth lip so the worm visibly dives under
   * or emerges out from beneath the earth.
   */
  function buildCaveRoofSprite(groundTextureCanvas) {
    if (typeof document === 'undefined') return null;
    var canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = SPRITE_SIZE;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Shape of the overhanging earthen cave roof (flush at y = 0, curving
    // down over the worm in a jagged arch).
    function traceRoofPath() {
      ctx.beginPath();
      ctx.moveTo(2, 0);
      ctx.lineTo(46, 0);
      ctx.lineTo(45, 5);
      ctx.lineTo(40, 8);
      ctx.lineTo(34, 11);
      ctx.lineTo(28, 13);
      ctx.lineTo(24, 13.5);
      ctx.lineTo(20, 13);
      ctx.lineTo(14, 11);
      ctx.lineTo(8, 8);
      ctx.lineTo(3, 5);
      ctx.closePath();
    }

    // 1. Dark underside shadow right along the inner rim of the cave arch
    //    so it casts depth onto the worm underneath.
    ctx.save();
    ctx.strokeStyle = 'rgba(15, 7, 2, 0.85)';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(4, 6);
    ctx.lineTo(9, 9.5);
    ctx.lineTo(15, 12.2);
    ctx.lineTo(20, 14);
    ctx.lineTo(24, 14.5);
    ctx.lineTo(28, 14);
    ctx.lineTo(33, 12.2);
    ctx.lineTo(39, 9.5);
    ctx.lineTo(44, 6);
    ctx.stroke();
    ctx.restore();

    // 2. Fill the cave roof with the actual ground dirt texture at 0.70 opacity
    //    so the worm underneath smoothly transitions to the exact 0.30 underground
    //    visibility right under the earth overhang with zero gap!
    ctx.save();
    traceRoofPath();
    ctx.clip();
    ctx.globalAlpha = 0.7;
    if (groundTextureCanvas) {
      // Tile ground sprite (0,0) across the 48px width so it blends seamlessly.
      ctx.drawImage(groundTextureCanvas, 0, 0, SPRITE_SIZE, SPRITE_SIZE, 0, 0, SPRITE_SIZE, SPRITE_SIZE);
      ctx.drawImage(groundTextureCanvas, 0, 0, SPRITE_SIZE, SPRITE_SIZE, SPRITE_SIZE, 0, SPRITE_SIZE, SPRITE_SIZE);
    } else {
      ctx.fillStyle = '#9b8b78';
      ctx.fillRect(0, 0, 48, SPRITE_SIZE);
    }
    ctx.globalAlpha = 1;
    // Subtle downward bevel shading toward the cave mouth edge so the overhang reads 3D.
    var shade = ctx.createLinearGradient(0, 0, 0, 14);
    shade.addColorStop(0, 'rgba(65, 38, 16, 0.0)');
    shade.addColorStop(0.65, 'rgba(65, 38, 16, 0.14)');
    shade.addColorStop(1, 'rgba(38, 20, 8, 0.55)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 48, 15);
    ctx.restore();

    // 3. Crisp fractured dirt rim along the overhanging cave mouth arch.
    ctx.strokeStyle = '#3b210d';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(3, 5);
    ctx.lineTo(8, 8);
    ctx.lineTo(14, 11);
    ctx.lineTo(20, 13);
    ctx.lineTo(24, 13.5);
    ctx.lineTo(28, 13);
    ctx.lineTo(34, 11);
    ctx.lineTo(40, 8);
    ctx.lineTo(45, 5);
    ctx.stroke();

    // Tiny cracks & upturned dirt specks on the cave arch roof.
    ctx.strokeStyle = 'rgba(42, 24, 10, 0.65)';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(15, 11); ctx.lineTo(13, 5);
    ctx.moveTo(24, 13); ctx.lineTo(25, 6);
    ctx.moveTo(33, 11); ctx.lineTo(36, 5);
    ctx.stroke();

    return canvas;
  }

  function VisualEffects() {
    this.particles_ = [];
    this.bolts_ = [];
    this.lingeringHoles_ = [];
    this.prevWormHeads_ = [];
    this.lastUpdateMs_ = 0;
    this.nowMs_ = 0;
    this.halfHoleSprite_ = buildHalfHoleSprite();
    this.caveRoofSprite_ = buildCaveRoofSprite(null);
  }

  VisualEffects.prototype = {
    setGroundTexture: function(spriteSheet) {
      if (spriteSheet) {
        this.caveRoofSprite_ = buildCaveRoofSprite(spriteSheet);
      }
    },

    clear: function() {
      this.particles_ = [];
      this.bolts_ = [];
      this.lingeringHoles_ = [];
      this.prevWormHeads_ = [];
      this.lastUpdateMs_ = 0;
    },

    clearExtraEffects: function() {
      this.particles_ = [];
      this.bolts_ = [];
    },

    spawnDirtBurst_: function(row, col, count, speedScale) {
      var scale = speedScale || 1;
      for (var i = 0; i < count; i++) {
        if (this.particles_.length >= MAX_PARTICLES) {
          this.particles_.shift();
        }
        var angle = Math.random() * Math.PI * 2;
        var speed = (1.1 + Math.random() * 2.8) * scale;
        var life = 0.34 + Math.random() * 0.36;
        this.particles_.push({
          type: 'dirt',
          x: col + 0.5 + (Math.random() - 0.5) * 0.5,
          y: row + 0.5 + (Math.random() - 0.5) * 0.5,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.65 * scale,
          gravity: 3.1,
          size: 0.19 + Math.random() * 0.16,
          life: life,
          maxLife: life,
          color: DIRT_COLORS[Math.floor(Math.random() * DIRT_COLORS.length)],
        });
      }
    },

    /**
     * Sprays brownish square dirt pellets outward & slightly backward from the
     * worm's head relative to its direction of travel.
     */
    spawnHeadDirtSpray_: function(row, col, dir, count, speedScale) {
      var scale = speedScale || 1;
      var mv = MOVE_VECTORS[dir] || MOVE_VECTORS[0];
      var backAngle = Math.atan2(-mv[1], -mv[0]);
      for (var i = 0; i < count; i++) {
        if (this.particles_.length >= MAX_PARTICLES) {
          this.particles_.shift();
        }
        // Fling out to the sides and behind the head in a wide spray cone.
        var side = i % 2 === 0 ? 1 : -1;
        var spread = side * (0.45 + Math.random() * 0.95) + (Math.random() - 0.5) * 0.35;
        var angle = backAngle + spread;
        var speed = (1.5 + Math.random() * 3.0) * scale;
        var life = 0.3 + Math.random() * 0.34;
        this.particles_.push({
          type: 'dirt',
          x: col + 0.5 + mv[0] * 0.25 + (Math.random() - 0.5) * 0.35,
          y: row + 0.5 + mv[1] * 0.25 + (Math.random() - 0.5) * 0.35,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.55 * scale,
          gravity: 3.2,
          size: 0.18 + Math.random() * 0.16,
          life: life,
          maxLife: life,
          color: DIRT_COLORS[Math.floor(Math.random() * DIRT_COLORS.length)],
        });
      }
    },

    spawnFrostParticle_: function(row, col, isFrozen) {
      if (this.particles_.length >= MAX_PARTICLES) {
        this.particles_.shift();
      }
      var life = (isFrozen ? 0.65 : 0.5) + Math.random() * 0.45;
      this.particles_.push({
        type: 'frost',
        x: col + 0.5 + (Math.random() - 0.5) * 0.7,
        y: row + 0.5 + (Math.random() - 0.5) * 0.7,
        vx: (Math.random() - 0.5) * 0.65,
        vy: -0.45 - Math.random() * 0.85,
        phase: Math.random() * Math.PI * 2,
        size: (isFrozen ? 0.16 : 0.12) + Math.random() * 0.14,
        life: life,
        maxLife: life,
        color: FROST_COLORS[Math.floor(Math.random() * FROST_COLORS.length)],
      });
    },

    spawnLightningBolt_: function(wormIdx, tailLen, active) {
      if (tailLen < 2) return;
      if (this.bolts_.length >= MAX_BOLTS) {
        this.bolts_.shift();
      }
      var span = active
        ? Math.min(tailLen, 5 + Math.floor(Math.random() * 9))
        : Math.min(tailLen, 3 + Math.floor(Math.random() * 4));
      var maxStart = Math.max(0, tailLen - span);
      var startIdx = Math.floor(Math.random() * (maxStart + 1));
      var dur = active ? 0.14 + Math.random() * 0.14 : 0.12 + Math.random() * 0.1;
      this.bolts_.push({
        wormIdx: wormIdx,
        startIdx: startIdx,
        span: span,
        dir: Math.random() < 0.5 ? 1 : -1,
        speed: active ? 22 + Math.random() * 14 : 12 + Math.random() * 8,
        active: Boolean(active),
        seed: Math.random() * 1000,
        life: dur,
        maxLife: dur,
      });
    },

    addBurrowHole_: function(row, col, dir) {
      for (var i = 0; i < this.lingeringHoles_.length; i++) {
        var c = this.lingeringHoles_[i];
        if (c.row === row && c.col === col && c.dir === dir) {
          c.life = 0.55;
          return;
        }
      }
      this.lingeringHoles_.push({
        row: row,
        col: col,
        dir: dir,
        life: 0.55,
        maxLife: 0.55,
      });
    },

    /**
     * Advances particle/lightning/hole timers and spawns new effects.
     * Returns true if the canvas should redraw for smooth animation.
     */
    update: function(state, extraEnabled, simStepped) {
      var now = performance.now();
      var dt = this.lastUpdateMs_ ? Math.min(0.08, Math.max(0, (now - this.lastUpdateMs_) / 1000)) : 0.016;
      this.lastUpdateMs_ = now;
      this.nowMs_ = now;

      var hadActiveVisual =
        this.particles_.length > 0 ||
        this.bolts_.length > 0 ||
        this.lingeringHoles_.length > 0;

      if (!extraEnabled) {
        this.particles_ = [];
        this.bolts_ = [];
      }

      // Advance lingering burrow holes.
      for (var c = this.lingeringHoles_.length - 1; c >= 0; c--) {
        this.lingeringHoles_[c].life -= dt;
        if (this.lingeringHoles_[c].life <= 0) {
          this.lingeringHoles_.splice(c, 1);
        }
      }

      // Advance particles.
      for (var p = this.particles_.length - 1; p >= 0; p--) {
        var pt = this.particles_[p];
        pt.life -= dt;
        if (pt.life <= 0) {
          this.particles_.splice(p, 1);
          continue;
        }
        if (pt.type === 'dirt') {
          pt.vy += pt.gravity * dt;
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
        } else if (pt.type === 'frost') {
          pt.x += (pt.vx + Math.sin(now * 0.006 + pt.phase) * 0.45) * dt;
          pt.y += pt.vy * dt;
        }
      }

      // Advance lightning bolts.
      for (var b = this.bolts_.length - 1; b >= 0; b--) {
        var bolt = this.bolts_[b];
        bolt.life -= dt;
        if (bolt.life <= 0) {
          this.bolts_.splice(b, 1);
          continue;
        }
        bolt.startIdx += bolt.dir * bolt.speed * dt;
      }

      var hasContinuousVisual =
        hadActiveVisual ||
        this.particles_.length > 0 ||
        this.bolts_.length > 0 ||
        this.lingeringHoles_.length > 0;

      if (!state || !state.p) {
        return hasContinuousVisual;
      }

      for (var i = 0; i < state.p.length; i++) {
        var w = state.p[i];
        var prevHead = i < this.prevWormHeads_.length ? this.prevWormHeads_[i] : null;
        if (!w || w.s !== 0 || !w.t || w.t.length === 0) {
          this.prevWormHeads_[i] = null;
          continue;
        }

        var head = w.t[0];
        var moved =
          !prevHead ||
          prevHead.row !== head[0] ||
          prevHead.col !== head[1] ||
          prevHead.layer !== head[2];

        // Detect dive-in / surface transitions for surface cave-mouth holes & dirt bursts.
        if (prevHead && prevHead.layer !== head[2]) {
          if (prevHead.layer === 1 && head[2] === 0) {
            this.addBurrowHole_(prevHead.row, prevHead.col, prevHead.dir);
            if (extraEnabled) {
              this.spawnDirtBurst_(prevHead.row, prevHead.col, 5, 1.25);
            }
          } else if (prevHead.layer === 0 && head[2] === 1) {
            this.addBurrowHole_(head[0], head[1], (prevHead.dir + 2) % 4);
            if (extraEnabled) {
              this.spawnDirtBurst_(head[0], head[1], 5, 1.3);
            }
          }
        }

        // Keep burrow cave-mouth holes active while body crosses the surface boundary.
        for (var seg = 0; seg < w.t.length - 1; seg++) {
          var cur = w.t[seg];
          var nxt = w.t[seg + 1];
          if (cur[2] === 0 && nxt[2] === 1) {
            // nxt is the surface tile just before going underground; cur is underground.
            this.addBurrowHole_(nxt[0], nxt[1], nxt[3]);
          } else if (cur[2] === 1 && nxt[2] === 0) {
            // cur is the surface tile just after resurfacing; nxt is underground.
            this.addBurrowHole_(cur[0], cur[1], (nxt[3] + 2) % 4);
          }
        }

        this.prevWormHeads_[i] = {
          row: head[0],
          col: head[1],
          layer: head[2],
          dir: head[3],
        };

        // Simple animated effects that stay on even when extra visual effects are off.
        if (w.p === 4 && w.f === 1) {
          hasContinuousVisual = true; // Shimmering icy shine while frozen.
        }

        if (!extraEnabled) continue;

        // Power 1 (Speed): lightning bolts coursing along body.
        // Inactive lightning is off below activation and ramps up to 100% at max(80%, activation).
        if (w.p === 1) {
          var activeSpeed = w.f === 1;
          var speedIntensity = activeSpeed ? 1 : getInactiveChargeIntensity(1, w.e || 0);
          if (speedIntensity > 0) {
            var boltRate = activeSpeed ? 11.5 : 2.6 * speedIntensity;
            if (Math.random() < boltRate * dt) {
              this.spawnLightningBolt_(i, w.t.length, activeSpeed);
            }
            if (activeSpeed && Math.random() < 6.0 * dt) {
              this.spawnLightningBolt_(i, w.t.length, true);
            }
            hasContinuousVisual = true;
          }
        }

        // Power 2 (Burrow): brownish square dirt bits flying away from the worm's head & body.
        // Inactive surface dirt is off below activation and ramps up to 100% at max(80%, activation).
        if (w.p === 2) {
          var isUnderground = head[2] === 0;
          var burrowIntensity = isUnderground || w.f === 1
            ? 1
            : getInactiveChargeIntensity(2, w.e || 0);
          if (burrowIntensity > 0) {
            if (moved && simStepped) {
              if (isUnderground) {
                this.spawnHeadDirtSpray_(head[0], head[1], head[3], 2, 1.05);
                if (w.t.length > 2 && Math.random() < 0.5) {
                  var bodySeg = w.t[1 + Math.floor(Math.random() * Math.min(w.t.length - 1, 8))];
                  if (bodySeg[2] === 0) {
                    this.spawnDirtBurst_(bodySeg[0], bodySeg[1], 1, 0.75);
                  }
                }
              } else if (Math.random() < burrowIntensity) {
                this.spawnHeadDirtSpray_(
                  head[0],
                  head[1],
                  head[3],
                  Math.random() < 0.35 * burrowIntensity ? 2 : 1,
                  0.8
                );
              }
            }
            hasContinuousVisual = true;
          }
        }

        // Power 4 (Freeze): frost mist visibly wafting off the body.
        // Inactive frost is off below activation and ramps up to 100% at max(80%, activation).
        if (w.p === 4) {
          var isFrozen = w.f === 1;
          var freezeIntensity = isFrozen ? 1 : getInactiveChargeIntensity(4, w.e || 0);
          if (freezeIntensity > 0) {
            var frostRate = isFrozen
              ? Math.min(28, 6 + w.t.length * 0.6)
              : Math.min(10, 2.5 + w.t.length * 0.2) * freezeIntensity;
            var expected = frostRate * dt;
            var count = Math.floor(expected) + (Math.random() < expected - Math.floor(expected) ? 1 : 0);
            for (var f = 0; f < count; f++) {
              var segIdx = Math.floor(Math.random() * w.t.length);
              this.spawnFrostParticle_(w.t[segIdx][0], w.t[segIdx][1], isFrozen);
            }
            hasContinuousVisual = true;
          }
        }
      }

      return hasContinuousVisual;
    },

    /**
     * Draws disturbed ground markings over underground worm segments AND
     * the lower dark half-hole on surface entry/exit tiles (underneath layer 1 worms).
     */
    drawGroundEffects: function(ctx, state, blockSize) {
      if (!state || !state.p) return;
      var h = state.l.length;
      var w = state.l[0].length;

      // Draw disturbed ground indicators above all underground worm segments.
      ctx.save();
      ctx.globalAlpha = 1;
      for (var i = 0; i < state.p.length; i++) {
        var worm = state.p[i];
        if (!worm || !worm.t) continue;
        for (var j = 0; j < worm.t.length; j++) {
          var seg = worm.t[j];
          if (seg[2] !== 0) continue;
          var r = seg[0];
          var col = seg[1];
          if (r < 0 || r >= h || col < 0 || col >= w) continue;

          var x = col * blockSize;
          var y = r * blockSize;
          var h1 = tileHash(r, col);
          var h2 = tileHash(r + 17, col + 31);
          var h3 = tileHash(r + 53, col + 7);
          var isWall = state.l[r][col][1] === 1;

          // Subtle cracked & rumpled soil lines indicating tunneling underneath.
          ctx.strokeStyle = isWall
            ? 'rgba(205, 168, 120, 0.45)'
            : 'rgba(58, 34, 14, 0.5)';
          ctx.lineWidth = Math.max(1, blockSize * 0.075);
          ctx.beginPath();
          ctx.moveTo(x + (0.15 + h1 * 0.2) * blockSize, y + (0.2 + h2 * 0.25) * blockSize);
          ctx.lineTo(x + (0.45 + h3 * 0.15) * blockSize, y + (0.45 + h1 * 0.15) * blockSize);
          ctx.lineTo(x + (0.75 + h2 * 0.15) * blockSize, y + (0.25 + h3 * 0.3) * blockSize);
          ctx.moveTo(x + (0.25 + h2 * 0.2) * blockSize, y + (0.78 - h1 * 0.15) * blockSize);
          ctx.lineTo(x + (0.55 + h1 * 0.15) * blockSize, y + (0.55 + h3 * 0.15) * blockSize);
          ctx.stroke();

          // Small rumpled dirt clods on top of the disturbed tile.
          var clod = Math.max(1.5, blockSize * 0.14);
          ctx.fillStyle = isWall
            ? 'rgba(180, 140, 95, 0.45)'
            : 'rgba(92, 54, 24, 0.52)';
          ctx.fillRect(x + (0.18 + h2 * 0.5) * blockSize, y + (0.18 + h1 * 0.5) * blockSize, clod, clod);
          ctx.fillRect(x + (0.22 + h3 * 0.52) * blockSize, y + (0.24 + h2 * 0.5) * blockSize, clod * 0.85, clod * 0.85);
        }
      }
      ctx.restore();

      // Draw dark half-hole cavity underneath the surface worm on entry/exit tiles.
      if (!this.halfHoleSprite_) return;
      var halfW = blockSize * 1.5;
      for (var k = 0; k < this.lingeringHoles_.length; k++) {
        var hole = this.lingeringHoles_[k];
        if (hole.row < 0 || hole.row >= h || hole.col < 0 || hole.col >= w) continue;
        var alphaFactor = Math.min(1, hole.life / 0.25);
        ctx.save();
        ctx.globalAlpha = 0.94 * alphaFactor;
        ctx.translate(
          hole.col * blockSize + blockSize / 2,
          hole.row * blockSize + blockSize / 2
        );
        ctx.rotate((Math.PI / 2) * hole.dir);
        ctx.drawImage(this.halfHoleSprite_, -halfW / 2, -blockSize / 2, halfW, blockSize);
        ctx.restore();
      }
    },

    /**
     * Draws the ground-colored earthen cave-mouth roof OVERTOP of the surface worm
     * on entry/exit tiles so the worm visibly dives beneath or emerges from the earth.
     */
    drawBurrowRoofs: function(ctx, state, blockSize) {
      if (!state || !state.l || !this.caveRoofSprite_ || this.lingeringHoles_.length === 0) {
        return;
      }
      var h = state.l.length;
      var w = state.l[0].length;
      var halfW = blockSize * 1.5;
      for (var k = 0; k < this.lingeringHoles_.length; k++) {
        var hole = this.lingeringHoles_[k];
        if (hole.row < 0 || hole.row >= h || hole.col < 0 || hole.col >= w) continue;
        var alphaFactor = Math.min(1, hole.life / 0.25);
        ctx.save();
        ctx.globalAlpha = alphaFactor;
        ctx.translate(
          hole.col * blockSize + blockSize / 2,
          hole.row * blockSize + blockSize / 2
        );
        ctx.rotate((Math.PI / 2) * hole.dir);
        ctx.drawImage(this.caveRoofSprite_, -halfW / 2, -blockSize / 2, halfW, blockSize);
        ctx.restore();
      }
    },

    /**
     * Draws per-segment simple overlays in the segment's local transformed space
     * (centered at 0,0, tile bounds [-blockSize/2 .. +blockSize/2], facing UP).
     */
    drawWormSegmentOverlay: function(ctx, worm, segIndex, blockSize) {
      if (!worm || worm.s !== 0) return;

      // Freeze (4): icy shine while actively frozen.
      if (worm.p === 4 && worm.f === 1) {
        var half = blockSize / 2;
        var shimmer = 0.5 + 0.5 * Math.sin(this.nowMs_ * 0.006 - segIndex * 0.45);
        ctx.save();
        // Cool translucent frost glaze.
        ctx.fillStyle = 'rgba(186, 230, 253, ' + (0.22 + shimmer * 0.14).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(0, 0, half * 0.78, 0, Math.PI * 2);
        ctx.fill();

        // Diagonal icy specular highlight streak.
        ctx.strokeStyle = 'rgba(255, 255, 255, ' + (0.45 + shimmer * 0.4).toFixed(3) + ')';
        ctx.lineWidth = Math.max(1, blockSize * 0.1);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-half * 0.42, -half * 0.12);
        ctx.lineTo(half * 0.12, -half * 0.48);
        ctx.moveTo(-half * 0.15, half * 0.35);
        ctx.lineTo(half * 0.32, -half * 0.05);
        ctx.stroke();
        ctx.restore();
      }
    },

    /**
     * Draws extra animated effects (lightning bolts, wafting frost, flying dirt pellets)
     * on top of worms when visualEffects setting is enabled.
     */
    drawExtraEffects: function(ctx, state, blockSize, extraEnabled) {
      if (!extraEnabled || !state || !state.l) return;

      // 1. Speedup lightning bolts coursing along worm bodies.
      if (this.bolts_.length > 0 && state.p) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (var b = 0; b < this.bolts_.length; b++) {
          var bolt = this.bolts_[b];
          var worm = state.p[bolt.wormIdx];
          if (!worm || worm.s !== 0 || worm.p !== 1 || !worm.t || worm.t.length < 2) {
            continue;
          }
          var alpha = Math.min(1, bolt.life / (bolt.maxLife * 0.45));
          var iStart = Math.max(0, Math.min(worm.t.length - 2, Math.floor(bolt.startIdx)));
          var iEnd = Math.max(iStart + 1, Math.min(worm.t.length - 1, iStart + bolt.span));
          var jitter = (bolt.active ? 0.42 : 0.22) * blockSize;
          var tickSeed = Math.floor(this.nowMs_ / 35) * 19.19 + bolt.seed;

          // Build contiguous non-wrapping polylines along segments iStart..iEnd.
          var chains = [];
          var currentChain = [];
          for (var s = iStart; s <= iEnd; s++) {
            var seg = worm.t[s];
            if (s > iStart) {
              var prevSeg = worm.t[s - 1];
              if (
                Math.abs(seg[0] - prevSeg[0]) > 1 ||
                Math.abs(seg[1] - prevSeg[1]) > 1
              ) {
                if (currentChain.length >= 2) chains.push(currentChain);
                currentChain = [];
              }
            }
            var cx = (seg[1] + 0.5) * blockSize;
            var cy = (seg[0] + 0.5) * blockSize;
            var jx = (Math.sin(tickSeed + s * 12.7) * 0.7 + Math.cos(tickSeed * 1.7 + s * 5.3) * 0.3) * jitter;
            var jy = (Math.cos(tickSeed + s * 9.3) * 0.7 + Math.sin(tickSeed * 1.3 + s * 7.1) * 0.3) * jitter;
            currentChain.push([cx + jx, cy + jy]);

            // Add a jagged midpoint between consecutive segments when actively speeding.
            if (bolt.active && s < iEnd) {
              var nextSeg = worm.t[s + 1];
              if (
                Math.abs(nextSeg[0] - seg[0]) <= 1 &&
                Math.abs(nextSeg[1] - seg[1]) <= 1
              ) {
                var mx = ((seg[1] + nextSeg[1]) * 0.5 + 0.5) * blockSize;
                var my = ((seg[0] + nextSeg[0]) * 0.5 + 0.5) * blockSize;
                var mjx = Math.sin(tickSeed * 2.1 + s * 17.3) * jitter * 1.15;
                var mjy = Math.cos(tickSeed * 2.3 + s * 13.7) * jitter * 1.15;
                currentChain.push([mx + mjx, my + mjy]);
              }
            }
          }
          if (currentChain.length >= 2) chains.push(currentChain);

          for (var chIdx = 0; chIdx < chains.length; chIdx++) {
            var pts = chains[chIdx];
            // Outer yellow electric glow stroke.
            ctx.strokeStyle =
              'rgba(255, 224, 48, ' + (alpha * (bolt.active ? 0.85 : 0.72)).toFixed(3) + ')';
            ctx.lineWidth = Math.max(2, blockSize * (bolt.active ? 0.25 : 0.16));
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (var pIdx = 1; pIdx < pts.length; pIdx++) {
              ctx.lineTo(pts[pIdx][0], pts[pIdx][1]);
            }
            ctx.stroke();

            // Crisp bright white-yellow inner core.
            ctx.strokeStyle =
              'rgba(255, 255, 255, ' + (alpha * (bolt.active ? 0.98 : 0.9)).toFixed(3) + ')';
            ctx.lineWidth = Math.max(1, blockSize * (bolt.active ? 0.1 : 0.075));
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 2. Particles: brownish square dirt bits & wafting frost mist.
      if (this.particles_.length > 0) {
        ctx.save();
        for (var i = 0; i < this.particles_.length; i++) {
          var pt = this.particles_[i];
          var px = pt.x * blockSize;
          var py = pt.y * blockSize;
          var ratio = Math.max(0, Math.min(1, pt.life / pt.maxLife));

          if (pt.type === 'dirt') {
            var sz = Math.max(2, pt.size * blockSize);
            ctx.globalAlpha = Math.min(1, ratio * 1.6);
            ctx.fillStyle = pt.color;
            ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
          } else if (pt.type === 'frost') {
            var r = Math.max(1.8, pt.size * blockSize * (1.25 - ratio * 0.45));
            ctx.globalAlpha = Math.sin(ratio * Math.PI) * 0.72;
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fill();
            // Tiny crisp diamond sparkle at center.
            if (r >= 2.5) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(px - r * 0.25, py - r * 0.25, r * 0.5, r * 0.5);
            }
          }
        }
        ctx.restore();
      }
    },
  };

  return VisualEffects;
}();
