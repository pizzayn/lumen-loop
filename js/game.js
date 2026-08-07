import { generatePuzzle, evaluate, isSolved, rotateTile, tierForLevel } from "./puzzle.js";
import { computeLayout, cellAtPoint, renderBoard, applyFlowToGrid } from "./render.js";
import { mulberry32, seedFromString, dailySeedString } from "./rng.js";
import * as audio from "./audio.js";
import { STR } from "./strings.js";

const SAVE_KEY = "lumen-loop-save-v1";
const STEP = 1000 / 60;
export const TOTAL_LEVELS = 50;

function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; }
  catch { return {}; }
}
function writeSave(save) { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); }

export class LumenLoop {
  constructor(root) {
    this.root = root;
    this.canvas = root.querySelector("#board");
    this.ctx = this.canvas.getContext("2d");
    this.save = loadSave();
    this.save.classicLevel ??= 1; // highest unlocked classic level
    this.save.powerCharges ??= { preview: 1, autofix: 1, source: 1 };
    this.save.puzzleRefreshes ??= 3;
    this.save.dailyBest ??= {};
    this.save.timeAttackBest ??= 0;
    this.save.soundOn ??= true;
    this.save.musicOn ??= false;
    writeSave(this.save);

    this.mode = null; // 'classic' | 'daily' | 'timeattack'
    this.puzzle = null;
    this.cursor = { x: 0, y: 0 };
    this.hintCell = null;
    this.hintTimer = 0;
    this.rotations = 0;
    this.score = 0;
    this.syncCount = 0;
    this.timeLeft = 0;
    this.puzzlesSolved = 0;
    this.running = false;
    this.paused = false;
    this.lastLitCount = 0;
    this.solvedLock = false; // true for the brief celebration window between solve and win screen

    this.dpr = Math.min(devicePixelRatio || 1, 1.5);
    this._bindInput();
    this._resize();
    addEventListener("resize", () => this._resize());
    addEventListener("orientationchange", () => this._resize());
    // The canvas is inside a screen toggled via display:none; a plain "resize" event
    // never fires when it becomes visible again, so watch the parent's box directly.
    new ResizeObserver(() => this._resize()).observe(this.canvas.parentElement);
    addEventListener("blur", () => { this.paused = true; });
    addEventListener("focus", () => { this.paused = false; });

    this._devFlag = new URLSearchParams(location.search).has("dev");
    this._devEl = document.getElementById("dev");
    if (this._devFlag && this._devEl) this._devEl.style.display = "block";
    this._frames = 0; this._fpsAt = performance.now(); this._fps = 0;

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _resize() {
    const c = this.canvas;
    // Measure the parent, not the canvas itself: without CSS sizing a <canvas>'s layout
    // box follows its width/height attributes, which would make measuring itself circular.
    const rect = c.parentElement.getBoundingClientRect();
    const cssW = Math.max(1, Math.floor(rect.width)), cssH = Math.max(1, Math.floor(rect.height));
    c.style.width = cssW + "px";
    c.style.height = cssH + "px";
    c.width = Math.max(1, Math.floor(cssW * this.dpr));
    c.height = Math.max(1, Math.floor(cssH * this.dpr));
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.puzzle) this._render();
  }

