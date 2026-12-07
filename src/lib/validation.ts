import { RequestError } from "./http";

const MAX_BODY_BYTES = 4096;
const MAX_URL_LENGTH = 2048;
const DESTINATION_HOSTS = new Set(["example.com", "example.org", "example.net"]);
const CONTROL_OR_SPACE = /[\s\p{Cc}]/u;

export function validateDestination(value: string): string | null {
  if (
    value.length > MAX_URL_LENGTH || CONTROL_OR_SPACE.test(value) ||
    !/^https:\/\/[a-z0-9.-]+(?::443)?\/?$/i.test(value)
  ) {
    return null;
  }

  // Check the original spelling above so the URL parser cannot normalize an unapproved path or authority.
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || !DESTINATION_HOSTS.has(url.hostname) || url.pathname !== "/") {
    return null;
  }

  return url.href;
}

export function validateCode(code: string) {
  return code.length === 12 && !/[^a-zA-Z0-9_-]/.test(code);
}

function invalidBody() {
  return new RequestError(400, "INVALID_INPUT", "Send a JSON object containing only a URL string.");
}

function oversizedBody() {
  return new RequestError(413, "BODY_TOO_LARGE", "The request body exceeds 4096 bytes.");
}

export async function readDestination(request: Request) {
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw new RequestError(415, "UNSUPPORTED_MEDIA_TYPE", "Use an application/json request body.");
  }
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null && Number(contentLength) > MAX_BODY_BYTES) {
    throw oversizedBody();
  }
  if (!request.body) throw invalidBody();

  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BODY_BYTES);
  let size = 0;
  let data: unknown;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > MAX_BODY_BYTES) {
        // Cancellation is best effort. A shared stream must not delay the 413 response.
        void reader.cancel().catch(() => undefined);
        throw oversizedBody();
      }
      bytes.set(value, size);
      size += value.byteLength;
    }

    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw invalidBody();
  } finally {
    reader.releaseLock();
  }

  if (
    !data || typeof data !== "object" || !Object.hasOwn(data, "url") ||
    Object.keys(data).length !== 1 || !("url" in data) || typeof data.url !== "string"
  ) {
    throw invalidBody();
  }

  const destination = validateDestination(data.url) ?? validateDestination(`https://${data.url}`);
  if (!destination) {
    throw new RequestError(400, "DESTINATION_REJECTED", "Enter example.com, example.org, or example.net. You can include https://.");
  }
  return destination;
}
