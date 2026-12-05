import { Server as HttpServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';

let io: SocketIOServer | null = null;

export function initSocket(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
  });

  io.on('connection', (socket) => {
    socket.on('join:request', (quoteRequestId: string) => {
      if (quoteRequestId) socket.join(`request:${quoteRequestId}`);
    });
    socket.on('join:user', (userId: string) => {
      if (userId) socket.join(`user:${userId}`);
    });
  });

  return io;
}

export function getIO(): SocketIOServer | null {
  return io;
}
