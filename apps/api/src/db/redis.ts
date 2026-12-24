import { Redis } from "ioredis";

export function createRedis(redisUrl: string): Redis {
  const redis = new Redis(redisUrl, {
    // Queue commands while (re)connecting so requests right after startup are
    // counted by the rate limiter instead of failing open, but never wait long:
    // commandTimeout bounds every call, so a Redis outage degrades quickly.
    enableOfflineQueue: true,
    maxRetriesPerRequest: 1,
    commandTimeout: 1_000,
    connectTimeout: 5_000,
  });
  redis.on("error", (err) => {
    console.error("[redis] connection error:", err.message);
  });
  return redis;
}
