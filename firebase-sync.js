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
  // 部署完 backend/cloudflare-worker 或 backend/firebase-functions 後，填入端點網址即可啟用 LINE 登入：
  tokenExchangeEndpoint: ""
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

  try {
    sessionStorage.setItem(
      LINE_OAUTH_STATE_KEY,
      JSON.stringify({ state, codeVerifier, redirectUri: lineConfig.redirectUri })
    );
  } catch {
    notify("瀏覽器無法寫入暫存狀態，請檢查隱私設定後重試。");
    return;
  }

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

  if (!code && !errorParam) return;

  // Clean OAuth query params from address bar immediately
  try {
    const cleanUrl = `${window.location.pathname}${window.location.hash || ""}`;
    window.history.replaceState({}, document.title, cleanUrl);
  } catch {
    // Ignore history error
  }

  if (errorParam) {
    const desc = params.get("error_description") || errorParam;
    notify(`LINE 登入已取消或失敗：${desc}`);
    return;
  }

  let savedSession = null;
  try {
    const raw = sessionStorage.getItem(LINE_OAUTH_STATE_KEY);
    sessionStorage.removeItem(LINE_OAUTH_STATE_KEY);
    savedSession = raw ? JSON.parse(raw) : null;
  } catch {
    savedSession = null;
  }

  if (!savedSession || !savedSession.state || savedSession.state !== state) {
    notify("LINE 登入驗證狀態已過期或不符，請重新點擊 LINE 登入。");
    return;
  }

  if (!lineConfig.tokenExchangeEndpoint || !auth) {
    notify("尚未設定 LINE 驗證後端端點。");
    return;
  }

  try {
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
      throw new Error(data.error || "LINE 驗證失敗");
    }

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
    notify(`歡迎回來，${data?.profile?.displayName || "LINE 使用者"}！`);
  } catch (err) {
    console.error("LINE callback exchange error:", err);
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

window.CineRadarCloud = {
  init,
  signInWithGoogle,
  signInWithLine,
  signOutGoogle,
  syncProfile,
  getLineConfig: () => ({ ...lineConfig }),
  isReady: () => firebaseReady,
  getCurrentUser: () => currentUser
};

window.dispatchEvent(new Event("cineradar-cloud-ready"));
