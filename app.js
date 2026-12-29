// 병동 채혈 현황 — Firebase Realtime Database 실시간 동기화 / 미리보기(localStorage) 모드
import { FIREBASE_CONFIG, APP_PIN } from "./firebase-config.js";
import { createRoster } from "./roster.js?v=20261229b";
import { createShare } from "./share.js?v=20261229b";

/* ---------------- 병동 목록 ---------------- */
const GROUPS = [
  { label: "15~21층", wards: ["211", "191", "182", "181", "172", "171", "162", "161", "152", "151"] },
  { label: "7~14층", wards: ["142", "141", "132", "131", "122", "121", "112", "111", "102", "101", "92", "91", "82", "81", "80", "71"] },
];
const WARDS = GROUPS.flatMap((g) => g.wards);
const TOTAL_WARDS = WARDS.length; // 26

const STATUS_LABEL = { none: "미입력", progress: "진행", done: "완료", other: "기타" };
const BARCODE_LABEL = { "": "", O: "O", partial: "일부", X: "X" };
const TAG_LABEL = { "": "", Help: "Help", last: "마지막" };

const LS_KEY = "wardBloodDraws.preview.v1";
const LS_SEEDED = "wardBloodDraws.preview.seeded.v1";
const PIN_SESSION = "wardBloodDraws.unlocked";

/* ---------------- 상태 ---------------- */
const state = {
  mode: "preview", // preview | firebase
  connected: false,
  all: {}, // { 'YYYY-MM-DD': { wardId: record } }
  today: kstToday(),
  view: "wards",
  filter: "all",
  period: "month",
  month: kstToday().slice(0, 7),
  year: kstToday().slice(0, 4),
  editing: null, // { ward, draft }
  charts: { trend: null, ward: null },
  chartLib: null,
};

let fb = null; // { db, ref, set, remove, onValue, update }
let roster = null;

/* ---------------- KST 날짜 유틸 ---------------- */
function kstToday() {
  // en-CA 로캘은 YYYY-MM-DD 형식을 돌려줌
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function kstWeekday(dateStr) {
  const d = new Date(dateStr + "T12:00:00+09:00");
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", weekday: "short" }).format(d);
}
function kstTime(ts) {
  if (!ts) return "";
  return new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(ts));
}
function daysInMonth(ym) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
}
function addDays(dateStr, delta) {
  const d = new Date(dateStr + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/* ---------------- DOM ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 2200);
}

function confirmDialog(title, msg, okLabel = "초기화") {
  return new Promise((resolve) => {
    $("confirmTitle").textContent = title;
    $("confirmMsg").textContent = msg;
    $("confirmOk").textContent = okLabel;
    $("confirmBackdrop").classList.remove("hidden");
    $("confirmBox").classList.remove("hidden");
    const done = (v) => {
      $("confirmBackdrop").classList.add("hidden");
      $("confirmBox").classList.add("hidden");
      $("confirmOk").onclick = null;
      $("confirmCancel").onclick = null;
      $("confirmBackdrop").onclick = null;
      resolve(v);
    };
    $("confirmOk").onclick = () => done(true);
    $("confirmCancel").onclick = () => done(false);
    $("confirmBackdrop").onclick = () => done(false);
  });
}

/* ---------------- 기록 정규화 ---------------- */
function normRecord(r) {
  if (!r || typeof r !== "object") return null;
  const status = ["none", "progress", "done", "other"].includes(r.status) ? r.status : "none";
  const barcode = ["O", "partial", "X"].includes(r.barcode) ? r.barcode : "";
  const tag = ["Help", "last"].includes(r.tag) ? r.tag : "";
  let count = parseInt(r.count, 10);
  if (!Number.isFinite(count) || count < 0) count = 0;
  const memo = typeof r.memo === "string" ? r.memo : "";
  return { status, count, barcode, tag, memo, updatedAt: r.updatedAt || null };
}
function emptyRecord() {
  return { status: "none", count: 0, barcode: "", tag: "", memo: "", updatedAt: null };
}
function isBlank(r) {
  return !r || (r.status === "none" && !r.count && !r.barcode && !r.tag && !r.memo);
}
function getRecord(date, ward) {
  const day = state.all[date];
  return (day && normRecord(day[ward])) || emptyRecord();
}
function dayHasData(date) {
  const day = state.all[date];
  if (!day) return false;
  return WARDS.some((w) => !isBlank(normRecord(day[w])));
}

/* ---------------- 저장소: 미리보기(localStorage) ---------------- */
const preview = {
  load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      state.all = raw ? JSON.parse(raw) || {} : {};
    } catch (e) {
      state.all = {};
    }
  },
  save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(state.all));
    } catch (e) {
      toast("저장 공간이 부족해 저장하지 못했습니다.");
    }
  },
  writeWard(date, ward, rec) {
    if (!state.all[date]) state.all[date] = {};
    if (rec === null) delete state.all[date][ward];
    else state.all[date][ward] = rec;
    if (Object.keys(state.all[date]).length === 0) delete state.all[date];
    this.save();
    renderAll();
  },
  clearDay(date) {
    delete state.all[date];
    this.save();
    renderAll();
  },
};

