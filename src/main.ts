import './style.css';
import {
  CardinalDir,
  CHARACTERS,
  CharacterId,
  ChatMessage,
  GameSnapshot,
  LobbyPlayer,
  LobbyState,
  MapId,
  MapVoteOption,
  NetMessage,
  PlayerInput,
  PlayerRuntime,
  RoomSettings,
  SoundEvent,
} from './types';
import { MAP_ORDER, MAPS } from './maps';
import { normalizeRoomCode, P2PNetwork } from './network';
import { HostSimulation, stepPlayerGridMovement } from './simulation';
import { ArcadeAudio } from './audio';
import { ArenaRenderer, renderCharacterPortrait, renderMapThumbnail } from './renderer';

// DOM Elements
const screenHome = document.getElementById('screen-home')!;
const screenLobby = document.getElementById('screen-lobby')!;
const screenGame = document.getElementById('screen-game')!;

const inputNickname = document.getElementById('input-nickname') as HTMLInputElement;
const homeCharGrid = document.getElementById('home-char-preview-grid')!;
const btnCreateRoom = document.getElementById('btn-create-room') as HTMLButtonElement;
const inputRoomCode = document.getElementById('input-room-code') as HTMLInputElement;
const btnJoinRoom = document.getElementById('btn-join-room') as HTMLButtonElement;
const homeStatusMsg = document.getElementById('home-status-msg')!;

const btnLeaveLobby = document.getElementById('btn-leave-lobby') as HTMLButtonElement;
const lobbyRoomCodeEl = document.getElementById('lobby-room-code')!;
const btnCopyCode = document.getElementById('btn-copy-code') as HTMLButtonElement;
const btnCopyLink = document.getElementById('btn-copy-link') as HTMLButtonElement;
const lobbyNetStatusEl = document.getElementById('lobby-net-status')!;
const btnToggleSoundLobby = document.getElementById('btn-toggle-sound-lobby') as HTMLButtonElement;

const lobbyPlayerCountEl = document.getElementById('lobby-player-count')!;
const hostBotControls = document.getElementById('host-bot-controls')!;
const btnAddBot = document.getElementById('btn-add-bot') as HTMLButtonElement;
const btnRemoveBot = document.getElementById('btn-remove-bot') as HTMLButtonElement;
const lobbyPlayerListEl = document.getElementById('lobby-player-list')!;

const lobbyChatLogEl = document.getElementById('lobby-chat-log')!;
const formLobbyChat = document.getElementById('form-lobby-chat') as HTMLFormElement;
const inputLobbyChat = document.getElementById('input-lobby-chat') as HTMLInputElement;

const lobbyCharGridEl = document.getElementById('lobby-char-grid')!;
const selectDuration = document.getElementById('select-duration') as HTMLSelectElement;
const selectTargetWins = document.getElementById('select-target-wins') as HTMLSelectElement;
const settingsHostTag = document.getElementById('settings-host-tag')!;

const lobbyMapGridEl = document.getElementById('lobby-map-grid')!;
const readyHintTextEl = document.getElementById('ready-hint-text')!;
const btnReadyToggle = document.getElementById('btn-ready-toggle') as HTMLButtonElement;

const lobbyCountdownBanner = document.getElementById('lobby-countdown-banner')!;
const lobbyCountdownNum = document.getElementById('lobby-countdown-num')!;

const hudLevelName = document.getElementById('hud-level-name')!;
const statBombs = document.getElementById('stat-bombs')!;
const statFire = document.getElementById('stat-fire')!;
const statSpeed = document.getElementById('stat-speed')!;
const statKick = document.getElementById('stat-kick')!;
const statShield = document.getElementById('stat-shield')!;
const hudClockBox = document.getElementById('hud-clock-box')!;
const hudClock = document.getElementById('hud-clock')!;
const hudSuddenLabel = document.getElementById('hud-sudden-label')!;
const hudScoreboard = document.getElementById('hud-scoreboard')!;
const btnToggleSoundGame = document.getElementById('btn-toggle-sound-game') as HTMLButtonElement;
const btnBackToLobbyTop = document.getElementById('btn-back-to-lobby-top') as HTMLButtonElement;

const gameCanvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const suddenDeathToast = document.getElementById('sudden-death-toast')!;
const roundEndOverlay = document.getElementById('round-end-overlay')!;
const roundEndBadge = document.getElementById('round-end-badge')!;
const roundEndTitle = document.getElementById('round-end-title')!;
const roundEndSubtitle = document.getElementById('round-end-subtitle')!;
const roundEndScores = document.getElementById('round-end-scores')!;
const btnReturnLobby = document.getElementById('btn-return-lobby') as HTMLButtonElement;
const globalToast = document.getElementById('global-toast')!;

// App State
const audio = new ArcadeAudio();
const renderer = new ArenaRenderer(gameCanvas);

let preferredChar: CharacterId =
  (localStorage.getItem('bomber_char') as CharacterId) || 'shiro';
if (!CHARACTERS.some((c) => c.id === preferredChar)) preferredChar = 'shiro';

inputNickname.value =
  localStorage.getItem('bomber_nick') || `Player${Math.floor(100 + Math.random() * 899)}`;

let net: P2PNetwork | null = null;
let myPlayerId = '';
let lobbyState: LobbyState | null = null;
let hostSim: HostSimulation | null = null;
let latestSnapshot: GameSnapshot | null = null;
let lastReceivedSnapshotSeq = 0;

// Client-Side Prediction & Grid Input State
let inputSeq = 0;
let predictedLocal: PlayerRuntime | null = null;
let predictedRound = -1;
let queuedBombPress = false;
let queuedTapDir: CardinalDir | null = null;
const heldInputsStack: Array<{ source: string; dir: CardinalDir }> = [];

// Host Timers
let hostTickTimer: number | null = null;
let countdownTimer: number | null = null;
let botCounter = 1;
let suddenBannerShownForRound = -1;

// ============================================================================
// UI INITIALIZATION
// ============================================================================

function showScreen(target: 'home' | 'lobby' | 'game'): void {
  screenHome.classList.toggle('active', target === 'home');
  screenLobby.classList.toggle('active', target === 'lobby');
  screenGame.classList.toggle('active', target === 'game');
}

