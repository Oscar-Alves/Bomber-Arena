import {
  BombRuntime,
  CardinalDir,
  ExplosionCell,
  GameSnapshot,
  LobbyPlayer,
  MapId,
  PlayerInput,
  PlayerRuntime,
  PowerUpItem,
  PowerUpType,
  RoomSettings,
  SoundEvent,
  TileType,
} from './types';
import { buildMapGrid, GRID_H, GRID_W, MAPS, SPAWN_POINTS, SUDDEN_DEATH_SPIRAL } from './maps';

const BASE_SPEED = 4.3;
const MAX_SPEED = 7.6;
const BOMB_FUSE_SEC = 2.6;
const EXPLOSION_DURATION_SEC = 0.52;
const KICK_SLIDE_SPEED = 8.2;
const TURN_BUFFER_WINDOW_SEC = 0.24;

export function dirToDelta(dir: CardinalDir): [number, number] {
  switch (dir) {
    case 'up':
      return [0, -1];
    case 'down':
      return [0, 1];
    case 'left':
      return [-1, 0];
    case 'right':
      return [1, 0];
  }
}

export function deltaToDir(dx: number, dy: number): CardinalDir | null {
  if (dx < 0) return 'left';
  if (dx > 0) return 'right';
  if (dy < 0) return 'up';
  if (dy > 0) return 'down';
  return null;
}

