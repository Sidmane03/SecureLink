import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/links/route";
import { GET, HEAD } from "../src/app/r/[code]/route";
import { redisLinkStore } from "../src/lib/redis";
import { createLink, generateCode, type LinkStore } from "../src/lib/shortener";

const code = "abcdEFGH1234";
const context = { params: Promise.resolve({ code }) };
const destination = "https://example.com/";
const origin = "http://localhost:3000";

function createRequest(body = JSON.stringify({ url: destination }), headers?: HeadersInit) {
  return new Request("http://untrusted.test/api/links", {
    method: "POST",
    headers: { "content-type": "application/json", host: "untrusted.test", ...headers },
    body,
  });
}

function redirectRequest(method = "GET", headers?: HeadersInit) {
  return new Request(`${origin}/r/${code}?url=https://ignored.test/`, { method, headers });
}

function mockRedis() {
  const values = new Map<string, string>();
  const mock = vi.fn(async (_url: string, config: RequestInit) => {
    if (typeof config.body !== "string") throw new Error("Missing Redis command");
    const [command, key, value]: [string, string, string?] = JSON.parse(config.body);
    if (command === "set" && value !== undefined) {
      if (values.has(key)) return Response.json({ result: null });
      values.set(key, value);
      return Response.json({ result: "OK" });
    }
    if (command === "get") return Response.json({ result: values.get(key) ?? null });
    if (command === "eval") return Response.json({ result: 1 });
    throw new Error("Unexpected Redis command");
  });
  vi.stubGlobal("fetch", mock);
  return { values, mock };
}

beforeEach(() => {
  vi.stubEnv("APP_BASE_URL", origin);
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis.example.com");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  vi.stubEnv("VERCEL_ENV", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("creates a link using atomic SET NX with expiry and redirects only to the stored destination", async () => {
  const { mock } = mockRedis();
  const created = await POST(createRequest('{"url":"example.com"}'));
  expect(created.status).toBe(201);
  expect(created.headers.get("cache-control")).toBe("no-store");
  const result = await created.json();
  expect(result.code).toMatch(/^[\w-]{12}$/);
  expect(result.shortUrl).toBe(`${origin}/r/${result.code}`);
  const command = JSON.parse(String(mock.mock.calls[0][1].body));
  expect(command.slice(0, 2)).toEqual(["set", `sl:v1:link:${result.code}`]);
  expect(command.slice(3)).toEqual(expect.arrayContaining(["nx", "pxat", Date.parse(result.expiresAt)]));
  const mapping = JSON.parse(command[2]);
  expect(Date.parse(mapping.expiresAt) - Date.parse(mapping.createdAt)).toBe(86_400_000);

  const response = await GET(redirectRequest(), { params: Promise.resolve({ code: result.code }) });
  expect(response.status).toBe(302);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("location")).toBe(destination);
  const accounting = JSON.parse(String(mock.mock.calls[2][1].body));
  expect(accounting.slice(2)).toEqual([2, `sl:v1:link:${result.code}`, `sl:v1:clicks:${result.code}`, command[2]]);
});

it.each([
  ["production", "https://securelink.example.com"],
  ["preview", "https://securelink-preview.example.com"],
])("uses the Vercel %s origin and the Redis integration variables", async (environment, expectedOrigin) => {
  vi.stubEnv("APP_BASE_URL", undefined);
  vi.stubEnv("VERCEL_ENV", environment);
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "securelink.example.com");
  vi.stubEnv("VERCEL_URL", "securelink-preview.example.com");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", undefined);
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
  vi.stubEnv("KV_REST_API_URL", "https://integration-redis.example.com");
  vi.stubEnv("KV_REST_API_TOKEN", "integration-token");
  const { mock } = mockRedis();

  const created = await POST(createRequest());
  expect(created.status).toBe(201);
  const result = await created.json();
  expect(result.shortUrl).toBe(`${expectedOrigin}/r/${result.code}`);
  expect(mock.mock.calls[0][0]).toBe("https://integration-redis.example.com");
  expect(new Headers(mock.mock.calls[0][1].headers).get("authorization")).toBe("Bearer integration-token");
});

