import { appOrigin } from "../../../lib/config";
import { errorResponse, noStore } from "../../../lib/http";
import { redisLinkStore } from "../../../lib/redis";
import { createLink } from "../../../lib/shortener";
import { readDestination } from "../../../lib/validation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const destination = await readDestination(request);
    const origin = appOrigin();
    const result = await createLink(redisLinkStore(), destination, origin);
    return Response.json(result, { status: 201, headers: noStore });
  } catch (error) {
    return errorResponse(error);
  }
}
