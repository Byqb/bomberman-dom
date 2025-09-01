// DOM mode: use layers in #gameContainer instead of a canvas
const gameContainer = document.getElementById('gameContainer');
const boardEl = document.getElementById('board');
const layerPowerups = document.getElementById('layer-powerups');
const layerBombs = document.getElementById('layer-bombs');
const layerExplosions = document.getElementById('layer-explosions');
const layerPlayers = document.getElementById('layer-players');
// HUD is created inside chatWrapper during setupChatUI
const statusOverlay = document.getElementById('statusOverlay');

const TILE_SIZE = 40;
const ROWS = 12;
const COLS = 16;

// Client-side state
let gameState = {};
let myPlayerId = null;
let particles = [];
let clientPlayerState = {};

const POWERUP_COLORS = { speed: '#ffeb3b', bomb: '#00e676', blast: '#ff5722' };

const ws = new WebSocket('ws://localhost:8080');

ws.onopen = () => {
  console.log('Connected to server');
};

ws.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.type === 'welcome') {
      myPlayerId = message.payload.id;
  }
  else if (message.type === 'gameState') {
    const oldStatus = gameState.gameStatus;
    updateClientPlayerState(gameState.players, message.payload.players);
    gameState = message.payload;

    if (gameState.gameStatus === 'playing' && oldStatus !== 'playing') playBackgroundMusic();
    if (gameState.gameStatus === 'finished' && oldStatus === 'playing') stopBackgroundMusic();
    
    if (gameState.events && gameState.events.length > 0) {
        processEvents(gameState.events);
    }

  } else if (message.type === 'newChatMessage') {
      displayChatMessage(message.payload);
  }
};

function processEvents(events) {
    for (const event of events) {
        switch (event.type) {
            case 'explosion':
                triggerScreenShake();
                createParticles(event.payload.x, event.payload.y, 'orange', 20);
                break;
            case 'playerHurt':
                if (event.payload.playerId === myPlayerId) playHurtSound();
                break;
            case 'placeBomb':
                playPlaceBombSound();
                break;
            case 'powerupCollect':
                playPowerupSound();
                createParticles(event.payload.x, event.payload.y, event.payload.color, 15);
                break;
            case 'blockDestroyed':
                createParticles(event.payload.x, event.payload.y, '#c49a6c', 10);
                break;
        }
    }
}

// --- Chat UI ---
function setupChatUI() {
    let chatWrapper = document.getElementById('chatWrapper');
    if (chatWrapper) return; // Already exists

    chatWrapper = document.createElement('div');
    chatWrapper.id = 'chatWrapper';
    chatWrapper.style.cssText = 'margin-top: 16px; width: 640px; display: flex; flex-direction: column; align-items: center;';

    const chatBox = document.createElement('div');
    chatBox.id = 'chatBox';
    chatBox.style.cssText = 'width: 100%; height: 120px; background: #111; border: 4px solid #fff; overflow-y: scroll; padding: 8px; box-sizing: border-box; color: #fff; font-family: VT323, monospace;';

    const chatInput = document.createElement('input');
    chatInput.id = 'chatInput';
    chatInput.type = 'text';
    chatInput.placeholder = 'Type message and press Enter...';
    chatInput.style.cssText = 'width: 100%; padding: 8px; margin-top: 8px; box-sizing: border-box; background: #333; border: 4px solid #fff; color: #fff; font-family: VT323, monospace; font-size: 20px;';

    chatInput.addEventListener('keydown', e => {
        if (e.key === 'Enter' && chatInput.value.trim() !== '') {
            ws.send(JSON.stringify({ type: 'chatMessage', payload: { message: chatInput.value } }));
            chatInput.value = '';
        }
    });

  const hud = document.createElement('div');
  hud.id = 'hud';
  chatWrapper.appendChild(chatBox);
  chatWrapper.appendChild(chatInput);
  chatWrapper.appendChild(hud);
    document.getElementById('gameWrapper').appendChild(chatWrapper);
}

