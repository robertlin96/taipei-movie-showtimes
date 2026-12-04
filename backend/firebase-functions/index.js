/**
 * Firebase Cloud Functions (對應課程第 11 週講義架構：GitHub Pages -> Cloud Functions -> Firebase Auth)
 * 注意：部署 Cloud Functions 須將 Firebase 專案升級為 Blaze 方案。
 * 部署前請設定 Secret：firebase functions:secrets:set LINE_CHANNEL_SECRET
 */

const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

initializeApp();

const LINE_CHANNEL_SECRET = defineSecret("LINE_CHANNEL_SECRET");
const LINE_CHANNEL_ID = "2012972889";
const ALLOWED_ORIGINS = [
  "https://robertlin96.github.io",
  "http://localhost:8765",
  "http://127.0.0.1:8765"
];

exports.lineCustomAuth = onRequest(
  {
    region: "asia-east1",
    secrets: [LINE_CHANNEL_SECRET],
    cors: ALLOWED_ORIGINS
  },
  async (req, res) => {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method Not Allowed" });
    }

    const { code, codeVerifier, redirectUri } = req.body || {};
    if (!code || !redirectUri) {
      return res.status(400).json({ error: "Missing code or redirectUri" });
    }

    try {
      const tokenParams = new URLSearchParams({
        grant_type: "authorization_code",
        code: String(code),
        redirect_uri: String(redirectUri),
        client_id: LINE_CHANNEL_ID,
        client_secret: LINE_CHANNEL_SECRET.value()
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
        return res.status(401).json({
          error: tokenData.error_description || tokenData.error || "LINE token exchange failed"
        });
      }

      const verifyParams = new URLSearchParams({
        id_token: tokenData.id_token,
        client_id: LINE_CHANNEL_ID
      });
      const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: verifyParams.toString()
      });
      const profile = await verifyRes.json();

      if (!verifyRes.ok || !profile.sub) {
        return res.status(401).json({
          error: profile.error_description || "LINE ID token verification failed"
        });
      }

      const uid = `line:${profile.sub}`;
      const customToken = await getAuth().createCustomToken(uid, {
        provider: "line",
        name: profile.name || "LINE 使用者",
        picture: profile.picture || ""
      });

      return res.status(200).json({
        customToken,
        profile: {
          displayName: profile.name || "LINE 使用者",
          photoURL: profile.picture || ""
        }
      });
    } catch (error) {
      console.error("LINE custom auth error:", error);
      return res.status(500).json({ error: "Internal Server Error" });
    }
  }
);
