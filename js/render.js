// Procedural canvas rendering of the circuit board — STYLE FORMULA embedded directly as
// drawing rules: flat vector cartoon shapes, thick friendly outlines, bright candy palette,
// three vivid signal colors (tangerine-orange / turquoise-blue / lime-green) glowing against
// pale unlit tiles so the correct connection stays obvious at a glance.
import { currentArms, N, E, S, W } from "./puzzle.js";

const PALETTE = {
  bg: "#FFF7E4",
  panel: "#FFFFFF",
  cellOff: "#FFF7E4",
  cellOffLine: "#FFE8B8",
  outline: "#3A2E55",
  wireOff: "#C7BEE0",
  orange: "#FF7A33",
  cyan: "#12C2E6",
  green: "#33D67A",
};

const DIR_VEC = { [N]: [0, -1], [E]: [1, 0], [S]: [0, 1], [W]: [-1, 0] };

export function computeLayout(canvas, size, dpr) {
  const cssW = canvas.clientWidth, cssH = canvas.clientHeight;
  const pad = 10;
  const avail = Math.min(cssW, cssH) - pad * 2;
  const cell = Math.max(16, Math.floor(avail / size));
  const boardPx = cell * size;
  const ox = Math.floor((cssW - boardPx) / 2);
  const oy = Math.floor((cssH - boardPx) / 2);
  return { cell, ox, oy, boardPx };
}

export function cellAtPoint(layout, size, px, py) {
  const { cell, ox, oy } = layout;
  const x = Math.floor((px - ox) / cell);
  const y = Math.floor((py - oy) / cell);
  if (x < 0 || x >= size || y < 0 || y >= size) return null;
  return { x, y };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWireArm(ctx, cx, cy, dir, len, width, color, glow) {
  const [vx, vy] = DIR_VEC[dir];
  ctx.save();
  if (glow) {
    ctx.shadowColor = color;
    ctx.shadowBlur = width * 1.8;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + vx * len, cy + vy * len);
  ctx.stroke();
  ctx.restore();
}

function rotArmsPreview(baseArms, rot) {
  return baseArms.map(d => (d + rot) % 4);
}

function colorHex(c) {
  return PALETTE[c] || PALETTE.wireOff;
}

export function renderBoard(ctx, puzzle, layout, cursor, hintCell, revealSolution) {
  const { grid, size } = puzzle;
  const { cell, ox, oy } = layout;

  ctx.save();
  ctx.translate(ox, oy);

  // board backdrop panel
  roundRect(ctx, -6, -6, cell * size + 12, cell * size + 12, 12);
  ctx.fillStyle = PALETTE.panel;
  ctx.fill();

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = grid[y][x];
      const cx = x * cell + cell / 2, cy = y * cell + cell / 2;
      const arms = currentArms(t);
      const wireW = Math.max(3, cell * 0.14);

      // cell seam
      ctx.strokeStyle = PALETTE.cellOffLine;
      ctx.lineWidth = 1;
      ctx.strokeRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1);

      if (t.shape === "source" || t.shape === "bulb") {
        const isSource = t.shape === "source";
        const color = colorHex(t.color);
        const active = isSource || t.lit;
        // stub arm toward the board
        drawWireArm(ctx, cx, cy, arms[0], cell * 0.62, wireW, active ? color : PALETTE.wireOff, active);
        // node
        const r = cell * (isSource ? 0.22 : 0.26);
        ctx.save();
        if (active) { ctx.shadowColor = color; ctx.shadowBlur = cell * 0.5; }
        ctx.fillStyle = active ? color : PALETTE.cellOff;
        ctx.strokeStyle = PALETTE.outline;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        if (!isSource && !active) {
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.5;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        continue;
      }

      // wire tile: color comes from the live flow graph if any arm is energized
      const energized = t._flowColor ? colorHex(t._flowColor) : null;
      const wireColor = energized || PALETTE.wireOff;
      const glow = !!energized;

      // filled tile base
      roundRect(ctx, x * cell + 3, y * cell + 3, cell - 6, cell - 6, cell * 0.16);
      ctx.fillStyle = PALETTE.cellOff;
      ctx.fill();

      for (const d of arms) {
        drawWireArm(ctx, cx, cy, d, cell / 2, wireW, wireColor, glow);
      }
      // hub
      ctx.save();
      if (glow) { ctx.shadowColor = wireColor; ctx.shadowBlur = wireW * 1.6; }
      ctx.fillStyle = wireColor;
      ctx.beginPath();
      ctx.arc(cx, cy, wireW * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // thin outline on tile
      roundRect(ctx, x * cell + 3, y * cell + 3, cell - 6, cell - 6, cell * 0.16);
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Extra Source power-up: faint ghost of the solved orientation on wrong tiles.
      if (revealSolution && !t.fixed && t.solutionRot !== null && t.rot !== t.solutionRot) {
        const solvedArms = rotArmsPreview(t.baseArms, t.solutionRot);
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.setLineDash([cell * 0.08, cell * 0.06]);
        for (const d of solvedArms) drawWireArm(ctx, cx, cy, d, cell / 2, wireW * 0.7, "#ffd23f", false);
        ctx.setLineDash([]);
        ctx.restore();
      }
    }
  }

  // hint overlay (Preview power-up): faint pulsing ring on the tile that needs a rotation
  if (hintCell) {
    const cx = hintCell.x * cell + cell / 2, cy = hintCell.y * cell + cell / 2;
    ctx.save();
    ctx.strokeStyle = "#ffd23f";
    ctx.shadowColor = "#ffd23f";
    ctx.shadowBlur = cell * 0.4;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // cursor (keyboard/gamepad)
  if (cursor) {
    ctx.strokeStyle = "#FF6FA5";
    ctx.lineWidth = 3;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(cursor.x * cell + 2, cursor.y * cell + 2, cell - 4, cell - 4);
    ctx.setLineDash([]);
  }

  ctx.restore();
}

// Stamps each tile with the color currently flowing through it (or null), so the
// renderer can light wires without recomputing connectivity itself.
export function applyFlowToGrid(puzzle, evalResult) {
  const { grid, size } = puzzle;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const k = `${x},${y}`;
      const c = evalResult.colorOf.get(k);
      grid[y][x]._flowColor = evalResult.conflict.has(k) ? null : (c ?? null);
    }
  }
}
