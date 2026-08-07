// Circuit puzzle model: generation + connectivity evaluation.
// Directions, clockwise: N=0, E=1, S=2, W=3.
export const N = 0, E = 1, S = 2, W = 3;
const VEC = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const OPP = d => (d + 2) % 4;

export const COLORS = ["orange", "cyan", "green"];

// Canonical (rotation 0) arm sets per shape.
const CANON = {
  straight: [N, S],
  corner: [N, E],
  T: [N, E, S],
  cross: [N, E, S, W],
};

function rotArms(arms, rot) {
  return arms.map(d => (d + rot) % 4);
}

export function currentArms(tile) {
  return rotArms(tile.baseArms, tile.rot);
}

function armsEqualAsSet(a, b) {
  if (a.length !== b.length) return false;
  const sa = [...a].sort().join(",");
  const sb = [...b].sort().join(",");
  return sa === sb;
}

// Find the rotation (0-3) that turns a shape's canonical arms into `targetArms`.
function findRotation(shape, targetArms) {
  const base = CANON[shape];
  for (let rot = 0; rot < 4; rot++) {
    if (armsEqualAsSet(rotArms(base, rot), targetArms)) return rot;
  }
  return 0;
}

function inBounds(x, y, size) {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function key(x, y) { return `${x},${y}`; }

// Border cells (excluding corners, to keep endpoint direction unambiguous).
function borderCells(size) {
  const out = [];
  for (let x = 1; x < size - 1; x++) {
    out.push({ x, y: 0, dir: S });
    out.push({ x, y: size - 1, dir: N });
  }
  for (let y = 1; y < size - 1; y++) {
    out.push({ x: 0, y, dir: E });
    out.push({ x: size - 1, y, dir: W });
  }
  return out;
}

// Randomized path search between two interior cells, avoiding `blocked` cells.
// Slightly biased toward the target so paths stay reasonably short.
function findPath(start, goal, size, blocked, rng) {
  const startK = key(start.x, start.y);
  const goalK = key(goal.x, goal.y);
  if (blocked.has(startK) || blocked.has(goalK)) return null;

  const stack = [[start.x, start.y]];
  const visited = new Set([startK]);
  const cameFrom = new Map();

  function order(x, y) {
    const dirs = [N, E, S, W];
    // shuffle
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    if (rng() < 0.7) {
      dirs.sort((a, b) => {
        const da = Math.hypot(x + VEC[a][0] - goal.x, y + VEC[a][1] - goal.y);
        const db = Math.hypot(x + VEC[b][0] - goal.x, y + VEC[b][1] - goal.y);
        return da - db;
      });
    }
    return dirs;
  }

  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    if (cx === goal.x && cy === goal.y) {
      const path = [[cx, cy]];
      let k = key(cx, cy);
      while (cameFrom.has(k)) {
        const [px, py] = cameFrom.get(k);
        path.push([px, py]);
        k = key(px, py);
      }
      return path.reverse();
    }
    let advanced = false;
    for (const d of order(cx, cy)) {
      const nx = cx + VEC[d][0], ny = cy + VEC[d][1];
      if (!inBounds(nx, ny, size)) continue;
      const nk = key(nx, ny);
      if (visited.has(nk) || blocked.has(nk)) continue;
      visited.add(nk);
      cameFrom.set(nk, [cx, cy]);
      stack.push([nx, ny]);
      advanced = true;
      break;
    }
    if (!advanced) stack.pop();
  }
  return null;
}

function makeTile(shape, requiredArms, opts = {}) {
  const rot = shape === "source" || shape === "bulb" ? 0 : findRotation(shape, requiredArms);
  return {
    shape,
    baseArms: shape === "source" || shape === "bulb" ? requiredArms : CANON[shape],
    rot,
    solutionRot: rot,
    fixed: shape === "source" || shape === "bulb",
    color: opts.color ?? null,
    isDecoy: opts.isDecoy ?? false,
    lit: false,
  };
}

