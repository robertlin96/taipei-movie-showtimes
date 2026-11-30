import { initializeApp } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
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
    notify("已登出 Google 帳戶（目前切換為訪客本機模式）");
  } catch (error) {
    showSignInError(error);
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
  signOutGoogle,
  syncProfile,
  isReady: () => firebaseReady,
  getCurrentUser: () => currentUser
};

window.dispatchEvent(new Event("cineradar-cloud-ready"));