function seedSamples() {
  if (localStorage.getItem(LS_SEEDED)) return;
  if (localStorage.getItem(LS_KEY)) { localStorage.setItem(LS_SEEDED, "1"); return; }
  // 결정적 의사난수
  let seed = 20261228;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const data = {};
  const today = state.today;
  const year = today.slice(0, 4);
  // 올해 1월 1일 ~ 어제
  let d = year + "-01-01";
  while (d < today) {
    const dow = new Date(d + "T12:00:00Z").getUTCDay();
    const weekend = dow === 0 || dow === 6;
    if (rnd() > (weekend ? 0.75 : 0.12)) {
      const day = {};
      WARDS.forEach((w) => {
        const r = rnd();
        const status = r < 0.86 ? "done" : r < 0.93 ? "progress" : r < 0.96 ? "other" : "none";
        if (status === "none") return;
        const count = status === "done" ? 4 + Math.floor(rnd() * 22) : Math.floor(rnd() * 8);
        const b = rnd();
        const barcode = status === "done" ? (b < 0.8 ? "O" : b < 0.92 ? "partial" : "X") : b < 0.5 ? "O" : "";
        day[w] = { status, count, barcode, tag: "", memo: "", updatedAt: null };
      });
      if (Object.keys(day).length) data[d] = day;
    }
    d = addDays(d, 1);
  }
  // 오늘 예시
  const t = {};
  const sample = {
    "211": { status: "none", count: 0 },
    "191": { status: "done", count: 20, barcode: "O" },
    "182": { status: "progress", count: 10, barcode: "partial", tag: "last" },
    "181": { status: "done", count: 15, barcode: "partial" },
    "172": { status: "progress", count: 2, barcode: "partial", tag: "Help" },
    "171": { status: "done", count: 2, barcode: "X" },
    "162": { status: "done", count: 2, barcode: "O" },
    "161": { status: "done", count: 7, barcode: "O" },
    "141": { status: "other", count: 0, memo: "화장실 공사로 채혈 보류" },
    "121": { status: "done", count: 3, barcode: "O" },
    "92": { status: "progress", count: 4, barcode: "O", memo: "보호자 외출 후 재방문 예정" },
  };
  Object.entries(sample).forEach(([w, r]) => {
    t[w] = { status: r.status, count: r.count || 0, barcode: r.barcode || "", tag: r.tag || "", memo: r.memo || "", updatedAt: null };
  });
  data[today] = t;
  state.all = data;
  preview.save();
  localStorage.setItem(LS_SEEDED, "1");
}

/* ---------------- 저장소: Firebase ---------------- */
function firebaseConfigured() {
  const c = FIREBASE_CONFIG || {};
  return typeof c.databaseURL === "string" && /^https:\/\//.test(c.databaseURL.trim());
}

async function initFirebase() {
  const V = "https://www.gstatic.com/firebasejs/10.14.1/";
  const [{ initializeApp }, dbMod] = await Promise.all([
    import(V + "firebase-app.js"),
    import(V + "firebase-database.js"),
  ]);
  const app = initializeApp(FIREBASE_CONFIG);
  const db = dbMod.getDatabase(app);
  fb = { db, ref: dbMod.ref, set: dbMod.set, remove: dbMod.remove, onValue: dbMod.onValue, update: dbMod.update };

  dbMod.onValue(dbMod.ref(db, ".info/connected"), (snap) => {
    state.connected = snap.val() === true;
    renderSync();
  });
  dbMod.onValue(
    dbMod.ref(db, "daily"),
    (snap) => {
      state.all = snap.val() || {};
      renderAll();
    },
    (err) => {
      console.error("Firebase read error", err);
      setSync("offline", "읽기 권한 오류");
    }
  );
}

