import { Redis } from "ioredis";

export function createRedis(redisUrl: string): Redis {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
  });
  redis.on("error", (err) => {
    console.error("[redis] connection error:", err.message);
  });
  return redis;
}
