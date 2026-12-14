const Notification = require('../models/Notification');
const User = require('../models/User');
const { emitTo, rooms } = require('../sockets');
const { sendEmail, layout } = require('./emailService');
const { escapeHtml } = require('../utils/format');

/**
 * Persists an in-app notification, pushes it instantly over Socket.IO and,
 * when `email` is provided, also sends an email. Never throws: notification
 * failures must not break the booking/payment flow that triggered them.
 */
const notify = async (userId, { type, title, message, link = '', data = {} }, email = null) => {
  try {
    const notification = await Notification.create({ user: userId, type, title, message, link, data });
    emitTo(rooms.user(userId), 'notification:new', notification.toObject());

    if (email) {
      const user = await User.findById(userId).select('email name');
      if (user) {
        const html = email.html || layout(title, `<p>Hi ${escapeHtml(user.name)},</p><p>${escapeHtml(message)}</p>${email.extraHtml || ''}`);
        await sendEmail({ to: user.email, subject: email.subject || title, text: `${message}`, html, attachments: email.attachments });
      }
    }
    return notification;
  } catch (error) {
    console.error('Unable to deliver notification:', error.message);
    return null;
  }
};

module.exports = { notify };
