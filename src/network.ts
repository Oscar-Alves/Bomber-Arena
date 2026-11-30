import Peer, { DataConnection } from 'peerjs';
import { NetMessage } from './types';

const PEER_PREFIX = 'bomberarena-p2p-v1-';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

interface PeerChannels {
  peerId: string;
  ctrl: DataConnection;
  fast: DataConnection | null;
  pingMs: number;
  lastSeen: number;
}

export interface NetworkCallbacks {
  onPeerConnected?: (peerId: string) => void;
  onPeerDisconnected?: (peerId: string) => void;
  onMessage: (fromPeerId: string, msg: NetMessage) => void;
  onStatusChange?: (status: string) => void;
  onError?: (errMessage: string) => void;
  onPingUpdate?: (peerId: string, pingMs: number) => void;
}

export class P2PNetwork {
  private peer: Peer | null = null;
  private isHostMode = false;
  private roomCode = '';
  private myId = '';
  private peers = new Map<string, PeerChannels>();
  private hostPeerId = '';
  private callbacks: NetworkCallbacks;
  private pingInterval: number | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  public get isHost(): boolean {
    return this.isHostMode;
  }

  public get code(): string {
    return this.roomCode;
  }

  public get localId(): string {
    return this.myId;
  }

  public async hostRoom(customCode?: string): Promise<string> {
    this.destroy();
    this.isHostMode = true;
    this.roomCode = customCode ? normalizeRoomCode(customCode) : generateRoomCode();
    const targetPeerId = `${PEER_PREFIX}${this.roomCode}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new Peer(targetPeerId, {
        debug: 1,
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', (id) => {
        settled = true;
        this.myId = id;
        this.callbacks.onStatusChange?.('Sala P2P ativa (WebRTC DataChannel)');
        this.startPingLoop();
        resolve(this.roomCode);
      });

      peer.on('connection', (conn) => {
        this.handleIncomingConnection(conn);
      });

      peer.on('error', (err: any) => {
        const errType = err?.type || '';
        if (!settled && errType === 'unavailable-id') {
          // Room code collision: retry automatically with a fresh code
          peer.destroy();
          this.hostRoom().then(resolve).catch(reject);
          return;
        }
        const msg = this.translatePeerError(err);
        this.callbacks.onError?.(msg);
        if (!settled) {
          settled = true;
          reject(new Error(msg));
        }
      });

      peer.on('disconnected', () => {
        if (this.peer && !this.peer.destroyed) {
          this.callbacks.onStatusChange?.('Reconectando sinalização...');
          this.peer.reconnect();
        }
      });
    });
  }

  public async joinRoom(rawCode: string): Promise<void> {
    this.destroy();
    this.isHostMode = false;
    this.roomCode = normalizeRoomCode(rawCode);
    if (!this.roomCode || this.roomCode.length < 3) {
      throw new Error('Digite um código de sala válido.');
    }

    this.hostPeerId = `${PEER_PREFIX}${this.roomCode}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.destroy();
          reject(new Error('Tempo esgotado ao conectar à sala. Verifique o código com o Host.'));
        }
      }, 12000);

      const peer = new Peer({
        debug: 1,
        config: { iceServers: ICE_SERVERS },
      });
      this.peer = peer;

      peer.on('open', (id) => {
        this.myId = id;
        this.callbacks.onStatusChange?.(`Conectando P2P à sala ${this.roomCode}...`);

        // 1. Reliable channel for lobby & critical state
        const ctrlConn = peer.connect(this.hostPeerId, {
          label: 'ctrl',
          reliable: true,
          serialization: 'json',
        });

        // 2. Unordered/Unreliable UDP-like WebRTC DataChannel for low-latency 60Hz inputs & snapshots
        const fastConn = peer.connect(this.hostPeerId, {
          label: 'fast',
          reliable: false,
          serialization: 'json',
        });

        const entry: PeerChannels = {
          peerId: this.hostPeerId,
          ctrl: ctrlConn,
          fast: null,
          pingMs: 0,
          lastSeen: performance.now(),
        };
        this.peers.set(this.hostPeerId, entry);

        ctrlConn.on('open', () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            this.callbacks.onStatusChange?.('Conectado via WebRTC P2P!');
            this.startPingLoop();
            this.callbacks.onPeerConnected?.(this.hostPeerId);
            resolve();
          }
        });

        ctrlConn.on('data', (data) => {
          this.onRawData(this.hostPeerId, data as NetMessage);
        });

        ctrlConn.on('close', () => {
          this.peers.delete(this.hostPeerId);
          this.callbacks.onPeerDisconnected?.(this.hostPeerId);
        });

        ctrlConn.on('error', (err) => {
          this.callbacks.onError?.(`Erro na conexão P2P: ${err?.message || err}`);
        });

        fastConn.on('open', () => {
          const existing = this.peers.get(this.hostPeerId);
          if (existing) {
            existing.fast = fastConn;
          }
        });

        fastConn.on('data', (data) => {
          this.onRawData(this.hostPeerId, data as NetMessage);
        });
      });

      peer.on('error', (err: any) => {
        window.clearTimeout(timeout);
        const msg = this.translatePeerError(err);
        if (!settled) {
          settled = true;
          this.destroy();
          reject(new Error(msg));
        } else {
          this.callbacks.onError?.(msg);
        }
      });
    });
  }

  private handleIncomingConnection(conn: DataConnection): void {
    const remoteId = conn.peer;
    if (conn.label === 'fast') {
      conn.on('open', () => {
        const existing = this.peers.get(remoteId);
        if (existing) {
          existing.fast = conn;
        }
      });
      conn.on('data', (data) => {
        this.onRawData(remoteId, data as NetMessage);
      });
      return;
    }

    // Default / 'ctrl' reliable connection
    conn.on('open', () => {
      const existing = this.peers.get(remoteId);
      const entry: PeerChannels = {
        peerId: remoteId,
        ctrl: conn,
        fast: existing?.fast || null,
        pingMs: 0,
        lastSeen: performance.now(),
      };
      this.peers.set(remoteId, entry);
      this.callbacks.onPeerConnected?.(remoteId);
    });

    conn.on('data', (data) => {
      this.onRawData(remoteId, data as NetMessage);
    });

    conn.on('close', () => {
      if (this.peers.has(remoteId)) {
        this.peers.delete(remoteId);
        this.callbacks.onPeerDisconnected?.(remoteId);
      }
    });

    conn.on('error', () => {
      if (this.peers.has(remoteId)) {
        this.peers.delete(remoteId);
        this.callbacks.onPeerDisconnected?.(remoteId);
      }
    });
  }

  private onRawData(fromPeerId: string, msg: NetMessage): void {
    if (!msg || typeof msg !== 'object') return;
    const entry = this.peers.get(fromPeerId);
    if (entry) {
      entry.lastSeen = performance.now();
    }

    if (msg.type === 'PING') {
      this.sendTo(
        fromPeerId,
        { type: 'PONG', t: msg.t, yourPing: entry?.pingMs || 0 },
        false
      );
      return;
    }

    if (msg.type === 'PONG') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.t));
      if (entry) {
        entry.pingMs = entry.pingMs === 0 ? rtt : Math.round(entry.pingMs * 0.65 + rtt * 0.35);
        this.callbacks.onPingUpdate?.(fromPeerId, entry.pingMs);
      }
      return;
    }

    this.callbacks.onMessage(fromPeerId, msg);
  }

  public sendTo(peerId: string, msg: NetMessage, preferFast = false): void {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    try {
      if (preferFast && entry.fast && entry.fast.open) {
        entry.fast.send(msg);
      } else if (entry.ctrl && entry.ctrl.open) {
        entry.ctrl.send(msg);
      }
    } catch {
      // Ignore transient WebRTC buffer spikes
    }
  }

  public sendToHost(msg: NetMessage, preferFast = false): void {
    if (this.isHostMode) return;
    this.sendTo(this.hostPeerId, msg, preferFast);
  }

  public broadcast(msg: NetMessage, preferFast = false): void {
    for (const peerId of this.peers.keys()) {
      this.sendTo(peerId, msg, preferFast);
    }
  }

  private startPingLoop(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
    }
    this.pingInterval = window.setInterval(() => {
      const now = performance.now();
      for (const peerId of this.peers.keys()) {
        this.sendTo(peerId, { type: 'PING', t: now }, true);
      }
    }, 1200);
  }

  private translatePeerError(err: any): string {
    const type = err?.type || '';
    if (type === 'peer-unavailable') {
      return `Sala "${this.roomCode}" não encontrada! Verifique se o Host está com o lobby aberto.`;
    }
    if (type === 'network' || type === 'server-error') {
      return 'Falha ao contatar servidor de sinalização WebRTC. Verifique sua internet.';
    }
    if (type === 'webrtc') {
      return 'Falha na negociação direta WebRTC (NAT/Firewall restrito).';
    }
    return err?.message || 'Erro desconhecido na rede P2P.';
  }

  public destroy(): void {
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    for (const entry of this.peers.values()) {
      try {
        entry.fast?.close();
        entry.ctrl?.close();
      } catch {
        // noop
      }
    }
    this.peers.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // noop
      }
      this.peer = null;
    }
  }
}