async function writeWard(date, ward, rec) {
  if (state.mode === "firebase") {
    try {
      if (rec === null) await fb.remove(fb.ref(fb.db, `daily/${date}/${ward}`));
      else {
        const clean = Object.fromEntries(Object.entries(rec).filter(([, v]) => v !== "" && v !== null && v !== undefined));
        await fb.set(fb.ref(fb.db, `daily/${date}/${ward}`), clean);
      }
      return true;
    } catch (e) {
      console.error("Firebase write error", e);
      toast("저장에 실패했습니다. 연결 상태를 확인해 주세요.");
      return false;
    }
  }
  preview.writeWard(date, ward, rec);
  return true;
}

async function clearDay(date) {
  if (state.mode === "firebase") {
    try {
      await fb.remove(fb.ref(fb.db, `daily/${date}`));
      return true;
    } catch (e) {
      console.error("Firebase clear error", e);
      toast("초기화에 실패했습니다. 연결 상태를 확인해 주세요.");
      return false;
    }
  }
  preview.clearDay(date);
  return true;
}

/* ---------------- 렌더링: 공통 ---------------- */
function setSync(cls, text) {
  const p = $("syncPill");
  p.className = "pill sync " + cls;
  $("syncText").textContent = text;
}
function renderSync() {
  if (state.mode === "preview") return setSync("preview", "미리보기 모드");
  if (state.connected) return setSync("online", "실시간 연결됨");
  setSync("connecting", "연결 중…");
}

function renderHeader() {
  $("todayLabel").textContent = `${state.today} (${kstWeekday(state.today)})`;
  let done = 0, count = 0;
  WARDS.forEach((w) => {
    const r = getRecord(state.today, w);
    if (r.status === "done") done++;
    count += r.count;
  });
  const rate = Math.round((done / TOTAL_WARDS) * 100);
  $("mDone").textContent = done;
  $("mCount").textContent = count.toLocaleString("ko-KR");
  $("mRate").textContent = rate;
  $("mProgress").style.width = rate + "%";
}

/* ---------------- 렌더링: 병동 ---------------- */
function matchesFilter(r) {
  switch (state.filter) {
    case "active": return r.status === "progress" || r.status === "other" || !!r.tag;
    case "done": return r.status === "done";
    case "empty": return r.status === "none";
    default: return true;
  }
}

function wardCardHTML(w) {
  const r = getRecord(state.today, w);
  const badges = [];
  if (r.tag === "last") badges.push('<span class="badge b-last">마지막</span>');
  if (r.tag === "Help") badges.push('<span class="badge b-help">Help</span>');
  badges.push(`<span class="badge b-${r.status}">${STATUS_LABEL[r.status]}</span>`);

  let sub, muted = false;
  if (isBlank(r)) { sub = "미입력"; muted = true; }
  else {
    sub = `${r.count}건`;
    if (r.barcode) sub += ` · 바코드 ${BARCODE_LABEL[r.barcode]}`;
  }
  const memo = r.memo ? `<div class="ward-memo">${esc(r.memo)}</div>` : "";
  const who = roster?.assigneeText ? roster.assigneeText(w) : "";
  const assignee = who ? `<div class="ward-assignee">담당 ${esc(who)}</div>` : "";
  return `<button type="button" class="ward-card st-${r.status}" data-ward="${w}" aria-label="${w}병동 입력">
    <div class="ward-top"><span class="ward-name">${w}병동</span><span class="badges">${badges.join("")}</span></div>
    <div class="ward-sub${muted ? " muted" : ""}">${esc(sub)}</div>
    ${assignee}
    ${memo}
  </button>`;
}

function renderWards() {
  let shown = 0;
  const html = GROUPS.map((g) => {
    const list = g.wards.filter((w) => matchesFilter(getRecord(state.today, w)));
    if (!list.length) return "";
    shown += list.length;
    const done = g.wards.filter((w) => getRecord(state.today, w).status === "done").length;
    return `<div class="group">
      <div class="group-head"><span>${g.label}</span><span class="gcount">완료 ${done}/${g.wards.length}</span></div>
      <div class="ward-grid">${list.map(wardCardHTML).join("")}</div>
    </div>`;
  }).join("");
  $("wardGroups").innerHTML = html;
  $("noMatch").classList.toggle("hidden", shown > 0);
  $("previewNote").classList.toggle("hidden", state.mode !== "preview");
}