let toastTimer: number | null = null;
function showToast(text: string): void {
  globalToast.textContent = text;
  globalToast.classList.remove('hidden');
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    globalToast.classList.add('hidden');
  }, 2800);
}

function setHomeStatus(text: string, isError = false): void {
  if (!text) {
    homeStatusMsg.classList.add('hidden');
    return;
  }
  homeStatusMsg.textContent = text;
  homeStatusMsg.classList.remove('hidden');
  homeStatusMsg.classList.toggle('error', isError);
}

function renderHomeCharacterPicker(): void {
  homeCharGrid.innerHTML = '';
  for (const ch of CHARACTERS) {
    const item = document.createElement('div');
    item.className = `mini-char-item ${ch.id === preferredChar ? 'selected' : ''}`;
    const cnv = document.createElement('canvas');
    cnv.width = 58;
    cnv.height = 58;
    renderCharacterPortrait(cnv, ch.id);
    const label = document.createElement('span');
    label.textContent = ch.name;
    item.append(cnv, label);
    item.addEventListener('click', () => {
      audio.unlock();
      preferredChar = ch.id;
      localStorage.setItem('bomber_char', preferredChar);
      renderHomeCharacterPicker();
    });
    homeCharGrid.appendChild(item);
  }
}

renderHomeCharacterPicker();

// Check URL query `?room=XXXXX` for 1-click invite link!
const urlParams = new URLSearchParams(window.location.search);
const roomParam = urlParams.get('room');
if (roomParam) {
  inputRoomCode.value = normalizeRoomCode(roomParam);
  setHomeStatus(`Convite detectado para a sala ${inputRoomCode.value}! Clique em Entrar.`);
}

// ============================================================================
// NETWORK & LOBBY ORCHESTRATION
// ============================================================================

function getCleanNickname(): string {
  const clean = inputNickname.value.trim().slice(0, 14) || 'Bomber';
  localStorage.setItem('bomber_nick', clean);
  return clean;
}

btnCreateRoom.addEventListener('click', async () => {
  audio.unlock();
  const nick = getCleanNickname();
  btnCreateRoom.disabled = true;
  btnJoinRoom.disabled = true;
  setHomeStatus('Inicializando sala WebRTC P2P...');

  try {
    setupNetworkInstance();
    const code = await net!.hostRoom();
    myPlayerId = net!.localId;

    lobbyState = {
      roomCode: code,
      phase: 'lobby',
      countdownSec: 3,
      selectedMapId: 'meadow',
      roundNumber: 1,
      players: [
        {
          id: myPlayerId,
          name: nick,
          characterId: preferredChar,
          mapVote: 'meadow',
          ready: false,
          isHost: true,
          isBot: false,
          ping: 0,
          wins: 0,
        },
      ],
      settings: {
        roundDurationSec: 120,
        suddenDeathStartSec: 45,
        targetWins: 3,
        levelProgression: true,
      },
    };

    lobbyChatLogEl.innerHTML = '';
    appendChatMessage({
      id: crypto.randomUUID(),
      senderName: 'SISTEMA',
      senderColor: '#fde047',
      text: `Sala P2P ${code} criada! Compartilhe o código ou link com seus amigos. A partida iniciará assim que todos marcarem PRONTO.`,
      system: true,
      timestamp: Date.now(),
    });

    enterLobbyScreen();
    startHostLoop();
  } catch (err: any) {
    setHomeStatus(err?.message || 'Erro ao criar sala P2P.', true);
  } finally {
    btnCreateRoom.disabled = false;
    btnJoinRoom.disabled = false;
  }
});

btnJoinRoom.addEventListener('click', async () => {
  audio.unlock();
  const nick = getCleanNickname();
  const code = normalizeRoomCode(inputRoomCode.value);
  if (!code) {
    setHomeStatus('Digite o código de 5 letras da sala do seu amigo.', true);
    return;
  }

  btnCreateRoom.disabled = true;
  btnJoinRoom.disabled = true;
  setHomeStatus(`Conectando via P2P diretamente à sala ${code}...`);

  try {
    setupNetworkInstance();
    await net!.joinRoom(code);
    myPlayerId = net!.localId;
    lobbyChatLogEl.innerHTML = '';
    net!.sendToHost({
      type: 'JOIN_REQ',
      name: nick,
      preferredChar,
    });
  } catch (err: any) {
    setHomeStatus(err?.message || 'Não foi possível entrar na sala.', true);
  } finally {
    btnCreateRoom.disabled = false;
    btnJoinRoom.disabled = false;
  }
});

inputRoomCode.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') btnJoinRoom.click();
});

function setupNetworkInstance(): void {
  cleanupSession();
  net = new P2PNetwork({
    onStatusChange: (st) => {
      lobbyNetStatusEl.textContent = st;
    },
    onError: (errMsg) => {
      showToast(errMsg);
      setHomeStatus(errMsg, true);
    },
    onPeerConnected: (peerId) => {
      if (net?.isHost) {
        // Wait for JOIN_REQ from client
      } else {
        lobbyNetStatusEl.textContent = `P2P Conectado (${peerId.slice(-5)})`;
      }
    },
    onPeerDisconnected: (peerId) => {
      if (!net) return;
      if (net.isHost && lobbyState) {
        const idx = lobbyState.players.findIndex((p) => p.id === peerId);
        if (idx !== -1) {
          const departed = lobbyState.players[idx];
          lobbyState.players.splice(idx, 1);
          hostSim?.removePlayer(peerId);
          cancelHostCountdownIfNeeded();
          broadcastSystemChat(`${departed.name} desconectou da sala.`);
          syncLobbyToAll();
        }
      } else if (!net.isHost) {
        showToast('O Host encerrou a sala P2P.');
        cleanupSession();
        showScreen('home');
      }
    },
    onPingUpdate: (peerId, pingMs) => {
      if (net?.isHost && lobbyState) {
        const p = lobbyState.players.find((pl) => pl.id === peerId);
        if (p) {
          p.ping = pingMs;
          if (lobbyState.phase === 'lobby' || lobbyState.phase === 'countdown') {
            syncLobbyToAll();
          }
        }
      } else if (!net?.isHost && lobbyState) {
        const me = lobbyState.players.find((pl) => pl.id === myPlayerId);
        if (me) me.ping = pingMs;
        lobbyNetStatusEl.textContent = `WebRTC P2P • Ping: ${pingMs} ms`;
      }
    },
    onMessage: (fromPeerId, msg) => {
      handleNetMessage(fromPeerId, msg);
    },
  });
}

