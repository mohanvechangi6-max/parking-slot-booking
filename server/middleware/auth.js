const User = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyAuthToken } = require('../utils/tokens');

// Resolves a JWT into an active user, or throws an AppError.
const resolveUserFromToken = async (token) => {
  let decoded;
  try {
    decoded = verifyAuthToken(token);
  } catch {
    throw new AppError(401, 'Your session has expired. Please log in again.', 'INVALID_TOKEN');
  }
  const user = await User.findById(decoded.id).select('+tokenVersion');
  if (!user || (user.tokenVersion || 0) !== (decoded.v || 0)) {
    throw new AppError(401, 'Your session is no longer valid. Please log in again.', 'INVALID_TOKEN');
  }
  if (user.status === 'suspended') {
    throw new AppError(403, 'This account has been suspended. Contact support.', 'ACCOUNT_SUSPENDED');
  }
  if (!user.isEmailVerified) {
    throw new AppError(403, 'Verify your email address to continue.', 'EMAIL_NOT_VERIFIED');
  }
  return user;
};

const protect = async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    throw new AppError(401, 'Please log in to continue.', 'NO_TOKEN');
  }
  req.user = await resolveUserFromToken(header.slice(7));
  next();
};

// Attaches req.user when a valid token is present, but never rejects.
const optionalAuth = async (req, res, next) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      req.user = await resolveUserFromToken(header.slice(7));
    } catch {
      req.user = null;
    }
  }
  next();
};

// Role-based access control: authorize('owner', 'admin')
const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    throw new AppError(403, 'You do not have permission to perform this action.', 'FORBIDDEN');
  }
  next();
};

module.exports = { protect, optionalAuth, authorize, resolveUserFromToken };
