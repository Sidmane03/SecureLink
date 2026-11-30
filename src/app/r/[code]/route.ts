import { errorResponse, noStore, RequestError } from "../../../lib/http";
import { redisLinkStore } from "../../../lib/redis";
import { resolveLink } from "../../../lib/shortener";
import { validateCode } from "../../../lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ code: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { code } = await params;
    if (!validateCode(code)) {
      throw new RequestError(400, "INVALID_CODE", "The short code format is invalid.");
    }
    const purpose = `${request.headers.get("sec-purpose") ?? ""} ${request.headers.get("purpose") ?? ""}`;
    const count = request.method === "GET" && !/\b(?:prefetch|prerender)\b/i.test(purpose) &&
      !request.headers.has("next-router-prefetch");
    const location = await resolveLink(redisLinkStore(), code, count);
    return new Response(null, { status: 302, headers: { ...noStore, Location: location } });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function HEAD(request: Request, context: Context) {
  const { status, headers } = await GET(request, context);
  return new Response(null, { status, headers });
}
