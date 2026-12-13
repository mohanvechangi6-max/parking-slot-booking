import { io } from 'socket.io-client';

const apiUrl = import.meta.env.VITE_API_URL || (
  import.meta.env.DEV
    ? 'http://127.0.0.1:5000/api'
    : 'https://parking-slot-backend-pnvw.onrender.com/api'
);
const socketUrl = import.meta.env.VITE_SOCKET_URL || apiUrl.replace(/\/api\/?$/, '');

export const socket = io(socketUrl, {
  autoConnect: false,
  auth: {},
});

export const connectSocket = (token) => {
  socket.auth = token ? { token } : {};
  if (socket.connected) {
    socket.disconnect();
  }
  socket.connect();
};

export const disconnectSocket = () => {
  socket.disconnect();
};
