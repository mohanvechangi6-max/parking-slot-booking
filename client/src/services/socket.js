import { io } from 'socket.io-client';
import { SOCKET_URL } from './api';

export const socket = io(SOCKET_URL, { autoConnect: false, transports: ['websocket', 'polling'] });

// (Re)connects with the current token so the server can place the socket in
// the user's private rooms. Anonymous sockets still receive public availability.
export const connectSocket = (token) => {
  socket.auth = token ? { token } : {};
  if (socket.connected) socket.disconnect();
  socket.connect();
};

export const disconnectSocket = () => socket.disconnect();
