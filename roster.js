// 월별 채혈자 명단 관리
import { loadScript } from "./lib.js";
import { autoMap, convertTable, detectLayout, makeConfig, parseOcr, validDate, validMonth } from "./roster-parse.js";
import { createRosterImage } from "./roster-image.js";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const OCR_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
const PREVIEW_KEY = "wardBloodDraws.roster.preview.v1";
const FALLBACK_KEY = "wardBloodDraws.roster.fallback.v1";
const LIMITS = { name: 40, date: 10, area: 100, note: 200 };
const LABELS = { date: "날짜", name: "이름", area: "담당 층/병동", shift: "근무", note: "근무/비고" };

function readLocal(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch (e) { return {}; }
}
function deniedError(e) {
  return /permission[_ -]?denied/i.test(String(e?.code || "") + " " + String(e?.message || ""));
}
export function cleanRosterEntry(e) {
  const out = {};
  ["name", "date", "area", "note"].forEach((k) => {
    const v = String(e?.[k] ?? "").trim();
    if (v) out[k] = v;
  });
  out.updatedAt = typeof e?.updatedAt === "number" ? e.updatedAt : Date.now();
  return out;
}
let seq = 0;
function newId() {
  seq = (seq + 1) % 1000000;
  return "e" + Date.now() + "_" + String(seq).padStart(6, "0") + "_" + Math.random().toString(36).slice(2, 6);
}

