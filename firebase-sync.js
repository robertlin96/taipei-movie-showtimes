import { initializeApp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signInWithCustomToken,
  updateProfile,
  signOut
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";

// Public Firebase Web App config shared with the user's existing Firebase project.
const firebaseConfig = {
  apiKey: "AIzaSyDpzhG1roOLxJKJFRVym79-WSPRs4olaaA",
  authDomain: "project-2675303080804209126.firebaseapp.com",
  projectId: "project-2675303080804209126",
  appId: "1:950588504442:web:e9fd1266c39f0bb8f5bec3"
};

// Public LINE Login configuration (Channel ID is public; Channel Secret MUST live only on the backend).
const lineConfig = {
  channelId: "2012972889",
  redirectUri: "https://robertlin96.github.io/taipei-movie-showtimes/",
  tokenExchangeEndpoint: "https://cineradar-line-auth.jasontatumw516mo.workers.dev"
};

const LINE_OAUTH_STATE_KEY = "cineradar_line_oauth_state_v1";

const firebaseReady = Object.values(firebaseConfig).every(
  (value) => value && !String(value).startsWith("YOUR_")
);

let firebaseApp = null;
let auth = null;
let db = null;

if (firebaseReady) {
  firebaseApp = initializeApp(firebaseConfig);
  auth = getAuth(firebaseApp);
  db = getFirestore(firebaseApp);
}

let currentUser = null;
let cloudReady = false;
let unsubscribeProfile = null;
let writeQueue = Promise.resolve();
let handlers = {
  onAuthChange: null,
  onCloudProfile: null,
  getLocalProfile: null,
  onNotify: null
};

function notify(msg) {
  if (typeof handlers.onNotify === "function") {
    handlers.onNotify(msg);
  }
}

function showSignInError(error) {
  console.error("Google sign-in / sync error:", error);
  const code = error && error.code ? error.code : "";
  const messages = {
    "auth/unauthorized-domain": "此網站網域尚未加入 Firebase 授權網域。",
    "auth/popup-closed-by-user": "登入視窗已關閉，尚未完成登入。",
    "auth/popup-blocked": "瀏覽器封鎖了登入彈出視窗，請允許彈出視窗後重試。",
    "auth/operation-not-allowed": "請先在 Firebase Authentication 啟用 Google 登入。",
    "permission-denied": "Firestore 權限不足，請檢查安全規則。"
  };
  notify(messages[code] || `登入／同步失敗：${error?.message || code || "請稍後重試"}`);
}

function stopCloudWatcher() {
  cloudReady = false;
  if (unsubscribeProfile) {
    unsubscribeProfile();
    unsubscribeProfile = null;
  }
}

async function migrateAndWatchProfile(user) {
  stopCloudWatcher();
  if (!db || !user) return;

  const userId = user.uid;
  const profileRef = doc(db, "users", userId, "cineradar", "profile");

  try {
    const snap = await getDoc(profileRef);
    if (!currentUser || currentUser.uid !== userId) return;

    const localData =
      typeof handlers.getLocalProfile === "function"
        ? handlers.getLocalProfile()
        : { favoriteTheaters: [], savedShowtimes: [], likedMovies: [] };

    if (!snap.exists()) {
      await setDoc(profileRef, {
        favoriteTheaters: Array.isArray(localData.favoriteTheaters)
          ? localData.favoriteTheaters
          : [],
        savedShowtimes: Array.isArray(localData.savedShowtimes)
          ? localData.savedShowtimes
          : [],
        likedMovies: Array.isArray(localData.likedMovies)
          ? localData.likedMovies
          : [],
        updatedAt: serverTimestamp()
      });
    } else {
      const data = snap.data() || {};
      if (typeof handlers.onCloudProfile === "function") {
        handlers.onCloudProfile({
          favoriteTheaters: Array.isArray(data.favoriteTheaters) ? data.favoriteTheaters : [],
          savedShowtimes: Array.isArray(data.savedShowtimes) ? data.savedShowtimes : [],
          likedMovies: Array.isArray(data.likedMovies) ? data.likedMovies : []
        });
      }
    }

    if (!currentUser || currentUser.uid !== userId) return;
    cloudReady = true;

    unsubscribeProfile = onSnapshot(
      profileRef,
      (snapshot) => {
        if (!currentUser || currentUser.uid !== userId || !snapshot.exists()) return;
        const data = snapshot.data() || {};
        if (typeof handlers.onCloudProfile === "function") {
          handlers.onCloudProfile({
            favoriteTheaters: Array.isArray(data.favoriteTheaters) ? data.favoriteTheaters : [],
            savedShowtimes: Array.isArray(data.savedShowtimes) ? data.savedShowtimes : [],
            likedMovies: Array.isArray(data.likedMovies) ? data.likedMovies : []
          });
        }
      },
      showSignInError
    );
  } catch (error) {
    showSignInError(error);
  }
}

async function signInWithGoogle() {
  if (!firebaseReady || !auth) {
    notify("Firebase 設定尚未完成，無法進行 Google 登入。");
    return;
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const cred = await signInWithPopup(auth, provider);
    if (cred && cred.user) {
      notify(`歡迎回來，${cred.user.displayName || cred.user.email || "Google 帳戶"}！`);
    }
  } catch (error) {
    if (
      error?.code === "auth/popup-blocked" ||
      error?.code === "auth/operation-not-supported-in-this-environment"
    ) {
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirectError) {
        showSignInError(redirectError);
        return;
      }
    }
    showSignInError(error);
  }
}

