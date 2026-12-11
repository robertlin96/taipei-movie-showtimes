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
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders
    }
  });
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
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
