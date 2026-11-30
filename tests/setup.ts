import { vi } from "vitest";

// Next.js normally resolves this marker for server modules.
vi.mock("server-only", () => ({}));
