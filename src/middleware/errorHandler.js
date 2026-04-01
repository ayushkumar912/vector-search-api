const logger = require('../utils/logger');

const STATUS_MAP = {
  VALIDATION_ERROR: 400,
  UNAUTHORIZED: 401,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  EMBEDDING_FAILED: 502,
  DATABASE_ERROR: 500,
};

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const code = err.code || 'INTERNAL_ERROR';
  const statusCode = err.statusCode ?? STATUS_MAP[code] ?? 500;
  const message = statusCode < 500 ? err.message : 'An internal error occurred';

  logger.error({
    err: {
      message: err.message,
      code,
      stack: err.stack,
    },
    method: req.method,
    path: req.path,
    statusCode,
  }, 'Request error');

  res.status(statusCode).json({ error: message, code });
}

module.exports = errorHandler;
