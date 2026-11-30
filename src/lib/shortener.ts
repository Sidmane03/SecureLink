import "server-only";

import { randomBytes } from "node:crypto";
import { missingLink, unavailable } from "./http";
import { validateDestination } from "./validation";

const LINK_LIFETIME_MS = 24 * 60 * 60 * 1000;

export interface LinkStore {
  create(code: string, mapping: string, expiresAtMs: number): Promise<boolean>;
  read(code: string): Promise<string | null>;
  countRedirect(code: string, expectedMapping: string): Promise<boolean>;
}

export function generateCode() {
  return randomBytes(9).toString("base64url");
}

export async function createLink(store: LinkStore, destination: string, origin: string, nextCode = generateCode) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = nextCode();
    const now = Date.now();
    const expiresAtMs = now + LINK_LIFETIME_MS;
    const expiresAt = new Date(expiresAtMs).toISOString();
    const mapping = JSON.stringify({ destination, createdAt: new Date(now).toISOString(), expiresAt });

    if (await store.create(code, mapping, expiresAtMs)) {
      return { code, shortUrl: new URL(`/r/${code}`, origin).href, expiresAt };
    }
  }
  throw unavailable();
}

function readMapping(raw: string) {
  let mapping: unknown;
  try {
    mapping = JSON.parse(raw);
  } catch {
    throw unavailable();
  }
  if (!mapping || typeof mapping !== "object" ||
    !("destination" in mapping) || typeof mapping.destination !== "string" ||
    !("createdAt" in mapping) || typeof mapping.createdAt !== "string" ||
    !("expiresAt" in mapping) || typeof mapping.expiresAt !== "string") {
    throw unavailable();
  }

  const created = Date.parse(mapping.createdAt);
  const expires = Date.parse(mapping.expiresAt);
  if (!Number.isFinite(created) || !Number.isFinite(expires) || expires <= created ||
    expires - created > LINK_LIFETIME_MS) throw unavailable();
  return { destination: mapping.destination, expires };
}

export async function resolveLink(store: LinkStore, code: string, count: boolean) {
  const raw = await store.read(code);
  if (raw === null) throw missingLink();
  const { destination, expires } = readMapping(raw);
  const approved = validateDestination(destination);
  if (!approved || expires <= Date.now()) throw missingLink();
  if (count && !await store.countRedirect(code, raw)) throw missingLink();
  return approved;
}
