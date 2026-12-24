const STORAGE_KEY = "castle-siege-v2";
const START_SCORE = 10;
const TICK_MS = 30000;

const TEAMS = {
  crimson: {
    defaultName: "Crimson Keep",
    color: "#b4332a",
    deep: "#7d221c",
    tunic: "#c4452d",
  },
  azure: {
    defaultName: "Azure Keep",
    color: "#1f5f8b",
    deep: "#143e5c",
    tunic: "#2f78a8",
  },
};

const STATUS_COPY = [
  { max: 0, label: "Walls failing" },
  { max: 2, label: "Castle under strain" },
  { max: 5, label: "Holding the walls" },
  { max: 9, label: "Strong defense" },
  { max: Infinity, label: "Fortress unbreached" },
];

const defaultState = () => ({
  crimson: { name: TEAMS.crimson.defaultName, score: START_SCORE },
  azure: { name: TEAMS.azure.defaultName, score: START_SCORE },
  paused: false,
  remainingMs: TICK_MS,
  outcome: null,
});

let state = loadState();
const armyTravel = new WeakMap();

const els = {
  crimsonName: document.getElementById("crimson-name"),
  azureName: document.getElementById("azure-name"),
  crimsonScore: document.getElementById("crimson-score"),
  azureScore: document.getElementById("azure-score"),
  crimsonStatus: document.getElementById("crimson-status"),
  azureStatus: document.getElementById("azure-status"),
  crimsonSiege: document.getElementById("crimson-siege"),
  azureSiege: document.getElementById("azure-siege"),
  crimsonCaption: document.getElementById("crimson-caption"),
  azureCaption: document.getElementById("azure-caption"),
  resetBtn: document.getElementById("reset-btn"),
  resetDialog: document.getElementById("reset-dialog"),
  fullscreenBtn: document.getElementById("fullscreen-btn"),
  clockLabel: document.getElementById("clock-label"),
  clockValue: document.getElementById("clock-value"),
  pauseBtn: document.getElementById("pause-btn"),
  result: document.getElementById("result"),
};

let deadline = null;
let clockTimer = null;

els.crimsonSiege.insertAdjacentHTML("beforeend", buildSiegeSvg("left", "crimson"));
els.azureSiege.insertAdjacentHTML("beforeend", buildSiegeSvg("right", "azure"));

bindUi();
render();
startClock();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const crimson = sanitizeTeam(parsed.crimson, "crimson");
    const azure = sanitizeTeam(parsed.azure, "azure");
    const outcome = parsed.outcome === "crimson" || parsed.outcome === "azure" || parsed.outcome === "draw"
      ? parsed.outcome
      : crimson.score === 0 && azure.score === 0
        ? "draw"
        : crimson.score === 0
          ? "crimson"
          : azure.score === 0
            ? "azure"
            : null;
    const remainingMs = Number.isFinite(parsed.remainingMs)
      ? Math.min(TICK_MS, Math.max(0, parsed.remainingMs))
      : TICK_MS;
    return {
      crimson,
      azure,
      paused: Boolean(parsed.paused) || outcome !== null,
      remainingMs,
      outcome,
    };
  } catch {
    return defaultState();
  }
}

