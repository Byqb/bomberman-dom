const WebSocket = require('ws');
const express = require('express');
const http = require('http');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

const PORT = 8080;
app.use(express.static(path.join(__dirname)));

// Game constants
const ROWS = 12;
const COLS = 16;
const PLAYER_COLORS = ['#4caf50', '#e53935', '#2196f3', '#ffeb3b'];
// Color mapping for powerups (mirrors client-side POWERUP_COLORS)
const POWERUP_COLORS = { speed: '#ffeb3b', bomb: '#00e676', blast: '#ff5722' };
const BOMB_DELAY = 1800;
const EXPLOSION_DURATION = 400;
const BOMB_DAMAGE = 50;
const INVINCIBILITY_DURATION = 1500;
const POWERUP_TYPES = ['speed', 'bomb', 'blast'];
const POWERUP_SPAWN_CHANCE = 0.4;
const MIN_PLAYERS_TO_START = 2;
const LOBBY_COUNTDOWN_SECONDS = 20;
const FAST_COUNTDOWN_SECONDS = 10;

// Game state
let gameState = createInitialGameState();

function createInitialGameState() {
    return {
        players: {},
        bombs: [],
        explosions: [],
        powerups: [],
        map: generateMap(),
    gameStatus: 'waiting',
    countdown: 0, // Used only during the 10s countdown phase
    lobbyWaitUntil: null, // timestamp when the 20s lobby waiting should end
        winnerId: null,
        gameOver: false,
        events: [],
    };
}

function resetGameForLobby() {
    const existingPlayers = gameState.players;
    gameState = createInitialGameState();
    gameState.players = existingPlayers;

    // Reset properties for each player for the new round
    const spawnPoints = [{ x: 1, y: 1 }, { x: COLS - 2, y: 1 }, { x: 1, y: ROWS - 2 }, { x: COLS - 2, y: ROWS - 2 }];
    let i = 0;
    for (const id in gameState.players) {
        const player = gameState.players[id];
        player.x = spawnPoints[i].x;
        player.y = spawnPoints[i].y;
        player.color = PLAYER_COLORS[i];
        player.defeated = false;
        player.lives = 3;
        player.maxLives = 3;
        player.invincible = false;
        player.invincibleUntil = 0;
        player.speed = 1;
        player.maxBombs = 1;
        player.blast = 2;
        i++;
    }
}

function generateMap() {
    const map = Array(ROWS).fill(null).map(() => Array(COLS).fill(0));
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (y === 0 || y === ROWS - 1 || x === 0 || x === COLS - 1 || (y % 2 === 0 && x % 2 === 0)) {
                map[y][x] = 1;
            }
        }
    }
    for (let y = 1; y < Math.ceil(ROWS / 2); y++) {
        for (let x = 1; x < Math.ceil(COLS / 2); x++) {
            if (map[y][x] === 1) continue;
            if (Math.random() < 0.85) {
                map[y][x] = 2;
                map[y][COLS - 1 - x] = 2;
                map[ROWS - 1 - y][x] = 2;
                map[ROWS - 1 - y][COLS - 1 - x] = 2;
            }
        }
    }
    const spawnPoints = [{x: 1, y: 1}, {x: COLS - 2, y: 1}, {x: 1, y: ROWS - 2}, {x: COLS - 2, y: ROWS - 2}];
    spawnPoints.forEach(sp => {
        map[sp.y][sp.x] = 0;
        if (map[sp.y + 1]?.[sp.x] === 2) map[sp.y + 1][sp.x] = 0;
        if (map[sp.y - 1]?.[sp.x] === 2) map[sp.y - 1][sp.x] = 0;
        if (map[sp.y]?.[sp.x + 1] === 2) map[sp.y][sp.x + 1] = 0;
        if (map[sp.y]?.[sp.x - 1] === 2) map[sp.y][sp.x - 1] = 0;
    });
    return map;
}

const clients = new Map();

