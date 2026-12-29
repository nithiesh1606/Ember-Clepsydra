"use strict";

// Game configuration
const GAME_CONFIG = {
  width: 960,
  height: 600,
  background: {
    innerColor: "#2a1714",
    midColor: "#170e10",
    outerColor: "#0c080a",
  },
};

// Game states enum
const GAME_STATES = Object.freeze({
  MENU: "MENU",
  PLAYING: "PLAYING",
  LEVEL_COMPLETE: "LEVEL_COMPLETE",
  GAME_OVER: "GAME_OVER",
  PAUSED: "PAUSED",
});

// Global game state variables
let currentState = GAME_STATES.MENU;
let score = 0;
let level = 1;
let lives = 3;
let timeRemaining = 60;
let bellowsActive = true;
let valveOpen = true;
let interactCooldown = 0;
let feedbackMessage = "";
let feedbackColor = "#ffd27a";
let feedbackTimer = 0;
let failureReason = "";
let timingFlashColor = "#9effa9";
let timingFlashAlpha = 0;
let siphonPulseTimer = 0;
let lastSiphonDirection = null;
let mechanismStatus = "IDLE";
let dripRateMultiplier = 1.0;
const BASE_DRIP_RATE = 0.02;
const MIN_DRIP_RATE = 0.25;
const MAX_DRIP_RATE = 3.0;
const DRIP_RATE_STEP = 0.25;

/**
 * Adjusts the water drip rate multiplier within safe bounds.
 * @param {number} delta
 */
function adjustDripRate(delta) {
  if (currentState !== GAME_STATES.PLAYING) {
    return;
  }
  const next = Math.round((dripRateMultiplier + delta) * 100) / 100;
  dripRateMultiplier = Math.max(MIN_DRIP_RATE, Math.min(MAX_DRIP_RATE, next));
  showFeedback(`Drip Rate: ${dripRateMultiplier.toFixed(2)}x`, "#ffd27a");
}

/**
 * Computes and returns the current operating status of the Cinder Hearth Clepsydra.
 * @returns {string}
 */
function getMechanismStatus() {
  if (currentState === GAME_STATES.PAUSED) {
    return "PAUSED";
  }
  if (currentState !== GAME_STATES.PLAYING) {
    return "STANDBY";
  }
  if (siphonPulseTimer > 0) {
    return lastSiphonDirection === "down" ? "SIPHONING DOWN" : "SIPHONING UP";
  }
  if (!valveOpen && !bellowsActive) {
    return "HALTED (VALVE CLOSED, BELLOWS OFF)";
  }
  if (!valveOpen) {
    return "VALVE CLOSED";
  }
  if (CLEPSYDRA.upperNode.fillLevel <= MIN_NODE_FILL) {
    return "UPPER NODE EMPTY";
  }
  if (bellowsActive) {
    return "DRIPPING • BELLOWS ACTIVE";
  }
  return "DRIPPING";
}

// Input state (keyboard + mouse)
const input = {
  keys: new Set(),
  mouse: {
    x: 0,
    y: 0,
    isDown: false,
    hoveredId: null,
  },
};

// Interactive switches and siphons inside the room
const SWITCHES = [
  {
    id: "bellows_switch",
    label: "Bellows [1]",
    x: 230,
    y: 300,
    radius: 20,
    isOn: true,
    hotkey: "1",
    pulseTimer: 0,
  },
  {
    id: "valve_switch",
    label: "Valve [2]",
    x: 730,
    y: 300,
    radius: 20,
    isOn: true,
    hotkey: "2",
    pulseTimer: 0,
  },
];

// Mirror panels rotated exactly 45 degrees whenever their linked switch is toggled
const FORTY_FIVE_DEG = Math.PI / 4;

const MIRROR_PANELS = [
  {
    id: "left_mirror",
    switchId: "bellows_switch",
    x: 154,
    y: 156,
    length: 62,
    thickness: 12,
    angleDegrees: 0,
    targetAngle: 0,
    currentAngle: 0,
    p1: { x: 123, y: 156 },
    p2: { x: 185, y: 156 },
  },
  {
    id: "right_mirror",
    switchId: "valve_switch",
    x: 806,
    y: 156,
    length: 62,
    thickness: 12,
    angleDegrees: 0,
    targetAngle: 0,
    currentAngle: 0,
    p1: { x: 775, y: 156 },
    p2: { x: 837, y: 156 },
  },
];

/**
 * Returns true when a mirror panel is aligned with the clepsydra flow conduit (0/90/180/270 deg).
 * Repeated 45-degree switch toggles cleanly alternate alignment.
 * @param {object} panel
 * @returns {boolean}
 */
function isMirrorAligned(panel) {
  if (!panel) return false;
  return panel.angleDegrees % 90 === 0;
}

/**
 * Gets a mirror panel by its linked switch id.
 * @param {string} switchId
 */
function getMirrorBySwitchId(switchId) {
  return MIRROR_PANELS.find((p) => p.switchId === switchId);
}

/**
 * Updates a mirror panel's rotated collision/interaction segment endpoints.
 * @param {object} panel
 */
function updateMirrorPanelBounds(panel) {
  const halfLen = panel.length / 2;
  const dx = Math.cos(panel.currentAngle) * halfLen;
  const dy = Math.sin(panel.currentAngle) * halfLen;
  panel.p1.x = panel.x - dx;
  panel.p1.y = panel.y - dy;
  panel.p2.x = panel.x + dx;
  panel.p2.y = panel.y + dy;
}

const SIPHONS = [
  {
    id: "upper_siphon",
    label: "Siphon Down [Q]",
    x: 342,
    y: 184,
    radius: 22,
    direction: "down",
    hotkey: "q",
  },
  {
    id: "lower_siphon",
    label: "Siphon Up [R]",
    x: 618,
    y: 410,
    radius: 22,
    direction: "up",
    hotkey: "r",
  },
];

// Controllable player inside the bellows room
const PLAYER = {
  x: 468,
  y: 500,
  w: 24,
  h: 32,
  speed: 240,
  invulnTimer: 0,
};

// Dying charcoal draft hazard zones with horizontal movement & collision
const CHARCOAL_DRAFTS = [
  {
    id: "left_draft",
    label: "CHARCOAL DRAFT",
    x: 48,
    y: 454,
    w: 180,
    h: 78,
    vx: 110,
    isActive: false,
    cycleTimer: 0,
    warningTime: 1.5,
    activeTime: 2.5,
    idleTime: 3.5,
    phase: "IDLE",
  },
  {
    id: "right_draft",
    label: "CHARCOAL DRAFT",
    x: 732,
    y: 454,
    w: 180,
    h: 78,
    vx: -110,
    isActive: false,
    cycleTimer: 2.5,
    warningTime: 1.5,
    activeTime: 2.5,
    idleTime: 3.5,
    phase: "IDLE",
  },
];

// Interactive gate objects linked to upper and lower vessel target levels
const GATES = [
  {
    id: "upper_gate",
    label: "Upper Gate [G]",
    x: 280,
    y: 452,
    w: 28,
    h: 80,
    vessel: "upper",
    isOpen: false,
    openAmount: 0,
    hotkey: "g",
  },
  {
    id: "lower_gate",
    label: "Lower Gate [H]",
    x: 652,
    y: 452,
    w: 28,
    h: 80,
    vessel: "lower",
    isOpen: false,
    openAmount: 0,
    hotkey: "h",
  },
];

/**
 * Checks whether a gate's linked vessel level requirement is met.
 * @param {object} gate
 * @returns {boolean}
 */
function isGateRequirementMet(gate) {
  const levels = detectVesselLevels();
  return gate.vessel === "upper" ? levels.upperOnTarget : levels.lowerOnTarget;
}

/**
 * Attempts to open or close a gate based on its linked vessel level.
 * @param {string} id
 */
function triggerGate(id) {
  if (currentState !== GAME_STATES.PLAYING) {
    return;
  }
  const gate = GATES.find((g) => g.id === id);
  if (!gate) return;

  if (gate.isOpen) {
    gate.isOpen = false;
    playSound("switch");
    showFeedback(`${gate.label.split(" [")[0]} closed`, "#c8b6a6");
    return;
  }

  if (!isGateRequirementMet(gate)) {
    playSound("error");
    const targetPct = Math.round(VESSEL_TARGETS[gate.vessel] * 100);
    const currentPct = Math.round(CLEPSYDRA[`${gate.vessel}Node`].fillLevel * 100);
    const diff = currentPct - targetPct;
    const hint = diff > 0 ? `${diff}% too HIGH` : `${Math.abs(diff)}% too LOW`;
    timingFlashColor = "#ff4d3d";
    timingFlashAlpha = 0.32;
    showFeedback(
      `Wrong timing! ${gate.vessel.toUpperCase()} node is ${hint} (need ~${targetPct}%)`,
      "#ff6b57"
    );
    return;
  }

  gate.isOpen = true;
  score += 25;
  playSound("gate_open");
  timingFlashColor = "#72e686";
  timingFlashAlpha = 0.26;
  showFeedback(`Perfect timing! ${gate.label.split(" [")[0]} OPENED (+25)`, "#9effa9");
}

const INTERACT_COOLDOWN = 0.25;
const SIPHON_TRANSFER = 0.1;
const MIN_NODE_FILL = 0.08;
const MAX_NODE_FILL = 0.92;

// Vessel level limits and target detection config
const VESSEL_TARGETS = {
  upper: 0.5,
  lower: 0.5,
  tolerance: 0.04,
};

/**
 * Accurately detects current, min/max, and target status for both vessels.
 */
