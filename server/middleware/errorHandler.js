const multer = require('multer');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const notFound = (req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.method} ${req.originalUrl} not found.` });
};

// eslint-disable-next-line no-unused-vars
const errorHandler = (error, req, res, next) => {
  let status = 500;
  let message = 'Something went wrong on our side. Please try again.';
  let code = 'SERVER_ERROR';
  let details;

  if (error instanceof AppError) {
    ({ statusCode: status, message, code = 'ERROR', details } = error);
  } else if (error.name === 'ValidationError') {
    status = 400;
    code = 'VALIDATION_ERROR';
    message = Object.values(error.errors)[0]?.message || 'Invalid input.';
  } else if (error.name === 'CastError') {
    status = 400;
    code = 'INVALID_ID';
    message = 'Invalid identifier.';
  } else if (error.code === 11000) {
    status = 409;
    code = 'DUPLICATE';
    const field = Object.keys(error.keyPattern || error.keyValue || {})[0] || 'value';
    message = field === 'email'
      ? 'An account with this email already exists.'
      : field === 'phone'
        ? 'An account with this phone number already exists.'
        : `This ${field} is already in use.`;
  } else if (error instanceof multer.MulterError) {
    status = 400;
    code = 'UPLOAD_ERROR';
    message = error.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be 5 MB or smaller.' : error.message;
  } else if (error.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON.';
  }

  if (status >= 500 && !env.isTest) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
  }

  res.status(status).json({ success: false, code, message, ...(details ? { details } : {}) });
};

module.exports = { notFound, errorHandler };