wss.on('connection', ws => {
  const clientId = uuidv4();
  clients.set(ws, clientId);
  console.log(`Client connected: ${clientId}`);
  ws.send(JSON.stringify({ type: 'welcome', payload: { id: clientId } }));

  ws.on('message', rawMessage => {
    const { type, payload } = JSON.parse(rawMessage);
    const playerId = clients.get(ws);
    const player = gameState.players[playerId];

    if (type === 'join') {
        if (Object.keys(gameState.players).length >= 4 || gameState.gameStatus !== 'waiting') return;
        const playerCount = Object.keys(gameState.players).length;
        const spawnPoints = [{ x: 1, y: 1 }, { x: COLS - 2, y: 1 }, { x: 1, y: ROWS - 2 }, { x: COLS - 2, y: ROWS - 2 }];
        const spawnPoint = spawnPoints[playerCount];
        gameState.players[playerId] = { ...spawnPoint, id: playerId, name: payload.name, color: PLAYER_COLORS[playerCount], defeated: false, lives: 3, maxLives: 3, invincible: false, invincibleUntil: 0, speed: 1, maxBombs: 1, blast: 2 };
    }

    if (type === 'chatMessage' && player) {
        broadcastMessage({ type: 'newChatMessage', payload: { sender: player.name, message: payload.message, color: player.color } });
    }
    
    if (type === 'resetGame') {
        if (countdownInterval) clearInterval(countdownInterval);
        resetGameForLobby();
        return;
    }

    if (gameState.gameStatus !== 'playing' || !player || player.defeated) return;

    if (type === 'move') {
      const { direction } = payload;
      let { x, y } = player;
      for (let i = 0; i < player.speed; i++) {
        let newX = x, newY = y;
        if (direction === 'w') newY -= 1;
        if (direction === 's') newY += 1;
        if (direction === 'a') newX -= 1;
        if (direction === 'd') newX += 1;
    // Only allow movement onto empty tiles (0). Walls (1) and blocks (2) are not walkable.
    if (newX >= 0 && newX < COLS && newY >= 0 && newY < ROWS && gameState.map[newY][newX] === 0) {
            player.x = newX;
            player.y = newY;
            collectPowerup(player);
        }
      }
    }
    
    if (type === 'placeBomb') {
        if (gameState.bombs.filter(b => b.owner === playerId).length < player.maxBombs) {
            gameState.bombs.push({ x: player.x, y: player.y, owner: playerId, placedAt: Date.now(), blast: player.blast });
            gameState.events.push({ type: 'placeBomb', payload: { x: player.x, y: player.y } });
        }
    }
  });

  ws.on('close', () => {
    const playerId = clients.get(ws);
    console.log(`Client disconnected: ${playerId}`);
    delete gameState.players[playerId];
    clients.delete(ws);
  });
});

let countdownInterval = null;

function updateLobby() {
    const now = Date.now();
    const playerCount = Object.keys(gameState.players).length;

    if (gameState.gameStatus === 'waiting') {
        // Reset if players drop below threshold
        if (playerCount < MIN_PLAYERS_TO_START) {
            gameState.lobbyWaitUntil = null;
            return;
        }

        // Start or maintain the 20s waiting window once we have >= 2 players
        if (!gameState.lobbyWaitUntil) {
            gameState.lobbyWaitUntil = now + LOBBY_COUNTDOWN_SECONDS * 1000;
        }

        // If 4 players join before the 20s window ends, start the 10s countdown immediately
        if (playerCount === 4) {
            startCountdown();
            return;
        }

        // If 20s window elapsed with >=2 players, start 10s countdown
        if (now >= gameState.lobbyWaitUntil) {
            startCountdown();
            return;
        }
    } else if (gameState.gameStatus === 'countdown') {
        // If players drop below 2, go back to waiting
        if (playerCount < MIN_PLAYERS_TO_START) {
            gameState.gameStatus = 'waiting';
            gameState.countdown = 0;
            gameState.lobbyWaitUntil = null;
            if (countdownInterval) clearInterval(countdownInterval);
            countdownInterval = null;
            return;
        }

        // If 4 players join during countdown and more than 10s are left (shouldn't happen since countdown is 10s), keep as-is
        // No special handling needed since countdown is already 10s.
    }
}

function startCountdown() {
    gameState.gameStatus = 'countdown';
    gameState.countdown = FAST_COUNTDOWN_SECONDS;
    gameState.lobbyWaitUntil = null;
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
        gameState.countdown--;
        if (gameState.countdown <= 0) {
            gameState.gameStatus = 'playing';
            clearInterval(countdownInterval);
            countdownInterval = null;
        }
    }, 1000);
}