function handleNetMessage(fromPeerId: string, msg: NetMessage): void {
  if (!net) return;

  // ==================== HOST HANDLERS ====================
  if (net.isHost && lobbyState) {
    switch (msg.type) {
      case 'JOIN_REQ': {
        if (lobbyState.players.length >= 6) {
          net.sendTo(fromPeerId, { type: 'JOIN_REJECT', reason: 'A sala está cheia (máximo 6 jogadores).' });
          return;
        }

        // Pick unused character if preferred is available, else fallback
        const usedChars = new Set(lobbyState.players.map((p) => p.characterId));
        let assignedChar: CharacterId = msg.preferredChar || 'shiro';
        if (usedChars.has(assignedChar)) {
          const free = CHARACTERS.find((c) => !usedChars.has(c.id));
          if (free) assignedChar = free.id;
        }

        const newPlayer: LobbyPlayer = {
          id: fromPeerId,
          name: (msg.name || 'Amigo').slice(0, 14),
          characterId: assignedChar,
          mapVote: 'meadow',
          ready: false,
          isHost: false,
          isBot: false,
          ping: 15,
          wins: 0,
        };

        // Prevent duplicates
        lobbyState.players = lobbyState.players.filter((p) => p.id !== fromPeerId);
        lobbyState.players.push(newPlayer);

        // If lobby was in countdown, pause countdown so new friend can pick character & vote!
        if (lobbyState.phase === 'countdown') {
          cancelHostCountdownIfNeeded();
        }

        net.sendTo(fromPeerId, {
          type: 'WELCOME',
          playerId: fromPeerId,
          lobby: lobbyState,
          snapshot: hostSim ? hostSim.state : null,
        });

        broadcastSystemChat(`${newPlayer.name} entrou na sala!`);
        syncLobbyToAll();
        break;
      }

      case 'PLAYER_UPDATE': {
        if (lobbyState.phase !== 'lobby' && lobbyState.phase !== 'countdown') return;
        const p = lobbyState.players.find((pl) => pl.id === fromPeerId);
        if (!p) return;

        if (msg.characterId && CHARACTERS.some((c) => c.id === msg.characterId)) {
          p.characterId = msg.characterId;
        }
        if (msg.mapVote) {
          p.mapVote = msg.mapVote;
        }
        if (typeof msg.ready === 'boolean') {
          p.ready = msg.ready;
        }
        if (msg.name) {
          p.name = msg.name.slice(0, 14);
        }

        evaluateReadyGateOnHost();
        syncLobbyToAll();
        break;
      }

      case 'CHAT_REQ': {
        const p = lobbyState.players.find((pl) => pl.id === fromPeerId);
        if (!p) return;
        const text = msg.text.trim().slice(0, 140);
        if (!text) return;
        const charDef = CHARACTERS.find((c) => c.id === p.characterId) || CHARACTERS[0];
        const chatMsg: ChatMessage = {
          id: crypto.randomUUID(),
          senderName: p.name,
          senderColor: charDef.glowColor,
          text,
          timestamp: Date.now(),
        };
        appendChatMessage(chatMsg);
        net.broadcast({ type: 'CHAT', message: chatMsg });
        break;
      }

      case 'INPUT': {
        hostSim?.applyInput(fromPeerId, msg.input);
        break;
      }
    }
    return;
  }

  // ==================== CLIENT HANDLERS ====================
  switch (msg.type) {
    case 'JOIN_REJECT': {
      setHomeStatus(msg.reason, true);
      showToast(msg.reason);
      cleanupSession();
      showScreen('home');
      break;
    }

    case 'WELCOME': {
      myPlayerId = msg.playerId;
      lobbyState = msg.lobby;
      latestSnapshot = msg.snapshot;
      lastReceivedSnapshotSeq = msg.snapshot?.seq || 0;
      if (lobbyState.phase === 'playing' || lobbyState.phase === 'round_end' || lobbyState.phase === 'series_end') {
        enterGameScreen();
      } else {
        enterLobbyScreen();
      }
      break;
    }

    case 'LOBBY_SYNC': {
      const prevPhase = lobbyState?.phase;
      const prevCountdown = lobbyState?.countdownSec;
      lobbyState = msg.lobby;

      if (lobbyState.phase === 'countdown' && lobbyState.countdownSec !== prevCountdown) {
        audio.play('countdown_tick');
      }

      if (
        (lobbyState.phase === 'lobby' || lobbyState.phase === 'countdown') &&
        prevPhase !== 'lobby' &&
        prevPhase !== 'countdown'
      ) {
        enterLobbyScreen();
      } else if (lobbyState.phase === 'lobby' || lobbyState.phase === 'countdown') {
        renderLobbyUI();
      } else if (lobbyState.phase === 'playing' && prevPhase !== 'playing') {
        audio.play('match_start');
        enterGameScreen();
      }
      break;
    }

    case 'CHAT': {
      appendChatMessage(msg.message);
      break;
    }

    case 'SNAPSHOT': {
      // Discard out-of-order stale UDP-style packets, except always accept round transitions
      if (
        msg.snapshot.seq < lastReceivedSnapshotSeq &&
        msg.snapshot.roundNumber === latestSnapshot?.roundNumber &&
        msg.snapshot.roundWinnerId === null
      ) {
        return;
      }
      lastReceivedSnapshotSeq = msg.snapshot.seq;
      latestSnapshot = msg.snapshot;

      // Play SFX triggered on Host (resolving player_die vs enemy_die for this client)
      for (const sfx of msg.sfx) {
        audio.play(sfx, myPlayerId);
        if (sfx === 'explosion') renderer.addShake(6.5);
        if (sfx === 'block_fall') renderer.addShake(3.2);
        if (sfx === 'sudden_death') renderer.addShake(8);
      }

      reconcileLocalPrediction(msg.snapshot);
      if (!screenGame.classList.contains('active')) {
        enterGameScreen();
      }
      updateGameHUD(msg.snapshot);
      break;
    }
  }
}

