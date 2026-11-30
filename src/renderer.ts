import {
  CHARACTERS,
  CharacterDef,
  CharacterId,
  GameSnapshot,
  MapId,
  PlayerRuntime,
  PowerUpType,
  TileType,
} from './types';
import { GRID_H, GRID_W, MAPS } from './maps';

const TILE_PX = 56;
export const CANVAS_W = GRID_W * TILE_PX; // 840
export const CANVAS_H = GRID_H * TILE_PX; // 728

interface SmoothPos {
  x: number;
  y: number;
}

export class ArenaRenderer {
  private ctx: CanvasRenderingContext2D;
  private smoothPlayers = new Map<string, SmoothPos>();
  private shakeIntensity = 0;
  private animTime = 0;

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D não suportado');
    this.ctx = ctx;
  }

  public addShake(amount: number): void {
    this.shakeIntensity = Math.min(14, Math.max(this.shakeIntensity, amount));
  }

  public resetInterpolation(): void {
    this.smoothPlayers.clear();
  }

  public render(
    snapshot: GameSnapshot,
    localPlayerId: string,
    predictedLocalPos: { x: number; y: number; facing: PlayerRuntime['facing'] } | null,
    dt: number
  ): void {
    this.animTime += dt;
    const ctx = this.ctx;
    const theme = MAPS[snapshot.mapId];

    ctx.save();
    if (this.shakeIntensity > 0.1) {
      const sx = (Math.random() * 2 - 1) * this.shakeIntensity;
      const sy = (Math.random() * 2 - 1) * this.shakeIntensity;
      ctx.translate(sx, sy);
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 28);
    }

    // 1. Floor Checkerboard
    for (let gy = 0; gy < GRID_H; gy++) {
      for (let gx = 0; gx < GRID_W; gx++) {
        const px = gx * TILE_PX;
        const py = gy * TILE_PX;
        ctx.fillStyle = (gx + gy) % 2 === 0 ? theme.floorA : theme.floorB;
        ctx.fillRect(px, py, TILE_PX, TILE_PX);

        // Subtle floor grid accent
        ctx.strokeStyle = 'rgba(255,255,255,0.03)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, TILE_PX - 1, TILE_PX - 1);
      }
    }

    // 2. PowerUps on Floor
    for (const pu of snapshot.powerups) {
      this.drawPowerUp(ctx, pu.gx, pu.gy, pu.type);
    }

    // 3. Falling Block Warnings (Danger Shadow + Reticle on Floor)
    for (const w of snapshot.fallingWarnings) {
      const progress = 1 - Math.max(0, w.timer / w.maxTimer);
      const cx = (w.gx + 0.5) * TILE_PX;
      const cy = (w.gy + 0.5) * TILE_PX;

      // Pulsing danger tile highlight
      const pulse = 0.3 + 0.25 * Math.sin(this.animTime * 24);
      ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
      ctx.fillRect(w.gx * TILE_PX + 2, w.gy * TILE_PX + 2, TILE_PX - 4, TILE_PX - 4);

      // Growing dark shadow underneath
      ctx.fillStyle = `rgba(0, 0, 0, ${0.25 + progress * 0.5})`;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 4, 8 + progress * 18, 6 + progress * 13, 0, 0, Math.PI * 2);
      ctx.fill();

      // Target X reticle
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - 10);
      ctx.lineTo(cx + 10, cy + 10);
      ctx.moveTo(cx + 10, cy - 10);
      ctx.lineTo(cx - 10, cy + 10);
      ctx.stroke();
    }

    // 4. Destroyed Soft Block Disintegration Effect
    for (const da of snapshot.destroyedAnims) {
      const ratio = Math.max(0, da.timer / da.maxTimer);
      const px = da.gx * TILE_PX;
      const py = da.gy * TILE_PX;
      ctx.save();
      ctx.globalAlpha = ratio;
      ctx.fillStyle = '#fb923c';
      const shrink = (1 - ratio) * 14;
      ctx.fillRect(px + shrink, py + shrink, TILE_PX - shrink * 2, TILE_PX - shrink * 2);
      ctx.restore();
    }

    // 5. Explosions (Cross Plasma Flames)
    for (const ex of snapshot.explosions) {
      this.drawExplosion(ctx, ex.gx, ex.gy, ex.kind, ex.timer / ex.maxTimer);
    }

    // 6. Walls & Blocks + Bombs + Players sorted by row (Y-depth) for crisp 2.5D overlap!
    // First draw static grid blocks row by row, interleaving bombs & players
    const interpolatedPlayers = snapshot.players.map((p) => {
      let rx = p.x;
      let ry = p.y;
      let facing = p.facing;

      if (p.id === localPlayerId && p.alive) {
        if (predictedLocalPos) {
          rx = predictedLocalPos.x;
          ry = predictedLocalPos.y;
          facing = predictedLocalPos.facing;
        }
      } else {
        const prev = this.smoothPlayers.get(p.id);
        if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 2.2) {
          this.smoothPlayers.set(p.id, { x: p.x, y: p.y });
        } else {
          const factor = Math.min(1, dt * 24);
          prev.x = Math.abs(p.x - prev.x) < 0.015 ? p.x : prev.x + (p.x - prev.x) * factor;
          prev.y = Math.abs(p.y - prev.y) < 0.015 ? p.y : prev.y + (p.y - prev.y) * factor;
          rx = prev.x;
          ry = prev.y;
        }
      }
      return { player: p, rx, ry, facing };
    });

    for (let gy = 0; gy < GRID_H; gy++) {
      // Tiles in row gy
      for (let gx = 0; gx < GRID_W; gx++) {
        const tile = snapshot.grid[gy * GRID_W + gx];
        if (tile !== TileType.Empty) {
          const isBorder = gx === 0 || gx === GRID_W - 1 || gy === 0 || gy === GRID_H - 1;
          this.drawBlockTile(ctx, gx, gy, tile, isBorder, theme);
        }
      }

      // Bombs in row gy
      for (const b of snapshot.bombs) {
        if (Math.floor(b.y) === gy) {
          this.drawBomb(ctx, b.x, b.y, b.timer, b.maxTimer);
        }
      }

      // Alive Players whose feet are in row gy
      for (const item of interpolatedPlayers) {
        if (item.player.alive && Math.floor(item.ry) === gy) {
          this.drawPlayer(
            ctx,
            item.player,
            item.rx,
            item.ry,
            item.facing,
            item.player.id === localPlayerId
          );
        }
      }
    }

    // 7. Falling Blocks currently descending from the sky (final 0.32s of warning)
    for (const w of snapshot.fallingWarnings) {
      if (w.timer < 0.32) {
        const dropRatio = 1 - Math.max(0, w.timer / 0.32); // 0 at top, 1 at ground
        const skyOffsetPx = (1 - dropRatio * dropRatio) * 190;
        ctx.save();
        ctx.translate(0, -skyOffsetPx);
        this.drawBlockTile(ctx, w.gx, w.gy, TileType.SuddenBlock, false, theme);
        ctx.restore();
      }
    }

    // 8. Sudden Death Vignette Pulse
    if (snapshot.suddenDeathActive) {
      const pulse = 0.08 + 0.05 * Math.sin(this.animTime * 6);
      const grad = ctx.createRadialGradient(
        CANVAS_W / 2,
        CANVAS_H / 2,
        CANVAS_H * 0.28,
        CANVAS_W / 2,
        CANVAS_H / 2,
        CANVAS_W * 0.62
      );
      grad.addColorStop(0, 'rgba(239, 68, 68, 0)');
      grad.addColorStop(1, `rgba(220, 38, 38, ${pulse})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    }

    ctx.restore();
  }

  private drawBlockTile(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    tile: TileType,
    isBorder: boolean,
    theme: (typeof MAPS)[MapId]
  ): void {
    const px = gx * TILE_PX;
    const py = gy * TILE_PX;
    const bevelH = 9;

    // Ground cast shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(px + 2, py + TILE_PX - 4, TILE_PX - 2, 6);

    if (tile === TileType.HardWall) {
      const topCol = isBorder ? theme.borderWallTop : theme.hardWallTop;
      const sideCol = isBorder ? theme.borderWallSide : theme.hardWallSide;

      // Side face
      ctx.fillStyle = sideCol;
      ctx.fillRect(px, py + TILE_PX - bevelH, TILE_PX, bevelH);

      // Top face (raised slightly by 4px for 2.5D depth)
      ctx.fillStyle = topCol;
      ctx.fillRect(px, py - 4, TILE_PX, TILE_PX - bevelH + 4);

      // Metallic bevel trim & rivets
      ctx.strokeStyle = isBorder ? 'rgba(255,255,255,0.12)' : theme.hardWallTrim;
      ctx.lineWidth = isBorder ? 1 : 1.5;
      ctx.strokeRect(px + 3, py - 1, TILE_PX - 6, TILE_PX - bevelH - 2);

      if (!isBorder) {
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        const r = 2.5;
        ctx.fillRect(px + 6, py + 2, r, r);
        ctx.fillRect(px + TILE_PX - 9, py + 2, r, r);
        ctx.fillRect(px + 6, py + TILE_PX - bevelH - 7, r, r);
        ctx.fillRect(px + TILE_PX - 9, py + TILE_PX - bevelH - 7, r, r);
      }
    } else if (tile === TileType.SoftBlock) {
      // Side face
      ctx.fillStyle = theme.softBlockSide;
      ctx.fillRect(px + 2, py + TILE_PX - bevelH, TILE_PX - 4, bevelH);

      // Top face
      ctx.fillStyle = theme.softBlockTop;
      ctx.fillRect(px + 2, py - 2, TILE_PX - 4, TILE_PX - bevelH + 2);

      // Crate planks / brick pattern
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 3, py - 1, TILE_PX - 6, TILE_PX - bevelH);

      ctx.fillStyle = theme.softBlockDetail;
      ctx.fillRect(px + 8, py + 5, TILE_PX - 16, 4);
      ctx.fillRect(px + 8, py + 17, TILE_PX - 16, 4);
      ctx.fillRect(px + 8, py + 29, TILE_PX - 16, 4);
    } else if (tile === TileType.SuddenBlock) {
      // Heavy Sudden Death Anvil Block
      ctx.fillStyle = theme.suddenBlockSide;
      ctx.fillRect(px, py + TILE_PX - bevelH, TILE_PX, bevelH);

      ctx.fillStyle = theme.suddenBlockTop;
      ctx.fillRect(px, py - 5, TILE_PX, TILE_PX - bevelH + 5);

      // Hazard stripes / skull danger emblem
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 3, py - 2, TILE_PX - 6, TILE_PX - bevelH - 1);

      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(px + 15, py + 10);
      ctx.lineTo(px + TILE_PX - 15, py + TILE_PX - bevelH - 12);
      ctx.moveTo(px + TILE_PX - 15, py + 10);
      ctx.lineTo(px + 15, py + TILE_PX - bevelH - 12);
      ctx.stroke();
    }
  }

  private drawBomb(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    timer: number,
    maxTimer: number
  ): void {
    const cx = bx * TILE_PX;
    const cy = by * TILE_PX;
    const urgency = 1 - Math.max(0, timer / maxTimer);
    const pulseFreq = 6 + urgency * 18;
    const scale = 1 + Math.sin(this.animTime * pulseFreq) * (0.06 + urgency * 0.08);
    const radius = 19 * scale;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, radius * 0.9, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bomb spherical body
    const grad = ctx.createRadialGradient(cx - 6, cy - 8, 3, cx, cy, radius);
    if (urgency > 0.72 && Math.sin(this.animTime * 28) > 0) {
      grad.addColorStop(0, '#fca5a5');
      grad.addColorStop(0.5, '#ef4444');
      grad.addColorStop(1, '#7f1d1d');
    } else {
      grad.addColorStop(0, '#64748b');
      grad.addColorStop(0.45, '#1e293b');
      grad.addColorStop(1, '#020617');
    }

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy - 2, radius, 0, Math.PI * 2);
    ctx.fill();

    // Specular shine
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.ellipse(cx - 6, cy - 9, 5, 3, -0.5, 0, Math.PI * 2);
    ctx.fill();

    // Fuse cap & burning spark
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(cx - 4, cy - radius - 4, 8, 5);

    const sparkX = cx + 6;
    const sparkY = cy - radius - 8;
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius - 3);
    ctx.quadraticCurveTo(cx + 2, cy - radius - 9, sparkX, sparkY);
    ctx.stroke();

    // Flickering spark star
    const sparkR = 4 + Math.random() * 3;
    ctx.fillStyle = Math.random() > 0.4 ? '#fef08a' : '#f97316';
    ctx.beginPath();
    ctx.arc(sparkX, sparkY, sparkR, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawExplosion(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    kind: string,
    lifeRatio: number
  ): void {
    const cx = (gx + 0.5) * TILE_PX;
    const cy = (gy + 0.5) * TILE_PX;
    const scale = lifeRatio > 0.7 ? 1 : Math.max(0.25, lifeRatio / 0.7);

    ctx.save();
    ctx.globalAlpha = Math.min(1, lifeRatio * 1.6);

    const outerHalf = (TILE_PX * 0.44) * scale;
    const innerHalf = (TILE_PX * 0.25) * scale;

    const drawBeam = (halfThick: number, color: string) => {
      ctx.fillStyle = color;
      if (kind === 'center') {
        ctx.fillRect(cx - TILE_PX / 2, cy - halfThick, TILE_PX, halfThick * 2);
        ctx.fillRect(cx - halfThick, cy - TILE_PX / 2, halfThick * 2, TILE_PX);
        ctx.beginPath();
        ctx.arc(cx, cy, halfThick * 1.18, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'horiz') {
        ctx.fillRect(cx - TILE_PX / 2, cy - halfThick, TILE_PX, halfThick * 2);
      } else if (kind === 'vert') {
        ctx.fillRect(cx - halfThick, cy - TILE_PX / 2, halfThick * 2, TILE_PX);
      } else if (kind === 'end_up') {
        ctx.fillRect(cx - halfThick, cy, halfThick * 2, TILE_PX / 2);
        ctx.beginPath();
        ctx.arc(cx, cy, halfThick, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'end_down') {
        ctx.fillRect(cx - halfThick, cy - TILE_PX / 2, halfThick * 2, TILE_PX / 2);
        ctx.beginPath();
        ctx.arc(cx, cy, halfThick, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'end_left') {
        ctx.fillRect(cx, cy - halfThick, TILE_PX / 2, halfThick * 2);
        ctx.beginPath();
        ctx.arc(cx, cy, halfThick, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'end_right') {
        ctx.fillRect(cx - TILE_PX / 2, cy - halfThick, TILE_PX / 2, halfThick * 2);
        ctx.beginPath();
        ctx.arc(cx, cy, halfThick, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    drawBeam(outerHalf, '#f97316');
    drawBeam(innerHalf, '#fef08a');

    ctx.restore();
  }

  private drawPowerUp(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    type: PowerUpType
  ): void {
    const cx = (gx + 0.5) * TILE_PX;
    const bob = Math.sin(this.animTime * 5 + gx + gy) * 3;
    const cy = (gy + 0.5) * TILE_PX + bob;

    const palette: Record<PowerUpType, { bg: string; border: string; label: string; icon: string }> = {
      bomb: { bg: '#1e293b', border: '#38bdf8', label: '+BOMB', icon: '💣' },
      fire: { bg: '#7c2d12', border: '#fb923c', label: '+FOGO', icon: '🔥' },
      speed: { bg: '#064e3b', border: '#34d399', label: '+VEL', icon: '⚡' },
      kick: { bg: '#4c1d95', border: '#c084fc', label: 'CHUTE', icon: '👟' },
      fullfire: { bg: '#7f1d1d', border: '#fde047', label: 'MAX', icon: '☀️' },
      shield: { bg: '#1e3a8a', border: '#60a5fa', label: 'ESCUDO', icon: '🛡️' },
    };
    const cfg = palette[type];

    // Floor glow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(cx, (gy + 0.5) * TILE_PX + 16, 14, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rounded badge card
    const size = 36;
    const x0 = cx - size / 2;
    const y0 = cy - size / 2;

    ctx.fillStyle = cfg.bg;
    ctx.strokeStyle = cfg.border;
    ctx.lineWidth = 2.5;
    roundRect(ctx, x0, y0, size, size, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = '16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(cfg.icon, cx, cy - 3);

    ctx.font = 'bold 8px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(cfg.label, cx, cy + 12);
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: PlayerRuntime,
    rx: number,
    ry: number,
    facing: PlayerRuntime['facing'],
    isLocal: boolean
  ): void {
    // Blink during shield-break invulnerability
    if (p.invulnTimer > 0 && Math.floor(this.animTime * 18) % 2 === 0) {
      return;
    }

    const charDef = CHARACTERS.find((c) => c.id === p.characterId) || CHARACTERS[0];
    const cx = rx * TILE_PX;
    const cy = ry * TILE_PX;
    const moving = Math.hypot(p.vx, p.vy) > 0.1;
    const walkBounce = moving ? Math.abs(Math.sin(this.animTime * 14)) * 3.5 : 0;

    // Local player tactical ring on floor
    if (isLocal) {
      ctx.strokeStyle = charDef.glowColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 14, 19, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 14, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    drawBomberSprite(ctx, charDef, cx, cy - walkBounce, 1, facing, this.animTime, moving);

    // Shield bubble
    if (p.hasShield) {
      ctx.save();
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.85)';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy - 6, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Nameplate above head
    ctx.font = 'bold 11px "Inter", system-ui, sans-serif';
    ctx.textAlign = 'center';
    const tagW = Math.max(36, ctx.measureText(p.name).width + 12);
    const tagY = cy - 42;
    ctx.fillStyle = isLocal ? 'rgba(15, 23, 42, 0.88)' : 'rgba(15, 23, 42, 0.72)';
    roundRect(ctx, cx - tagW / 2, tagY - 9, tagW, 16, 5);
    ctx.fill();
    if (isLocal) {
      ctx.strokeStyle = charDef.glowColor;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.fillStyle = isLocal ? '#fde047' : '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.name, cx, tagY - 1);
  }
}

export function drawBomberSprite(
  ctx: CanvasRenderingContext2D,
  charDef: CharacterDef,
  cx: number,
  cy: number,
  scale: number,
  facing: 'down' | 'up' | 'left' | 'right',
  animTime: number,
  moving: boolean
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const footSwing = moving ? Math.sin(animTime * 16) * 4 : 0;

  // Feet
  ctx.fillStyle = charDef.accentColor;
  ctx.beginPath();
  ctx.ellipse(-7, 11 + footSwing * 0.5, 5.5, 4, 0, 0, Math.PI * 2);
  ctx.ellipse(7, 11 - footSwing * 0.5, 5.5, 4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Torso
  ctx.fillStyle = charDef.accentColor;
  roundRect(ctx, -10, -2, 20, 13, 6);
  ctx.fill();

  // Belt
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-10, 4, 20, 3);
  ctx.fillStyle = '#fde047';
  ctx.fillRect(-2.5, 3.5, 5, 4);

  // Hands
  ctx.fillStyle = charDef.bodyColor;
  ctx.beginPath();
  ctx.arc(-13, 3 - footSwing * 0.4, 4, 0, Math.PI * 2);
  ctx.arc(13, 3 + footSwing * 0.4, 4, 0, Math.PI * 2);
  ctx.fill();

  // Iconic Bomberman Helmet / Head
  ctx.fillStyle = charDef.bodyColor;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  roundRect(ctx, -15, -24, 30, 24, 11);
  ctx.fill();
  ctx.stroke();

  // Face Visor (unless facing up)
  if (facing !== 'up') {
    const faceOffsetX = facing === 'left' ? -4 : facing === 'right' ? 4 : 0;
    ctx.fillStyle = '#1e293b';
    roundRect(ctx, -10 + faceOffsetX, -18, 20, 12, 5);
    ctx.fill();

    // Expressive glowing eyes
    ctx.fillStyle = charDef.visorColor;
    if (charDef.accessory === 'visor') {
      // Cyber visor strip
      roundRect(ctx, -8 + faceOffsetX, -14, 16, 4.5, 2);
      ctx.fill();
    } else {
      ctx.fillRect(-6 + faceOffsetX, -15, 3.5, 6.5);
      ctx.fillRect(2.5 + faceOffsetX, -15, 3.5, 6.5);
    }
  }

  // Character-unique Headgear / Accessory
  switch (charDef.accessory) {
    case 'antenna': {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.lineTo(0, -31);
      ctx.stroke();
      ctx.fillStyle = charDef.accentColor;
      ctx.beginPath();
      ctx.arc(0, -32, 4.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ninja': {
      ctx.fillStyle = charDef.accentColor;
      ctx.fillRect(-15, -21, 30, 4.5);
      // Scarf tail
      ctx.beginPath();
      ctx.moveTo(14, -20);
      ctx.lineTo(22, -24 + Math.sin(animTime * 8) * 2);
      ctx.lineTo(20, -17);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'flame': {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(-6, -24);
      ctx.lineTo(0, -35);
      ctx.lineTo(6, -24);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'visor': {
      ctx.fillStyle = charDef.accentColor;
      ctx.beginPath();
      ctx.moveTo(-15, -18);
      ctx.lineTo(-19, -24);
      ctx.lineTo(-13, -22);
      ctx.moveTo(15, -18);
      ctx.lineTo(19, -24);
      ctx.lineTo(13, -22);
      ctx.fill();
      break;
    }
    case 'horns': {
      ctx.fillStyle = charDef.accentColor;
      ctx.beginPath();
      ctx.moveTo(-11, -23);
      ctx.lineTo(-15, -32);
      ctx.lineTo(-5, -24);
      ctx.moveTo(11, -23);
      ctx.lineTo(15, -32);
      ctx.lineTo(5, -24);
      ctx.fill();
      break;
    }
    case 'star': {
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, -29, 5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();
}

export function renderCharacterPortrait(canvas: HTMLCanvasElement, charId: CharacterId): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const def = CHARACTERS.find((c) => c.id === charId) || CHARACTERS[0];
  const grad = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.5);
  grad.addColorStop(0, `${def.glowColor}33`);
  grad.addColorStop(1, 'rgba(15,23,42,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  drawBomberSprite(ctx, def, w / 2, h * 0.64, 1.35, 'down', 0, false);
}

export function renderMapThumbnail(canvas: HTMLCanvasElement, mapId: MapId): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const theme = MAPS[mapId];
  const cw = canvas.width;
  const ch = canvas.height;
  const tw = cw / GRID_W;
  const th = ch / GRID_H;

  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const isBorder = gx === 0 || gx === GRID_W - 1 || gy === 0 || gy === GRID_H - 1;
      if (isBorder) {
        ctx.fillStyle = theme.borderWallTop;
      } else if (theme.fixedHardWalls(gx, gy) && !((gx === 1 || gx === 13) && (gy === 1 || gy === 11))) {
        ctx.fillStyle = theme.hardWallTop;
      } else {
        ctx.fillStyle = (gx + gy) % 2 === 0 ? theme.floorA : theme.floorB;
      }
      ctx.fillRect(gx * tw, gy * th, Math.ceil(tw), Math.ceil(th));
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
