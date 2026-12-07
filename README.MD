# SecureLink

SecureLink is a local URL shortener for the HTTPS homepages of `example.com`, `example.org`, and `example.net`. Links expire after 24 hours. The interface creates and copies short links. The server revalidates stored destinations before issuing a temporary redirect and keeps an atomic, expiring Redis counter for redirect responses. HEAD requests and identifiable prefetches are excluded from the count.

## Local setup

1. Use a supported Node.js release. This workspace was verified with Node.js 24 and npm 11. Run `npm ci`.
2. Create a dedicated development Redis database in Upstash. Copy `.env.example` to `.env.local`. In PowerShell, run `Copy-Item .env.example .env.local` if `.env.local` does not already exist.
3. Set these variables in `.env.local`.

   | Variable | Local value |
   | --- | --- |
   | `UPSTASH_REDIS_REST_URL` | REST URL from the development database's Upstash dashboard. |
   | `UPSTASH_REDIS_REST_TOKEN` | Write-capable REST token from the same database. |
   | `APP_BASE_URL` | `http://127.0.0.1:3000`, or the loopback origin and port used to start the app. |
   | `CLIENT_ID_HMAC_SECRET` | Reserved for a later phase. To prepare it locally, generate a fresh value with `node -p "require('node:crypto').randomBytes(32).toString('hex')"`. |

4. Run `npm run dev` and open `http://127.0.0.1:3000`. Submit `example.com` or `https://example.com/`, copy the resulting link, and open it locally.

Keep `.env.local` private. The Upstash integration suite creates and cleans up isolated test keys. Run it only with a dedicated development or test database. [Upstash App Router setup](https://upstash.com/docs/redis/quickstarts/nextjs-app-router)

## Vercel setup

Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in the project's environment settings for the deployment. The app also accepts `KV_REST_API_URL` and `KV_REST_API_TOKEN` when both `UPSTASH_REDIS_REST_*` variables are unset. Use a write-capable token from the same database as the REST URL.

Set `APP_BASE_URL` to the public HTTPS origin if you want to specify the domain used in generated short links. Otherwise the app uses Vercel's production domain or the current preview deployment URL. Enable Vercel's system environment variables for this fallback. Redeploy after changing environment settings.

## Verification commands

| Command | What it checks |
| --- | --- |
| `npm test` | Unit tests and routes with mocked Redis REST responses. |
| `npm run test:integration` | Real Redis connectivity, persistence, non-overwriting writes, concurrent counters, and expiry. |
| `npm run lint` | ESLint checks. |
| `npm run typecheck` | Next.js route types and strict TypeScript. |
| `npm run build` | Optimized production build. |

The development and production start scripts listen on loopback. Public release requires distributed rate limits, a global creation quota, security event logging, aggregate monitoring, and release verification.