// ============================================================================
// LOBBY UI & VOTING / READY LOGIC
// ============================================================================

function enterLobbyScreen(): void {
  hostSim = null;
  latestSnapshot = null;
  predictedLocal = null;
  renderer.resetInterpolation();
  roundEndOverlay.classList.add('hidden');
  showScreen('lobby');
  renderLobbyUI();
}

function syncLobbyToAll(): void {
  if (!net?.isHost || !lobbyState) return;
  net.broadcast({ type: 'LOBBY_SYNC', lobby: lobbyState });
  renderLobbyUI();
}

function broadcastSystemChat(text: string): void {
  const msg: ChatMessage = {
    id: crypto.randomUUID(),
    senderName: 'ARENA',
    senderColor: '#fde047',
    text,
    system: true,
    timestamp: Date.now(),
  };
  appendChatMessage(msg);
  net?.broadcast({ type: 'CHAT', message: msg });
}

function appendChatMessage(msg: ChatMessage): void {
  const div = document.createElement('div');
  div.className = `chat-entry ${msg.system ? 'system' : ''}`;
  if (msg.system) {
    div.textContent = `★ ${msg.text}`;
  } else {
    const strong = document.createElement('strong');
    strong.style.color = msg.senderColor;
    strong.textContent = `${msg.senderName}: `;
    div.appendChild(strong);
    div.appendChild(document.createTextNode(msg.text));
  }
  lobbyChatLogEl.appendChild(div);
  lobbyChatLogEl.scrollTop = lobbyChatLogEl.scrollHeight;
}

function renderLobbyUI(): void {
  if (!lobbyState) return;

  lobbyRoomCodeEl.textContent = lobbyState.roomCode;
  lobbyPlayerCountEl.textContent = String(lobbyState.players.length);

  const isHost = Boolean(net?.isHost);
  hostBotControls.classList.toggle('hidden', !isHost);
  selectDuration.disabled = !isHost;
  selectTargetWins.disabled = !isHost;
  settingsHostTag.textContent = isHost ? '(Você é o Host)' : '(Definido pelo Host)';

  selectDuration.value = String(lobbyState.settings.roundDurationSec);
  selectTargetWins.value = String(lobbyState.settings.targetWins);

  const me = lobbyState.players.find((p) => p.id === myPlayerId);

  // 1. Player List
  lobbyPlayerListEl.innerHTML = '';
  for (const p of lobbyState.players) {
    const row = document.createElement('div');
    row.className = `player-row ${p.ready ? 'is-ready' : ''}`;

    const left = document.createElement('div');
    left.className = 'player-row-left';

    const avCanvas = document.createElement('canvas');
    avCanvas.width = 40;
    avCanvas.height = 40;
    avCanvas.className = 'player-avatar-dot';
    renderCharacterPortrait(avCanvas, p.characterId);

    const meta = document.createElement('div');
    meta.className = 'player-meta';

    const nameLine = document.createElement('div');
    nameLine.className = 'player-name-line';
    nameLine.textContent = p.name + (p.id === myPlayerId ? ' (Você)' : '');

    if (p.isHost) {
      const b = document.createElement('span');
      b.className = 'badge-role';
      b.textContent = 'HOST';
      nameLine.appendChild(b);
    } else if (p.isBot) {
      const b = document.createElement('span');
      b.className = 'badge-role bot';
      b.textContent = 'BOT';
      nameLine.appendChild(b);
    }

    const voteLabel =
      p.mapVote === 'random' ? '🎲 Aleatório' : MAPS[p.mapVote]?.name || 'Pradaria';
    const sub = document.createElement('div');
    sub.className = 'player-subline';
    const pingText = p.isBot ? 'IA Local' : p.isHost ? '0 ms (Host)' : `${p.ping || 12} ms`;
    sub.innerHTML = `<span class="ping-pill">⚡ ${pingText}</span> • <span>🗳️ ${voteLabel}</span> • <span>🏆 ${p.wins}</span>`;

    meta.append(nameLine, sub);
    left.append(avCanvas, meta);

    const readyBadge = document.createElement('span');
    readyBadge.className = `ready-pill ${p.ready ? 'on' : ''}`;
    readyBadge.textContent = p.ready ? 'PRONTO ✓' : 'AGUARDANDO';

    row.append(left, readyBadge);
    lobbyPlayerListEl.appendChild(row);
  }

  // 2. Character Selection Cards
  lobbyCharGridEl.innerHTML = '';
  for (const ch of CHARACTERS) {
    const card = document.createElement('div');
    const selected = me?.characterId === ch.id;
    card.className = `char-card ${selected ? 'selected' : ''}`;

    const cnv = document.createElement('canvas');
    cnv.width = 74;
    cnv.height = 74;
    renderCharacterPortrait(cnv, ch.id);

    const nm = document.createElement('div');
    nm.className = 'char-card-name';
    nm.textContent = ch.name;

    const tt = document.createElement('div');
    tt.className = 'char-card-title';
    tt.textContent = ch.title;

    card.append(cnv, nm, tt);
    card.addEventListener('click', () => {
      audio.unlock();
      preferredChar = ch.id;
      localStorage.setItem('bomber_char', ch.id);
      updateMyLobbyChoice({ characterId: ch.id });
    });
    lobbyCharGridEl.appendChild(card);
  }

  // 3. Map Voting Cards
  const voteCounts: Record<MapVoteOption, number> = {
    meadow: 0,
    magma: 0,
    glacier: 0,
    cyber: 0,
    random: 0,
  };
  for (const p of lobbyState.players) {
    if (!p.isBot) {
      voteCounts[p.mapVote] = (voteCounts[p.mapVote] || 0) + 1;
    }
  }

  lobbyMapGridEl.innerHTML = '';
  for (const mapId of MAP_ORDER) {
    const theme = MAPS[mapId];
    const card = document.createElement('div');
    card.className = `map-card ${me?.mapVote === mapId ? 'voted' : ''}`;

    const thumb = document.createElement('canvas');
    thumb.width = 75;
    thumb.height = 65;
    thumb.className = 'map-thumb';
    renderMapThumbnail(thumb, mapId);

    const info = document.createElement('div');
    info.className = 'map-info';
    info.innerHTML = `
      <div class="map-title-row">
        <span class="map-level-tag">${theme.levelBadge}</span>
        <span class="map-name">${theme.name}</span>
      </div>
      <div class="map-desc">${theme.description}</div>
    `;

    const badge = document.createElement('div');
    badge.className = 'vote-count-badge';
    badge.textContent = `${voteCounts[mapId]} voto${voteCounts[mapId] === 1 ? '' : 's'}`;

    card.append(thumb, info, badge);
    card.addEventListener('click', () => {
      audio.unlock();
      updateMyLobbyChoice({ mapVote: mapId });
    });
    lobbyMapGridEl.appendChild(card);
  }

  // Random Map Vote Option
  const rndCard = document.createElement('div');
  rndCard.className = `map-card ${me?.mapVote === 'random' ? 'voted' : ''}`;
  rndCard.innerHTML = `
    <div class="map-thumb">🎲</div>
    <div class="map-info">
      <div class="map-title-row">
        <span class="map-level-tag">SORTEIO</span>
        <span class="map-name">Mapa Aleatório</span>
      </div>
      <div class="map-desc">Deixa o destino escolher qualquer um dos 4 níveis!</div>
    </div>
    <div class="vote-count-badge">${voteCounts.random} voto${voteCounts.random === 1 ? '' : 's'}</div>
  `;
  rndCard.addEventListener('click', () => {
    audio.unlock();
    updateMyLobbyChoice({ mapVote: 'random' });
  });
  lobbyMapGridEl.appendChild(rndCard);

  // 4. Ready Button & Hint
  const readyCount = lobbyState.players.filter((p) => p.ready).length;
  const totalCount = lobbyState.players.length;

  if (totalCount < 2) {
    readyHintTextEl.textContent = isHost
      ? 'Convide pelo menos 1 amigo com o código acima (ou clique em "+ Bot" para testar agora)!'
      : 'Aguardando mais jogadores na sala...';
  } else {
    readyHintTextEl.textContent = `Jogadores Prontos: ${readyCount}/${totalCount} — A partida inicia quando TODOS derem PRONTO!`;
  }

  if (me?.ready) {
    btnReadyToggle.classList.add('active');
    btnReadyToggle.textContent = '✓ ESTOU PRONTO! (CLIQUE P/ CANCELAR)';
  } else {
    btnReadyToggle.classList.remove('active');
    btnReadyToggle.textContent = '✋ MARCAR PRONTO (READY)';
  }

  // Countdown Banner
  if (lobbyState.phase === 'countdown') {
    lobbyCountdownBanner.classList.remove('hidden');
    lobbyCountdownNum.textContent = String(lobbyState.countdownSec);
  } else {
    lobbyCountdownBanner.classList.add('hidden');
  }
}

