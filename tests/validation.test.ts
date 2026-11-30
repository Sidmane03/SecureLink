import { describe, expect, it } from "vitest";
import { readDestination, validateDestination } from "../src/lib/validation";

describe("destination policy", () => {
  it.each([
    ["https://example.com/", "https://example.com/"],
    ["https://EXAMPLE.org", "https://example.org/"],
    ["https://example.net:443", "https://example.net/"],
  ])("canonicalizes %s", (input, expected) => {
    expect(validateDestination(input)).toBe(expected);
  });

  it.each([
    "http://example.com", "javascript:void(0)", "//example.com", "https:example.com",
    "https://example.com.evil.test/", "https://www.example.com/", "https://example.com./",
    "https://example.com@other.test/", "https://user:pass@example.com/", "https://@example.com/",
    "https://example.com:8443/", "https://example.com:/", "https://127.0.0.1/",
    "https://[::1]/", "https://%65xample.com/", "https://example.com\\", "https://example.com//",
    "https://example.com/forward", "https://example.com/./", "https://example.com/%2e/",
    "https://example.com/?", "https://example.com/#", "https://example.com/?next=https://example.net",
    " https://example.com/", "https://example.com/\n", "https://exa\tmple.com/", "https://example.com/\u0000",
    `https://example.com/${"x".repeat(2049)}`,
  ])("rejects %j", (input) => {
    expect(validateDestination(input)).toBeNull();
  });
});

describe("request body bounds", () => {
  function request(body: BodyInit, headers = { "content-type": "application/json" }) {
    return new Request("http://localhost/api/links", { method: "POST", body, headers });
  }

  it("accepts a 4096-byte body and rejects an oversized body without a declared size", async () => {
    const json = '{"url":"https://example.org/"}';
    await expect(readDestination(request(json.padEnd(4096)))).resolves.toBe("https://example.org/");
    await expect(readDestination(request(json.padEnd(4097)))).rejects.toMatchObject({ status: 413 });
  });

  it("enforces the byte limit before decoding UTF-8", async () => {
    const body = JSON.stringify({ url: `https://example.com/${"é".repeat(2048)}` });
    await expect(readDestination(request(body))).rejects.toMatchObject({ status: 413 });
  });

  it("returns 413 even when cancellation of an oversized stream is pending", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(4097));
      },
      cancel() {
        return new Promise<void>(() => {});
      },
    });
    const init = { method: "POST", body, duplex: "half", headers: { "content-type": "application/json" } };
    await expect(readDestination(new Request("http://localhost/api/links", init))).rejects.toMatchObject({ status: 413 });
  });

  it("rejects malformed UTF-8", async () => {
    await expect(readDestination(request(new Uint8Array([0xc0])))).rejects.toMatchObject({ status: 400 });
  });

  it.each(["{", "null", "[]", "{}", '{"url":42}', '{"url":"https://example.com/","extra":true}'])(
    "rejects malformed or unexpected JSON %s",
    async (body) => {
      await expect(readDestination(request(body))).rejects.toMatchObject({ status: 400, code: "INVALID_INPUT" });
    },
  );
});
