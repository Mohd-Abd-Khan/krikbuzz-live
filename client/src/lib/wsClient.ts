export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface WsClientHandlers {
  onMessage: (event: Record<string, unknown>) => void;
  onStatusChange: (state: ConnectionState, attempt: number) => void;
}

/**
 * Resilient WebSocket client implementing automatic reconnection with exact
 * sequence-number recovery (`/ws?matchId=<id>&since=<lastSeq>`).
 */
export class MatchWebSocketClient {
  private readonly matchId: string;
  private readonly handlers: WsClientHandlers;
  private socket: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private attempt = 0;
  private closedByUser = false;
  private lastSeq = 0;

  constructor(matchId: string, initialSeq: number, handlers: WsClientHandlers) {
    this.matchId = matchId;
    this.lastSeq = Math.max(0, initialSeq);
    this.handlers = handlers;
  }

  public setLastSeq(seq: number): void {
    if (seq > this.lastSeq) {
      this.lastSeq = seq;
    }
  }

  public getLastSeq(): number {
    return this.lastSeq;
  }

  public connect(): void {
    if (this.closedByUser) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(this.matchId)}&since=${this.lastSeq}`;

    this.handlers.onStatusChange(this.attempt === 0 ? 'connecting' : 'reconnecting', this.attempt);

    const ws = new WebSocket(url);
    this.socket = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.handlers.onStatusChange('live', 0);
      this.startPing();
    };

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(String(evt.data)) as Record<string, unknown>;
        if (data.type === 'ball' && typeof data.seq === 'number') {
          this.setLastSeq(data.seq);
        }
        this.handlers.onMessage(data);
      } catch {
        // Ignore malformed messages
      }
    };

    ws.onclose = () => {
      this.stopPing();
      this.socket = null;
      if (this.closedByUser) return;
      if (!navigator.onLine) {
        this.handlers.onStatusChange('offline', this.attempt);
      } else {
        this.handlers.onStatusChange('reconnecting', this.attempt + 1);
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // Close handler will trigger backoff reconnect
    };
  }

  public disconnect(): void {
    this.closedByUser = true;
    this.stopPing();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closedByUser || this.reconnectTimer !== null) return;
    this.attempt += 1;
    const delay = Math.min(8000, 600 * Math.pow(1.6, Math.min(this.attempt, 6)));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.socket.send('ping');
      }
    }, 20000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