// size: grid width/height. colorCount: 1-3. allowBranch: lets a color feed extra bulbs
// through shared T-junctions (the mechanic behind the "sync bonus"). branchChance: odds a
// given branch attempt succeeds (0-1). maxBranches: how many branch bulbs one color may grow.
export function generatePuzzle({ size, colorCount, allowBranch, branchChance = 0.65, maxBranches = 1, rng }) {
  const colors = COLORS.slice(0, colorCount);
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  const used = new Set();
  const endpoints = []; // {x,y,dir,color}
  const colorPaths = []; // {color, cells:[[x,y]...], branch?:{...}}

  const candidates = borderCells(size);

  function pickEndpoint(excludeKeys) {
    const pool = candidates.filter(c => !excludeKeys.has(key(c.x, c.y)));
    return pool[Math.floor(rng() * pool.length)];
  }

  for (const color of colors) {
    let placed = false;
    for (let attempt = 0; attempt < 60 && !placed; attempt++) {
      const src = pickEndpoint(used);
      if (!src) break;
      const srcInner = { x: src.x + VEC[src.dir][0], y: src.y + VEC[src.dir][1] };
      const excl = new Set(used); excl.add(key(src.x, src.y));
      const bulb = pickEndpoint(excl);
      if (!bulb) continue;
      const bulbInner = { x: bulb.x + VEC[bulb.dir][0], y: bulb.y + VEC[bulb.dir][1] };
      if (key(srcInner.x, srcInner.y) === key(bulbInner.x, bulbInner.y)) continue;

      const blocked = new Set(used);
      blocked.add(key(src.x, src.y));
      blocked.add(key(bulb.x, bulb.y));
      const path = findPath(srcInner, bulbInner, size, blocked, rng);
      if (!path) continue;

      // commit
      used.add(key(src.x, src.y));
      used.add(key(bulb.x, bulb.y));
      for (const [x, y] of path) used.add(key(x, y));

      endpoints.push({ x: src.x, y: src.y, dir: src.dir, color, role: "source" });
      endpoints.push({ x: bulb.x, y: bulb.y, dir: bulb.dir, color, role: "bulb" });

      const entry = { color, cells: path, srcEndpoint: src, bulbEndpoints: [bulb], branches: [] };

      // Optional branches: grow extra bulbs off interior path cells through T-junctions,
      // giving a single rotation the power to light several bulbs at once (sync bonus).
      const usedBranchIdx = new Set();
      if (allowBranch && path.length >= 4) {
        for (let b = 0; b < maxBranches; b++) {
          if (rng() >= branchChance) continue;
          let branchIdx = -1;
          for (let pick = 0; pick < 6; pick++) {
            const candidate = 1 + Math.floor(rng() * (path.length - 2));
            if (!usedBranchIdx.has(candidate)) { branchIdx = candidate; break; }
          }
          if (branchIdx === -1) continue; // every trunk cell already branched
          const [bx, by] = path[branchIdx];
          // Candidate first steps out of the branch point (must be free cells).
          const stepDirs = [N, E, S, W].filter(d => {
            const sx = bx + VEC[d][0], sy = by + VEC[d][1];
            return inBounds(sx, sy, size) && !used.has(key(sx, sy));
          });
          for (let i = stepDirs.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [stepDirs[i], stepDirs[j]] = [stepDirs[j], stepDirs[i]];
          }
          for (let attempt2 = 0; attempt2 < stepDirs.length; attempt2++) {
            const d = stepDirs[attempt2];
            const start2 = { x: bx + VEC[d][0], y: by + VEC[d][1] };
            const bulb2 = pickEndpoint(new Set([...used, key(bx, by), key(start2.x, start2.y)]));
            if (!bulb2) continue;
            const bulb2Inner = { x: bulb2.x + VEC[bulb2.dir][0], y: bulb2.y + VEC[bulb2.dir][1] };
            const branchBlocked = new Set(used);
            branchBlocked.add(key(bulb2.x, bulb2.y));
            const bPath = findPath(start2, bulb2Inner, size, branchBlocked, rng);
            if (!bPath) continue;
            // commit branch
            used.add(key(bulb2.x, bulb2.y));
            for (const [x, y] of bPath) used.add(key(x, y));
            endpoints.push({ x: bulb2.x, y: bulb2.y, dir: bulb2.dir, color, role: "bulb" });
            entry.branches.push({ fromCell: [bx, by], cells: bPath });
            entry.bulbEndpoints.push(bulb2);
            usedBranchIdx.add(branchIdx);
            break;
          }
        }
      }

      colorPaths.push(entry);
      placed = true;
    }
  }

  // Place endpoint tiles.
  for (const ep of endpoints) {
    grid[ep.y][ep.x] = makeTile(ep.role === "source" ? "source" : "bulb", [ep.dir], { color: ep.color });
  }

  // Required-arm accumulation per interior path cell.
  const requiredArms = new Map(); // key -> Set(dirs)
  function addArm(x, y, dir) {
    const k = key(x, y);
    if (!requiredArms.has(k)) requiredArms.set(k, new Set());
    requiredArms.get(k).add(dir);
  }

  for (const entry of colorPaths) {
    const full = entry.cells;
    // connect source endpoint -> first interior cell
    const src = entry.srcEndpoint;
    const srcDirIntoGrid = src.dir;
    addArm(full[0][0], full[0][1], OPP(srcDirIntoGrid));
    for (let i = 0; i < full.length; i++) {
      const [cx, cy] = full[i];
      if (i > 0) {
        const [px, py] = full[i - 1];
        const d = dirBetween(cx, cy, px, py);
        addArm(cx, cy, d);
      }
      if (i < full.length - 1) {
        const [nx, ny] = full[i + 1];
        const d = dirBetween(cx, cy, nx, ny);
        addArm(cx, cy, d);
      }
    }
    // last interior cell -> bulb endpoint
    const lastCell = full[full.length - 1];
    const bulb = entry.bulbEndpoints[0];
    addArm(lastCell[0], lastCell[1], dirBetween(lastCell[0], lastCell[1], bulb.x, bulb.y));

    entry.branches.forEach((branch, bi) => {
      const bfull = branch.cells;
      const [fx, fy] = branch.fromCell;
      const bulbN = entry.bulbEndpoints[1 + bi];
      if (bfull.length) {
        addArm(fx, fy, dirBetween(fx, fy, bfull[0][0], bfull[0][1]));
        for (let i = 0; i < bfull.length; i++) {
          const [cx, cy] = bfull[i];
          if (i > 0) addArm(cx, cy, dirBetween(cx, cy, bfull[i - 1][0], bfull[i - 1][1]));
          else addArm(cx, cy, dirBetween(cx, cy, fx, fy));
          if (i < bfull.length - 1) addArm(cx, cy, dirBetween(cx, cy, bfull[i + 1][0], bfull[i + 1][1]));
        }
        const blast = bfull[bfull.length - 1];
        addArm(blast[0], blast[1], dirBetween(blast[0], blast[1], bulbN.x, bulbN.y));
      } else {
        // branch bulb sits directly adjacent to the trunk cell
        addArm(fx, fy, dirBetween(fx, fy, bulbN.x, bulbN.y));
      }
    });
  }

  function dirBetween(x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    for (let d = 0; d < 4; d++) if (VEC[d][0] === dx && VEC[d][1] === dy) return d;
    return N;
  }

  for (const [k, armsSet] of requiredArms) {
    const [x, y] = k.split(",").map(Number);
    const arms = [...armsSet];
    const shape = arms.length >= 3 ? "T" : "straight-or-corner";
    if (shape === "T") {
      grid[y][x] = makeTile("T", arms);
    } else {
      const isStraight = arms.length === 2 && OPP(arms[0]) === arms[1];
      grid[y][x] = makeTile(isStraight ? "straight" : "corner", arms);
    }
  }

  // Fill remaining cells with decoy tiles.
  const decoyShapes = ["straight", "corner", "T", "cross"];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid[y][x]) {
        const shape = decoyShapes[Math.floor(rng() * decoyShapes.length)];
        const t = makeTile(shape, CANON[shape], { isDecoy: true });
        t.rot = Math.floor(rng() * 4);
        t.solutionRot = null;
        grid[y][x] = t;
      }
    }
  }

  const puzzle = { size, colors, grid, colorPaths };
  scramble(puzzle, rng);
  return puzzle;
}

