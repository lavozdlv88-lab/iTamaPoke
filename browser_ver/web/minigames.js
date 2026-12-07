// The five minigames. Catch/Memo are ported from
// Sources/Shared/MiniGames.swift, which took them from the
// ShadowEnemyx/TamaPoke ("Expanded") fork -- see upstream-expanded/README.md
// and LICENSE/NOTICE. Jump and Sponge are this browser build's own and
// replace the iOS app's Ball and Clean, and Type asks a different question
// than the iOS quiz; all three score through the same tp_play_result /
// tp_clean_result / tp_type_result, so their rewards and records are
// unchanged. Physics/timers/sequence state only: main.js owns drawing and
// input, same split MiniGames.swift keeps from PetScreen.swift.
const rnd = (n) => Math.floor(Math.random() * n);

// The C++ string table only knows the iOS games, so Jump, Sponge and the
// Type question carry their own text, in its language order
// (ES EN FR DE IT PT KO).
const GAME_TEXT = {
  typeQuestion: ["¿DE QUÉ TIPO ES?", "WHICH TYPE?", "QUEL TYPE ?", "WELCHER TYP?",
    "DI CHE TIPO È?", "QUAL É O TIPO?", "무슨 타입일까?"],
  runner: ["SALTA", "JUMP", "SAUTE", "SPRING", "SALTA", "PULA", "점프"],
  runnerHint: ["Toca para saltar, manten para mas", "Tap to jump, hold to go higher",
    "Touche: saut, tiens: plus haut", "Tippen = Sprung, halten = hoeher",
    "Tocca: salto, tieni: piu in alto", "Toque para pular, segure p/ subir",
    "터치하면 점프, 길게 누르면 높이"],
  sponge: ["ESPONJA", "SPONGE", "EPONGE", "SCHWAMM", "SPUGNA", "ESPONJA", "스펀지"],
  spongeHint: ["Frota la suciedad", "Scrub the dirt away", "Frotte la salete",
    "Schrubb den Schmutz weg", "Strofina via lo sporco", "Esfregue a sujeira",
    "문질러서 닦아 주세요"],
};

// fns.language() 7 is the English UI with Korean species names.
function gameText(key) {
  const lang = fns.language();
  return GAME_TEXT[key][lang === 7 ? 1 : lang] || GAME_TEXT[key][1];
}

