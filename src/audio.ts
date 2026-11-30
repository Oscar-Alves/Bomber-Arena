import { SoundEvent } from './types';

const SOUND_URLS = {
  audience: new URL('../sounds/Audience.wav', import.meta.url).href,
  block_fall: new URL('../sounds/Blocos_Caindo.wav', import.meta.url).href,
  bomb_bounce: new URL('../sounds/Bomb Bouncing on Blocks.wav', import.meta.url).href,
  explosion: new URL('../sounds/Bomb Explodes.wav', import.meta.url).href,
  player_die: new URL('../sounds/Die.wav', import.meta.url).href,
  enemy_die: new URL('../sounds/Enemy Dies.wav', import.meta.url).href,
  powerup: new URL('../sounds/Item Get.wav', import.meta.url).href,
  kick: new URL('../sounds/Kick.wav', import.meta.url).href,
  round_win: new URL('../sounds/Match End Jingle.wav', import.meta.url).href,
  match_start: new URL('../sounds/Match Start Jingle.wav', import.meta.url).href,
  place_bomb: new URL('../sounds/Place Bomb.wav', import.meta.url).href,
  sudden_death: new URL('../sounds/Timer.wav', import.meta.url).href,
} as const;

type LoadedSoundKey = keyof typeof SOUND_URLS;

const SOUND_VOLUMES: Record<LoadedSoundKey, number> = {
  place_bomb: 0.85,
  explosion: 0.78,
  powerup: 0.82,
  kick: 0.85,
  bomb_bounce: 0.85,
  player_die: 0.88,
  enemy_die: 0.82,
  sudden_death: 0.8,
  block_fall: 0.58,
  match_start: 0.76,
  round_win: 0.8,
  audience: 0.72,
};

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private rawBuffers = new Map<LoadedSoundKey, ArrayBuffer>();
  private decodedBuffers = new Map<LoadedSoundKey, AudioBuffer>();
  private activeBlockFallSrc: AudioBufferSourceNode | null = null;
  private lastBlockFallTime = 0;
  private preloadStarted = false;
  public muted = false;

  constructor() {
    this.preloadRawFiles();
  }

  private preloadRawFiles(): void {
    if (this.preloadStarted) return;
    this.preloadStarted = true;

    (Object.keys(SOUND_URLS) as LoadedSoundKey[]).forEach(async (key) => {
      try {
        const res = await fetch(SOUND_URLS[key]);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        this.rawBuffers.set(key, buf);
        if (this.ctx) {
          this.decodeSingle(key, buf);
        }
      } catch {
        // Ignore offline preload hiccup
      }
    });
  }

  private async decodeSingle(key: LoadedSoundKey, raw: ArrayBuffer): Promise<void> {
    if (!this.ctx || this.decodedBuffers.has(key)) return;
    try {
      // Slice copy because decodeAudioData detaches ArrayBuffer
      const audioBuf = await this.ctx.decodeAudioData(raw.slice(0));
      this.decodedBuffers.set(key, audioBuf);
    } catch {
      // Ignore decode error
    }
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        for (const [key, raw] of this.rawBuffers.entries()) {
          this.decodeSingle(key, raw);
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureCtx();
  }

  public play(event: SoundEvent, localPlayerId?: string): void {
    if (this.muted) return;

    // Resolve `die:<victimId>` into `player_die` (your character died) vs `enemy_die` (opponent died)
    let resolvedEvent: SoundEvent = event;
    if (event.startsWith('die:')) {
      const victimId = event.slice(4);
      resolvedEvent = localPlayerId && victimId === localPlayerId ? 'player_die' : 'enemy_die';
    }

    const ctx = this.ensureCtx();

    if (resolvedEvent === 'countdown_tick') {
      if (ctx) this.synthTone(ctx, 'sine', 540, 540, 0.08, 0.15);
      return;
    }

    if (resolvedEvent === 'shield_break') {
      if (ctx) this.synthTone(ctx, 'sawtooth', 620, 190, 0.22, 0.2);
      return;
    }

    const key = resolvedEvent as LoadedSoundKey;
    if (!(key in SOUND_URLS)) return;

    // Prevent `Blocos_Caindo.wav` (2.66s rumble) from stacking 10x and clipping audio during fast Sudden Death
    if (key === 'block_fall') {
      const nowMs = performance.now();
      if (nowMs - this.lastBlockFallTime < 420) {
        return;
      }
      this.lastBlockFallTime = nowMs;
      if (this.activeBlockFallSrc) {
        try {
          this.activeBlockFallSrc.stop();
        } catch {
          // noop
        }
        this.activeBlockFallSrc = null;
      }
    }

    const decoded = this.decodedBuffers.get(key);
    if (ctx && decoded) {
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      const gain = ctx.createGain();
      gain.gain.value = SOUND_VOLUMES[key] ?? 0.8;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      if (key === 'block_fall') {
        this.activeBlockFallSrc = src;
      }
      return;
    }

    // Fallback to HTMLAudioElement if WebAudio buffer is still decoding on very first frame
    const el = new Audio(SOUND_URLS[key]);
    el.volume = SOUND_VOLUMES[key] ?? 0.8;
    el.play().catch(() => {});
  }

  private synthTone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainVal: number
  ): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (startFreq !== endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}