  _bindInput() {
    const c = this.canvas;
    c.addEventListener("contextmenu", e => e.preventDefault());
    c.addEventListener("mousedown", e => {
      if (!this.puzzle) return;
      const rect = c.getBoundingClientRect();
      const cell = cellAtPoint(this._layout(), this.puzzle.size, e.clientX - rect.left, e.clientY - rect.top);
      if (!cell) return;
      this.cursor = cell;
      this._rotate(cell.x, cell.y, e.button === 2 ? -1 : 1);
    });

    let lastTap = 0, tapTimer = null;
    c.addEventListener("touchstart", e => {
      if (!this.puzzle) return;
      e.preventDefault();
      const t = e.changedTouches[0];
      const rect = c.getBoundingClientRect();
      const cell = cellAtPoint(this._layout(), this.puzzle.size, t.clientX - rect.left, t.clientY - rect.top);
      if (!cell) return;
      this.cursor = cell;
      const now = performance.now();
      if (now - lastTap < 320) {
        clearTimeout(tapTimer);
        this._rotate(cell.x, cell.y, -1);
        lastTap = 0;
      } else {
        lastTap = now;
        tapTimer = setTimeout(() => this._rotate(cell.x, cell.y, 1), 220);
      }
    }, { passive: false });

    const BIND = {
      KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
      KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
      KeyE: "cw", Enter: "cw", KeyQ: "ccw", Space: "reset",
    };
    addEventListener("keydown", e => {
      const cmd = BIND[e.code];
      if (!cmd || !this.puzzle) return;
      e.preventDefault();
      const size = this.puzzle.size;
      if (cmd === "up") this.cursor.y = (this.cursor.y - 1 + size) % size;
      else if (cmd === "down") this.cursor.y = (this.cursor.y + 1) % size;
      else if (cmd === "left") this.cursor.x = (this.cursor.x - 1 + size) % size;
      else if (cmd === "right") this.cursor.x = (this.cursor.x + 1) % size;
      else if (cmd === "cw") this._rotate(this.cursor.x, this.cursor.y, 1);
      else if (cmd === "ccw") this._rotate(this.cursor.x, this.cursor.y, -1);
      else if (cmd === "reset") this._resetCurrentPuzzle();
    });

    this._padPrev = {};
    this._pollGamepad = () => {
      const gp = navigator.getGamepads?.()[0];
      if (gp && this.puzzle) {
        const size = this.puzzle.size;
        const axisX = gp.axes[0] || 0, axisY = gp.axes[1] || 0;
        const dpadUp = gp.buttons[12]?.pressed, dpadDown = gp.buttons[13]?.pressed;
        const dpadLeft = gp.buttons[14]?.pressed, dpadRight = gp.buttons[15]?.pressed;
        const moveUp = dpadUp || axisY < -0.5, moveDown = dpadDown || axisY > 0.5;
        const moveLeft = dpadLeft || axisX < -0.5, moveRight = dpadRight || axisX > 0.5;
        if (moveUp && !this._padPrev.up) this.cursor.y = (this.cursor.y - 1 + size) % size;
        if (moveDown && !this._padPrev.down) this.cursor.y = (this.cursor.y + 1) % size;
        if (moveLeft && !this._padPrev.left) this.cursor.x = (this.cursor.x - 1 + size) % size;
        if (moveRight && !this._padPrev.right) this.cursor.x = (this.cursor.x + 1) % size;
        const a = gp.buttons[0]?.pressed, b = gp.buttons[1]?.pressed, start = gp.buttons[9]?.pressed;
        if (a && !this._padPrev.a) this._rotate(this.cursor.x, this.cursor.y, 1);
        if (b && !this._padPrev.b) this._rotate(this.cursor.x, this.cursor.y, -1);
        if (start && !this._padPrev.start) this._resetCurrentPuzzle();
        this._padPrev = { up: moveUp, down: moveDown, left: moveLeft, right: moveRight, a, b, start };
      }
    };
  }

  _layout() {
    return computeLayout(this.canvas, this.puzzle.size, this.dpr);
  }

  // ---------- mode lifecycle ----------

  isLevelUnlocked(level) {
    return level <= this.save.classicLevel;
  }

  startClassic(level) {
    const target = level ?? this.save.classicLevel;
    if (!this.isLevelUnlocked(target)) return false;
    this.mode = "classic";
    this.currentLevel = target;
    const tier = tierForLevel(target);
    const rng = mulberry32((Date.now() ^ (target * 2654435761)) >>> 0);
    this._newPuzzle(tier, rng);
    this._resetRunStats();
    this._emit("mode", STR["mode.classic"] + " · Lv " + target);
    this._emit("timerVisible", false);
    this._emit("refreshVisible", true);
    return true;
  }

  startDaily() {
    this.mode = "daily";
    const seed = seedFromString(dailySeedString());
    const rng = mulberry32(seed);
    this._newPuzzle({ size: 8, colorCount: 3, allowBranch: true }, rng);
    this._resetRunStats();
    this._emit("mode", STR["mode.daily"]);
    this._emit("timerVisible", false);
    this._emit("refreshVisible", false); // everyone plays the same daily board
  }

  startTimeAttack() {
    this.mode = "timeattack";
    this.timeLeft = 60;
    this.taSize = 6;
    this.puzzlesSolved = 0;
    const rng = mulberry32((Date.now() * 9301 + 49297) >>> 0);
    this._newPuzzle({ size: this.taSize, colorCount: 2, allowBranch: false }, rng);
    this._resetRunStats();
    this.running = true;
    this._emit("mode", STR["mode.timeattack"]);
    this._emit("timerVisible", true);
    this._emit("refreshVisible", false); // the clock is already the pressure valve here
  }