function displayChatMessage({ sender, message, color }) {
    const chatBox = document.getElementById('chatBox');
    if (!chatBox) return;
    const messageElement = document.createElement('div');
    const senderSpan = document.createElement('strong');
    senderSpan.textContent = `${sender}: `;
    senderSpan.style.color = color || '#fff';
    
    messageElement.appendChild(senderSpan);
    messageElement.append(document.createTextNode(message));
    chatBox.appendChild(messageElement);
    chatBox.scrollTop = chatBox.scrollHeight;
}

// No starfield canvas in DOM mode

// --- Drawing & Effect Functions ---
function createParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
        particles.push({
            x: x * TILE_SIZE + TILE_SIZE / 2,
            y: y * TILE_SIZE + TILE_SIZE / 2,
            dx: (Math.random() - 0.5) * 4,
            dy: (Math.random() - 0.5) * 4,
            size: Math.random() * 3 + 1,
            lifespan: 30,
            color: color,
        });
    }
}

function updateAndDrawParticles() {
  // DOM mode: skip particle rendering for simplicity and performance.
  particles.length = 0;
}

function triggerScreenShake() {
    const gameWrapper = document.getElementById('gameWrapper');
    gameWrapper.classList.remove('shake');
    void gameWrapper.offsetWidth;
    gameWrapper.classList.add('shake');
}

function drawLobby() {
  const playerCount = Object.keys(gameState.players || {}).length;
  statusOverlay.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.style.textAlign = 'center';
  const h = document.createElement('div');
  h.style.fontFamily = "'Press Start 2P', cursive";
  h.style.fontSize = '32px';
  if (gameState.gameStatus === 'waiting') {
    h.textContent = 'Waiting for players';
    const c = document.createElement('div');
    c.style.fontSize = '24px';
    c.textContent = `${playerCount} / 4`;
    wrap.appendChild(h); wrap.appendChild(c);
  } else if (gameState.gameStatus === 'countdown') {
    h.textContent = 'Game starting in';
    const c = document.createElement('div');
    c.style.fontSize = '48px';
    c.textContent = gameState.countdown;
    wrap.appendChild(h); wrap.appendChild(c);
  }
  statusOverlay.appendChild(wrap);
}

let boardDrawn = false;
let prevMap = null;
function drawGrid() {
  if (!gameState.map || !gameState.map.length) return;
  if (!boardDrawn) {
    const frag = document.createDocumentFragment();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const tile = document.createElement('div');
        tile.className = 'tile' + (gameState.map[y][x] === 1 ? ' wall' : gameState.map[y][x] === 2 ? ' block' : '');
        tile.style.gridColumnStart = x + 1;
        tile.style.gridRowStart = y + 1;
        frag.appendChild(tile);
      }
    }
    boardEl.innerHTML = '';
    boardEl.appendChild(frag);
    boardDrawn = true;
    prevMap = gameState.map.map(row => row.slice());
    return;
  }
  // Update changed tiles when map mutates (e.g., blocks destroyed)
  if (!prevMap) prevMap = gameState.map.map(r => r.slice());
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      if (prevMap[y][x] !== gameState.map[y][x]) {
        const idx = y * COLS + x;
        const tile = boardEl.children[idx];
        if (tile) {
          tile.className = 'tile' + (gameState.map[y][x] === 1 ? ' wall' : gameState.map[y][x] === 2 ? ' block' : '');
        }
      }
    }
  }
  prevMap = gameState.map.map(row => row.slice());
}

function drawPowerups() {
  layerPowerups.innerHTML = '';
  if (!gameState.powerups) return;
  const frag = document.createDocumentFragment();
  gameState.powerups.forEach(pu => {
    const el = document.createElement('div');
    el.className = 'powerup';
    el.style.left = pu.x * TILE_SIZE + 'px';
    el.style.top = pu.y * TILE_SIZE + 'px';
    el.style.background = POWERUP_COLORS[pu.type];
    el.textContent = pu.type[0].toUpperCase();
    frag.appendChild(el);
  });
  layerPowerups.appendChild(frag);
}

