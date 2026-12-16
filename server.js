const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { GameEngine } = require('./src/gameEngine');
const { attachWebSocketServer } = require('./src/wsServer');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const QUESTIONS_FILE = path.join(__dirname, 'questions', 'sample-questions.json');

const questions = JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf8'));
const engine = new GameEngine(questions);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const hostClients = new Set();
const playerClients = new Map(); // client -> playerId

function getLocalLanIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function broadcastState() {
  const hostPayload = {
    type: 'state:host',
    data: engine.getPublicState(),
    lanUrl: `http://${getLocalLanIp()}:${PORT}/player.html`
  };
  for (const client of hostClients) {
    client.send(hostPayload);
  }
  for (const [client, playerId] of playerClients.entries()) {
    client.send({
      type: 'state:player',
      data: engine.getPlayerState(playerId)
    });
  }
}

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];
  let filePath = path.join(PUBLIC_DIR, cleanUrl === '/' ? 'host.html' : cleanUrl);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

attachWebSocketServer(server, client => {
  client.onMessage = msg => {
    const { type, payload = {} } = msg;

    if (type === 'host:connect') {
      hostClients.add(client);
      client.send({
        type: 'state:host',
        data: engine.getPublicState(),
        lanUrl: `http://${getLocalLanIp()}:${PORT}/player.html`
      });
      return;
    }

    if (type === 'host:control') {
      const { action } = payload;
      if (action === 'START_QUESTION') {
        engine.startQuestion(engine.currentQuestionIndex < 0 ? 0 : engine.currentQuestionIndex);
      } else if (action === 'LOCK_QUESTION') {
        engine.lockQuestion();
      } else if (action === 'NEXT_QUESTION') {
        engine.finishOrNext();
      }
      broadcastState();
      return;
    }

    if (type === 'host:aruco_roster') {
      engine.registerArucoRoster(payload.roster || []);
      broadcastState();
      return;
    }

    if (type === 'host:aruco_scan') {
      const updated = engine.recordArucoDetections(payload.detections || []);
      if (updated > 0) broadcastState();
      return;
    }

    if (type === 'host:eliminate') {
      const res = engine.eliminateBottomPercent(payload.percent);
      for (const hc of hostClients) {
        hc.send({ type: 'event:eliminated', data: res });
      }
      broadcastState();
      return;
    }

    if (type === 'host:revive') {
      const revived = engine.revivePlayers(payload.count || 1);
      for (const hc of hostClients) {
        hc.send({ type: 'event:revived', data: revived });
      }
      broadcastState();
      return;
    }

    if (type === 'player:join') {
      const player = engine.joinPlayer({ name: payload.name, token: payload.token });
      playerClients.set(client, player.id);
      broadcastState();
      return;
    }

    if (type === 'player:submit') {
      const playerId = playerClients.get(client);
      if (!playerId) return;
      const result = engine.submitAnswer(playerId, payload);
      client.send({ type: 'event:submit_ack', data: { ok: result.ok, reason: result.reason } });
      broadcastState();
    }
  };

  client.onClose = () => {
    hostClients.delete(client);
    const playerId = playerClients.get(client);
    if (playerId) {
      const p = engine.players.get(playerId);
      if (p) p.connected = false;
      playerClients.delete(client);
      broadcastState();
    }
  };
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalLanIp();
  console.log('====================================================');
  console.log('  DAU TRUONG TRI THUC - OFFLINE LAN & ARUCO SERVER  ');
  console.log('====================================================');
  console.log(`  Giao dien Giao vien : http://localhost:${PORT}/host.html`);
  console.log(`  Link Hoc sinh (LAN) : http://${ip}:${PORT}/player.html`);
  console.log(`  In the ma ArUco     : http://localhost:${PORT}/aruco-generator.html`);
  console.log('====================================================');
});