// Jump (replaces Ball): the creature runs along the ground while pokeballs
// roll in from the right; tap to jump them, hold for a higher jump. Each
// one cleared scores, a berry caught in the air scores extra, three hits
// end the run, and the balls come faster and closer as the score grows.
const RunnerGame = {
  petX: 130, groundY: 394, ballR: 16, berryR: 14, berryBonus: 2,
  // px/s^2 and px/s: held, ~120px high and ~0.65s in the air. Letting go
  // while still rising caps the climb at cutSpeed, for a ~85px hop.
  gravity: 2300, jumpSpeed: 740, cutSpeed: 380,

  score: 0, misses: 0,
  petW: 56, petH: 56, lift: 0, vy: 0, airborne: false,
  balls: [], berries: [], pops: [],
  spawnAt: 0, hurtAt: 0, landedAt: 0, startedAt: 0,
  overUntil: 0, newHigh: false,

  // petSize is the creature's visible size as drawn ({ w, h } in screen
  // px), so a ball only hurts when it visibly runs into it.
  start(now, petSize) {
    this.score = 0; this.misses = 0; this.overUntil = 0;
    this.hurtAt = 0; this.landedAt = 0;
    this.petW = petSize.w; this.petH = petSize.h;
    this.lift = 0; this.vy = 0; this.airborne = false;
    this.balls = []; this.berries = []; this.pops = [];
    this.startedAt = now; this.spawnAt = now + 1200;
  },
  get speed() { return Math.min(230 + this.score * 6, 470); }, // px per second
  // High enough over the creature's head (a 110px lift, with berryR) that
  // a quick tap's hop falls short: it takes holding for ~0.13s or more.
  get berryY() { return this.groundY - this.petH - 124; },
  // From a score of 10, one spawn in four is a pair -- still one jump, but
  // only fair once the balls are fast enough to clear both in one arc. From
  // 3, a single ball sometimes carries a berry above it.
  spawn(now) {
    this.balls.push({ x: 450, scored: false });
    if (this.score >= 10 && rnd(4) === 0) this.balls.push({ x: 450 + this.ballR * 2.2, scored: false });
    else if (this.score >= 3 && rnd(4) === 0) this.berries.push({ x: 450, icon: rnd(2) });
    this.spawnAt = now + Math.max(1500 - this.score * 30, 850) + rnd(600);
  },
  // Called on press. Returns true if the creature left the ground.
  jump() {
    if (this.overUntil !== 0 || this.airborne) return false;
    this.vy = this.jumpSpeed;
    this.airborne = true;
    return true;
  },
  // Called on release: a short tap makes a short hop.
  release() {
    if (this.airborne && this.vy > this.cutSpeed) this.vy = this.cutSpeed;
  },
  // Returns "hurt" if a ball ran into the creature this frame, "berry" if
  // one was caught, else null.
  step(dtMs, now) {
    if (this.overUntil !== 0) return null;
    if (now >= this.spawnAt) this.spawn(now);
    const dt = Math.min(dtMs, 100) / 1000;
    this.fly(dt, now);
    const hurt = this.rollBalls(dt, now);
    const berry = this.floatBerries(dt, now);
    this.pops = this.pops.filter((p) => now - p.at < 700);
    if (this.misses >= 3) this.finish(now);
    if (hurt) return "hurt";
    return berry ? "berry" : null;
  },
  fly(dt, now) {
    if (!this.airborne) return;
    this.lift += this.vy * dt;
    this.vy -= this.gravity * dt;
    if (this.lift > 0) return;
    this.lift = 0; this.vy = 0; this.airborne = false;
    this.landedAt = now;
  },
  rollBalls(dt, now) {
    let hurt = false;
    for (const b of this.balls) {
      b.x -= this.speed * dt;
      if (this.touchesPet(b)) {
        b.gone = true; hurt = true;
        this.misses += 1; this.hurtAt = now;
      } else if (!b.scored && b.x < this.petX - this.petW / 2 - this.ballR) {
        b.scored = true;
        this.score += 1;
        this.pop("+1", this.petX, this.groundY - this.petH - this.lift - 12, now);
      }
      if (b.x < 30) b.gone = true;
    }
    this.balls = this.balls.filter((b) => !b.gone);
    return hurt;
  },
  floatBerries(dt, now) {
    let caught = false;
    for (const b of this.berries) {
      b.x -= this.speed * dt;
      if (this.reachesBerry(b)) {
        b.gone = true; caught = true;
        this.score += this.berryBonus;
        this.pop(`+${this.berryBonus}`, b.x, this.berryY - 24, now);
      }
      if (b.x < 30) b.gone = true;
    }
    this.berries = this.berries.filter((b) => !b.gone);
    return caught;
  },
  // A ball has to overlap the creature by a few px, not just graze it.
  touchesPet(b) {
    const reach = this.ballR * 0.75;
    return Math.abs(b.x - this.petX) < this.petW / 2 + reach && this.lift < this.ballR + reach;
  },
  reachesBerry(b) {
    const headY = this.groundY - this.petH - this.lift;
    return Math.abs(b.x - this.petX) < this.petW / 2 + this.berryR &&
      headY <= this.berryY + this.berryR;
  },
  pop(text, x, y, now) { this.pops.push({ text, x, y, at: now }); },
  finish(now) {
    this.newHigh = Module._tp_play_result(this.score) !== 0;
    this.overUntil = now + 4000;
  },
};