function detectVesselLevels() {
  const upper = Math.max(MIN_NODE_FILL, Math.min(MAX_NODE_FILL, CLEPSYDRA.upperNode.fillLevel));
  const lower = Math.max(MIN_NODE_FILL, Math.min(MAX_NODE_FILL, CLEPSYDRA.lowerNode.fillLevel));

  const upperOnTarget = Math.abs(upper - VESSEL_TARGETS.upper) <= VESSEL_TARGETS.tolerance;
  const lowerOnTarget = Math.abs(lower - VESSEL_TARGETS.lower) <= VESSEL_TARGETS.tolerance;

  return {
    upper,
    lower,
    upperPct: Math.round(upper * 100),
    lowerPct: Math.round(lower * 100),
    upperTargetPct: Math.round(VESSEL_TARGETS.upper * 100),
    lowerTargetPct: Math.round(VESSEL_TARGETS.lower * 100),
    upperAtMin: upper <= MIN_NODE_FILL + 0.001,
    upperAtMax: upper >= MAX_NODE_FILL - 0.001,
    lowerAtMin: lower <= MIN_NODE_FILL + 0.001,
    lowerAtMax: lower >= MAX_NODE_FILL - 0.001,
    upperOnTarget,
    lowerOnTarget,
    bothOnTarget: upperOnTarget && lowerOnTarget,
  };
}

// Simple Web Audio feedback (unlocked on first user interaction)
let audioCtx = null;
function playSound(type) {
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    if (type === "switch") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.06);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (type === "siphon") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.start(now);
      osc.stop(now + 0.16);
    } else if (type === "gate_open") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.18);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (type === "error") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.linearRampToValueAtTime(110, now + 0.12);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (type === "hit") {
      osc.type = "square";
      osc.frequency.setValueAtTime(120, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.18);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (type === "win") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.setValueAtTime(554.37, now + 0.1);
      osc.frequency.setValueAtTime(659.25, now + 0.2);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.start(now);
      osc.stop(now + 0.42);
    }
  } catch {
    // Ignore audio errors in restricted browsers
  }
}

/**
 * Displays a brief feedback message for valid/invalid interactions.
 * @param {string} message
 * @param {string} color
 */
function showFeedback(message, color = "#ffd27a") {
  feedbackMessage = message;
  feedbackColor = color;
  feedbackTimer = 1.8;
}

/**
 * Converts a mouse event to canvas-space coordinates.
 * @param {MouseEvent} event
 */
function updateMousePosition(event) {
  if (!gameState.canvas) return;
  const rect = gameState.canvas.getBoundingClientRect();
  const scaleX = gameState.canvas.width / rect.width;
  const scaleY = gameState.canvas.height / rect.height;
  input.mouse.x = (event.clientX - rect.left) * scaleX;
  input.mouse.y = (event.clientY - rect.top) * scaleY;
  input.mouse.hoveredId = findHoveredInteractable();
}

/**
 * Finds the switch or siphon currently under the mouse cursor.
 * @returns {string|null}
 */
function findHoveredInteractable() {
  const { x, y } = input.mouse;
  for (const sw of SWITCHES) {
    if (Math.hypot(x - sw.x, y - sw.y) <= sw.radius + 8) {
      return sw.id;
    }
  }
  for (const sp of SIPHONS) {
    if (Math.hypot(x - sp.x, y - sp.y) <= sp.radius + 8) {
      return sp.id;
    }
  }
  for (const g of GATES) {
    if (x >= g.x - 6 && x <= g.x + g.w + 6 && y >= g.y - 6 && y <= g.y + g.h + 6) {
      return g.id;
    }
  }
  return null;
}

/**
 * Attempts to toggle a switch by id with validation.
 * @param {string} id
 */
function triggerSwitch(id) {
  if (currentState !== GAME_STATES.PLAYING) {
    return;
  }
  if (interactCooldown > 0) {
    showFeedback("Wait a moment before toggling again.", "#ff9a8a");
    return;
  }

  const sw = SWITCHES.find((item) => item.id === id);
  if (!sw) return;

  sw.isOn = !sw.isOn;
  sw.pulseTimer = 0.55;
  interactCooldown = INTERACT_COOLDOWN;
  playSound("switch");

  // Rotate linked mirror panel by exactly 45 degrees
  const linkedPanel = MIRROR_PANELS.find((p) => p.switchId === sw.id);
  if (linkedPanel) {
    linkedPanel.angleDegrees = (linkedPanel.angleDegrees + 45) % 360;
    linkedPanel.targetAngle += FORTY_FIVE_DEG;
  }

  if (sw.id === "bellows_switch") {
    bellowsActive = sw.isOn;
    showFeedback(
      `Bellows ${bellowsActive ? "ON" : "OFF"} • Mirror ${linkedPanel ? linkedPanel.angleDegrees : 0}°`,
      bellowsActive ? "#ffd27a" : "#c8b6a6"
    );
  } else if (sw.id === "valve_switch") {
    valveOpen = sw.isOn;
    showFeedback(
      `Neck Valve ${valveOpen ? "OPEN" : "CLOSED"} • Mirror ${linkedPanel ? linkedPanel.angleDegrees : 0}°`,
      valveOpen ? "#ffd27a" : "#c8b6a6"
    );
  }
}

/**
 * Attempts to activate a siphon by id, preventing invalid interactions.
 * @param {string} id
 */
function triggerSiphon(id) {
  if (currentState !== GAME_STATES.PLAYING) {
    return;
  }
  if (interactCooldown > 0) {
    showFeedback("Siphon recharging...", "#ff9a8a");
    return;
  }

  const sp = SIPHONS.find((item) => item.id === id);
  if (!sp) return;

  if (sp.direction === "down") {
    const rightMirror = getMirrorBySwitchId("valve_switch");
    if (!isMirrorAligned(rightMirror)) {
      showFeedback(
        `Flow blocked: Right mirror at ${rightMirror.angleDegrees}° (must be 0°/90°/180°/270°)`,
        "#ff6b57"
      );
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }
    if (!valveOpen) {
      showFeedback("Cannot siphon down: Neck Valve is CLOSED!", "#ff6b57");
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }
    if (CLEPSYDRA.upperNode.fillLevel <= MIN_NODE_FILL) {
      showFeedback("Cannot siphon down: Upper node is empty!", "#ff6b57");
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }

    const amount = Math.min(SIPHON_TRANSFER, CLEPSYDRA.upperNode.fillLevel - MIN_NODE_FILL);
    CLEPSYDRA.upperNode.fillLevel -= amount;
    CLEPSYDRA.lowerNode.fillLevel = Math.min(0.92, CLEPSYDRA.lowerNode.fillLevel + amount);
    siphonPulseTimer = 0.7;
    lastSiphonDirection = "down";
    score += 10;
    interactCooldown = INTERACT_COOLDOWN;
    showFeedback("Siphoned water down (+10)", "#9effa9");
  } else {
    const leftMirror = getMirrorBySwitchId("bellows_switch");
    if (!isMirrorAligned(leftMirror)) {
      showFeedback(
        `Flow blocked: Left mirror at ${leftMirror.angleDegrees}° (must be 0°/90°/180°/270°)`,
        "#ff6b57"
      );
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }
    if (!bellowsActive) {
      showFeedback("Cannot siphon up: Bellows is OFF!", "#ff6b57");
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }
    if (CLEPSYDRA.lowerNode.fillLevel <= MIN_NODE_FILL) {
      showFeedback("Cannot siphon up: Lower node is empty!", "#ff6b57");
      interactCooldown = INTERACT_COOLDOWN;
      return;
    }

    const amount = Math.min(SIPHON_TRANSFER, CLEPSYDRA.lowerNode.fillLevel - MIN_NODE_FILL);
    CLEPSYDRA.lowerNode.fillLevel -= amount;
    CLEPSYDRA.upperNode.fillLevel = Math.min(0.92, CLEPSYDRA.upperNode.fillLevel + amount);
    siphonPulseTimer = 0.7;
    lastSiphonDirection = "up";
    score += 10;
    interactCooldown = INTERACT_COOLDOWN;
    showFeedback("Pumped water up (+10)", "#9effa9");
  }
}

/**
 * Triggers the currently hovered switch or siphon.
 * @param {string|null} targetId
 */
function interactWithTarget(targetId) {
  if (!targetId) return;
  if (SWITCHES.some((s) => s.id === targetId)) {
    triggerSwitch(targetId);
  } else if (SIPHONS.some((s) => s.id === targetId)) {
    triggerSiphon(targetId);
  } else if (GATES.some((g) => g.id === targetId)) {
    triggerGate(targetId);
  }
}

// Core canvas and runtime state
const gameState = {
  canvas: null,
  ctx: null,
  isInitialized: false,
  lastTime: 0,
  elapsedTime: 0,
  emberDrops: [],
};

/**
 * Transitions the game to a new state.
 * @param {string} newState - One of GAME_STATES values
 */
function setGameState(newState) {
  if (!Object.values(GAME_STATES).includes(newState)) {
    console.warn(`Unknown game state: ${newState}`);
    return;
  }
  currentState = newState;
}

/**
 * Resets run variables and starts playing.
 */
