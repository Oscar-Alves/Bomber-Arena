export type CharacterId = 'shiro' | 'kuro' | 'pyro' | 'volt' | 'viper' | 'nova';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  title: string;
  bodyColor: string;
  accentColor: string;
  visorColor: string;
  glowColor: string;
  accessory: 'antenna' | 'ninja' | 'flame' | 'visor' | 'horns' | 'star';
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'shiro',
    name: 'Shiro',
    title: 'Clássico Lendário',
    bodyColor: '#f8fafc',
    accentColor: '#ef4444',
    visorColor: '#fde047',
    glowColor: '#60a5fa',
    accessory: 'antenna',
  },
  {
    id: 'kuro',
    name: 'Kuro',
    title: 'Sombra Ninja',
    bodyColor: '#1e293b',
    accentColor: '#a855f7',
    visorColor: '#f43f5e',
    glowColor: '#a855f7',
    accessory: 'ninja',
  },
  {
    id: 'pyro',
    name: 'Pyro',
    title: 'Mestre das Chamas',
    bodyColor: '#ef4444',
    accentColor: '#f97316',
    visorColor: '#fef08a',
    glowColor: '#fb923c',
    accessory: 'flame',
  },
  {
    id: 'volt',
    name: 'Volt',
    title: 'Cyber Relâmpago',
    bodyColor: '#0ea5e9',
    accentColor: '#22d3ee',
    visorColor: '#67e8f9',
    glowColor: '#38bdf8',
    accessory: 'visor',
  },
  {
    id: 'viper',
    name: 'Viper',
    title: 'Alquimista Tóxico',
    bodyColor: '#10b981',
    accentColor: '#84cc16',
    visorColor: '#bef264',
    glowColor: '#34d399',
    accessory: 'horns',
  },
  {
    id: 'nova',
    name: 'Nova',
    title: 'Estrela Cósmica',
    bodyColor: '#ec4899',
    accentColor: '#f472b6',
    visorColor: '#fde047',
    glowColor: '#f472b6',
    accessory: 'star',
  },
];

export type MapVoteOption = 'meadow' | 'magma' | 'glacier' | 'cyber' | 'random';
export type MapId = 'meadow' | 'magma' | 'glacier' | 'cyber';

export const enum TileType {
  Empty = 0,
  HardWall = 1,      // Indestructible wall
  SoftBlock = 2,     // Destructible crate/block
  SuddenBlock = 3,   // Falling sudden-death indestructible block
}

export type PowerUpType = 'bomb' | 'fire' | 'speed' | 'kick' | 'fullfire' | 'shield';

export interface PowerUpItem {
  id: number;
  gx: number;
  gy: number;
  type: PowerUpType;
  spawnedAt: number;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  characterId: CharacterId;
  mapVote: MapVoteOption;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  ping: number;
  wins: number;
}

export interface RoomSettings {
  roundDurationSec: number;   // Total match time; sudden death starts in final 45s
  suddenDeathStartSec: number; // Seconds remaining when falling blocks begin
  targetWins: number;          // Number of wins to claim series trophy (1, 3, 5)
  levelProgression: boolean;   // Auto-advance through levels in multi-round series
}

export interface ChatMessage {
  id: string;
  senderName: string;
  senderColor: string;
  text: string;
  system?: boolean;
  timestamp: number;
}

export interface LobbyState {
  roomCode: string;
  phase: 'lobby' | 'countdown' | 'playing' | 'round_end' | 'series_end';
  countdownSec: number;
  selectedMapId: MapId;
  roundNumber: number;
  players: LobbyPlayer[];
  settings: RoomSettings;
}

export type CardinalDir = 'up' | 'down' | 'left' | 'right';

export interface PlayerInput {
  seq: number;
  heldDir: CardinalDir | null;
  secondaryDir: CardinalDir | null;
  tapDir: CardinalDir | null;
  placeBomb: boolean;
}