function updatePlayingState() {
    if (gameState.gameOver) {
        gameState.gameStatus = 'finished';
        return;
    }
    updatePlayers();
    updateBombs();
    updateExplosions();
    checkWinLose();
}

function gameLoop() {
    if (gameState.gameStatus === 'playing') {
        updatePlayingState();
    } else if (gameState.gameStatus !== 'finished') {
        updateLobby();
    }
    broadcastGameState();
    gameState.events = [];
}

// --- Game Logic Functions ---
function updatePlayers() {
    const now = Date.now();
    for (const id in gameState.players) {
        if (gameState.players[id].invincible && now > gameState.players[id].invincibleUntil) {
            gameState.players[id].invincible = false;
        }
    }
}

function updateBombs() {
    const now = Date.now();
    for (let i = gameState.bombs.length - 1; i >= 0; i--) {
        if (now - gameState.bombs[i].placedAt >= BOMB_DELAY) {
            explodeBomb(gameState.bombs[i]);
            gameState.bombs.splice(i, 1);
        }
    }
}

function explodeBomb(bomb) {
    const affected = [{ x: bomb.x, y: bomb.y }];
    gameState.events.push({ type: 'explosion', payload: { x: bomb.x, y: bomb.y } });
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        for (let r = 1; r <= bomb.blast; r++) {
            const nx = bomb.x + dx * r, ny = bomb.y + dy * r;
            if (gameState.map[ny][nx] === 1) break;
            affected.push({ x: nx, y: ny });
            if (gameState.map[ny][nx] === 2) break;
        }
    }
    gameState.explosions.push({ tiles: affected, createdAt: Date.now() });

    affected.forEach(({x, y}) => {
        if (gameState.map[y][x] === 2) {
            gameState.map[y][x] = 0;
            gameState.events.push({ type: 'blockDestroyed', payload: { x, y } });
            maybeSpawnPowerup(x, y);
        }
        for (const id in gameState.players) {
            const player = gameState.players[id];
            if (!player.defeated && !player.invincible && player.x === x && player.y === y) {
                // Lose one life per explosion hit
                player.lives -= 1;
                gameState.events.push({ type: 'playerHurt', payload: { playerId: id } });
                if (player.lives <= 0) {
                    player.defeated = true;
                } else {
                    // Temporary invincibility to avoid multi-hit within same/follow-up ticks
                    player.invincible = true;
                    player.invincibleUntil = Date.now() + INVINCIBILITY_DURATION;
                }
            }
        }
    });
}

function updateExplosions() {
    const now = Date.now();
    for (let i = gameState.explosions.length - 1; i >= 0; i--) {
        if (now - gameState.explosions[i].createdAt >= EXPLOSION_DURATION) {
            gameState.explosions.splice(i, 1);
        }
    }
}

function maybeSpawnPowerup(x, y) {
    if (Math.random() < POWERUP_SPAWN_CHANCE) {
        const type = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
        gameState.powerups.push({ x, y, type });
    }
}

function collectPowerup(player) {
    for (let i = gameState.powerups.length - 1; i >= 0; i--) {
        const pu = gameState.powerups[i];
        if (pu.x === player.x && pu.y === player.y) {
            if (pu.type === 'speed') player.speed = Math.min(player.speed + 1, 3);
            if (pu.type === 'bomb') player.maxBombs++;
            if (pu.type === 'blast') player.blast++;
            gameState.events.push({ type: 'powerupCollect', payload: { x: pu.x, y: pu.y, color: POWERUP_COLORS[pu.type] } });
            gameState.powerups.splice(i, 1);
        }
    }
}

function checkWinLose() {
    if (gameState.gameOver) return;
    const activePlayers = Object.values(gameState.players).filter(p => !p.defeated);
    if (activePlayers.length <= 1) {
        gameState.gameOver = true;
        if (activePlayers.length === 1) {
            gameState.winnerId = activePlayers[0].id;
        }
    }
}

// --- Communication ---
function broadcastGameState() {
  const stateString = JSON.stringify({ type: 'gameState', payload: gameState });
  broadcast(stateString);
}

function broadcastMessage(message) {
    broadcast(JSON.stringify(message));
}

function broadcast(data) {
    for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) client.send(data);
    }
}

setInterval(gameLoop, 1000 / 60);

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});