// Catch: tap a moving target before it (or your patience) runs out. Ports
// TPCatchGame -- mirrors spawnCatchTarget/catchTap/finishCatchGame.
const CatchGame = {
  score: 0, misses: 0,
  targetX: 233, targetY: 220,
  icon: 0, // 0 food, 1 red berry, 2 green berry
  targetUntil: 0, runUntil: 0,
  hitX: 0, hitY: 0, hitAt: 0,
  overUntil: 0, newHigh: false,

  start(now) {
    this.score = 0; this.misses = 0; this.overUntil = 0; this.hitAt = 0;
    this.runUntil = now + 20000;
    this.respawn(now);
  },
  respawn(now) {
    this.targetX = 86 + rnd(294);
    this.targetY = 118 + rnd(206);
    this.icon = rnd(3);
    const speedup = Math.min(this.score * 35, 530);
    this.targetUntil = now + (980 - speedup);
  },
  step(now) {
    if (this.overUntil !== 0) return;
    if (now >= this.runUntil || this.misses >= 3) {
      this.newHigh = Module._tp_catch_result(this.score) !== 0;
      this.overUntil = now + 4000;
      return;
    }
    if (now >= this.targetUntil) {
      this.misses += 1;
      if (this.misses >= 3) {
        this.newHigh = Module._tp_catch_result(this.score) !== 0;
        this.overUntil = now + 4000;
      } else {
        this.respawn(now);
      }
    }
  },
  // A bad tap ends the target immediately (unlike upstream, which leaves it
  // up for its last sliver of life -- see TPCatchGame.tap's own comment on
  // why the Swift port already made this deliberate change).
  tap(x, y, now) {
    if (this.overUntil !== 0) return "ignored";
    const dx = this.targetX - x, dy = this.targetY - y;
    if (dx * dx + dy * dy <= 52 * 52) {
      this.score += 1;
      this.hitX = this.targetX; this.hitY = this.targetY; this.hitAt = now;
      this.respawn(now);
      return "hit";
    }
    this.misses += 1;
    if (this.misses >= 3) {
      this.newHigh = Module._tp_catch_result(this.score) !== 0;
      this.overUntil = now + 4000;
    } else {
      this.respawn(now);
    }
    return "miss";
  },
};

// Memo: a Simon-style pad sequence, one step longer each round. Ports
// TPMemoGame -- mirrors startMemoRound/stepMemoGame/memoTap.
const MemoGame = {
  padX: [142, 324, 142, 324], padY: [164, 164, 318, 318],
  roundCompletePause: 900,

  seq: [], show: 0, input: 0, rounds: 0,
  activePad: -1, hintPad: -1,
  flashPad: -1, flashGood: false, flashUntil: 0,
  showing: false, nextAt: 0, failUntil: 0, turnUntil: 0,
  overUntil: 0, newHigh: false,

  get score() { return this.rounds; },

  start(now) {
    this.seq = []; this.rounds = 0; this.flashPad = -1; this.hintPad = -1;
    this.flashUntil = 0; this.failUntil = 0; this.turnUntil = 0; this.overUntil = 0;
    this.startRound(now, 350);
  },
  startRound(now, afterDelay = 350) {
    if (this.seq.length < 14) this.seq.push(rnd(4));
    this.show = 0; this.input = 0; this.activePad = -1; this.hintPad = -1;
    this.showing = true; this.nextAt = now + afterDelay; this.turnUntil = 0;
  },
  padAt(x, y) {
    for (let i = 0; i < 4; i++) {
      const dx = x - this.padX[i], dy = y - this.padY[i];
      if (dx * dx + dy * dy <= 54 * 54) return i;
    }
    return -1;
  },
  step(now) {
    if (this.overUntil !== 0) return;
    if (this.failUntil !== 0) {
      if (now >= this.failUntil) {
        this.failUntil = 0; this.hintPad = -1;
        this.newHigh = Module._tp_memo_result(this.rounds) !== 0;
        this.gain = Module._tp_last_gain();
        this.overUntil = now + 4000;
      }
      return;
    }
    if (!this.showing || now < this.nextAt) return;
    if (this.activePad >= 0) {
      this.activePad = -1;
      this.show += 1;
      if (this.show >= this.seq.length) {
        this.showing = false; this.input = 0; this.turnUntil = now + 520;
      } else {
        this.nextAt = now + 150;
      }
      return;
    }
    this.activePad = this.seq[this.show];
    playSfx(23 + this.activePad); // memoPad0..3
    this.nextAt = now + 480;
  },
  // Returns "pad" | "wrong" | "roundUp" | "finished" | "ignored", plus the
  // pad index tapped -- caller plays that pad's tone on every non-ignored
  // result, same as the Swift port's TapResult carries it through.
  tap(x, y, now) {
    if (this.overUntil !== 0 || this.showing || this.failUntil !== 0 || now < this.turnUntil) {
      return { kind: "ignored", pad: -1 };
    }
    const pad = this.padAt(x, y);
    if (pad < 0) return { kind: "ignored", pad: -1 };
    if (pad !== this.seq[this.input]) {
      this.flashPad = pad; this.flashGood = false;
      this.flashUntil = now + 620;
      this.hintPad = this.seq[this.input];
      this.failUntil = this.flashUntil;
      return { kind: "wrong", pad };
    }
    this.flashPad = pad; this.flashGood = true;
    this.input += 1;
    if (this.input >= this.seq.length) {
      this.rounds += 1;
      if (this.seq.length >= 14) {
        this.flashUntil = now + 180;
        this.newHigh = Module._tp_memo_result(this.rounds) !== 0;
        this.gain = Module._tp_last_gain();
        this.overUntil = now + 4000;
        return { kind: "finished", pad };
      }
      this.flashUntil = now + this.roundCompletePause;
      this.startRound(now, this.roundCompletePause);
      return { kind: "roundUp", pad };
    }
    this.flashUntil = now + 180;
    return { kind: "pad", pad };
  },
};

