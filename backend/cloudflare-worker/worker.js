/**
 * CineRadar LINE Login -> Firebase Custom Token (Cloudflare Worker, Zero Dependencies)
 * 免費方案即可部署且無須綁定信用卡；Channel Secret 與 Firebase 私鑰皆存於 Worker Secrets。
 */

function base64UrlEncode(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeJsonBase64Url(obj) {
  return base64UrlEncode(new TextEncoder().encode(JSON.stringify(obj)));
}

function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function createFirebaseCustomToken({ uid, claims, clientEmail, privateKeyPem }) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: clientEmail,
    sub: clientEmail,
    aud: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
    iat: now,
    exp: now + 3600,
    uid,
    claims
  };

  const signingInput = `${encodeJsonBase64Url(header)}.${encodeJsonBase64Url(payload)}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = String(env.ALLOWED_ORIGINS || "https://robertlin96.github.io")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin = allowed.includes(origin) ? origin : allowed[0];
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status, corsHeaders, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders,
      ...extraHeaders
    }
  });
}

const ATMOVIES_THEATERS = [
  { id: "vs-xinyi", code: "t02a01" },
  { id: "vs-qsquare", code: "t02b14" },
  { id: "vs-banqiao", code: "t02e07" },
  { id: "vs-linkou", code: "t02e12" },
  { id: "vs-zhonghe", code: "t02e20" },
  { id: "st-dome", code: "t02a13" },
  { id: "st-xinxin", code: "t02d03" },
  { id: "st-tucheng", code: "t02e15" },
  { id: "st-shulin", code: "t02e13" },
  { id: "amb-changchun", code: "t02d02" },
  { id: "amb-xinzhuang", code: "t02e11" },
  { id: "mir-dazhi", code: "t02d05" },
  { id: "ca-nangang", code: "t02a09" },
  { id: "ca-yonghe", code: "t02e17" }
];

const RATING_MAP = {
  G: { label: "普遍級", color: "#10b981" },
  P: { label: "保護級", color: "#38bdf8" },
  F2: { label: "輔12級", color: "#f59e0b" },
  F5: { label: "輔15級", color: "#fb7185" },
  R: { label: "限制級", color: "#ef4444" }
};

function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function mapFormatFromVersion(versionText) {
  const v = String(versionText || "").toUpperCase();
  if (v.includes("4DX") || v.includes("MX4D")) return "4DX";
  if (v.includes("IMAX")) return "IMAX";
  if (v.includes("ATMOS") || v.includes("DOLBY")) return "ATMOS";
  if (v.includes("LUXE")) return "LUXE";
  if (v.includes("TITAN") || v.includes("SCREENX")) return "TITAN";
  return "2D";
}

function getTaipeiTodayIso() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function parseAtmoviesTheaterHtml(html, theaterId) {
  const publishedDates = new Set();
  const dateRegex = /\/showtime\/t\w+\/a02\/(\d{8})\//g;
  let dm;
  while ((dm = dateRegex.exec(html)) !== null) {
    const raw = dm[1];
    publishedDates.add(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}`);
  }

  const entries = [];
  const blocks = html.split('<ul id="theaterShowtimeTable">').slice(1);
  for (const block of blocks) {
    const titleMatch = block.match(
      /<li class="filmTitle">[\s\S]*?<a[^>]+href="\/movie\/([a-zA-Z0-9]+)\/"[^>]*>([\s\S]*?)(?:<\/a>|<\/li>)/i
    );
    if (!titleMatch) continue;
    const movieId = titleMatch[1].trim();
    const rawTitle = titleMatch[2].replace(/<[^>]+>/g, " ");
    const title = decodeHtmlEntities(rawTitle);
    if (!movieId || !title) continue;

    const posterMatch = block.match(/<img[^>]+src="([^"]*\/photo101\/[^"]+)"/i);
    const posterImage = posterMatch
      ? (posterMatch[1].startsWith("http") ? posterMatch[1] : `https://www.atmovies.com.tw${posterMatch[1]}`)
      : "";

    const cerMatch = block.match(/cer_(G|P|F2|F5|R)\.gif/i);
    const ratingMeta = cerMatch ? (RATING_MAP[cerMatch[1].toUpperCase()] || RATING_MAP.P) : RATING_MAP.P;

    const runtimeMatch = block.match(/片長[：:]\s*(\d+)\s*分/);
    const runtime = runtimeMatch ? Number(runtimeMatch[1]) : 110;

    const verMatch = block.match(/<li class="filmVersion">([\s\S]*?)<\/li>/i);
    const versionText = verMatch ? decodeHtmlEntities(verMatch[1]) : "";
    const format = mapFormatFromVersion(versionText);

    const timeRegex = /<li>\s*(\d{1,2})[：:](\d{2})\s*<\/li>/g;
    const times = [];
    let tm;
    while ((tm = timeRegex.exec(block)) !== null) {
      const hh = Number(tm[1]);
      const mm = Number(tm[2]);
      if (Number.isNaN(hh) || Number.isNaN(mm)) continue;
      const startMinutes = (hh < 5 ? hh + 24 : hh) * 60 + mm;
      times.push({
        startMinutes,
        startTime: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`
      });
    }

    if (times.length === 0) continue;
    entries.push({
      theaterId,
      movieId,
      title,
      posterImage,
      rating: ratingMeta.label,
      ratingColor: ratingMeta.color,
      runtime,
      runtimeSurcharge: runtime >= 150 ? 20 : 0,
      versionText,
      format,
      times
    });
  }

  return { entries, publishedDates: Array.from(publishedDates) };
}

async function handleLiveShowtimesRequest(request, corsHeaders) {
  const url = new URL(request.url);
  const todayTaipei = getTaipeiTodayIso();
  const reqDate = url.searchParams.get("date");
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(reqDate || "") ? reqDate : todayTaipei;

  const cacheKey = new Request(`https://cineradar-live-cache.internal/v2/showtimes?date=${targetDate}`);
  let cache = null;
  try {
    cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      const body = await cached.text();
      return new Response(body, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Cache": "HIT",
          ...corsHeaders
        }
      });
    }
  } catch {
    cache = null;
  }

  const isToday = targetDate === todayTaipei;
  const yyyymmdd = targetDate.replace(/-/g, "");

  const results = await Promise.all(
    ATMOVIES_THEATERS.map(async (t) => {
      const path = isToday
        ? `https://www.atmovies.com.tw/showtime/${t.code}/a02/`
        : `https://www.atmovies.com.tw/showtime/${t.code}/a02/${yyyymmdd}/`;
      try {
        const res = await fetch(path, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8"
          }
        });
        if (!res.ok) return { ok: false, entries: [], publishedDates: [] };
        const html = await res.text();
        return { ok: true, ...parseAtmoviesTheaterHtml(html, t.id) };
      } catch {
        return { ok: false, entries: [], publishedDates: [] };
      }
    })
  );

  const publishedDatesSet = new Set([todayTaipei]);
  const moviesMap = new Map();
  const showtimes = [];
  let succeededCount = 0;

  for (const r of results) {
    if (r.ok) succeededCount++;
    for (const d of r.publishedDates) publishedDatesSet.add(d);
    for (const e of r.entries) {
      let mv = moviesMap.get(e.movieId);
      if (!mv) {
        mv = {
          id: e.movieId,
          title: e.title,
          enTitle: "",
          rating: e.rating,
          ratingColor: e.ratingColor,
          runtime: e.runtime,
          runtimeSurcharge: e.runtimeSurcharge,
          genres: ["院線熱映"],
          score: "即時",
          director: "開眼電影網即時資料",
          summary: `${e.title}｜片長 ${e.runtime} 分鐘｜資料即時同步自開眼電影網雙北各影城時刻表；實際座位與最終票價以影城官網為準。`,
          posterTheme: "linear-gradient(145deg, #1b0b12 0%, #581c2c 55%, #b45309 100%)",
          posterImage: e.posterImage,
          posterTag: "即時熱映",
          posterGlyph: "✦",
          formats: [],
          theaterIds: new Set(),
          showtimeCount: 0
        };
        moviesMap.set(e.movieId, mv);
      }
      if (!mv.posterImage && e.posterImage) mv.posterImage = e.posterImage;
      if (!mv.formats.includes(e.format)) mv.formats.push(e.format);
      mv.theaterIds.add(e.theaterId);
      mv.showtimeCount += e.times.length;

      for (const slot of e.times) {
        const hallLabel = e.versionText
          ? e.versionText
          : (e.format === "2D" ? "數位 2D" : e.format);
        showtimes.push({
          theaterId: e.theaterId,
          movieId: e.movieId,
          format: e.format,
          hallLabel,
          startMinutes: slot.startMinutes,
          startTime: slot.startTime
        });
      }
    }
  }

  const movies = Array.from(moviesMap.values())
    .sort((a, b) => b.theaterIds.size - a.theaterIds.size || b.showtimeCount - a.showtimeCount)
    .map((m) => ({
      id: m.id,
      title: m.title,
      enTitle: m.enTitle,
      rating: m.rating,
      ratingColor: m.ratingColor,
      runtime: m.runtime,
      runtimeSurcharge: m.runtimeSurcharge,
      genres: m.genres,
      score: m.score,
      director: m.director,
      summary: m.summary,
      posterTheme: m.posterTheme,
      posterImage: m.posterImage,
      posterTag: `${m.theaterIds.size} 家上映`,
      posterGlyph: m.posterGlyph,
      formats: m.formats.length > 0 ? m.formats : ["2D"]
    }));

  const payload = {
    source: "atmovies",
    sourceName: "開眼電影網即時時刻表",
    date: targetDate,
    isPublished: showtimes.length > 0,
    publishedDates: Array.from(publishedDatesSet).sort(),
    fetchedAt: new Date().toISOString(),
    theaterStats: { total: ATMOVIES_THEATERS.length, succeeded: succeededCount },
    movies,
    showtimes
  };

  const jsonBody = JSON.stringify(payload);
  if (succeededCount > 0 && cache) {
    try {
      await cache.put(
        cacheKey,
        new Response(jsonBody, {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "public, max-age=900"
          }
        })
      );
    } catch {
      // Ignore cache write errors
    }
  }

  return new Response(jsonBody, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Cache": "MISS",
      ...corsHeaders
    }
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);
    const reqUrl = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method === "GET" && (reqUrl.pathname === "/showtimes" || reqUrl.pathname === "/showtimes/")) {
      return handleLiveShowtimesRequest(request, corsHeaders);
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method Not Allowed" }, 405, corsHeaders);
    }

    if (!env.LINE_CHANNEL_SECRET || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      return jsonResponse(
        { error: "Server secrets not configured" },
        500,
        corsHeaders
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400, corsHeaders);
    }

    const { code, codeVerifier, redirectUri } = body || {};
    if (!code || !redirectUri) {
      return jsonResponse({ error: "Missing code or redirectUri" }, 400, corsHeaders);
    }

    const channelId = env.LINE_CHANNEL_ID || "2012972889";

    // 1. Exchange authorization code for LINE tokens
    const tokenParams = new URLSearchParams({
      grant_type: "authorization_code",
      code: String(code),
      redirect_uri: String(redirectUri),
      client_id: channelId,
      client_secret: env.LINE_CHANNEL_SECRET
    });
    if (codeVerifier) {
      tokenParams.set("code_verifier", String(codeVerifier));
    }

    const tokenRes = await fetch("https://api.line.me/oauth2/v2.1/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenParams.toString()
    });
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || !tokenData.id_token) {
      return jsonResponse(
        { error: tokenData.error_description || tokenData.error || "LINE token exchange failed" },
        401,
        corsHeaders
      );
    }

    // 2. Verify LINE ID token to extract verified user identity & profile
    const verifyParams = new URLSearchParams({
      id_token: tokenData.id_token,
      client_id: channelId
    });
    const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: verifyParams.toString()
    });
    const profile = await verifyRes.json();

    if (!verifyRes.ok || !profile.sub) {
      return jsonResponse(
        { error: profile.error_description || "LINE ID token verification failed" },
        401,
        corsHeaders
      );
    }

    // 3. Mint Firebase Custom Token using verified LINE subject ID
    const customToken = await createFirebaseCustomToken({
      uid: `line:${profile.sub}`,
      claims: {
        provider: "line",
        name: profile.name || "LINE 使用者",
        picture: profile.picture || ""
      },
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      privateKeyPem: env.FIREBASE_PRIVATE_KEY
    });

    return jsonResponse(
      {
        customToken,
        profile: {
          displayName: profile.name || "LINE 使用者",
          photoURL: profile.picture || ""
        }
      },
      200,
      corsHeaders
    );
  }
};