function updateMyLobbyChoice(patch: {
  characterId?: CharacterId;
  mapVote?: MapVoteOption;
  ready?: boolean;
}): void {
  if (!lobbyState || !net) return;
  if (net.isHost) {
    const me = lobbyState.players.find((p) => p.id === myPlayerId);
    if (!me) return;
    if (patch.characterId) me.characterId = patch.characterId;
    if (patch.mapVote) me.mapVote = patch.mapVote;
    if (typeof patch.ready === 'boolean') me.ready = patch.ready;
    evaluateReadyGateOnHost();
    syncLobbyToAll();
  } else {
    net.sendToHost({ type: 'PLAYER_UPDATE', ...patch });
  }
}

btnReadyToggle.addEventListener('click', () => {
  audio.unlock();
  if (!lobbyState) return;
  const me = lobbyState.players.find((p) => p.id === myPlayerId);
  if (!me) return;
  updateMyLobbyChoice({ ready: !me.ready });
});

selectDuration.addEventListener('change', () => {
  if (!net?.isHost || !lobbyState) return;
  const dur = Number(selectDuration.value) || 120;
  lobbyState.settings.roundDurationSec = dur;
  lobbyState.settings.suddenDeathStartSec = dur <= 90 ? 40 : dur <= 120 ? 45 : 55;
  syncLobbyToAll();
});

selectTargetWins.addEventListener('change', () => {
  if (!net?.isHost || !lobbyState) return;
  const wins = Number(selectTargetWins.value) || 3;
  lobbyState.settings.targetWins = wins;
  lobbyState.settings.levelProgression = wins > 1;
  syncLobbyToAll();
});

btnAddBot.addEventListener('click', () => {
  if (!net?.isHost || !lobbyState) return;
  if (lobbyState.players.length >= 6) {
    showToast('Limite máximo de 6 participantes atingido.');
    return;
  }
  const used = new Set(lobbyState.players.map((p) => p.characterId));
  const freeChar = CHARACTERS.find((c) => !used.has(c.id))?.id || CHARACTERS[botCounter % CHARACTERS.length].id;
  lobbyState.players.push({
    id: `bot-${Date.now()}-${botCounter}`,
    name: `Bot ${CHARACTERS.find((c) => c.id === freeChar)?.name || botCounter}`,
    characterId: freeChar,
    mapVote: 'random',
    ready: true,
    isHost: false,
    isBot: true,
    ping: 0,
    wins: 0,
  });
  botCounter++;
  evaluateReadyGateOnHost();
  syncLobbyToAll();
});

btnRemoveBot.addEventListener('click', () => {
  if (!net?.isHost || !lobbyState) return;
  for (let i = lobbyState.players.length - 1; i >= 0; i--) {
    if (lobbyState.players[i].isBot) {
      lobbyState.players.splice(i, 1);
      cancelHostCountdownIfNeeded();
      syncLobbyToAll();
      return;
    }
  }
});

btnCopyCode.addEventListener('click', () => {
  if (!lobbyState) return;
  navigator.clipboard.writeText(lobbyState.roomCode).then(() => {
    showToast(`Código ${lobbyState!.roomCode} copiado!`);
  });
});

btnCopyLink.addEventListener('click', () => {
  if (!lobbyState) return;
  const url = `${window.location.origin}${window.location.pathname}?room=${lobbyState.roomCode}`;
  navigator.clipboard.writeText(url).then(() => {
    showToast('Link direto de convite copiado!');
  });
});

btnLeaveLobby.addEventListener('click', () => {
  cleanupSession();
  showScreen('home');
});