export function oppositeDir(dir: CardinalDir): CardinalDir {
  switch (dir) {
    case 'up':
      return 'down';
    case 'down':
      return 'up';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

export function isTileSolid(grid: number[], gx: number, gy: number): boolean {
  if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return true;
  const t = grid[gy * GRID_W + gx];
  return t === TileType.HardWall || t === TileType.SoftBlock || t === TileType.SuddenBlock;
}

export function isCellBlockedForPlayer(
  grid: number[],
  bombs: BombRuntime[],
  playerId: string,
  gx: number,
  gy: number
): boolean {
  if (isTileSolid(grid, gx, gy)) return true;
  for (const b of bombs) {
    if (Math.floor(b.x) === gx && Math.floor(b.y) === gy) {
      if (!b.passableBy.includes(playerId)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Discrete Tile-by-Tile Grid Movement (Option A):
 * - A single tap moves the character smoothly by 1 exact grid cell and stops centered on that cell.
 * - Holding a key chains grid cells seamlessly at `p.speed` with zero corner snagging.
 * - Pressing a perpendicular turn key slightly before reaching an intersection buffers the turn!
 * - Pressing the opposite direction mid-step immediately reverses back along the grid rail.
 */
export function stepPlayerGridMovement(
  p: PlayerRuntime,
  inp: Pick<PlayerInput, 'heldDir' | 'secondaryDir' | 'tapDir'>,
  dt: number,
  grid: number[],
  bombs: BombRuntime[],
  onKickBomb?: (bomb: BombRuntime, dirX: number, dirY: number) => void,
  onEnterTile?: (gx: number, gy: number) => void
): void {
  if (!p.alive) return;

  if (p.bufferTimer > 0) {
    p.bufferTimer = Math.max(0, p.bufferTimer - dt);
    if (p.bufferTimer === 0) {
      p.bufferedDir = null;
    }
  }

  const isStepping = p.targetGX !== p.gx || p.targetGY !== p.gy;
  const currentStepDir = isStepping
    ? deltaToDir(p.targetGX - p.gx, p.targetGY - p.gy)
    : null;

  // Record buffered turn or handle instant mid-step reversal
  const freshDesired = inp.tapDir || inp.heldDir;
  if (isStepping && currentStepDir && freshDesired) {
    if (freshDesired === oppositeDir(currentStepDir)) {
      // Instant reversal back to origin tile along the exact same grid rail!
      const oldGX = p.gx;
      const oldGY = p.gy;
      p.gx = p.targetGX;
      p.gy = p.targetGY;
      p.targetGX = oldGX;
      p.targetGY = oldGY;
      p.moveProgress = Math.max(0, 1 - p.moveProgress);
      p.facing = freshDesired;
      p.bufferedDir = null;
      p.bufferTimer = 0;
    } else if (freshDesired !== currentStepDir) {
      // Perpendicular turn input -> buffer it for the upcoming tile center!
      p.bufferedDir = freshDesired;
      p.bufferTimer = TURN_BUFFER_WINDOW_SEC;
    }
  } else if (!isStepping && inp.tapDir) {
    p.bufferedDir = inp.tapDir;
    p.bufferTimer = TURN_BUFFER_WINDOW_SEC;
  }

  const tryBeginTileStep = (dir: CardinalDir | null, allowKick: boolean): boolean => {
    if (!dir) return false;
    const [dx, dy] = dirToDelta(dir);
    const nx = p.gx + dx;
    const ny = p.gy + dy;

    if (isTileSolid(grid, nx, ny)) {
      return false;
    }

    for (const b of bombs) {
      if (Math.floor(b.x) === nx && Math.floor(b.y) === ny && !b.passableBy.includes(p.id)) {
        if (allowKick && p.canKick && onKickBomb && b.vx === 0 && b.vy === 0) {
          onKickBomb(b, dx, dy);
        }
        return false;
      }
    }

    p.targetGX = nx;
    p.targetGY = ny;
    p.facing = dir;
    return true;
  };

  const chooseNextStep = (): boolean => {
    // 1. Buffered turn/tap has highest priority so corners & quick single taps always fire
    if (p.bufferedDir && p.bufferTimer > 0) {
      const bd = p.bufferedDir;
      if (tryBeginTileStep(bd, true)) {
        p.bufferedDir = null;
        p.bufferTimer = 0;
        return true;
      }
    }

    // 2. Explicit tap on this tick
    if (inp.tapDir) {
      p.facing = inp.tapDir;
      if (tryBeginTileStep(inp.tapDir, true)) {
        p.bufferedDir = null;
        p.bufferTimer = 0;
        return true;
      }
    }

    // 3. Primary held key
    if (inp.heldDir) {
      if (tryBeginTileStep(inp.heldDir, true)) {
        return true;
      }
      // If primary held key is blocked by a corner pillar, try secondary held key so player slides up to the corner!
      if (inp.secondaryDir && tryBeginTileStep(inp.secondaryDir, false)) {
        return true;
      }
      p.facing = inp.heldDir;
    }

    return false;
  };

  // If currently stationary on a grid cell, check if we should start a 1-tile step
  if (p.targetGX === p.gx && p.targetGY === p.gy) {
    if (!chooseNextStep()) {
      p.moveProgress = 0;
      p.x = p.gx + 0.5;
      p.y = p.gy + 0.5;
      p.vx = 0;
      p.vy = 0;
      return;
    }
  }

  // Safety check: if a SuddenBlock or Bomb unexpectedly materialized on target cell before crossing midpoint, bounce back cleanly
  if (
    p.moveProgress < 0.45 &&
    isCellBlockedForPlayer(grid, bombs, p.id, p.targetGX, p.targetGY)
  ) {
    p.targetGX = p.gx;
    p.targetGY = p.gy;
    p.moveProgress = 0;
    p.x = p.gx + 0.5;
    p.y = p.gy + 0.5;
    p.vx = 0;
    p.vy = 0;
    return;
  }

  // Advance progress along the current 1-tile rail
  p.moveProgress += p.speed * dt;

  while (p.moveProgress >= 1.0) {
    const overflow = p.moveProgress - 1.0;
    p.gx = p.targetGX;
    p.gy = p.targetGY;
    onEnterTile?.(p.gx, p.gy);

    // Try chaining immediately into next grid cell if key is still held or turn is buffered
    if (chooseNextStep()) {
      p.moveProgress = Math.min(0.99, overflow);
    } else {
      p.targetGX = p.gx;
      p.targetGY = p.gy;
      p.moveProgress = 0;
      break;
    }
  }

  const stepDX = p.targetGX - p.gx;
  const stepDY = p.targetGY - p.gy;
  p.x = p.gx + 0.5 + stepDX * p.moveProgress;
  p.y = p.gy + 0.5 + stepDY * p.moveProgress;
  p.vx = stepDX * p.speed;
  p.vy = stepDY * p.speed;
  const activeDir = deltaToDir(stepDX, stepDY);
  if (activeDir) p.facing = activeDir;
}

export class HostSimulation {
  public state: GameSnapshot;
  private settings: RoomSettings;
  private nextEntityId = 1;
  private spiralIndex = 0;
  private suddenSpawnAccum = 0;
  private pendingSfx: SoundEvent[] = [];
  private latestInputs = new Map<string, PlayerInput>();
  private botThinkTimers = new Map<string, { timer: number; goalGX: number; goalGY: number }>();

  constructor(
    mapId: MapId,
    roundNumber: number,
    lobbyPlayers: LobbyPlayer[],
    settings: RoomSettings
  ) {
    this.settings = settings;
    const grid = buildMapGrid(mapId, lobbyPlayers.length);

    const players: PlayerRuntime[] = lobbyPlayers.map((lp, idx) => {
      const sp = SPAWN_POINTS[idx % SPAWN_POINTS.length];
      return {
        id: lp.id,
        name: lp.name,
        characterId: lp.characterId,
        isBot: lp.isBot,
        gx: sp.gx,
        gy: sp.gy,
        targetGX: sp.gx,
        targetGY: sp.gy,
        moveProgress: 0,
        bufferedDir: null,
        bufferTimer: 0,
        x: sp.gx + 0.5,
        y: sp.gy + 0.5,
        vx: 0,
        vy: 0,
        facing: idx % 2 === 0 ? 'down' : 'up',
        alive: true,
        maxBombs: 1,
        activeBombs: 0,
        fireRange: 2,
        speed: BASE_SPEED,
        canKick: false,
        hasShield: false,
        invulnTimer: 0,
        kills: 0,
        deathTime: 0,
        lastAckSeq: 0,
      };
    });

    this.state = {
      seq: 1,
      mapId,
      roundNumber,
      timeRemaining: settings.roundDurationSec,
      suddenDeathActive: false,
      grid,
      players,
      bombs: [],
      explosions: [],
      powerups: [],
      fallingWarnings: [],
      destroyedAnims: [],
      roundWinnerId: null,
      seriesWinnerId: null,
      roundEndTimer: 0,
    };
  }

  public applyInput(playerId: string, input: PlayerInput): void {
    const prev = this.latestInputs.get(playerId);
    this.latestInputs.set(playerId, {
      seq: Math.max(prev?.seq || 0, input.seq),
      heldDir: input.heldDir,
      secondaryDir: input.secondaryDir,
      // Latch tapDir & placeBomb until consumed in next tick so quick taps are never dropped!
      tapDir: input.tapDir || prev?.tapDir || null,
      placeBomb: Boolean(prev?.placeBomb || input.placeBomb),
    });
  }

  public removePlayer(playerId: string): void {
    const p = this.state.players.find((pl) => pl.id === playerId);
    if (p && p.alive) {
      p.alive = false;
      this.pendingSfx.push(`die:${p.id}`);
    }
    this.latestInputs.delete(playerId);
  }

  public consumeSfx(): SoundEvent[] {
    const out = this.pendingSfx.slice();
    this.pendingSfx.length = 0;
    return out;
  }

  public update(dt: number, lobbyPlayers: LobbyPlayer[]): void {
    this.state.seq++;

    if (this.state.roundWinnerId !== null) {
      this.state.roundEndTimer = Math.max(0, this.state.roundEndTimer - dt);
      this.updateCosmeticTimers(dt);
      return;
    }

    // 1. Update Match Clock & Sudden Death trigger
    this.state.timeRemaining = Math.max(0, this.state.timeRemaining - dt);
    if (!this.state.suddenDeathActive && this.state.timeRemaining <= this.settings.suddenDeathStartSec) {
      this.state.suddenDeathActive = true;
      this.pendingSfx.push('sudden_death');
    }

    // 2. Update Bot AI inputs
    for (const p of this.state.players) {
      if (p.isBot && p.alive) {
        this.updateBotAI(p, dt);
      }
    }

    // 3. Process player grid movements & bomb placements
    for (const p of this.state.players) {
      if (!p.alive) continue;
      if (p.invulnTimer > 0) {
        p.invulnTimer = Math.max(0, p.invulnTimer - dt);
      }

      const inp = this.latestInputs.get(p.id) || {
        seq: p.lastAckSeq,
        heldDir: null,
        secondaryDir: null,
        tapDir: null,
        placeBomb: false,
      };
      p.lastAckSeq = inp.seq;

      stepPlayerGridMovement(
        p,
        inp,
        dt,
        this.state.grid,
        this.state.bombs,
        (bomb, dirX, dirY) => {
          const nextGX = bomb.gx + dirX;
          const nextGY = bomb.gy + dirY;
          if (!this.isTileOccupiedForSlide(nextGX, nextGY, bomb.id)) {
            bomb.vx = dirX * KICK_SLIDE_SPEED;
            bomb.vy = dirY * KICK_SLIDE_SPEED;
            this.pendingSfx.push('kick');
          }
        },
        (enteredGX, enteredGY) => {
          this.collectPowerUpAt(p, enteredGX, enteredGY);
        }
      );

      // Consume latched single-tap direction
      inp.tapDir = null;

      if (inp.placeBomb) {
        inp.placeBomb = false;
        this.tryPlaceBomb(p);
      }

      // Also check powerup at current logical cell
      this.collectPowerUpAt(p, Math.floor(p.x), Math.floor(p.y));
    }

    // 4. Update bombs (passability + sliding + fuse detonation)
    this.updateBombs(dt);

    // 5. Update explosions & check player hits
    this.updateExplosions(dt);

    // 6. Update Sudden Death falling blocks
    if (this.state.suddenDeathActive) {
      this.updateSuddenDeath(dt);
    }

    this.updateCosmeticTimers(dt);

    // 7. Check Round Winner condition
    const alivePlayers = this.state.players.filter((p) => p.alive);
    if (this.state.players.length >= 2 && alivePlayers.length <= 1) {
      if (alivePlayers.length === 1) {
        const winner = alivePlayers[0];
        this.state.roundWinnerId = winner.id;
        const lp = lobbyPlayers.find((l) => l.id === winner.id);
        if (lp) {
          lp.wins += 1;
          if (lp.wins >= this.settings.targetWins) {
            this.state.seriesWinnerId = lp.id;
          }
        }
        this.pendingSfx.push('round_win');
        this.pendingSfx.push('audience');
      } else {
        this.state.roundWinnerId = 'draw';
        this.pendingSfx.push('round_win');
      }
      this.state.roundEndTimer = 4.4;
    } else if (this.state.players.length === 1 && alivePlayers.length === 0) {
      this.state.roundWinnerId = 'draw';
      this.state.roundEndTimer = 3.5;
      this.pendingSfx.push('round_win');
    }
  }

  private collectPowerUpAt(p: PlayerRuntime, gx: number, gy: number): void {
    for (let i = this.state.powerups.length - 1; i >= 0; i--) {
      const pu = this.state.powerups[i];
      if (pu.gx === gx && pu.gy === gy) {
        this.applyPowerUp(p, pu.type);
        this.state.powerups.splice(i, 1);
        this.pendingSfx.push('powerup');
      }
    }
  }

  private updateCosmeticTimers(dt: number): void {
    for (let i = this.state.destroyedAnims.length - 1; i >= 0; i--) {
      this.state.destroyedAnims[i].timer -= dt;
      if (this.state.destroyedAnims[i].timer <= 0) {
        this.state.destroyedAnims.splice(i, 1);
      }
    }
  }

  private tryPlaceBomb(p: PlayerRuntime): void {
    if (p.activeBombs >= p.maxBombs) return;
    const gx = Math.floor(p.x);
    const gy = Math.floor(p.y);
    if (isTileSolid(this.state.grid, gx, gy)) return;
    if (this.state.bombs.some((b) => Math.floor(b.x) === gx && Math.floor(b.y) === gy)) return;

    // Players currently stepping across or standing on this cell can finish stepping off it
    const overlappingIds = this.state.players
      .filter((pl) => {
        if (!pl.alive) return false;
        return (
          Math.floor(pl.x) === gx && Math.floor(pl.y) === gy ||
          (pl.gx === gx && pl.gy === gy) ||
          (pl.targetGX === gx && pl.targetGY === gy)
        );
      })
      .map((pl) => pl.id);

    p.activeBombs++;
    this.state.bombs.push({
      id: this.nextEntityId++,
      ownerId: p.id,
      gx,
      gy,
      x: gx + 0.5,
      y: gy + 0.5,
      vx: 0,
      vy: 0,
      timer: BOMB_FUSE_SEC,
      maxTimer: BOMB_FUSE_SEC,
      range: p.fireRange,
      passableBy: overlappingIds,
    });
    this.pendingSfx.push('place_bomb');
  }

  private applyPowerUp(p: PlayerRuntime, type: PowerUpType): void {
    switch (type) {
      case 'bomb':
        p.maxBombs = Math.min(8, p.maxBombs + 1);
        break;
      case 'fire':
        p.fireRange = Math.min(10, p.fireRange + 1);
        break;
      case 'fullfire':
        p.fireRange = 10;
        break;
      case 'speed':
        p.speed = Math.min(MAX_SPEED, p.speed + 0.6);
        break;
      case 'kick':
        p.canKick = true;
        break;
      case 'shield':
        p.hasShield = true;
        break;
    }
  }

  private isTileOccupiedForSlide(gx: number, gy: number, ignoreBombId: number): boolean {
    if (isTileSolid(this.state.grid, gx, gy)) return true;
    for (const b of this.state.bombs) {
      if (b.id !== ignoreBombId && Math.floor(b.x) === gx && Math.floor(b.y) === gy) {
        return true;
      }
    }
    for (const p of this.state.players) {
      if (p.alive && (Math.floor(p.x) === gx && Math.floor(p.y) === gy)) {
        return true;
      }
    }
    return false;
  }

  private updateBombs(dt: number): void {
    const toDetonate: BombRuntime[] = [];

    for (const b of this.state.bombs) {
      const bgx = Math.floor(b.x);
      const bgy = Math.floor(b.y);
      b.passableBy = b.passableBy.filter((pid) => {
        const pl = this.state.players.find((x) => x.id === pid);
        if (!pl || !pl.alive) return false;
        return (
          (Math.floor(pl.x) === bgx && Math.floor(pl.y) === bgy) ||
          (pl.gx === bgx && pl.gy === bgy) ||
          (pl.targetGX === bgx && pl.targetGY === bgy)
        );
      });

      // Update sliding kicked bomb
      if (b.vx !== 0 || b.vy !== 0) {
        const dirX = Math.sign(b.vx);
        const dirY = Math.sign(b.vy);
        const nextX = b.x + b.vx * dt;
        const nextY = b.y + b.vy * dt;
        const leadX = nextX + dirX * 0.48;
        const leadY = nextY + dirY * 0.48;
        const checkGX = Math.floor(leadX);
        const checkGY = Math.floor(leadY);

        if (
          (checkGX !== bgx || checkGY !== bgy) &&
          this.isTileOccupiedForSlide(checkGX, checkGY, b.id)
        ) {
          // Snap cleanly to center of current cell, stop, and play Bomb Bouncing on Blocks SFX!
          b.x = bgx + 0.5;
          b.y = bgy + 0.5;
          b.gx = bgx;
          b.gy = bgy;
          b.vx = 0;
          b.vy = 0;
          this.pendingSfx.push('bomb_bounce');
        } else {
          b.x = nextX;
          b.y = nextY;
          b.gx = Math.floor(b.x);
          b.gy = Math.floor(b.y);
          for (let i = this.state.powerups.length - 1; i >= 0; i--) {
            if (this.state.powerups[i].gx === b.gx && this.state.powerups[i].gy === b.gy) {
              this.state.powerups.splice(i, 1);
            }
          }
        }
      }

      b.timer -= dt;
      if (b.timer <= 0) {
        toDetonate.push(b);
      }
    }

    for (const b of toDetonate) {
      if (this.state.bombs.includes(b)) {
        this.detonateBomb(b);
      }
    }
  }

  private detonateBomb(bomb: BombRuntime): void {
    const idx = this.state.bombs.indexOf(bomb);
    if (idx === -1) return;
    this.state.bombs.splice(idx, 1);

    const owner = this.state.players.find((p) => p.id === bomb.ownerId);
    if (owner) {
      owner.activeBombs = Math.max(0, owner.activeBombs - 1);
    }

    this.pendingSfx.push('explosion');

    const cx = Math.floor(bomb.x);
    const cy = Math.floor(bomb.y);
    this.spawnExplosionCell(cx, cy, 'center', bomb.ownerId);

    const dirs: Array<{
      dx: number;
      dy: number;
      mid: ExplosionCell['kind'];
      end: ExplosionCell['kind'];
    }> = [
      { dx: 0, dy: -1, mid: 'vert', end: 'end_up' },
      { dx: 0, dy: 1, mid: 'vert', end: 'end_down' },
      { dx: -1, dy: 0, mid: 'horiz', end: 'end_left' },
      { dx: 1, dy: 0, mid: 'horiz', end: 'end_right' },
    ];

    const chainBombs: BombRuntime[] = [];

    for (const d of dirs) {
      for (let step = 1; step <= bomb.range; step++) {
        const tx = cx + d.dx * step;
        const ty = cy + d.dy * step;
        if (tx < 0 || tx >= GRID_W || ty < 0 || ty >= GRID_H) break;

        const tile = this.state.grid[ty * GRID_W + tx];
        if (tile === TileType.HardWall || tile === TileType.SuddenBlock) {
          break;
        }

        if (tile === TileType.SoftBlock) {
          this.destroySoftBlock(tx, ty);
          this.spawnExplosionCell(tx, ty, d.end, bomb.ownerId);
          break;
        }

        for (let i = this.state.powerups.length - 1; i >= 0; i--) {
          const pu = this.state.powerups[i];
          if (pu.gx === tx && pu.gy === ty && this.state.seq - pu.spawnedAt > 2) {
            this.state.powerups.splice(i, 1);
          }
        }

        for (const other of this.state.bombs) {
          if (Math.floor(other.x) === tx && Math.floor(other.y) === ty) {
            chainBombs.push(other);
          }
        }

        this.spawnExplosionCell(tx, ty, step === bomb.range ? d.end : d.mid, bomb.ownerId);
      }
    }

    for (const other of this.state.bombs) {
      if (Math.floor(other.x) === cx && Math.floor(other.y) === cy) {
        chainBombs.push(other);
      }
    }

    for (const cb of chainBombs) {
      if (this.state.bombs.includes(cb)) {
        this.detonateBomb(cb);
      }
    }
  }

  private spawnExplosionCell(
    gx: number,
    gy: number,
    kind: ExplosionCell['kind'],
    ownerId: string
  ): void {
    const existing = this.state.explosions.find((e) => e.gx === gx && e.gy === gy);
    if (existing) {
      existing.timer = EXPLOSION_DURATION_SEC;
      existing.maxTimer = EXPLOSION_DURATION_SEC;
      if (kind === 'center') existing.kind = 'center';
      existing.ownerId = ownerId;
      return;
    }
    this.state.explosions.push({
      gx,
      gy,
      timer: EXPLOSION_DURATION_SEC,
      maxTimer: EXPLOSION_DURATION_SEC,
      kind,
      ownerId,
    });
  }

  private destroySoftBlock(gx: number, gy: number): void {
    this.state.grid[gy * GRID_W + gx] = TileType.Empty;
    this.state.destroyedAnims.push({
      gx,
      gy,
      timer: 0.35,
      maxTimer: 0.35,
    });

    const chance = MAPS[this.state.mapId].powerupChance;
    if (Math.random() < chance) {
      const roll = Math.random();
      let type: PowerUpType = 'bomb';
      if (roll < 0.30) type = 'bomb';
      else if (roll < 0.58) type = 'fire';
      else if (roll < 0.78) type = 'speed';
      else if (roll < 0.90) type = 'kick';
      else if (roll < 0.96) type = 'shield';
      else type = 'fullfire';

      this.state.powerups.push({
        id: this.nextEntityId++,
        gx,
        gy,
        type,
        spawnedAt: this.state.seq,
      });
    }
  }

  private updateExplosions(dt: number): void {
    for (let i = this.state.explosions.length - 1; i >= 0; i--) {
      const ex = this.state.explosions[i];
      ex.timer -= dt;

      if (ex.timer > ex.maxTimer * 0.18) {
        for (const p of this.state.players) {
          if (!p.alive || p.invulnTimer > 0) continue;
          const pgx = Math.floor(p.x);
          const pgy = Math.floor(p.y);
          if (pgx === ex.gx && pgy === ex.gy) {
            if (p.hasShield) {
              p.hasShield = false;
              p.invulnTimer = 1.25;
              this.pendingSfx.push('shield_break');
            } else {
              p.alive = false;
              p.deathTime = this.state.timeRemaining;
              if (ex.ownerId && ex.ownerId !== p.id) {
                const killer = this.state.players.find((k) => k.id === ex.ownerId);
                if (killer) killer.kills++;
              }
              this.pendingSfx.push(`die:${p.id}`);
            }
          }
        }
      }

      if (ex.timer <= 0) {
        this.state.explosions.splice(i, 1);
      }
    }
  }

  private updateSuddenDeath(dt: number): void {
    const urgency = this.state.timeRemaining <= 0 ? 0.18 : 0.38;
    this.suddenSpawnAccum += dt;

    while (
      this.suddenSpawnAccum >= urgency &&
      this.spiralIndex < SUDDEN_DEATH_SPIRAL.length
    ) {
      this.suddenSpawnAccum -= urgency;
      const cell = SUDDEN_DEATH_SPIRAL[this.spiralIndex++];
      this.state.fallingWarnings.push({
        gx: cell.gx,
        gy: cell.gy,
        timer: 0.85,
        maxTimer: 0.85,
      });
    }

    for (let i = this.state.fallingWarnings.length - 1; i >= 0; i--) {
      const w = this.state.fallingWarnings[i];
      w.timer -= dt;
      if (w.timer <= 0) {
        this.state.fallingWarnings.splice(i, 1);
        this.landSuddenBlock(w.gx, w.gy);
      }
    }
  }

  private landSuddenBlock(gx: number, gy: number): void {
    this.state.grid[gy * GRID_W + gx] = TileType.SuddenBlock;
    this.pendingSfx.push('block_fall');

    this.state.powerups = this.state.powerups.filter((pu) => !(pu.gx === gx && pu.gy === gy));
    for (let i = this.state.bombs.length - 1; i >= 0; i--) {
      const b = this.state.bombs[i];
      if (Math.floor(b.x) === gx && Math.floor(b.y) === gy) {
        const owner = this.state.players.find((p) => p.id === b.ownerId);
        if (owner) owner.activeBombs = Math.max(0, owner.activeBombs - 1);
        this.state.bombs.splice(i, 1);
      }
    }

    for (const p of this.state.players) {
      if (!p.alive) continue;
      if (Math.floor(p.x) === gx && Math.floor(p.y) === gy) {
        p.alive = false;
        p.hasShield = false;
        p.deathTime = this.state.timeRemaining;
        this.pendingSfx.push(`die:${p.id}`);
      }
    }
  }

  /**
   * Tactical AI for optional Lobby Bots using exact Grid Movement
   */
  private updateBotAI(bot: PlayerRuntime, dt: number): void {
    const danger = this.computeDangerMap();
    const bgx = bot.gx;
    const bgy = bot.gy;

    let mem = this.botThinkTimers.get(bot.id);
    if (!mem) {
      mem = { timer: 0, goalGX: bgx, goalGY: bgy };
      this.botThinkTimers.set(bot.id, mem);
    }
    mem.timer -= dt;

    const isAtTileCenter = bot.targetGX === bot.gx && bot.targetGY === bot.gy;
    const inDanger = danger.has(`${bgx},${bgy}`);
    let wantBomb = false;

    if (isAtTileCenter && (inDanger || mem.timer <= 0 || (bgx === mem.goalGX && bgy === mem.goalGY))) {
      mem.timer = inDanger ? 0.08 : 0.22;
      if (inDanger) {
        const safe = this.bfsFindTile(bgx, bgy, bot.id, (tx, ty) => !danger.has(`${tx},${ty}`), true);
        if (safe) {
          mem.goalGX = safe.nextGX;
          mem.goalGY = safe.nextGY;
        }
      } else {
        const puTarget = this.bfsFindTile(
          bgx,
          bgy,
          bot.id,
          (tx, ty) =>
            !danger.has(`${tx},${ty}`) &&
            this.state.powerups.some((pu) => pu.gx === tx && pu.gy === ty),
          false
        );

        if (puTarget && puTarget.dist <= 6) {
          mem.goalGX = puTarget.nextGX;
          mem.goalGY = puTarget.nextGY;
        } else {
          const nearEnemy = this.state.players.some(
            (other) =>
              other.id !== bot.id &&
              other.alive &&
              Math.abs(other.x - bot.x) + Math.abs(other.y - bot.y) <= 2.2
          );
          const adjSoft =
            this.isSoft(bgx + 1, bgy) ||
            this.isSoft(bgx - 1, bgy) ||
            this.isSoft(bgx, bgy + 1) ||
            this.isSoft(bgx, bgy - 1);

          if (
            (nearEnemy || adjSoft) &&
            bot.activeBombs < bot.maxBombs &&
            this.canBotEscapeBomb(bgx, bgy, bot)
          ) {
            wantBomb = true;
          } else {
            const hunt = this.bfsFindTile(
              bgx,
              bgy,
              bot.id,
              (tx, ty) => {
                if (danger.has(`${tx},${ty}`)) return false;
                return (
                  this.isSoft(tx + 1, ty) ||
                  this.isSoft(tx - 1, ty) ||
                  this.isSoft(tx, ty + 1) ||
                  this.isSoft(tx, ty - 1) ||
                  this.state.players.some(
                    (o) => o.id !== bot.id && o.alive && Math.floor(o.x) === tx && Math.floor(o.y) === ty
                  )
                );
              },
              false
            );
            if (hunt) {
              mem.goalGX = hunt.nextGX;
              mem.goalGY = hunt.nextGY;
            }
          }
        }
      }
    }

    const dir = isAtTileCenter ? deltaToDir(mem.goalGX - bgx, mem.goalGY - bgy) : null;
    this.applyInput(bot.id, {
      seq: this.state.seq,
      heldDir: null,
      secondaryDir: null,
      tapDir: dir,
      placeBomb: wantBomb,
    });
  }

  private isSoft(gx: number, gy: number): boolean {
    if (gx < 0 || gx >= GRID_W || gy < 0 || gy >= GRID_H) return false;
    return this.state.grid[gy * GRID_W + gx] === TileType.SoftBlock;
  }

  private computeDangerMap(): Set<string> {
    const danger = new Set<string>();
    for (const ex of this.state.explosions) {
      danger.add(`${ex.gx},${ex.gy}`);
    }
    for (const w of this.state.fallingWarnings) {
      danger.add(`${w.gx},${w.gy}`);
    }
    for (const b of this.state.bombs) {
      const cx = Math.floor(b.x);
      const cy = Math.floor(b.y);
      danger.add(`${cx},${cy}`);
      const dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dy] of dirs) {
        for (let s = 1; s <= b.range; s++) {
          const tx = cx + dx * s;
          const ty = cy + dy * s;
          if (tx < 0 || tx >= GRID_W || ty < 0 || ty >= GRID_H) break;
          const t = this.state.grid[ty * GRID_W + tx];
          if (t === TileType.HardWall || t === TileType.SuddenBlock) break;
          danger.add(`${tx},${ty}`);
          if (t === TileType.SoftBlock) break;
        }
      }
    }
    return danger;
  }

  private canBotEscapeBomb(bx: number, by: number, bot: PlayerRuntime): boolean {
    const danger = this.computeDangerMap();
    danger.add(`${bx},${by}`);
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      for (let s = 1; s <= bot.fireRange; s++) {
        const tx = bx + dx * s;
        const ty = by + dy * s;
        if (isTileSolid(this.state.grid, tx, ty)) break;
        danger.add(`${tx},${ty}`);
      }
    }
    const res = this.bfsFindTile(bx, by, bot.id, (tx, ty) => !danger.has(`${tx},${ty}`), true);
    return res !== null && res.dist <= 4;
  }

  private bfsFindTile(
    startX: number,
    startY: number,
    playerId: string,
    goalFn: (gx: number, gy: number) => boolean,
    allowDangerStep: boolean
  ): { nextGX: number; nextGY: number; dist: number } | null {
    const danger = allowDangerStep ? null : this.computeDangerMap();
    const visited = new Set<string>([`${startX},${startY}`]);
    const queue: Array<{ gx: number; gy: number; firstX: number; firstY: number; dist: number }> = [];

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    dirs.sort(() => Math.random() - 0.5);

    for (const [dx, dy] of dirs) {
      const nx = startX + dx;
      const ny = startY + dy;
      if (isCellBlockedForPlayer(this.state.grid, this.state.bombs, playerId, nx, ny)) continue;
      if (danger && danger.has(`${nx},${ny}`)) continue;
      visited.add(`${nx},${ny}`);
      queue.push({ gx: nx, gy: ny, firstX: nx, firstY: ny, dist: 1 });
    }

    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (goalFn(cur.gx, cur.gy)) {
        return { nextGX: cur.firstX, nextGY: cur.firstY, dist: cur.dist };
      }
      if (cur.dist >= 12) continue;
      for (const [dx, dy] of dirs) {
        const nx = cur.gx + dx;
        const ny = cur.gy + dy;
        const key = `${nx},${ny}`;
        if (visited.has(key)) continue;
        if (isCellBlockedForPlayer(this.state.grid, this.state.bombs, playerId, nx, ny)) continue;
        if (danger && danger.has(key)) continue;
        visited.add(key);
        queue.push({ gx: nx, gy: ny, firstX: cur.firstX, firstY: cur.firstY, dist: cur.dist + 1 });
      }
    }
    return null;
  }
}