/* ---------------- 바텀시트 ---------------- */
function openSheet(ward) {
  const rec = getRecord(state.today, ward);
  state.editing = { ward, date: state.today, draft: { ...rec } };
  $("sheetTitle").innerHTML = `${ward}병동 <small>${state.today} (${kstWeekday(state.today)})</small>`;
  $("memoInput").value = rec.memo || "";
  $("countInput").value = rec.count;
  $("sheetMeta").textContent = rec.updatedAt ? `마지막 수정 ${kstTime(rec.updatedAt)}` : "";
  syncSheetPills();
  roster?.renderWardHint();
  $("sheetBackdrop").classList.remove("hidden");
  $("sheet").classList.remove("hidden");
  document.body.classList.add("sheet-open");
}
function closeSheet() {
  state.editing = null;
  $("sheetBackdrop").classList.add("hidden");
  $("sheet").classList.add("hidden");
  document.body.classList.remove("sheet-open");
}
function syncSheetPills() {
  const d = state.editing?.draft;
  if (!d) return;
  ["status", "barcode", "tag"].forEach((f) => {
    document.querySelectorAll(`.pills[data-field="${f}"] .opt`).forEach((b) => {
      b.classList.toggle("selected", b.dataset.value === d[f]);
    });
  });
}
function readCountInput() {
  let n = parseInt($("countInput").value, 10);
  if (!Number.isFinite(n) || n < 0) n = 0;
  if (n > 999) n = 999;
  return n;
}
async function saveSheet() {
  if (!state.editing) return;
  const { ward, date, draft } = state.editing;
  draft.count = readCountInput();
  draft.memo = $("memoInput").value.trim();
  // 날짜가 바뀐 뒤(자정 경과) 저장하는 경우: 열어 둔 날짜에 저장
  const rec = { status: draft.status, count: draft.count, barcode: draft.barcode, tag: draft.tag, memo: draft.memo, updatedAt: Date.now() };
  const ok = await writeWard(date, ward, isBlank(rec) ? null : rec);
  if (ok) {
    closeSheet();
    toast(`${ward}병동 저장됨`);
  }
}
async function resetWardFromSheet() {
  if (!state.editing) return;
  const { ward, date } = state.editing;
  const ok = await confirmDialog("이 병동 초기화", `${ward}병동의 오늘 기록을 미입력 상태로 되돌릴까요?`);
  if (!ok) return;
  const done = await writeWard(date, ward, null);
  if (done) {
    closeSheet();
    toast(`${ward}병동 초기화됨`);
  }
}

/* ---------------- 통계 ---------------- */
function periodDates() {
  if (state.period === "month") {
    const n = daysInMonth(state.month);
    return Array.from({ length: n }, (_, i) => `${state.month}-${String(i + 1).padStart(2, "0")}`);
  }
  const out = [];
  for (let m = 1; m <= 12; m++) out.push(`${state.year}-${String(m).padStart(2, "0")}`);
  return out;
}

function dayStats(date) {
  let done = 0, count = 0, entered = 0;
  WARDS.forEach((w) => {
    const r = getRecord(date, w);
    if (r.status === "done") done++;
    if (!isBlank(r)) entered++;
    count += r.count;
  });
  return { done, count, entered, rate: (done / TOTAL_WARDS) * 100, has: dayHasData(date) };
}

