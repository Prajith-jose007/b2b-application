import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { z } from 'zod';
import { Database } from '../../common/db';
import { hash } from '../../common/http';
@Injectable()
export class MessageHub implements OnModuleDestroy {
  private io?: Server;
  constructor(@Inject(Database) private db: Database) {}
  attach(server: HttpServer, origins: string[]) {
    this.io = new Server(server, {
      path: '/api/socket.io',
      addTrailingSlash: false,
      cors: { origin: origins, credentials: true },
      maxHttpBufferSize: 16384,
    });
    const ns = this.io.of('/messages');
    ns.use(async (socket, next) => {
      try {
        const bearer =
          typeof socket.handshake.auth.token === 'string' ? socket.handshake.auth.token : null;
        const origin = socket.handshake.headers.origin;
        if ((origin && !origins.includes(origin)) || (!origin && !bearer)) throw new Error();
        const cookie = socket.handshake.headers.cookie
          ?.split(';')
          .find((v) => v.trim().startsWith('roam_session='))
          ?.trim()
          .slice('roam_session='.length);
        const token = bearer || cookie;
        if (!token) throw new Error();
        const session = await this.db.session.findUnique({
          where: { tokenHash: hash(token) },
          include: { user: true },
        });
        if (!session || session.expiresAt < new Date() || !session.user.active) throw new Error();
        socket.data = { userId: session.userId, sessionId: session.id };
        next();
      } catch {
        next(new Error('Authentication required.'));
      }
    });
    ns.on('connection', (socket) => {
      socket.on('conversation.join', async (rawId: unknown, ack?: (value: unknown) => void) => {
        try {
          const id = z.uuid().parse(rawId);
          const session = await this.db.session.findFirst({
            where: {
              id: socket.data.sessionId,
              expiresAt: { gt: new Date() },
              user: { active: true },
            },
          });
          if (!session) throw new Error();
          const c = await this.db.conversation.findFirst({
            where: {
              id,
              booking: { OR: [{ guestId: session.userId }, { hostId: session.userId }] },
            },
          });
          if (!c) throw new Error();
          await socket.join(id);
          ack?.({ ok: true });
        } catch {
          ack?.({ error: 'Conversation unavailable.' });
        }
      });
    });
  }
  async publish(conversationId: string) {
    if (!this.io) return;
    const sockets = await this.io.of('/messages').in(conversationId).fetchSockets();
    for (const socket of sockets) {
      const session = await this.db.session.findFirst({
        where: { id: socket.data.sessionId, expiresAt: { gt: new Date() }, user: { active: true } },
      });
      if (!session) {
        socket.disconnect(true);
        continue;
      }
      socket.emit('message.created', { conversationId });
    }
  }
  async onModuleDestroy() {
    await this.io?.close();
  }
}
