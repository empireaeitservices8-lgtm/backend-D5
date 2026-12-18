import type { Server as SocketIOServer } from "socket.io";

let ioInstance: SocketIOServer | null = null;
const onlineSocketsByUser = new Map<string, Set<string>>();

export function setRealtimeServer(io: SocketIOServer | null): void {
  ioInstance = io;
  if (!io) {
    onlineSocketsByUser.clear();
  }
}

export function registerOnlineSocket(userId: string, socketId: string): boolean {
  let set = onlineSocketsByUser.get(userId);
  const wasOffline = !set || set.size === 0;
  if (!set) {
    set = new Set<string>();
    onlineSocketsByUser.set(userId, set);
  }
  set.add(socketId);
  return wasOffline;
}

export function unregisterOnlineSocket(userId: string, socketId: string): boolean {
  const set = onlineSocketsByUser.get(userId);
  if (!set) return false;
  set.delete(socketId);
  if (set.size === 0) {
    onlineSocketsByUser.delete(userId);
    return true;
  }
  return false;
}

export function isUserOnline(userId: string): boolean {
  const set = onlineSocketsByUser.get(userId);
  return Boolean(set && set.size > 0);
}

export function emitToUser(userId: string, event: string, payload: unknown): void {
  if (!ioInstance) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
}

export function emitToConversation(
  conversationId: string,
  event: string,
  payload: unknown
): void {
  if (!ioInstance) return;
  ioInstance.to(`conv:${conversationId}`).emit(event, payload);
}