function drawBombs() {
  layerBombs.innerHTML = '';
  if (!gameState.bombs) return;
  const frag = document.createDocumentFragment();
  gameState.bombs.forEach(bomb => {
    const el = document.createElement('div');
    el.className = 'bomb';
    el.style.left = bomb.x * TILE_SIZE + 'px';
    el.style.top = bomb.y * TILE_SIZE + 'px';
    frag.appendChild(el);
  });
  layerBombs.appendChild(frag);
}

function drawExplosions() {
  layerExplosions.innerHTML = '';
  if (!gameState.explosions) return;
  const frag = document.createDocumentFragment();
  gameState.explosions.forEach(expl => {
    expl.tiles.forEach(({x, y}) => {
      const el = document.createElement('div');
      el.className = 'explosion';
      el.style.left = x * TILE_SIZE + 'px';
      el.style.top = y * TILE_SIZE + 'px';
      frag.appendChild(el);
    });
  });
  layerExplosions.appendChild(frag);
}

// Removed floating lives per player to keep DOM nodes minimal

function updateClientPlayerState(oldPlayers = {}, newPlayers = {}) {
    for (const id in newPlayers) {
        if (!clientPlayerState[id]) {
            clientPlayerState[id] = { lastX: newPlayers[id].x, lastY: newPlayers[id].y, isMoving: false };
        }
        const old = clientPlayerState[id];
        const p = newPlayers[id];
        clientPlayerState[id].isMoving = (p.x !== old.lastX || p.y !== old.lastY);
        clientPlayerState[id].lastX = p.x;
        clientPlayerState[id].lastY = p.y;
    }
}

function makePlayerEl(player) {
    const el = document.createElement('div');
    el.className = 'player';
    el.style.left = player.x * TILE_SIZE + 'px';
    el.style.top = player.y * TILE_SIZE + 'px';
    const state = clientPlayerState[player.id] || { isMoving: false };
    const walkFrame = state.isMoving && Math.floor(Date.now() / 200) % 2 === 0;
    const body = document.createElement('div');
    body.className = 'body';
    body.style.background = player.color;
    const legL = document.createElement('div'); legL.className = 'legL';
    const legR = document.createElement('div'); legR.className = 'legR';
    // simple walk frame toggle
    if (walkFrame) {
      legL.style.left = '8px';
      legR.style.left = '22px';
    }
    const eyeL = document.createElement('div'); eyeL.className = 'eyeL';
    const eyeR = document.createElement('div'); eyeR.className = 'eyeR';
    const pupilL = document.createElement('div'); pupilL.className = 'pupilL';
    const pupilR = document.createElement('div'); pupilR.className = 'pupilR';
    if (player.name) {
      const nameTag = document.createElement('div');
      nameTag.className = 'nameTag';
      nameTag.textContent = player.name;
      el.appendChild(nameTag);
    }
    el.append(body, legL, legR, eyeL, eyeR, pupilL, pupilR);
    return el;
}

function drawPlayers() {
  layerPlayers.innerHTML = '';
  if (!gameState.players) return;
  const frag = document.createDocumentFragment();
  for (const id in gameState.players) {
    const player = gameState.players[id];
    if (!player.defeated) {
      if (player.invincible && Math.floor(Date.now() / 100) % 2 === 0) continue;
      frag.appendChild(makePlayerEl(player));
    }
  }
  layerPlayers.appendChild(frag);
}

// --- HUD ---
function drawHUD() {
  const hudEl = document.getElementById('hud');
  if (!hudEl) return;
  if (!myPlayerId || !gameState.players || !gameState.players[myPlayerId]) { hudEl.innerHTML = ''; return; }
  const me = gameState.players[myPlayerId];
  const hearts = Array.from({ length: me.maxLives || 3 }, (_, i) => `<span class="heart ${i < (me.lives ?? 0) ? 'filled' : ''}"></span>`).join('');
  hudEl.innerHTML = `
    <div class="hearts">${hearts}</div>
    <div class="row"><span class="dot"></span><span>x${me.speed ?? 1}</span></div>
    <div class="row"><span class="bombIcon"></span><span>x${me.maxBombs ?? 1}</span></div>
    <div class="row"><span class="flame"></span><span>x${me.blast ?? 2}</span></div>
  `;
}

