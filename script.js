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

// Core canvas and game state
const gameState = {
  canvas: null,
  ctx: null,
  isInitialized: false,
  lastTime: 0,
};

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
 * Draws the game background onto the canvas.
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} width
 * @param {number} height
 */
function drawBackground(ctx, width, height) {
  const { innerColor, midColor, outerColor } = GAME_CONFIG.background;
  const centerX = width / 2;
  const centerY = height / 2;
  const radius = Math.max(width, height) * 0.7;

  const gradient = ctx.createRadialGradient(
    centerX,
    centerY,
    20,
    centerX,
    centerY,
    radius
  );
  gradient.addColorStop(0, innerColor);
  gradient.addColorStop(0.55, midColor);
  gradient.addColorStop(1, outerColor);

  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

/**
 * Renders a single frame.
 */
function render() {
  const { ctx, canvas } = gameState;
  drawBackground(ctx, canvas.width, canvas.height);
}

/**
 * Main game loop.
 * @param {number} timestamp
 */
function gameLoop(timestamp) {
  if (!gameState.lastTime) {
    gameState.lastTime = timestamp;
  }
  const deltaTime = (timestamp - gameState.lastTime) / 1000;
  gameState.lastTime = timestamp;

  // Placeholder for future update(deltaTime) logic
  void deltaTime;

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

  setCanvasDimensions(canvas, GAME_CONFIG.width, GAME_CONFIG.height);
  drawBackground(ctx, canvas.width, canvas.height);

  gameState.isInitialized = true;
  requestAnimationFrame(gameLoop);
}

// Start the game once the DOM is ready
document.addEventListener("DOMContentLoaded", initGame);
