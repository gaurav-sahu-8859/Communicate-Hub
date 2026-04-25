import { io, type Socket } from "socket.io-client";

let socket: Socket | null = null;
let currentToken: string | null = null;

type TokenGetter = () => Promise<string | null>;

export function getSocket(): Socket | null {
  return socket;
}

export async function connectSocket(getToken: TokenGetter): Promise<Socket> {
  const token = await getToken();
  if (!token) {
    throw new Error("No auth token available for socket connection");
  }

  if (socket && currentToken === token) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }

  currentToken = token;
  socket = io({
    path: "/socket.io",
    transports: ["websocket", "polling"],
    auth: { token },
    autoConnect: true,
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
    currentToken = null;
  }
}
