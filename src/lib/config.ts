import "server-only";

import { unavailable } from "./http";

export function appOrigin() {
  const value = process.env.APP_BASE_URL;
  if (!value || !/^https?:\/\/[^/?#]+\/?$/i.test(value) || /[\s\p{Cc}\\@]/u.test(value)) {
    throw unavailable();
  }

  const url = URL.parse(value);
  const loopback = url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!url || (url.protocol !== "https:" && !loopback)) throw unavailable();
  return url.origin;
}

export function redisConfig() {
  const value = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const url = value && URL.parse(value);
  if (
    !url || url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" ||
    (value !== url.origin && value !== url.href) || !token || /[^\x21-\x7e]/.test(token)
  ) {
    throw unavailable();
  }
  return { url: url.origin, token };
}