// Sponge (replaces Clean): dirt settles around the habitat and the player
// scrubs it off by dragging across it -- moving, not just holding still. A
// spot left too long dries in and costs one of three lives; 18s a run.
const SpongeGame = {
  maxSpots: 4, reach: 36, scrubPerPx: 0.55, maxStroke: 80,

  score: 0, misses: 0, spots: [], lastPointer: null,
  bubbles: [], pops: [],
  spawnAt: 0, until: 0, startedAt: 0,
  hitX: 0, hitY: 0, hitAt: 0,
  overUntil: 0, newHigh: false, gain: 0,

  start(now) {
    this.score = 0; this.misses = 0; this.spots = []; this.lastPointer = null;
    this.bubbles = []; this.pops = [];
    this.hitAt = 0; this.overUntil = 0;
    this.startedAt = now; this.until = now + 18000; this.spawnAt = now;
  },
  spawn(now) {
    const life = Math.max(5200 - this.score * 120, 3200);
    this.spots.push({ x: 88 + rnd(290), y: 122 + rnd(224), dirt: 100, dryAt: now + life });
    this.spawnAt = now + Math.max(1100 - this.score * 40, 600);
  },
  // Returns "miss" if a spot dried in this frame, "clean" if one came off,
  // else null.
  step(now, pointer) {
    if (this.overUntil !== 0) return null;
    if (now >= this.until) { this.finish(now); return null; }
    if (now >= this.spawnAt && this.spots.length < this.maxSpots) this.spawn(now);
    const cleaned = this.scrub(pointer, this.strokeLength(pointer), now);
    const dried = this.dryOut(now);
    this.bubbles = this.bubbles.filter((b) => now - b.at < 500);
    this.pops = this.pops.filter((p) => now - p.at < 700);
    if (this.misses >= 3) this.finish(now);
    if (dried) return "miss";
    return cleaned ? "clean" : null;
  },
  // How far the finger moved since the last frame. A lift forgets the old
  // position, so the next touch does not count as one long stroke.
  strokeLength(pointer) {
    const last = this.lastPointer;
    this.lastPointer = pointer ? { x: pointer.x, y: pointer.y } : null;
    if (!pointer || !last) return 0;
    return Math.min(Math.hypot(pointer.x - last.x, pointer.y - last.y), this.maxStroke);
  },
  scrub(pointer, moved, now) {
    if (moved === 0) return false;
    let cleaned = false;
    for (const s of this.spots) {
      if (Math.hypot(pointer.x - s.x, pointer.y - s.y) > this.reach) continue;
      s.dirt -= moved * this.scrubPerPx;
      if (rnd(3) === 0) this.foam(pointer, now);
      if (s.dirt > 0) continue;
      s.gone = true; cleaned = true;
      this.score += 1;
      this.hitX = s.x; this.hitY = s.y; this.hitAt = now;
      this.pops.push({ text: "+1", x: s.x, y: s.y - 34, at: now });
    }
    this.spots = this.spots.filter((s) => !s.gone);
    return cleaned;
  },
  // A soap bubble near the sponge, for a third of the frames spent scrubbing.
  foam(pointer, now) {
    this.bubbles.push({ x: pointer.x + rnd(36) - 18, y: pointer.y + rnd(20) - 10, r: 4 + rnd(5), at: now });
  },
  dryOut(now) {
    const before = this.spots.length;
    this.spots = this.spots.filter((s) => now < s.dryAt);
    this.misses += before - this.spots.length;
    return this.spots.length < before;
  },
  finish(now) {
    this.newHigh = Module._tp_clean_result(this.score) !== 0;
    this.gain = Module._tp_last_gain();
    this.overUntil = now + 4000;
  },
};