function computeStats() {
  const today = state.today;
  const wardTotals = Object.fromEntries(WARDS.map((w) => [w, 0]));
  const rows = [];
  let total = 0, recordedDays = 0, rateSum = 0;

  if (state.period === "month") {
    periodDates().forEach((date) => {
      const s = dayStats(date);
      if (s.has) {
        recordedDays++;
        rateSum += s.rate;
        total += s.count;
        WARDS.forEach((w) => { wardTotals[w] += getRecord(date, w).count; });
      }
      rows.push({ key: date, label: `${Number(date.slice(8, 10))}일 (${kstWeekday(date)})`, future: date > today, ...s });
    });
  } else {
    periodDates().forEach((ym) => {
      const n = daysInMonth(ym);
      let mTotal = 0, mDays = 0, mRate = 0, mDone = 0;
      for (let i = 1; i <= n; i++) {
        const date = `${ym}-${String(i).padStart(2, "0")}`;
        const s = dayStats(date);
        if (!s.has) continue;
        mDays++; mTotal += s.count; mRate += s.rate; mDone += s.done;
        WARDS.forEach((w) => { wardTotals[w] += getRecord(date, w).count; });
      }
      recordedDays += mDays; rateSum += mRate; total += mTotal;
      rows.push({ key: ym, label: `${Number(ym.slice(5, 7))}월`, future: ym > today.slice(0, 7), count: mTotal, days: mDays, done: mDone, rate: mDays ? mRate / mDays : 0, avg: mDays ? mTotal / mDays : 0, has: mDays > 0 });
    });
  }
  return {
    rows, wardTotals, total, recordedDays,
    avg: recordedDays ? total / recordedDays : 0,
    avgRate: recordedDays ? rateSum / recordedDays : 0,
  };
}

function fmt1(n) { return (Math.round(n * 10) / 10).toLocaleString("ko-KR"); }

function renderStats() {
  const st = computeStats();
  $("kTotal").textContent = st.total.toLocaleString("ko-KR");
  $("kAvg").textContent = fmt1(st.avg);
  $("kRate").textContent = Math.round(st.avgRate);
  $("kDays").textContent = st.recordedDays;

  const isMonth = state.period === "month";
  $("trendTitle").textContent = isMonth ? "일별 채혈 건수 추이" : "월별 채혈 건수 추이";
  $("tableTitle").textContent = isMonth ? "일별 요약" : "월별 요약";
  $("monthPicker").classList.toggle("hidden", !isMonth);
  $("yearPicker").classList.toggle("hidden", isMonth);
  $("monthPicker").value = state.month;
  renderYearOptions();

  renderCharts(st, isMonth);
  renderTable(st, isMonth);
}

function renderYearOptions() {
  const years = new Set(Object.keys(state.all).map((d) => d.slice(0, 4)));
  years.add(state.today.slice(0, 4));
  years.add(state.year);
  const list = [...years].filter((y) => /^\d{4}$/.test(y)).sort();
  $("yearPicker").innerHTML = list.map((y) => `<option value="${y}"${y === state.year ? " selected" : ""}>${y}년</option>`).join("");
}

async function loadChartLib() {
  if (window.Chart) return window.Chart;
  // CDN 실패 시 한 번 더 시도
  await new Promise((res) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js";
    s.onload = res; s.onerror = res;
    document.head.appendChild(s);
  });
  return window.Chart || null;
}

function setChartEmpty(canvasId, empty) {
  const wrap = $(canvasId).parentElement;
  let msg = wrap.querySelector(".chart-empty");
  if (empty) {
    if (!msg) { msg = document.createElement("div"); msg.className = "chart-empty"; wrap.appendChild(msg); }
    msg.textContent = window.Chart ? "이 기간에 기록된 데이터가 없습니다." : "차트를 불러오지 못했습니다.";
  } else if (msg) msg.remove();
}

