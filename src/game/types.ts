export const GRID_SIZE = 6;
export const CELL_SIZE = 2.65;
export const BOARD_EXTENT = GRID_SIZE * CELL_SIZE; // 15.9
export const STARTING_MISSILES = 4;

export const X_LABELS = ['1', '2', '3', '4', '5', '6'] as const;
export const Y_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

export type Orientation = 'H' | 'V';
export type GamePhase = 'setup' | 'rolling' | 'firing' | 'combat' | 'victory' | 'defeat';
export type ShotResult = 'hit' | 'miss' | 'sunk';

export interface GridCoord {
  x: number; // 0..5 -> labels '1'..'6'
  y: number; // 0..5 -> labels 'A'..'F'
}

export interface ShipConfig {
  id: string;
  name: string;
  classLabel: string;
  length: 2 | 3 | 4;
  accentHex: string;
}

export interface ShipState extends ShipConfig {
  x: number;
  y: number;
  orientation: Orientation;
  hits: number[]; // indices 0..length-1 that have been hit
  sunk: boolean;
}

export interface ShotRecord {
  x: number;
  y: number;
  coordLabel: string;
  result: ShotResult;
  shipName?: string;
}

export interface BestStats {
  gamesPlayed: number;
  wins: number;
  bestHits: number;
  bestShots: number;
}

// Keep all 36 grid tiles wide-open navigable water; scenic islands ring the perimeter right outside the rails
export const ISLAND_CELLS: readonly GridCoord[] = [];

export const SHIP_CONFIGS: readonly ShipConfig[] = [
  {
    id: 'vanguard',
    name: 'Vanguard',
    classLabel: 'Dreadnought',
    length: 4,
    accentHex: '#d97706',
  },
  {
    id: 'sentinel',
    name: 'Sentinel',
    classLabel: 'Cruiser',
    length: 3,
    accentHex: '#0ea5e9',
  },
  {
    id: 'ironclad',
    name: 'Ironclad',
    classLabel: 'Destroyer',
    length: 3,
    accentHex: '#10b981',
  },
  {
    id: 'corsair',
    name: 'Corsair',
    classLabel: 'Corvette',
    length: 2,
    accentHex: '#e11d48',
  },
];

export function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function formatCoord(x: number, y: number): string {
  return `${Y_LABELS[y]}${X_LABELS[x]}`;
}

export function isIslandCell(x: number, y: number): boolean {
  return ISLAND_CELLS.some((c) => c.x === x && c.y === y);
}

export function getShipCells(ship: Pick<ShipState, 'x' | 'y' | 'length' | 'orientation'>): GridCoord[] {
  const cells: GridCoord[] = [];
  for (let i = 0; i < ship.length; i++) {
    cells.push({
      x: ship.orientation === 'H' ? ship.x + i : ship.x,
      y: ship.orientation === 'V' ? ship.y + i : ship.y,
    });
  }
  return cells;
}

export function isValidPlacement(
  shipId: string,
  x: number,
  y: number,
  length: ShipState['length'],
  orientation: Orientation,
  ships: ShipState[],
): boolean {
  const cells = getShipCells({ x, y, length, orientation });
  for (const c of cells) {
    if (c.x < 0 || c.x >= GRID_SIZE || c.y < 0 || c.y >= GRID_SIZE) {
      return false;
    }
    if (isIslandCell(c.x, c.y)) {
      return false;
    }
    for (const other of ships) {
      if (other.id === shipId) continue;
      const otherCells = getShipCells(other);
      if (otherCells.some((oc) => oc.x === c.x && oc.y === c.y)) {
        return false;
      }
    }
  }
  return true;
}

