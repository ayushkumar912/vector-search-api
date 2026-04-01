const { redis } = require('../services/cache');

const WINDOW_MS = 60 * 1000; // 60 seconds
const LIMIT = parseInt(process.env.RATE_LIMIT_RPM || '60', 10);

async function rateLimiter(req, res, next) {
  // /health is exempt from auth so also exempt from rate limiting
  if (req.path === '/health' && req.method === 'GET') {
    return next();
  }

  const apiKey = req.apiKey;
  if (!apiKey) return next(); 

  const key = `ratelimit:${apiKey}`;
  const now = Date.now();
  const windowStart = now - WINDOW_MS;

  const pipeline = redis.pipeline();
  pipeline.zadd(key, now, `${now}-${Math.random()}`); 
  pipeline.zremrangebyscore(key, '-inf', windowStart);
  pipeline.zcard(key);
  pipeline.expire(key, 60);
  const results = await pipeline.exec();

  const count = results[2][1]; 

  if (count > LIMIT) {
    res.set('Retry-After', '60');
    return res.status(429).json({ error: 'Rate limit exceeded', code: 'RATE_LIMITED' });
  }

  next();
}

module.exports = rateLimiter;