function renderCharts(st, isMonth) {
  const Chart = window.Chart;
  if (!Chart) { setChartEmpty("trendChart", true); setChartEmpty("wardChart", true); return; }
  Chart.defaults.font.family = '-apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
  Chart.defaults.font.size = 11;
  Chart.defaults.color = "#6b7280";

  // Chart 1: 추이
  const labels = st.rows.map((r) => (isMonth ? String(Number(r.key.slice(8, 10))) : String(Number(r.key.slice(5, 7))) + "월"));
  const values = st.rows.map((r) => (r.future && !r.has ? null : r.count));
  const colors = st.rows.map((r) => (r.key === state.today || (!isMonth && r.key === state.today.slice(0, 7)) ? "#15803d" : "#86c79a"));
  const trendData = {
    labels,
    datasets: [{ label: "채혈 건수", data: values, backgroundColor: colors, borderRadius: 4, maxBarThickness: 22 }],
  };
  const trendOpts = {
    responsive: true, maintainAspectRatio: false, animation: false,
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { title: (it) => st.rows[it[0].dataIndex].label, label: (it) => ` ${(it.raw ?? 0).toLocaleString("ko-KR")}건` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { autoSkip: true, maxRotation: 0, maxTicksLimit: isMonth ? 11 : 12 } },
      y: { beginAtZero: true, grid: { color: "#eef0ee" }, ticks: { precision: 0 } },
    },
  };
  if (state.charts.trend) { state.charts.trend.data = trendData; state.charts.trend.options = trendOpts; state.charts.trend.update("none"); }
  else state.charts.trend = new Chart($("trendChart"), { type: "bar", data: trendData, options: trendOpts });
  setChartEmpty("trendChart", st.recordedDays === 0);

  // Chart 2: 병동별 수평 막대
  const wLabels = WARDS.map((w) => w + "병동");
  const wValues = WARDS.map((w) => st.wardTotals[w]);
  const wardData = { labels: wLabels, datasets: [{ label: "누적 채혈", data: wValues, backgroundColor: "#3b9a5c", borderRadius: 4, barThickness: 12 }] };
  const wardOpts = {
    indexAxis: "y", responsive: true, maintainAspectRatio: false, animation: false,
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (it) => ` ${it.raw.toLocaleString("ko-KR")}건` } } },
    scales: {
      x: { beginAtZero: true, grid: { color: "#eef0ee" }, ticks: { precision: 0 } },
      y: { grid: { display: false }, ticks: { autoSkip: false, font: { size: 11 } } },
    },
  };
  if (state.charts.ward) { state.charts.ward.data = wardData; state.charts.ward.update("none"); }
  else state.charts.ward = new Chart($("wardChart"), { type: "bar", data: wardData, options: wardOpts });
  setChartEmpty("wardChart", st.recordedDays === 0);
}

function renderTable(st, isMonth) {
  const table = $("statsTable");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");
  table.querySelector("tfoot")?.remove();
  if (isMonth) {
    thead.innerHTML = "<tr><th>날짜</th><th>완료</th><th>채혈</th><th>수행률</th></tr>";
    tbody.innerHTML = st.rows.filter((r) => !r.future || r.has).map((r) => {
      const cls = [r.key === state.today ? "today" : "", r.has ? "" : "zero"].join(" ").trim();
      return `<tr class="${cls}"><td>${r.label}${r.key === state.today ? " · 오늘" : ""}</td><td>${r.has ? r.done + "/" + TOTAL_WARDS : "-"}</td><td>${r.has ? r.count.toLocaleString("ko-KR") + "건" : "-"}</td><td>${r.has ? Math.round(r.rate) + "%" : "-"}</td></tr>`;
    }).join("");
  } else {
    thead.innerHTML = "<tr><th>월</th><th>기록 일수</th><th>채혈</th><th>일평균</th><th>평균 수행률</th></tr>";
    tbody.innerHTML = st.rows.filter((r) => !r.future || r.has).map((r) => {
      const cls = [r.key === state.today.slice(0, 7) ? "today" : "", r.has ? "" : "zero"].join(" ").trim();
      return `<tr class="${cls}"><td>${r.label}</td><td>${r.has ? r.days + "일" : "-"}</td><td>${r.has ? r.count.toLocaleString("ko-KR") + "건" : "-"}</td><td>${r.has ? fmt1(r.avg) : "-"}</td><td>${r.has ? Math.round(r.rate) + "%" : "-"}</td></tr>`;
    }).join("");
  }
  const tf = document.createElement("tfoot");
  if (isMonth) {
    tf.innerHTML = `<tr><td>합계/평균</td><td>${st.recordedDays}일</td><td>${st.total.toLocaleString("ko-KR")}건</td><td>${Math.round(st.avgRate)}%</td></tr>`;
  } else {
    tf.innerHTML = `<tr><td>합계/평균</td><td>${st.recordedDays}일</td><td>${st.total.toLocaleString("ko-KR")}건</td><td>${fmt1(st.avg)}</td><td>${Math.round(st.avgRate)}%</td></tr>`;
  }
  table.appendChild(tf);
}

