const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { resolveUserFromToken } = require('../middleware/auth');

let io = null;

const rooms = {
  user: (id) => `user:${id}`,
  owner: (id) => `owner:${id}`,
  parking: (id) => `parking:${id}`,
  admins: 'admins',
};

const initSocket = (httpServer, corsOrigin) => {
  io = new Server(httpServer, { cors: { origin: corsOrigin, credentials: true } });

  // Anonymous visitors may connect to receive public availability updates.
  // Authenticated sockets additionally join their private rooms.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next();
    try {
      socket.data.user = await resolveUserFromToken(token);
      return next();
    } catch (error) {
      return next(new Error(error.message || 'Authentication failed.'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    if (user) {
      socket.join(rooms.user(user._id));
      if (user.role === 'owner') socket.join(rooms.owner(user._id));
      if (user.role === 'admin') socket.join(rooms.admins);
    }

    socket.on('parking:watch', (parkingId) => {
      if (mongoose.isValidObjectId(parkingId)) socket.join(rooms.parking(parkingId));
    });
    socket.on('parking:unwatch', (parkingId) => {
      if (mongoose.isValidObjectId(parkingId)) socket.leave(rooms.parking(parkingId));
    });
  });

  return io;
};

const getIO = () => io;

const emitTo = (room, event, payload) => {
  if (io) io.to(room).emit(event, payload);
};

const broadcast = (event, payload) => {
  if (io) io.emit(event, payload);
};

const closeSocket = async () => {
  if (io) {
    await new Promise((resolve) => { io.close(() => resolve()); });
    io = null;
  }
};

module.exports = { initSocket, getIO, emitTo, broadcast, rooms, closeSocket };
