export interface Point {
  x: number;
  y: number;
}

export interface DailyPuzzle {
  seed: number;
  label: string;
  outer: Point[];
  heavyCore: Point[] | null;
}

export interface SliceResult {
  valid: boolean;
  sideA: Point[];
  sideB: Point[];
  heavyA: Point[];
  heavyB: Point[];
  pctA: number;
  pctB: number;
  accuracy: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
}

export function getTodayMeta(): { dateKey: string; dayNumber: number } {
  const now = new Date();
  const dateKey = now.toISOString().slice(0, 10); // YYYY-MM-DD UTC
  const epoch = new Date('2026-12-01T00:00:00Z').getTime();
  const todayUtc = new Date(`${dateKey}T00:00:00Z`).getTime();
  const dayNumber = Math.max(1, Math.floor((todayUtc - epoch) / 86400000) + 1);
  return { dateKey, dayNumber };
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(a: number): () => number {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generatePuzzle(seedInput: string | number): DailyPuzzle {
  const seed = typeof seedInput === 'number' ? seedInput : hashString(seedInput);
  const rand = mulberry32(seed);

  const cx = 200;
  const cy = 175;
  const numVertices = 7 + Math.floor(rand() * 4); // 7..10 vertices
  const outer: Point[] = [];

  for (let i = 0; i < numVertices; i++) {
    const baseAngle = (i / numVertices) * Math.PI * 2;
    const angle = baseAngle + (rand() - 0.5) * 0.28;
    const radius = 82 + rand() * 58; // 82..140
    outer.push({
      x: cx + Math.cos(angle) * radius * 1.12,
      y: cy + Math.sin(angle) * radius * 0.96,
    });
  }

  // Add an off-center 2x dense golden core on most puzzles for deeper strategy
  let heavyCore: Point[] | null = null;
  const hasCore = rand() > 0.2;
  if (hasCore) {
    const coreAngle = rand() * Math.PI * 2;
    const coreDist = 26 + rand() * 32;
    const kx = cx + Math.cos(coreAngle) * coreDist;
    const ky = cy + Math.sin(coreAngle) * coreDist;
    const coreSides = 4 + Math.floor(rand() * 3); // 4..6 sides
    const coreRadius = 26 + rand() * 14;
    heavyCore = [];
    for (let i = 0; i < coreSides; i++) {
      const a = (i / coreSides) * Math.PI * 2 + 0.3;
      heavyCore.push({
        x: kx + Math.cos(a) * coreRadius,
        y: ky + Math.sin(a) * coreRadius,
      });
    }
  }

  return {
    seed,
    label: hasCore ? '2x Dense Gold Core' : 'Pure Monolith',
    outer,
    heavyCore,
  };
}

export function polygonArea(pts: Point[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

// Clip polygon against half-plane defined by line p1 -> p2
// keepPositive = true keeps points where cross(p2-p1, p-p1) >= 0
function clipHalfPlane(poly: Point[], p1: Point, p2: Point, keepPositive: boolean): Point[] {
  if (poly.length < 3) return [];
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  const side = (p: Point): number => {
    const val = dx * (p.y - p1.y) - dy * (p.x - p1.x);
    return keepPositive ? val : -val;
  };

  const intersect = (a: Point, b: Point): Point => {
    const sa = side(a);
    const sb = side(b);
    const denom = sa - sb;
    if (Math.abs(denom) < 1e-9) return a;
    const t = sa / denom;
    return {
      x: a.x + t * (b.x - a.x),
      y: a.y + t * (b.y - a.y),
    };
  };

  const output: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i]!;
    const prev = poly[(i + poly.length - 1) % poly.length]!;
    const currIn = side(curr) >= 0;
    const prevIn = side(prev) >= 0;

    if (currIn) {
      if (!prevIn) {
        output.push(intersect(prev, curr));
      }
      output.push(curr);
    } else if (prevIn) {
      output.push(intersect(prev, curr));
    }
  }
  return output;
}

export function computeRank(accuracy: number): 'S' | 'A' | 'B' | 'C' | 'D' {
  if (accuracy >= 99.0) return 'S';
  if (accuracy >= 96.0) return 'A';
  if (accuracy >= 90.0) return 'B';
  if (accuracy >= 80.0) return 'C';
  return 'D';
}

export function evaluateSlice(puzzle: DailyPuzzle, p1: Point, p2: Point): SliceResult {
  const lineLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (lineLen < 20) {
    return {
      valid: false,
      sideA: [],
      sideB: [],
      heavyA: [],
      heavyB: [],
      pctA: 0,
      pctB: 0,
      accuracy: 0,
      rank: 'D',
    };
  }

  const sideA = clipHalfPlane(puzzle.outer, p1, p2, true);
  const sideB = clipHalfPlane(puzzle.outer, p1, p2, false);

  const areaA = polygonArea(sideA);
  const areaB = polygonArea(sideB);

  if (areaA < 50 || areaB < 50) {
    return {
      valid: false,
      sideA: [],
      sideB: [],
      heavyA: [],
      heavyB: [],
      pctA: 0,
      pctB: 0,
      accuracy: 0,
      rank: 'D',
    };
  }

  let heavyA: Point[] = [];
  let heavyB: Point[] = [];
  let heavyAreaA = 0;
  let heavyAreaB = 0;

  if (puzzle.heavyCore) {
    heavyA = clipHalfPlane(puzzle.heavyCore, p1, p2, true);
    heavyB = clipHalfPlane(puzzle.heavyCore, p1, p2, false);
    // Gold core adds +1x extra density (total 2x weight)
    heavyAreaA = polygonArea(heavyA);
    heavyAreaB = polygonArea(heavyB);
  }

  const weightA = areaA + heavyAreaA;
  const weightB = areaB + heavyAreaB;
  const total = weightA + weightB;

  const pctA = Math.round((weightA / total) * 1000) / 10;
  const pctB = Math.round((100 - pctA) * 10) / 10;
  const accuracy = Math.max(0, Math.round((100 - Math.abs(pctA - 50) * 2) * 10) / 10);

  return {
    valid: true,
    sideA,
    sideB,
    heavyA,
    heavyB,
    pctA,
    pctB,
    accuracy,
    rank: computeRank(accuracy),
  };
}

export function polygonCenter(pts: Point[]): Point {
  if (pts.length === 0) return { x: 200, y: 175 };
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / pts.length, y: sy / pts.length };
}
