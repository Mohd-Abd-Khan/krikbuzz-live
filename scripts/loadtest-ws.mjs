/**
 * Reproducible 50-client WebSocket fan-out & reconnect replay load test.
 *
 * Usage:
 *   WS_URL=ws://127.0.0.1:3001/ws MATCH_ID=demo CLIENTS=50 OBSERVE_MS=10000 node scripts/loadtest-ws.mjs
 */
import { WebSocket } from 'ws';

const WS_URL = process.env.WS_URL || 'ws://127.0.0.1:3001/ws';
const MATCH_ID = process.env.MATCH_ID || 'demo';
const CLIENTS = Number(process.env.CLIENTS || 50);
const OBSERVE_MS = Number(process.env.OBSERVE_MS || 10000);

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

async function run() {
  console.log(`Starting ${CLIENTS}-client WebSocket load test against ${WS_URL}?matchId=${MATCH_ID}`);

  const stats = [];
  const clients = [];

  for (let i = 0; i < CLIENTS; i++) {
    const entry = {
      id: i + 1,
      connected: false,
      seqs: [],
      duplicates: 0,
      seen: new Set(),
      latenciesMs: [],
      firstBallTs: null,
    };
    stats.push(entry);

    const ws = new WebSocket(`${WS_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=0`);
    clients.push(ws);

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

  const connectedCount = stats.filter((s) => s.connected).length;
  console.log(`Connected clients: ${connectedCount}/${CLIENTS}. Observing live fan-out for ${OBSERVE_MS}ms...`);

  await new Promise((r) => setTimeout(r, OBSERVE_MS));

  // Verify reconnection replay using client #1
  const sampleBefore = stats[0];
  const lastSeqSeen = sampleBefore.seqs.length > 0 ? Math.max(...sampleBefore.seqs) : 0;
  const replayFrom = Math.max(0, lastSeqSeen - 3);
  const replayedSeqs = [];

  await new Promise((resolve) => {
    const rws = new WebSocket(`${WS_URL}?matchId=${encodeURIComponent(MATCH_ID)}&since=${replayFrom}`);
    const timer = setTimeout(() => {
      rws.close();
      resolve();
    }, 2000);
    rws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          replayedSeqs.push(msg.seq);
        }
        if (msg.type === 'connected') {
          clearTimeout(timer);
          rws.close();
          resolve();
        }
      } catch {
        // Ignore
      }
    });
  });

  // Clean close
  for (const ws of clients) {
    ws.close();
  }

  // Compute global sequence gap/duplicate metrics
  const maxSeqs = stats.map((s) => (s.seqs.length ? Math.max(...s.seqs) : 0));
  const globalMax = Math.max(...maxSeqs, 0);
  const totalDuplicates = stats.reduce((sum, s) => sum + s.duplicates, 0);
  let missingAcrossClients = 0;
  let outOfOrderClients = 0;

  for (const s of stats) {
    for (let i = 1; i < s.seqs.length; i++) {
      if (s.seqs[i] <= s.seqs[i - 1]) outOfOrderClients += 1;
      if (s.seqs[i] > s.seqs[i - 1] + 1) {
        missingAcrossClients += s.seqs[i] - s.seqs[i - 1] - 1;
      }
    }
  }

  const allLatencies = stats.flatMap((s) => s.latenciesMs).sort((a, b) => a - b);
  const summary = {
    clientsRequested: CLIENTS,
    clientsConnected: connectedCount,
    observeWindowMs: OBSERVE_MS,
    highestSeqObserved: globalMax,
    minBallsReceivedPerClient: Math.min(...stats.map((s) => s.seqs.length)),
    maxBallsReceivedPerClient: Math.max(...stats.map((s) => s.seqs.length)),
    totalDuplicates,
    missingDeliveriesBetweenSeqs: missingAcrossClients,
    outOfOrderEvents: outOfOrderClients,
    latencyMs: {
      count: allLatencies.length,
      min: allLatencies[0] ?? 0,
      avg: allLatencies.length
        ? Math.round(allLatencies.reduce((a, b) => a + b, 0) / allLatencies.length)
        : 0,
      p95: percentile(allLatencies, 95),
      max: allLatencies[allLatencies.length - 1] ?? 0,
    },
    reconnectReplayCheck: {
      reconnectedFromSeq: replayFrom,
      replayedSeqs,
      expectedMinSeq: replayFrom + 1,
      strictlyAscendingNoDupes:
        replayedSeqs.every((v, idx, arr) => idx === 0 || v > arr[idx - 1]) &&
        new Set(replayedSeqs).size === replayedSeqs.length,
    },
  };

  console.log('\n=== LOAD TEST RESULTS ===');
  console.log(JSON.stringify(summary, null, 2));
}

run().catch((err) => {
  console.error('Load test failed:', err);
  process.exit(1);
});
