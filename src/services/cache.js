const Redis = require("ioredis");
const logger = require("../utils/logger");

const redis = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

redis.on("error", (err) => {
  logger.error({ err }, "Redis connection error");
});

async function cacheAside(key, fetcher, ttlSeconds = 86400) {
  const cached = await redis.get(key);
  if (cached !== null) {
    return { data: JSON.parse(cached), cached: true };
  }

  const data = await fetcher();
  await redis.set(key, JSON.stringify(data), "EX", ttlSeconds);
  return { data, cached: false };
}

async function deleteByPattern(pattern) {
  let cursor = "0";
  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      100,
    );
    cursor = nextCursor;
    if (keys.length > 0) {
      await redis.del(...keys);
    }
  } while (cursor !== "0");
}

async function ping() {
  return redis.ping();
}

module.exports = { redis, cacheAside, deleteByPattern, ping };