const playAgainButton = { x: 320 - 150, y: 240 + 70, width: 300, height: 60 };

function drawEndScreen() {
  if (!sounds.gameOverPlayed) {
      if (gameState.winnerId === myPlayerId) playWinSound();
      else playGameOverSound();
      sounds.gameOverPlayed = true;
  }
  statusOverlay.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.style.textAlign = 'center';
  const msg = document.createElement('div');
  msg.style.fontFamily = "'Press Start 2P', cursive";
  msg.style.fontSize = '48px';
  msg.textContent = gameState.winnerId === myPlayerId ? 'You Win!' : 'Game Over';
  const btn = document.createElement('button');
  btn.textContent = 'Play Again';
  btn.style.marginTop = '24px';
  btn.onclick = () => {
    ws.send(JSON.stringify({ type: 'resetGame' }));
    sounds.gameOverPlayed = false;
    stopBackgroundMusic();
  };
  wrap.appendChild(msg);
  wrap.appendChild(btn);
  statusOverlay.appendChild(wrap);
}

function render() {
  // Clear dynamic layers
  layerPowerups.innerHTML = '';
  layerBombs.innerHTML = '';
  layerExplosions.innerHTML = '';
  layerPlayers.innerHTML = '';
  statusOverlay.innerHTML = '';

  if (!gameState.gameStatus) return;
  if (gameState.gameStatus === 'playing') {
    drawGrid();
    drawPowerups();
    drawBombs();
    drawExplosions();
    drawPlayers();
    drawHUD();
  } else if (gameState.gameStatus === 'waiting' || gameState.gameStatus === 'countdown') {
    drawGrid();
    drawLobby();
  } else if (gameState.gameStatus === 'finished') {
    drawGrid();
    drawEndScreen();
  }
  updateAndDrawParticles();
}

function gameLoop() {
  render();
  requestAnimationFrame(gameLoop);
}

// --- Sound Functions ---
const sounds = { gameOverPlayed: false };
let audioCtx = null;
let bgmCtx = null;
let bgmTimeouts = [];
let bgmPlaying = false;

function getAudioContext() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
}

function playSound(freq, type, duration, delay = 0) {
    const ctx = getAudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, ctx.currentTime + delay);
    g.gain.setValueAtTime(0.1, ctx.currentTime + delay);
    g.gain.exponentialRampToValueAtTime(0.00001, ctx.currentTime + delay + duration);
    o.connect(g).connect(ctx.destination);
    o.start(ctx.currentTime + delay);
    o.stop(ctx.currentTime + delay + duration);
}

function playNoteArray(notes, type, noteDuration) {
    notes.forEach((freq, i) => {
        if (freq) playSound(freq, type, noteDuration * 0.9, i * noteDuration);
    });
}

function playPlaceBombSound() { playSound(300, 'sine', 0.2); }
function playHurtSound() { playSound(150, 'sawtooth', 0.5); }
function playPowerupSound() { playSound(600, 'triangle', 0.3); }

function playWinSound() {
  const ctx = getAudioContext();
  const introNotes = [
    261.63, 329.63, 392, 523.25, 587.33, 659.26, 698.46, 783.99, // C4, E4, G4, C5, E5, G5, A5, C6
    523.25, 587.33, 659.26, 698.46, 783.99, 880, 987.77, 1046.50, // C5, E5, G5, A5, C6, D6, E6, F6
  ];
  const outroNotes = [
    1046.50, 987.77, 880, 783.99, 698.46, 659.26, 587.33, 523.25, // F6, E6, D6, C6, A5, G5, E5, C5
     392, 329.63, 261.63, 220, 196, 174.61, 164.81, 155.56, // G4, E4, C4, A3, G3, F3, E3, D3
    155.56, 164.81, 174.61, 196, 220, 261.63, 329.63, 392, // D3, E3, F3, G3, A3, C4, E4, G4
  ];
  const notes = introNotes.concat(outroNotes);
  let t = ctx.currentTime;
  notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      g.gain.value = 0.18;
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.1);
      o.stop(t + i * 0.1 + 0.09);
  });
}

