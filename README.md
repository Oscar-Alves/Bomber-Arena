# 💣 BOMBER P2P ARENA

Jogo multiplayer online de navegador inspirado no clássico **Super Bomberman**, construído com **WebRTC DataChannels (PeerJS)** para comunicação **P2P direta entre jogadores** — mínima latência e **zero necessidade de servidor próprio**!

## ✨ Recursos Implementados

- **Multiplayer P2P de Baixa Latência (WebRTC)**:
  - Canal duplo WebRTC: canal confiável (`ctrl`) para Lobby/Chat/Eventos críticos + canal rápido UDP-like não-bloqueante (`fast`, `reliable: false`) para inputs a 60Hz e snapshots a 30Hz.
  - **Client-Side Prediction & Interpolação** para movimentação instantânea sem atraso de comando e medidor de Ping (`ms`) ao vivo.
  - Convite fácil por **Código de 5 letras** ou **Link Direto** (`?room=XXXXX`).
- **Lobby Completo**:
  - Escolha entre **6 personagens únicos** (*Shiro, Kuro, Pyro, Volt, Viper e Nova*).
  - **Votação de Mapa / Nível** em tempo real (com desempate automático).
  - **Sistema de Ready**: a partida só inicia quando **todos os jogadores conectados marcarem PRONTO** (contagem regressiva `3, 2, 1`).
  - Chat integrado na sala + suporte opcional a **Bots** para treino ou preencher vagas.
- **4 Níveis Distintos & Progressão Multi-Nível**:
  1. **Nível 1 — Pradaria Clássica**: Grid tradicional com pilares alternados.
  2. **Nível 2 — Caldeira de Magma**: Centro vulcânico aberto e alto índice de poderes ofensivos.
  3. **Nível 3 — Ruínas Glaciais**: Bunkers de cristal e corredores longos para chutes de bomba.
  4. **Nível 4 — Estação Cyber-Neon**: Anéis futuristas com cofre central rico em itens.
- **Mecânicas Clássicas de Bomberman**:
  - Paredes indestrutíveis e blocos destrutíveis.
  - Explosões em cadeia e assistência suave de quina (*corner-sliding*).
  - **Power-Ups**: `+Bomba`, `+Fogo`, `+Velocidade`, `Chutar Bomba (👟)`, `Fogo Máximo (☀️)` e `Escudo (🛡️)`.
- **Morte Súbita (Sudden Death)**:
  - Após o tempo limite se aproximar do fim sem vencedor, um alarme dispara e **blocos indestrutíveis caem em espiral** fechando a arena de fora para dentro até restar um único sobrevivente!

## 🚀 Como Rodar Localmente

```bash
npm install
npm run dev
```

Abra o endereço exibido (ex: `http://localhost:5173`) em duas abas ou envie para seus amigos!

## 🌐 Como Publicar Grátis (Sem Servidor!)

Como a comunicação de rede usa **WebRTC P2P**, o jogo é 100% estático! Basta gerar a pasta `dist`:

```bash
npm run build
```

E publicar a pasta `dist/` gratuitamente no **GitHub Pages**, **Vercel**, **Netlify** ou **Cloudflare Pages**. Seus amigos só precisarão abrir o link no navegador!