export function createDefaultFleet(): ShipState[] {
  return [
    { ...SHIP_CONFIGS[0], x: 0, y: 0, orientation: 'H', hits: [], sunk: false }, // A1-A4
    { ...SHIP_CONFIGS[1], x: 5, y: 2, orientation: 'V', hits: [], sunk: false }, // C6-E6
    { ...SHIP_CONFIGS[2], x: 2, y: 3, orientation: 'H', hits: [], sunk: false }, // D3-D5
    { ...SHIP_CONFIGS[3], x: 0, y: 2, orientation: 'V', hits: [], sunk: false }, // C1-D1
  ];
}

export function randomizeFleet(): ShipState[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const placed: ShipState[] = [];
    let ok = true;
    for (const cfg of SHIP_CONFIGS) {
      let found = false;
      for (let t = 0; t < 80; t++) {
        const orientation: Orientation = Math.random() < 0.5 ? 'H' : 'V';
        const maxX = orientation === 'H' ? GRID_SIZE - cfg.length : GRID_SIZE - 1;
        const maxY = orientation === 'V' ? GRID_SIZE - cfg.length : GRID_SIZE - 1;
        const x = Math.floor(Math.random() * (maxX + 1));
        const y = Math.floor(Math.random() * (maxY + 1));
        if (isValidPlacement(cfg.id, x, y, cfg.length, orientation, placed)) {
          placed.push({ ...cfg, x, y, orientation, hits: [], sunk: false });
          found = true;
          break;
        }
      }
      if (!found) {
        ok = false;
        break;
      }
    }
    if (ok && placed.length === SHIP_CONFIGS.length) {
      return placed;
    }
  }
  return createDefaultFleet();
}

export function gridToWorld(gx: number, gy: number): { x: number; z: number } {
  const half = (GRID_SIZE - 1) / 2;
  return {
    x: (gx - half) * CELL_SIZE,
    z: (gy - half) * CELL_SIZE,
  };
}

export function worldToGrid(wx: number, wz: number): GridCoord | null {
  const half = BOARD_EXTENT / 2;
  if (wx < -half || wx > half || wz < -half || wz > half) {
    return null;
  }
  const gx = Math.floor((wx + half) / CELL_SIZE);
  const gy = Math.floor((wz + half) / CELL_SIZE);
  if (gx < 0 || gx >= GRID_SIZE || gy < 0 || gy >= GRID_SIZE) {
    return null;
  }
  return { x: gx, y: gy };
}

export function getShipCenterWorld(ship: Pick<ShipState, 'x' | 'y' | 'length' | 'orientation'>): {
  x: number;
  z: number;
} {
  const cells = getShipCells(ship);
  const first = gridToWorld(cells[0].x, cells[0].y);
  const last = gridToWorld(cells[cells.length - 1].x, cells[cells.length - 1].y);
  return {
    x: (first.x + last.x) / 2,
    z: (first.z + last.z) / 2,
  };
}

export interface HudSnapshot {
  phase: GamePhase;
  missiles: number;
  ships: ShipState[];
  selectedShipId: string | null;
  shots: ShotRecord[];
  lastShot: ShotRecord | null;
  diceX: number | null; // 1..6
  diceY: string | null; // A..F
  totalShipCells: number;
  totalHits: number;
  shipsSunk: number;
  muted: boolean;
  notice: string | null;
  bestStats: BestStats;
}

const BEST_STATS_KEY = 'strike-force-best-v1';

export function loadBestStats(): BestStats {
  try {
    const raw = window.localStorage.getItem(BEST_STATS_KEY);
    if (!raw) return { gamesPlayed: 0, wins: 0, bestHits: 0, bestShots: 0 };
    const parsed = JSON.parse(raw) as Partial<BestStats>;
    return {
      gamesPlayed: Number(parsed.gamesPlayed) || 0,
      wins: Number(parsed.wins) || 0,
      bestHits: Number(parsed.bestHits) || 0,
      bestShots: Number(parsed.bestShots) || 0,
    };
  } catch {
    return { gamesPlayed: 0, wins: 0, bestHits: 0, bestShots: 0 };
  }
}

export function saveBestStats(stats: BestStats): void {
  try {
    window.localStorage.setItem(BEST_STATS_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}
