(function () {
  "use strict";

  const {
    MAX_DAYS,
    LIVE_ENDPOINT,
    BRANDS,
    FORMAT_META,
    THEATERS,
    MOVIES,
    getTargetDate,
    getTimePeriod,
    calculatePricing,
    generateShowtimesForDate,
    minutesToHHMM
  } = window.CineRadarData;

  const STORAGE_KEY_FAVS = "cineradar_fav_theaters_v1";
  const STORAGE_KEY_SAVED_SHOWTIMES = "cineradar_saved_showtimes_v1";

  const ZONES = [
    { id: "all", label: "全部雙北" },
    { id: "taipei", label: "台北市" },
    { id: "new-taipei", label: "新北市" },
    { id: "信義／東區", label: "信義／東區" },
    { id: "北車／西門", label: "北車／西門" },
    { id: "中山／大直", label: "中山／大直" },
    { id: "板橋／土城", label: "板橋／土城" },
    { id: "中永和", label: "中永和" },
    { id: "新莊／林口", label: "新莊／林口" }
  ];

  const PERIODS = [
    { id: "all", label: "全時段" },
    { id: "morning", label: "早場 (<12:00)" },
    { id: "afternoon", label: "下午 (12–18)" },
    { id: "evening", label: "晚間 (18–22)" },
    { id: "latenight", label: "午夜 (22:00+)" }
  ];

  const state = {
    view: "movie",               // "movie" | "theater"
    dateOffset: 0,               // 0..27 (4 weeks)
    selectedWeek: 0,             // 0..3
    hidePast: true,
    favOnly: false,
    showAllMovies: false,
    searchQuery: "",
    selectedMovieId: MOVIES[0].id,
    selectedTheaterId: THEATERS[0].id,
    zoneFilter: "all",
    brandFilter: "all",
    formatFilter: "all",
    periodFilter: "all",
    sortBy: "soonest",           // "soonest" | "cheapest" | "zone"
    theaterViewZone: "all",
    theaterViewBrand: "all",
    favorites: loadFavorites(),
    savedShowtimes: loadSavedShowtimes(),
    compareList: [],
    likedMovies: [],
    hasAutoFocusedLiked: false,
    hasManualMoviePick: false,
    currentUser: null,
    modalShowtime: null,
    modalTicketType: "adultFull",
    modalQty: 2
  };

  const liveDayCache = new Map();
  const liveInflight = new Map();
  const publishedDatesSet = new Set();
  const movieRegistry = new Map(MOVIES.map((m) => [m.id, m]));
  let hasLoadedTodayLive = false;

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_FAVS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(STORAGE_KEY_FAVS, JSON.stringify(state.favorites));
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }

  function loadSavedShowtimes() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED_SHOWTIMES);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveSavedShowtimesLocal() {
    try {
      localStorage.setItem(STORAGE_KEY_SAVED_SHOWTIMES, JSON.stringify(state.savedShowtimes));
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }

  function syncCloudState() {
    if (window.CineRadarCloud && typeof window.CineRadarCloud.syncProfile === "function") {
      window.CineRadarCloud.syncProfile({
        favoriteTheaters: state.favorites,
        savedShowtimes: state.savedShowtimes,
        likedMovies: state.likedMovies
      });
    }
  }

  function findMovieById(id) {
    return movieRegistry.get(id) || MOVIES.find((m) => m.id === id) || null;
  }

  function getActiveMoviesForOffset(offset = state.dateOffset) {
    const info = getDateInfo(offset);
    const entry = liveDayCache.get(info.isoDate);
    if (entry && (entry.status === "ready" || entry.status === "projected")) {
      return entry.movies;
    }
    const todayEntry = liveDayCache.get(getDateInfo(0).isoDate);
    if (todayEntry && todayEntry.status === "ready") {
      return todayEntry.movies;
    }
    return [];
  }

  function hasLoadedAllPublishedDates() {
    if (!hasLoadedTodayLive || publishedDatesSet.size === 0) return false;
    for (const iso of publishedDatesSet) {
      const entry = liveDayCache.get(iso);
      if (!entry || entry.status === "loading" || entry.status === "error") {
        return false;
      }
    }
    return true;
  }

  function getAllActiveMovieIdsAcrossCache() {
    const ids = new Set();
    for (const entry of liveDayCache.values()) {
      if (entry && (entry.status === "ready" || entry.status === "projected") && Array.isArray(entry.movies)) {
        entry.movies.forEach((m) => ids.add(m.id));
      }
    }
    return ids;
  }

  function pruneActiveLikedMovies(rawIds) {
    const seen = new Set();
    const result = [];
    const canPrune = hasLoadedAllPublishedDates();
    const activeMovieIds = canPrune ? getAllActiveMovieIdsAcrossCache() : null;
    (rawIds || []).forEach((id) => {
      if (!seen.has(id) && (!activeMovieIds || activeMovieIds.has(id))) {
        seen.add(id);
        result.push(id);
      }
    });
    return result;
  }

  function toggleLikedMovie(movieId) {
    if (!state.currentUser) {
      showToast("請先點擊右上方「Google 登入」或「LINE 登入」以啟用愛心置頂功能");
      return;
    }
    const idx = state.likedMovies.indexOf(movieId);
    const movie = findMovieById(movieId);
    const title = movie ? movie.title : "此電影";
    if (idx >= 0) {
      state.likedMovies.splice(idx, 1);
      showToast(`已取消「${title}」愛心置頂`);
    } else {
      // Unshift so newly liked movie jumps straight to position #1
      state.likedMovies.unshift(movieId);
      state.selectedMovieId = movieId;
      state.hasManualMoviePick = true;
      showToast(`已將「${title}」設為紅心置頂（下映前排在最前）`);
    }
    syncCloudState();
    renderAll();
  }

  function getOrderedMovies(list) {
    if (!state.currentUser || state.likedMovies.length === 0) {
      return list;
    }
    const rankMap = new Map(state.likedMovies.map((id, i) => [id, i]));
    return list.slice().sort((a, b) => {
      const ra = rankMap.has(a.id) ? rankMap.get(a.id) : Number.MAX_SAFE_INTEGER;
      const rb = rankMap.has(b.id) ? rankMap.get(b.id) : Number.MAX_SAFE_INTEGER;
      return ra - rb;
    });
  }

  function toggleFavorite(theaterId) {
    const idx = state.favorites.indexOf(theaterId);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      showToast("已從常用影城移除");
    } else {
      state.favorites.push(theaterId);
      showToast("已加入常用影城收藏");
    }
    saveFavorites();
    syncCloudState();
    renderAll();
  }

  function getSavedShowtimeKey(s) {
    const info = getDateInfo(s.dateOffset);
    return `${info.isoDate}|${s.theaterId}|${s.movieId}|${s.format}|${s.startMinutes}`;
  }

  function toggleSavedShowtime(s) {
    const key = getSavedShowtimeKey(s);
    const idx = state.savedShowtimes.findIndex((item) => item.key === key);
    if (idx >= 0) {
      state.savedShowtimes.splice(idx, 1);
      showToast("已從「我的場次」移除");
    } else {
      const movie = findMovieById(s.movieId);
      const theater = THEATERS.find((t) => t.id === s.theaterId);
      const info = getDateInfo(s.dateOffset);
      state.savedShowtimes.push({
        key,
        isoDate: info.isoDate,
        dateFull: info.full,
        startTime: s.startTime,
        endTime: s.endTime,
        movieId: s.movieId,
        movieTitle: movie ? movie.title : s.movieId,
        theaterId: s.theaterId,
        theaterName: theater ? theater.name : s.theaterId,
        format: s.format,
        hallLabel: s.hallLabel,
        minPrice: s.pricing.displayMinPrice,
        bookingUrl: s.bookingUrl
      });
      state.savedShowtimes.sort((a, b) =>
        `${a.isoDate} ${a.startTime}`.localeCompare(`${b.isoDate} ${b.startTime}`)
      );
      showToast(state.currentUser ? "已收藏場次並同步到雲端帳號" : "已收藏場次（登入 Google / LINE 可跨裝置同步）");
    }
    saveSavedShowtimesLocal();
    syncCloudState();
    renderTopBar();
    if (state.modalShowtime) {
      renderModalBody();
    }
  }

  function cleanMovieTitle(str) {
    return String(str || "")
      .replace(/<\/li>[\s\S]*$/i, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function enrichLivePayload(data, dateOffset) {
    const info = getDateInfo(dateOffset);
    const theaterById = Object.fromEntries(THEATERS.map((t) => [t.id, t]));
    const movies = Array.isArray(data.movies)
      ? data.movies.map((rawMovie) => {
          const cleanTitle = cleanMovieTitle(rawMovie.title) || rawMovie.id || "熱映電影";
          const cleanEn = cleanMovieTitle(rawMovie.enTitle);
          const cleanSummary = String(rawMovie.summary || "").includes("<")
            ? `${cleanTitle}｜片長 ${rawMovie.runtime || 110} 分鐘｜資料即時同步自開眼電影網雙北各影城時刻表；實際座位與最終票價以影城官網為準。`
            : rawMovie.summary;
          return {
            ...rawMovie,
            title: cleanTitle,
            enTitle: cleanEn,
            summary: cleanSummary
          };
        })
      : [];
    const movieById = new Map();
    movies.forEach((m) => {
      movieById.set(m.id, m);
      movieRegistry.set(m.id, m);
    });

    const enriched = [];
    (data.showtimes || []).forEach((raw) => {
      const theater = theaterById[raw.theaterId];
      const movie = movieById.get(raw.movieId);
      if (!theater || !movie) return;
      const format = FORMAT_META[raw.format] ? raw.format : "2D";
      const startMinutes = Number(raw.startMinutes);
      const endMinutes = startMinutes + (movie.runtime || 110);
      const pricing = calculatePricing(theater, movie, format, startMinutes, info.isWeekend);
      enriched.push({
        id: `${dateOffset}-${theater.id}-${movie.id}-${format}-${startMinutes}-${raw.hallLabel || ""}`,
        dateOffset,
        theaterId: theater.id,
        movieId: movie.id,
        format,
        hallLabel: raw.hallLabel || (format === "2D" ? "數位 2D" : FORMAT_META[format].label),
        startMinutes,
        endMinutes,
        startTime: raw.startTime || minutesToHHMM(startMinutes),
        endTime: minutesToHHMM(endMinutes),
        period: getTimePeriod(startMinutes),
        pricing,
        bookingUrl: theater.bookingUrl,
        isLive: true
      });
    });

    return { movies, showtimes: enriched };
  }

  function buildProjectedDayData(dateOffset) {
    const poolMap = new Map();
    // Prioritize liked movies and real movies from published ready days (today + upcoming premieres)
    state.likedMovies.forEach((id) => {
      const mv = findMovieById(id);
      if (mv && !poolMap.has(mv.id)) poolMap.set(mv.id, mv);
    });
    for (const entry of liveDayCache.values()) {
      if (entry && entry.status === "ready" && Array.isArray(entry.movies)) {
        entry.movies.forEach((mv) => {
          if (!poolMap.has(mv.id)) poolMap.set(mv.id, mv);
        });
      }
    }
    const hasLivePool = poolMap.size > 0;
    const seedMovies = hasLivePool
      ? Array.from(poolMap.values()).slice(0, 18)
      : MOVIES.slice();
    seedMovies.forEach((m) => movieRegistry.set(m.id, m));

    const showtimes = generateShowtimesForDate(dateOffset, seedMovies);
    return {
      status: "projected",
      isProjectedFromLive: hasLivePool,
      sourceName: hasLivePool ? "本週真實熱映片單 × 影城常態排片推估" : "雙北影城常態排片參考",
      publishedDates: Array.from(publishedDatesSet).sort(),
      fetchedAt: new Date().toISOString(),
      movies: seedMovies,
      showtimes
    };
  }

  async function ensureLiveShowtimesLoaded(dateOffset, forceRefresh = false) {
    const info = getDateInfo(dateOffset);
    const isoDate = info.isoDate;
    if (!forceRefresh) {
      const existing = liveDayCache.get(isoDate);
      if (existing && (existing.status === "ready" || existing.status === "projected")) {
        return;
      }
    }
    if (liveInflight.has(isoDate)) return liveInflight.get(isoDate);

    liveDayCache.set(isoDate, { status: "loading", movies: [], showtimes: [], offset: dateOffset });

    const reqPromise = (async () => {
      try {
        const res = await fetch(`${LIVE_ENDPOINT}?date=${encodeURIComponent(isoDate)}`, {
          cache: "no-store"
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        (data.publishedDates || []).forEach((d) => publishedDatesSet.add(d));
        const { movies, showtimes } = enrichLivePayload(data, dateOffset);
        const isPublished = Boolean(data.isPublished && showtimes.length > 0 && movies.length > 0);
        if (isPublished) {
          publishedDatesSet.add(isoDate);
          liveDayCache.set(isoDate, {
            status: "ready",
            offset: dateOffset,
            sourceName: data.sourceName || "開眼電影網即時時刻表",
            publishedDates: data.publishedDates || [],
            fetchedAt: data.fetchedAt || new Date().toISOString(),
            theaterStats: data.theaterStats || { total: THEATERS.length, succeeded: THEATERS.length },
            movies,
            showtimes
          });
        } else {
          // Theater hasn't published formal timetable yet (e.g. Week 2–4 or pre-Tuesday release) -> project smoothly using real live movies
          liveDayCache.set(isoDate, {
            offset: dateOffset,
            ...buildProjectedDayData(dateOffset)
          });
        }

        if (dateOffset === 0) {
          hasLoadedTodayLive = true;
          // Pre-warm published upcoming dates silently so future-release favorites (e.g. tomorrow's premieres) stay active
          for (let off = 1; off < MAX_DAYS; off++) {
            const upIso = getDateInfo(off).isoDate;
            if (publishedDatesSet.has(upIso) && !liveDayCache.has(upIso)) {
              ensureLiveShowtimesLoaded(off);
            }
          }
        }

        // Refresh any projected dates cached earlier before real movies arrived
        if (isPublished) {
          for (const [cachedIso, cachedVal] of liveDayCache.entries()) {
            if (cachedVal && cachedVal.status === "projected" && typeof cachedVal.offset === "number") {
              liveDayCache.set(cachedIso, {
                offset: cachedVal.offset,
                ...buildProjectedDayData(cachedVal.offset)
              });
            }
          }
        }

        if (hasLoadedAllPublishedDates() && state.currentUser && state.likedMovies.length > 0) {
          const pruned = pruneActiveLikedMovies(state.likedMovies);
          if (pruned.length !== state.likedMovies.length) {
            state.likedMovies = pruned;
            syncCloudState();
          }
        }
      } catch (err) {
        if (dateOffset > 0) {
          liveDayCache.set(isoDate, {
            offset: dateOffset,
            ...buildProjectedDayData(dateOffset)
          });
        } else {
          liveDayCache.set(isoDate, {
            status: "error",
            offset: dateOffset,
            errorMessage: err?.message || "無法取得即時資料",
            movies: [],
            showtimes: []
          });
        }
      } finally {
        liveInflight.delete(isoDate);
        renderAll();
      }
    })();

    liveInflight.set(isoDate, reqPromise);
    return reqPromise;
  }

  function getShowtimes(dateOffset) {
    const info = getDateInfo(dateOffset);
    const entry = liveDayCache.get(info.isoDate);
    if (!entry) {
      ensureLiveShowtimesLoaded(dateOffset);
      return [];
    }
    return entry.status === "ready" || entry.status === "projected" ? entry.showtimes : [];
  }

  function getCurrentAnchorMinutes() {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }

  function getDateInfo(offset) {
    const d = getTargetDate(offset);
    const weekdays = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const day = d.getDay();
    const isWeekend = day === 0 || day === 6;
    const prefix =
      offset === 0 ? "今天" : offset === 1 ? "明天" : offset === 2 ? "後天" : `${mm}/${dd}`;
    const label = offset <= 2 ? `${prefix} ${mm}/${dd}` : `${mm}/${dd}`;
    return {
      offset,
      isoDate: `${yyyy}-${mm}-${dd}`,
      mmdd: `${mm}/${dd}`,
      label,
      sub: weekdays[day],
      isWeekend,
      weekNumber: Math.floor(offset / 7) + 1,
      full: `${yyyy}/${mm}/${dd} (${weekdays[day]})`
    };
  }

  function isShowtimePast(showtime) {
    if (state.dateOffset !== 0) return false;
    return showtime.startMinutes < getCurrentAnchorMinutes();
  }

  function formatCountdown(startMinutes) {
    if (state.dateOffset > 0) {
      if (state.dateOffset === 1) return "明天場次";
      if (state.dateOffset === 2) return "後天場次";
      const info = getDateInfo(state.dateOffset);
      return `${state.dateOffset} 天後（${info.mmdd} ${info.sub}）`;
    }
    const diff = startMinutes - getCurrentAnchorMinutes();
    if (diff < 0) return "已開演";
    if (diff === 0) return "即將開演";
    if (diff < 60) return `${diff} 分鐘後開演`;
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    return m === 0 ? `${h} 小時後` : `${h} 小時 ${m} 分後`;
  }

  function matchesZone(theater, zoneValue) {
    if (zoneValue === "all") return true;
    if (zoneValue === "taipei" || zoneValue === "new-taipei") {
      return theater.city === zoneValue;
    }
    return theater.zone === zoneValue;
  }

  function matchesSearch(textList, query) {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    return textList.some((t) => String(t).toLowerCase().includes(q));
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // DOM Elements
  const els = {
    dateTabs: document.getElementById("date-tabs"),
    weekTabs: document.getElementById("week-tabs"),
    activeDateBadge: document.getElementById("active-date-badge"),
    btnPrevDay: document.getElementById("btn-prev-day"),
    btnNextDay: document.getElementById("btn-next-day"),
    btnToday: document.getElementById("btn-today"),
    datePickerInput: document.getElementById("date-picker-input"),
    clockReadout: document.getElementById("clock-readout"),
    liveBadgePill: document.getElementById("live-badge-pill"),
    liveSourceStatus: document.getElementById("live-source-status"),
    tabByMovie: document.getElementById("tab-by-movie"),
    tabByTheater: document.getElementById("tab-by-theater"),
    btnToggleFavOnly: document.getElementById("btn-toggle-fav-only"),
    favCountBadge: document.getElementById("fav-count-badge"),
    btnSavedShowtimes: document.getElementById("btn-saved-showtimes"),
    savedCountBadge: document.getElementById("saved-count-badge"),
    btnCompareTray: document.getElementById("btn-compare-tray"),
    compareCountBadge: document.getElementById("compare-count-badge"),
    accountStatus: document.getElementById("account-status"),
    btnGoogleSignin: document.getElementById("btn-google-signin"),
    btnLineSignin: document.getElementById("btn-line-signin"),
    btnGoogleSignout: document.getElementById("btn-google-signout"),
    searchInput: document.getElementById("search-input"),
    btnClearSearch: document.getElementById("btn-clear-search"),
    chkHidePast: document.getElementById("chk-hide-past"),
    viewMovie: document.getElementById("view-movie"),
    viewTheater: document.getElementById("view-theater"),
    movieCountPill: document.getElementById("movie-count-pill"),
    btnHeartPerkHint: document.getElementById("btn-heart-perk-hint"),
    movieGrid: document.getElementById("movie-grid"),
    selectedMoviePanel: document.getElementById("selected-movie-panel"),
    filterZoneRow: document.getElementById("filter-zone-row"),
    filterBrandRow: document.getElementById("filter-brand-row"),
    filterFormatRow: document.getElementById("filter-format-row"),
    filterPeriodRow: document.getElementById("filter-period-row"),
    resultsSummary: document.getElementById("results-summary"),
    sortSelect: document.getElementById("sort-select"),
    btnResetFilters: document.getElementById("btn-reset-filters"),
    theaterResultsList: document.getElementById("theater-results-list"),
    theaterDirCountPill: document.getElementById("theater-dir-count-pill"),
    theaterViewZoneRow: document.getElementById("theater-view-zone-row"),
    theaterViewBrandRow: document.getElementById("theater-view-brand-row"),
    theaterDirectoryGrid: document.getElementById("theater-directory-grid"),
    theaterScheduleDetail: document.getElementById("theater-schedule-detail"),
    modal: document.getElementById("showtime-modal"),
    modalBody: document.getElementById("modal-body"),
    modalCloseBtn: document.getElementById("modal-close-btn"),
    postBookingCard: document.getElementById("post-booking-card"),
    postBookingContext: document.getElementById("post-booking-context"),
    btnClosePostBooking: document.getElementById("btn-close-post-booking"),
    pbTabSurvey: document.getElementById("pb-tab-survey"),
    pbTabReport: document.getElementById("pb-tab-report"),
    pbFormSurvey: document.getElementById("pb-form-survey"),
    pbFormReport: document.getElementById("pb-form-report"),
    pbStarRow: document.getElementById("pb-star-row"),
    pbStarCaption: document.getElementById("pb-star-caption"),
    pbFeatureChips: document.getElementById("pb-feature-chips"),
    pbSuggestion: document.getElementById("pb-suggestion"),
    pbSurveyUidHint: document.getElementById("pb-survey-uid-hint"),
    btnSubmitSurvey: document.getElementById("btn-submit-survey"),
    pbReportTarget: document.getElementById("pb-report-target"),
    pbIssueTypeRow: document.getElementById("pb-issue-type-row"),
    pbActualPrice: document.getElementById("pb-actual-price"),
    pbReportComment: document.getElementById("pb-report-comment"),
    pbReportUidHint: document.getElementById("pb-report-uid-hint"),
    btnSubmitReport: document.getElementById("btn-submit-report"),
    toast: document.getElementById("toast")
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 2400);
  }

  function updateAccountUI() {
    const user = state.currentUser;
    if (user) {
      const label = escapeHtml(user.displayName || user.email || "已登入帳戶");
      const avatarHtml = user.photoURL
        ? `<img class="account-avatar" src="${escapeHtml(user.photoURL)}" alt="" referrerpolicy="no-referrer" />`
        : "";
      els.accountStatus.innerHTML = `${avatarHtml}<span>${label}</span>`;
      els.btnGoogleSignin.classList.add("hidden");
      if (els.btnLineSignin) els.btnLineSignin.classList.add("hidden");
      els.btnGoogleSignout.classList.remove("hidden");

      if (els.btnHeartPerkHint) {
        els.btnHeartPerkHint.classList.add("is-signed-in");
        els.btnHeartPerkHint.textContent =
          state.likedMovies.length > 0
            ? `♥ 已置頂 ${state.likedMovies.length} 部電影（下映前自動排最前）`
            : "♥ 點擊封面右下角愛心可置頂電影";
      }
    } else {
      els.accountStatus.textContent = "訪客模式";
      els.btnGoogleSignin.classList.remove("hidden");
      if (els.btnLineSignin) els.btnLineSignin.classList.remove("hidden");
      els.btnGoogleSignout.classList.add("hidden");

      if (els.btnHeartPerkHint) {
        els.btnHeartPerkHint.classList.remove("is-signed-in");
        els.btnHeartPerkHint.textContent = "♡ 登入 Google / LINE 可點愛心置頂電影";
      }
    }
  }

  function setDateOffset(nextOffset) {
    const clamped = Math.max(0, Math.min(MAX_DAYS - 1, Number(nextOffset) || 0));
    state.dateOffset = clamped;
    state.selectedWeek = Math.floor(clamped / 7);
    ensureLiveShowtimesLoaded(clamped);
    renderAll();
  }

  function renderTopBar() {
    const anchor = getCurrentAnchorMinutes();
    els.clockReadout.textContent = minutesToHHMM(anchor);

    const activeDateInfo = getDateInfo(state.dateOffset);
    const activeEntry = liveDayCache.get(activeDateInfo.isoDate);
    if (els.liveBadgePill) {
      const isProjected = activeEntry && activeEntry.status === "projected";
      els.liveBadgePill.textContent = isProjected ? "預估排片參考" : "即時真實時刻表";
      els.liveBadgePill.classList.toggle("live-pill", !isProjected);
      els.liveBadgePill.classList.toggle("projected-pill", Boolean(isProjected));
    }
    if (els.liveSourceStatus) {
      if (!activeEntry || activeEntry.status === "loading") {
        els.liveSourceStatus.textContent = `正在連線開眼電影網，載入 ${activeDateInfo.full} 雙北 ${THEATERS.length} 間影城真實場次…`;
      } else if (activeEntry.status === "ready") {
        els.liveSourceStatus.textContent = `資料來源：${activeEntry.sourceName}（${activeDateInfo.full} · 共 ${activeEntry.movies.length} 部熱映 / ${activeEntry.showtimes.length} 場真實場次；餘位請依官網即時查詢）`;
      } else if (activeEntry.status === "projected") {
        els.liveSourceStatus.textContent = `${activeDateInfo.full} 影城尚未正式公告排片（通常週二／三更新），以下依本週真實熱映片單為您預估 ${activeEntry.movies.length} 部 / ${activeEntry.showtimes.length} 場參考場次。`;
      } else {
        els.liveSourceStatus.textContent = `即時時刻表連線失敗（${activeEntry.errorMessage || "請稍後重試"}）。`;
      }
    }

    els.tabByMovie.classList.toggle("is-active", state.view === "movie");
    els.tabByTheater.classList.toggle("is-active", state.view === "theater");

    els.viewMovie.classList.toggle("hidden", state.view !== "movie");
    els.viewTheater.classList.toggle("hidden", state.view !== "theater");

    els.favCountBadge.textContent = String(state.favorites.length);
    els.btnToggleFavOnly.classList.toggle("is-active", state.favOnly);
    els.btnToggleFavOnly.setAttribute("aria-pressed", String(state.favOnly));
    els.savedCountBadge.textContent = String(state.savedShowtimes.length);
    if (els.compareCountBadge) {
      els.compareCountBadge.textContent = String(state.compareList.length);
    }
    if (els.btnCompareTray) {
      els.btnCompareTray.classList.toggle("is-active", state.compareList.length >= 2);
    }
    updateAccountUI();

    els.btnClearSearch.classList.toggle("hidden", !state.searchQuery);

    const minDateInfo = getDateInfo(0);
    const maxDateInfo = getDateInfo(MAX_DAYS - 1);

    els.activeDateBadge.textContent = `${activeDateInfo.full} · 第 ${activeDateInfo.weekNumber} 週 · ${activeDateInfo.isWeekend ? "週末場" : "平日場"}`;
    els.datePickerInput.min = minDateInfo.isoDate;
    els.datePickerInput.max = maxDateInfo.isoDate;
    els.datePickerInput.value = activeDateInfo.isoDate;
    els.btnPrevDay.disabled = state.dateOffset <= 0;
    els.btnNextDay.disabled = state.dateOffset >= MAX_DAYS - 1;
    els.btnToday.disabled = state.dateOffset === 0;

    // Render 4 week tabs (Week 1..4)
    const totalWeeks = Math.ceil(MAX_DAYS / 7);
    els.weekTabs.innerHTML = Array.from({ length: totalWeeks }, (_, weekIdx) => {
      const startOff = weekIdx * 7;
      const endOff = Math.min(MAX_DAYS - 1, startOff + 6);
      const startInfo = getDateInfo(startOff);
      const endInfo = getDateInfo(endOff);
      const active = state.selectedWeek === weekIdx ? "is-active" : "";
      const title = weekIdx === 0 ? "第1週" : `第${weekIdx + 1}週`;
      return `
        <button type="button" class="week-tab ${active}" data-week-index="${weekIdx}" role="tab" aria-selected="${state.selectedWeek === weekIdx}">
          ${title} (${startInfo.mmdd}–${endInfo.mmdd})
        </button>
      `;
    }).join("");

    // Render 7 day tabs for the active week
    const weekStart = state.selectedWeek * 7;
    const weekEnd = Math.min(MAX_DAYS - 1, weekStart + 6);
    const dayOffsets = [];
    for (let off = weekStart; off <= weekEnd; off++) {
      dayOffsets.push(off);
    }

    els.dateTabs.innerHTML = dayOffsets
      .map((offset) => {
        const info = getDateInfo(offset);
        const entry = liveDayCache.get(info.isoDate);
        const dayShowtimes =
          entry && (entry.status === "ready" || entry.status === "projected") ? entry.showtimes : [];
        const movieCount = new Set(dayShowtimes.map((s) => s.movieId)).size;
        const active = state.dateOffset === offset ? "is-active" : "";
        const weekendClass = info.isWeekend ? "is-weekend" : "";
        let metaText = "預估排片";
        if (entry && entry.status === "loading") {
          metaText = "載入中…";
        } else if (entry && entry.status === "ready") {
          metaText = `${movieCount} 部 · ${dayShowtimes.length} 場`;
        } else if (entry && entry.status === "projected") {
          metaText = `預估 ${dayShowtimes.length} 場`;
        } else if (publishedDatesSet.has(info.isoDate)) {
          metaText = "有真實場次";
        }
        return `
          <button type="button" class="date-tab ${active} ${weekendClass}" data-date-offset="${offset}" role="tab" aria-selected="${state.dateOffset === offset}">
            <div class="date-tab-top">
              <span class="date-tab-main">${escapeHtml(info.label)}</span>
              ${info.isWeekend ? '<span class="weekend-dot" title="週末場次"></span>' : ""}
            </div>
            <span class="date-tab-sub">${escapeHtml(info.sub)}${info.isWeekend ? " · 週末" : ""}</span>
            <span class="date-tab-meta">${metaText}</span>
          </button>
        `;
      })
      .join("");
  }

  function renderMovieGrid() {
    const activeDateInfo = getDateInfo(state.dateOffset);
    const activeEntry = liveDayCache.get(activeDateInfo.isoDate);
    if (!activeEntry || activeEntry.status === "loading") {
      els.movieCountPill.textContent = "載入真實場次中…";
      els.movieGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>正在從開眼電影網同步 ${escapeHtml(activeDateInfo.full)} 雙北即時時刻表…</h3>
          <p>系統正抓取 14 間雙北影城真實場次資料，約需 1 秒，請稍候。</p>
        </div>
      `;
      return;
    }

    if (activeEntry.status === "error") {
      els.movieCountPill.textContent = "連線異常";
      els.movieGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>無法取得即時電影時刻表</h3>
          <p>錯誤訊息：${escapeHtml(activeEntry.errorMessage || "網路請求失敗")}。</p>
          <button type="button" class="btn-primary-cta" style="margin-top:12px;" data-retry-live="${state.dateOffset}">重新連線取得真實資料</button>
        </div>
      `;
      return;
    }

    let projectedBannerHtml = "";
    if (activeEntry.status === "projected") {
      const pubButtons = Array.from(publishedDatesSet)
        .sort()
        .map((iso) => `<button type="button" class="filter-chip" data-jump-iso="${escapeHtml(iso)}">${escapeHtml(iso.slice(5).replace("-", "/"))}（真實）</button>`)
        .join("");
      projectedBannerHtml = `
        <div class="projected-notice-banner">
          <span>📅 <strong>${escapeHtml(activeDateInfo.full)} 影城尚未正式公告排片</strong>（雙北影城通常週二晚間至週三更新下週場次），以下先以本週真實熱映片單提供預估參考場次與票價試算：</span>
          ${pubButtons ? `<div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">${pubButtons}</div>` : ""}
        </div>
      `;
    }

    const activeMovies = getActiveMoviesForOffset(state.dateOffset);
    const q = state.searchQuery.trim();
    const visibleMovies = activeMovies.filter((m) => {
      if (!q) return true;
      // Also keep selected movie or match by movie fields; if query matches a theater/zone, still show all movies
      const matchesMovie = matchesSearch([m.title, m.enTitle, ...m.genres, ...m.formats], q);
      const matchesAnyTheater = THEATERS.some((t) =>
        matchesSearch([t.name, t.district, t.zone, t.mrt, BRANDS[t.brand].name], q)
      );
      return matchesMovie || matchesAnyTheater;
    });

    const orderedMovies = getOrderedMovies(visibleMovies);
    els.movieCountPill.textContent = `共 ${orderedMovies.length} 部熱映電影`;

    if (orderedMovies.length === 0) {
      els.movieGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>找不到符合「${escapeHtml(q)}」的電影或影城</h3>
          <p>請嘗試其他關鍵字（如：威秀、板橋、IMAX、哥吉拉）。</p>
        </div>
      `;
      return;
    }

    if (
      state.currentUser &&
      state.likedMovies.length > 0 &&
      !state.hasAutoFocusedLiked &&
      !state.hasManualMoviePick
    ) {
      const firstLikedVisible = orderedMovies.find((m) => state.likedMovies.includes(m.id));
      if (firstLikedVisible) {
        state.selectedMovieId = firstLikedVisible.id;
        state.hasAutoFocusedLiked = true;
      }
    }

    if (!orderedMovies.some((m) => m.id === state.selectedMovieId)) {
      state.selectedMovieId = orderedMovies[0].id;
    }

    const INITIAL_VISIBLE = 12;
    const isSearching = Boolean(q);
    let displayMovies = orderedMovies;
    if (!isSearching && !state.showAllMovies && orderedMovies.length > INITIAL_VISIBLE) {
      displayMovies = orderedMovies.slice(0, INITIAL_VISIBLE);
      if (!displayMovies.some((m) => m.id === state.selectedMovieId)) {
        const sel = orderedMovies.find((m) => m.id === state.selectedMovieId);
        if (sel) displayMovies[displayMovies.length - 1] = sel;
      }
    }

    const cardsHtml = displayMovies
      .map((m) => {
        const isSelected = m.id === state.selectedMovieId;
        const likeIndex = state.currentUser ? state.likedMovies.indexOf(m.id) : -1;
        const isLiked = likeIndex >= 0;
        const formatBadges = m.formats
          .map((f) => {
            const meta = FORMAT_META[f];
            return `<span class="fmt-badge ${meta.badgeClass}">${escapeHtml(f)}</span>`;
          })
          .join("");

        const heartBtnHtml = state.currentUser
          ? `
            <button
              type="button"
              class="movie-heart-btn ${isLiked ? "is-liked" : ""}"
              data-like-movie="${m.id}"
              aria-label="${isLiked ? "取消置頂此電影" : "點愛心置頂此電影"}"
              aria-pressed="${isLiked}"
              title="${isLiked ? "已關注置頂（下映前排在最前）" : "有興趣？點愛心將電影排在第一位"}"
            >
              <svg class="heart-svg" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
              </svg>
            </button>
          `
          : "";

        const topLeftTagHtml = isLiked
          ? `<span class="poster-pin-badge">♥ 置頂 #${likeIndex + 1}</span>`
          : `<span class="poster-tag">${escapeHtml(m.posterTag)}</span>`;

        const posterImgHtml = m.posterImage
          ? `<img class="movie-poster-img" src="${escapeHtml(m.posterImage)}" alt="${escapeHtml(m.title)} 電影海報" loading="lazy" referrerpolicy="no-referrer" />`
          : "";

        return `
          <div class="movie-card ${isSelected ? "is-selected" : ""} ${isLiked ? "is-liked" : ""}" data-movie-id="${m.id}" role="option" tabindex="0" aria-selected="${isSelected}">
            <div class="movie-poster" style="background: ${m.posterTheme};">
              ${posterImgHtml}
              <div class="poster-top-badges">
                ${topLeftTagHtml}
                <span class="poster-score">★ ${escapeHtml(m.score)}</span>
              </div>
              <span class="poster-bottom-en">${escapeHtml(m.enTitle || m.title)}</span>
              ${heartBtnHtml}
            </div>
            <div class="movie-card-body">
              <h3 class="movie-card-title">${escapeHtml(m.title)}</h3>
              <div class="movie-card-meta">
                <span class="rating-badge" style="color: ${m.ratingColor};">${escapeHtml(m.rating)}</span>
                <span>${m.runtime} 分鐘</span>
              </div>
              <div class="movie-card-formats">${formatBadges}</div>
            </div>
          </div>
        `;
      })
      .join("");

    const expandHtml =
      !isSearching && orderedMovies.length > INITIAL_VISIBLE
        ? `<div class="movie-grid-expand-row" style="grid-column: 1 / -1;">
             <button type="button" class="btn-secondary-action" id="btn-toggle-all-movies">
               ${state.showAllMovies ? `收合電影清單（只顯示前 ${INITIAL_VISIBLE} 部熱映） ↑` : `展開全部 ${orderedMovies.length} 部雙北熱映電影（還有 ${orderedMovies.length - displayMovies.length} 部） ↓`}
             </button>
           </div>`
        : "";

    els.movieGrid.innerHTML = projectedBannerHtml + cardsHtml + expandHtml;
  }

  function getFilteredMovieShowtimes(movie) {
    const allShowtimes = getShowtimes(state.dateOffset).filter((s) => s.movieId === movie.id);
    const theaterById = Object.fromEntries(THEATERS.map((t) => [t.id, t]));
    const q = state.searchQuery.trim();
    const movieTextMatched =
      q && matchesSearch([movie.title, movie.enTitle, ...movie.genres], q);

    return allShowtimes.filter((s) => {
      const theater = theaterById[s.theaterId];
      if (!theater) return false;
      if (state.favOnly && !state.favorites.includes(theater.id)) return false;
      if (state.hidePast && isShowtimePast(s)) return false;
      if (!matchesZone(theater, state.zoneFilter)) return false;
      if (state.brandFilter !== "all" && theater.brand !== state.brandFilter) return false;
      if (state.formatFilter !== "all" && s.format !== state.formatFilter) return false;
      if (state.periodFilter !== "all" && s.period !== state.periodFilter) return false;
      if (q && !movieTextMatched) {
        const theaterMatched = matchesSearch(
          [theater.name, theater.district, theater.zone, theater.mrt, BRANDS[theater.brand].name, s.format],
          q
        );
        if (!theaterMatched) return false;
      }
      return true;
    });
  }

  function renderSelectedMoviePanel(movie, filteredShowtimes) {
    const theaterById = Object.fromEntries(THEATERS.map((t) => [t.id, t]));
    const upcoming = filteredShowtimes
      .filter((s) => !isShowtimePast(s))
      .sort((a, b) => a.startMinutes - b.startMinutes);

    const uniqueTheatersCount = new Set(filteredShowtimes.map((s) => s.theaterId)).size;
    const minPrice =
      filteredShowtimes.length > 0
        ? Math.min(...filteredShowtimes.map((s) => s.pricing.displayMinPrice))
        : null;

    const nextFour = upcoming.slice(0, 4);

    const nextUpHtml =
      nextFour.length > 0
        ? nextFour
            .map((s) => {
              const t = theaterById[s.theaterId];
              const diff = s.startMinutes - getCurrentAnchorMinutes();
              const isUrgent = state.dateOffset === 0 && diff >= 0 && diff <= 40;
              const fmtMeta = FORMAT_META[s.format];
              return `
                <button type="button" class="next-up-card" data-showtime-id="${s.id}">
                  <div class="next-up-top">
                    <span class="next-up-time">${s.startTime}</span>
                    <span class="countdown-pill ${isUrgent ? "is-urgent" : ""}">${escapeHtml(formatCountdown(s.startMinutes))}</span>
                  </div>
                  <div class="next-up-theater">${escapeHtml(t.name)}</div>
                  <div class="next-up-meta">
                    <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
                    <span class="next-up-price">NT$ ${s.pricing.displayMinPrice} 起</span>
                  </div>
                </button>
              `;
            })
            .join("")
        : `<div class="empty-state" style="padding: 18px;">目前篩選條件下沒有即將開演的場次，可嘗試調整時段或關閉「隱藏已開演場次」。</div>`;

    const activeDateInfo = getDateInfo(state.dateOffset);

    const heroPosterHtml = movie.posterImage
      ? `<img class="selected-movie-poster" src="${escapeHtml(movie.posterImage)}" alt="${escapeHtml(movie.title)} 電影海報" referrerpolicy="no-referrer" />`
      : `<div class="selected-movie-poster" style="background:${movie.posterTheme};"></div>`;

    const activeMovies = getActiveMoviesForOffset(state.dateOffset);
    const orderedQuickList = getOrderedMovies(activeMovies);
    const quickOptionsHtml = orderedQuickList
      .map((m) => {
        const isFavMovie = state.currentUser && state.likedMovies.includes(m.id);
        return `<option value="${escapeHtml(m.id)}" ${m.id === movie.id ? "selected" : ""}>${isFavMovie ? "♥ " : ""}${escapeHtml(m.title)}（${escapeHtml(m.posterTag || `${m.runtime}分`)}）</option>`;
      })
      .join("");

    els.selectedMoviePanel.innerHTML = `
      <div class="selected-movie-top">
        <div class="selected-movie-hero-left">
          ${heroPosterHtml}
          <div class="selected-movie-info">
            <div class="quick-movie-bar">
              <label class="quick-movie-label" for="quick-switch-movie">🎬 更換電影：</label>
              <select id="quick-switch-movie" class="quick-movie-select" aria-label="快速切換電影">
                ${quickOptionsHtml}
              </select>
            </div>
            <div class="selected-movie-kicker">
              <span>正在比對 ${escapeHtml(activeDateInfo.full)} 真實場次</span>
              <span>•</span>
              <span>${escapeHtml(movie.genres.join(" / "))}</span>
              <span>•</span>
              <span>來源：${escapeHtml(movie.director)}</span>
            </div>
            <h2 class="selected-movie-title">${escapeHtml(movie.title)}</h2>
            <div class="selected-movie-en">${movie.enTitle ? `${escapeHtml(movie.enTitle)} ｜ ` : ""}${escapeHtml(movie.rating)} ｜ 片長 ${movie.runtime} 分鐘${movie.runtimeSurcharge ? `（片長加價 +$${movie.runtimeSurcharge}）` : ""}</div>
            <p class="selected-movie-summary">${escapeHtml(movie.summary)}</p>
          </div>
        </div>
        <div class="selected-movie-stats">
          <div class="stat-box">
            <div class="stat-box-label">符合影城</div>
            <div class="stat-box-val">${uniqueTheatersCount} 家</div>
          </div>
          <div class="stat-box">
            <div class="stat-box-label">可選場次</div>
            <div class="stat-box-val">${filteredShowtimes.length} 場</div>
          </div>
          <div class="stat-box">
            <div class="stat-box-label">最低參考票價</div>
            <div class="stat-box-val highlight">${minPrice !== null ? `$${minPrice} 起` : "—"}</div>
          </div>
        </div>
      </div>

      <div class="next-up-section">
        <div class="next-up-header">
          <h3 class="next-up-title">
            <span class="live-dot" aria-hidden="true"></span>
            <span>最快開演場次推薦（點擊可試算票價並前往官網選位）</span>
          </h3>
        </div>
        <div class="next-up-grid">${nextUpHtml}</div>
      </div>
    `;
  }

  function renderFilterChips(movie) {
    els.filterZoneRow.innerHTML = ZONES.map((z) => {
      const active = state.zoneFilter === z.id ? "is-active" : "";
      return `<button type="button" class="filter-chip ${active}" data-filter-type="zone" data-value="${z.id}">${escapeHtml(z.label)}</button>`;
    }).join("");

    const brandOptions = [{ id: "all", label: "全部品牌" }].concat(
      Object.values(BRANDS).map((b) => ({ id: b.id, label: b.name }))
    );
    els.filterBrandRow.innerHTML = brandOptions
      .map((b) => {
        const active = state.brandFilter === b.id ? "is-active" : "";
        return `<button type="button" class="filter-chip ${active}" data-filter-type="brand" data-value="${b.id}">${escapeHtml(b.label)}</button>`;
      })
      .join("");

    const formatOptions = [{ id: "all", label: "全部規格" }].concat(
      movie.formats.map((f) => ({ id: f, label: FORMAT_META[f].label }))
    );
    if (state.formatFilter !== "all" && !movie.formats.includes(state.formatFilter)) {
      state.formatFilter = "all";
    }
    els.filterFormatRow.innerHTML = formatOptions
      .map((f) => {
        const active = state.formatFilter === f.id ? "is-active" : "";
        return `<button type="button" class="filter-chip ${active}" data-filter-type="format" data-value="${f.id}">${escapeHtml(f.label)}</button>`;
      })
      .join("");

    els.filterPeriodRow.innerHTML = PERIODS.map((p) => {
      const active = state.periodFilter === p.id ? "is-active" : "";
      return `<button type="button" class="filter-chip ${active}" data-filter-type="period" data-value="${p.id}">${escapeHtml(p.label)}</button>`;
    }).join("");

    els.sortSelect.value = state.sortBy;
  }

  function renderTheaterComparisonList(movie, filteredShowtimes) {
    const groupedMap = new Map();

    filteredShowtimes.forEach((s) => {
      if (!groupedMap.has(s.theaterId)) {
        groupedMap.set(s.theaterId, []);
      }
      groupedMap.get(s.theaterId).push(s);
    });

    const theaterGroups = Array.from(groupedMap.entries()).map(([theaterId, list]) => {
      const theater = THEATERS.find((t) => t.id === theaterId);
      const sortedList = list.slice().sort((a, b) => a.startMinutes - b.startMinutes);
      const upcomingList = sortedList.filter((s) => !isShowtimePast(s));
      const soonestMinutes =
        upcomingList.length > 0
          ? upcomingList[0].startMinutes
          : sortedList[0].startMinutes + 2000;
      const minPrice = Math.min(...sortedList.map((s) => s.pricing.displayMinPrice));
      return {
        theater,
        showtimes: sortedList,
        soonestMinutes,
        minPrice
      };
    });

    theaterGroups.sort((a, b) => {
      if (state.sortBy === "cheapest") {
        return a.minPrice - b.minPrice || a.soonestMinutes - b.soonestMinutes;
      }
      if (state.sortBy === "zone") {
        return a.theater.zone.localeCompare(b.theater.zone, "zh-Hant") || a.soonestMinutes - b.soonestMinutes;
      }
      return a.soonestMinutes - b.soonestMinutes;
    });

    els.resultsSummary.textContent = `顯示 ${theaterGroups.length} 間雙北影城、共 ${filteredShowtimes.length} 個場次（點擊任一場次試算票價＆跳轉官網看座位）`;

    if (theaterGroups.length === 0) {
      els.theaterResultsList.innerHTML = `
        <div class="empty-state">
          <h3>找不到符合條件的場次</h3>
          <p>請嘗試放寬地區、規格或時段篩選，或點擊「重設篩選」。</p>
        </div>
      `;
      return;
    }

    els.theaterResultsList.innerHTML = theaterGroups
      .map(({ theater, showtimes, minPrice }) => {
        const brand = BRANDS[theater.brand];
        const isFav = state.favorites.includes(theater.id);

        // Group showtimes inside theater by format
        const byFormat = new Map();
        showtimes.forEach((s) => {
          if (!byFormat.has(s.format)) byFormat.set(s.format, []);
          byFormat.get(s.format).push(s);
        });

        const firstUpcomingId = (showtimes.find((s) => !isShowtimePast(s)) || {}).id;

        const formatRowsHtml = Array.from(byFormat.entries())
          .map(([fmt, items]) => {
            const fmtMeta = FORMAT_META[fmt];
            const fmtFullPrice = items[0].pricing.adultFull;
            const pillsHtml = items
              .map((s) => {
                const past = isShowtimePast(s);
                const diff = s.startMinutes - getCurrentAnchorMinutes();
                const urgent = state.dateOffset === 0 && !past && diff <= 40;
                const isNext = s.id === firstUpcomingId;

                let tagHtml = `<span class="st-sub-text">~${s.endTime} 散場</span>`;
                if (past) {
                  tagHtml = `<span class="st-tag past">已開演</span>`;
                } else if (urgent) {
                  tagHtml = `<span class="st-tag urgent">${diff}分後</span>`;
                } else if (s.pricing.isEarlyBird) {
                  tagHtml = `<span class="st-tag early">早場價</span>`;
                }

                const inCompare = state.compareList.some((c) => c.id === s.id);
                return `
                  <div class="showtime-slot-item ${inCompare ? "in-compare" : ""}">
                    <button
                      type="button"
                      class="showtime-pill ${past ? "is-past" : ""} ${isNext ? "is-next" : ""}"
                      data-showtime-id="${s.id}"
                      title="點擊查看票價試算與官方選位連結"
                    >
                      <div class="st-top">
                        <span class="st-time">${s.startTime}</span>
                        <span class="st-price">$${s.pricing.displayMinPrice}</span>
                      </div>
                      <div class="st-sub">
                        <span>${escapeHtml(s.hallLabel)}</span>
                        ${tagHtml}
                      </div>
                    </button>
                    <button
                      type="button"
                      class="compare-slot-btn ${inCompare ? "is-added" : ""}"
                      data-compare-id="${s.id}"
                      aria-pressed="${inCompare}"
                      title="勾選至多 3 場加入並排比較盤"
                    >
                      ${inCompare ? "✓ 已加入比較" : "+ 比較"}
                    </button>
                  </div>
                `;
              })
              .join("");

            return `
              <div class="format-group-row">
                <div class="format-group-label">
                  <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
                  <span class="format-group-price">全票 $${fmtFullPrice}</span>
                </div>
                <div class="showtime-pills-wrap">${pillsHtml}</div>
              </div>
            `;
          })
          .join("");

        return `
          <article class="theater-result-card">
            <div class="theater-card-head">
              <div>
                <div class="theater-title-row">
                  <span class="brand-dot" style="background: ${brand.color};"></span>
                  <h3 class="theater-name">${escapeHtml(theater.name)}</h3>
                  <span class="zone-pill">${escapeHtml(theater.district)} · ${escapeHtml(theater.zone)}</span>
                </div>
                <div class="theater-subinfo">
                  <span>🚇 ${escapeHtml(theater.mrt)}</span>
                  <span>📍 ${escapeHtml(theater.address)}</span>
                </div>
              </div>
              <div class="theater-head-actions">
                <span class="price-ref-pill">本片 $${minPrice} 起</span>
                <button type="button" class="btn-fav ${isFav ? "is-fav" : ""}" data-fav-theater="${theater.id}">
                  ${isFav ? "★ 已收藏" : "☆ 收藏"}
                </button>
                <a
                  class="btn-official-link"
                  href="${theater.bookingUrl}"
                  target="_blank"
                  rel="noopener noreferrer"
                  data-booking-cta="card"
                  data-booking-theater="${escapeHtml(theater.name)}"
                  data-booking-movie="${escapeHtml(movie.title)}"
                >
                  官網查座位 ↗
                </a>
              </div>
            </div>
            <div class="format-rows">${formatRowsHtml}</div>
          </article>
        `;
      })
      .join("");
  }

  function renderTheaterDirectoryView() {
    els.theaterViewZoneRow.innerHTML = ZONES.map((z) => {
      const active = state.theaterViewZone === z.id ? "is-active" : "";
      return `<button type="button" class="filter-chip ${active}" data-tv-filter="zone" data-value="${z.id}">${escapeHtml(z.label)}</button>`;
    }).join("");

    const brandOptions = [{ id: "all", label: "全部品牌" }].concat(
      Object.values(BRANDS).map((b) => ({ id: b.id, label: b.name }))
    );
    els.theaterViewBrandRow.innerHTML = brandOptions
      .map((b) => {
        const active = state.theaterViewBrand === b.id ? "is-active" : "";
        return `<button type="button" class="filter-chip ${active}" data-tv-filter="brand" data-value="${b.id}">${escapeHtml(b.label)}</button>`;
      })
      .join("");

    const q = state.searchQuery.trim();
    const filteredTheaters = THEATERS.filter((t) => {
      if (state.favOnly && !state.favorites.includes(t.id)) return false;
      if (!matchesZone(t, state.theaterViewZone)) return false;
      if (state.theaterViewBrand !== "all" && t.brand !== state.theaterViewBrand) return false;
      if (q) {
        return matchesSearch([t.name, t.district, t.zone, t.mrt, BRANDS[t.brand].name], q);
      }
      return true;
    });

    els.theaterDirCountPill.textContent = `${filteredTheaters.length} 間雙北影城`;

    if (filteredTheaters.length === 0) {
      els.theaterDirectoryGrid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <h3>沒有符合條件的影城</h3>
          <p>請調整地區、品牌篩選，或取消「只看收藏影城」。</p>
        </div>
      `;
      els.theaterScheduleDetail.innerHTML = "";
      return;
    }

    if (!filteredTheaters.some((t) => t.id === state.selectedTheaterId)) {
      state.selectedTheaterId = filteredTheaters[0].id;
    }

    els.theaterDirectoryGrid.innerHTML = filteredTheaters
      .map((t) => {
        const brand = BRANDS[t.brand];
        const isSelected = t.id === state.selectedTheaterId;
        const isFav = state.favorites.includes(t.id);
        const fmtBadges = t.formats
          .map((f) => `<span class="fmt-badge ${FORMAT_META[f].badgeClass}">${escapeHtml(f)}</span>`)
          .join("");

        return `
          <button type="button" class="theater-dir-card ${isSelected ? "is-selected" : ""}" data-select-theater="${t.id}">
            <div class="theater-title-row">
              <span class="brand-dot" style="background: ${brand.color};"></span>
              <strong style="font-size: 14.5px;">${escapeHtml(t.name)}</strong>
              ${isFav ? '<span style="color:#f59e0b; margin-left:auto;">★</span>' : ""}
            </div>
            <div style="font-size: 12px; color: var(--text-muted);">${escapeHtml(t.zone)} · 2D 全票 $${t.baseAdultPrice}</div>
            <div class="movie-card-formats">${fmtBadges}</div>
          </button>
        `;
      })
      .join("");

    renderSingleTheaterSchedule(
      filteredTheaters.find((t) => t.id === state.selectedTheaterId) || filteredTheaters[0]
    );
  }

  function renderSingleTheaterSchedule(theater) {
    const brand = BRANDS[theater.brand];
    const isFav = state.favorites.includes(theater.id);
    const dayShowtimes = getShowtimes(state.dateOffset).filter((s) => {
      if (s.theaterId !== theater.id) return false;
      if (state.hidePast && isShowtimePast(s)) return false;
      return true;
    });

    const activeMovies = getActiveMoviesForOffset(state.dateOffset);
    const movieBlocksHtml = activeMovies.map((movie) => {
      const list = dayShowtimes
        .filter((s) => s.movieId === movie.id)
        .sort((a, b) => a.startMinutes - b.startMinutes);
      if (list.length === 0) return "";

      const byFormat = new Map();
      list.forEach((s) => {
        if (!byFormat.has(s.format)) byFormat.set(s.format, []);
        byFormat.get(s.format).push(s);
      });

      const formatRows = Array.from(byFormat.entries())
        .map(([fmt, items]) => {
          const fmtMeta = FORMAT_META[fmt];
          const pills = items
            .map((s) => {
              const past = isShowtimePast(s);
              const inCompare = state.compareList.some((c) => c.id === s.id);
              return `
                <div class="showtime-slot-item ${inCompare ? "in-compare" : ""}">
                  <button type="button" class="showtime-pill ${past ? "is-past" : ""}" data-showtime-id="${s.id}">
                    <div class="st-top">
                      <span class="st-time">${s.startTime}</span>
                      <span class="st-price">$${s.pricing.displayMinPrice}</span>
                    </div>
                    <div class="st-sub">
                      <span>${escapeHtml(s.hallLabel)}</span>
                      <span>~${s.endTime}</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    class="compare-slot-btn ${inCompare ? "is-added" : ""}"
                    data-compare-id="${s.id}"
                    aria-pressed="${inCompare}"
                  >
                    ${inCompare ? "✓ 已加入比較" : "+ 比較"}
                  </button>
                </div>
              `;
            })
            .join("");
          return `
            <div class="format-group-row">
              <div class="format-group-label">
                <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
                <span class="format-group-price">全票 $${items[0].pricing.adultFull}</span>
              </div>
              <div class="showtime-pills-wrap">${pills}</div>
            </div>
          `;
        })
        .join("");

      return `
        <div class="theater-movie-block">
          <div class="theater-movie-head">
            <div class="theater-movie-title-wrap">
              ${movie.posterImage ? `<img class="theater-movie-thumb" src="${escapeHtml(movie.posterImage)}" alt="${escapeHtml(movie.title)}" loading="lazy" referrerpolicy="no-referrer" />` : ""}
              <div>
                <h3 class="theater-movie-title">${escapeHtml(movie.title)}</h3>
                <span style="font-size: 12px; color: var(--text-muted);">${escapeHtml(movie.rating)} · ${movie.runtime} 分鐘 · ${escapeHtml(movie.genres.join(" / "))}</span>
              </div>
            </div>
          </div>
          ${formatRows}
        </div>
      `;
    }).join("");

    const activeDateInfo = getDateInfo(state.dateOffset);

    els.theaterScheduleDetail.innerHTML = `
      <div class="theater-card-head">
        <div>
          <div class="theater-title-row">
            <span class="brand-dot" style="background: ${brand.color};"></span>
            <h2 class="theater-name" style="font-size: 20px;">${escapeHtml(theater.name)}</h2>
            <span class="zone-pill">${escapeHtml(theater.district)}</span>
            <span class="zone-pill" style="color: var(--accent-amber);">${escapeHtml(activeDateInfo.full)} 時刻表</span>
          </div>
          <div class="theater-subinfo">
            <span>🚇 ${escapeHtml(theater.mrt)}</span>
            <span>📍 ${escapeHtml(theater.address)}</span>
            <span>💳 ${escapeHtml(brand.cardHint)}</span>
          </div>
        </div>
        <div class="theater-head-actions">
          <button type="button" class="btn-fav ${isFav ? "is-fav" : ""}" data-fav-theater="${theater.id}">
            ${isFav ? "★ 已收藏" : "☆ 收藏"}
          </button>
          <a
            class="btn-official-link"
            href="${theater.bookingUrl}"
            target="_blank"
            rel="noopener noreferrer"
            data-booking-cta="theater"
            data-booking-theater="${escapeHtml(theater.name)}"
          >
            前往官網訂票頁 ↗
          </a>
        </div>
      </div>
      ${movieBlocksHtml || '<div class="empty-state" style="margin-top:16px;">本日此時段暫無剩餘未開演場次，可取消勾選「隱藏已開演場次」檢視全天時刻表。</div>'}
    `;
  }

  function toggleCompareShowtime(showtimeId) {
    const existingIdx = state.compareList.findIndex((c) => c.id === showtimeId);
    if (existingIdx >= 0) {
      state.compareList.splice(existingIdx, 1);
      showToast(`已從比較盤移除（目前 ${state.compareList.length}/3 場）`);
      renderAll();
      if (state.modalShowtime && state.modalShowtime.id === showtimeId) {
        renderModalBody();
      }
      return;
    }

    if (state.compareList.length >= 3) {
      showToast("比較盤最多可並排 3 個場次，請先點「比較盤」移除其中一場。");
      return;
    }

    const s = getShowtimes(state.dateOffset).find((item) => item.id === showtimeId);
    if (!s) return;
    const movie = findMovieById(s.movieId) || { title: s.movieId, rating: "", runtime: 110 };
    const theater = THEATERS.find((t) => t.id === s.theaterId);
    const dateInfo = getDateInfo(s.dateOffset);
    state.compareList.push({
      id: s.id,
      dateOffset: s.dateOffset,
      isoDate: dateInfo.isoDate,
      dateFull: dateInfo.full,
      movieId: s.movieId,
      movieTitle: movie.title,
      rating: movie.rating || "",
      runtime: movie.runtime || 110,
      theaterId: s.theaterId,
      theaterName: theater ? theater.name : s.theaterId,
      brandName: theater ? BRANDS[theater.brand].name : "",
      zone: theater ? `${theater.district} · ${theater.zone}` : "",
      mrt: theater ? theater.mrt : "",
      format: s.format,
      hallLabel: s.hallLabel,
      startMinutes: s.startMinutes,
      startTime: s.startTime,
      endTime: s.endTime,
      pricing: { ...s.pricing },
      bookingUrl: theater ? theater.bookingUrl : s.bookingUrl
    });

    showToast(
      state.compareList.length >= 2
        ? `已加入比較盤（${state.compareList.length}/3），點右上角「比較盤」即可並排比對！`
        : "已加入第 1 個場次，再選 1～2 場就能並排比價！"
    );
    renderAll();
    if (state.modalShowtime && state.modalShowtime.id === showtimeId) {
      renderModalBody();
    }
  }

  function buildCompareSummaryText() {
    if (state.compareList.length === 0) return "";
    const lines = ["🎬 幕光時刻 CineRadar｜場次並排比較清單", ""];
    state.compareList.forEach((c, idx) => {
      const fmtLabel = (FORMAT_META[c.format] || FORMAT_META["2D"]).label;
      lines.push(
        `${idx + 1}. 《${c.movieTitle}》｜${c.theaterName}（${fmtLabel}）\n   時間：${c.dateFull} ${c.startTime} → ~${c.endTime} 散場\n   票價：參考最低 $${c.pricing.displayMinPrice} 起（一般全票 $${c.pricing.adultFull}）\n   交通：${c.mrt}`
      );
    });
    return lines.join("\n");
  }

  function openCompareModal() {
    state.modalShowtime = null;
    const modalCardEl = els.modal ? els.modal.querySelector(".modal-card") : null;
    if (modalCardEl) modalCardEl.classList.add("is-wide");

    const count = state.compareList.length;
    if (count === 0) {
      els.modalBody.innerHTML = `
        <div class="modal-movie-header">
          <span class="fmt-badge fmt-titan">並排比較盤（0/3）</span>
          <h2 class="modal-title" id="modal-title">尚未加入比較場次</h2>
          <div class="modal-sub">在各影城場次時間下方點選「+ 比較」，最多可同時挑選 3 個場次並排比較票價、開演與散場時間、捷運路線。</div>
        </div>
        <div class="empty-state" style="padding: 26px;">
          請先在場次卡片點選 <strong>「+ 比較」</strong> 加入 2～3 個想比較的場次！
        </div>
      `;
      els.modal.classList.remove("hidden");
      return;
    }

    const minPriceVal = Math.min(...state.compareList.map((c) => c.pricing.displayMinPrice));
    const minStartVal = Math.min(...state.compareList.map((c) => c.startMinutes));

    const colsHtml = state.compareList
      .map((c) => {
        const fmtMeta = FORMAT_META[c.format] || FORMAT_META["2D"];
        const isCheapest = count >= 2 && c.pricing.displayMinPrice === minPriceVal;
        const isSoonest = count >= 2 && c.startMinutes === minStartVal;
        const latestTheater = THEATERS.find((t) => t.id === c.theaterId);
        const liveBookingUrl = latestTheater ? latestTheater.bookingUrl : c.bookingUrl;

        return `
          <article class="compare-col-card ${isCheapest ? "is-best" : ""}">
            <div class="compare-badges-row">
              <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
              ${isCheapest ? '<span class="compare-highlight-pill">★ 本組最低價</span>' : ""}
              ${isSoonest ? '<span class="compare-highlight-pill is-soonest">⏱ 最早開演</span>' : ""}
            </div>
            <div>
              <h3 style="margin:0; font-size:15.5px; font-weight:800;">${escapeHtml(c.theaterName)}</h3>
              <div style="font-size:12.5px; color:var(--accent-amber); font-weight:700; margin-top:2px;">${escapeHtml(c.movieTitle)}</div>
            </div>
            <div class="compare-kv-list">
              <div class="compare-kv-row"><span>日期時間</span><strong>${escapeHtml(c.dateFull.split(" ")[0])} ${c.startTime}</strong></div>
              <div class="compare-kv-row"><span>預估散場</span><strong>~${c.endTime}</strong></div>
              <div class="compare-kv-row"><span>影廳 / 版本</span><strong>${escapeHtml(c.hallLabel)}</strong></div>
              <div class="compare-kv-row"><span>最低參考價</span><strong style="color:var(--accent-amber);">NT$ ${c.pricing.displayMinPrice} 起</strong></div>
              <div class="compare-kv-row"><span>一般全票</span><strong>NT$ ${c.pricing.adultFull}</strong></div>
              <div class="compare-kv-row"><span>學生優待</span><strong>NT$ ${c.pricing.student}</strong></div>
              <div class="compare-kv-row"><span>交通位置</span><strong>${escapeHtml(c.zone || c.mrt)}</strong></div>
            </div>
            <div style="font-size:11.5px; color:var(--text-muted); line-height:1.4;">🚇 ${escapeHtml(c.mrt)}</div>
            <div class="compare-col-actions">
              <a
                class="btn-official-link"
                style="flex:1; justify-content:center;"
                href="${escapeHtml(liveBookingUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                data-booking-cta="compare"
                data-booking-theater="${escapeHtml(c.theaterName)}"
                data-booking-movie="${escapeHtml(c.movieTitle)}"
                data-booking-showtime-id="${escapeHtml(c.id)}"
                data-booking-time="${escapeHtml(c.startTime)}"
              >
                官網查座位 ↗
              </a>
              <button type="button" class="btn-reset-filters" data-remove-compare="${escapeHtml(c.id)}">移除</button>
            </div>
          </article>
        `;
      })
      .join("");

    els.modalBody.innerHTML = `
      <div class="modal-movie-header">
        <span class="fmt-badge fmt-titan">並排比較盤（${count} / 3 場）</span>
        <h2 class="modal-title" id="modal-title">跨影城場次並排比較</h2>
        <div class="modal-sub">${count < 2 ? "目前僅有 1 個場次，可再多勾選 1～2 個場次進行並排比價。" : "已自動標記本組「最低參考票價」與「最早開演」，可一鍵複製貼給 LINE 好友討論。"}</div>
      </div>
      <div class="compare-matrix-grid">${colsHtml}</div>
      <div class="modal-actions" style="margin-top:16px;">
        <button type="button" class="btn-primary-cta" id="btn-copy-compare">📋 一鍵複製比較摘要</button>
        <button type="button" class="btn-secondary-action" id="btn-clear-compare">清空比較盤</button>
      </div>
    `;
    els.modal.classList.remove("hidden");
  }

  function openShowtimeModal(showtimeId) {
    const showtime = getShowtimes(state.dateOffset).find((s) => s.id === showtimeId);
    if (!showtime) return;

    const modalCardEl = els.modal ? els.modal.querySelector(".modal-card") : null;
    if (modalCardEl) modalCardEl.classList.remove("is-wide");

    state.modalShowtime = showtime;
    state.modalTicketType = showtime.pricing.earlyBird !== null ? "earlyBird" : "adultFull";
    state.modalQty = 2;
    renderModalBody();
    els.modal.classList.remove("hidden");
  }

  function closeShowtimeModal() {
    els.modal.classList.add("hidden");
    const modalCardEl = els.modal ? els.modal.querySelector(".modal-card") : null;
    if (modalCardEl) modalCardEl.classList.remove("is-wide");
    state.modalShowtime = null;
  }

  function renderModalBody() {
    const s = state.modalShowtime;
    if (!s) return;

    const movie = findMovieById(s.movieId) || {
      id: s.movieId,
      title: s.movieId,
      posterImage: "",
      runtime: 110
    };
    const theater = THEATERS.find((t) => t.id === s.theaterId);
    const brand = BRANDS[theater.brand];
    const fmtMeta = FORMAT_META[s.format];
    const dateInfo = getDateInfo(s.dateOffset);
    const p = s.pricing;

    const ticketOptions = [
      { id: "adultFull", label: "一般全票", price: p.adultFull, enabled: true },
      {
        id: "earlyBird",
        label: "早場優惠 (<12:00)",
        price: p.earlyBird,
        enabled: p.earlyBird !== null
      },
      { id: "student", label: "學生／軍警優待", price: p.student, enabled: true },
      { id: "concession", label: "愛心／敬老半價", price: p.concession, enabled: true },
      { id: "cardPromo", label: "聯名卡／會員參考價", price: p.cardPromo, enabled: true }
    ];

    const selectedOpt =
      ticketOptions.find((o) => o.id === state.modalTicketType && o.enabled) || ticketOptions[0];
    state.modalTicketType = selectedOpt.id;
    const total = selectedOpt.price * state.modalQty;

    const ticketButtonsHtml = ticketOptions
      .map((opt) => {
        const active = opt.id === state.modalTicketType ? "is-active" : "";
        return `
          <button
            type="button"
            class="ticket-type-btn ${active}"
            data-ticket-type="${opt.id}"
            ${opt.enabled ? "" : "disabled"}
          >
            <span class="tt-name">${escapeHtml(opt.label)}</span>
            <span class="tt-price">${opt.enabled ? `NT$ ${opt.price}` : "非早場時段"}</span>
          </button>
        `;
      })
      .join("");

    const isSaved = state.savedShowtimes.some((item) => item.key === getSavedShowtimeKey(s));

    els.modalBody.innerHTML = `
      <div class="modal-movie-header modal-header-row">
        ${movie.posterImage ? `<img class="modal-poster-thumb" src="${escapeHtml(movie.posterImage)}" alt="${escapeHtml(movie.title)}" referrerpolicy="no-referrer" />` : ""}
        <div>
          <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
          <h2 class="modal-title" id="modal-title">${escapeHtml(movie.title)}</h2>
          <div class="modal-sub">${escapeHtml(theater.name)} · ${escapeHtml(s.hallLabel)}（${escapeHtml(dateInfo.full)}）</div>
        </div>
      </div>

      <div class="modal-time-banner">
        <div>
          <div style="font-size: 11.5px; color: var(--text-muted);">開演 → 預估散場</div>
          <div class="modal-big-time">${s.startTime} <span style="font-size: 15px; color: var(--text-muted);">→ ${s.endTime}</span></div>
        </div>
        <div style="text-align: right;">
          <div style="font-size: 12px; color: var(--accent-emerald); font-weight: 700;">${escapeHtml(formatCountdown(s.startMinutes))}</div>
          <div style="font-size: 12px; color: var(--text-muted);">片長 ${movie.runtime} 分鐘</div>
        </div>
      </div>

      <div class="option-c-notice">
        <strong>如何查看即時剩餘座位？</strong>（開眼電影網真實時刻表）<br />
        各影城剩餘座位數為即時動態選位資料，需直接於官方訂票系統確認。下方先依影城定價結構為您試算參考票價，點選按鈕即可前往 <strong>${escapeHtml(brand.name)}</strong> 官網選位。
      </div>

      <div class="ticket-calc-box">
        <h3 class="ticket-calc-title">票種明細與張數試算</h3>
        <div class="ticket-type-list">${ticketButtonsHtml}</div>

        <div class="qty-total-row">
          <div class="qty-stepper">
            <span style="font-size: 12.5px; color: var(--text-muted); margin-right: 4px;">張數</span>
            <button type="button" class="qty-btn" id="btn-qty-minus" aria-label="減少張數">−</button>
            <span class="qty-val">${state.modalQty}</span>
            <button type="button" class="qty-btn" id="btn-qty-plus" aria-label="增加張數">+</button>
          </div>
          <div class="total-price-readout">
            <div style="font-size: 11.5px; color: var(--text-muted);">試算參考總價（${escapeHtml(selectedOpt.label)}）</div>
            <div class="total-amount">NT$ ${total.toLocaleString("zh-TW")}</div>
          </div>
        </div>

        <div class="price-breakdown-note">
          定價結構參考：2D 基本全票 $${theater.baseAdultPrice}
          ${p.formatSurcharge ? ` + ${fmtMeta.label} 規格加價 $${p.formatSurcharge}` : ""}
          ${p.runtimeAdd ? ` + 片長加價 $${p.runtimeAdd}` : ""}
          ${p.weekendAdd ? ` + 假日加價 $${p.weekendAdd}` : ""}。
          ${escapeHtml(brand.cardHint)}。
        </div>
      </div>

      <div class="modal-actions">
        <a
          class="btn-primary-cta"
          href="${theater.bookingUrl}"
          target="_blank"
          rel="noopener noreferrer"
          data-booking-cta="modal"
          data-booking-theater="${escapeHtml(theater.name)}"
          data-booking-movie="${escapeHtml(movie.title)}"
          data-booking-showtime-id="${escapeHtml(s.id)}"
          data-booking-time="${escapeHtml(s.startTime)}"
        >
          前往 ${escapeHtml(brand.name)} 官網查看座位與購票 ↗
        </a>
        <button type="button" class="btn-secondary-action" id="btn-save-showtime">
          ${isSaved ? "★ 已存至我的場次" : "☆ 收藏此場次"}
        </button>
        <button type="button" class="btn-secondary-action" id="btn-toggle-modal-compare">
          ${state.compareList.some((c) => c.id === s.id) ? "✓ 已在比較盤" : "+ 加入比較盤"}
        </button>
        <button type="button" class="btn-secondary-action" id="btn-copy-showtime">
          複製場次資訊
        </button>
      </div>
    `;
  }

  function openSavedShowtimesModal() {
    state.modalShowtime = null;
    const modalCardEl = els.modal ? els.modal.querySelector(".modal-card") : null;
    if (modalCardEl) modalCardEl.classList.remove("is-wide");
    const syncHint = state.currentUser
      ? `已同步至 Google 帳戶（${escapeHtml(state.currentUser.displayName || state.currentUser.email || "")}）`
      : "目前儲存在本機瀏覽器；登入 Google 即可跨裝置雲端同步。";

    const listHtml =
      state.savedShowtimes.length > 0
        ? state.savedShowtimes
            .map((item) => {
              const fmtMeta = FORMAT_META[item.format] || FORMAT_META["2D"];
              return `
                <div class="saved-showtime-item">
                  <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <strong>${escapeHtml(item.movieTitle)}</strong>
                      <span class="fmt-badge ${fmtMeta.badgeClass}">${escapeHtml(fmtMeta.label)}</span>
                    </div>
                    <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">
                      ${escapeHtml(item.theaterName)} · ${escapeHtml(item.hallLabel || "")}
                    </div>
                    <div style="font-size:12px; color:var(--accent-amber); margin-top:2px;">
                      ${escapeHtml(item.dateFull)} ${escapeHtml(item.startTime)} → ${escapeHtml(item.endTime)} ｜ NT$ ${item.minPrice} 起
                    </div>
                  </div>
                  <div class="saved-item-actions">
                    <a
                      class="btn-official-link"
                      href="${escapeHtml((THEATERS.find((t) => t.id === item.theaterId) || {}).bookingUrl || item.bookingUrl)}"
                      target="_blank"
                      rel="noopener noreferrer"
                      data-booking-cta="saved"
                      data-booking-theater="${escapeHtml(item.theaterName)}"
                      data-booking-movie="${escapeHtml(item.movieTitle)}"
                      data-booking-showtime-id="${escapeHtml(item.key)}"
                      data-booking-time="${escapeHtml(item.startTime)}"
                    >
                      官網購票 ↗
                    </a>
                    <button type="button" class="btn-reset-filters" data-remove-saved="${escapeHtml(item.key)}">
                      移除
                    </button>
                  </div>
                </div>
              `;
            })
            .join("")
        : `<div class="empty-state" style="padding: 26px;">尚未收藏任何電影場次。<br />點選任一場次時間後按「☆ 收藏此場次」，就能把想看的場次記在這裡！</div>`;

    els.modalBody.innerHTML = `
      <div class="modal-movie-header">
        <span class="fmt-badge fmt-titan">我的場次清單</span>
        <h2 class="modal-title" id="modal-title">已收藏的觀影場次（${state.savedShowtimes.length} 場）</h2>
        <div class="modal-sub">${syncHint}</div>
      </div>
      <div class="saved-showtimes-list">${listHtml}</div>
    `;
    els.modal.classList.remove("hidden");
  }

  function renderAll() {
    renderTopBar();

    if (state.view === "movie") {
      renderMovieGrid();
      const activeMovies = getActiveMoviesForOffset(state.dateOffset);
      if (activeMovies.length === 0) {
        els.selectedMoviePanel.innerHTML = "";
        els.resultsSummary.textContent = "目前此日期沒有可比對的場次";
        els.theaterResultsList.innerHTML = "";
        return;
      }
      const movie = activeMovies.find((m) => m.id === state.selectedMovieId) || activeMovies[0];
      if (state.formatFilter !== "all" && !movie.formats.includes(state.formatFilter)) {
        state.formatFilter = "all";
      }
      const filteredShowtimes = getFilteredMovieShowtimes(movie);
      renderSelectedMoviePanel(movie, filteredShowtimes);
      renderFilterChips(movie);
      renderTheaterComparisonList(movie, filteredShowtimes);
    } else {
      renderTheaterDirectoryView();
    }
  }

  // Event Delegation & Bindings
  document.addEventListener("click", (e) => {
    if (e.target.id === "btn-toggle-all-movies") {
      state.showAllMovies = !state.showAllMovies;
      renderMovieGrid();
      return;
    }

    const retryBtn = e.target.closest("[data-retry-live]");
    if (retryBtn) {
      const off = Number(retryBtn.getAttribute("data-retry-live")) || 0;
      ensureLiveShowtimesLoaded(off, true);
      renderAll();
      return;
    }

    const jumpIsoBtn = e.target.closest("[data-jump-iso]");
    if (jumpIsoBtn) {
      const iso = jumpIsoBtn.getAttribute("data-jump-iso");
      if (iso) {
        const parts = iso.split("-").map(Number);
        if (parts.length === 3) {
          const picked = new Date(parts[0], parts[1] - 1, parts[2]);
          const today = getTargetDate(0);
          const diffDays = Math.round((picked - today) / (1000 * 60 * 60 * 24));
          if (diffDays >= 0 && diffDays < MAX_DAYS) {
            setDateOffset(diffDays);
          }
        }
      }
      return;
    }

    const viewBtn = e.target.closest("[data-view]");
    if (viewBtn) {
      state.view = viewBtn.getAttribute("data-view");
      renderAll();
      return;
    }

    const weekBtn = e.target.closest("[data-week-index]");
    if (weekBtn) {
      const nextWeek = Number(weekBtn.getAttribute("data-week-index"));
      const dayOfWeekInWeek = state.dateOffset % 7;
      const candidateOffset = Math.min(MAX_DAYS - 1, nextWeek * 7 + dayOfWeekInWeek);
      state.selectedWeek = nextWeek;
      state.dateOffset = candidateOffset;
      ensureLiveShowtimesLoaded(candidateOffset);
      renderAll();
      return;
    }

    const dateBtn = e.target.closest("[data-date-offset]");
    if (dateBtn) {
      setDateOffset(Number(dateBtn.getAttribute("data-date-offset")));
      return;
    }

    const likeMovieBtn = e.target.closest("[data-like-movie]");
    if (likeMovieBtn) {
      e.preventDefault();
      e.stopPropagation();
      toggleLikedMovie(likeMovieBtn.getAttribute("data-like-movie"));
      return;
    }

    const movieCard = e.target.closest("[data-movie-id]");
    if (movieCard) {
      state.selectedMovieId = movieCard.getAttribute("data-movie-id");
      state.hasManualMoviePick = true;
      renderAll();
      return;
    }

    const filterChip = e.target.closest("[data-filter-type]");
    if (filterChip) {
      const type = filterChip.getAttribute("data-filter-type");
      const val = filterChip.getAttribute("data-value");
      if (type === "zone") state.zoneFilter = val;
      if (type === "brand") state.brandFilter = val;
      if (type === "format") state.formatFilter = val;
      if (type === "period") state.periodFilter = val;
      renderAll();
      return;
    }

    const tvChip = e.target.closest("[data-tv-filter]");
    if (tvChip) {
      const type = tvChip.getAttribute("data-tv-filter");
      const val = tvChip.getAttribute("data-value");
      if (type === "zone") state.theaterViewZone = val;
      if (type === "brand") state.theaterViewBrand = val;
      renderAll();
      return;
    }

    const favBtn = e.target.closest("[data-fav-theater]");
    if (favBtn) {
      e.stopPropagation();
      toggleFavorite(favBtn.getAttribute("data-fav-theater"));
      return;
    }

    const selectTheaterCard = e.target.closest("[data-select-theater]");
    if (selectTheaterCard) {
      state.selectedTheaterId = selectTheaterCard.getAttribute("data-select-theater");
      renderAll();
      return;
    }

    const compareSlotBtn = e.target.closest("[data-compare-id]");
    if (compareSlotBtn) {
      e.stopPropagation();
      toggleCompareShowtime(compareSlotBtn.getAttribute("data-compare-id"));
      return;
    }

    const showtimeTrigger = e.target.closest("[data-showtime-id]");
    if (showtimeTrigger) {
      openShowtimeModal(showtimeTrigger.getAttribute("data-showtime-id"));
      return;
    }

    const ticketTypeBtn = e.target.closest("[data-ticket-type]");
    if (ticketTypeBtn && !ticketTypeBtn.disabled) {
      state.modalTicketType = ticketTypeBtn.getAttribute("data-ticket-type");
      renderModalBody();
      return;
    }

    if (e.target.id === "btn-qty-minus") {
      if (state.modalQty > 1) {
        state.modalQty -= 1;
        renderModalBody();
      }
      return;
    }

    if (e.target.id === "btn-qty-plus") {
      if (state.modalQty < 8) {
        state.modalQty += 1;
        renderModalBody();
      }
      return;
    }

    if (e.target.id === "btn-save-showtime" && state.modalShowtime) {
      toggleSavedShowtime(state.modalShowtime);
      return;
    }

    if (e.target.id === "btn-toggle-modal-compare" && state.modalShowtime) {
      toggleCompareShowtime(state.modalShowtime.id);
      return;
    }

    const removeCompareBtn = e.target.closest("[data-remove-compare]");
    if (removeCompareBtn) {
      const id = removeCompareBtn.getAttribute("data-remove-compare");
      state.compareList = state.compareList.filter((c) => c.id !== id);
      renderTopBar();
      if (state.view === "movie") {
        const movie = getActiveMoviesForOffset(state.dateOffset).find((m) => m.id === state.selectedMovieId);
        if (movie) renderTheaterComparisonList(movie, getFilteredMovieShowtimes(movie));
      } else {
        renderTheaterDirectoryView();
      }
      openCompareModal();
      showToast("已從比較盤移除");
      return;
    }

    if (e.target.id === "btn-clear-compare") {
      state.compareList = [];
      closeShowtimeModal();
      renderAll();
      showToast("已清空比較盤");
      return;
    }

    if (e.target.id === "btn-copy-compare") {
      const summary = buildCompareSummaryText();
      if (summary) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(summary).then(
            () => showToast("已複製並排比較摘要，快貼至 LINE 群組討論吧！"),
            () => showToast("複製失敗，請手動選取內容")
          );
        } else {
          showToast(summary);
        }
      }
      return;
    }

    const removeSavedBtn = e.target.closest("[data-remove-saved]");
    if (removeSavedBtn) {
      const targetKey = removeSavedBtn.getAttribute("data-remove-saved");
      state.savedShowtimes = state.savedShowtimes.filter((item) => item.key !== targetKey);
      saveSavedShowtimesLocal();
      syncCloudState();
      renderTopBar();
      openSavedShowtimesModal();
      showToast("已移除收藏場次");
      return;
    }

    if (e.target.id === "btn-copy-showtime" && state.modalShowtime) {
      const s = state.modalShowtime;
      const movie = findMovieById(s.movieId) || { title: s.movieId };
      const theater = THEATERS.find((t) => t.id === s.theaterId);
      const dateInfo = getDateInfo(s.dateOffset);
      const summary = `${movie.title}｜${theater.name}｜${FORMAT_META[s.format].label}｜${dateInfo.label} ${s.startTime}（~${s.endTime} 散場）｜參考票價 $${s.pricing.displayMinPrice} 起`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(summary).then(
          () => showToast("已複製場次資訊，快分享給朋友吧！"),
          () => showToast(summary)
        );
      } else {
        showToast(summary);
      }
      return;
    }

    if (e.target.id === "btn-switch-google-from-line") {
      closeShowtimeModal();
      els.btnGoogleSignin.click();
      return;
    }

    if (e.target === els.modal || e.target === els.modalCloseBtn) {
      closeShowtimeModal();
    }
  });

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "quick-switch-movie") {
      state.selectedMovieId = e.target.value;
      state.hasManualMoviePick = true;
      renderAll();
    }
  });

  if (els.btnCompareTray) {
    els.btnCompareTray.addEventListener("click", () => {
      openCompareModal();
    });
  }

  els.btnPrevDay.addEventListener("click", () => {
    setDateOffset(state.dateOffset - 1);
  });

  els.btnNextDay.addEventListener("click", () => {
    setDateOffset(state.dateOffset + 1);
  });

  els.btnToday.addEventListener("click", () => {
    setDateOffset(0);
  });

  els.datePickerInput.addEventListener("change", (e) => {
    const val = e.target.value;
    if (!val) return;
    const parts = val.split("-").map(Number);
    if (parts.length !== 3) return;
    const picked = new Date(parts[0], parts[1] - 1, parts[2]);
    const today = getTargetDate(0);
    const diffDays = Math.round((picked - today) / (1000 * 60 * 60 * 24));
    if (diffDays < 0 || diffDays >= MAX_DAYS) {
      showToast(`請選擇今天起算 4 週內（共 ${MAX_DAYS} 天）的日期`);
      renderTopBar();
      return;
    }
    setDateOffset(diffDays);
  });

  function openLineSetupModal(lineCfg) {
    state.modalShowtime = null;
    const channelId = escapeHtml(lineCfg?.channelId || "2012972889");
    const callbackUrl = escapeHtml(lineCfg?.redirectUri || "https://robertlin96.github.io/taipei-movie-showtimes/");
    els.modalBody.innerHTML = `
      <div class="modal-movie-header">
        <span class="fmt-badge fmt-luxe">LINE 登入設定進度</span>
        <h2 class="modal-title" id="modal-title">LINE Login 前端與 Channel 已就緒</h2>
        <div class="modal-sub">還差最後一步「部署驗證後端並填入端點網址」即可正式啟用 LINE 登入。</div>
      </div>

      <div class="option-c-notice" style="margin-bottom:14px;">
        <strong>已完成項目：</strong><br />
        • LINE Developers Provider：<code>RRoBBerTT</code><br />
        • LINE Login Channel：<code>CineRadar</code>（Channel ID：<code>${channelId}</code>）<br />
        • Callback URL：<code>${callbackUrl}</code><br />
        • 後端驗證程式已備妥於專案 <code>backend/</code> 資料夾（支援免費 Cloudflare Worker 與 Firebase Cloud Functions）。
      </div>

      <div class="ticket-calc-box">
        <h3 class="ticket-calc-title">為什麼還需要這一步？</h3>
        <p style="margin:0 0 8px; font-size:13px; color:var(--text-secondary);">
          LINE 官方規定交換登入 Token 必須驗證 <code>Channel Secret</code>，而機密金鑰絕不能直接放進 GitHub 前端網頁。
        </p>
        <p style="margin:0; font-size:13px; color:var(--text-secondary);">
          請依專案內 <strong>LINE_SETUP.md</strong> 任選免費 <strong>Cloudflare Workers</strong> 或 <strong>Firebase Cloud Functions（Blaze 方案）</strong> 部署後，將端點網址填入 <code>firebase-sync.js</code> 的 <code>tokenExchangeEndpoint</code> 並推送上線即可！
        </p>
      </div>

      <div class="modal-actions">
        <a class="btn-primary-cta" href="https://developers.line.biz/console/channel/${channelId}/line-login" target="_blank" rel="noopener noreferrer">
          前往 LINE Developers Console ↗
        </a>
        <button type="button" class="btn-secondary-action" id="btn-switch-google-from-line">
          先改用 Google 登入
        </button>
      </div>
    `;
    els.modal.classList.remove("hidden");
  }

  els.btnSavedShowtimes.addEventListener("click", () => {
    openSavedShowtimesModal();
  });

  els.btnGoogleSignin.addEventListener("click", () => {
    if (window.location.protocol === "file:") {
      showToast("請透過 GitHub Pages 網址或本機伺服器開啟以使用 Google 登入");
      return;
    }
    if (window.CineRadarCloud && typeof window.CineRadarCloud.signInWithGoogle === "function") {
      window.CineRadarCloud.signInWithGoogle();
    } else {
      showToast("Google 登入模組載入中，請稍候再試");
    }
  });

  if (els.btnLineSignin) {
    els.btnLineSignin.addEventListener("click", () => {
      if (window.location.protocol === "file:") {
        showToast("請透過 GitHub Pages 網址開啟以使用 LINE 登入");
        return;
      }
      if (window.CineRadarCloud && typeof window.CineRadarCloud.signInWithLine === "function") {
        window.CineRadarCloud.signInWithLine();
      } else {
        showToast("LINE 登入模組載入中，請稍候再試");
      }
    });
  }

  els.btnGoogleSignout.addEventListener("click", () => {
    if (window.CineRadarCloud && typeof window.CineRadarCloud.signOutGoogle === "function") {
      window.CineRadarCloud.signOutGoogle();
    }
  });

  if (els.btnHeartPerkHint) {
    els.btnHeartPerkHint.addEventListener("click", () => {
      if (!state.currentUser) {
        els.btnGoogleSignin.click();
      }
    });
  }

  let cloudConnected = false;
  function connectCloudBridge() {
    if (cloudConnected || !window.CineRadarCloud) return;
    cloudConnected = true;
    window.CineRadarCloud.init({
      onAuthChange: (user) => {
        state.currentUser = user || null;
        if (!user) {
          state.likedMovies = [];
          state.hasAutoFocusedLiked = false;
        }
        renderAll();
      },
      getLocalProfile: () => ({
        favoriteTheaters: state.favorites,
        savedShowtimes: state.savedShowtimes,
        likedMovies: state.likedMovies
      }),
      onCloudProfile: (cloudData) => {
        const validTheaterIds = new Set(THEATERS.map((t) => t.id));
        state.favorites = (cloudData.favoriteTheaters || []).filter((id) => validTheaterIds.has(id));
        state.savedShowtimes = (cloudData.savedShowtimes || []).filter(
          (item) => item && typeof item.key === "string" && typeof item.movieTitle === "string"
        );
        const rawLiked = Array.isArray(cloudData.likedMovies) ? cloudData.likedMovies : [];
        const prunedLiked = pruneActiveLikedMovies(rawLiked);
        state.likedMovies = prunedLiked;
        saveFavorites();
        saveSavedShowtimesLocal();
        if (prunedLiked.length !== rawLiked.length) {
          syncCloudState();
        }
        renderAll();
      },
      onLineSetupNeeded: openLineSetupModal,
      onNotify: showToast
    });
  }

  window.addEventListener("cineradar-cloud-ready", connectCloudBridge);
  connectCloudBridge();

  els.btnToggleFavOnly.addEventListener("click", () => {
    if (!state.favOnly && state.favorites.length === 0) {
      showToast("請先在影城卡片點選「☆ 收藏」加入常用影城");
      return;
    }
    state.favOnly = !state.favOnly;
    renderAll();
  });

  els.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderAll();
  });

  els.btnClearSearch.addEventListener("click", () => {
    state.searchQuery = "";
    els.searchInput.value = "";
    renderAll();
  });

  els.chkHidePast.addEventListener("change", (e) => {
    state.hidePast = e.target.checked;
    renderAll();
  });

  els.sortSelect.addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderAll();
  });

  els.btnResetFilters.addEventListener("click", () => {
    state.zoneFilter = "all";
    state.brandFilter = "all";
    state.formatFilter = "all";
    state.periodFilter = "all";
    state.favOnly = false;
    state.searchQuery = "";
    els.searchInput.value = "";
    state.sortBy = "soonest";
    renderAll();
  });

  const pbState = {
    activeTab: "survey",
    rating: 5,
    helpfulFeatures: new Set(["跨影城比價"]),
    issueType: "price_mismatch",
    theaterName: "",
    movieTitle: "",
    showtimeId: "",
    startTime: ""
  };

  const STAR_LABELS = {
    1: "1 / 5 分（有待加強）",
    2: "2 / 5 分（尚可接受）",
    3: "3 / 5 分（普通實用）",
    4: "4 / 5 分（好用推薦）",
    5: "5 / 5 分（非常順手）"
  };

  function updatePostBookingStars() {
    if (!els.pbStarRow) return;
    els.pbStarRow.querySelectorAll("[data-star]").forEach((btn) => {
      const val = Number(btn.getAttribute("data-star"));
      btn.classList.toggle("is-active", val <= pbState.rating);
    });
    if (els.pbStarCaption) {
      els.pbStarCaption.textContent = STAR_LABELS[pbState.rating] || `${pbState.rating} / 5 分`;
    }
  }

  function switchPostBookingTab(tabName) {
    pbState.activeTab = tabName === "report" ? "report" : "survey";
    const isSurvey = pbState.activeTab === "survey";
    if (els.pbTabSurvey) {
      els.pbTabSurvey.classList.toggle("is-active", isSurvey);
      els.pbTabSurvey.setAttribute("aria-selected", String(isSurvey));
    }
    if (els.pbTabReport) {
      els.pbTabReport.classList.toggle("is-active", !isSurvey);
      els.pbTabReport.setAttribute("aria-selected", String(!isSurvey));
    }
    if (els.pbFormSurvey) els.pbFormSurvey.classList.toggle("hidden", !isSurvey);
    if (els.pbFormReport) els.pbFormReport.classList.toggle("hidden", isSurvey);
  }

  function openPostBookingCard({ ctaType = "", theaterName = "", movieTitle = "", showtimeId = "", startTime = "" } = {}) {
    if (!els.postBookingCard) return;
    pbState.theaterName = theaterName || "未指定影城";
    pbState.movieTitle = movieTitle || "多片時刻表瀏覽";
    pbState.showtimeId = showtimeId || "";
    pbState.startTime = startTime || "";

    if (ctaType === "modal" || ctaType === "saved" || ctaType === "compare") {
      closeShowtimeModal();
    }

    const summaryText = [pbState.theaterName, movieTitle ? `《${movieTitle}》` : "", startTime]
      .filter(Boolean)
      .join(" · ");
    if (els.postBookingContext) {
      els.postBookingContext.textContent = summaryText
        ? `已開啟官網訂票頁（${summaryText}），歡迎回報體驗或票價誤差`
        : "已開啟官網訂票頁，歡迎回報體驗或票價誤差";
    }
    if (els.pbReportTarget) {
      els.pbReportTarget.innerHTML = `回報對象：<strong>${escapeHtml(pbState.theaterName)}</strong>${movieTitle ? ` ｜ ${escapeHtml(movieTitle)}` : ""}${startTime ? ` ｜ ${escapeHtml(startTime)} 場次` : ""}`;
    }

    const uidText = state.currentUser
      ? `將以已登入帳號（${state.currentUser.displayName || "會員"}）寫入 Firestore`
      : "目前為訪客身分，將以匿名方式寫入 Firestore";
    if (els.pbSurveyUidHint) els.pbSurveyUidHint.textContent = uidText;
    if (els.pbReportUidHint) els.pbReportUidHint.textContent = uidText;

    if (els.btnSubmitSurvey) {
      els.btnSubmitSurvey.disabled = false;
      els.btnSubmitSurvey.textContent = "送出方便度評分";
    }
    if (els.btnSubmitReport) {
      els.btnSubmitReport.disabled = false;
      els.btnSubmitReport.textContent = "送出誤差回報";
    }

    switchPostBookingTab("survey");
    updatePostBookingStars();
    els.postBookingCard.classList.remove("hidden");
  }

  function closePostBookingCard() {
    if (els.postBookingCard) {
      els.postBookingCard.classList.add("hidden");
    }
  }

  document.addEventListener("click", (e) => {
    const bookingLink = e.target.closest("[data-booking-cta]");
    if (bookingLink) {
      openPostBookingCard({
        ctaType: bookingLink.getAttribute("data-booking-cta") || "",
        theaterName: bookingLink.getAttribute("data-booking-theater") || "",
        movieTitle: bookingLink.getAttribute("data-booking-movie") || "",
        showtimeId: bookingLink.getAttribute("data-booking-showtime-id") || "",
        startTime: bookingLink.getAttribute("data-booking-time") || ""
      });
      return;
    }

    const pbTabBtn = e.target.closest("[data-pb-tab]");
    if (pbTabBtn) {
      switchPostBookingTab(pbTabBtn.getAttribute("data-pb-tab"));
      return;
    }

    const starBtn = e.target.closest("[data-star]");
    if (starBtn && els.pbStarRow && els.pbStarRow.contains(starBtn)) {
      pbState.rating = Number(starBtn.getAttribute("data-star")) || 5;
      updatePostBookingStars();
      return;
    }

    const featureChip = e.target.closest("[data-feature]");
    if (featureChip && els.pbFeatureChips && els.pbFeatureChips.contains(featureChip)) {
      const feat = featureChip.getAttribute("data-feature");
      if (pbState.helpfulFeatures.has(feat)) {
        pbState.helpfulFeatures.delete(feat);
        featureChip.classList.remove("is-selected");
      } else {
        pbState.helpfulFeatures.add(feat);
        featureChip.classList.add("is-selected");
      }
      return;
    }

    const issueBtn = e.target.closest("[data-issue-type]");
    if (issueBtn && els.pbIssueTypeRow && els.pbIssueTypeRow.contains(issueBtn)) {
      pbState.issueType = issueBtn.getAttribute("data-issue-type") || "price_mismatch";
      els.pbIssueTypeRow.querySelectorAll("[data-issue-type]").forEach((b) => {
        b.classList.toggle("is-selected", b === issueBtn);
      });
    }
  });

  if (els.btnClosePostBooking) {
    els.btnClosePostBooking.addEventListener("click", closePostBookingCard);
  }

  if (els.pbFormSurvey) {
    els.pbFormSurvey.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.CineRadarCloud || typeof window.CineRadarCloud.submitFeedbackSurvey !== "function") {
        showToast("雲端回饋模組載入中，請稍後再試。");
        return;
      }
      els.btnSubmitSurvey.disabled = true;
      els.btnSubmitSurvey.textContent = "送出中…";
      try {
        await window.CineRadarCloud.submitFeedbackSurvey({
          rating: pbState.rating,
          helpfulFeatures: Array.from(pbState.helpfulFeatures),
          suggestion: els.pbSuggestion ? els.pbSuggestion.value.trim() : ""
        });
        els.btnSubmitSurvey.textContent = "已儲存至 Firestore ✓";
        if (els.pbSuggestion) els.pbSuggestion.value = "";
        showToast(`感謝您的 ${pbState.rating} 星好評與回饋！已寫入 Firestore。`);
      } catch (err) {
        console.error("submitFeedbackSurvey failed:", err);
        els.btnSubmitSurvey.disabled = false;
        els.btnSubmitSurvey.textContent = "送出方便度評分";
        showToast(`回饋送出失敗：${err?.message || "請檢查 Firestore 權限"}`);
      }
    });
  }

  if (els.pbFormReport) {
    els.pbFormReport.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!window.CineRadarCloud || typeof window.CineRadarCloud.submitErrorReport !== "function") {
        showToast("雲端回報模組載入中，請稍後再試。");
        return;
      }
      els.btnSubmitReport.disabled = true;
      els.btnSubmitReport.textContent = "送出中…";
      try {
        await window.CineRadarCloud.submitErrorReport({
          showtimeId: pbState.showtimeId,
          theaterName: pbState.theaterName,
          movieTitle: pbState.movieTitle,
          issueType: pbState.issueType,
          actualPrice: els.pbActualPrice ? els.pbActualPrice.value : null,
          comment: els.pbReportComment ? els.pbReportComment.value.trim() : ""
        });
        els.btnSubmitReport.textContent = "已回報至 Firestore ✓";
        if (els.pbActualPrice) els.pbActualPrice.value = "";
        if (els.pbReportComment) els.pbReportComment.value = "";
        showToast("感謝回報票價／場次資訊！已寫入 Firestore 供後續核對。");
      } catch (err) {
        console.error("submitErrorReport failed:", err);
        els.btnSubmitReport.disabled = false;
        els.btnSubmitReport.textContent = "送出誤差回報";
        showToast(`誤差回報失敗：${err?.message || "請檢查 Firestore 權限"}`);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.postBookingCard && !els.postBookingCard.classList.contains("hidden")) {
      closePostBookingCard();
      return;
    }
    if (e.key === "Escape" && !els.modal.classList.contains("hidden")) {
      closeShowtimeModal();
      return;
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("movie-card")) {
      e.preventDefault();
      state.selectedMovieId = e.target.getAttribute("data-movie-id");
      state.hasManualMoviePick = true;
      renderAll();
    }
  });

  ensureLiveShowtimesLoaded(0);
  renderAll();
  setInterval(() => {
    const clockEl = els.clockReadout;
    if (clockEl) clockEl.textContent = minutesToHHMM(getCurrentAnchorMinutes());
    if (state.dateOffset === 0) renderAll();
  }, 30000);
})();