function playGameOverSound() {
  const ctx = getAudioContext();
  const introNotes = [523.25, 493.88, 440, 392, 349.23, 329.63, 261.63, 196]; // C5, B4, A4, G4, F4, E4, C4, G3
  const outroNotes = [196, 174.61, 164.81, 146.83, 130.81, 123.47, 110, 98]; // G3, F3, E3, D3, C3, B2, A2, G2
  const notes = introNotes.concat(outroNotes);
  let t = ctx.currentTime;
  notes.forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.value = 0.18;
      o.connect(g).connect(ctx.destination);
      o.start(t + i * 0.22);
      o.stop(t + i * 0.22 + 0.18);
  });
}

function playBackgroundMusic() {
  if (bgmPlaying) return;
  stopBackgroundMusic();
  bgmCtx = getAudioContext();
  bgmPlaying = true;
  const bgmNotes = [392, 523.25, 659.25, 784, 659.25, 523.25, 392, 392, 440, 587.33, 698.46, 880, 698.46, 587.33, 440, 392];
  let noteLen = 0.18;
  let loop = () => {
    if (!bgmPlaying) return;
    bgmNotes.forEach((freq, i) => {
      const o = bgmCtx.createOscillator();
      const g = bgmCtx.createGain();
      o.type = 'triangle';
      o.frequency.value = freq;
      g.gain.value = 0.08;
      o.connect(g).connect(bgmCtx.destination);
      o.start(bgmCtx.currentTime + i * noteLen);
      o.stop(bgmCtx.currentTime + i * noteLen + noteLen * 0.9);
    });
    bgmTimeouts.push(setTimeout(loop, bgmNotes.length * noteLen * 1000));
  };
  loop();
}

function stopBackgroundMusic() {
  bgmPlaying = false;
  bgmTimeouts.forEach(t => clearTimeout(t));
}

// --- UI and Input ---
function showHomeScreen() {
  const overlay = document.getElementById('homeScreenOverlay') || document.createElement('div');
  overlay.id = 'homeScreenOverlay';
  overlay.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;background:rgba(20,20,20,0.6);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:1000;';
  overlay.innerHTML = `
    <h1 style="color:#fff;font-family:'Press Start 2P',cursive;font-size:2.5rem;margin-bottom:32px;text-shadow:4px 4px 0 #000;">Boomberman Dom</h1>
    <label style="color:#fff;font-family:'VT323',monospace;font-size:24px;margin-bottom:8px;">Enter your name:</label>
    <input type="text" id="nameInput" style="font-size:24px;padding:8px;margin:12px 0 24px 0;border-radius:0;border:4px solid #fff;background:#222;color:#fff;text-align:center;font-family:'VT323',monospace;">
    <button id="startBtn" style="font-family:'Press Start 2P',cursive;font-size:1.5rem;padding:10px 24px;border-radius:0;border:4px solid #fff;background:#222;color:#fff;cursor:pointer;box-shadow:4px 4px 0 #000;">Start Game</button>
  `;
  document.body.appendChild(overlay);

  const nameInput = document.getElementById('nameInput');
  const startBtn = document.getElementById('startBtn');

  const submit = () => {
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.style.border = '4px solid #e53935';
      nameInput.focus();
      return;
    }
    getAudioContext();
    ws.send(JSON.stringify({ type: 'join', payload: { name } }));
    overlay.remove();
    setupChatUI();
    requestAnimationFrame(gameLoop);
  };
  startBtn.onclick = submit;
  nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
}

// Always show home screen on load
showHomeScreen();

// End screen uses DOM button now; no canvas click handler

document.addEventListener('keydown', e => {
  if (document.activeElement.id === 'chatInput') return;
  if (gameState.gameStatus !== 'playing') return;

  const key = e.key.toLowerCase();
  if (['w', 'a', 's', 'd'].includes(key)) {
    ws.send(JSON.stringify({ type: 'move', payload: { direction: key } }));
  }
  if (key === ' ') {
    ws.send(JSON.stringify({ type: 'placeBomb' }));
  }
});