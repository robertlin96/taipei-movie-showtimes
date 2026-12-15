(function () {
  "use strict";

  const BRANDS = {
    vieshow: {
      id: "vieshow",
      name: "威秀影城",
      shortName: "威秀",
      color: "#ef4444",
      bookingHome: "https://www.vscinemas.com.tw/ShowTimes/",
      cardHint: "指定信用卡平日 6 折起 / iShow 會員儲值優惠"
    },
    showtimes: {
      id: "showtimes",
      name: "秀泰影城",
      shortName: "秀泰",
      color: "#ec4899",
      bookingHome: "https://www.showtimes.com.tw/",
      cardHint: "中信秀泰聯名卡平日最低 $200 起 / 會員點數折抵"
    },
    ambassador: {
      id: "ambassador",
      name: "國賓影城",
      shortName: "國賓",
      color: "#3b82f6",
      bookingHome: "https://www.ambassador.com.tw/home/MovieList",
      cardHint: "A+ 會員購票享會員價 / 合作銀行週一至週四優惠"
    },
    miramar: {
      id: "miramar",
      name: "美麗華影城",
      shortName: "美麗華",
      color: "#f59e0b",
      bookingHome: "https://www.miramarcinemas.tw/",
      cardHint: "大直皇家/IMAX 聯名卡優惠依官網公告為準"
    },
    centuryasia: {
      id: "centuryasia",
      name: "喜樂時代影城",
      shortName: "喜樂時代",
      color: "#10b981",
      bookingHome: "https://www.centuryasia.com.tw/",
      cardHint: "巨幕微影廳全票優惠方案與銀行卡友日折扣"
    }
  };

  const FORMAT_META = {
    "2D": { label: "2D 數位", badgeClass: "fmt-2d", surcharge: 0, note: "標準數位放映" },
    "IMAX": { label: "IMAX", badgeClass: "fmt-imax", surcharge: 90, note: "超大銀幕與雷射/高階音響規格" },
    "4DX": { label: "4DX", badgeClass: "fmt-4dx", surcharge: 190, note: "動態座椅與風水光氣味體感特效" },
    "ATMOS": { label: "Dolby Atmos", badgeClass: "fmt-atmos", surcharge: 40, note: "杜比全景聲環繞音效廳" },
    "LUXE": { label: "LUXE 巨幕", badgeClass: "fmt-luxe", surcharge: 70, note: "RealD 終極銀幕與全景聲" },
    "TITAN": { label: "TITAN 巨幕", badgeClass: "fmt-titan", surcharge: 50, note: "威秀專屬頂級巨幕影廳" }
  };

  const THEATERS = [
    {
      id: "vs-xinyi",
      brand: "vieshow",
      name: "台北信義威秀影城",
      city: "taipei",
      district: "信義區",
      zone: "信義／東區",
      address: "台北市信義區松壽路20號",
      mrt: "捷運市政府站 / 台北101世貿站 步行約 6 分鐘",
      formats: ["2D", "4DX", "TITAN"],
      baseAdultPrice: 360,
      earlyDiscount: 60,
      studentDiscount: 30,
      bookingUrl: "https://www.vscinemas.com.tw/theater/detail.aspx?id=1"
    },
    {
      id: "vs-qsquare",
      brand: "vieshow",
      name: "台北京站威秀影城",
      city: "taipei",
      district: "大同區",
      zone: "北車／西門",
      address: "台北市大同區市民大道一段209號5樓",
      mrt: "捷運台北車站 Y3 出口 步行約 3 分鐘",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 350,
      earlyDiscount: 60,
      studentDiscount: 30,
      bookingUrl: "https://www.vscinemas.com.tw/theater/detail.aspx?id=2"
    },
    {
      id: "vs-banqiao",
      brand: "vieshow",
      name: "板橋大遠百威秀影城",
      city: "new-taipei",
      district: "板橋區",
      zone: "板橋／土城",
      address: "新北市板橋區新站路28號10樓",
      mrt: "捷運板橋站 3A 出口 步行約 4 分鐘",
      formats: ["2D", "IMAX", "4DX"],
      baseAdultPrice: 340,
      earlyDiscount: 60,
      studentDiscount: 30,
      bookingUrl: "https://www.vscinemas.com.tw/theater/detail.aspx?id=4"
    },
    {
      id: "vs-linkou",
      brand: "vieshow",
      name: "林口 MITSUI OUTLET PARK 威秀",
      city: "new-taipei",
      district: "林口區",
      zone: "新莊／林口",
      address: "新北市林口區文化三路一段356號3樓",
      mrt: "機場捷運 A9 林口站 步行約 8 分鐘",
      formats: ["2D", "4DX"],
      baseAdultPrice: 330,
      earlyDiscount: 55,
      studentDiscount: 30,
      bookingUrl: "https://www.vscinemas.com.tw/theater/detail.aspx?id=5"
    },
    {
      id: "vs-zhonghe",
      brand: "vieshow",
      name: "中和環球威秀影城",
      city: "new-taipei",
      district: "中和區",
      zone: "中永和",
      address: "新北市中和區中山路三段122號4樓",
      mrt: "捷運中原站 / 環球購物中心接駁車",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 330,
      earlyDiscount: 55,
      studentDiscount: 30,
      bookingUrl: "https://www.vscinemas.com.tw/theater/detail.aspx?id=25"
    },
    {
      id: "st-dome",
      brand: "showtimes",
      name: "大巨蛋秀泰影城",
      city: "taipei",
      district: "信義區",
      zone: "信義／東區",
      address: "台北市信義區忠孝東路四段515號",
      mrt: "捷運國父紀念館站 5 號出口 步行約 3 分鐘",
      formats: ["2D", "4DX", "TITAN"],
      baseAdultPrice: 360,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.showtimes.com.tw/"
    },
    {
      id: "st-xinxin",
      brand: "showtimes",
      name: "台北欣欣秀泰影城",
      city: "taipei",
      district: "中山區",
      zone: "中山／大直",
      address: "台北市中山區林森北路247號",
      mrt: "捷運中山站 3 號出口 步行約 8 分鐘",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 340,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.showtimes.com.tw/programs?corpId=1"
    },
    {
      id: "st-tucheng",
      brand: "showtimes",
      name: "土城秀泰影城",
      city: "new-taipei",
      district: "土城區",
      zone: "板橋／土城",
      address: "新北市土城區學府路二段210號",
      mrt: "捷運海山站 3 號出口 步行約 5 分鐘",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 320,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.showtimes.com.tw/"
    },
    {
      id: "st-shulin",
      brand: "showtimes",
      name: "樹林秀泰影城",
      city: "new-taipei",
      district: "樹林區",
      zone: "板橋／土城",
      address: "新北市樹林區樹新路40-6號8樓",
      mrt: "台鐵樹林站 步行約 5 分鐘",
      formats: ["2D", "TITAN"],
      baseAdultPrice: 310,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.showtimes.com.tw/programs?corpId=15"
    },
    {
      id: "amb-changchun",
      brand: "ambassador",
      name: "國賓影城＠台北長春廣場",
      city: "taipei",
      district: "中山區",
      zone: "中山／大直",
      address: "台北市中山區長春路176號",
      mrt: "捷運松江南京站 7 號出口 步行約 4 分鐘",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 330,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.ambassador.com.tw/home/MovieList?TheaterId=3"
    },
    {
      id: "amb-xinzhuang",
      brand: "ambassador",
      name: "國賓影城＠新莊晶冠廣場",
      city: "new-taipei",
      district: "新莊區",
      zone: "新莊／林口",
      address: "新北市新莊區五工路66號3樓",
      mrt: "機場捷運 A3 新北產業園區站 步行約 5 分鐘",
      formats: ["2D", "ATMOS"],
      baseAdultPrice: 310,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.ambassador.com.tw/home/MovieList?TheaterId=13"
    },
    {
      id: "mir-dazhi",
      brand: "miramar",
      name: "美麗華大直影城",
      city: "taipei",
      district: "中山區",
      zone: "中山／大直",
      address: "台北市中山區敬業三路22號6樓",
      mrt: "捷運劍南路站 3 號出口 步行約 3 分鐘",
      formats: ["2D", "IMAX", "ATMOS"],
      baseAdultPrice: 350,
      earlyDiscount: 60,
      studentDiscount: 30,
      bookingUrl: "https://www.miramarcinemas.tw/"
    },
    {
      id: "ca-nangang",
      brand: "centuryasia",
      name: "喜樂時代影城南港店",
      city: "taipei",
      district: "南港區",
      zone: "信義／東區",
      address: "台北市南港區忠孝東路七段299號C棟11樓",
      mrt: "捷運南港站 2A 出口 連通道直達",
      formats: ["2D", "LUXE"],
      baseAdultPrice: 330,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.centuryasia.com.tw/"
    },
    {
      id: "ca-yonghe",
      brand: "centuryasia",
      name: "永和喜樂時代影城",
      city: "new-taipei",
      district: "永和區",
      zone: "中永和",
      address: "新北市永和區中山路一段238號4樓",
      mrt: "捷運頂溪站 1 號出口 步行約 10 分鐘",
      formats: ["2D", "LUXE"],
      baseAdultPrice: 320,
      earlyDiscount: 50,
      studentDiscount: 30,
      bookingUrl: "https://www.centuryasia.com.tw/"
    }
  ];

  const MOVIES = [
    {
      id: "mv-sunrise-reaping",
      title: "飢餓遊戲：黎明收割",
      enTitle: "THE HUNGER GAMES: SUNRISE ON THE REAPING",
      rating: "輔12級",
      ratingColor: "#f59e0b",
      runtime: 158,
      runtimeSurcharge: 20,
      genres: ["動作", "冒險", "反烏托邦"],
      score: "8.7",
      director: "Francis Lawrence",
      summary: "改編自蘇珊·柯林斯暢銷前傳小說，聚焦第 50 屆「大旬祭」飢餓遊戲，年輕的黑密契將面對雙倍人數的殘酷生存戰場。",
      posterTheme: "linear-gradient(145deg, #0f172a 0%, #3b0764 48%, #f59e0b 100%)",
      posterImage: "assets/posters/sunrise-reaping.jpg",
      posterTag: "IMAX 熱映",
      posterGlyph: "✦",
      formats: ["2D", "IMAX", "4DX", "TITAN", "ATMOS"]
    },
    {
      id: "mv-godzilla-minus-zero",
      title: "哥吉拉 -0.0",
      enTitle: "GODZILLA MINUS ZERO",
      rating: "保護級",
      ratingColor: "#38bdf8",
      runtime: 135,
      runtimeSurcharge: 0,
      genres: ["科幻", "怪獸", "動作"],
      score: "8.9",
      director: "山崎貴",
      summary: "《哥吉拉-1.0》正宗續作，1949 年戰後尚未復原的日本再度面臨毀滅性巨獸威脅，人類必須在絕望邊緣迎戰未知災難。",
      posterTheme: "linear-gradient(145deg, #090d16 0%, #1e293b 50%, #38bdf8 100%)",
      posterImage: "assets/posters/godzilla-minus-zero.jpg",
      posterTag: "雙北強檔",
      posterGlyph: "⚡",
      formats: ["2D", "IMAX", "4DX", "TITAN", "ATMOS"]
    },
    {
      id: "mv-focker-in-law",
      title: "門當父不對之親家駕到",
      enTitle: "FOCKER-IN-LAW",
      rating: "保護級",
      ratingColor: "#38bdf8",
      runtime: 105,
      runtimeSurcharge: 0,
      genres: ["喜劇", "家庭"],
      score: "8.1",
      director: "John Hamburg",
      summary: "《門當父不對》系列原班卡司再度合體回歸，當兒女帶回意想不到的另一半家庭，岳父與親家的信任圈攻防戰爆笑升級。",
      posterTheme: "linear-gradient(145deg, #1e293b 0%, #0f766e 55%, #f59e0b 100%)",
      posterImage: "assets/posters/focker-in-law.jpg",
      posterTag: "今日新片",
      posterGlyph: "❖",
      formats: ["2D", "ATMOS"]
    },
    {
      id: "mv-ebenezer",
      title: "聖誕驚奇夜",
      enTitle: "EBENEZER: A CHRISTMAS CAROL",
      rating: "輔12級",
      ratingColor: "#f59e0b",
      runtime: 115,
      runtimeSurcharge: 0,
      genres: ["奇幻", "哥德", "劇情"],
      score: "8.3",
      director: "Ti West",
      summary: "強尼戴普詮釋狄更斯經典角色史古治，在聖誕夜被過去、現在與未來的幽靈引領，直面冷酷人生背後的救贖與代價。",
      posterTheme: "linear-gradient(145deg, #111827 0%, #4c1d95 55%, #e11d48 100%)",
      posterImage: "assets/posters/ebenezer.jpg",
      posterTag: "話題新作",
      posterGlyph: "◈",
      formats: ["2D", "ATMOS", "LUXE"]
    },
    {
      id: "mv-dune-part-two",
      title: "沙丘：第二部（重映）",
      enTitle: "DUNE: PART TWO",
      rating: "保護級",
      ratingColor: "#38bdf8",
      runtime: 166,
      runtimeSurcharge: 20,
      genres: ["科幻", "史詩", "重映"],
      score: "9.2",
      director: "Denis Villeneuve",
      summary: "保羅亞崔迪與弗瑞曼人並肩踏上復仇與命運之路，在厄拉科斯無盡沙海中展開震撼大銀幕的視聽史詩重映。",
      posterTheme: "linear-gradient(145deg, #1c1917 0%, #9a3412 55%, #f59e0b 100%)",
      posterImage: "assets/posters/dune-part-two.jpg",
      posterTag: "IMAX 重映",
      posterGlyph: "✦",
      formats: ["2D", "IMAX", "4DX", "ATMOS", "LUXE"]
    },
    {
      id: "mv-spirited-away",
      title: "神隱少女（重映）",
      enTitle: "SPIRITED AWAY",
      rating: "普遍級",
      ratingColor: "#10b981",
      runtime: 125,
      runtimeSurcharge: 0,
      genres: ["動畫", "奇幻", "經典重映"],
      score: "9.4",
      director: "宮崎駿",
      summary: "誤闖神靈異世界的十歲少女千尋，為了拯救變成豬的父母，在湯婆婆的油屋展開勇氣與成長的奇幻冒險。",
      posterTheme: "linear-gradient(145deg, #064e3b 0%, #0284c7 55%, #f43f5e 100%)",
      posterImage: "assets/posters/spirited-away.png",
      posterTag: "經典重映",
      posterGlyph: "♪",
      formats: ["2D", "ATMOS", "LUXE"]
    }
  ];

  // Deterministic pseudo-random helper so schedules look varied yet stay consistent per day/movie/theater
  function hashCode(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function minutesToHHMM(totalMinutes) {
    const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
  }

  function getTimePeriod(minutes) {
    if (minutes < 12 * 60) return "morning";      // < 12:00 早場
    if (minutes < 18 * 60) return "afternoon";    // 12:00 - 17:59
    if (minutes < 22 * 60) return "evening";      // 18:00 - 21:59
    return "latenight";                           // >= 22:00
  }

  const MAX_DAYS = 28; // 今天起往後推 4 週（28 天）

  function getTargetDate(dateOffset) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + Number(dateOffset || 0));
    return d;
  }

  function calculatePricing(theater, movie, format, startMinutes, isWeekend) {
    const fmt = FORMAT_META[format] || FORMAT_META["2D"];
    const runtimeAdd = movie.runtimeSurcharge || 0;
    const weekendAdd = isWeekend ? 10 : 0;
    const isEarlyBird = startMinutes < 12 * 60;

    const adultFull = theater.baseAdultPrice + fmt.surcharge + runtimeAdd + weekendAdd;
    const earlyBird = isEarlyBird
      ? Math.max(210, adultFull - theater.earlyDiscount)
      : null;
    const student = adultFull - theater.studentDiscount;
    const concession = Math.round(adultFull * 0.5); // 愛心/敬老法定半價參考
    const cardPromo = Math.max(200, Math.round((adultFull * (isWeekend ? 0.75 : 0.68)) / 10) * 10);

    // The lowest standard available public reference price for this showtime
    const displayMinPrice = earlyBird !== null ? earlyBird : adultFull;

    return {
      adultFull,
      earlyBird,
      student,
      concession,
      cardPromo,
      displayMinPrice,
      isEarlyBird,
      isWeekend,
      weekendAdd,
      runtimeAdd,
      formatSurcharge: fmt.surcharge
    };
  }

  function generateShowtimesForDate(dateOffset, customMovies = null) {
    const showtimes = [];
    const targetDate = getTargetDate(dateOffset);
    const dayOfWeek = targetDate.getDay(); // 0=Sun .. 6=Sat
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isFriOrWeekend = isWeekend || dayOfWeek === 5;
    const weekIndex = Math.floor(dateOffset / 7); // 0..3
    const sourceMovies = Array.isArray(customMovies) && customMovies.length > 0 ? customMovies : MOVIES;

    THEATERS.forEach((theater) => {
      sourceMovies.forEach((movie) => {
        // Determine matching formats supported by both theater and movie
        const mvFormats = Array.isArray(movie.formats) && movie.formats.length > 0 ? movie.formats : ["2D"];
        const mvRuntime = Number(movie.runtime) || 110;
        const supportedFormats = mvFormats.filter((f) => theater.formats.includes(f));
        if (supportedFormats.length === 0) return;

        supportedFormats.forEach((format) => {
          const seed = hashCode(`${dateOffset}|${dayOfWeek}|${theater.id}|${movie.id}|${format}`);

          // Slightly adjust special-format screening availability across weeks 1-4
          if (format !== "2D" && movie.id === "mv-ebenezer" && (seed + weekIndex) % 3 === 0) return;
          if (movie.id === "mv-dune-part-two" && format === "4DX" && theater.id === "vs-linkou") return;
          if (weekIndex >= 2 && format === "4DX" && movie.id === "mv-dune-part-two" && seed % 2 === 0) return;

          // Build realistic daily showtime slots
          const slots = [];
          if (format === "2D") {
            const firstSlot = (isWeekend ? 9 * 60 + 10 : 9 * 60 + 35) + (seed % 5) * 15;
            const lastCutoff = isFriOrWeekend ? 23 * 60 + 35 : 22 * 60 + 45;
            const interval = Math.max(145, mvRuntime + 32);
            let cur = firstSlot;
            while (cur <= lastCutoff) {
              if (!(movie.id === "mv-ebenezer" && cur < 10 * 60 + 30)) {
                slots.push(cur);
              }
              cur += interval + ((seed + cur) % 3) * 10;
            }
          } else {
            // Special formats (IMAX / 4DX / ATMOS / TITAN / LUXE) typically have 3-5 slots a day
            const baseStarts = [10 * 60 + 20, 13 * 60 + 35, 16 * 60 + 45, 19 * 60 + 50, 22 * 60 + 20];
            baseStarts.forEach((base, idx) => {
              if ((seed + idx) % 4 === 0 && idx === 0) return; // vary morning special slot
              if (!isFriOrWeekend && idx === 4 && (seed % 2 === 0)) return; // fewer weekday midnight special slots
              if (movie.id === "mv-ebenezer" && idx === 0) return;
              if (movie.id === "mv-spirited-away" && idx === 4) return; // family film skips midnight
              const jitter = (((seed >> (idx * 2)) % 5) - 2) * 10;
              slots.push(base + jitter);
            });
          }

          slots.forEach((startMinutes, idx) => {
            const endMinutes = startMinutes + mvRuntime;
            const pricing = calculatePricing(theater, movie, format, startMinutes, isWeekend);
            const hallNum = ((seed + idx) % 9) + 1;
            const hallLabel =
              format === "2D"
                ? `第 ${hallNum} 廳（預估）`
                : `${FORMAT_META[format].label} 廳（預估）`;

            showtimes.push({
              id: `${dateOffset}-${theater.id}-${movie.id}-${format}-${startMinutes}`,
              dateOffset,
              theaterId: theater.id,
              movieId: movie.id,
              format,
              hallLabel,
              startMinutes,
              endMinutes,
              startTime: minutesToHHMM(startMinutes),
              endTime: minutesToHHMM(endMinutes),
              period: getTimePeriod(startMinutes),
              pricing,
              bookingUrl: theater.bookingUrl,
              isProjected: true
            });
          });
        });
      });
    });

    return showtimes;
  }

  window.CineRadarData = {
    MAX_DAYS,
    LIVE_ENDPOINT: "https://cineradar-line-auth.jasontatumw516mo.workers.dev/showtimes",
    BRANDS,
    FORMAT_META,
    THEATERS,
    MOVIES,
    getTargetDate,
    getTimePeriod,
    calculatePricing,
    generateShowtimesForDate,
    minutesToHHMM
  };
})();