function sanitizeTeam(team, key) {
  const fallback = defaultState()[key];
  const name = typeof team?.name === "string" ? team.name.trim().slice(0, 20) : "";
  const score = Number.isFinite(team?.score) ? Math.max(0, Math.floor(team.score)) : START_SCORE;
  return { name: name || fallback.name, score };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function bindUi() {
  document.querySelectorAll(".score-btn").forEach((button) => {
    button.addEventListener("click", () => {
      changeScore(button.dataset.team, Number(button.dataset.delta));
    });
  });

  els.crimsonName.addEventListener("input", () => renameTeam("crimson", els.crimsonName.value));
  els.azureName.addEventListener("input", () => renameTeam("azure", els.azureName.value));
  els.crimsonName.addEventListener("blur", () => commitName("crimson"));
  els.azureName.addEventListener("blur", () => commitName("azure"));

  els.resetBtn.addEventListener("click", () => els.resetDialog.showModal());
  els.resetDialog.addEventListener("close", () => {
    if (els.resetDialog.returnValue === "confirm") {
      resetGame();
    }
  });

  els.pauseBtn.addEventListener("click", togglePause);

  window.addEventListener("pagehide", () => {
    if (!state.paused && !state.outcome) captureRemaining();
    saveState();
  });

  els.fullscreenBtn.addEventListener("click", toggleFullscreen);
  document.addEventListener("fullscreenchange", () => {
    els.fullscreenBtn.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
  });
}

function renameTeam(team, value) {
  state[team].name = value.slice(0, 20);
  saveState();
  updateSiegeLabels();
}

function commitName(team) {
  const trimmed = state[team].name.trim();
  state[team].name = trimmed || TEAMS[team].defaultName;
  saveState();
  render();
}

function changeScore(team, delta) {
  if (state.outcome) return;
  const next = Math.max(0, state[team].score + delta);
  if (next === state[team].score) return;
  state[team].score = next;
  settleOutcome();
  saveState();
  render({ flashTeam: team, flash: delta > 0 ? "boost" : "hit" });
}

function resetGame() {
  const names = { crimson: state.crimson.name, azure: state.azure.name };
  state = defaultState();
  state.crimson.name = names.crimson;
  state.azure.name = names.azure;
  saveState();
  render();
  startClock();
}

function togglePause() {
  if (state.outcome) return;
  if (state.paused) {
    state.paused = false;
    startClock();
  } else {
    captureRemaining();
    state.paused = true;
    stopClock();
  }
  saveState();
  render();
}

function startClock() {
  stopClock();
  if (state.paused || state.outcome) {
    deadline = null;
    updateClock();
    return;
  }
  deadline = Date.now() + state.remainingMs;
  clockTimer = window.setInterval(onClockTick, 200);
  updateClock();
}

function stopClock() {
  if (clockTimer !== null) {
    window.clearInterval(clockTimer);
    clockTimer = null;
  }
}

function captureRemaining() {
  if (deadline !== null) {
    state.remainingMs = Math.max(0, deadline - Date.now());
  }
}

function onClockTick() {
  if (state.paused || state.outcome || deadline === null) return;
  const left = deadline - Date.now();
  if (left > 0) {
    state.remainingMs = left;
    updateClock();
    return;
  }
  state.crimson.score = Math.max(0, state.crimson.score - 1);
  state.azure.score = Math.max(0, state.azure.score - 1);
  state.remainingMs = TICK_MS;
  settleOutcome();
  saveState();
  render({ flashTeam: "both", flash: "hit" });
  if (!state.outcome) {
    deadline = Date.now() + TICK_MS;
  } else {
    stopClock();
    deadline = null;
  }
}

function settleOutcome() {
  const crimsonDown = state.crimson.score === 0;
  const azureDown = state.azure.score === 0;
  if (crimsonDown && azureDown) state.outcome = "draw";
  else if (crimsonDown) state.outcome = "crimson";
  else if (azureDown) state.outcome = "azure";
  else state.outcome = null;
  if (state.outcome) {
    state.paused = true;
    stopClock();
    deadline = null;
  }
}

function updateClock() {
  if (state.outcome) {
    els.clockLabel.textContent = "Siege over";
    els.clockValue.textContent = "0:00";
    els.pauseBtn.hidden = true;
    return;
  }
  els.pauseBtn.hidden = false;
  els.pauseBtn.textContent = state.paused ? "Resume" : "Pause";
  els.clockLabel.textContent = state.paused ? "Siege paused" : "Both teams lose a point in";
  const seconds = Math.ceil((state.paused || deadline === null ? state.remainingMs : Math.max(0, deadline - Date.now())) / 1000);
  els.clockValue.textContent = `0:${String(seconds).padStart(2, "0")}`;
}

function resultText() {
  if (state.outcome === "draw") return "Both castles have fallen.";
  if (state.outcome === "crimson") return `${state.azure.name} wins. ${state.crimson.name} has fallen.`;
  if (state.outcome === "azure") return `${state.crimson.name} wins. ${state.azure.name} has fallen.`;
  return "";
}

function render(effect) {
  els.crimsonName.value = state.crimson.name;
  els.azureName.value = state.azure.name;
  els.crimsonScore.textContent = String(state.crimson.score);
  els.azureScore.textContent = String(state.azure.score);
  els.crimsonStatus.textContent = state.crimson.score === 0 ? "Castle fallen" : statusFor(state.crimson.score);
  els.azureStatus.textContent = state.azure.score === 0 ? "Castle fallen" : statusFor(state.azure.score);

  document.querySelectorAll(".score-btn").forEach((button) => {
    const team = button.dataset.team;
    const removing = button.dataset.delta === "-1";
    button.disabled = Boolean(state.outcome) || (removing && state[team].score === 0);
  });

  els.result.hidden = !state.outcome;
  els.result.textContent = resultText();
  updateClock();

  updateSiege(els.crimsonSiege, "crimson", state.crimson.score, state.azure);
  updateSiege(els.azureSiege, "azure", state.azure.score, state.crimson);

  els.crimsonSiege.classList.toggle("is-fallen", state.crimson.score === 0);
  els.azureSiege.classList.toggle("is-fallen", state.azure.score === 0);

  if (effect?.flashTeam) {
    const sieges = effect.flashTeam === "both"
      ? [els.crimsonSiege, els.azureSiege]
      : [effect.flashTeam === "crimson" ? els.crimsonSiege : els.azureSiege];
    sieges.forEach((siege) => {
      siege.classList.remove("is-hit", "is-boost");
      void siege.offsetWidth;
      siege.classList.add(effect.flash === "boost" ? "is-boost" : "is-hit");
    });
  }
}

function updateSiegeLabels() {
  els.crimsonCaption.textContent = `${state.azure.name} army is attacking`;
  els.azureCaption.textContent = `${state.crimson.name} army is attacking`;
}

function updateSiege(root, defenderKey, points, attacker) {
  const weakness = weaknessFor(points);
  const side = root.dataset.side;
  const army = root.querySelector(".army");
  const near = side === "left" ? 238 : 348;
  const far = side === "left" ? 548 : 28;
  const x = far + (near - far) * weakness;
  moveArmy(army, x);

  root.style.setProperty("--weakness", weakness.toFixed(3));
  root.dataset.defense = defenseBand(points);

  const defenders = root.querySelectorAll(".defender");
  const shown = Math.min(defenders.length, points === 0 ? 2 : 2 + Math.min(points, defenders.length - 2));
  defenders.forEach((node, index) => {
    node.style.opacity = index < shown ? "1" : "0";
  });

  root.querySelectorAll(".arrow").forEach((node, index) => {
    const show = points >= 2 && index < Math.min(4, points - 1);
    node.style.opacity = show ? "0.95" : "0";
    node.style.animationPlayState = show ? "running" : "paused";
  });

  const damage = root.querySelector(".damage");
  damage.style.opacity = String(Math.min(1, weakness * 1.15));
  root.querySelector(".smoke-layer").style.opacity = points === 0 ? "1" : points < 3 ? "0.45" : "0";
  root.querySelector(".gate-open").style.opacity = points === 0 ? "1" : "0";
  root.querySelector(".gate-shut").style.opacity = points === 0 ? "0" : "1";
  root.querySelector(".shield-glow").style.opacity = String(0.12 + (1 - weakness) * 0.7);

  const ladder = root.querySelector(".ladder");
  ladder.style.opacity = weakness > 0.55 ? "1" : "0";

  setText(root, ".point-readout", `${points} ${points === 1 ? "point" : "points"}`);
  if (defenderKey === "crimson") {
    els.crimsonCaption.textContent = `${attacker.name} army is attacking`;
  } else {
    els.azureCaption.textContent = `${attacker.name} army is attacking`;
  }
}

function moveArmy(army, targetX) {
  const previous = armyTravel.get(army);
  armyTravel.set(army, targetX);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (previous === undefined || reduceMotion || previous === targetX) {
    army.setAttribute("transform", `translate(${targetX} 18) scale(1.18)`);
    return;
  }

  const started = performance.now();
  const token = (army._moveToken || 0) + 1;
  army._moveToken = token;

  const step = (now) => {
    if (army._moveToken !== token) return;
    const t = Math.min(1, (now - started) / 700);
    const eased = 1 - (1 - t) ** 3;
    const x = previous + (targetX - previous) * eased;
    army.setAttribute("transform", `translate(${x} 18) scale(1.18)`);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function weaknessFor(points) {
  const held = Math.min(Math.max(points, 0), 12);
  return Math.max(0.08, 1 - held / 12);
}

function defenseBand(points) {
  if (points <= 0) return "0";
  if (points <= 2) return "1";
  if (points <= 5) return "2";
  if (points <= 9) return "3";
  return "4";
}

function statusFor(points) {
  return STATUS_COPY.find((entry) => points <= entry.max).label;
}

function setText(root, selector, value) {
  const node = root.querySelector(selector);
  if (node) node.textContent = value;
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else {
    document.documentElement.requestFullscreen?.();
  }
}

function buildSiegeSvg(side, defenderKey) {
  const defender = TEAMS[defenderKey];
  const attackerKey = defenderKey === "crimson" ? "azure" : "crimson";
  const attacker = TEAMS[attackerKey];
  const castleX = side === "left" ? 78 : 492;
  const flipArmy = side === "right";

  return `
    <svg viewBox="0 0 780 460" preserveAspectRatio="xMidYMid meet" role="img" aria-hidden="true">
      <defs>
        <linearGradient id="sky-${side}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#8ec4e0"/>
          <stop offset="0.62" stop-color="#d7e7c8"/>
          <stop offset="1" stop-color="#c9d7a4"/>
        </linearGradient>
        <linearGradient id="grass-${side}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#6f9a4d"/>
          <stop offset="1" stop-color="#3f6d3a"/>
        </linearGradient>
      </defs>
      <rect x="-80" y="-80" width="940" height="620" fill="url(#sky-${side})"/>
      <circle cx="${side === "left" ? 640 : 120}" cy="78" r="34" fill="#f2d27a"/>
      <path d="M-80 250 C120 210 210 230 320 248 C470 272 560 214 860 246 L860 540 L-80 540 Z" fill="#8eae63"/>
      <path d="M-80 300 C160 270 280 312 420 292 C560 274 660 318 860 296 L860 540 L-80 540 Z" fill="url(#grass-${side})"/>
      <ellipse cx="390" cy="418" rx="300" ry="18" fill="rgba(36,25,16,0.08)"/>

      <g class="castle-body" transform="translate(${castleX} 8) scale(1.12)">
        <ellipse class="shield-glow" cx="98" cy="250" rx="118" ry="92" fill="${defender.color}" opacity="0.2"/>
        <g class="standing-castle">
          ${castleMarkup(defender, side)}
        </g>
        ${rubbleMarkup()}
        <text class="point-readout" x="98" y="362" text-anchor="middle" font-family="Nunito, sans-serif" font-size="14" font-weight="800" fill="#241910"></text>
      </g>

      <g class="army" transform="translate(${side === "left" ? 238 : 348} 18) scale(1.18)">
        <g transform="${flipArmy ? "translate(170 0) scale(-1 1)" : ""}">
          ${armyMarkup(attacker)}
        </g>
      </g>
    </svg>
  `;
}

function rubbleMarkup() {
  return `
    <g class="rubble" opacity="0">
      <rect x="34" y="292" width="30" height="16" rx="2" fill="#d9cbb3" stroke="#2b2118" stroke-width="2" transform="rotate(-22 49 300)"/>
      <rect x="70" y="308" width="38" height="15" rx="2" fill="#cfc1a8" stroke="#2b2118" stroke-width="2" transform="rotate(14 89 315)"/>
      <rect x="112" y="286" width="28" height="18" rx="2" fill="#e7dcc8" stroke="#2b2118" stroke-width="2" transform="rotate(-10 126 295)"/>
      <rect x="92" y="248" width="16" height="46" rx="2" fill="#e4d7c0" stroke="#2b2118" stroke-width="2" transform="rotate(68 100 271)"/>
      <path d="M52 214 L40 318" stroke="#6a5340" stroke-width="3"/>
      <path d="M146 206 L158 322" stroke="#6a5340" stroke-width="3"/>
    </g>
  `;
}

function castleMarkup(team, side) {
  const shot = side === "left" ? 1 : -1;
  const arrowStart = side === "left" ? 118 : 78;
  return `
    <g fill="#efe4cc" stroke="#2b2118" stroke-width="3" stroke-linejoin="round">
      <rect x="28" y="168" width="46" height="168" rx="4"/>
      <rect x="122" y="168" width="46" height="168" rx="4"/>
      <rect x="62" y="198" width="72" height="138"/>
      <path d="M54 168h52l-8-28H62z"/>
      <rect x="20" y="150" width="16" height="22"/>
      <rect x="44" y="150" width="16" height="22"/>
      <rect x="68" y="150" width="16" height="22"/>
      <rect x="114" y="150" width="16" height="22"/>
      <rect x="138" y="150" width="16" height="22"/>
      <rect x="162" y="150" width="16" height="22"/>
      <rect x="78" y="176" width="18" height="16"/>
      <rect x="104" y="176" width="18" height="16"/>
    </g>
    <rect x="44" y="214" width="14" height="18" rx="2" fill="#7ea0b5" stroke="#2b2118" stroke-width="2"/>
    <rect x="138" y="214" width="14" height="18" rx="2" fill="#7ea0b5" stroke="#2b2118" stroke-width="2"/>
    <rect x="90" y="228" width="16" height="22" rx="2" fill="#7ea0b5" stroke="#2b2118" stroke-width="2"/>
    <g class="gate-shut">
      <path d="M78 336 V292 a20 20 0 0 1 40 0 V336 Z" fill="#6b4428" stroke="#2b2118" stroke-width="3"/>
      <path d="M88 300 V336 M98 294 V336 M108 300 V336" stroke="#d9c39a" stroke-width="2"/>
    </g>
    <g class="gate-open">
      <path d="M78 336 V292 a20 20 0 0 1 40 0 V336 Z" fill="#2a2118" stroke="#2b2118" stroke-width="3"/>
    </g>
    <g class="damage" fill="none" stroke="#6a5340" stroke-width="2.5" opacity="0.8">
      <path d="M40 210 l10 16 -8 10"/>
      <path d="M150 188 l-8 18 12 8"/>
      <path d="M70 250 l14 8 -6 14"/>
      <path d="M48 300 h18"/>
    </g>
    <g class="smoke-layer">
      <g transform="translate(52 150)"><circle class="smoke" r="10" fill="#d9d3c8"/></g>
      <g transform="translate(146 146)"><circle class="smoke" r="12" fill="#cfc8bc"/></g>
      <g transform="translate(98 188)"><circle class="smoke" r="9" fill="#e7b089"/></g>
    </g>
    <g transform="translate(98 140)">
      <g class="flag">
        <path d="M0 0 v-34" stroke="#2b2118" stroke-width="3"/>
        <path d="M0 -34 h28 l-7 8 7 8 H0 Z" fill="${team.color}" stroke="#2b2118" stroke-width="2"/>
      </g>
    </g>
    ${defenderMarkup(team)}
    <g class="arrows" fill="none" stroke="#2b2118" stroke-width="2">
      <path class="arrow" d="M${arrowStart} 176 l${18 * shot} 8" style="--arrow-x: ${70 * shot}px"/>
      <path class="arrow" d="M${arrowStart + 8 * shot} 190 l${18 * shot} 8" style="--arrow-x: ${80 * shot}px; animation-delay: .3s"/>
      <path class="arrow" d="M98 210 l${22 * shot} 10" style="--arrow-x: ${90 * shot}px; animation-delay: .55s"/>
      <path class="arrow" d="M${arrowStart - 6 * shot} 168 l${16 * shot} 6" style="--arrow-x: ${74 * shot}px; animation-delay: .8s"/>
    </g>
  `;
}

function defenderMarkup(team) {
  const spots = [
    [40, 146],
    [78, 172],
    [112, 172],
    [148, 146],
    [98, 196],
  ];
  return spots
    .map(
      ([x, y], index) => `
      <g transform="translate(${x} ${y})">
        <g class="defender" style="animation-delay:${index * 0.15}s">
          <circle cx="0" cy="-10" r="6" fill="#f0c7a0" stroke="#2b2118" stroke-width="1.5"/>
          <rect x="-6" y="-4" width="12" height="14" rx="3" fill="${team.tunic}" stroke="#2b2118" stroke-width="1.5"/>
          <path d="M6 -2 l10 -8" stroke="#2b2118" stroke-width="1.5"/>
        </g>
      </g>`
    )
    .join("");
}

function armyMarkup(team) {
  const soldiers = [
    [18, 348],
    [52, 356],
    [86, 346],
    [40, 378],
    [78, 382],
    [112, 370],
  ];
  const figures = soldiers
    .map(
      ([x, y], index) => `
      <g transform="translate(${x} ${y})">
        <g class="soldier" style="animation-delay:${(index % 3) * 0.12}s">
          <circle cx="0" cy="-16" r="7" fill="#f0c7a0" stroke="#2b2118" stroke-width="1.6"/>
          <rect x="-7" y="-9" width="14" height="18" rx="4" fill="${team.tunic}" stroke="#2b2118" stroke-width="1.6"/>
          <path d="M-7 2 l-4 12 M7 2 l4 12" stroke="#2b2118" stroke-width="2"/>
          <path d="M8 -8 l16 -2" stroke="#2b2118" stroke-width="2"/>
          <path d="M22 -14 l6 4 -6 4" fill="#d9c39a" stroke="#2b2118" stroke-width="1.2"/>
        </g>
      </g>`
    )
    .join("");

  return `
    ${figures}
    <g class="ladder" opacity="0">
      <path d="M128 392 L150 318" stroke="#6b4428" stroke-width="4"/>
      <path d="M140 392 L162 318" stroke="#6b4428" stroke-width="4"/>
      <path d="M132 372 h14 M136 354 h14 M140 336 h14" stroke="#6b4428" stroke-width="3"/>
    </g>
  `;
}