formLobbyChat.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!lobbyState || !net) return;
  const text = inputLobbyChat.value.trim();
  if (!text) return;
  inputLobbyChat.value = '';

  if (net.isHost) {
    const me = lobbyState.players.find((p) => p.id === myPlayerId);
    const charDef = CHARACTERS.find((c) => c.id === me?.characterId) || CHARACTERS[0];
    const chatMsg: ChatMessage = {
      id: crypto.randomUUID(),
      senderName: me?.name || 'Host',
      senderColor: charDef.glowColor,
      text,
      timestamp: Date.now(),
    };
    appendChatMessage(chatMsg);
    net.broadcast({ type: 'CHAT', message: chatMsg });
  } else {
    net.sendToHost({ type: 'CHAT_REQ', text });
  }
});

// ============================================================================
// HOST READY GATE, VOTE TALLY & AUTHORITATIVE MATCH LOOP
// ============================================================================

function evaluateReadyGateOnHost(): void {
  if (!net?.isHost || !lobbyState) return;

  const enoughPlayers = lobbyState.players.length >= 2;
  const everyoneReady = lobbyState.players.every((p) => p.ready);

  if (enoughPlayers && everyoneReady && lobbyState.phase === 'lobby') {
    // Tally map votes!
    const winnerMap = tallyMapVotes(lobbyState.players);
    lobbyState.selectedMapId = winnerMap;
    lobbyState.phase = 'countdown';
    lobbyState.countdownSec = 3;
    audio.play('countdown_tick');

    broadcastSystemChat(
      `Votação encerrada! Mapa escolhido: ${MAPS[winnerMap].levelBadge} - ${MAPS[winnerMap].name}!`
    );

    if (countdownTimer) window.clearInterval(countdownTimer);
    countdownTimer = window.setInterval(() => {
      if (!lobbyState || lobbyState.phase !== 'countdown') {
        if (countdownTimer) window.clearInterval(countdownTimer);
        return;
      }
      lobbyState.countdownSec -= 1;
      if (lobbyState.countdownSec > 0) {
        audio.play('countdown_tick');
        syncLobbyToAll();
      } else {
        if (countdownTimer) window.clearInterval(countdownTimer);
        countdownTimer = null;
        startMatchOnHost(lobbyState.selectedMapId, 1, true);
      }
    }, 1000);
  } else if ((!enoughPlayers || !everyoneReady) && lobbyState.phase === 'countdown') {
    cancelHostCountdownIfNeeded();
  }
}

function cancelHostCountdownIfNeeded(): void {
  if (countdownTimer) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (lobbyState && lobbyState.phase === 'countdown') {
    lobbyState.phase = 'lobby';
    lobbyState.countdownSec = 3;
  }
}

function tallyMapVotes(players: LobbyPlayer[]): MapId {
  const counts = new Map<MapVoteOption, number>();
  for (const p of players) {
    if (p.isBot) continue;
    counts.set(p.mapVote, (counts.get(p.mapVote) || 0) + 1);
  }
  if (counts.size === 0) {
    return MAP_ORDER[Math.floor(Math.random() * MAP_ORDER.length)];
  }
  let maxVotes = 0;
  for (const v of counts.values()) {
    if (v > maxVotes) maxVotes = v;
  }
  const topOptions: MapVoteOption[] = [];
  for (const [opt, v] of counts.entries()) {
    if (v === maxVotes) topOptions.push(opt);
  }
  const picked = topOptions[Math.floor(Math.random() * topOptions.length)];
  if (picked === 'random') {
    return MAP_ORDER[Math.floor(Math.random() * MAP_ORDER.length)];
  }
  return picked;
}

function startMatchOnHost(mapId: MapId, roundNumber: number, resetSeriesWins: boolean): void {
  if (!net?.isHost || !lobbyState) return;
  if (resetSeriesWins) {
    for (const p of lobbyState.players) p.wins = 0;
  }

  lobbyState.selectedMapId = mapId;
  lobbyState.roundNumber = roundNumber;
  lobbyState.phase = 'playing';

  hostSim = new HostSimulation(mapId, roundNumber, lobbyState.players, lobbyState.settings);
  latestSnapshot = hostSim.state;
  audio.play('match_start');

  syncLobbyToAll();
  enterGameScreen();
}

function startHostLoop(): void {
  if (hostTickTimer !== null) window.clearInterval(hostTickTimer);
  let lastTick = performance.now();
  let snapshotBroadcastAccum = 0;

  // Uses setInterval so Host simulation NEVER freezes even if Host switches browser tab!
  hostTickTimer = window.setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTick) / 1000));
    lastTick = now;

    if (!net?.isHost || !lobbyState || !hostSim) return;

    // Feed Host's own local keyboard/touch input directly
    const localInp = sampleCurrentInput();
    hostSim.applyInput(myPlayerId, localInp);

    hostSim.update(dt, lobbyState.players);
    latestSnapshot = hostSim.state;

    const sfx = hostSim.consumeSfx();
    for (const s of sfx) {
      audio.play(s, myPlayerId);
      if (s === 'explosion') renderer.addShake(6.5);
      if (s === 'block_fall') renderer.addShake(3.2);
      if (s === 'sudden_death') renderer.addShake(8);
    }

    // Broadcast snapshots at 30Hz (or immediately whenever sound/events happen!)
    snapshotBroadcastAccum += dt;
    if (sfx.length > 0 || snapshotBroadcastAccum >= 1 / 30) {
      snapshotBroadcastAccum = 0;
      const isCritical = sfx.length > 0 || hostSim.state.roundWinnerId !== null;
      net.broadcast({ type: 'SNAPSHOT', snapshot: hostSim.state, sfx }, !isCritical);
    }

    updateGameHUD(hostSim.state);

    // Handle automatic progression to next Level in multi-round series!
    if (hostSim.state.roundWinnerId !== null && hostSim.state.roundEndTimer <= 0) {
      if (hostSim.state.seriesWinnerId !== null || !lobbyState.settings.levelProgression) {
        // Stay on Series End modal until Host clicks Return to Lobby (or auto return if desired)
      } else {
        // Advance to the NEXT Level automatically!
        const curIdx = MAP_ORDER.indexOf(lobbyState.selectedMapId);
        const nextMap = MAP_ORDER[(curIdx + 1) % MAP_ORDER.length];
        startMatchOnHost(nextMap, lobbyState.roundNumber + 1, false);
      }
    }
  }, 1000 / 60);
}

