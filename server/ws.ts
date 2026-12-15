import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { verifySessionToken, type SessionPayload } from './crypto.ts';

interface ConnectedClient {
  ws: WebSocket;
  user: SessionPayload;
}

class RealtimeHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, Set<ConnectedClient>>();
  private allClients = new Set<ConnectedClient>();

  attach(server: HttpServer) {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      let boundClient: ConnectedClient | null = null;

      const authTimeout = setTimeout(() => {
        if (!boundClient && ws.readyState === WebSocket.OPEN) {
          ws.close(4001, 'Authentication timeout');
        }
      }, 10000);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
          if (msg.type === 'auth' && typeof msg.token === 'string') {
            const payload = verifySessionToken(msg.token);
            if (!payload) {
              ws.send(JSON.stringify({ type: 'auth:error', message: 'Invalid session token' }));
              ws.close(4003, 'Invalid session');
              return;
            }
            clearTimeout(authTimeout);
            boundClient = { ws, user: payload };
            this.allClients.add(boundClient);
            if (!this.clients.has(payload.uid)) {
              this.clients.set(payload.uid, new Set());
            }
            this.clients.get(payload.uid)!.add(boundClient);
            ws.send(JSON.stringify({ type: 'auth:ok', uid: payload.uid, role: payload.role }));
          } else if (msg.type === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        } catch {
          // Ignore malformed frame
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimeout);
        if (boundClient) {
          this.allClients.delete(boundClient);
          const set = this.clients.get(boundClient.user.uid);
          if (set) {
            set.delete(boundClient);
            if (set.size === 0) this.clients.delete(boundClient.user.uid);
          }
        }
      });
    });
  }

  sendToUser(uid: string, event: string, payload: unknown) {
    const set = this.clients.get(uid);
    if (!set) return;
    const serialized = JSON.stringify({ type: event, payload, ts: Date.now() });
    for (const client of set) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  sendToRoles(roles: Array<'admin' | 'staff' | 'student'>, event: string, payload: unknown) {
    const serialized = JSON.stringify({ type: event, payload, ts: Date.now() });
    for (const client of this.allClients) {
      if (roles.includes(client.user.role) && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  broadcast(event: string, payload: unknown) {
    const serialized = JSON.stringify({ type: event, payload, ts: Date.now() });
    for (const client of this.allClients) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  getConnectedCount(): number {
    return this.allClients.size;
  }
}

export const realtimeHub = new RealtimeHub();