export function createRoster(ctx) {
  const { $, esc, toast, confirmDialog, kstWeekday, shiftMonth, csvCell } = ctx;
  const R = {
    month: ctx.getToday().slice(0, 7),
    view: "date",
    status: "loading",
    remote: {},
    preview: readLocal(PREVIEW_KEY),
    fallback: readLocal(FALLBACK_KEY),
    editing: null,
    imp: null,
    busy: false,
    unsub: null,
    generation: 0,
    localReason: "",
  };

  const view = $("viewRoster");
  view.innerHTML = 
    '<div class="roster-month">' +
      '<div class="period-nav">' +
        '<button id="rosterPrev" class="icon-btn" type="button" aria-label="이전 달">‹</button>' +
        '<input id="rosterMonth" type="month" aria-label="명단 월 선택">' +
        '<button id="rosterNext" class="icon-btn" type="button" aria-label="다음 달">›</button>' +
      '</div>' +
      '<button id="rosterCurrent" class="btn small" type="button">이번 달</button>' +
    '</div>' +
    '<div id="rosterNotice" aria-live="polite"></div>' +
    '<details id="rosterSecondary" class="roster-secondary"><summary>채혈자 목록으로 관리 (선택)</summary>' +
    '<div class="roster-secondary-body">' +
    '<div id="rosterToday" class="card roster-today hidden"></div>' +
    '<div class="card">' +
      '<div class="roster-uploads">' +
        '<button id="rosterExcelBtn" class="btn" type="button">엑셀 · CSV 업로드</button>' +
        '<button id="rosterPhotoBtn" class="btn" type="button">자동 인식(베타)</button>' +
      '</div>' +
      '<input id="rosterExcel" type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden>' +
      '<input id="rosterPhoto" type="file" accept="image/*" hidden>' +
      '<p class="roster-help">목록은 직접 입력하거나 엑셀에서 불러올 수 있습니다. 색상과 표가 복잡한 근무표는 위의 이미지로 올리는 것을 권장합니다. 환자 정보는 입력하지 마세요.</p>' +
      '<button id="rosterAdd" class="btn primary block" type="button">+ 채혈자 직접 추가</button>' +
    '</div>' +
    '<div class="roster-list-head">' +
      '<div class="segment" id="rosterViewSwitch">' +
        '<button class="seg active" type="button" data-rview="date">날짜별</button>' +
        '<button class="seg" type="button" data-rview="staff">채혈자별</button>' +
      '</div>' +
      '<span id="rosterCount" class="roster-count"></span>' +
    '</div>' +
    '<div id="rosterList"></div>' +
    '<div class="action-row roster-bottom">' +
      '<button id="rosterClear" class="btn danger" type="button">이달 명단 모두 삭제</button>' +
      '<button id="rosterCsv" class="btn" type="button">명단 CSV 다운로드</button>' +
    '</div></div></details>';

  const host = document.createElement("div");
  host.innerHTML =
    '<div id="rosterBackdrop" class="backdrop hidden"></div>' +
    '<div id="rosterSheet" class="sheet hidden" role="dialog" aria-modal="true" aria-labelledby="rosterSheetTitle">' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="rosterSheetTitle" class="sheet-title">채혈자 추가</h2><button id="rosterClose" class="icon-btn" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body">' +
        '<div class="field"><label class="field-label" for="rfName">이름 <span class="required">*</span></label><input class="r-input" id="rfName" maxlength="40" autocomplete="off" placeholder="채혈자 이름"></div>' +
        '<div class="field"><div class="r-label-row"><label class="field-label" for="rfDate">날짜 (선택)</label><button id="rfNoDate" class="r-link" type="button">날짜 없이 등록</button></div><input class="r-input" id="rfDate" type="date"></div>' +
        '<div class="field"><label class="field-label" for="rfArea">담당 층/병동 (선택)</label><input class="r-input" id="rfArea" maxlength="100" autocomplete="off" placeholder="예: 15~16층, 151병동"></div>' +
        '<div class="field"><label class="field-label" for="rfNote">근무/비고 (선택)</label><textarea id="rfNote" rows="2" maxlength="200" placeholder="예: 오전, 오후, 당직"></textarea></div>' +
        '<div id="rfError" class="r-error" role="alert"></div>' +
      '</div>' +
      '<div class="sheet-foot"><button id="rosterDelete" class="btn danger" type="button">삭제</button><button id="rosterSave" class="btn primary" type="button">저장</button></div>' +
    '</div>' +

    '<div id="importBackdrop" class="backdrop hidden"></div>' +
    '<div id="importSheet" class="sheet import-sheet hidden" role="dialog" aria-modal="true" aria-labelledby="importTitle">' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="importTitle" class="sheet-title">명단 불러오기</h2><button id="importClose" class="icon-btn" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body" id="importBody"></div>' +
      '<div class="sheet-foot"><button id="importCancel" class="btn ghost" type="button">취소</button><button id="importSave" class="btn primary" type="button">저장</button></div>' +
    '</div>';
  while (host.firstChild) document.getElementById("confirmBackdrop").before(host.firstChild);

  /* ---------- 저장소 ---------- */
  function objMonth(month, status = R.status) {
    let v;
    if (status === "preview") v = R.preview[month];
    else if (status === "local") v = R.fallback[month];
    else v = R.remote[month];
    return v && typeof v === "object" ? v : {};
  }
  function listFrom(obj) {
    return Object.entries(obj || {})
      .filter(([, e]) => e && typeof e === "object" && typeof e.name === "string")
      .map(([id, e]) => ({ ...e, id }))
      .sort((a, b) => {
        if (!a.date && b.date) return 1;
        if (a.date && !b.date) return -1;
        if ((a.date || "") !== (b.date || "")) return (a.date || "") < (b.date || "") ? -1 : 1;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });
  }
  const entries = (month = R.month) => listFrom(objMonth(month));

  function writeLocal(kind, month, obj) {
    const copy = { ...R[kind] };
    if (obj && Object.keys(obj).length) copy[month] = obj;
    else delete copy[month];
    try {
      localStorage.setItem(kind === "preview" ? PREVIEW_KEY : FALLBACK_KEY, JSON.stringify(copy));
      R[kind] = copy;
      return true;
    } catch (e) {
      toast("이 기기에 저장하지 못했습니다. 저장 공간을 확인해 주세요.");
      return false;
    }
  }

  function applyOp(base, op) {
    const next = {};
    Object.entries(base || {}).forEach(([id, e]) => {
      if (e && typeof e === "object") next[id] = cleanRosterEntry(e);
    });
    if (op.type === "put") next[op.id] = op.entry;
    else if (op.type === "delete") delete next[op.id];
    else if (op.type === "clear") return {};
    else if (op.type === "replace") return { ...op.items };
    else if (op.type === "append") Object.assign(next, op.items);
    return next;
  }

  function setLocal(reason) {
    R.status = "local";
    R.localReason = reason;
  }

  async function mutate(month, op) {
    if (R.busy) { toast("저장 중입니다. 잠시 기다려 주세요."); return false; }
    if (R.status === "loading") { toast("명단을 불러오는 중입니다. 잠시 후 다시 시도해 주세요."); return false; }
    R.busy = true;
    try {
      if (R.status === "preview") {
        const ok = writeLocal("preview", month, applyOp(objMonth(month), op));
        if (ok) toast("이 기기에 저장했습니다.");
        return ok;
      }
      if (R.status === "local") {
        const ok = writeLocal("fallback", month, applyOp(objMonth(month), op));
        if (ok) toast(R.localReason === "denied" ? "공유 저장 권한이 없어 이 기기에만 저장했습니다." : "이 기기에만 저장했습니다.");
        return ok;
      }
      const fb = ctx.getFb();
      try {
        const monthRef = fb.ref(fb.db, "roster/" + month);
        if (op.type === "put") await fb.set(fb.ref(fb.db, "roster/" + month + "/" + op.id), op.entry);
        else if (op.type === "delete") await fb.remove(fb.ref(fb.db, "roster/" + month + "/" + op.id));
        else if (op.type === "clear") await fb.remove(monthRef);
        else if (op.type === "replace") await fb.set(monthRef, Object.keys(op.items).length ? op.items : null);
        else if (op.type === "append") await fb.update(monthRef, op.items);
        R.remote = { ...R.remote, [month]: applyOp(R.remote[month], op) };
        if (!Object.keys(R.remote[month]).length) delete R.remote[month];
        toast("명단을 저장했습니다.");
        return true;
      } catch (e) {
        if (deniedError(e)) {
          const base = { ...(R.remote[month] || {}), ...(R.fallback[month] || {}) };
          const ok = writeLocal("fallback", month, applyOp(base, op));
          setLocal("denied");
          if (ok) toast("공유 저장 권한이 없어 이 기기에만 저장했습니다.");
          return ok;
        }
        toast("명단 저장에 실패했습니다. 연결 상태를 확인해 주세요.");
        return false;
      }
    } finally {
      R.busy = false;
      render();
    }
  }

  function connect() {
    const generation = ++R.generation;
    if (R.unsub) {
      try { R.unsub(); } catch (e) {}
      R.unsub = null;
    }
    if (ctx.getMode() === "preview") {
      R.status = "preview";
      R.preview = readLocal(PREVIEW_KEY);
      render();
      return;
    }
    const fb = ctx.getFb();
    if (!fb) {
      setLocal("offline");
      render();
      return;
    }
    try {
      const unsub = fb.onValue(
        fb.ref(fb.db, "roster"),
        (snap) => {
          if (generation !== R.generation) return;
          R.remote = snap.val() || {};
          R.status = "live";
          R.localReason = "";
          render();
        },
        (err) => {
          if (generation !== R.generation) return;
          R.unsub = null;
          setLocal(deniedError(err) ? "denied" : "offline");
          render();
        }
      );
      if (generation === R.generation) R.unsub = unsub;
    } catch (e) {
      setLocal(deniedError(e) ? "denied" : "offline");
      render();
    }
  }

  /* ---------- 렌더링 ---------- */
  function dateLabel(d) {
    if (!d) return "날짜 미지정";
    if (!validDate(d)) return d;
    return Number(d.slice(5, 7)) + "월 " + Number(d.slice(8, 10)) + "일 (" + kstWeekday(d) + ")";
  }
  function detail(e) {
    return [e.area, e.note].filter(Boolean).join(" · ");
  }
  function todayEntries() {
    const t = ctx.getToday();
    return entries(t.slice(0, 7)).filter((e) => !e.date || e.date === t);
  }
  function entryRow(e, showDate = false) {
    const sub = [showDate ? dateLabel(e.date) : "", detail(e)].filter(Boolean).join(" · ");
    return '<button type="button" class="roster-row" data-roster-id="' + esc(e.id) + '">' +
      '<span class="roster-name">' + esc(e.name) + '</span>' +
      '<span class="roster-detail">' + esc(sub || "담당 미지정") + '</span>' +
      '<span class="roster-edit" aria-hidden="true">수정</span></button>';
  }

  function render() {
    const month = R.month;
    const today = ctx.getToday();
    $("rosterMonth").value = month;
    $("rosterCurrent").classList.toggle("hidden", month === today.slice(0, 7));

    let notice = "";
    if (R.status === "preview") {
      notice = '<div class="preview-note">미리보기 모드: 명단은 이 기기에만 저장됩니다.</div>';
    } else if (R.status === "local") {
      const msg = R.localReason === "denied"
        ? "명단 공유가 아직 활성화되지 않았습니다. Firebase 데이터베이스 규칙을 업데이트해야 모든 직원과 공유됩니다. 지금은 이 기기에만 저장되며 다른 직원에게는 보이지 않습니다."
        : "명단 서버에 연결하지 못했습니다. 지금은 이 기기에만 저장되며 다른 직원에게는 보이지 않습니다.";
      notice = '<div class="preview-note">' + msg + ' <button type="button" class="linklike" data-ract="retry">공유 연결 다시 확인</button></div>';
    } else if (R.status === "loading") {
      notice = '<div class="roster-info">명단을 불러오는 중입니다…</div>';
    } else if (R.status === "live" && listFrom(R.fallback[month]).length) {
      const n = listFrom(R.fallback[month]).length;
      notice = '<div class="preview-note">이 기기에만 저장된 ' + esc(month) + ' 명단이 ' + n + '건 있습니다. 모든 직원이 보려면 공유 명단으로 옮겨 주세요.' +
        '<div class="notice-actions"><button type="button" class="btn small primary" data-ract="migrate">공유 명단으로 옮기기</button>' +
        '<button type="button" class="btn small" data-ract="discard">기기 명단 삭제</button></div></div>';
    }
    images?.setMonth(month);
    // 동일한 저장 상태 안내는 상단에서 한 번만 표시
    if (R.status === "preview" || R.status === "local") notice = "";
    $("rosterNotice").innerHTML = notice;

    const showToday = month === today.slice(0, 7);
    $("rosterToday").classList.toggle("hidden", !showToday);
    if (showToday) {
      const t = todayEntries();
      $("rosterToday").innerHTML = '<h2 class="card-title">오늘 담당 <small>' + esc(dateLabel(today)) + '</small></h2>' +
        (t.length ? '<div class="today-people">' + t.map((e) =>
          '<span class="today-person"><b>' + esc(e.name) + '</b>' + (detail(e) ? '<span>' + esc(detail(e)) + '</span>' : "") + '</span>'
        ).join("") + '</div>' : '<div class="roster-muted">오늘 등록된 담당자가 없습니다.</div>');
    }

    const list = entries(month);
    const names = [...new Set(list.map((e) => e.name))];
    $("rosterCount").textContent = "채혈자 " + names.length + "명 · " + list.length + "건";
    document.querySelectorAll("#rosterViewSwitch [data-rview]").forEach((b) => b.classList.toggle("active", b.dataset.rview === R.view));

    let html = "";
    if (!list.length) {
      html = '<div class="empty-msg">' + (R.status === "loading" ? "불러오는 중입니다…" : "이 달에 등록된 명단이 없습니다.<br>파일을 올리거나 직접 추가해 주세요.") + '</div>';
    } else if (R.view === "date") {
      const groups = new Map();
      list.forEach((e) => {
        const k = e.date || "";
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(e);
      });
      groups.forEach((items, d) => {
        html += '<div class="group roster-group' + (d === today ? " is-today" : "") + '"><div class="group-head"><span>' +
          esc(dateLabel(d)) + (d === today ? " · 오늘" : "") + '</span><span class="gcount">' + items.length + '명</span></div>' +
          '<div class="roster-card">' + items.map((e) => entryRow(e)).join("") + '</div></div>';
      });
    } else {
      names.sort((a, b) => a.localeCompare(b, "ko"));
      html = '<div class="roster-card">' + names.map((name) => {
        const items = list.filter((e) => e.name === name);
        const areas = [...new Set(items.map((e) => e.area).filter(Boolean))];
        return '<details class="staff-item"><summary><span class="roster-name">' + esc(name) + '</span>' +
          '<span class="roster-detail">' + esc(areas.join(", ") || "담당 미지정") + '</span>' +
          '<span class="staff-count">' + items.length + '건</span></summary>' +
          '<div class="staff-details">' + items.map((e) => entryRow(e, true)).join("") + '</div></details>';
      }).join("") + '</div>';
    }
    // 실시간 갱신 때 펼쳐 둔 채혈자 목록 유지
    const opened = new Set([...view.querySelectorAll(".staff-item[open] > summary .roster-name")].map((n) => n.textContent));
    $("rosterList").innerHTML = html;
    view.querySelectorAll(".staff-item").forEach((d) => {
      if (opened.has(d.querySelector("summary .roster-name").textContent)) d.open = true;
    });
    renderWardHint();
  }

  function renderWardHint() {
    const el = $("wardRosterHint");
    if (!el) return;
    const ward = ctx.getEditingWard();
    if (!ward) { el.classList.add("hidden"); return; }
    const list = todayEntries();
    if (!list.length) { el.classList.add("hidden"); el.textContent = ""; return; }
    const match = (e) => {
      const nums = String(e.area || "").match(/\d+/g) || [];
      return nums.includes(ward) && !/층/.test(e.area || "") || String(e.area || "").split(/[\s,/]+/).includes(ward + "병동");
    };
    const sorted = [...list.filter(match), ...list.filter((e) => !match(e))];
    const shown = sorted.slice(0, 8).map((e) => e.name + (e.area ? " (" + e.area + ")" : ""));
    el.textContent = "오늘 채혈자: " + shown.join(", ") + (sorted.length > 8 ? " 외 " + (sorted.length - 8) + "건" : "");
    el.classList.remove("hidden");
  }

  /* ---------- 직접 입력 ---------- */
  function openPanel(sheet, backdrop) {
    $(sheet).classList.remove("hidden");
    $(backdrop).classList.remove("hidden");
    document.body.classList.add("sheet-open");
  }
  function hidePanel(sheet, backdrop) {
    $(sheet).classList.add("hidden");
    $(backdrop).classList.add("hidden");
    document.body.classList.remove("sheet-open");
  }

  function validateEntry(e, month) {
    const c = cleanRosterEntry(e);
    if (!c.name) return "이름을 입력해 주세요.";
    for (const k of Object.keys(LIMITS)) {
      if (c[k] && c[k].length > LIMITS[k]) return LABELS[k] + "은(는) " + LIMITS[k] + "자 이내로 입력해 주세요.";
    }
    if (c.date && (!validDate(c.date) || c.date.slice(0, 7) !== month)) {
      return "날짜(" + c.date + ")가 " + month + "의 올바른 날짜가 아닙니다.";
    }
    return "";
  }

  function openEditor(id = null) {
    if (R.status === "loading") { toast("명단을 불러오는 중입니다. 잠시 후 다시 시도해 주세요."); return; }
    const month = R.month;
    const e = id ? entries(month).find((x) => x.id === id) : null;
    if (id && !e) return;
    R.editing = { id, month };
    const today = ctx.getToday();
    $("rosterSheetTitle").innerHTML = (id ? "채혈자 수정" : "채혈자 추가") + " <small>" + esc(month) + "</small>";
    $("rfName").value = e?.name || "";
    const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
    $("rfDate").min = month + "-01";
    $("rfDate").max = month + "-" + String(lastDay).padStart(2, "0");
    $("rfDate").value = e ? (e.date || "") : (R.view === "staff" ? "" : today.slice(0, 7) === month ? today : "");
    $("rfArea").value = e?.area || "";
    $("rfNote").value = e?.note || "";
    $("rfError").textContent = "";
    $("rosterDelete").textContent = id ? "삭제" : "취소";
    $("rosterDelete").className = id ? "btn danger" : "btn ghost";
    openPanel("rosterSheet", "rosterBackdrop");
  }
  function closeEditor() {
    if (R.busy) return;
    R.editing = null;
    hidePanel("rosterSheet", "rosterBackdrop");
  }
  async function saveEditor() {
    const ed = R.editing;
    if (!ed || R.busy) return;
    const entry = cleanRosterEntry({
      name: $("rfName").value, date: $("rfDate").value,
      area: $("rfArea").value, note: $("rfNote").value, updatedAt: Date.now(),
    });
    const err = validateEntry(entry, ed.month);
    if (err) { $("rfError").textContent = err; return; }
    const ok = await mutate(ed.month, { type: "put", id: ed.id || newId(), entry });
    if (ok) closeEditor();
  }
  async function deleteEditor() {
    const ed = R.editing;
    if (!ed || R.busy) return;
    if (!ed.id) { closeEditor(); return; }
    const ok = await confirmDialog("채혈자 삭제", "'" + $("rfName").value.trim() + "' 항목을 명단에서 삭제할까요?", "삭제");
    if (!ok) return;
    if (await mutate(ed.month, { type: "delete", id: ed.id })) closeEditor();
  }

  function changeMonth(month) {
    if (!validMonth(month)) { $("rosterMonth").value = R.month; return; }
    R.month = month;
    render();
  }

  /* ---------- 파일 불러오기 ---------- */
  function decodeCsv(buf) {
    const b = new Uint8Array(buf);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\uFEFF/, ""); }
    catch (e) { return new TextDecoder("euc-kr").decode(b); }
  }

  function newImport(kind, fileName) {
    const month = R.month;
    return {
      kind, fileName, month, rows: [], loading: true, error: "",
      mode: entries(month).length ? "append" : "replace",
      progress: 0, progressText: "파일을 읽는 중입니다…",
      skipped: 0, ocrText: "", worker: null, cancelled: false,
    };
  }

  function readSheet(imp, sheetName) {
    const X = imp.X;
    const ws = imp.wb.Sheets[sheetName];
    imp.sheet = sheetName;
    let rows = [];
    let merges = [];
    if (ws && ws["!ref"]) {
      const range = X.utils.decode_range(ws["!ref"]);
      range.s = { r: 0, c: 0 };
      if (range.e.r > 5000 || range.e.c > 200) throw new Error("시트가 너무 큽니다. 필요한 명단만 별도 시트로 저장해 주세요.");
      rows = X.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, blankrows: true, range });
      merges = ws["!merges"] || [];
    }
    imp.table = rows;
    imp.merges = merges;
    imp.cfg = detectLayout(rows, imp.month);
    rebuild(imp);
  }

  function rebuild(imp) {
    const res = convertTable(imp.table, imp.cfg, imp.month, imp.merges, imp.date1904);
    imp.rows = res.entries;
    imp.skipped = res.skipped;
  }

  async function importExcel(file) {
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) { toast("엑셀(.xlsx, .xls) 또는 CSV 파일을 선택해 주세요."); return; }
    if (file.size > 20 * 1024 * 1024) { toast("파일이 너무 큽니다. 20MB 이하 파일을 선택해 주세요."); return; }
    const imp = newImport("excel", file.name);
    R.imp = imp;
    openPanel("importSheet", "importBackdrop");
    renderImport();
    try {
      const [X, buf] = await Promise.all([loadScript(XLSX_URL, "XLSX"), file.arrayBuffer()]);
      if (imp.cancelled) return;
      imp.X = X;
      if (/\.csv$/i.test(file.name)) {
        imp.wb = X.read(decodeCsv(buf), { type: "string", raw: true });
      } else {
        imp.wb = X.read(new Uint8Array(buf), { type: "array", cellDates: false });
      }
      imp.date1904 = !!imp.wb.Workbook?.WBProps?.date1904;
      let chosen = imp.wb.SheetNames[0];
      for (const name of imp.wb.SheetNames) {
        const ws = imp.wb.Sheets[name];
        if (!ws || !ws["!ref"]) continue;
        const range = X.utils.decode_range(ws["!ref"]);
        range.s = { r: 0, c: 0 };
        range.e.r = Math.min(range.e.r, 39);
        range.e.c = Math.min(range.e.c, 200);
        const sample = X.utils.sheet_to_json(ws, { header: 1, defval: "", raw: true, range });
        const cfg = detectLayout(sample, imp.month);
        if (cfg.header >= 0 && (cfg.layout === "grid" || cfg.map.name >= 0)) { chosen = name; break; }
      }
      if (!chosen) throw new Error("파일에 시트가 없습니다.");
      readSheet(imp, chosen);
      imp.loading = false;
    } catch (e) {
      if (imp.cancelled) return;
      imp.loading = false;
      imp.error = "엑셀 파일을 읽지 못했습니다. " + (e?.message || "파일 형식을 확인해 주세요.");
    }
    if (R.imp === imp) renderImport();
  }

  async function prepareImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = url;
      });
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return file;
      const scale = Math.min(1, 2400 / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const c = canvas.getContext("2d");
      c.fillStyle = "#fff";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    } catch (e) {
      return file;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function stopWorker(imp) {
    if (imp.worker) {
      const w = imp.worker;
      imp.worker = null;
      try { Promise.resolve(w.terminate()).catch(() => {}); } catch (e) {}
    }
  }

  async function importPhoto(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/") && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name)) {
      toast("사진 파일을 선택해 주세요."); return;
    }
    if (file.size > 30 * 1024 * 1024) { toast("사진이 너무 큽니다. 30MB 이하 사진을 선택해 주세요."); return; }
    const imp = newImport("photo", file.name);
    R.imp = imp;
    imp.progressText = "사진 인식 준비 중입니다…";
    openPanel("importSheet", "importBackdrop");
    renderImport();
    try {
      const [T, image] = await Promise.all([loadScript(OCR_URL, "Tesseract"), prepareImage(file)]);
      if (imp.cancelled) return;
      const logger = (m) => {
        if (imp.cancelled) return;
        const recognizing = m.status === "recognizing text";
        const p = Math.max(0, Math.min(1, Number(m.progress) || 0));
        imp.progress = Math.round((recognizing ? 30 + p * 70 : p * 30));
        imp.progressText = recognizing ? "사진 속 글자를 읽는 중입니다…" : "사진 인식 준비 중입니다…";
        const bar = $("ocrProgress"), label = $("ocrProgressText");
        if (bar) bar.value = imp.progress;
        if (label) label.textContent = imp.progressText + " " + imp.progress + "%";
      };
      const worker = await T.createWorker("kor+eng", 1, { logger });
      if (imp.cancelled) { await worker.terminate(); return; }
      imp.worker = worker;
      const result = await worker.recognize(image);
      if (imp.cancelled) return;
      imp.ocrText = result?.data?.text || "";
      imp.rows = parseOcr(imp.ocrText, imp.month);
      imp.loading = false;
    } catch (e) {
      if (imp.cancelled) return;
      imp.loading = false;
      imp.error = "사진에서 글자를 읽지 못했습니다. 인터넷 연결을 확인하고 다시 시도하거나, 아래에서 직접 행을 추가해 주세요.";
    } finally {
      stopWorker(imp);
    }
    if (R.imp === imp) renderImport();
  }

  /* ---------- 불러오기 미리보기 ---------- */
  function colName(i) {
    let s = "", n = i + 1;
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function columnOptions(imp, selected, optional = true) {
    const cfg = imp.cfg;
    let width = 0;
    imp.table.slice(0, 100).forEach((r) => { width = Math.max(width, (r || []).length); });
    if (cfg.header >= 0) width = Math.max(width, (imp.table[cfg.header] || []).length);
    let html = optional ? '<option value="-1">사용 안 함</option>' : "";
    for (let c = 0; c < width; c++) {
      const h = cfg.header >= 0 ? imp.table[cfg.header]?.[c] : "";
      const first = imp.table[cfg.header + 1]?.[c];
      const sample = h !== undefined && h !== "" ? h : first;
      const label = colName(c) + "열" + (sample !== undefined && sample !== "" ? " · " + String(sample).slice(0, 24) : "");
      html += '<option value="' + c + '"' + (selected === c ? " selected" : "") + '>' + esc(label) + '</option>';
    }
    return html;
  }
  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' + (String(value) === String(selected) ? " selected" : "") + '>' + esc(label) + '</option>';
  }

  function mappingHTML(imp) {
    const cfg = imp.cfg;
    let h = '<div class="mapping">';
    if (imp.wb.SheetNames.length > 1) {
      h += '<label class="map-field wide"><span>시트</span><select id="impSheet">' +
        imp.wb.SheetNames.map((n) => option(n, n, imp.sheet)).join("") + '</select></label>';
    }
    h += '<label class="map-field"><span>파일 형식</span><select id="impLayout">' +
      option("list", "목록형 (한 줄에 한 명)", cfg.layout) +
      option("grid", "달력형 (가로로 날짜)", cfg.layout) + '</select></label>';
    h += '<label class="map-field"><span>머리글 행</span><select id="impHeader">' +
      (cfg.layout === "list" ? option(-1, "머리글 없음", cfg.header) : "") +
      imp.table.slice(0, Math.max(40, cfg.header + 1)).map((r, i) => {
        const preview = (r || []).filter((v) => String(v ?? "").trim() !== "").slice(0, 3).join(", ");
        return option(i, (i + 1) + "행" + (preview ? " · " + preview.slice(0, 30) : ""), cfg.header);
      }).join("") + '</select></label>';
    if (cfg.layout === "list") {
      ["name", "date", "area", "shift", "note"].forEach((f) => {
        const label = f === "note" ? "비고" : f === "name" ? "이름 *" : LABELS[f];
        h += '<label class="map-field"><span>' + label + '</span><select data-map="' + f + '">' + columnOptions(imp, cfg.map[f]) + '</select></label>';
      });
      h += '<label class="map-check wide"><input id="impFill" type="checkbox"' + (cfg.fillDates ? " checked" : "") + '> 빈 날짜를 바로 위 행의 날짜로 채우기</label>';
    } else {
      h += '<label class="map-field"><span>이름 열 *</span><select id="impGridName">' + columnOptions(imp, cfg.gridName, false) + '</select></label>';
      h += '<label class="map-field"><span>기본 담당 열</span><select id="impGridArea">' + columnOptions(imp, cfg.gridArea) + '</select></label>';
      h += '<label class="map-field wide"><span>날짜 칸의 내용</span><select id="impCellMode">' +
        option("auto", "자동 (근무 코드와 담당 구분)", cfg.cellMode) +
        option("area", "모두 담당 층/병동으로 저장", cfg.cellMode) +
        option("note", "모두 근무/비고로 저장", cfg.cellMode) + '</select></label>';
    }
    h += '</div>';
    return h;
  }

  function draftHTML(e, i, month) {
    const err = validateEntry(e, month);
    const valid = !e.date || validDate(e.date);
    const field = (f) => {
      if (f === "date") {
        return '<label class="draft-field"><span>날짜 (선택)</span><input class="r-input" data-draft="' + i + '" data-key="date" type="' +
          (valid ? "date" : "text") + '" value="' + esc(e.date || "") + '"' +
          (valid ? ' min="' + month + '-01" max="' + month + '-31"' : ' placeholder="YYYY-MM-DD"') + '></label>';
      }
      return '<label class="draft-field"><span>' + (f === "name" ? "이름 *" : LABELS[f]) + '</span><input class="r-input" data-draft="' + i +
        '" data-key="' + f + '" type="text" value="' + esc(e[f] || "") + '" maxlength="' + LIMITS[f] + '"></label>';
    };
    return '<div class="draft-row' + (err ? " invalid" : "") + '" data-draft-row="' + i + '">' +
      '<div class="draft-top"><span>' + (i + 1) + '번</span><button type="button" class="draft-remove" data-remove="' + i + '">삭제</button></div>' +
      '<div class="draft-grid">' + field("date") + field("name") + field("area") + field("note") + '</div>' +
      '<div class="draft-error"' + (err ? "" : " hidden") + '>' + esc(err) + '</div></div>';
  }

  function renderDrafts() {
    const imp = R.imp;
    if (!imp) return;
    const box = $("importDrafts");
    if (!box) return;
    const limit = imp.showLimit || 150;
    const visible = imp.rows.slice(0, limit);
    $("importCount").textContent = "저장할 명단 " + imp.rows.length + "건" + (imp.skipped ? " · 이름이 없는 " + imp.skipped + "행 제외" : "");
    box.innerHTML = visible.length
      ? visible.map((e, i) => draftHTML(e, i, imp.month)).join("")
      : '<div class="empty-msg">읽어 온 명단이 없습니다.<br>' + (imp.kind === "excel" ? "파일 형식과 열 연결을 확인해 주세요." : "아래에서 직접 행을 추가할 수 있습니다.") + '</div>';
    if (imp.rows.length > limit) {
      box.insertAdjacentHTML("beforeend", '<button id="impMore" type="button" class="btn block">나머지 ' + (imp.rows.length - limit) + '건 더 보기</button>');
      $("impMore").onclick = () => { imp.showLimit = limit + 150; renderDrafts(); };
    }
    $("importError").textContent = "";
    updateSaveButton();
  }

  function updateSaveButton() {
    const imp = R.imp;
    $("importSave").disabled = !imp || imp.loading || !imp.rows.length || R.busy;
    $("importSave").textContent = imp && !imp.loading && imp.rows.length ? imp.rows.length + "건 저장" : "저장";
  }

  function renderImport() {
    const imp = R.imp;
    if (!imp) return;
    const body = $("importBody");
    $("importTitle").innerHTML = (imp.kind === "photo" ? "사진 명단 확인" : imp.kind === "local" ? "기기 명단 공유하기" : "엑셀 명단 확인") +
      " <small>" + esc(imp.month) + "</small>";
    let h = '<div class="import-file">' + esc(imp.fileName) + '</div>';
    if (imp.kind === "photo") {
      h += '<div class="preview-note"><b>자동 인식(베타) — 확인 후 저장</b><br>사진 속 글자는 잘못 읽힐 수 있습니다. 이름과 날짜를 확인·수정한 뒤 저장해 주세요.</div>';
    }
    if (imp.loading) {
      h += '<div class="ocr-loading"><progress id="ocrProgress" max="100"' + (imp.kind === "photo" ? ' value="' + imp.progress + '"' : '') + '></progress>' +
        '<div id="ocrProgressText" role="status">' + esc(imp.progressText) + '</div></div>';
      body.innerHTML = h;
      updateSaveButton();
      return;
    }
    if (imp.error) h += '<div class="r-error import-load-error" role="alert">' + esc(imp.error) + '</div>';
    if (imp.kind === "excel" && imp.table) {
      h += '<h3 class="import-sub">열 연결 확인</h3>' + mappingHTML(imp);
      // 다른 달의 날짜가 대부분이면 해당 월로 전환 제안
      const counts = {};
      imp.rows.forEach((e) => { if (validDate(e.date)) { const m = e.date.slice(0, 7); counts[m] = (counts[m] || 0) + 1; } });
      const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
      if (top && top !== imp.month) {
        h += '<div class="preview-note">파일의 날짜는 주로 ' + esc(top) + '입니다. 현재 선택한 월은 ' + esc(imp.month) + '입니다. ' +
          '<button type="button" id="impSwitchMonth" class="linklike" data-month="' + esc(top) + '">' + esc(top) + ' 명단으로 바꾸기</button></div>';
      }
    }
    if (imp.kind === "photo") {
      h += '<details class="ocr-raw"><summary>인식된 원문 보기 · 수정</summary>' +
        '<textarea id="ocrRaw" rows="6" aria-label="인식된 원문">' + esc(imp.ocrText) + '</textarea>' +
        '<button id="ocrReparse" type="button" class="btn small block">원문으로 다시 만들기</button></details>';
    }
    if (imp.kind === "excel" && imp.error && !imp.table) {
      body.innerHTML = h;
      updateSaveButton();
      return;
    }
    h += '<div class="import-mode"><div class="field-label">저장 방법</div>' +
      '<label><input type="radio" name="importMode" value="replace"' + (imp.mode === "replace" ? " checked" : "") + '> 기존 명단 교체</label>' +
      '<label><input type="radio" name="importMode" value="append"' + (imp.mode === "append" ? " checked" : "") + '> 기존 명단에 추가</label>' +
      '<div class="roster-muted">현재 ' + esc(imp.month) + '에 저장된 명단: ' + entries(imp.month).length + '건</div></div>';
    h += '<h3 class="import-sub" id="importCount"></h3><div id="importError" class="r-error" role="alert"></div><div id="importDrafts"></div>' +
      '<button id="impAddRow" type="button" class="btn block imp-add">+ 행 추가</button>';
    body.innerHTML = h;
    renderDrafts();
  }

  function finishImport() {
    const imp = R.imp;
    if (imp) {
      imp.cancelled = true;
      stopWorker(imp);
    }
    R.imp = null;
    hidePanel("importSheet", "importBackdrop");
    $("importBody").innerHTML = "";
  }
  async function cancelImport() {
    if (R.busy) return;
    const imp = R.imp;
    if (imp && !imp.loading && imp.rows.length && imp.kind !== "local") {
      const ok = await confirmDialog("불러오기 취소", "저장하지 않은 내용을 닫을까요?", "닫기");
      if (!ok) return;
    }
    finishImport();
  }

  async function saveImport() {
    const imp = R.imp;
    if (!imp || imp.loading || R.busy || !imp.rows.length) return;
    const bad = [];
    imp.rows.forEach((e, i) => { const err = validateEntry(e, imp.month); if (err) bad.push({ i, err }); });
    if (bad.length) {
      imp.showLimit = Math.max(imp.showLimit || 150, bad[0].i + 1);
      renderDrafts();
      $("importError").textContent = bad.length + "개 행을 수정해 주세요. " + (bad[0].i + 1) + "번: " + bad[0].err;
      const el = document.querySelector('[data-draft-row="' + bad[0].i + '"]');
      if (el) el.scrollIntoView({ block: "center" });
      return;
    }
    if (imp.mode === "replace" && entries(imp.month).length) {
      const ok = await confirmDialog("기존 명단 교체", imp.month + "의 기존 명단 " + entries(imp.month).length + "건을 새 명단 " + imp.rows.length + "건으로 교체할까요?", "교체");
      if (!ok) return;
    }
    const items = {};
    const now = Date.now();
    imp.rows.forEach((e) => { items[newId()] = cleanRosterEntry({ ...e, updatedAt: now }); });

    if (imp.kind === "local" && R.status !== "live") {
      $("importError").textContent = "공유 명단에 연결되어 있지 않습니다. 연결을 다시 확인해 주세요.";
      return;
    }
    const ok = await mutate(imp.month, { type: imp.mode, items });
    if (!ok) { updateSaveButton(); return; }
    if (imp.kind === "local" && R.status === "live") {
      writeLocal("fallback", imp.month, {});
    }
    finishImport();
    R.month = imp.month;
    render();
  }

  /* ---------- CSV ---------- */
  function download() {
    const list = entries();
    const safe = (v) => {
      let s = String(v ?? "");
      if (/^[=+@-]/.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
      return csvCell(s);
    };
    const lines = [["날짜", "이름", "담당", "비고"].map(csvCell).join(",")];
    list.forEach((e) => lines.push([e.date || "", e.name, e.area || "", e.note || ""].map(safe).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "채혈자명단_" + R.month + ".csv";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
    toast(list.length ? "명단 CSV 파일을 내려받았습니다." : "이 달에는 명단이 없습니다.");
  }

  /* ---------- 이벤트 ---------- */
  $("rosterPrev").addEventListener("click", () => changeMonth(shiftMonth(R.month, -1)));
  $("rosterNext").addEventListener("click", () => changeMonth(shiftMonth(R.month, 1)));
  $("rosterCurrent").addEventListener("click", () => changeMonth(ctx.getToday().slice(0, 7)));
  $("rosterMonth").addEventListener("change", (e) => changeMonth(e.target.value));
  $("rosterViewSwitch").addEventListener("click", (e) => {
    const b = e.target.closest("[data-rview]");
    if (b) { R.view = b.dataset.rview; render(); }
  });
  $("rosterExcelBtn").addEventListener("click", () => $("rosterExcel").click());
  $("rosterPhotoBtn").addEventListener("click", () => $("rosterPhoto").click());
  $("rosterExcel").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; importExcel(f); });
  $("rosterPhoto").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; importPhoto(f); });
  $("rosterAdd").addEventListener("click", () => openEditor());
  $("rosterList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-roster-id]");
    if (b) openEditor(b.dataset.rosterId);
  });
  $("rosterClose").addEventListener("click", closeEditor);
  $("rosterBackdrop").addEventListener("click", closeEditor);
  $("rosterSave").addEventListener("click", saveEditor);
  $("rosterDelete").addEventListener("click", deleteEditor);
  $("rfNoDate").addEventListener("click", () => { $("rfDate").value = ""; });
  $("rosterCsv").addEventListener("click", download);
  $("rosterClear").addEventListener("click", async () => {
    const month = R.month;
    const n = entries(month).length;
    if (!n) { toast("이 달에는 삭제할 명단이 없습니다."); return; }
    const ok = await confirmDialog("이달 명단 모두 삭제", month + "의 채혈자 명단 " + n + "건을 모두 삭제할까요?\n다른 달의 명단과 병동 채혈 기록은 유지됩니다.", "모두 삭제");
    if (ok) await mutate(month, { type: "clear" });
  });

  $("rosterNotice").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ract]");
    if (!b) return;
    if (b.dataset.ract === "retry") { connect(); return; }
    if (b.dataset.ract === "migrate") {
      const imp = newImport("local", "이 기기에 저장된 명단");
      imp.loading = false;
      imp.rows = listFrom(R.fallback[R.month]).map(({ date = "", name = "", area = "", note = "" }) => ({ date, name, area, note }));
      R.imp = imp;
      openPanel("importSheet", "importBackdrop");
      renderImport();
    }
    if (b.dataset.ract === "discard") {
      const month = R.month;
      if (await confirmDialog("기기 명단 삭제", "이 기기에만 저장된 " + month + " 명단을 삭제할까요?\n공유 명단은 유지됩니다.", "삭제")) {
        writeLocal("fallback", month, {});
        render();
      }
    }
  });

  $("importClose").addEventListener("click", cancelImport);
  $("importCancel").addEventListener("click", cancelImport);
  $("importBackdrop").addEventListener("click", cancelImport);
  $("importSave").addEventListener("click", saveImport);

  $("importBody").addEventListener("input", (e) => {
    const t = e.target;
    const imp = R.imp;
    if (!imp || !t.matches("[data-draft]")) return;
    const i = Number(t.dataset.draft);
    imp.rows[i][t.dataset.key] = t.value;
    const err = validateEntry(imp.rows[i], imp.month);
    const row = t.closest(".draft-row");
    row.classList.toggle("invalid", !!err);
    const er = row.querySelector(".draft-error");
    er.textContent = err;
    er.classList.toggle("hidden", !err);
  });

  $("importBody").addEventListener("change", (e) => {
    const t = e.target, imp = R.imp;
    if (!imp) return;
    if (t.name === "importMode") { imp.mode = t.value; return; }
    if (imp.kind !== "excel" || !imp.table) return;
    try {
      if (t.id === "impSheet") {
        readSheet(imp, t.value);
      } else if (t.id === "impLayout") {
        let header = imp.cfg.header;
        if (t.value === "grid" && header < 0) header = 0;
        imp.cfg = makeConfig(t.value, header, imp.table, imp.month);
        rebuild(imp);
      } else if (t.id === "impHeader") {
        const old = imp.cfg;
        const cfg = makeConfig(old.layout, Number(t.value), imp.table, imp.month);
        if (cfg.layout === "list" && cfg.header < 0) {
          cfg.map = { date: -1, name: -1, area: -1, shift: -1, note: -1, ...autoMap([]) };
          cfg.map.name = old.map.name >= 0 ? old.map.name : 0;
        }
        imp.cfg = cfg;
        rebuild(imp);
      } else if (t.matches("[data-map]")) {
        imp.cfg.map[t.dataset.map] = Number(t.value);
        rebuild(imp);
      } else if (t.id === "impGridName") {
        imp.cfg.gridName = Number(t.value); rebuild(imp);
      } else if (t.id === "impGridArea") {
        imp.cfg.gridArea = Number(t.value); rebuild(imp);
      } else if (t.id === "impCellMode") {
        imp.cfg.cellMode = t.value; rebuild(imp);
      } else if (t.id === "impFill") {
        imp.cfg.fillDates = t.checked; rebuild(imp);
      } else return;
      renderImport();
    } catch (err) {
      toast(err?.message || "설정을 적용하지 못했습니다.");
    }
  });

  $("importBody").addEventListener("click", (e) => {
    const imp = R.imp;
    if (!imp) return;
    const rm = e.target.closest("[data-remove]");
    if (rm) {
      imp.rows.splice(Number(rm.dataset.remove), 1);
      renderDrafts();
      return;
    }
    if (e.target.closest("#impAddRow")) {
      imp.rows.push({ date: "", name: "", area: "", note: "" });
      imp.showLimit = Math.max(imp.showLimit || 150, imp.rows.length);
      renderDrafts();
      const last = document.querySelector('[data-draft-row="' + (imp.rows.length - 1) + '"]');
      if (last) last.scrollIntoView({ block: "center" });
    } else if (e.target.closest("#ocrReparse")) {
      imp.ocrText = $("ocrRaw").value;
      imp.rows = parseOcr(imp.ocrText, imp.month);
      renderDrafts();
    } else if (e.target.closest("#impSwitchMonth")) {
      const m = e.target.closest("#impSwitchMonth").dataset.month;
      imp.month = m;
      imp.mode = entries(m).length ? "append" : "replace";
      rebuild(imp);
      renderImport();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !$("confirmBox").classList.contains("hidden")) return;
    if (R.imp) cancelImport();
    else if (R.editing) closeEditor();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === PREVIEW_KEY) { R.preview = readLocal(PREVIEW_KEY); render(); }
    if (e.key === FALLBACK_KEY) { R.fallback = readLocal(FALLBACK_KEY); render(); }
  });

  const images = createRosterImage({
    ...ctx, importExcel: (file) => {
      $("rosterSecondary").open = true;
      importExcel(file);
    },
    isReady: () => R.initialized,
  });

  return {
    connect() {
      R.initialized = true;
      connect();
      images.ready();
    },
    render,
    renderWardHint,
    open() {
      if (ctx.getMode() === "firebase" && R.status === "local") connect();
      render();
      images.open();
    },
    rollover(prev, now) {
      if (prev.slice(0, 7) !== now.slice(0, 7) && R.month === prev.slice(0, 7) && !R.imp && !R.editing && !images.busy()) {
        R.month = now.slice(0, 7);
      }
      render();
    },
  };
}
