export const dynamic = "force-dynamic";

/**
 * Web health: always reports this app, and includes the API's /health when
 * NEXT_PUBLIC_API_URL is set. Returns 503 if the API is unreachable or degraded.
 */
export async function GET(request: Request) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!apiUrl) return Response.json({ status: "ok", web: "ok", api: "not-configured" });

  try {
    const res = await fetch(new URL(`${apiUrl}/health`, request.url), { cache: "no-store", signal: AbortSignal.timeout(3_000) });
    const api: unknown = await res.json().catch(() => null);
    return Response.json({ status: res.ok ? "ok" : "degraded", web: "ok", api }, { status: res.ok ? 200 : 503 });
  } catch (err) {
    return Response.json(
      { status: "degraded", web: "ok", api: { status: "unreachable", error: (err as Error).message } },
      { status: 503 },
    );
  }
}