// Type (this build's own take on the iOS app's type-matchup quiz): which
// type is the Pokemon shown? A random species -- its sprite if one was
// loaded, its name always -- and three types to pick from: one of its own,
// two it doesn't have. 5s a question, three misses end the run; scored
// through the same tp_type_result. Type ids are dex.h's TYPE_* values
// (1 NORMAL .. 18 FAIRY); 0 is "no second type".
const TypeGame = {
  options: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
  questionMs: 5000,

  dex: 0, choices: [0, 0, 0], correct: 0,
  until: 0, score: 0, misses: 0,
  overUntil: 0, newHigh: false,

  start(now) {
    this.score = 0; this.misses = 0; this.overUntil = 0;
    this.nextQuestion(now);
  },
  nextQuestion(now) {
    this.dex = this.pickSpecies();
    const own = [Module._tp_dex_type1(this.dex), Module._tp_dex_type2(this.dex)].filter((t) => t > 0);
    this.correct = rnd(3);
    this.choices = [0, 0, 0];
    this.choices[this.correct] = own[rnd(own.length)];
    for (let i = 0; i < 3; i++) {
      if (i === this.correct) continue;
      let cand;
      do {
        cand = this.options[rnd(this.options.length)];
      } while (own.includes(cand) || this.choices.includes(cand));
      this.choices[i] = cand;
    }
    this.until = now + this.questionMs;
  },
  // Any species but the one just asked about.
  pickSpecies() {
    let dex;
    do { dex = 1 + rnd(Module._tp_dex_count()); } while (dex === this.dex);
    return dex;
  },
  step(now) {
    if (this.overUntil !== 0) return;
    if (now < this.until) return;
    this.misses += 1;
    if (this.misses >= 3) {
      this.newHigh = Module._tp_type_result(this.score) !== 0;
      this.gain = Module._tp_last_gain();
      this.overUntil = now + 4000;
    } else {
      this.nextQuestion(now);
    }
  },
  choiceAt(x, y) {
    // Same three 290x48 buttons renderTypeGame draws at x 88, y 210+60i.
    for (let i = 0; i < 3; i++) {
      const by = 210 + i * 60;
      if (x >= 88 && x <= 378 && y >= by && y <= by + 48) return i;
    }
    return -1;
  },
  tap(choice, now) {
    if (this.overUntil !== 0) return "ignored";
    if (choice === this.correct) {
      this.score += 1;
      this.nextQuestion(now);
      return "hit";
    }
    this.misses += 1;
    if (this.misses >= 3) {
      this.newHigh = Module._tp_type_result(this.score) !== 0;
      this.gain = Module._tp_last_gain();
      this.overUntil = now + 4000;
    }
    return "miss";
  },
};

// Training sack: 10 seconds of tapping, then the strength it bought.
// Ports TPSackGame; scoring/high-score live in C++ (browser_card2.cpp's
// tp_sack_* -- see the Battle-page "TRAIN STRENGTH" button that opens
// this).
const SackGame = {
  shake: 0,
  start(now) { this.shake = 0; Module._tp_sack_start(now); },
  step(now) {
    Module._tp_sack_step(now);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - 1);
  },
  tap(now) {
    if (Module._tp_sack_is_over() !== 0) return;
    Module._tp_sack_tap(now);
    this.shake = 16;
  },
};
