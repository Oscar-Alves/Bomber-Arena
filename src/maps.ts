import { MapId, TileType } from './types';

export const GRID_W = 15;
export const GRID_H = 13;

export interface MapTheme {
  id: MapId;
  levelBadge: string;
  name: string;
  subtitle: string;
  description: string;
  floorA: string;
  floorB: string;
  borderWallTop: string;
  borderWallSide: string;
  hardWallTop: string;
  hardWallSide: string;
  hardWallTrim: string;
  softBlockTop: string;
  softBlockSide: string;
  softBlockDetail: string;
  suddenBlockTop: string;
  suddenBlockSide: string;
  ambientGlow: string;
  softDensity: number;
  powerupChance: number;
  fixedHardWalls: (gx: number, gy: number) => boolean;
}

export const SPAWN_POINTS: Array<{ gx: number; gy: number; safeOffsets: Array<[number, number]> }> = [
  { gx: 1, gy: 1, safeOffsets: [[0, 0], [1, 0], [0, 1], [2, 0], [0, 2]] },
  { gx: 13, gy: 11, safeOffsets: [[0, 0], [-1, 0], [0, -1], [-2, 0], [0, -2]] },
  { gx: 13, gy: 1, safeOffsets: [[0, 0], [-1, 0], [0, 1], [-2, 0], [0, 2]] },
  { gx: 1, gy: 11, safeOffsets: [[0, 0], [1, 0], [0, -1], [2, 0], [0, -2]] },
  { gx: 7, gy: 1, safeOffsets: [[0, 0], [-1, 0], [1, 0], [0, 1]] },
  { gx: 7, gy: 11, safeOffsets: [[0, 0], [-1, 0], [1, 0], [0, -1]] },
];

export const MAPS: Record<MapId, MapTheme> = {
  meadow: {
    id: 'meadow',
    levelBadge: 'NÍVEL 1',
    name: 'Pradaria Clássica',
    subtitle: 'Arena Tradicional 15x13',
    description: 'Pilares clássicos alternados e caixas de madeira. Equilíbrio perfeito de cobertura e rotas.',
    floorA: '#2d5a27',
    floorB: '#264e21',
    borderWallTop: '#475569',
    borderWallSide: '#1e293b',
    hardWallTop: '#94a3b8',
    hardWallSide: '#475569',
    hardWallTrim: '#cbd5e1',
    softBlockTop: '#d97706',
    softBlockSide: '#92400e',
    softBlockDetail: '#fbbf24',
    suddenBlockTop: '#334155',
    suddenBlockSide: '#0f172a',
    ambientGlow: '#4ade80',
    softDensity: 0.76,
    powerupChance: 0.36,
    fixedHardWalls: (gx, gy) => gx % 2 === 0 && gy % 2 === 0,
  },
  magma: {
    id: 'magma',
    levelBadge: 'NÍVEL 2',
    name: 'Caldeira de Magma',
    subtitle: 'Forja Vulcânica Aberta',
    description: 'Centro aberto explosivo cercado por muralhas de obsidiana. Alto índice de Super Fogo e Chute!',
    floorA: '#2a1815',
    floorB: '#211210',
    borderWallTop: '#451a14',
    borderWallSide: '#1c0a08',
    hardWallTop: '#57534e',
    hardWallSide: '#292524',
    hardWallTrim: '#f97316',
    softBlockTop: '#b91c1c',
    softBlockSide: '#7f1d1d',
    softBlockDetail: '#fb923c',
    suddenBlockTop: '#7c2d12',
    suddenBlockSide: '#431407',
    ambientGlow: '#f97316',
    softDensity: 0.68,
    powerupChance: 0.42,
    fixedHardWalls: (gx, gy) => {
      // Open fiery crucible in the very center (6..8, 5..7) except 4 corner pillars
      if (gx >= 6 && gx <= 8 && gy >= 5 && gy <= 7) {
        return (gx === 6 || gx === 8) && (gy === 5 || gy === 7);
      }
      if ((gx === 4 || gx === 10) && (gy === 3 || gy === 6 || gy === 9)) return true;
      return gx % 2 === 0 && gy % 2 === 0 && !(gx === 7 || gy === 6);
    },
  },
  glacier: {
    id: 'glacier',
    levelBadge: 'NÍVEL 3',
    name: 'Ruínas Glaciais',
    subtitle: 'Templo de Cristal',
    description: 'Bunkers simétricos de cristal com corredores longos para emboscadas de bombas deslizando.',
    floorA: '#163047',
    floorB: '#12283c',
    borderWallTop: '#1e3a5f',
    borderWallSide: '#0c1e35',
    hardWallTop: '#38bdf8',
    hardWallSide: '#0284c7',
    hardWallTrim: '#bae6fd',
    softBlockTop: '#60a5fa',
    softBlockSide: '#2563eb',
    softBlockDetail: '#dbeafe',
    suddenBlockTop: '#1e293b',
    suddenBlockSide: '#0f172a',
    ambientGlow: '#38bdf8',
    softDensity: 0.73,
    powerupChance: 0.40,
    fixedHardWalls: (gx, gy) => {
      // Fortress L-pillars + central cross diamond
      if (gx === 7 && (gy === 4 || gy === 8)) return true;
      if (gy === 6 && (gx === 5 || gx === 9)) return true;
      if ((gx === 3 || gx === 11) && (gy === 3 || gy === 4 || gy === 8 || gy === 9)) return true;
      if ((gy === 2 || gy === 10) && (gx === 5 || gx === 9)) return true;
      return gx % 2 === 0 && gy % 2 === 0 && gx >= 4 && gx <= 10 && gy >= 4 && gy <= 8;
    },
  },
  cyber: {
    id: 'cyber',
    levelBadge: 'NÍVEL 4',
    name: 'Estação Cyber-Neon',
    subtitle: 'Núcleo Sintético',
    description: 'Anéis concêntricos futuristas com cofre central recheado de power-ups especiais.',
    floorA: '#17132b',
    floorB: '#120e23',
    borderWallTop: '#312e81',
    borderWallSide: '#1e1b4b',
    hardWallTop: '#6366f1',
    hardWallSide: '#3730a3',
    hardWallTrim: '#f472b6',
    softBlockTop: '#c026d3',
    softBlockSide: '#86198f',
    softBlockDetail: '#f0abfc',
    suddenBlockTop: '#4c1d95',
    suddenBlockSide: '#2e1065',
    ambientGlow: '#e879f9',
    softDensity: 0.72,
    powerupChance: 0.46,
    fixedHardWalls: (gx, gy) => {
      // Outer ring segments & inner core pillars
      if ((gx === 2 || gx === 12) && gy % 2 === 0) return true;
      if ((gy === 2 || gy === 10) && gx % 2 === 0 && gx !== 6 && gx !== 8) return true;
      if ((gx === 4 || gx === 10) && (gy === 4 || gy === 6 || gy === 8)) return true;
      if ((gx === 6 || gx === 8) && (gy === 4 || gy === 8)) return true;
      if (gx === 7 && gy === 6) return false;
      return false;
    },
  },
};