  // Spends one "yenileme hakkı" to swap the current puzzle for a freshly generated one
  // with the same difficulty — for when a player dislikes the current layout. Not offered
  // in Daily (everyone must see the same board) or Time Attack (the timer is the pressure).
  useRefresh() {
    if (this.mode !== "classic" || !this.puzzle || this.solvedLock) return false;
    if ((this.save.puzzleRefreshes || 0) <= 0) return false;
    this.save.puzzleRefreshes--;
    writeSave(this.save);
    const tier = tierForLevel(this.currentLevel);
    const rng = mulberry32((Date.now() * 2654435761 + this.currentLevel) >>> 0);
    this._newPuzzle(tier, rng);
    this._resetRunStats();
    return true;
  }

  refreshCount() { return this.save.puzzleRefreshes || 0; }

  _resetRunStats() {
    this.rotations = 0;
    this.score = 0;
    this.syncCount = 0;
    this.hintCell = null;
    this._emit("moves", 0);
    this._emit("score", 0);
    this._recompute();
  }

  _newPuzzle(tierParams, rng) {
    this._rng = rng;
    this._tierParams = tierParams;
    this.puzzle = generatePuzzle({ ...tierParams, rng });
    this.cursor = { x: 0, y: 0 };
    this.lastLitCount = 0;
    this.solvedLock = false;
    this._recompute();
  }

  _resetCurrentPuzzle() {
    if (!this.puzzle || this.solvedLock) return;
    // Re-scramble the same layout via a fresh rng draw so it isn't trivially undoable.
    for (let y = 0; y < this.puzzle.size; y++) {
      for (let x = 0; x < this.puzzle.size; x++) {
        const t = this.puzzle.grid[y][x];
        if (!t.fixed) t.rot = Math.floor(Math.random() * 4);
      }
    }
    this.rotations = 0;
    this._emit("moves", 0);
    this._recompute();
  }

  // ---------- gameplay ----------

  _rotate(x, y, dir) {
    if (!this.puzzle || this.solvedLock || this.puzzle.grid[y][x].fixed) return;
    if (!rotateTile(this.puzzle, x, y, dir)) return;
    this.rotations++;
    this._emit("moves", this.rotations);
    this._sfx(audio.playClick);
    this.hintCell = null;
    this._recompute(true);
  }

  _sfx(fn) { if (this.save.soundOn) fn(); }

  _recompute(fromMove = false) {
    const result = evaluate(this.puzzle);
    applyFlowToGrid(this.puzzle, result);
    const litCount = result.bulbs.filter(b => b.lit).length;
    if (fromMove) {
      const delta = litCount - this.lastLitCount;
      if (delta > 0) {
        this._sfx(audio.playConnectHum);
        this.score += 100 * delta;
      }
      if (delta >= 2) {
        this.syncCount++;
        this.score += 150 * delta;
        this._sfx(audio.playSyncChord);
      }
      this._emit("score", this.score);
    }
    this.lastLitCount = litCount;
    if (isSolved(result) && !this.solvedLock) {
      // Let the player actually see the last bulb light up before the win screen covers
      // the board — celebrate first, then transition. Input is locked during the pause.
      this.solvedLock = true;
      this._sfx(audio.playWinFanfare);
      const delay = this.mode === "timeattack" ? 550 : 900;
      setTimeout(() => this._onSolved(), delay);
    }
  }

  _onSolved() {
    const idealRotations = this._countNonDecoyNonFixed();
    const efficiency = Math.max(0, idealRotations * 3 - this.rotations) * 10;
    this.score += 500 + efficiency;
    this._emit("score", this.score);

    if (this.mode === "timeattack") {
      this.puzzlesSolved++;
      this.timeLeft = Math.min(90, this.timeLeft + 15);
      this.taSize = Math.min(9, this.taSize + (this.puzzlesSolved % 2 === 0 ? 1 : 0));
      const rng = mulberry32((Date.now() * 9301 + 49297 + this.puzzlesSolved) >>> 0);
      this._newPuzzle({ size: this.taSize, colorCount: this.puzzlesSolved > 2 ? 3 : 2, allowBranch: this.puzzlesSolved > 3 }, rng);
      this._emit("solvedTick", { moves: this.rotations, sync: this.syncCount, score: this.score });
      return;
    }

    if (this.mode === "classic") {
      // Only advance the unlock frontier if this was the highest unlocked level —
      // replaying an already-cleared level must not skip-unlock further levels.
      if (this.currentLevel === this.save.classicLevel && this.save.classicLevel < TOTAL_LEVELS) {
        this.save.classicLevel++;
        this.save.puzzleRefreshes = Math.min(9, (this.save.puzzleRefreshes || 0) + 1);
      }
      writeSave(this.save);
    }
    if (this.mode === "daily") {
      const key = dailySeedString();
      const best = this.save.dailyBest[key];
      if (!best || this.score > best) { this.save.dailyBest[key] = this.score; writeSave(this.save); }
    }
    this.running = false;
    this._emit("win", { moves: this.rotations, sync: this.syncCount, score: this.score,
      best: this.mode === "daily" ? this.save.dailyBest[dailySeedString()] : null });
  }