export interface PlayerRuntime {
  id: string;
  name: string;
  characterId: CharacterId;
  isBot: boolean;
  gx: number;          // Origin tile X of current step (or resting tile X)
  gy: number;          // Origin tile Y of current step (or resting tile Y)
  targetGX: number;    // Destination tile X of current step
  targetGY: number;    // Destination tile Y of current step
  moveProgress: number; // 0..1 interpolation along current 1-tile step
  bufferedDir: CardinalDir | null;
  bufferTimer: number;
  x: number; // Derived grid float coordinate (e.g. 1.5 = center of tile 1)
  y: number;
  vx: number;
  vy: number;
  facing: CardinalDir;
  alive: boolean;
  maxBombs: number;
  activeBombs: number;
  fireRange: number;
  speed: number; // Tiles per second
  canKick: boolean;
  hasShield: boolean;
  invulnTimer: number; // Brief invulnerability after shield break
  kills: number;
  deathTime: number;
  lastAckSeq: number;
}

export interface BombRuntime {
  id: number;
  ownerId: string;
  gx: number;
  gy: number;
  x: number; // Float position for kicked sliding bombs
  y: number;
  vx: number;
  vy: number;
  timer: number; // Seconds remaining
  maxTimer: number;
  range: number;
  passableBy: string[]; // Players still standing on the bomb right after placing it
}

export interface ExplosionCell {
  gx: number;
  gy: number;
  timer: number;
  maxTimer: number;
  kind: 'center' | 'horiz' | 'vert' | 'end_up' | 'end_down' | 'end_left' | 'end_right';
  ownerId: string;
}

export interface FallingBlockWarning {
  gx: number;
  gy: number;
  timer: number; // Counts down from 0.85s to 0, then turns into SuddenBlock
  maxTimer: number;
}

export interface DestroyedBlockAnim {
  gx: number;
  gy: number;
  timer: number;
  maxTimer: number;
}

export interface GameSnapshot {
  seq: number;
  mapId: MapId;
  roundNumber: number;
  timeRemaining: number;
  suddenDeathActive: boolean;
  grid: number[]; // Flattened GRID_W * GRID_H
  players: PlayerRuntime[];
  bombs: BombRuntime[];
  explosions: ExplosionCell[];
  powerups: PowerUpItem[];
  fallingWarnings: FallingBlockWarning[];
  destroyedAnims: DestroyedBlockAnim[];
  roundWinnerId: string | null; // 'draw' if tie, player id if winner, null if ongoing
  seriesWinnerId: string | null;
  roundEndTimer: number;
}

export type SoundEvent =
  | 'place_bomb'
  | 'explosion'
  | 'powerup'
  | 'kick'
  | 'bomb_bounce'
  | 'shield_break'
  | 'player_die'
  | 'enemy_die'
  | `die:${string}`
  | 'sudden_death'
  | 'block_fall'
  | 'countdown_tick'
  | 'match_start'
  | 'round_win'
  | 'audience';

export type NetMessage =
  | { type: 'JOIN_REQ'; name: string; preferredChar?: CharacterId }
  | { type: 'JOIN_REJECT'; reason: string }
  | { type: 'WELCOME'; playerId: string; lobby: LobbyState; snapshot: GameSnapshot | null }
  | { type: 'LOBBY_SYNC'; lobby: LobbyState }
  | { type: 'PLAYER_UPDATE'; characterId?: CharacterId; mapVote?: MapVoteOption; ready?: boolean; name?: string }
  | { type: 'HOST_SETTINGS'; settings: Partial<RoomSettings> }
  | { type: 'CHAT'; message: ChatMessage }
  | { type: 'CHAT_REQ'; text: string }
  | { type: 'INPUT'; input: PlayerInput }
  | { type: 'SNAPSHOT'; snapshot: GameSnapshot; sfx: SoundEvent[] }
  | { type: 'PING'; t: number }
  | { type: 'PONG'; t: number; yourPing: number };