export function scramble(puzzle, rng) {
  const { grid, size } = puzzle;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = grid[y][x];
      if (t.fixed) continue;
      t.rot = Math.floor(rng() * 4);
    }
  }
  // Guarantee the puzzle doesn't spawn pre-solved.
  const result = evaluate(puzzle);
  if (result.bulbs.every(b => b.lit)) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const t = grid[y][x];
        if (!t.fixed && t.solutionRot !== null) { t.rot = (t.rot + 1) % 4; return; }
      }
    }
  }
}

export function rotateTile(puzzle, x, y, dir = 1) {
  const t = puzzle.grid[y][x];
  if (!t || t.fixed) return false;
  t.rot = (t.rot + (dir > 0 ? 1 : 3)) % 4;
  return true;
}

// Recomputes which bulbs are lit. Each tile is one graph node (all its current
// arms are electrically joined); two different colors reaching the same node
// short it out (conflict) so it can't light anything further downstream.
export function evaluate(puzzle) {
  const { grid, size } = puzzle;
  const colorOf = new Map();
  const conflict = new Set();
  const queue = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = grid[y][x];
      if (t.shape === "source") {
        const k = key(x, y);
        colorOf.set(k, t.color);
        queue.push(k);
      }
    }
  }

  function neighborsOf(x, y) {
    const t = grid[y][x];
    const arms = currentArms(t);
    const out = [];
    for (const d of arms) {
      const nx = x + VEC[d][0], ny = y + VEC[d][1];
      if (!inBounds(nx, ny, size)) continue;
      const nt = grid[ny][nx];
      const nArms = currentArms(nt);
      if (nArms.includes(OPP(d))) out.push(key(nx, ny));
    }
    return out;
  }

  let head = 0;
  while (head < queue.length) {
    const k = queue[head++];
    if (conflict.has(k)) continue;
    const c = colorOf.get(k);
    const [x, y] = k.split(",").map(Number);
    for (const nk of neighborsOf(x, y)) {
      if (conflict.has(nk)) continue;
      if (!colorOf.has(nk)) {
        colorOf.set(nk, c);
        queue.push(nk);
      } else if (colorOf.get(nk) !== c) {
        conflict.add(nk);
        colorOf.delete(nk);
      }
    }
  }

  const bulbs = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = grid[y][x];
      if (t.shape === "bulb") {
        const k = key(x, y);
        t.lit = colorOf.get(k) === t.color && !conflict.has(k);
        bulbs.push({ x, y, color: t.color, lit: t.lit });
      }
    }
  }
  return { bulbs, colorOf, conflict };
}

