const Notification = require('../models/Notification');

const list = async (req, res) => {
  const { page, limit, unread } = req.validatedQuery;
  const filter = { user: req.user._id, ...(unread ? { read: false } : {}) };
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, read: false }),
  ]);
  res.json({ success: true, total, page, unreadCount, notifications });
};

const markRead = async (req, res) => {
  await Notification.updateOne({ _id: req.params.id, user: req.user._id }, { $set: { read: true, readAt: new Date() } });
  res.json({ success: true });
};

const markAllRead = async (req, res) => {
  await Notification.updateMany({ user: req.user._id, read: false }, { $set: { read: true, readAt: new Date() } });
  res.json({ success: true });
};

module.exports = { list, markRead, markAllRead };
