const Admin = require('../models/Admin');
const Booking = require('../models/Booking');
const Complaint = require('../models/Complaint');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { escapeRegex } = require('../utils/format');
const { generateBookingCode } = require('../utils/tokens');
const { notify } = require('../services/notificationService');

const STATUS_LABEL = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };

const populate = (query) => query
  .populate('user', 'name email phone role')
  .populate('booking', 'bookingCode status startTime endTime vehicleNumber slotNumber')
  .populate('parking', 'name address')
  .populate('messages.author', 'name role');

const isRaiser = (complaint, user) => String(complaint.user?._id || complaint.user) === String(user._id);

const loadVisible = async (id, user) => {
  const complaint = await populate(Complaint.findById(id));
  // 404 rather than 403 so ticket ids cannot be probed.
  if (!complaint || (!isRaiser(complaint, user) && user.role !== 'admin')) throw new AppError(404, 'Complaint not found.');
  return complaint;
};

const notifyAdmins = async (payload) => {
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  admins.forEach((admin) => notify(admin._id, payload));
};

const create = async (req, res) => {
  const { category, subject, message, bookingId } = req.body;
  let booking = null;
  if (bookingId) {
    booking = await Booking.findById(bookingId).select('user owner parking bookingCode');
    const linked = booking && (String(booking.user) === String(req.user._id) || String(booking.owner) === String(req.user._id));
    if (!linked) throw new AppError(404, 'Booking not found.', 'NOT_FOUND', { field: 'bookingId' });
  }
  const complaint = await Complaint.create({
    ticketCode: generateBookingCode().replace(/^PB-/, 'CMP-'),
    user: req.user._id,
    raisedByRole: req.user.role,
    category,
    subject,
    booking: booking?._id || null,
    parking: booking?.parking || null,
    messages: [{ author: req.user._id, authorRole: req.user.role, body: message }],
  });
  notifyAdmins({
    type: 'complaint',
    title: `New complaint ${complaint.ticketCode}`,
    message: `${req.user.name} reported: ${subject}`,
    link: '/admin/complaints',
    data: { complaintId: complaint._id },
  });
  notify(req.user._id, {
    type: 'complaint',
    title: `Complaint ${complaint.ticketCode} received`,
    message: 'Our support team will review it and reply here. You will be notified of every update.',
    link: req.user.role === 'owner' ? '/owner/support' : '/dashboard/support',
    data: { complaintId: complaint._id },
  }, { subject: `We received your complaint ${complaint.ticketCode}` });
  res.status(201).json({ success: true, complaint: await populate(Complaint.findById(complaint._id)) });
};

const listMine = async (req, res) => {
  const { status, page, limit } = req.validatedQuery;
  const filter = { user: req.user._id, ...(status ? { status } : {}) };
  const [complaints, total] = await Promise.all([
    populate(Complaint.find(filter)).sort({ lastActivityAt: -1 }).skip((page - 1) * limit).limit(limit),
    Complaint.countDocuments(filter),
  ]);
  res.json({ success: true, total, page, pages: Math.ceil(total / limit), complaints });
};

const getOne = async (req, res) => {
  res.json({ success: true, complaint: await loadVisible(req.params.id, req.user) });
};

const addMessage = async (req, res) => {
  const complaint = await loadVisible(req.params.id, req.user);
  if (complaint.status === 'closed') throw new AppError(400, 'This complaint is closed. Open a new one if you still need help.', 'COMPLAINT_CLOSED');
  const fromAdmin = req.user.role === 'admin';
  let nextStatus = complaint.status;
  if (fromAdmin && complaint.status === 'open') nextStatus = 'in_progress';
  if (!fromAdmin && complaint.status === 'resolved') nextStatus = 'open'; // the customer says it is not fixed

  // Atomic push so simultaneous replies are never lost.
  await Complaint.updateOne({ _id: complaint._id, status: { $ne: 'closed' } }, {
    $push: { messages: { author: req.user._id, authorRole: req.user.role, body: req.body.message } },
    $set: { status: nextStatus, lastActivityAt: new Date(), ...(nextStatus === 'open' ? { resolvedAt: null } : {}) },
  });

  if (fromAdmin) {
    await Admin.log(req.user._id, 'complaint_reply', 'Complaint', complaint._id, complaint.ticketCode);
    notify(complaint.user._id, {
      type: 'complaint',
      title: `Reply on ${complaint.ticketCode}`,
      message: req.body.message.slice(0, 300),
      link: complaint.raisedByRole === 'owner' ? '/owner/support' : '/dashboard/support',
      data: { complaintId: complaint._id },
    }, { subject: `ParkBay support replied to ${complaint.ticketCode}` });
  } else {
    notifyAdmins({
      type: 'complaint',
      title: `Customer replied on ${complaint.ticketCode}`,
      message: req.body.message.slice(0, 300),
      link: '/admin/complaints',
      data: { complaintId: complaint._id },
    });
  }
  res.status(201).json({ success: true, complaint: await loadVisible(complaint._id, req.user) });
};

// ------------------------------------------------------------------ admin
const adminList = async (req, res) => {
  const { status, q, page, limit } = req.validatedQuery;
  const filter = status ? { status } : {};
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ ticketCode: rx }, { subject: rx }];
  }
  const [complaints, total, byStatus] = await Promise.all([
    populate(Complaint.find(filter)).sort({ lastActivityAt: -1 }).skip((page - 1) * limit).limit(limit),
    Complaint.countDocuments(filter),
    Complaint.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  res.json({
    success: true,
    total,
    page,
    pages: Math.ceil(total / limit),
    counts: Object.fromEntries(byStatus.map((row) => [row._id, row.count])),
    complaints,
  });
};

const adminSetStatus = async (req, res) => {
  const { status, note } = req.body;
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) throw new AppError(404, 'Complaint not found.');
  complaint.status = status;
  complaint.lastActivityAt = new Date();
  complaint.resolvedAt = ['resolved', 'closed'].includes(status) ? (complaint.resolvedAt || new Date()) : null;
  if (note) complaint.messages.push({ author: req.user._id, authorRole: 'admin', body: note });
  await complaint.save();
  await Admin.log(req.user._id, `complaint_${status}`, 'Complaint', complaint._id, note || complaint.ticketCode);
  notify(complaint.user, {
    type: 'complaint',
    title: `${complaint.ticketCode}: ${STATUS_LABEL[status]}`,
    message: note || `Your complaint "${complaint.subject}" is now ${STATUS_LABEL[status].toLowerCase()}.`,
    link: complaint.raisedByRole === 'owner' ? '/owner/support' : '/dashboard/support',
    data: { complaintId: complaint._id },
  }, ['resolved', 'closed'].includes(status) ? { subject: `Complaint ${complaint.ticketCode} ${STATUS_LABEL[status].toLowerCase()}` } : null);
  res.json({ success: true, complaint: await populate(Complaint.findById(complaint._id)) });
};

module.exports = { create, listMine, getOne, addMessage, adminList, adminSetStatus };