function startNewGame() {
  score = 0;
  level = 1;
  lives = 3;
  timeRemaining = 60;
  bellowsActive = true;
  valveOpen = true;
  dripRateMultiplier = 1.0;
  interactCooldown = 0;
  feedbackMessage = "";
  feedbackTimer = 0;
  SWITCHES.forEach((sw) => {
    sw.isOn = true;
  });
  GATES.forEach((g) => {
    g.isOpen = false;
    g.openAmount = 0;
  });
  PLAYER.x = 468;
  PLAYER.y = 500;
  PLAYER.invulnTimer = 0;
  CHARCOAL_DRAFTS[0].cycleTimer = 0;
  CHARCOAL_DRAFTS[0].phase = "IDLE";
  CHARCOAL_DRAFTS[0].isActive = false;
  CHARCOAL_DRAFTS[1].cycleTimer = 2.5;
  CHARCOAL_DRAFTS[1].phase = "IDLE";
  CHARCOAL_DRAFTS[1].isActive = false;
  VESSEL_TARGETS.upper = 0.5;
  VESSEL_TARGETS.lower = 0.5;
  VESSEL_TARGETS.tolerance = 0.04;
  MIRROR_PANELS.forEach((panel) => {
    panel.angleDegrees = 0;
    panel.targetAngle = 0;
    panel.currentAngle = 0;
  });
  CLEPSYDRA.upperNode.fillLevel = 0.72;
  CLEPSYDRA.lowerNode.fillLevel = 0.28;
  setGameState(GAME_STATES.PLAYING);
}

/**
 * Advances to the next level when the current level is completed.
 */
function startNextLevel() {
  level += 1;
  timeRemaining = Math.max(40, 65 - level * 5);
  bellowsActive = true;
  valveOpen = true;
  dripRateMultiplier = 1.0 + (level - 1) * 0.25;
  interactCooldown = 0;
  feedbackMessage = "";
  feedbackTimer = 0;

  // Harder asymmetric targets, tighter tolerance, and starting levels for Level 2+
  VESSEL_TARGETS.tolerance = 0.03;
  if (level === 2) {
    VESSEL_TARGETS.upper = 0.35;
    VESSEL_TARGETS.lower = 0.65;
    CLEPSYDRA.upperNode.fillLevel = 0.8;
    CLEPSYDRA.lowerNode.fillLevel = 0.2;
  } else {
    VESSEL_TARGETS.upper = 0.65;
    VESSEL_TARGETS.lower = 0.35;
    CLEPSYDRA.upperNode.fillLevel = 0.22;
    CLEPSYDRA.lowerNode.fillLevel = 0.78;
  }

  // Offset initial mirror angles on Level 2+ so players must rotate & align them
  MIRROR_PANELS.forEach((panel, idx) => {
    const offsetDeg = (idx % 2 === 0 ? 45 : 315);
    panel.angleDegrees = offsetDeg;
    panel.targetAngle = (offsetDeg * Math.PI) / 180;
    panel.currentAngle = panel.targetAngle;
  });

  // Activate faster moving charcoal draft cycles
  CHARCOAL_DRAFTS.forEach((draft, idx) => {
    const speed = 110 + (level - 2) * 25;
    draft.vx = idx === 0 ? speed : -speed;
    draft.idleTime = Math.max(1.8, 3.2 - level * 0.3);
    draft.warningTime = 1.2;
    draft.activeTime = 2.6;
    draft.cycleTimer = idx * 2.1;
    draft.phase = "IDLE";
    draft.isActive = false;
  });

  SWITCHES.forEach((sw) => {
    sw.isOn = true;
  });
  GATES.forEach((g) => {
    g.isOpen = false;
    g.openAmount = 0;
  });
  PLAYER.x = 468;
  PLAYER.y = 500;
  PLAYER.invulnTimer = 0;
  setGameState(GAME_STATES.PLAYING);
  showFeedback(`Level ${level}: Align mirrors, dodge drafts!`, "#ffd27a");
}

/**
 * Instantly restarts the current level, resetting water levels, switches,
 * mirror panels, gates, hazards, player state, and timer.
 */
function restartCurrentLevel() {
  lives = 3;
  failureReason = "";
  interactCooldown = 0;
  feedbackMessage = "";
  feedbackTimer = 0;
  timingFlashAlpha = 0;
  bellowsActive = true;
  valveOpen = true;

  SWITCHES.forEach((sw) => {
    sw.isOn = true;
    sw.pulseTimer = 0;
  });
  GATES.forEach((g) => {
    g.isOpen = false;
    g.openAmount = 0;
  });
  PLAYER.x = 468;
  PLAYER.y = 500;
  PLAYER.invulnTimer = 0;

  if (level <= 1) {
    timeRemaining = 60;
    dripRateMultiplier = 1.0;
    VESSEL_TARGETS.upper = 0.5;
    VESSEL_TARGETS.lower = 0.5;
    VESSEL_TARGETS.tolerance = 0.04;
    CLEPSYDRA.upperNode.fillLevel = 0.72;
    CLEPSYDRA.lowerNode.fillLevel = 0.28;
    MIRROR_PANELS.forEach((panel) => {
      panel.angleDegrees = 0;
      panel.targetAngle = 0;
      panel.currentAngle = 0;
      updateMirrorPanelBounds(panel);
    });
    CHARCOAL_DRAFTS.forEach((draft, idx) => {
      draft.x = idx === 0 ? 48 : 732;
      draft.vx = idx === 0 ? 110 : -110;
      draft.phase = "IDLE";
      draft.isActive = false;
      draft.cycleTimer = idx * 2.5;
    });
  } else {
    timeRemaining = Math.max(40, 65 - level * 5);
    dripRateMultiplier = 1.0 + (level - 1) * 0.25;
    VESSEL_TARGETS.tolerance = 0.03;
    if (level === 2) {
      VESSEL_TARGETS.upper = 0.35;
      VESSEL_TARGETS.lower = 0.65;
      CLEPSYDRA.upperNode.fillLevel = 0.8;
      CLEPSYDRA.lowerNode.fillLevel = 0.2;
    } else {
      VESSEL_TARGETS.upper = 0.65;
      VESSEL_TARGETS.lower = 0.35;
      CLEPSYDRA.upperNode.fillLevel = 0.22;
      CLEPSYDRA.lowerNode.fillLevel = 0.78;
    }
    MIRROR_PANELS.forEach((panel, idx) => {
      const offsetDeg = idx % 2 === 0 ? 45 : 315;
      panel.angleDegrees = offsetDeg;
      panel.targetAngle = (offsetDeg * Math.PI) / 180;
      panel.currentAngle = panel.targetAngle;
      updateMirrorPanelBounds(panel);
    });
    CHARCOAL_DRAFTS.forEach((draft, idx) => {
      const speed = 110 + (level - 2) * 25;
      draft.x = idx === 0 ? 48 : 732;
      draft.vx = idx === 0 ? speed : -speed;
      draft.idleTime = Math.max(1.8, 3.2 - level * 0.3);
      draft.warningTime = 1.2;
      draft.activeTime = 2.6;
      draft.cycleTimer = idx * 2.1;
      draft.phase = "IDLE";
      draft.isActive = false;
    });
  }

  setGameState(GAME_STATES.PLAYING);
  showFeedback(`Level ${level} Restarted!`, "#ffd27a");
}

/**
 * Handles keyboard shortcuts for state transitions and interactions.
 * @param {KeyboardEvent} event
 */
function handleKeyDown(event) {
  const key = event.key.toLowerCase();
  input.keys.add(key);

  if (currentState === GAME_STATES.MENU) {
    if (key === "enter" || key === " ") {
      event.preventDefault();
      startNewGame();
    }
  } else if (currentState === GAME_STATES.PLAYING) {
    if (key === "p" || key === "escape") {
      setGameState(GAME_STATES.PAUSED);
    } else if (key === "1") {
      triggerSwitch("bellows_switch");
    } else if (key === "2") {
      triggerSwitch("valve_switch");
    } else if (key === "q") {
      triggerSiphon("upper_siphon");
    } else if (key === "r") {
      triggerSiphon("lower_siphon");
    } else if (key === "e") {
      interactWithTarget(input.mouse.hoveredId);
    } else if (key === "-" || key === "[") {
      adjustDripRate(-DRIP_RATE_STEP);
    } else if (key === "=" || key === "+" || key === "]") {
      adjustDripRate(DRIP_RATE_STEP);
    } else if (key === "g") {
      triggerGate("upper_gate");
    } else if (key === "h") {
      triggerGate("lower_gate");
    }
  } else if (currentState === GAME_STATES.PAUSED) {
    if (key === "p" || key === "escape" || key === "enter") {
      setGameState(GAME_STATES.PLAYING);
    }
  } else if (currentState === GAME_STATES.LEVEL_COMPLETE) {
    if (key === "enter" || key === " ") {
      event.preventDefault();
      startNextLevel();
    }
  } else if (currentState === GAME_STATES.GAME_OVER) {
    if (key === "enter" || key === " " || (event.shiftKey && key === "r")) {
      event.preventDefault();
      restartCurrentLevel();
    }
  }
}

function handleKeyUp(event) {
  input.keys.delete(event.key.toLowerCase());
}

function handleMouseMove(event) {
  updateMousePosition(event);
}

function handleMouseDown(event) {
  if (event.button !== 0) return;
  input.mouse.isDown = true;
  updateMousePosition(event);

  if (currentState === GAME_STATES.PLAYING) {
    if (input.mouse.hoveredId) {
      interactWithTarget(input.mouse.hoveredId);
    }
  }
}

function handleMouseUp() {
  input.mouse.isDown = false;
}

// Room boundaries, floor, walls, and platforms (all within 960x600)
const ROOM = {
  leftWall: { x: 0, y: 0, w: 48, h: 600 },
  rightWall: { x: 912, y: 0, w: 48, h: 600 },
  ceiling: { x: 0, y: 0, w: 960, h: 38 },
  floor: { x: 0, y: 532, w: 960, h: 68 },
  interior: { x: 48, y: 38, w: 864, h: 494 },
};

const PLATFORMS = [
  // Lower flanking forge decks
  { x: 72, y: 432, w: 190, h: 18, type: "timber" },
  { x: 698, y: 432, w: 190, h: 18, type: "timber" },
  // Mid platforms
  { x: 138, y: 320, w: 185, h: 18, type: "iron" },
  { x: 637, y: 320, w: 185, h: 18, type: "iron" },
  // Upper catwalks
  { x: 72, y: 208, w: 165, h: 18, type: "timber" },
  { x: 723, y: 208, w: 165, h: 18, type: "timber" },
];

