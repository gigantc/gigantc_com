//////////////////////////////////////
// Source copy of the "gigantccom" Cloudflare Worker
// (https://gigantccom.dan-91d.workers.dev/). Deployed by pasting into the
// Cloudflare dashboard editor; keep this file in sync with what is live.
//
// Expects a KV namespace bound as FEED_CACHE. Without the binding it still
// works, it just fetches every feed live.

//////////////////////////////////////
// gigantccom: RSS / API proxy for gigantc.com
// Adds CORS so the browser can read third-party feeds.
// Optional ?limit=N trims RSS/Atom feeds to the first N items before they
// reach the phone (some podcast feeds are 15MB+). Trimmed feeds are kept in
// KV and served instantly, refreshing in the background once they go stale,
// so slow publishers never hold up the page.

const ALLOWED_ORIGINS = [
  "https://gigantc.com",
  "https://www.gigantc.com",
  "http://localhost:5173",
  "http://localhost:4173",
];

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

const MAX_LIMIT = 200;

// a stored feed younger than this is served without a background refresh
const FRESH_SECONDS = 15 * 60;
// stored feeds nobody has requested in this long are dropped from KV
const KEEP_SECONDS = 7 * 24 * 60 * 60;

//////////////////////////////////////
//////////////////////////////////////
//////////////////////////////////////
// HELPERS

const isAllowedOrigin = (headers) => {
  const origin = headers.get("Origin") || "";
  const referer = headers.get("Referer") || "";
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return ALLOWED_ORIGINS.some((o) => referer === o || referer.startsWith(o + "/"));
};

const withCors = (responseHeaders) => {
  responseHeaders.set("Access-Control-Allow-Origin", "*");
  responseHeaders.set("Access-Control-Allow-Credentials", "true");
  responseHeaders.set("Access-Control-Allow-Methods", "*");
  return responseHeaders;
};

const errorResponse = (message, status) =>
  new Response(message, { status, headers: withCors(new Headers()) });

// Keeps the first `limit` <item> (RSS) or <entry> (Atom) elements, plus the
// closing tags after the last one, so the result is still a valid feed.
// Assumes feeds list newest first, which nearly all do.
const truncateFeed = (xml, limit) => {
  const closeTag = /<\/(item|entry)\s*>/gi;
  let match;
  let count = 0;
  let cutAt = -1;
  let lastEnd = -1;
  while ((match = closeTag.exec(xml)) !== null) {
    count++;
    const end = match.index + match[0].length;
    if (count === limit) cutAt = end;
    lastEnd = end;
  }
  if (cutAt === -1 || cutAt === lastEnd) return xml;
  return xml.slice(0, cutAt) + xml.slice(lastEnd);
};

//////////////////////////////////////
//////////////////////////////////////
//////////////////////////////////////
// FEEDS (?limit=N)

const fetchTrimmedFeed = async (destUrl, limit) => {
  const response = await fetch(
    new Request(destUrl, { headers: { Origin: "", "User-Agent": USER_AGENT } })
  );
  if (!response.ok) {
    return { ok: false, status: response.status };
  }
  const text = await response.text();
  return {
    ok: true,
    body: truncateFeed(text, limit),
    contentType: response.headers.get("Content-Type") || "application/xml; charset=utf-8",
  };
};

// X-Feed-Cache says where the body came from: HIT (fresh copy), STALE
// (old copy, refreshing in the background) or MISS (fetched live)
const feedResponse = (body, contentType, cacheState) =>
  new Response(body, {
    headers: withCors(
      new Headers({
        "Content-Type": contentType || "application/xml; charset=utf-8",
        "X-Feed-Cache": cacheState,
      })
    ),
  });

const handleFeed = async (destUrl, limit, env, ctx) => {
  const kv = env.FEED_CACHE;
  const key = `${limit}:${destUrl}`;

  // KV failures (including the free-tier write limit) must never break the
  // proxy, so they fall through to a live fetch
  const store = (result) =>
    kv
      .put(key, result.body, {
        expirationTtl: KEEP_SECONDS,
        metadata: { fetchedAt: Date.now(), contentType: result.contentType },
      })
      .catch(() => {});

  if (kv) {
    let cached = null;
    try {
      cached = await kv.getWithMetadata(key);
    } catch {
      cached = null;
    }

    if (cached?.value) {
      const ageSeconds = (Date.now() - (cached.metadata?.fetchedAt || 0)) / 1000;
      if (ageSeconds <= FRESH_SECONDS) {
        return feedResponse(cached.value, cached.metadata?.contentType, "HIT");
      }

      // only write when the feed actually changed, to stay inside KV write limits
      ctx.waitUntil(
        fetchTrimmedFeed(destUrl, limit)
          .then((result) => (result.ok && result.body !== cached.value ? store(result) : null))
          .catch(() => {})
      );
      return feedResponse(cached.value, cached.metadata?.contentType, "STALE");
    }
  }

  const result = await fetchTrimmedFeed(destUrl, limit);
  if (!result.ok) {
    return errorResponse(`Upstream returned ${result.status}.`, result.status);
  }
  if (kv) ctx.waitUntil(store(result));
  return feedResponse(result.body, result.contentType, "MISS");
};

//////////////////////////////////////
//////////////////////////////////////
//////////////////////////////////////
// MAIN

export default {
  async fetch(request, env, ctx) {
    const { method, url, headers } = request;
    const params = new URL(url).searchParams;
    const destUrl = params.get("url");

    if (!destUrl || !/^https?:\/\//i.test(destUrl)) {
      return errorResponse("Missing or invalid destination URL.", 400);
    }

    if (!isAllowedOrigin(headers)) {
      return new Response("Forbidden", { status: 403 });
    }

    if (
      method === "OPTIONS" &&
      headers.has("Origin") &&
      headers.has("Access-Control-Request-Method")
    ) {
      const responseHeaders = {
        "Access-Control-Allow-Origin": headers.get("Origin"),
        "Access-Control-Allow-Methods": "*",
        "Access-Control-Allow-Headers": headers.get("Access-Control-Request-Headers"),
        "Access-Control-Max-Age": "86400",
      };
      return new Response(null, { headers: responseHeaders });
    }

    try {
      const limit = Math.min(parseInt(params.get("limit"), 10) || 0, MAX_LIMIT);
      if (method === "GET" && limit > 0) {
        return await handleFeed(destUrl, limit, env, ctx);
      }

      // everything else (APIs, unlimited feeds) is passed straight through
      const response = await fetch(
        new Request(destUrl, { method, headers: { Origin: "", "User-Agent": USER_AGENT } })
      );
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: withCors(new Headers(response.headers)),
      });
    } catch {
      return errorResponse("Error occurred while fetching the resource.", 500);
    }
  },
};
