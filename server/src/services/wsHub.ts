import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { URL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { BallModel } from '../db/models/Ball.js';
import { logger } from '../utils/logger.js';
import { redisPubSub } from './redisPubSub.js';
import { serializeBall } from './scoring.js';

export interface WsOutgoingEvent {
  type: string;
  seq?: number;
  [key: string]: unknown;
}

interface ClientState {
  socket: WebSocket;
  matchId: string;
  isAlive: boolean;
  replaying: boolean;
  lastSentSeq: number;
  buffer: WsOutgoingEvent[];
}

const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB backpressure guard
const HEARTBEAT_INTERVAL_MS = 25_000;

/**
 * Race-safe native WebSocket hub mounted on exact path `/ws`.
 *
 * Connection format: `/ws?matchId=<id>&since=<seq>`
 *
 * Race-free subscribe-and-replay guarantee:
 * 1. Register client in `replaying = true` state with an empty buffer BEFORE hitting MongoDB.
 * 2. Live broadcasts arriving during the DB query are buffered per-client.
 * 3. Historical deliveries with `seq > since` are sent in ascending `seq` order.
 * 4. Buffered events are synchronously flushed, skipping any ball with `seq <= lastSentSeq`.
 * 5. Client flips to `replaying = false`; future broadcasts go directly with no gap or duplicate.
 */
class WebSocketHub {
  private wss: WebSocketServer | null = null;
  private rooms = new Map<string, Set<ClientState>>();
  private heartbeatTimer: NodeJS.Timeout | null = null;

  public attach(server: HttpServer): void {
    if (this.wss) return;

    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 64 * 1024,
      perMessageDeflate: false, // Lower CPU and latency during high fan-out
    });

    this.wss.on('connection', (socket, req) => {
      void this.handleConnection(socket, req);
    });

    this.wss.on('error', (err) => {
      logger.error('WebSocketServer error', { error: err.message });
    });

    this.heartbeatTimer = setInterval(() => this.runHeartbeat(), HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();

    void redisPubSub.initialize((matchId, payload) => {
      this.broadcastLocal(matchId, payload as WsOutgoingEvent);
    });

    logger.info('WebSocket hub attached on /ws');
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    await redisPubSub.close();

    if (this.wss) {
      for (const room of this.rooms.values()) {
        for (const client of room) {
          client.socket.terminate();
        }
      }
      this.rooms.clear();
      await new Promise<void>((resolve) => {
        this.wss!.close(() => resolve());
      });
      this.wss = null;
    }
  }

  public getClientCount(matchId?: string): number {
    if (matchId) {
      return this.rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) {
      total += room.size;
    }
    return total;
  }

  public broadcast(matchId: string, event: WsOutgoingEvent): void {
    this.broadcastLocal(matchId, event);
    redisPubSub.publish(matchId, event);
  }

  private broadcastLocal(matchId: string, event: WsOutgoingEvent): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const serialized = JSON.stringify(event);
    const eventSeq = event.type === 'ball' && typeof event.seq === 'number' ? event.seq : null;

    for (const client of room) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        continue;
      }

      if (client.replaying) {
        client.buffer.push(event);
        continue;
      }

      if (eventSeq !== null) {
        if (eventSeq <= client.lastSentSeq) {
          continue;
        }
        client.lastSentSeq = eventSeq;
      }

      this.safeSendRaw(client, serialized);
    }
  }

  private async handleConnection(socket: WebSocket, req: IncomingMessage): Promise<void> {
    const parsedUrl = new URL(req.url || '/ws', 'http://localhost');
    const matchId = (parsedUrl.searchParams.get('matchId') || 'demo').trim();
    const rawSince = parsedUrl.searchParams.get('since');
    const sinceNum = rawSince !== null ? Number(rawSince) : 0;
    const since = Number.isFinite(sinceNum) && sinceNum >= 0 ? Math.floor(sinceNum) : 0;

    if (!matchId || matchId.length > 80) {
      socket.close(1008, 'Invalid matchId');
      return;
    }

    const client: ClientState = {
      socket,
      matchId,
      isAlive: true,
      replaying: true,
      lastSentSeq: since,
      buffer: [],
    };

    this.addClient(client);

    socket.on('pong', () => {
      client.isAlive = true;
    });

    socket.on('message', (data) => {
      // Lightweight client ping support (application-level heartbeat)
      const text = data.toString();
      if (text === 'ping') {
        this.safeSendRaw(client, JSON.stringify({ type: 'pong', ts: Date.now() }));
      }
    });

    socket.on('close', () => {
      this.removeClient(client);
    });

    socket.on('error', () => {
      this.removeClient(client);
    });

    try {
      // Fetch missed deliveries strictly after `since`, ordered ascending by `seq`
      const query = { matchId, seq: { $gt: since } };
      const missedDocs = await BallModel.find(query).sort({ seq: 1 }).lean();

      if (socket.readyState !== WebSocket.OPEN) {
        this.removeClient(client);
        return;
      }

      // Send historical replay
      for (const doc of missedDocs) {
        if (doc.seq > client.lastSentSeq) {
          const serializedBall = serializeBall(doc);
          const payload: WsOutgoingEvent = {
            type: 'ball',
            ...serializedBall,
          };
          this.safeSendRaw(client, JSON.stringify(payload));
          client.lastSentSeq = doc.seq;
        }
      }

      // Synchronously drain buffered live events arriving during replay without duplicates
      const pending = client.buffer.splice(0, client.buffer.length);
      pending.sort((a, b) => {
        if (a.type === 'ball' && b.type === 'ball' && typeof a.seq === 'number' && typeof b.seq === 'number') {
          return a.seq - b.seq;
        }
        return 0;
      });

      for (const evt of pending) {
        if (evt.type === 'ball' && typeof evt.seq === 'number') {
          if (evt.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = evt.seq;
        }
        this.safeSendRaw(client, JSON.stringify(evt));
      }

      client.replaying = false;

      // Inform client that replay finished and live streaming is active
      this.safeSendRaw(
        client,
        JSON.stringify({
          type: 'connected',
          matchId,
          replayed: missedDocs.length,
          lastSeq: client.lastSentSeq,
        }),
      );
    } catch (err) {
      logger.error('WebSocket replay failed', {
        matchId,
        since,
        error: err instanceof Error ? err.message : String(err),
      });
      client.replaying = false;
      this.safeSendRaw(
        client,
        JSON.stringify({
          type: 'error',
          message: 'Failed to replay missed deliveries',
        }),
      );
    }
  }

  private addClient(client: ClientState): void {
    let room = this.rooms.get(client.matchId);
    if (!room) {
      room = new Set<ClientState>();
      this.rooms.set(client.matchId, room);
    }
    room.add(client);
  }

  private removeClient(client: ClientState): void {
    const room = this.rooms.get(client.matchId);
    if (!room) return;
    room.delete(client);
    if (room.size === 0) {
      this.rooms.delete(client.matchId);
    }
  }

  private safeSendRaw(client: ClientState, raw: string): void {
    if (client.socket.readyState !== WebSocket.OPEN) {
      this.removeClient(client);
      return;
    }
    if (client.socket.bufferedAmount > MAX_BUFFERED_BYTES) {
      logger.warn('Dropping slow WebSocket client due to backpressure', {
        matchId: client.matchId,
        bufferedAmount: client.socket.bufferedAmount,
      });
      client.socket.terminate();
      this.removeClient(client);
      return;
    }
    client.socket.send(raw, (err) => {
      if (err) {
        this.removeClient(client);
      }
    });
  }

  private runHeartbeat(): void {
    for (const room of this.rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          client.socket.terminate();
          this.removeClient(client);
          continue;
        }
        client.isAlive = false;
        if (client.socket.readyState === WebSocket.OPEN) {
          client.socket.ping();
        }
      }
    }
  }
}

export const wsHub = new WebSocketHub();