/* ---------------- CSV ---------------- */
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function downloadCsv() {
  const isMonth = state.period === "month";
  const dates = [];
  if (isMonth) periodDates().forEach((d) => dates.push(d));
  else periodDates().forEach((ym) => { const n = daysInMonth(ym); for (let i = 1; i <= n; i++) dates.push(`${ym}-${String(i).padStart(2, "0")}`); });

  const lines = [];
  lines.push(["날짜", "요일", "병동", "상태", "채혈 건수", "바코드", "표시", "메모", "마지막 수정"].map(csvCell).join(","));
  dates.forEach((date) => {
    if (!dayHasData(date)) return;
    WARDS.forEach((w) => {
      const r = getRecord(date, w);
      lines.push([date, kstWeekday(date), w + "병동", STATUS_LABEL[r.status], r.count, BARCODE_LABEL[r.barcode], TAG_LABEL[r.tag], r.memo, r.updatedAt ? kstTime(r.updatedAt) : ""].map(csvCell).join(","));
    });
  });
  // 일별 요약
  lines.push("");
  lines.push(["[일별 요약]"].join(","));
  lines.push(["날짜", "요일", "완료 병동", "입력 병동", "채혈 건수", "수행률(%)"].map(csvCell).join(","));
  dates.forEach((date) => {
    if (!dayHasData(date)) return;
    const s = dayStats(date);
    lines.push([date, kstWeekday(date), s.done, s.entered, s.count, Math.round(s.rate)].map(csvCell).join(","));
  });

  const csv = "\uFEFF" + lines.join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const name = `병동채혈현황_${isMonth ? state.month : state.year}.csv`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  toast(lines.length > 4 ? "CSV 파일을 내려받았습니다." : "이 기간에는 기록이 없습니다.");
}

/* ---------------- 오늘 초기화 ---------------- */
async function resetToday() {
  const ok = await confirmDialog("오늘 초기화", `오늘(${state.today}) 26개 병동의 기록을 모두 미입력으로 되돌릴까요?\n이전 날짜 기록과 통계는 그대로 유지됩니다.`);
  if (!ok) return;
  const done = await clearDay(state.today);
  if (done) toast("오늘 기록을 초기화했습니다.");
}

/* ---------------- 뷰 전환 ---------------- */
function setView(v) {
  state.view = v;
  $("viewWards").classList.toggle("hidden", v !== "wards");
  $("viewStats").classList.toggle("hidden", v !== "stats");
  $("viewRoster").classList.toggle("hidden", v !== "roster");
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  window.scrollTo(0, 0);
  if (v === "stats") renderStats();
  if (v === "roster") roster?.open();
}

function renderAll() {
  renderHeader();
  renderWards();
  if (state.view === "stats") renderStats();
}

/* ---------------- 자정(KST) 날짜 변경 감지 ---------------- */
function checkDateRollover() {
  const t = kstToday();
  if (t !== state.today) {
    const prevMonth = state.month === state.today.slice(0, 7);
    const prevYear = state.year === state.today.slice(0, 4);
    const prevToday = state.today;
    state.today = t;
    roster?.rollover(prevToday, t);
    if (prevMonth) state.month = t.slice(0, 7);
    if (prevYear) state.year = t.slice(0, 4);
    if (state.editing && state.editing.date !== t) closeSheet();
    renderAll();
    toast("날짜가 바뀌어 오늘 현황이 새로 시작됩니다.");
  }
}