export function isSolved(evalResult) {
  return evalResult.bulbs.length > 0 && evalResult.bulbs.every(b => b.lit);
}

// Difficulty tiers — frozen agency metrics (grid size 6-9, color count 1-3, rotation states = 4,
// per the design brief's bound). Levels 1-50: grid/color count ramp first, then — once both are
// maxed — branch chance and branch count keep raising real difficulty for the later levels.
export const TIERS = [
  { minLevel: 1, size: 6, colorCount: 1, allowBranch: false, branchChance: 0, maxBranches: 0 },
  { minLevel: 4, size: 6, colorCount: 2, allowBranch: false, branchChance: 0, maxBranches: 0 },
  { minLevel: 8, size: 7, colorCount: 2, allowBranch: false, branchChance: 0, maxBranches: 0 },
  { minLevel: 12, size: 7, colorCount: 2, allowBranch: true, branchChance: 0.5, maxBranches: 1 },
  { minLevel: 16, size: 8, colorCount: 2, allowBranch: true, branchChance: 0.65, maxBranches: 1 },
  { minLevel: 20, size: 8, colorCount: 3, allowBranch: true, branchChance: 0.5, maxBranches: 1 },
  { minLevel: 25, size: 8, colorCount: 3, allowBranch: true, branchChance: 0.75, maxBranches: 1 },
  { minLevel: 30, size: 9, colorCount: 3, allowBranch: true, branchChance: 0.65, maxBranches: 1 },
  { minLevel: 36, size: 9, colorCount: 3, allowBranch: true, branchChance: 0.85, maxBranches: 2 },
  { minLevel: 43, size: 9, colorCount: 3, allowBranch: true, branchChance: 1, maxBranches: 2 },
];

export function tierForLevel(level) {
  let tier = TIERS[0];
  for (const t of TIERS) if (level >= t.minLevel) tier = t;
  return tier;
}