export const MAP_ORDER: MapId[] = ['meadow', 'magma', 'glacier', 'cyber'];

export function buildMapGrid(mapId: MapId, activePlayerCount: number): number[] {
  const theme = MAPS[mapId];
  const grid = new Array<number>(GRID_W * GRID_H).fill(TileType.Empty);

  const safeSet = new Set<string>();
  const spawnCount = Math.max(4, Math.min(SPAWN_POINTS.length, activePlayerCount));
  for (let i = 0; i < spawnCount; i++) {
    const sp = SPAWN_POINTS[i];
    for (const [ox, oy] of sp.safeOffsets) {
      safeSet.add(`${sp.gx + ox},${sp.gy + oy}`);
    }
  }

  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const idx = gy * GRID_W + gx;
      // Outer arena perimeter is always indestructible
      if (gx === 0 || gx === GRID_W - 1 || gy === 0 || gy === GRID_H - 1) {
        grid[idx] = TileType.HardWall;
        continue;
      }
      // Map-specific indestructible pillars (never on spawn tile itself)
      const isPrimarySpawn = SPAWN_POINTS.some((sp) => sp.gx === gx && sp.gy === gy);
      if (!isPrimarySpawn && theme.fixedHardWalls(gx, gy)) {
        grid[idx] = TileType.HardWall;
        continue;
      }
      // Keep spawn L-corridors clear so players can always move & dodge their 1st bomb
      if (safeSet.has(`${gx},${gy}`)) {
        grid[idx] = TileType.Empty;
        continue;
      }
      // Destructible blocks
      if (Math.random() < theme.softDensity) {
        grid[idx] = TileType.SoftBlock;
      }
    }
  }

  return grid;
}

/**
 * Precomputes the clockwise inward spiral order of interior cells (1..GRID_W-2, 1..GRID_H-2)
 * for Sudden Death falling blocks, closing from the perimeter inward!
 */
export function computeSuddenDeathSpiral(): Array<{ gx: number; gy: number }> {
  const result: Array<{ gx: number; gy: number }> = [];
  let left = 1;
  let right = GRID_W - 2;
  let top = 1;
  let bottom = GRID_H - 2;

  while (left <= right && top <= bottom) {
    for (let x = left; x <= right; x++) result.push({ gx: x, gy: top });
    top++;
    for (let y = top; y <= bottom; y++) result.push({ gx: right, gy: y });
    right--;
    if (top <= bottom) {
      for (let x = right; x >= left; x--) result.push({ gx: x, gy: bottom });
      bottom--;
    }
    if (left <= right) {
      for (let y = bottom; y >= top; y--) result.push({ gx: left, gy: y });
      left++;
    }
  }

  // Leave the very final center tile (7, 6) out so at least 1 tile remains if 2 players survive to the bitter end
  return result.filter((c) => !(c.gx === 7 && c.gy === 6));
}

export const SUDDEN_DEATH_SPIRAL = computeSuddenDeathSpiral();