async function signOutGoogle() {
  if (!auth) return;
  try {
    stopCloudWatcher();
    await signOut(auth);
    notify("已登出帳戶（目前切換為訪客本機模式）");
  } catch (error) {
    showSignInError(error);
  }
}

function generateRandomBase64Url(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Base64Url(plain) {
  const data = new TextEncoder().encode(plain);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const bytes = new Uint8Array(digest);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function saveLineOAuthState(payload) {
  const serialized = JSON.stringify({ ...payload, createdAt: Date.now() });
  let stored = false;
  try {
    sessionStorage.setItem(LINE_OAUTH_STATE_KEY, serialized);
    stored = true;
  } catch {
    // Fallback to localStorage below
  }
  try {
    localStorage.setItem(LINE_OAUTH_STATE_KEY, serialized);
    stored = true;
  } catch {
    // Ignore localStorage failure
  }
  return stored;
}

function consumeLineOAuthState() {
  let raw = null;
  try {
    raw = sessionStorage.getItem(LINE_OAUTH_STATE_KEY);
    sessionStorage.removeItem(LINE_OAUTH_STATE_KEY);
  } catch {
    raw = null;
  }
  try {
    if (!raw) {
      raw = localStorage.getItem(LINE_OAUTH_STATE_KEY);
    }
    localStorage.removeItem(LINE_OAUTH_STATE_KEY);
  } catch {
    // Ignore localStorage failure
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.createdAt && Date.now() - parsed.createdAt > 15 * 60 * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setLineDiagnostic(stage, detail = "") {
  try {
    const statusEl = document.getElementById("account-status");
    if (statusEl) {
      statusEl.setAttribute("data-line-stage", stage);
      if (detail) statusEl.setAttribute("data-line-detail", String(detail).slice(0, 180));
    }
    localStorage.setItem(
      "cineradar_line_diag_v1",
      JSON.stringify({ ts: new Date().toISOString(), stage, detail: String(detail).slice(0, 180) })
    );
  } catch {
    // Ignore diagnostic storage failures
  }
}

async function signInWithLine() {
  if (!lineConfig.tokenExchangeEndpoint) {
    if (typeof handlers.onLineSetupNeeded === "function") {
      handlers.onLineSetupNeeded(lineConfig);
    } else {
      notify("尚未部署 LINE 登入驗證後端，請依 LINE_SETUP.md 設定後端端點網址。");
    }
    return;
  }

  const state = generateRandomBase64Url(16);
  const nonce = generateRandomBase64Url(16);
  const codeVerifier = generateRandomBase64Url(32);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  if (!saveLineOAuthState({ state, codeVerifier, redirectUri: lineConfig.redirectUri })) {
    notify("瀏覽器無法寫入暫存狀態，請檢查隱私設定後重試。");
    return;
  }

  setLineDiagnostic("redirecting_to_line", lineConfig.redirectUri);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: lineConfig.channelId,
    redirect_uri: lineConfig.redirectUri,
    state,
    scope: "profile openid",
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: "S256"
  });

  window.location.assign(`https://access.line.me/oauth2/v2.1/authorize?${params.toString()}`);
}

async function handleLineCallbackIfPresent() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const errorParam = params.get("error");

  if (!code && !errorParam) {
    try {
      const prev = localStorage.getItem("cineradar_line_diag_v1");
      const statusEl = document.getElementById("account-status");
      if (prev && statusEl) {
        const parsed = JSON.parse(prev);
        if (parsed?.stage) statusEl.setAttribute("data-line-stage", parsed.stage);
        if (parsed?.detail) statusEl.setAttribute("data-line-detail", parsed.detail);
      }
    } catch {
      // Ignore diagnostic restore failures
    }
    return;
  }

  // Clean OAuth query params from address bar immediately
  try {
    const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
    window.history.replaceState({}, document.title, cleanUrl);
  } catch {
    // Ignore history error
  }

  if (errorParam) {
    const desc = params.get("error_description") || errorParam;
    setLineDiagnostic("oauth_error", desc);
    notify(`LINE 登入已取消或失敗：${desc}`);
    return;
  }

  const savedSession = consumeLineOAuthState();

  if (!savedSession || !savedSession.state || savedSession.state !== state) {
    setLineDiagnostic("state_mismatch", savedSession ? "state_diff" : "missing_saved_state");
    notify("LINE 登入驗證狀態已過期或不符，請重新點擊 LINE 登入。");
    return;
  }

  if (!lineConfig.tokenExchangeEndpoint || !auth) {
    setLineDiagnostic("missing_endpoint_or_auth");
    notify("尚未設定 LINE 驗證後端端點。");
    return;
  }

  try {
    setLineDiagnostic("exchanging_token");
    notify("正在完成 LINE 帳號驗證…");
    const res = await fetch(lineConfig.tokenExchangeEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code,
        codeVerifier: savedSession.codeVerifier,
        redirectUri: savedSession.redirectUri
      })
    });
    const data = await res.json();
    if (!res.ok || !data.customToken) {
      throw new Error(data.error || `LINE 驗證失敗 (${res.status})`);
    }

    setLineDiagnostic("signing_in_firebase");
    const cred = await signInWithCustomToken(auth, data.customToken);
    if (cred && cred.user && data.profile) {
      const updates = {};
      if (data.profile.displayName && cred.user.displayName !== data.profile.displayName) {
        updates.displayName = data.profile.displayName;
      }
      if (data.profile.photoURL && cred.user.photoURL !== data.profile.photoURL) {
        updates.photoURL = data.profile.photoURL;
      }
      if (Object.keys(updates).length > 0) {
        await updateProfile(cred.user, updates);
        if (typeof handlers.onAuthChange === "function") {
          handlers.onAuthChange(cred.user, firebaseReady);
        }
      }
    }
    setLineDiagnostic("success", cred?.user?.uid || "signed_in");
    notify(`歡迎回來，${data?.profile?.displayName || "LINE 使用者"}！`);
  } catch (err) {
    console.error("LINE callback exchange error:", err);
    setLineDiagnostic("exchange_error", err?.message || "unknown");
    notify(`LINE 登入失敗：${err?.message || "請稍後再試"}`);
  }
}

