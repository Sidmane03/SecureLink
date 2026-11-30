import { loadEnvConfig } from "@next/env";
import { randomUUID } from "node:crypto";
import { beforeAll, expect, it } from "vitest";
import { redisClient, redisLinkStore } from "../src/lib/redis";
import { createLink, resolveLink } from "../src/lib/shortener";

const prefix = `sl:test:${randomUUID()}:`;
const code = "integration1";
const mappingKey = `${prefix}link:${code}`;
const clicksKey = `${prefix}clicks:${code}`;
const destination = "https://example.org/";
const origin = "http://127.0.0.1:3000";

beforeAll(() => {
  loadEnvConfig(process.cwd(), true);
  if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
    throw new Error("Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN for a dedicated test database in .env.local.");
  }
});

it("verifies Redis connectivity, persistence, conditional writes, concurrent counts and expiry", async () => {
  const redis = redisClient();
  const store = redisLinkStore(redis, prefix);

  try {
    expect(await redis.ping()).toBe("PONG");
    const result = await createLink(store, destination, origin, () => code);
    const raw = await redisLinkStore(redisClient(), prefix).read(code);
    expect(raw).toBeTruthy();
    if (!raw) throw new Error("Expected the persisted mapping.");

    const ttl = await redis.pttl(mappingKey);
    expect(ttl).toBeGreaterThan(86_300_000);
    expect(ttl).toBeLessThanOrEqual(86_400_000);
    expect(await store.create(code, "replacement", Date.now() + 60_000)).toBe(false);
    expect(await store.read(code)).toBe(raw);
    expect(await store.countRedirect(code, "wrong mapping")).toBe(false);
    expect(await redis.get(clicksKey)).toBeNull();

    const redirects = await Promise.all(Array.from({ length: 8 }, () => resolveLink(store, code, true)));
    expect(redirects).toEqual(Array(8).fill(destination));
    expect(await redis.get(clicksKey)).toBe("8");

    // PTTL runs in one script so network latency cannot skew the comparison.
    const difference = await redis.eval("return redis.call('PTTL', KEYS[1]) - redis.call('PTTL', KEYS[2])", [mappingKey, clicksKey], []);
    expect(Math.abs(Number(difference))).toBeLessThanOrEqual(5);
    expect(result.expiresAt).toBe(JSON.parse(raw).expiresAt);

    // Use a short-lived fixture to exercise real expiration without waiting 24 hours.
    const createdAt = Date.now();
    const expiresAt = createdAt + 4000;
    await redis.del(mappingKey, clicksKey);
    const soon = JSON.stringify({ destination, createdAt: new Date(createdAt), expiresAt: new Date(expiresAt) });
    expect(await store.create(code, soon, expiresAt)).toBe(true);
    expect(await resolveLink(store, code, true)).toBe(destination);
    await expect.poll(async () => redis.exists(mappingKey, clicksKey), { timeout: 8000, interval: 500 }).toBe(0);
    expect(await store.countRedirect(code, soon)).toBe(false);
    await expect(resolveLink(store, code, true)).rejects.toMatchObject({ status: 404 });
  } finally {
    await redis.del(mappingKey, clicksKey);
  }
});
