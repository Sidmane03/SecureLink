import "server-only";

import { unavailable } from "./http";

export function appOrigin() {
  const deploymentHost = process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_URL : undefined;
  const value = process.env.APP_BASE_URL ?? (deploymentHost && `https://${deploymentHost}`);
  if (!value || !/^https?:\/\/[^/?#]+\/?$/i.test(value) || /[\s\p{Cc}\\@]/u.test(value)) {
    console.error("SecureLink: the app origin is missing or invalid.");
    throw unavailable();
  }

  const url = URL.parse(value);
  const loopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || (url.protocol !== "https:" && !loopback) || (process.env.VERCEL_ENV === "production" && loopback)) {
    console.error("SecureLink: the app origin is invalid for this deployment.");
    throw unavailable();
  }
  return url.origin;
}

export function redisConfig() {
  const { UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, KV_REST_API_URL, KV_REST_API_TOKEN } = process.env;
  const [value, token] = UPSTASH_REDIS_REST_URL !== undefined || UPSTASH_REDIS_REST_TOKEN !== undefined
    ? [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN]
    : [KV_REST_API_URL, KV_REST_API_TOKEN];
  const url = value && URL.parse(value);
  if (
    !url || url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
    (value !== url.origin && value !== url.href) || !token || /[^\x21-\x7e]/.test(token)
  ) {
    console.error("SecureLink: the Redis REST URL or write token is missing or invalid.");
    throw unavailable();
  }
  return { url: url.origin, token };
}