// Two-node clepsydra layout centered inside the room
const CLEPSYDRA = {
  centerX: 480,
  topY: 72,
  bottomY: 532,
  frameWidth: 210,
  upperNode: { y: 184, rx: 66, ry: 74, fillLevel: 0.72 },
  lowerNode: { y: 410, rx: 66, ry: 74, fillLevel: 0.28 },
  neckYTop: 256,
  neckYBottom: 336,
};

/**
 * Seeds the falling ember particles inside the clepsydra neck.
 */
function initEmberDrops() {
  gameState.emberDrops = [];
  for (let i = 0; i < 18; i++) {
    gameState.emberDrops.push({
      progress: i / 18,
      speed: 0.45 + (i % 5) * 0.08,
      offsetX: ((i % 3) - 1) * 2.5,
      size: 1.8 + (i % 3) * 0.8,
    });
  }
}

/**
 * Sets the canvas dimensions.
 * @param {HTMLCanvasElement} canvas
 * @param {number} width
 * @param {number} height
 */
function setCanvasDimensions(canvas, width, height) {
  canvas.width = width;
  canvas.height = height;
}

/**
 * Draws the blacksmith bellows room stone wall background and ambient glow.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 * @param {number} time
 */
function drawBackground(ctx, width, height, time) {
  const { innerColor, midColor, outerColor } = GAME_CONFIG.background;
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.max(width, height) * 0.7;

  const gradient = ctx.createRadialGradient(
    centerX,
    centerY,
    30,
    centerX,
    centerY,
    radius
  );
  gradient.addColorStop(0, innerColor);
  gradient.addColorStop(0.55, midColor);
  gradient.addColorStop(1, outerColor);

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Subtle stone masonry courses on the back wall
  const brickW = 64;
  const brickH = 28;
  ctx.save();
  ctx.strokeStyle = "rgba(10, 6, 6, 0.45)";
  ctx.lineWidth = 2;
  for (let row = 1; row < Math.ceil(ROOM.floor.y / brickH); row++) {
    const y = row * brickH;
    const offset = row % 2 === 0 ? 0 : brickW / 2;
    for (let x = -offset; x < width; x += brickW) {
      const shade = ((row * 17 + x * 7) % 10) * 0.008;
      ctx.fillStyle = `rgba(255, 160, 110, ${shade})`;
      ctx.fillRect(x + 2, y + 2, brickW - 4, brickH - 4);
      ctx.strokeRect(x, y, brickW, brickH);
    }
  }
  ctx.restore();

  // Pulsing warm forge glow from the bellows alcove on the left
  const pulse = 0.85 + Math.sin(time * 2.2) * 0.15;
  const forgeGlow = ctx.createRadialGradient(135, 490, 18, 155, 470, 290);
  forgeGlow.addColorStop(0, `rgba(255, 120, 40, ${0.28 * pulse})`);
  forgeGlow.addColorStop(0.5, `rgba(210, 65, 20, ${0.12 * pulse})`);
  forgeGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = forgeGlow;
  ctx.fillRect(ROOM.interior.x, ROOM.interior.y, ROOM.interior.w, ROOM.interior.h);

  // Subtle warm glow behind the clepsydra centerpiece
  const centerGlow = ctx.createRadialGradient(
    CLEPSYDRA.centerX,
    296,
    20,
    CLEPSYDRA.centerX,
    296,
    250
  );
  centerGlow.addColorStop(0, `rgba(255, 145, 55, ${0.2 * pulse})`);
  centerGlow.addColorStop(0.6, "rgba(180, 65, 20, 0.06)");
  centerGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = centerGlow;
  ctx.fillRect(ROOM.interior.x, ROOM.interior.y, ROOM.interior.w, ROOM.interior.h);

  // Hanging rafters / timber roof trusses
  ctx.fillStyle = "#201412";
  ctx.fillRect(230, ROOM.ceiling.h, 16, 48);
  ctx.fillRect(714, ROOM.ceiling.h, 16, 48);

  // Hanging chains on either side of the clepsydra
  drawChain(ctx, 290, ROOM.ceiling.h, 150);
  drawChain(ctx, 670, ROOM.ceiling.h, 150);
}

/**
 * Draws a decorative hanging iron chain.
 */
