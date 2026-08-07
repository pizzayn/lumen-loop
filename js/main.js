import { STR } from "./strings.js";
import { LumenLoop, TOTAL_LEVELS } from "./game.js";

// Apply all external strings — zero literal UI text in markup or code.
for (const el of document.querySelectorAll("[data-str]")) {
  const key = el.getAttribute("data-str");
  if (STR[key] !== undefined) el.textContent = STR[key];
}

const screens = {
  home: document.getElementById("screen-home"),
  menu: document.getElementById("screen-menu"),
  levels: document.getElementById("screen-levels"),
  settings: document.getElementById("screen-settings"),
  howto: document.getElementById("screen-howto"),
  game: document.getElementById("screen-game"),
  win: document.getElementById("screen-win"),
  timeup: document.getElementById("screen-timeup"),
};
let lastMenuLikeScreen = "home"; // where "how to play" and settings should return to
function show(name) {
  for (const k in screens) screens[k].classList.toggle("hidden", k !== name);
  if (["home", "menu", "levels"].includes(name)) lastMenuLikeScreen = name;
}

const game = new LumenLoop(document.getElementById("screen-game"));
if (new URLSearchParams(location.search).has("dev")) window.__lumenLoop = game;

function refreshCharges() {
  const c = game.chargesSnapshot();
  document.getElementById("count-preview").textContent = c.preview || 0;
  document.getElementById("count-autofix").textContent = c.autofix || 0;
  document.getElementById("count-source").textContent = c.source || 0;
  document.getElementById("count-refresh").textContent = game.refreshCount();
}
refreshCharges();

function renderLevelGrid() {
  const grid = document.getElementById("level-grid");
  grid.innerHTML = "";
  for (let lvl = 1; lvl <= TOTAL_LEVELS; lvl++) {
    const unlocked = game.isLevelUnlocked(lvl);
    const isFrontier = lvl === game.save.classicLevel;
    const b = document.createElement("button");
    b.className = "level-cell" + (unlocked ? (isFrontier ? " current" : "") : " locked");
    b.textContent = lvl;
    b.disabled = !unlocked;
    b.dataset.level = lvl;
    if (unlocked) b.setAttribute("data-action", "start-level");
    else b.title = STR["levels.locked"];
    grid.appendChild(b);
  }
}

function updateSettingsUI() {
  const soundBtn = document.getElementById("toggle-sound");
  const musicBtn = document.getElementById("toggle-music");
  soundBtn.textContent = game.save.soundOn ? STR["settings.on"] : STR["settings.off"];
  soundBtn.classList.toggle("off", !game.save.soundOn);
  musicBtn.textContent = game.save.musicOn ? STR["settings.on"] : STR["settings.off"];
  musicBtn.classList.toggle("off", !game.save.musicOn);
}
updateSettingsUI();
if (game.save.musicOn) game.setMusicOn(true); // resume ambient loop if the player left it on

let toastTimer = null;
function toast(msg) {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.style.cssText = "position:fixed;left:50%;bottom:96px;transform:translateX(-50%);" +
      "background:#3A2E55;border:2px solid #FFC93C;color:#fff;padding:10px 16px;" +
      "border-radius:14px;font-size:13px;font-weight:700;z-index:50;opacity:0;" +
      "transition:opacity .2s ease;pointer-events:none";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.opacity = "1";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = "0"; }, 1600);
}

game.root.addEventListener("game:mode", e => { document.getElementById("hud-mode-value").textContent = e.detail; });
game.root.addEventListener("game:moves", e => { document.getElementById("hud-moves").textContent = e.detail; });
game.root.addEventListener("game:score", e => { document.getElementById("hud-score").textContent = e.detail; });
game.root.addEventListener("game:time", e => { document.getElementById("hud-timer").textContent = e.detail; });
game.root.addEventListener("game:timerVisible", e => {
  document.getElementById("hud-timer-wrap").classList.toggle("hidden", !e.detail);
});
game.root.addEventListener("game:refreshVisible", e => {
  document.querySelector('[data-action="refresh-puzzle"]').classList.toggle("hidden", !e.detail);
});

game.root.addEventListener("game:win", e => {
  const d = e.detail;
  document.getElementById("win-moves").textContent = d.moves;
  document.getElementById("win-sync").textContent = d.sync;
  document.getElementById("win-score").textContent = d.score;
  const bestEl = document.getElementById("win-best");
  if (d.best != null) {
    bestEl.textContent = STR["best.local"] + d.best;
    bestEl.classList.remove("hidden");
  } else bestEl.classList.add("hidden");
  refreshCharges();
  show("win");
});

game.root.addEventListener("game:solvedTick", () => {
  // Time Attack keeps rolling — no modal, the HUD score/moves already reflect it live.
});

game.root.addEventListener("game:timeup", e => {
  const d = e.detail;
  document.getElementById("timeup-solved").textContent = d.solved;
  document.getElementById("timeup-score").textContent = d.score;
  const bestEl = document.getElementById("timeup-best");
  bestEl.textContent = STR["best.local"] + d.best;
  bestEl.classList.remove("hidden");
  show("timeup");
});

function enterGame(started) {
  if (!started) return;
  show("game");
  game._resize(); // screen was display:none, so the canvas had no real layout size yet
  refreshCharges();
}

document.body.addEventListener("click", e => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const action = btn.getAttribute("data-action");
  switch (action) {
    case "open-modes": show("menu"); break;
    case "open-levels": renderLevelGrid(); show("levels"); break;
    case "open-settings": updateSettingsUI(); show("settings"); break;
    case "back-home": show("home"); break;
    case "back-menu": show("menu"); break;

    case "start-level": {
      const lvl = Number(btn.dataset.level);
      show("game");
      game._resize();
      enterGame(game.startClassic(lvl));
      break;
    }
    case "start-daily":
      show("game"); game._resize();
      game.startDaily();
      enterGame(true);
      break;
    case "start-timeattack":
      show("game"); game._resize();
      game.startTimeAttack();
      enterGame(true);
      break;

    case "next-puzzle":
      show("game");
      game._resize();
      if (game.mode === "classic") {
        const nextLevel = Math.min(game.currentLevel + 1, game.save.classicLevel);
        enterGame(game.startClassic(nextLevel));
      }
      else if (game.mode === "daily") { game.startDaily(); enterGame(true); }
      else { game.startTimeAttack(); enterGame(true); }
      break;

    case "open-howto": show("howto"); break;
    case "close-howto": show(lastMenuLikeScreen); break;
    case "quit": game.running = false; show("menu"); break;

    case "refresh-puzzle":
      if (!game.useRefresh()) toast(STR["toast.noRefresh"]);
      else toast(STR["toast.refreshed"]);
      refreshCharges();
      break;

    case "power-preview":
    case "power-autofix":
    case "power-source": {
      const kind = btn.dataset.power;
      if (!game.usePower(kind)) toast(STR["toast.noCharge"]);
      refreshCharges();
      break;
    }

    case "toggle-sound":
      game.setSoundOn(!game.save.soundOn);
      updateSettingsUI();
      break;
    case "toggle-music":
      game.setMusicOn(!game.save.musicOn);
      updateSettingsUI();
      break;
    case "reset-progress":
      if (confirm(STR["settings.resetConfirm"])) {
        game.resetProgress();
        refreshCharges();
        toast(STR["toast.progressReset"]);
      }
      break;
  }
});

show("home");