it("does not increment redirect accounting for HEAD or identifiable prefetches", async () => {
  const { values, mock } = mockRedis();
  values.set(`sl:v1:link:${code}`, JSON.stringify({ destination, createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000) }));
  const head = await HEAD(redirectRequest("HEAD"), context);
  expect(head.status).toBe(302);
  expect(head.body).toBeNull();
  expect((await GET(redirectRequest("GET", { "sec-purpose": "prefetch;prerender" }), context)).status).toBe(302);
  expect(mock.mock.calls.map(([, config]) => JSON.parse(String(config.body))[0])).toEqual(["get", "get"]);
});

it("rejects expired, missing and disallowed stored destinations without counting them", async () => {
  const { values, mock } = mockRedis();
  expect((await GET(redirectRequest(), context)).status).toBe(404);
  const createdAt = new Date(Date.now() - 120_000);
  values.set(`sl:v1:link:${code}`, JSON.stringify({ destination, createdAt, expiresAt: new Date(Date.now() - 60_000) }));
  expect((await GET(redirectRequest(), context)).status).toBe(404);
  values.set(`sl:v1:link:${code}`, JSON.stringify({ destination: "https://example.com/forward", createdAt, expiresAt: new Date(Date.now() + 60_000) }));
  expect((await GET(redirectRequest(), context)).status).toBe(404);
  expect(mock.mock.calls.map(([, config]) => JSON.parse(String(config.body))[0])).toEqual(["get", "get", "get"]);
});

it("returns safe errors before reaching storage for invalid requests", async () => {
  const { mock } = mockRedis();
  const invalid = await POST(createRequest('{"url":"https://rejected.test/private"}'));
  expect(invalid.status).toBe(400);
  expect(invalid.headers.get("cache-control")).toBe("no-store");
  expect(await invalid.text()).not.toContain("rejected.test");
  expect((await POST(createRequest("{}", { "content-type": "text/plain" }))).status).toBe(415);
  expect((await POST(createRequest("{}", { "content-length": "4097" }))).status).toBe(413);
  const badCode = { params: Promise.resolve({ code: "bad/format" }) };
  expect((await GET(redirectRequest(), badCode)).status).toBe(400);
  expect(mock).not.toHaveBeenCalled();
});

it("rejects missing configuration and storage failures without disclosing their details or retrying writes", async () => {
  const fetchFailure = vi.fn().mockRejectedValue(new Error("private storage detail"));
  vi.stubGlobal("fetch", fetchFailure);
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", undefined);
  expect((await POST(createRequest())).status).toBe(503);
  expect(fetchFailure).not.toHaveBeenCalled();
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-token");
  const unavailable = await POST(createRequest());
  expect(unavailable.status).toBe(503);
  expect(await unavailable.text()).not.toContain("private storage detail");
  expect(fetchFailure).toHaveBeenCalledTimes(1);
});

it("rejects missing-after-read mappings and handles failed accounting without a redirect", async () => {
  const { values, mock } = mockRedis();
  const raw = JSON.stringify({ destination, createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
  values.set(`sl:v1:link:${code}`, raw);
  mock.mockResolvedValueOnce(Response.json({ result: raw })).mockResolvedValueOnce(Response.json({ result: 0 }));
  expect((await GET(redirectRequest(), context)).status).toBe(404);
  mock.mockResolvedValueOnce(Response.json({ result: raw })).mockRejectedValueOnce(new Error("private detail"));
  const response = await GET(redirectRequest(), context);
  expect(response.status).toBe(503);
  expect(response.headers.has("location")).toBe(false);
});

it("retries collisions at most five times", async () => {
  const store: LinkStore = { create: vi.fn().mockResolvedValue(false), read: vi.fn(), countRedirect: vi.fn() };
  await expect(createLink(store, destination, origin, () => code)).rejects.toMatchObject({ status: 503 });
  expect(store.create).toHaveBeenCalledTimes(5);
  expect(generateCode()).toMatch(/^[\w-]{12}$/);
});

it("allocates a new code after a collision without changing the existing mapping", async () => {
  const { values } = mockRedis();
  values.set(`sl:v1:link:${code}`, "existing mapping");
  const nextCode = vi.fn().mockReturnValueOnce(code).mockReturnValueOnce("XyAbCd123456");
  const result = await createLink(redisLinkStore(), destination, origin, nextCode);
  expect(result.code).toBe("XyAbCd123456");
  expect(values.get(`sl:v1:link:${code}`)).toBe("existing mapping");
});
