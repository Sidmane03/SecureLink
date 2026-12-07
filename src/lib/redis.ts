import "server-only";

import { Redis } from "@upstash/redis";
import { redisConfig } from "./config";
import { unavailable } from "./http";
import type { LinkStore } from "./shortener";

// Require the same mapping that was validated before incrementing. Match its remaining lifetime atomically.
const COUNT_REDIRECT = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
local ttl = redis.call('PTTL', KEYS[1])
if ttl <= 0 then return 0 end
redis.call('INCR', KEYS[2])
redis.call('PEXPIRE', KEYS[2], ttl)
return 1
`;

export function redisClient() {
  return new Redis({
    ...redisConfig(),
    automaticDeserialization: false,
    enableAutoPipelining: false,
    // A write can have succeeded before its response was lost. Never retry it automatically.
    retry: false,
    signal: () => AbortSignal.timeout(4000),
  });
}

async function storageCall<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch {
    console.error("SecureLink: the Redis REST request failed.");
    throw unavailable();
  }
}

export function redisLinkStore(redis = redisClient(), prefix = "sl:v1:"): LinkStore {
  return {
    async create(code, mapping, expiresAtMs) {
      const result = await storageCall(() => redis.set(`${prefix}link:${code}`, mapping, { nx: true, pxat: expiresAtMs }));
      if (result === "OK") return true;
      if (result === null) return false;
      throw unavailable();
    },
    async read(code) {
      const result: unknown = await storageCall(() => redis.get(`${prefix}link:${code}`));
      if (result === null || typeof result === "string") return result;
      throw unavailable();
    },
    async countRedirect(code, expectedMapping) {
      const result: unknown = await storageCall(() => redis.eval(
        COUNT_REDIRECT,
        [`${prefix}link:${code}`, `${prefix}clicks:${code}`],
        [expectedMapping],
      ));
      if (result === 1) return true;
      if (result === 0) return false;
      throw unavailable();
    },
  };
}