function returnEveryoneToLobby(): void {
  if (!net?.isHost || !lobbyState) return;
  hostSim = null;
  lobbyState.phase = 'lobby';
  lobbyState.countdownSec = 3;
  // Reset human players' ready state so everyone votes & readies up for next match!
  for (const p of lobbyState.players) {
    p.ready = p.isBot;
  }
  syncLobbyToAll();
  enterLobbyScreen();
}

btnReturnLobby.addEventListener('click', () => {
  returnEveryoneToLobby();
});

btnBackToLobbyTop.addEventListener('click', () => {
  returnEveryoneToLobby();
});

// ============================================================================
// GAME SCREEN, CLIENT PREDICTION & RENDER LOOP
// ============================================================================

function enterGameScreen(): void {
  suddenBannerShownForRound = -1;
  roundEndOverlay.classList.add('hidden');
  renderer.resetInterpolation();
  btnBackToLobbyTop.classList.toggle('hidden', !net?.isHost);
  showScreen('game');
}

function sampleCurrentInput(): PlayerInput {
  let heldDir: CardinalDir | null = null;
  let secondaryDir: CardinalDir | null = null;

  for (let i = heldInputsStack.length - 1; i >= 0; i--) {
    const d = heldInputsStack[i].dir;
    if (!heldDir) {
      heldDir = d;
    } else if (d !== heldDir && !secondaryDir) {
      secondaryDir = d;
      break;
    }
  }

  const tap = queuedTapDir;
  queuedTapDir = null;

  const place = queuedBombPress;
  queuedBombPress = false;

  inputSeq++;
  return { seq: inputSeq, heldDir, secondaryDir, tapDir: tap, placeBomb: place };
}

function reconcileLocalPrediction(snap: GameSnapshot): void {
  const authMe = snap.players.find((p) => p.id === myPlayerId);
  if (!authMe || !authMe.alive) {
    predictedLocal = null;
    return;
  }
  if (!predictedLocal || predictedRound !== snap.roundNumber) {
    predictedLocal = { ...authMe };
    predictedRound = snap.roundNumber;
    return;
  }

  // Sync authoritative attributes (power-ups, shields, speed)
  predictedLocal.maxBombs = authMe.maxBombs;
  predictedLocal.activeBombs = authMe.activeBombs;
  predictedLocal.fireRange = authMe.fireRange;
  predictedLocal.speed = authMe.speed;
  predictedLocal.canKick = authMe.canKick;
  predictedLocal.hasShield = authMe.hasShield;
  predictedLocal.invulnTimer = authMe.invulnTimer;

  const dist = Math.hypot(authMe.x - predictedLocal.x, authMe.y - predictedLocal.y);
  const localIdle =
    predictedLocal.targetGX === predictedLocal.gx &&
    predictedLocal.targetGY === predictedLocal.gy &&
    heldInputsStack.length === 0;
  const authIdle = authMe.targetGX === authMe.gx && authMe.targetGY === authMe.gy;

  if (dist > 0.95 || (localIdle && authIdle && dist > 0.05)) {
    // Snap cleanly to authoritative grid cell if desynced
    predictedLocal.gx = authMe.gx;
    predictedLocal.gy = authMe.gy;
    predictedLocal.targetGX = authMe.targetGX;
    predictedLocal.targetGY = authMe.targetGY;
    predictedLocal.moveProgress = authMe.moveProgress;
    predictedLocal.x = authMe.x;
    predictedLocal.y = authMe.y;
    predictedLocal.facing = authMe.facing;
  }
}

function updateGameHUD(snap: GameSnapshot): void {
  const theme = MAPS[snap.mapId];
  hudLevelName.textContent = `${theme.levelBadge} • ${theme.name.toUpperCase()} (R${snap.roundNumber})`;

  // Timer
  const totalSec = Math.ceil(snap.timeRemaining);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  hudClock.textContent = `${mins}:${secs}`;

  hudClockBox.classList.toggle('danger', snap.suddenDeathActive);
  hudSuddenLabel.classList.toggle('hidden', !snap.suddenDeathActive);

  if (snap.suddenDeathActive && suddenBannerShownForRound !== snap.roundNumber) {
    suddenBannerShownForRound = snap.roundNumber;
    suddenDeathToast.classList.remove('hidden');
    window.setTimeout(() => {
      suddenDeathToast.classList.add('hidden');
    }, 3200);
  }

  // Local Player Stats
  const me = snap.players.find((p) => p.id === myPlayerId);
  if (me) {
    statBombs.textContent = String(me.maxBombs);
    statFire.textContent = String(me.fireRange);
    statSpeed.textContent = String(Math.round((me.speed - 4.3) / 0.6) + 1);
    statKick.classList.toggle('off', !me.canKick);
    statShield.classList.toggle('off', !me.hasShield);
  }

  // Scoreboard Chips
  hudScoreboard.innerHTML = '';
  for (const p of snap.players) {
    const ch = CHARACTERS.find((c) => c.id === p.characterId) || CHARACTERS[0];
    const lobbyP = lobbyState?.players.find((lp) => lp.id === p.id);
    const wins = lobbyP?.wins ?? 0;

    const chip = document.createElement('div');
    chip.className = `score-chip ${p.alive ? '' : 'dead'}`;
    chip.innerHTML = `<span class="score-dot" style="background:${ch.glowColor}"></span><span>${p.name}</span><b>🏆${wins}</b>`;
    hudScoreboard.appendChild(chip);
  }

  // Round / Series End Modal
  if (snap.roundWinnerId !== null) {
    roundEndOverlay.classList.remove('hidden');

    const winnerPlayer = snap.players.find((p) => p.id === snap.roundWinnerId);
    const isSeriesOver =
      snap.seriesWinnerId !== null || !(lobbyState?.settings.levelProgression ?? true);

    if (snap.seriesWinnerId) {
      const champ = snap.players.find((p) => p.id === snap.seriesWinnerId);
      roundEndBadge.textContent = '👑 CAMPEÃO DO TORNEIO!';
      roundEndTitle.textContent = `${champ?.name || 'Jogador'} Conquistou a Taça!`;
      roundEndSubtitle.textContent = net?.isHost
        ? 'Clique abaixo para retornar a sala ao Lobby e votar em novos mapas!'
        : 'Aguardando o Host retornar a sala ao Lobby...';
    } else if (snap.roundWinnerId === 'draw') {
      roundEndBadge.textContent = '💥 EMPATE EXPLOSIVO!';
      roundEndTitle.textContent = 'Ninguém sobreviveu!';
      roundEndSubtitle.textContent = isSeriesOver
        ? 'Fim da partida!'
        : `Avançando para o próximo nível em ${Math.ceil(snap.roundEndTimer)}s...`;
    } else {
      roundEndBadge.textContent = `FIM DO ROUND ${snap.roundNumber}`;
      roundEndTitle.textContent = `🏆 ${winnerPlayer?.name || 'Vencedor'} Venceu!`;
      roundEndSubtitle.textContent = isSeriesOver
        ? 'Partida concluída!'
        : `Carregando próximo nível em ${Math.ceil(snap.roundEndTimer)}s...`;
    }

    roundEndScores.innerHTML = '';
    if (lobbyState) {
      const sorted = [...lobbyState.players].sort((a, b) => b.wins - a.wins);
      for (const lp of sorted) {
        const row = document.createElement('div');
        row.className = 'round-score-row';
        row.innerHTML = `<span>${lp.name}</span><span>🏆 ${lp.wins} / ${lobbyState.settings.targetWins}</span>`;
        roundEndScores.appendChild(row);
      }
    }

    btnReturnLobby.classList.toggle('hidden', !net?.isHost);
  } else {
    roundEndOverlay.classList.add('hidden');
  }
}