  _countNonDecoyNonFixed() {
    let n = 0;
    for (const row of this.puzzle.grid) for (const t of row) if (!t.fixed && !t.isDecoy) n++;
    return n;
  }

  // ---------- power-ups ----------

  usePower(kind) {
    if (!this.puzzle || this.solvedLock) return false;
    if ((this.save.powerCharges[kind] || 0) <= 0) return false;
    this.save.powerCharges[kind]--;
    writeSave(this.save);

    if (kind === "preview") {
      const target = this._findWrongPathTile();
      if (target) {
        this.hintCell = { x: target.x, y: target.y };
        this.hintTimer = 2200;
      }
    } else if (kind === "autofix") {
      const target = this._findWrongPathTile();
      if (target) {
        const t = this.puzzle.grid[target.y][target.x];
        t.rot = t.solutionRot;
        this.rotations++;
        this._emit("moves", this.rotations);
        this._sfx(audio.playClick);
        this._recompute(true);
      }
    } else if (kind === "source") {
      // Reveals the full correct flow for a few seconds as a strong hint overlay.
      this._revealSolution = true;
      setTimeout(() => { this._revealSolution = false; }, 3000);
    }
    return true;
  }

  _findWrongPathTile() {
    const { grid, size } = this.puzzle;
    const candidates = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = grid[y][x];
        if (!t.fixed && t.solutionRot !== null && t.rot !== t.solutionRot) candidates.push({ x, y });
      }
    }
    if (!candidates.length) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  chargesSnapshot() { return { ...this.save.powerCharges }; }

  // ---------- settings ----------

  setSoundOn(on) { this.save.soundOn = on; writeSave(this.save); }
  setMusicOn(on) {
    this.save.musicOn = on;
    writeSave(this.save);
    if (on) audio.startAmbient(); else audio.stopAmbient();
  }
  resetProgress() {
    this.save.classicLevel = 1;
    this.save.dailyBest = {};
    this.save.timeAttackBest = 0;
    this.save.puzzleRefreshes = 3;
    this.save.powerCharges = { preview: 1, autofix: 1, source: 1 };
    writeSave(this.save);
  }

  // ---------- loop ----------

  _loop(now) {
    requestAnimationFrame(this._loop);
    if (this.paused) return;
    this._pollGamepad();
    if (this.mode === "timeattack" && this.running) {
      if (!this._lastTick) this._lastTick = now;
      const dt = now - this._lastTick;
      this._lastTick = now;
      this.timeLeft -= dt / 1000;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.running = false;
        if (this.puzzlesSolved > this.save.timeAttackBest) {
          this.save.timeAttackBest = this.puzzlesSolved;
        }
        writeSave(this.save);
        this._emit("timeup", { solved: this.puzzlesSolved, score: this.score,
          best: this.save.timeAttackBest });
      }
      this._emit("time", Math.ceil(this.timeLeft));
    } else {
      this._lastTick = now;
    }

    if (this.hintTimer > 0) {
      this.hintTimer -= 16.7;
      if (this.hintTimer <= 0) this.hintCell = null;
    }

    this._render();

    if (this._devFlag) {
      this._frames++;
      if (now - this._fpsAt >= 500) {
        this._fps = Math.round((this._frames * 1000) / (now - this._fpsAt));
        this._frames = 0; this._fpsAt = now;
        this._devEl.textContent = `${this._fps} fps · tiles ${this.puzzle ? this.puzzle.size * this.puzzle.size : 0}`;
      }
    }
  }

  _render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (!this.puzzle) return;
    const layout = this._layout();
    renderBoard(ctx, this.puzzle, layout, this.cursor, this.hintCell, !!this._revealSolution);
  }

  _emit(type, detail) {
    this.root.dispatchEvent(new CustomEvent("game:" + type, { detail }));
  }
}
