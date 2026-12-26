/**
 * Reproducible 50-client WebSocket fan-out + mid-stream disconnect/reconnect recovery stress test.
 *
 * Usage:
 *   WS_URL=ws://127.0.0.1:3001/ws MATCH_ID=demo CLIENTS=50 OBSERVE_MS=10000 node scripts/loadtest-ws.mjs
 */
import { WebSocket } from 'ws';

const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3001/ws';
const MATCH_ID = process.env.MATCH_ID || 'demo';
const CLIENTS = Number(process.env.CLIENTS || 50);
const DISCONNECT_SUBSET = Math.min(Number(process.env.DISCONNECT_SUBSET || 10), CLIENTS);
const OBSERVE_MS = Number(process.env.OBSERVE_MS || 10000);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function attachListeners(entry, ws) {
  ws.on('message', (raw) => {
    const receivedAt = Date.now();
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (msg.type !== 'ball' || typeof msg.seq !== 'number') return;

    if (entry.seen.has(msg.seq)) {
      entry.duplicates += 1;
      return;
    }
    entry.seen.add(msg.seq);
    entry.seqs.push(msg.seq);

    if (msg.timestamp) {
      const sentAt = new Date(msg.timestamp).getTime();
      if (Number.isFinite(sentAt)) {
        const latency = Math.max(0, receivedAt - sentAt);
        if (entry.firstBallTs !== null || latency < 2000) {
          entry.latenciesMs.push(latency);
        }
        entry.firstBallTs = receivedAt;
      }
    }
  });
}

async function connectClient(entry, since) {
  const ws = new WebSocket(`${WS_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`);
  attachListeners(entry, ws);
  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, 5000);
    ws.once('open', () => {
      entry.connected = true;
      clearTimeout(timeout);
      resolve();
    });
    ws.once('error', () => {
      clearTimeout(timeout);
      resolve();
    });
  });
  return ws;
}

async function run() {
  console.log(`Starting ${CLIENTS}-client WebSocket stress test against ${WS_URL}?matchId=${MATCH_ID}`);

  const stats = [];
  const sockets = [];

  for (let i = 0; i < CLIENTS; i++) {
    const entry = {
      id: i + 1,
      connected: false,
      reconnected: false,
      disconnectAtSeq: null,
      seqs: [],
      duplicates: 0,
      seen: new Set(),
      latenciesMs: [],
      firstBallTs: null,
    };
    stats.push(entry);
    sockets.push(await connectClient(entry, 0));
  }

  const connectedCount = stats.filter((s) => s.connected).length;
  console.log(`Connected clients: ${connectedCount}/${CLIENTS}. Phase 1 live fan-out...`);

  await new Promise((r) => setTimeout(r, Math.floor(OBSERVE_MS / 2)));

  // Phase 2: Disconnect subset temporarily while match continues firing
  console.log(`Temporarily disconnecting ${DISCONNECT_SUBSET} clients to verify missed-ball replay...`);
  for (let i = 0; i < DISCONNECT_SUBSET; i++) {
    const entry = stats[i];
    entry.disconnectAtSeq = entry.seqs.length ? Math.max(...entry.seqs) : 0;
    sockets[i].close();
  }

  await new Promise((r) => setTimeout(r, 3200));

  // Reconnect disconnected clients using their exact last received sequence number
  for (let i = 0; i < DISCONNECT_SUBSET; i++) {
    const entry = stats[i];
    sockets[i] = await connectClient(entry, entry.disconnectAtSeq);
    entry.reconnected = true;
  }

  // Wait for replay + final live deliveries
  await new Promise((r) => setTimeout(r, Math.max(2500, Math.floor(OBSERVE_MS / 2))));

  for (const ws of sockets) {
    ws.close();
  }

  const globalMax = Math.max(...stats.map((s) => (s.seqs.length ? Math.max(...s.seqs) : 0)), 0);
  const totalDuplicates = stats.reduce((sum, s) => sum + s.duplicates, 0);
  let missingAcrossClients = 0;
  let outOfOrderEvents = 0;
  let fullRecoveryCount = 0;

  for (const s of stats) {
    for (let i = 1; i < s.seqs.length; i++) {
      if (s.seqs[i] <= s.seqs[i - 1]) outOfOrderEvents += 1;
      if (s.seqs[i] > s.seqs[i - 1] + 1) {
        missingAcrossClients += s.seqs[i] - s.seqs[i - 1] - 1;
      }
    }
    if (s.reconnected && s.seqs.length === globalMax && s.duplicates === 0) {
      fullRecoveryCount += 1;
    }
  }

  const allLatencies = stats.flatMap((s) => s.latenciesMs).sort((a, b) => a - b);
  const summary = {
    clientsRequested: CLIENTS,
    clientsConnected: connectedCount,
    highestSeqObserved: globalMax,
    minBallsReceivedPerClient: Math.min(...stats.map((s) => s.seqs.length)),
    maxBallsReceivedPerClient: Math.max(...stats.map((s) => s.seqs.length)),
    totalDuplicates,
    missingDeliveriesBetweenSeqs: missingAcrossClients,
    outOfOrderEvents,
    latencyMs: {
      count: allLatencies.length,
      min: allLatencies[0] ?? 0,
      avg: allLatencies.length
        ? Math.round(allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length)
        : 0,
      p95: percentile(allLatencies, 95),
      max: allLatencies[allLatencies.length - 1] ?? 0,
    },
    disconnectReconnectRecovery: {
      clientsDisconnected: DISCONNECT_SUBSET,
      fullyRecoveredWithZeroGapsOrDupes: fullRecoveryCount,
    },
  };

  console.log('\n=== LOAD TEST RESULTS ===');
  console.log(JSON.stringify(summary, null, 2));
}

run().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