/* ---------------- 이벤트 ---------------- */
function bindEvents() {
  document.querySelectorAll(".nav-btn").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

  $("filterChips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    state.filter = b.dataset.filter;
    document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === b));
    renderWards();
  });

  $("wardGroups").addEventListener("click", (e) => {
    const card = e.target.closest(".ward-card");
    if (card) openSheet(card.dataset.ward);
  });

  $("sheetClose").addEventListener("click", closeSheet);
  $("sheetBackdrop").addEventListener("click", closeSheet);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.editing) closeSheet(); });

  document.querySelectorAll(".pills").forEach((group) => {
    group.addEventListener("click", (e) => {
      const b = e.target.closest(".opt");
      if (!b || !state.editing) return;
      state.editing.draft[group.dataset.field] = b.dataset.value;
      syncSheetPills();
    });
  });
  $("countMinus").addEventListener("click", () => { $("countInput").value = Math.max(0, readCountInput() - 1); });
  $("countPlus").addEventListener("click", () => {
    const cur = readCountInput();
    $("countInput").value = Math.min(999, cur + 1);
    // 건수를 입력하기 시작하면 미입력 → 진행으로 자연스럽게 전환
    if (state.editing && state.editing.draft.status === "none" && cur === 0) { state.editing.draft.status = "progress"; syncSheetPills(); }
  });
  $("countInput").addEventListener("change", () => { $("countInput").value = readCountInput(); });

  $("saveWard").addEventListener("click", saveSheet);
  $("resetWard").addEventListener("click", resetWardFromSheet);

  $("resetToday").addEventListener("click", resetToday);
  $("downloadCsv").addEventListener("click", downloadCsv);

  $("periodSwitch").addEventListener("click", (e) => {
    const b = e.target.closest(".seg");
    if (!b) return;
    state.period = b.dataset.period;
    document.querySelectorAll("#periodSwitch .seg").forEach((s) => s.classList.toggle("active", s === b));
    renderStats();
  });
  $("monthPicker").addEventListener("change", (e) => { if (/^\d{4}-\d{2}$/.test(e.target.value)) { state.month = e.target.value; renderStats(); } });
  $("yearPicker").addEventListener("change", (e) => { state.year = e.target.value; renderStats(); });
  $("periodPrev").addEventListener("click", () => {
    if (state.period === "month") state.month = shiftMonth(state.month, -1); else state.year = String(Number(state.year) - 1);
    renderStats();
  });
  $("periodNext").addEventListener("click", () => {
    if (state.period === "month") state.month = shiftMonth(state.month, 1); else state.year = String(Number(state.year) + 1);
    renderStats();
  });

  $("clearSamples").addEventListener("click", async () => {
    const ok = await confirmDialog("예시 데이터 지우기", "미리보기 모드의 예시 데이터를 모두 지울까요?\n이 기기에서 직접 입력한 내용도 함께 지워집니다.", "지우기");
    if (!ok) return;
    state.all = {};
    preview.save();
    renderAll();
    toast("예시 데이터를 지웠습니다.");
  });

  window.addEventListener("storage", (e) => {
    if (state.mode === "preview" && e.key === LS_KEY) { preview.load(); renderAll(); }
  });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDateRollover(); });
  window.addEventListener("focus", checkDateRollover);
  setInterval(checkDateRollover, 15000);
}

/* ---------------- PIN 잠금 ---------------- */
function pinRequired() {
  return typeof APP_PIN === "string" && APP_PIN.trim() !== "";
}
function isUnlocked() {
  try { return sessionStorage.getItem(PIN_SESSION) === "1"; } catch (e) { return false; }
}
function setupLock() {
  return new Promise((resolve) => {
    if (!pinRequired() || isUnlocked()) { resolve(); return; }
    $("lock").classList.remove("hidden");
    $("app").classList.add("hidden");
    document.body.classList.add("locked");
    setTimeout(() => $("pinInput").focus(), 50);
    $("lockForm").addEventListener("submit", (e) => {
      e.preventDefault();
      if ($("pinInput").value === APP_PIN.trim()) {
        try { sessionStorage.setItem(PIN_SESSION, "1"); } catch (err) {}
        $("lock").classList.add("hidden");
        $("app").classList.remove("hidden");
        document.body.classList.remove("locked");
        resolve();
      } else {
        $("pinError").textContent = "PIN이 올바르지 않습니다.";
        $("pinInput").value = "";
        $("pinInput").focus();
      }
    });
  });
}

/* ---------------- 시작 ---------------- */
function initExtras() {
  roster = createRoster({
    $, esc, toast, confirmDialog, kstWeekday, shiftMonth, csvCell,
    getToday: () => state.today,
    getMode: () => state.mode,
    getFb: () => fb,
    getEditingWard: () => state.editing?.ward || null,
    onRosterChange: () => { renderWards(); if (state.editing) roster?.renderWardHint(); },
  });
  createShare({ $, toast, checkDateRollover, getToday: () => state.today, WARDS, dayStats, getRecord, kstWeekday });
}

async function main() {
  await setupLock();
  bindEvents();
  initExtras();

  if (firebaseConfigured()) {
    state.mode = "firebase";
    setSync("connecting", "연결 중…");
    try {
      await initFirebase();
    } catch (e) {
      console.error("Firebase init failed", e);
      setSync("offline", "연결 실패");
    }
  } else {
    state.mode = "preview";
    seedSamples();
    preview.load();
    renderSync();
  }

  roster.connect();
  await loadChartLib();
  renderAll();
}

main();