function syncProfile(payload) {
  if (!currentUser || !db || !cloudReady) return;
  const userId = currentUser.uid;
  const profileRef = doc(db, "users", userId, "cineradar", "profile");
  const cleanData = {
    favoriteTheaters: Array.isArray(payload.favoriteTheaters) ? [...payload.favoriteTheaters] : [],
    savedShowtimes: Array.isArray(payload.savedShowtimes) ? payload.savedShowtimes.map((x) => ({ ...x })) : [],
    likedMovies: Array.isArray(payload.likedMovies) ? [...payload.likedMovies] : [],
    updatedAt: serverTimestamp()
  };

  writeQueue = writeQueue
    .then(async () => {
      if (!currentUser || currentUser.uid !== userId) return;
      await setDoc(profileRef, cleanData, { merge: true });
    })
    .catch((error) => {
      console.error("Firestore sync error:", error);
      notify("雲端同步失敗，變更已保留在本機。");
    });
}

function init(callbacks = {}) {
  handlers = { ...handlers, ...callbacks };

  if (typeof handlers.onAuthChange === "function") {
    handlers.onAuthChange(currentUser, firebaseReady);
  }

  if (!firebaseReady || !auth) return;

  getRedirectResult(auth).catch(showSignInError);
  handleLineCallbackIfPresent();

  onAuthStateChanged(auth, (user) => {
    currentUser = user || null;
    if (typeof handlers.onAuthChange === "function") {
      handlers.onAuthChange(currentUser, firebaseReady);
    }
    if (currentUser) {
      migrateAndWatchProfile(currentUser);
    } else {
      stopCloudWatcher();
    }
  });
}

