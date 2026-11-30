export class RequestError extends Error {
  constructor(
    readonly status: 400 | 404 | 413 | 415 | 503,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const noStore = { "Cache-Control": "no-store" };

export function unavailable() {
  return new RequestError(503, "SERVICE_UNAVAILABLE", "The link service is temporarily unavailable.");
}

export function missingLink() {
  return new RequestError(404, "CODE_NOT_FOUND", "This short link is missing or has expired.");
}

export function errorResponse(error: unknown) {
  if (error instanceof RequestError) {
    return Response.json({ error: { code: error.code, message: error.message } }, {
      status: error.status,
      headers: noStore,
    });
  }

  return Response.json({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } }, {
    status: 500,
    headers: noStore,
  });
}