function drawChain(ctx, x, startY, endY) {
  ctx.save();
  ctx.strokeStyle = "rgba(110, 88, 80, 0.55)";
  ctx.lineWidth = 2.5;
  for (let y = startY; y < endY; y += 12) {
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 3.5, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws the blacksmith bellows prop and hearth on the left floor.
 */
function drawBellowsAndForge(ctx, time) {
  const breathe = Math.sin(time * 2.2) * 5;

  // Forge hearth base
  ctx.save();
  ctx.fillStyle = "#2b1d1b";
  ctx.fillRect(62, 476, 108, 56);
  ctx.strokeStyle = "#4d3530";
  ctx.lineWidth = 2;
  ctx.strokeRect(62, 476, 108, 56);

  // Glowing coal bed inside the hearth
  const coalGrad = ctx.createLinearGradient(74, 482, 158, 502);
  coalGrad.addColorStop(0, "#ff5722");
  coalGrad.addColorStop(0.5, "#ffb347");
  coalGrad.addColorStop(1, "#ff4500");
  ctx.fillStyle = coalGrad;
  ctx.beginPath();
  ctx.ellipse(116, 494, 38, 12, 0, 0, Math.PI * 2);
  ctx.fill();

  // Animated blacksmith bellows body next to the hearth
  ctx.fillStyle = "#3a251c";
  ctx.beginPath();
  ctx.moveTo(170, 500);
  ctx.lineTo(250, 482 + breathe);
  ctx.lineTo(256, 524);
  ctx.lineTo(170, 514);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#6e4c36";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Bellows accordion folds
  ctx.strokeStyle = "rgba(18, 10, 8, 0.7)";
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    const x = 170 + t * 82;
    const topY = 500 + t * (-18 + breathe);
    const botY = 514 + t * 10;
    ctx.beginPath();
    ctx.moveTo(x, topY);
    ctx.lineTo(x, botY);
    ctx.stroke();
  }

  // Brass nozzle pointing into the forge
  ctx.fillStyle = "#b87a3b";
  ctx.fillRect(154, 502, 20, 7);

  // Anvil prop on the right side for room balance
  const ax = 790;
  const ay = 532;
  ctx.fillStyle = "#262326";
  ctx.fillRect(ax - 22, ay - 14, 44, 14);
  ctx.fillRect(ax - 12, ay - 30, 24, 16);
  ctx.beginPath();
  ctx.moveTo(ax - 34, ay - 30);
  ctx.lineTo(ax + 30, ay - 30);
  ctx.lineTo(ax + 44, ay - 42);
  ctx.lineTo(ax - 34, ay - 42);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "#5a5256";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws the room boundaries (left/right walls, ceiling, floor).
 */
function drawRoomBoundaries(ctx) {
  ctx.save();

  // Ceiling beam
  ctx.fillStyle = "#1c1312";
  ctx.fillRect(ROOM.ceiling.x, ROOM.ceiling.y, ROOM.ceiling.w, ROOM.ceiling.h);
  ctx.fillStyle = "#3a2520";
  ctx.fillRect(0, ROOM.ceiling.h - 4, ROOM.ceiling.w, 4);

  // Left and right stone walls
  ctx.fillStyle = "#1f1514";
  ctx.fillRect(ROOM.leftWall.x, ROOM.leftWall.y, ROOM.leftWall.w, ROOM.leftWall.h);
  ctx.fillRect(ROOM.rightWall.x, ROOM.rightWall.y, ROOM.rightWall.w, ROOM.rightWall.h);

  // Inner wall bevel highlights
  ctx.fillStyle = "#4a322c";
  ctx.fillRect(ROOM.leftWall.w - 4, ROOM.ceiling.h, 4, ROOM.interior.h);
  ctx.fillRect(ROOM.rightWall.x, ROOM.ceiling.h, 4, ROOM.interior.h);

  // Floor slabs
  ctx.fillStyle = "#231918";
  ctx.fillRect(ROOM.floor.x, ROOM.floor.y, ROOM.floor.w, ROOM.floor.h);

  // Top edge rim of the floor
  ctx.fillStyle = "#6e4736";
  ctx.fillRect(ROOM.leftWall.w, ROOM.floor.y, ROOM.interior.w, 5);

  // Stone slab seams across the floor
  ctx.strokeStyle = "#120c0c";
  ctx.lineWidth = 2;
  for (let x = ROOM.leftWall.w; x < ROOM.rightWall.x; x += 72) {
    ctx.beginPath();
    ctx.moveTo(x, ROOM.floor.y + 5);
    ctx.lineTo(x, ROOM.floor.y + ROOM.floor.h);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws all floating/mounted platforms inside the room.
 */
function drawPlatforms(ctx) {
  ctx.save();
  for (const p of PLATFORMS) {
    if (p.type === "timber") {
      ctx.fillStyle = "#4b2e21";
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = "#7a4d36";
      ctx.fillRect(p.x, p.y, p.w, 4);
      ctx.strokeStyle = "#24140e";
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x, p.y, p.w, p.h);

      // Timber support brackets
      ctx.fillStyle = "#2d1d17";
      ctx.fillRect(p.x + 12, p.y + p.h, 8, 12);
      ctx.fillRect(p.x + p.w - 20, p.y + p.h, 8, 12);
    } else {
      ctx.fillStyle = "#363136";
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.fillStyle = "#685e64";
      ctx.fillRect(p.x, p.y, p.w, 3);
      ctx.strokeStyle = "#1c181b";
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x, p.y, p.w, p.h);

      // Rivet accents
      ctx.fillStyle = "#b5834e";
      for (let rx = p.x + 14; rx < p.x + p.w - 8; rx += 32) {
        ctx.beginPath();
        ctx.arc(rx, p.y + p.h / 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Draws the two-node clepsydra centerpiece with frame, glowing ember nodes, and falling stream.
 */
function drawClepsydra(ctx, time) {
  const { centerX, topY, bottomY, frameWidth, upperNode, lowerNode, neckYTop, neckYBottom } =
    CLEPSYDRA;
  const halfW = frameWidth / 2;

  ctx.save();

  // Pedestal base sitting flush on the floor
  ctx.fillStyle = "#2c2220";
  ctx.fillRect(centerX - halfW - 14, bottomY - 24, frameWidth + 28, 24);
  ctx.fillStyle = "#8c6139";
  ctx.fillRect(centerX - halfW - 6, bottomY - 28, frameWidth + 12, 6);

  // Top crown cap
  ctx.fillStyle = "#2c2220";
  ctx.fillRect(centerX - halfW - 10, topY, frameWidth + 20, 22);
  ctx.fillStyle = "#8c6139";
  ctx.fillRect(centerX - halfW - 4, topY + 22, frameWidth + 8, 6);

  // Left and right vertical brass frame pillars
  const leftPillarX = centerX - halfW + 10;
  const rightPillarX = centerX + halfW - 22;
  ctx.fillStyle = "#6e4b2a";
  ctx.fillRect(leftPillarX, topY + 28, 12, bottomY - topY - 56);
  ctx.fillRect(rightPillarX, topY + 28, 12, bottomY - topY - 56);
  ctx.fillStyle = "#b5834e";
  ctx.fillRect(leftPillarX + 2, topY + 28, 3, bottomY - topY - 56);
  ctx.fillRect(rightPillarX + 2, topY + 28, 3, bottomY - topY - 56);

  // Glass outline path helper for a single node
  const drawGlassNode = (nodeY, rx, ry, fillRatio, isUpper) => {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(centerX, nodeY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 220, 185, 0.06)";
    ctx.fill();

    // Clip to bulb to draw glowing ember fill
    ctx.clip();
    const fillTop = nodeY + ry - fillRatio * (ry * 2);
    const emberGrad = ctx.createLinearGradient(centerX, fillTop, centerX, nodeY + ry);
    if (isUpper) {
      emberGrad.addColorStop(0, "#ffd27a");
      emberGrad.addColorStop(0.35, "#ff7b29");
      emberGrad.addColorStop(1, "#a82a10");
    } else {
      emberGrad.addColorStop(0, "#ff9f43");
      emberGrad.addColorStop(0.5, "#d94e1f");
      emberGrad.addColorStop(1, "#6b1b12");
    }
    ctx.fillStyle = emberGrad;
    ctx.fillRect(centerX - rx, fillTop, rx * 2, nodeY + ry - fillTop + 4);

    // Subtle animated surface shimmer
    ctx.fillStyle = "rgba(255, 240, 190, 0.25)";
    ctx.beginPath();
    ctx.ellipse(centerX, fillTop, rx * 0.9, 5 + Math.sin(time * 3) * 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Glass rim & specular highlight
    ctx.strokeStyle = "rgba(255, 200, 150, 0.55)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(centerX, nodeY, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(centerX - rx * 0.42, nodeY - ry * 0.18, 6, ry * 0.42, -0.25, 0, Math.PI * 2);
    ctx.stroke();
  };

  // Connecting narrow neck channel
  ctx.fillStyle = "rgba(255, 215, 175, 0.12)";
  ctx.fillRect(centerX - 11, neckYTop, 22, neckYBottom - neckYTop);
  ctx.strokeStyle = "rgba(255, 200, 150, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(centerX - 11, neckYTop, 22, neckYBottom - neckYTop);

  // Brass valve collar in the center of the neck
  const midNeckY = (neckYTop + neckYBottom) / 2;
  ctx.fillStyle = "#b5834e";
  ctx.fillRect(centerX - 20, midNeckY - 6, 40, 12);
  ctx.strokeStyle = "#4d3218";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(centerX - 20, midNeckY - 6, 40, 12);

  // Upper & lower nodes
  drawGlassNode(upperNode.y, upperNode.rx, upperNode.ry, upperNode.fillLevel, true);
  drawGlassNode(lowerNode.y, lowerNode.rx, lowerNode.ry, lowerNode.fillLevel, false);

  // Brass collar rings around neck junctions
  ctx.fillStyle = "#8c6139";
  ctx.fillRect(centerX - 22, neckYTop - 5, 44, 10);
  ctx.fillRect(centerX - 22, neckYBottom - 5, 44, 10);

  // Falling ember particles flowing from upper node to lower node
  const streamStartY = neckYTop - 8;
  const streamEndY = lowerNode.y + lowerNode.ry * (1 - lowerNode.fillLevel * 1.4);
  for (const drop of gameState.emberDrops) {
    const y = streamStartY + drop.progress * (streamEndY - streamStartY);
    const x = centerX + drop.offsetX;
    ctx.fillStyle = drop.progress > 0.5 ? "#ffb347" : "#ffd27a";
    ctx.beginPath();
    ctx.arc(x, y, drop.size, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws the interactive switches on the mid platforms.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawSwitches(ctx) {
  ctx.save();
  for (const sw of SWITCHES) {
    const isHovered = currentState === GAME_STATES.PLAYING && input.mouse.hoveredId === sw.id;

    // Activation pulse feedback ring
    if (sw.pulseTimer > 0) {
      const expand = (0.55 - sw.pulseTimer) * 44;
      ctx.strokeStyle = sw.isOn
        ? `rgba(255, 210, 122, ${sw.pulseTimer * 1.6})`
        : `rgba(200, 182, 166, ${sw.pulseTimer * 1.4})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius + expand, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hover highlight ring
    if (isHovered) {
      ctx.strokeStyle = "#ffd27a";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Lever base plate
    ctx.fillStyle = "#2b201e";
    ctx.fillRect(sw.x - 16, sw.y + 4, 32, 16);
    ctx.strokeStyle = sw.isOn ? "#ffb347" : "#6b554e";
    ctx.lineWidth = 2;
    ctx.strokeRect(sw.x - 16, sw.y + 4, 32, 16);

    // Lever arm (tilted left when OFF, right when ON)
    const angle = sw.isOn ? 0.55 : -0.55;
    const tipX = sw.x + Math.sin(angle) * 24;
    const tipY = sw.y + 8 - Math.cos(angle) * 24;
    ctx.strokeStyle = "#c9b29a";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(sw.x, sw.y + 8);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Glowing knob
    ctx.fillStyle = sw.isOn ? "#ff9f43" : "#706262";
    ctx.beginPath();
    ctx.arc(tipX, tipY, 6, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = "rgba(244, 230, 216, 0.85)";
    ctx.font = "600 11px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${sw.label}: ${sw.isOn ? "ON" : "OFF"}`, sw.x, sw.y - 24);
  }
  ctx.restore();
}

/**
 * Draws the interactive siphons flanking the clepsydra nodes.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawSiphons(ctx) {
  ctx.save();
  for (const sp of SIPHONS) {
    const isHovered = currentState === GAME_STATES.PLAYING && input.mouse.hoveredId === sp.id;
    const isValid =
      sp.direction === "down"
        ? valveOpen && CLEPSYDRA.upperNode.fillLevel > MIN_NODE_FILL
        : bellowsActive && CLEPSYDRA.lowerNode.fillLevel > MIN_NODE_FILL;

    // Connecting brass pipe toward the clepsydra node
    const pipeEndX = sp.direction === "down" ? CLEPSYDRA.centerX - 66 : CLEPSYDRA.centerX + 66;
    ctx.strokeStyle = isValid ? "#b5834e" : "#5a4640";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(sp.x, sp.y);
    ctx.lineTo(pipeEndX, sp.y);
    ctx.stroke();

    // Hover highlight ring
    if (isHovered) {
      ctx.strokeStyle = isValid ? "#9effa9" : "#ff6b57";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.radius + 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Siphon body
    ctx.fillStyle = isValid ? "#3b261d" : "#261c1c";
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, sp.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isValid ? "#ff9f43" : "#70534d";
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Direction arrow inside siphon
    ctx.fillStyle = isValid ? "#ffd27a" : "#9c7c75";
    ctx.beginPath();
    if (sp.direction === "down") {
      ctx.moveTo(sp.x - 7, sp.y - 4);
      ctx.lineTo(sp.x + 7, sp.y - 4);
      ctx.lineTo(sp.x, sp.y + 8);
    } else {
      ctx.moveTo(sp.x - 7, sp.y + 4);
      ctx.lineTo(sp.x + 7, sp.y + 4);
      ctx.lineTo(sp.x, sp.y - 8);
    }
    ctx.closePath();
    ctx.fill();

    // Label
    ctx.fillStyle = isValid ? "rgba(244, 230, 216, 0.9)" : "rgba(255, 145, 125, 0.85)";
    ctx.font = "600 11px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(sp.label, sp.x, sp.y - sp.radius - 8);
  }
  ctx.restore();
}

/**
 * Draws the basic control instructions along the bottom floor strip.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawControlInstructions(ctx) {
  ctx.save();
  ctx.fillStyle = "rgba(244, 230, 216, 0.78)";
  ctx.font = "500 13px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    "Click/[E] Hover  •  [1] Bellows  •  [2] Valve  •  [Q] Siphon Down  •  [R] Siphon Up  •  [-/+] Drip Rate  •  [P/Esc] Pause",
    GAME_CONFIG.width / 2,
    568
  );
  ctx.restore();
}

/**
 * Draws vertical vessel level indicators with min/max limits and target markers.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawVesselLevelIndicators(ctx) {
  const levels = detectVesselLevels();
  const gaugeW = 14;
  const gaugeH = 128;

  const drawGauge = (x, centerY, fill, target, onTarget, atLimit, label) => {
    const topY = centerY - gaugeH / 2;

    ctx.save();
    // Background track
    ctx.fillStyle = "rgba(18, 12, 12, 0.85)";
    ctx.fillRect(x, topY, gaugeW, gaugeH);
    ctx.strokeStyle = atLimit ? "#ff6b57" : onTarget ? "#9effa9" : "rgba(255, 190, 120, 0.5)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, topY, gaugeW, gaugeH);

    // Current fill bar
    const clampedFill = Math.max(0, Math.min(1, fill));
    const fillH = clampedFill * (gaugeH - 2);
    ctx.fillStyle = onTarget ? "#72e686" : atLimit ? "#ff6b57" : "#ff9f43";
    ctx.fillRect(x + 1, topY + gaugeH - 1 - fillH, gaugeW - 2, fillH);

    // Min and Max limit tick lines
    const maxY = topY + (1 - MAX_NODE_FILL) * gaugeH;
    const minY = topY + (1 - MIN_NODE_FILL) * gaugeH;
    ctx.strokeStyle = "rgba(255, 120, 100, 0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 3, maxY);
    ctx.lineTo(x + gaugeW + 3, maxY);
    ctx.moveTo(x - 3, minY);
    ctx.lineTo(x + gaugeW + 3, minY);
    ctx.stroke();

    // Target level band marker
    const targetY = topY + (1 - target) * gaugeH;
    ctx.strokeStyle = "#9effa9";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 5, targetY);
    ctx.lineTo(x + gaugeW + 5, targetY);
    ctx.stroke();

    // Label beneath gauge
    ctx.fillStyle = onTarget ? "#9effa9" : "rgba(244, 230, 216, 0.9)";
    ctx.font = "600 10px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(label, x + gaugeW / 2, topY + gaugeH + 5);
    ctx.fillText(`${Math.round(clampedFill * 100)}%`, x + gaugeW / 2, topY + gaugeH + 17);
    ctx.restore();
  };

  // Upper vessel gauge on the left side of the upper node
  drawGauge(
    CLEPSYDRA.centerX - CLEPSYDRA.frameWidth / 2 - 26,
    CLEPSYDRA.upperNode.y,
    levels.upper,
    VESSEL_TARGETS.upper,
    levels.upperOnTarget,
    levels.upperAtMin || levels.upperAtMax,
    "UP"
  );

  // Lower vessel gauge on the right side of the lower node
  drawGauge(
    CLEPSYDRA.centerX + CLEPSYDRA.frameWidth / 2 + 12,
    CLEPSYDRA.lowerNode.y,
    levels.lower,
    VESSEL_TARGETS.lower,
    levels.lowerOnTarget,
    levels.lowerAtMin || levels.lowerAtMax,
    "LOW"
  );
}

/**
 * Draws the Cinder Hearth Clepsydra operating status readout.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawMechanismStatus(ctx) {
  const levels = detectVesselLevels();
  const boxX = 64;
  const boxY = 58;
  const boxW = 264;
  const boxH = 102;

  ctx.save();
  ctx.fillStyle = "rgba(20, 12, 12, 0.78)";
  ctx.fillRect(boxX, boxY, boxW, boxH);
  ctx.strokeStyle =
    levels.bothOnTarget || siphonPulseTimer > 0 ? "#9effa9" : "rgba(255, 160, 80, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(boxX, boxY, boxW, boxH);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  ctx.fillStyle = "#ffd27a";
  ctx.font = "700 11px system-ui, -apple-system, sans-serif";
  ctx.fillText("CINDER HEARTH CLEPSYDRA", boxX + 10, boxY + 8);

  ctx.fillStyle = siphonPulseTimer > 0 ? "#9effa9" : valveOpen ? "#f4e6d8" : "#ff8a75";
  ctx.font = "600 12px system-ui, -apple-system, sans-serif";
  ctx.fillText(`Status: ${mechanismStatus}`, boxX + 10, boxY + 26);

  const upperDiff = levels.upperPct - levels.upperTargetPct;
  const lowerDiff = levels.lowerPct - levels.lowerTargetPct;
  const upperMatchText = levels.upperOnTarget
    ? "MATCHED"
    : upperDiff > 0
      ? `+${upperDiff}% HIGH`
      : `${upperDiff}% LOW`;
  const lowerMatchText = levels.lowerOnTarget
    ? "MATCHED"
    : lowerDiff > 0
      ? `+${lowerDiff}% HIGH`
      : `${lowerDiff}% LOW`;

  ctx.fillStyle = levels.upperOnTarget ? "#9effa9" : "rgba(244, 230, 216, 0.85)";
  ctx.font = "500 11px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `Upper: ${levels.upperPct}%/${levels.upperTargetPct}% (${upperMatchText})`,
    boxX + 10,
    boxY + 46
  );

  ctx.fillStyle = levels.lowerOnTarget ? "#9effa9" : "rgba(244, 230, 216, 0.85)";
  ctx.fillText(
    `Lower: ${levels.lowerPct}%/${levels.lowerTargetPct}% (${lowerMatchText})`,
    boxX + 10,
    boxY + 62
  );

  ctx.fillStyle = "#ffd27a";
  ctx.fillText(
    `Drip: ${dripRateMultiplier.toFixed(2)}x [-/+]  •  Limits: 8–92%`,
    boxX + 10,
    boxY + 80
  );
  if (level === 1) {
    ctx.fillStyle = "rgba(158, 255, 169, 0.9)";
    ctx.font = "500 10px system-ui, -apple-system, sans-serif";
    ctx.fillText("Drafts OFF • Match 50%, open [G] & [H]", boxX + 10, boxY + 95);
  }
  ctx.restore();
}

/**
 * Updates game logic based on the current game state.
 * Separated cleanly from rendering.
 * @param {number} deltaTime
 */
function update(deltaTime) {
  if (currentState === GAME_STATES.PAUSED) {
    mechanismStatus = getMechanismStatus();
    return;
  }

  gameState.elapsedTime += deltaTime;

  if (interactCooldown > 0) {
    interactCooldown = Math.max(0, interactCooldown - deltaTime);
  }
  if (feedbackTimer > 0) {
    feedbackTimer = Math.max(0, feedbackTimer - deltaTime);
  }
  if (siphonPulseTimer > 0) {
    siphonPulseTimer = Math.max(0, siphonPulseTimer - deltaTime);
  }
  if (timingFlashAlpha > 0) {
    timingFlashAlpha = Math.max(0, timingFlashAlpha - deltaTime * 0.9);
  }

  for (const sw of SWITCHES) {
    if (sw.pulseTimer > 0) {
      sw.pulseTimer = Math.max(0, sw.pulseTimer - deltaTime);
    }
  }
  for (const panel of MIRROR_PANELS) {
    panel.currentAngle += (panel.targetAngle - panel.currentAngle) * Math.min(1, deltaTime * 10);
    updateMirrorPanelBounds(panel);
  }

  if (currentState === GAME_STATES.MENU || currentState === GAME_STATES.PLAYING) {
    const flowActive =
      currentState === GAME_STATES.MENU ||
      (valveOpen && CLEPSYDRA.upperNode.fillLevel > MIN_NODE_FILL);
    if (flowActive) {
      for (const drop of gameState.emberDrops) {
        drop.progress += drop.speed * dripRateMultiplier * deltaTime;
        if (drop.progress >= 1) {
          drop.progress -= 1;
        }
      }
    }
  }

  if (currentState === GAME_STATES.PLAYING) {
    const rightMirror = getMirrorBySwitchId("valve_switch");
    const downwardAligned = valveOpen && isMirrorAligned(rightMirror);

    // Continuous water drip and accumulation between both connected nodes
    if (downwardAligned && CLEPSYDRA.upperNode.fillLevel > MIN_NODE_FILL) {
      const dripRate = BASE_DRIP_RATE * dripRateMultiplier * deltaTime;
      const transfer = Math.min(dripRate, CLEPSYDRA.upperNode.fillLevel - MIN_NODE_FILL);
      CLEPSYDRA.upperNode.fillLevel -= transfer;
      CLEPSYDRA.lowerNode.fillLevel = Math.min(MAX_NODE_FILL, CLEPSYDRA.lowerNode.fillLevel + transfer);
    }

    // Update interactive gates linked to vessel levels
    for (const gate of GATES) {
      if (gate.isOpen && !isGateRequirementMet(gate)) {
        gate.isOpen = false;
        showFeedback(
          `${gate.label.split(" [")[0]} closed: vessel left target!`,
          "#ff9a8a"
        );
      }
      const targetOpen = gate.isOpen ? 1 : 0;
      gate.openAmount += (targetOpen - gate.openAmount) * Math.min(1, deltaTime * 8);
    }

    // Update player horizontal movement (A/D or ArrowLeft/ArrowRight)
    if (PLAYER.invulnTimer > 0) {
      PLAYER.invulnTimer = Math.max(0, PLAYER.invulnTimer - deltaTime);
    }
    let moveX = 0;
    if (input.keys.has("a") || input.keys.has("arrowleft")) moveX -= 1;
    if (input.keys.has("d") || input.keys.has("arrowright")) moveX += 1;
    PLAYER.x += moveX * PLAYER.speed * deltaTime;
    PLAYER.x = Math.max(
      ROOM.leftWall.w + 4,
      Math.min(ROOM.rightWall.x - PLAYER.w - 4, PLAYER.x)
    );

    // Update dying charcoal draft hazard zones (inactive in introductory Level 1)
    for (const draft of CHARCOAL_DRAFTS) {
      if (level <= 1) {
        draft.phase = "IDLE";
        draft.isActive = false;
        draft.cycleTimer = 0;
        continue;
      }

      // Continuous horizontal movement within room boundaries
      draft.x += draft.vx * deltaTime;
      if (draft.x <= ROOM.leftWall.w) {
        draft.x = ROOM.leftWall.w;
        draft.vx = Math.abs(draft.vx);
      } else if (draft.x + draft.w >= ROOM.rightWall.x) {
        draft.x = ROOM.rightWall.x - draft.w;
        draft.vx = -Math.abs(draft.vx);
      }

      const cycleTotal = draft.idleTime + draft.warningTime + draft.activeTime;
      draft.cycleTimer = (draft.cycleTimer + deltaTime) % cycleTotal;

      if (draft.cycleTimer < draft.idleTime) {
        draft.phase = "IDLE";
        draft.isActive = false;
      } else if (draft.cycleTimer < draft.idleTime + draft.warningTime) {
        draft.phase = "WARNING";
        draft.isActive = false;
      } else {
        draft.phase = "ACTIVE";
        draft.isActive = true;
      }

      // Horizontal overlap check with the player
      if (draft.isActive && PLAYER.invulnTimer <= 0) {
        const horizOverlap =
          PLAYER.x + PLAYER.w > draft.x && PLAYER.x < draft.x + draft.w;
        const vertOverlap =
          PLAYER.y + PLAYER.h > draft.y && PLAYER.y < draft.y + draft.h;
        if (horizOverlap && vertOverlap) {
          lives = Math.max(0, lives - 1);
          PLAYER.invulnTimer = 1.4;
          timingFlashColor = "#ff4d3d";
          timingFlashAlpha = 0.45;
          showFeedback("Hit by dying charcoal draft! (-1 Life)", "#ff6b57");
          if (lives <= 0) {
            failureReason = "Eliminated by charcoal draft!";
            playSound("hit");
            setGameState(GAME_STATES.GAME_OVER);
          }
        }
      }
    }

    if (GATES.every((g) => g.isOpen)) {
      score += 100;
      playSound("win");
      timingFlashColor = "#72e686";
      timingFlashAlpha = 0.35;
      setGameState(GAME_STATES.LEVEL_COMPLETE);
    }

    timeRemaining = Math.max(0, timeRemaining - deltaTime);
    if (timeRemaining <= 0) {
      failureReason = "Time ran out!";
      playSound("error");
      setGameState(GAME_STATES.GAME_OVER);
    }
  }

  mechanismStatus = getMechanismStatus();
}

/**
 * Draws the HUD during gameplay.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawHUD(ctx) {
  ctx.save();
  ctx.font = "600 15px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = "rgba(244, 230, 216, 0.9)";
  ctx.textBaseline = "top";

  ctx.textAlign = "left";
  ctx.fillText(
    level === 1 ? `Level 1 (Intro)   Score: ${score}` : `Level ${level}   Score: ${score}`,
    64,
    12
  );

  ctx.textAlign = "center";
  ctx.fillText(`Time: ${Math.ceil(timeRemaining)}s`, GAME_CONFIG.width / 2, 12);

  ctx.textAlign = "right";
  ctx.fillText(`Lives: ${lives}`, GAME_CONFIG.width - 64, 12);

  // Right-side HUD card: Siphon status, Gate status, Hazard warnings & Progress
  const cardW = 248;
  const cardH = 122;
  const cardX = GAME_CONFIG.width - 64 - cardW;
  const cardY = 58;

  const levels = detectVesselLevels();
  const rightMirror = getMirrorBySwitchId("valve_switch");
  const leftMirror = getMirrorBySwitchId("bellows_switch");
  const downReady = valveOpen && isMirrorAligned(rightMirror) && levels.upper > MIN_NODE_FILL;
  const upReady = bellowsActive && isMirrorAligned(leftMirror) && levels.lower > MIN_NODE_FILL;

  const upperGate = GATES[0];
  const lowerGate = GATES[1];
  const openCount = GATES.filter((g) => g.isOpen).length;
  const anyActiveDraft = CHARCOAL_DRAFTS.some((d) => d.phase === "ACTIVE");
  const anyWarningDraft = CHARCOAL_DRAFTS.some((d) => d.phase === "WARNING");

  ctx.fillStyle = "rgba(20, 12, 12, 0.78)";
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = anyActiveDraft
    ? "#ff6b57"
    : anyWarningDraft
      ? "#ffd27a"
      : "rgba(255, 160, 80, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ffd27a";
  ctx.font = "700 11px system-ui, -apple-system, sans-serif";
  ctx.fillText("OBJECTIVE & STATUS", cardX + 10, cardY + 8);

  ctx.font = "500 11px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = downReady || upReady ? "#9effa9" : "#ff9a8a";
  ctx.fillText(
    `Siphons: DOWN ${downReady ? "OK" : "BLK"}  •  UP ${upReady ? "OK" : "BLK"}`,
    cardX + 10,
    cardY + 26
  );

  const gText = (g) => (g.isOpen ? "OPEN" : isGateRequirementMet(g) ? "READY" : "LOCK");
  ctx.fillStyle = openCount === 2 ? "#9effa9" : "#f4e6d8";
  ctx.fillText(
    `Gates: [G] ${gText(upperGate)}  •  [H] ${gText(lowerGate)}`,
    cardX + 10,
    cardY + 44
  );

  if (level <= 1) {
    ctx.fillStyle = "rgba(158, 255, 169, 0.9)";
    ctx.fillText("Hazards: OFF (Intro Room)", cardX + 10, cardY + 62);
  } else if (anyActiveDraft) {
    ctx.fillStyle = "#ff6b57";
    ctx.fillText("⚠ HAZARD: ACTIVE DRAFT!", cardX + 10, cardY + 62);
  } else if (anyWarningDraft) {
    ctx.fillStyle = "#ffd27a";
    ctx.fillText("⚠ HAZARD: DRAFT INCOMING", cardX + 10, cardY + 62);
  } else {
    ctx.fillStyle = "rgba(244, 230, 216, 0.85)";
    ctx.fillText("Hazards: CLEAR (watch floor)", cardX + 10, cardY + 62);
  }

  // Progress bar for opening both gates
  ctx.fillStyle = "#ffd27a";
  ctx.font = "600 10px system-ui, -apple-system, sans-serif";
  ctx.fillText(`Progress: ${openCount}/2 Gates Open`, cardX + 10, cardY + 82);

  const barX = cardX + 10;
  const barY = cardY + 98;
  const barW = cardW - 20;
  const barH = 12;
  ctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  ctx.fillRect(barX, barY, barW, barH);
  ctx.fillStyle = openCount === 2 ? "#72e686" : "#ff9f43";
  ctx.fillRect(barX, barY, barW * (openCount / 2), barH);
  ctx.strokeStyle = "rgba(255, 200, 140, 0.5)";
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, barH);

  // Brief feedback banner for interactions
  if (feedbackTimer > 0 && feedbackMessage) {
    ctx.textAlign = "center";
    ctx.font = "600 14px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = feedbackColor;
    ctx.fillText(feedbackMessage, GAME_CONFIG.width / 2, 48);
  }
  ctx.restore();
}

/**
 * Draws an overlay screen for non-playing states.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawStateOverlay(ctx) {
  if (currentState === GAME_STATES.PLAYING) {
    return;
  }

  let title = "";
  let subtitle = "";

  if (currentState === GAME_STATES.MENU) {
    title = "EMBER CLEPSYDRA";
    subtitle = "Press Enter or Space to Start";
  } else if (currentState === GAME_STATES.PAUSED) {
    title = "PAUSED";
    subtitle = "Press P or Escape to Resume";
  } else if (currentState === GAME_STATES.LEVEL_COMPLETE) {
    title = `LEVEL ${level} COMPLETE!`;
    subtitle = `Score: ${score}  •  Press Enter or Space for Level ${level + 1}`;
  } else if (currentState === GAME_STATES.GAME_OVER) {
    title = "GAME OVER";
    subtitle = `${failureReason || "Challenge failed"}  •  Score: ${score}  •  Press Enter or Space to Retry`;
  }

  ctx.save();
  ctx.fillStyle = "rgba(10, 6, 6, 0.58)";
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  ctx.fillStyle = "#ffd27a";
  ctx.font = "700 44px system-ui, -apple-system, sans-serif";
  ctx.fillText(title, GAME_CONFIG.width / 2, GAME_CONFIG.height / 2 - 22);

  ctx.fillStyle = "#f4e6d8";
  ctx.font = "500 18px system-ui, -apple-system, sans-serif";
  ctx.fillText(subtitle, GAME_CONFIG.width / 2, GAME_CONFIG.height / 2 + 28);
  ctx.restore();
}

/**
 * Draws the rotatable mirror panels linked to room switches.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawMirrorPanels(ctx) {
  ctx.save();
  for (const panel of MIRROR_PANELS) {
    const sw = SWITCHES.find((s) => s.id === panel.switchId);
    const active = sw ? sw.isOn : false;

    // Reflected beam aimed toward the clepsydra when aligned, dashed warning when diverted
    const aligned = isMirrorAligned(panel);
    if (aligned && active) {
      const beamGrad = ctx.createLinearGradient(
        panel.x,
        panel.y,
        CLEPSYDRA.centerX,
        CLEPSYDRA.upperNode.y
      );
      beamGrad.addColorStop(0, "rgba(255, 224, 150, 0.3)");
      beamGrad.addColorStop(1, "rgba(255, 190, 90, 0.05)");
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(panel.x, panel.y);
      ctx.lineTo(CLEPSYDRA.centerX, CLEPSYDRA.upperNode.y);
      ctx.stroke();
    } else if (!aligned) {
      ctx.save();
      ctx.setLineDash([5, 6]);
      ctx.strokeStyle = "rgba(255, 107, 87, 0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(panel.x, panel.y);
      ctx.lineTo(CLEPSYDRA.centerX, CLEPSYDRA.upperNode.y);
      ctx.stroke();
      ctx.restore();
    }

    // Mounting bracket
    ctx.fillStyle = "#3a2c28";
    ctx.fillRect(panel.x - 4, panel.y - 24, 8, 24);

    // Rotatable mirror glass + brass frame
    ctx.save();
    ctx.translate(panel.x, panel.y);
    ctx.rotate(panel.currentAngle);
    ctx.fillStyle = active ? "#d9f0ff" : "#5e6a70";
    ctx.fillRect(-panel.length / 2, -5, panel.length, 10);
    ctx.strokeStyle = active ? "#ffd27a" : "#6e5642";
    ctx.lineWidth = 2;
    ctx.strokeRect(-panel.length / 2, -5, panel.length, 10);
    ctx.restore();

    // Small status dot at pivot
    ctx.fillStyle = active ? "#ffd27a" : "#706262";
    ctx.beginPath();
    ctx.arc(panel.x, panel.y, 4, 0, Math.PI * 2);
    ctx.fill();

    // Angle readout above mirror
    ctx.fillStyle = "rgba(244, 230, 216, 0.85)";
    ctx.font = "600 10px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(`${panel.angleDegrees}°`, panel.x, panel.y - 28);
  }
  ctx.restore();
}

/**
 * Draws the interactive gate objects connected to vessel levels.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawGates(ctx) {
  ctx.save();
  for (const gate of GATES) {
    const unlocked = isGateRequirementMet(gate);
    const isHovered = currentState === GAME_STATES.PLAYING && input.mouse.hoveredId === gate.id;

    // Stone archway frame
    ctx.fillStyle = "#2b201e";
    ctx.fillRect(gate.x - 4, gate.y - 8, gate.w + 8, 8);

    // Gate door slides upward as openAmount approaches 1
    const doorHeight = gate.h * (1 - gate.openAmount * 0.88);
    ctx.fillStyle = gate.isOpen ? "#2a4a30" : unlocked ? "#4f3a26" : "#3a2323";
    ctx.fillRect(gate.x, gate.y, gate.w, doorHeight);

    ctx.strokeStyle = isHovered
      ? unlocked || gate.isOpen
        ? "#9effa9"
        : "#ff6b57"
      : gate.isOpen
        ? "#72e686"
        : unlocked
          ? "#ffd27a"
          : "#7a4a45";
    ctx.lineWidth = isHovered ? 3 : 2;
    ctx.strokeRect(gate.x, gate.y, gate.w, doorHeight);

    // Iron bars across the closed portion of the gate
    if (doorHeight > 16) {
      ctx.strokeStyle = "rgba(18, 12, 12, 0.7)";
      ctx.lineWidth = 2;
      for (let by = gate.y + 14; by < gate.y + doorHeight - 4; by += 14) {
        ctx.beginPath();
        ctx.moveTo(gate.x + 2, by);
        ctx.lineTo(gate.x + gate.w - 2, by);
        ctx.stroke();
      }
    }

    // Status indicator lamp above gate
    ctx.fillStyle = gate.isOpen ? "#72e686" : unlocked ? "#ffd27a" : "#ff6b57";
    ctx.beginPath();
    ctx.arc(gate.x + gate.w / 2, gate.y - 4, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = gate.isOpen ? "#9effa9" : unlocked ? "#ffd27a" : "rgba(244, 230, 216, 0.8)";
    ctx.font = "600 10px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    const statusText = gate.isOpen ? "OPEN" : unlocked ? "READY" : "LOCKED";
    ctx.fillText(gate.label, gate.x + gate.w / 2, gate.y - 24);
    ctx.fillText(statusText, gate.x + gate.w / 2, gate.y - 12);
  }
  ctx.restore();
}

/**
 * Draws the dying charcoal draft hazard zones and their warning indicators.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} time
 */
function drawCharcoalDrafts(ctx, time) {
  ctx.save();
  for (const draft of CHARCOAL_DRAFTS) {
    if (draft.phase === "WARNING") {
      const blink = 0.5 + 0.5 * Math.sin(time * 16);
      ctx.fillStyle = `rgba(255, 160, 60, ${0.12 + blink * 0.14})`;
      ctx.fillRect(draft.x, draft.y, draft.w, draft.h);
      ctx.strokeStyle = `rgba(255, 190, 80, ${0.55 + blink * 0.35})`;
      ctx.lineWidth = 2;
      ctx.strokeRect(draft.x, draft.y, draft.w, draft.h);

      ctx.fillStyle = "#ffd27a";
      ctx.font = "700 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚠ DRAFT INCOMING", draft.x + draft.w / 2, draft.y + 18);
    } else if (draft.phase === "ACTIVE") {
      const grad = ctx.createLinearGradient(draft.x, draft.y, draft.x + draft.w, draft.y);
      grad.addColorStop(0, "rgba(255, 75, 45, 0.45)");
      grad.addColorStop(0.5, "rgba(95, 35, 30, 0.58)");
      grad.addColorStop(1, "rgba(255, 75, 45, 0.45)");
      ctx.fillStyle = grad;
      ctx.fillRect(draft.x, draft.y, draft.w, draft.h);

      // Horizontal ash/draft streaks
      ctx.strokeStyle = "rgba(255, 150, 90, 0.55)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const sy = draft.y + 18 + i * 16;
        const offset = ((time * 220 + i * 45) % draft.w);
        const sx = draft.x + offset;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(Math.min(draft.x + draft.w, sx + 28), sy);
        ctx.stroke();
      }

      ctx.fillStyle = "#ff9a8a";
      ctx.font = "700 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⚠ DANGER: CHARCOAL DRAFT", draft.x + draft.w / 2, draft.y + 18);
    }
  }
  ctx.restore();
}

/**
 * Draws the controllable player character on the room floor.
 * @param {CanvasRenderingContext2D} ctx
 */
function drawPlayer(ctx) {
  ctx.save();
  if (PLAYER.invulnTimer > 0 && Math.floor(PLAYER.invulnTimer * 10) % 2 === 0) {
    ctx.globalAlpha = 0.45;
  }
  // Body cloak
  ctx.fillStyle = "#3c5a75";
  ctx.fillRect(PLAYER.x, PLAYER.y + 10, PLAYER.w, PLAYER.h - 10);
  // Head
  ctx.fillStyle = "#f2c9a0";
  ctx.beginPath();
  ctx.arc(PLAYER.x + PLAYER.w / 2, PLAYER.y + 8, 7, 0, Math.PI * 2);
  ctx.fill();
  // Highlight outline
  ctx.strokeStyle = "#ffd27a";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(PLAYER.x, PLAYER.y + 10, PLAYER.w, PLAYER.h - 10);
  ctx.restore();
}

/**
 * Renders the current frame.
 * Separated cleanly from update logic.
 */
function render() {
  const { ctx, canvas, elapsedTime } = gameState;
  drawBackground(ctx, canvas.width, canvas.height, elapsedTime);
  drawBellowsAndForge(ctx, elapsedTime);
  drawRoomBoundaries(ctx);
  drawPlatforms(ctx);
  drawMirrorPanels(ctx);
  drawClepsydra(ctx, elapsedTime);
  drawVesselLevelIndicators(ctx);
  drawSwitches(ctx);
  drawSiphons(ctx);
  drawGates(ctx);
  drawCharcoalDrafts(ctx, elapsedTime);
  drawPlayer(ctx);
  drawControlInstructions(ctx);

  if (currentState === GAME_STATES.PLAYING) {
    drawHUD(ctx);
    drawMechanismStatus(ctx);
    if (timingFlashAlpha > 0) {
      ctx.save();
      ctx.strokeStyle = timingFlashColor;
      ctx.globalAlpha = timingFlashAlpha;
      ctx.lineWidth = 14;
      ctx.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
      ctx.restore();
    }
    canvas.style.cursor = input.mouse.hoveredId ? "pointer" : "default";
  } else {
    canvas.style.cursor = "default";
  }

  drawStateOverlay(ctx);
}

/**
 * Main game loop using requestAnimationFrame.
 * @param {number} timestamp
 */
function gameLoop(timestamp) {
  if (!gameState.lastTime) {
    gameState.lastTime = timestamp;
  }
  const deltaTime = Math.min((timestamp - gameState.lastTime) / 1000, 0.05);
  gameState.lastTime = timestamp;

  update(deltaTime);
  render();
  requestAnimationFrame(gameLoop);
}

/**
 * Main game initialization function.
 */
function initGame() {
  const canvas = document.getElementById("gameCanvas");
  if (!canvas) {
    console.error("Could not find #gameCanvas element.");
    return;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    console.error("Could not initialize 2D rendering context.");
    return;
  }

  gameState.canvas = canvas;
  gameState.ctx = ctx;

  initEmberDrops();
  setCanvasDimensions(canvas, GAME_CONFIG.width, GAME_CONFIG.height);
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  canvas.addEventListener("mousemove", handleMouseMove);
  canvas.addEventListener("mousedown", handleMouseDown);
  window.addEventListener("mouseup", handleMouseUp);

  setGameState(GAME_STATES.MENU);
  render();

  gameState.isInitialized = true;
  requestAnimationFrame(gameLoop);
}

// Start the game once the DOM is ready
document.addEventListener("DOMContentLoaded", initGame);