// 60fps Client Render & Input Loop
let lastFrameTime = performance.now();
function renderLoop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  if (screenGame.classList.contains('active') && latestSnapshot) {
    // Client-side prediction & input transmission when connected as guest
    if (net && !net.isHost && latestSnapshot.roundWinnerId === null) {
      const inp = sampleCurrentInput();
      // Always send discrete single-taps & Bomb presses over reliable channel so zero chance of drop!
      const preferFast = !inp.placeBomb && inp.tapDir === null;
      net.sendToHost({ type: 'INPUT', input: inp }, preferFast);

      const authMe = latestSnapshot.players.find((p) => p.id === myPlayerId);
      if (authMe && authMe.alive) {
        if (!predictedLocal) {
          predictedLocal = { ...authMe };
          predictedRound = latestSnapshot.roundNumber;
        }
        stepPlayerGridMovement(
          predictedLocal,
          inp,
          dt,
          latestSnapshot.grid,
          latestSnapshot.bombs
        );
      }
    }

    renderer.render(
      latestSnapshot,
      myPlayerId,
      net && !net.isHost && predictedLocal
        ? { x: predictedLocal.x, y: predictedLocal.y, facing: predictedLocal.facing }
        : null,
      dt
    );
  }

  requestAnimationFrame(renderLoop);
}
requestAnimationFrame(renderLoop);

// ============================================================================
// KEYBOARD, TOUCH & SOUND CONTROLS
// ============================================================================

const CODE_TO_DIR: Record<string, CardinalDir> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};
const BOMB_KEYS = new Set(['Space', 'Enter', 'KeyE', 'KeyZ']);

function pushHeldInput(source: string, dir: CardinalDir): void {
  const existingIdx = heldInputsStack.findIndex((x) => x.source === source);
  if (existingIdx !== -1) {
    heldInputsStack.splice(existingIdx, 1);
  }
  heldInputsStack.push({ source, dir });
  queuedTapDir = dir;
}

function removeHeldInput(source: string): void {
  const idx = heldInputsStack.findIndex((x) => x.source === source);
  if (idx !== -1) {
    heldInputsStack.splice(idx, 1);
  }
}

window.addEventListener('keydown', (e) => {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

  const mappedDir = CODE_TO_DIR[e.code];
  if (mappedDir) {
    e.preventDefault();
    if (!e.repeat) {
      audio.unlock();
      pushHeldInput(e.code, mappedDir);
    }
  } else if (BOMB_KEYS.has(e.code)) {
    e.preventDefault();
    if (!e.repeat) {
      audio.unlock();
      queuedBombPress = true;
    }
  }
});

window.addEventListener('keyup', (e) => {
  if (CODE_TO_DIR[e.code]) {
    removeHeldInput(e.code);
  }
});

window.addEventListener('blur', () => {
  heldInputsStack.length = 0;
  queuedTapDir = null;
});

// Touch Controls
document.querySelectorAll<HTMLButtonElement>('.dpad-btn').forEach((btn) => {
  const dir = btn.dataset.dir as CardinalDir;
  const source = `touch-${dir}`;
  const press = (e: Event) => {
    e.preventDefault();
    audio.unlock();
    pushHeldInput(source, dir);
  };
  const release = (e: Event) => {
    e.preventDefault();
    removeHeldInput(source);
  };
  btn.addEventListener('pointerdown', press);
  btn.addEventListener('pointerup', release);
  btn.addEventListener('pointerleave', release);
  btn.addEventListener('pointercancel', release);
});

const btnTouchBomb = document.getElementById('btn-touch-bomb')!;
btnTouchBomb.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  audio.unlock();
  queuedBombPress = true;
});

function toggleMute(): void {
  audio.muted = !audio.muted;
  btnToggleSoundLobby.textContent = audio.muted ? '🔇 Mudo' : '🔊 Som';
  btnToggleSoundGame.textContent = audio.muted ? '🔇' : '🔊';
}

btnToggleSoundLobby.addEventListener('click', toggleMute);
btnToggleSoundGame.addEventListener('click', toggleMute);

function cleanupSession(): void {
  if (hostTickTimer !== null) {
    window.clearInterval(hostTickTimer);
    hostTickTimer = null;
  }
  if (countdownTimer !== null) {
    window.clearInterval(countdownTimer);
    countdownTimer = null;
  }
  net?.destroy();
  net = null;
  hostSim = null;
  lobbyState = null;
  latestSnapshot = null;
  predictedLocal = null;
}