async function submitErrorReport(payload = {}) {
  if (!db || !firebaseReady) {
    throw new Error("Firestore 尚未就緒，請稍後再試。");
  }
  const reportRef = doc(collection(db, "error_reports"));
  const parsedPrice =
    payload.actualPrice !== undefined && payload.actualPrice !== null && payload.actualPrice !== ""
      ? Number(payload.actualPrice)
      : null;

  const record = {
    reportId: reportRef.id,
    uid: currentUser ? currentUser.uid : null,
    showtimeId: String(payload.showtimeId || ""),
    theaterName: String(payload.theaterName || ""),
    movieTitle: String(payload.movieTitle || ""),
    issueType: ["price_mismatch", "sold_out", "canceled"].includes(payload.issueType)
      ? payload.issueType
      : "price_mismatch",
    actualPrice: Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : null,
    comment: String(payload.comment || "").slice(0, 500),
    createdAt: serverTimestamp()
  };

  await setDoc(reportRef, record);
  return { reportId: reportRef.id };
}

async function submitFeedbackSurvey(payload = {}) {
  if (!db || !firebaseReady) {
    throw new Error("Firestore 尚未就緒，請稍後再試。");
  }
  const surveyRef = doc(collection(db, "feedback_surveys"));
  const numRating = Math.min(5, Math.max(1, Number(payload.rating) || 5));

  const record = {
    surveyId: surveyRef.id,
    uid: currentUser ? currentUser.uid : null,
    rating: numRating,
    helpfulFeatures: Array.isArray(payload.helpfulFeatures)
      ? payload.helpfulFeatures.map((x) => String(x)).slice(0, 10)
      : [],
    suggestion: String(payload.suggestion || "").slice(0, 500),
    createdAt: serverTimestamp()
  };

  await setDoc(surveyRef, record);
  return { surveyId: surveyRef.id };
}

window.CineRadarCloud = {
  init,
  signInWithGoogle,
  signInWithLine,
  signOutGoogle,
  syncProfile,
  submitErrorReport,
  submitFeedbackSurvey,
  getLineConfig: () => ({ ...lineConfig }),
  isReady: () => firebaseReady,
  getCurrentUser: () => currentUser
};

window.dispatchEvent(new Event("cineradar-cloud-ready"));
