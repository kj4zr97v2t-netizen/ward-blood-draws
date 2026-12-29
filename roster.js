// 담당층 — 층별 담당자 보기, 근무표 시트 편집, 엑셀/CSV/JSON 불러오기·내보내기, 원본 사진
import { loadScript } from "./lib.js?v=20261229b";
import { createRosterImage } from "./roster-image.js?v=20261229b";
import * as M from "./roster-model.js?v=20261229b";

const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const GROUP_NAME = { g1: "1조", g2: "2조", g3: "3조" };
const MY_NAME_KEY = "wardBloodDraws.roster.myName";

function denied(e) {
  return /permission[_ -]?denied/i.test(String(e?.code || "") + " " + String(e?.message || ""));
}
function lsGet(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v && typeof v === "object" ? v : null; } catch (e) { return null; }
}
function lsSet(key, v) {
  try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); return true; } catch (e) { return false; }
}
function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function fmtDate(d, kstWeekday) { return d.slice(5).replace("-", "/") + " (" + kstWeekday(d) + ")"; }

export function createRoster(ctx) {
  const { $, esc, toast, confirmDialog, kstWeekday } = ctx;
  const R = {
    initialized: false,
    date: ctx.getToday(),
    followToday: true,
    mode: "floor", // floor | group
    panel: "view", // view | sheet | settings
    myName: (() => { try { return localStorage.getItem(MY_NAME_KEY) || ""; } catch (e) { return ""; } })(),
    status: "loading", reason: "",
    remote: {}, // month -> normalized sheet
    unsub: null, gen: 0,
    dayEdit: null, // date
    imp: null,
  };

  const view = $("viewRoster");
  view.innerHTML =
    '<div class="rs-datenav">' +
      '<button id="rsPrev" class="icon-btn" type="button" aria-label="이전 날">‹</button>' +
      '<label class="rs-datepick"><span id="rsDateLabel"></span><input id="rsDate" type="date" aria-label="날짜 선택"></label>' +
      '<button id="rsNext" class="icon-btn" type="button" aria-label="다음 날">›</button>' +
      '<button id="rsToday" class="btn small" type="button">오늘</button>' +
    '</div>' +
    '<div id="rosterNotice" aria-live="polite"></div>' +
    '<div class="segment rs-tabs" id="rsPanelSwitch" role="tablist">' +
      '<button class="seg active" type="button" data-panel="view">층별 담당자</button>' +
      '<button class="seg" type="button" data-panel="sheet">시트 편집</button>' +
      '<button class="seg" type="button" data-panel="settings">설정</button>' +
    '</div>' +
    '<div id="rsViewPanel">' +
      '<div class="rs-tools">' +
        '<div class="segment" id="rsModeSwitch">' +
          '<button class="seg active" type="button" data-mode="floor">층별</button>' +
          '<button class="seg" type="button" data-mode="group">조별</button>' +
        '</div>' +
        '<div class="rs-myname"><input id="rsMyName" type="text" maxlength="20" placeholder="내 이름" aria-label="내 이름" autocomplete="off"><button id="rsMyClear" class="icon-btn small-x hidden" type="button" aria-label="내 이름 지우기">✕</button></div>' +
      '</div>' +
      '<div id="rsMine"></div>' +
      '<div id="rsMain"></div>' +
    '</div>' +
    '<div id="rsSheetPanel" class="hidden">' +
      '<div class="roster-month">' +
        '<div class="period-nav">' +
          '<button id="rsMonthPrev" class="icon-btn" type="button" aria-label="이전 달">‹</button>' +
          '<input id="rsMonth" type="month" aria-label="근무표 월 선택">' +
          '<button id="rsMonthNext" class="icon-btn" type="button" aria-label="다음 달">›</button>' +
        '</div>' +
      '</div>' +
      '<div class="rs-sheet-actions">' +
        '<button class="btn small" type="button" data-rs="template">엑셀 양식 다운로드</button>' +
        '<button class="btn small" type="button" data-rs="import">엑셀 · CSV · JSON 불러오기</button>' +
        '<button class="btn small" type="button" data-rs="exportXlsx">엑셀로 내보내기</button>' +
        '<button class="btn small" type="button" data-rs="exportCsv">CSV 내보내기</button>' +
      '</div>' +
      '<input id="rsImportFile" type="file" accept=".xlsx,.xls,.csv,.json,application/json" hidden>' +
      '<p class="roster-help">칸을 눌러 이름을 바로 고칠 수 있어요. 날짜를 누르면 하루 단위로 편집합니다. 근무표 사진은 아래 <b>원본 근무표 사진</b>에 보관되고, 사진 속 이름은 자동으로 정확히 읽기 어려워 엑셀 양식이나 직접 입력으로 시트에 옮겨 주세요.</p>' +
      '<datalist id="rsNames"></datalist>' +
      '<div id="rsGrid" class="rs-grid-wrap"></div>' +
      '<div class="action-row roster-bottom"><button class="btn danger" type="button" data-rs="clearMonth">이달 시트 비우기</button></div>' +
    '</div>' +
    '<div id="rsSettingsPanel" class="hidden"><div id="rsSettings"></div></div>' +
    '<details id="rsOriginal" class="roster-secondary rs-original"><summary>원본 근무표 사진 <small id="rsOriginalMonth"></small></summary>' +
      '<div class="roster-secondary-body"><div id="rosterNoticeAnchor"></div></div>' +
    '</details>';

  const host = document.createElement("div");
  host.innerHTML =
    '<div id="rsDayBackdrop" class="backdrop hidden"></div>' +
    '<div id="rsDaySheet" class="sheet hidden" role="dialog" aria-modal="true" aria-labelledby="rsDayTitle">' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="rsDayTitle" class="sheet-title">하루 편집</h2><button id="rsDayClose" class="icon-btn" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body" id="rsDayBody"></div>' +
      '<div class="sheet-foot"><button id="rsDayPrevBtn" class="btn ghost" type="button">이전 날 복사</button><button id="rsDayDone" class="btn primary" type="button">완료</button></div>' +
    '</div>' +
    '<div id="rsImpBackdrop" class="backdrop hidden"></div>' +
    '<div id="rsImpSheet" class="sheet import-sheet hidden" role="dialog" aria-modal="true" aria-labelledby="rsImpTitle">' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="rsImpTitle" class="sheet-title">근무표 불러오기</h2><button id="rsImpClose" class="icon-btn" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body" id="rsImpBody"></div>' +
      '<div class="sheet-foot"><button id="rsImpCancel" class="btn ghost" type="button">취소</button><button id="rsImpSave" class="btn primary" type="button">저장 (이 달 교체)</button></div>' +
    '</div>';
  while (host.firstChild) $("confirmBackdrop").before(host.firstChild);

  /* ---------------- 저장소 ---------------- */
  const localPrefix = () => (ctx.getMode() === "preview" ? "wardBloodDraws.rosterSheet.preview." : "wardBloodDraws.rosterSheet.fallback.");
  const isLocal = () => ctx.getMode() === "preview" || R.status === "local" || R.status === "loading";
  function getLocal(month) {
    const v = lsGet(localPrefix() + month);
    return v ? M.normalizeSheet(v) : null;
  }
  function localMonths() {
    const out = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(localPrefix())) out.push(k.slice(localPrefix().length));
      }
    } catch (e) {}
    return out.filter(M.validMonth);
  }
  function getSheet(month) {
    if (!M.validMonth(month)) return M.normalizeSheet(null);
    if (isLocal()) return getLocal(month) || M.normalizeSheet(null);
    return R.remote[month] || M.normalizeSheet(null);
  }
  function sheetForDate(date) { return getSheet(M.sheetMonthOf(date)); }
  const currentMonth = () => M.sheetMonthOf(R.date);

  function unsubscribe() {
    R.gen++;
    if (R.unsub) { try { R.unsub(); } catch (e) {} }
    R.unsub = null;
  }
  function connect() {
    unsubscribe();
    if (ctx.getMode() === "preview") { R.status = "preview"; renderAll(); return; }
    const fb = ctx.getFb();
    if (!fb) { R.status = "local"; R.reason = "offline"; renderAll(); return; }
    const gen = R.gen;
    R.status = "loading";
    try {
      const unsub = fb.onValue(
        fb.ref(fb.db, "rosterSheet"),
        (snap) => {
          if (gen !== R.gen) return;
          const v = snap.val() || {};
          const next = {};
          Object.entries(v).forEach(([m, s]) => { if (M.validMonth(m)) next[m] = M.normalizeSheet(s); });
          R.remote = next;
          R.status = "live"; R.reason = "";
          renderAll();
        },
        (err) => {
          if (gen !== R.gen) return;
          R.unsub = null;
          R.status = "local"; R.reason = denied(err) ? "denied" : "offline";
          renderAll();
        }
      );
      if (gen === R.gen && R.status !== "local") R.unsub = unsub;
    } catch (e) {
      R.status = "local"; R.reason = denied(e) ? "denied" : "offline";
    }
    renderAll();
  }

  // 한 달 시트 저장. mutate(sheet) 가 시트를 수정한다.
  async function saveSheet(month, mutate, { slots = false } = {}) {
    const base = getSheet(month);
    const sheet = { days: JSON.parse(JSON.stringify(base.days)), slots: base.slots ? { ...base.slots } : null, fallback: base.fallback, updatedAt: base.updatedAt };
    mutate(sheet);
    if (isLocal()) {
      const empty = !Object.keys(sheet.days).length && !sheet.slots && sheet.fallback !== false;
      const ok = lsSet(localPrefix() + month, empty ? null : M.toFirebase(sheet));
      if (!ok) { toast("이 기기에 저장하지 못했습니다."); return false; }
      renderAll();
      return true;
    }
    const fb = ctx.getFb();
    try {
      const data = M.toFirebase(sheet, { includeSlots: true });
      if (!sheet.slots) delete data.slots;
      const hasContent = data.days || data.slots || data.fallback === false;
      if (!hasContent) await fb.remove(fb.ref(fb.db, "rosterSheet/" + month));
      else await fb.set(fb.ref(fb.db, "rosterSheet/" + month), data);
      return true;
    } catch (e) {
      console.error("rosterSheet write error", e);
      toast(denied(e) ? "저장 권한이 없어 공유 저장소에 저장하지 못했습니다." : "저장에 실패했습니다. 연결 상태를 확인해 주세요.");
      return false;
    }
  }

  async function setCell(date, slot, value) {
    const month = M.sheetMonthOf(date);
    const name = M.cleanName(value);
    const cur = (getSheet(month).days[date] || {})[slot] || "";
    if (cur === name) return true;
    return saveSheet(month, (s) => {
      const day = { ...(s.days[date] || {}) };
      if (name) day[slot] = name; else delete day[slot];
      if (Object.keys(day).length) s.days[date] = day; else delete s.days[date];
    });
  }

  /* ---------------- 렌더링 ---------------- */
  function renderNotice() {
    let notice = "";
    if (R.status === "preview") notice = '<div class="preview-note">미리보기 모드: 근무표 시트는 이 기기에만 저장됩니다.</div>';
    else if (R.status === "local") {
      const msg = R.reason === "denied"
        ? "근무표 시트 공유가 아직 활성화되지 않았습니다. Firebase 데이터베이스 규칙을 업데이트하면 모든 직원과 공유됩니다. 지금은 이 기기에만 저장되며 다른 직원에게는 보이지 않습니다."
        : "근무표 시트 서버에 연결하지 못했습니다. 지금은 이 기기에만 저장됩니다.";
      notice = '<div class="preview-note">' + msg + ' <button type="button" class="linklike" data-rs="retry">공유 연결 다시 확인</button></div>';
    } else if (R.status === "live") {
      const locals = localMonths().filter((m) => lsGet("wardBloodDraws.rosterSheet.fallback." + m));
      if (locals.length) {
        notice = '<div class="preview-note">이 기기에만 저장된 근무표 시트가 있습니다 (' + esc(locals.join(", ")) + ').' +
          '<div class="notice-actions"><button type="button" class="btn small primary" data-rs="migrate">공유 시트로 옮기기</button>' +
          '<button type="button" class="btn small" data-rs="discard">기기 시트 삭제</button></div></div>';
      }
    }
    if ($("rosterNotice").dataset.html !== notice) { $("rosterNotice").innerHTML = notice; $("rosterNotice").dataset.html = notice; }
  }

  function badge(g) { return '<span class="rs-badge ' + g + '">' + GROUP_NAME[g] + '</span>'; }

  function renderDateNav() {
    $("rsDateLabel").textContent = R.date + " (" + kstWeekday(R.date) + ")" + (R.date === ctx.getToday() ? " · 오늘" : "");
    if ($("rsDate").value !== R.date) $("rsDate").value = R.date;
  }

  function renderView() {
    const date = R.date;
    const sheet = sheetForDate(date);
    const sunday = M.weekdayIdx(date) === 0;
    const day = sheet.days[date] || {};
    const hasDay = Object.keys(day).length > 0;
    const mine = R.myName.trim();
    $("rsMyName").value = document.activeElement === $("rsMyName") ? $("rsMyName").value : mine;
    $("rsMyClear").classList.toggle("hidden", !mine);
    document.querySelectorAll("#rsModeSwitch .seg").forEach((b) => b.classList.toggle("active", b.dataset.mode === R.mode));

    let html = "";
    if (sunday) {
      html = '<div class="card rs-empty">일요일은 근무표에 없습니다. 다른 날짜를 선택해 주세요.</div>';
    } else if (!hasDay) {
      html = '<div class="card rs-empty">' + esc(fmtDate(date, kstWeekday)) + ' 근무표가 아직 없습니다.<br><button type="button" class="btn small" data-rs="gotoSheet">시트 편집에서 입력하기</button></div>';
    } else if (R.mode === "floor") {
      html = floorHTML(sheet, date, mine);
    } else {
      html = groupHTML(sheet, date, mine);
    }
    if ($("rsMain").dataset.html !== html) { $("rsMain").innerHTML = html; $("rsMain").dataset.html = html; }

    let mineHtml = "";
    if (mine && !sunday) {
      mineHtml = mineHTML(mine);
    }
    if ($("rsMine").dataset.html !== mineHtml) { $("rsMine").innerHTML = mineHtml; $("rsMine").dataset.html = mineHtml; }
  }

  function floorRows(sheet, date) {
    const ta = M.targetAssignments(sheet, date);
    const slots = M.slotsOf(sheet);
    const assigned = new Set();
    M.SLOT_KEYS.forEach((k) => M.parseTargets(slots[k]).forEach((t) => assigned.add(t)));
    const targets = [...M.WARDS, ...M.EXTRA_TARGETS];
    const rows = targets.map((w) => ({ w, list: ta[w] || [], mapped: assigned.has(w) }));
    rows.sort((a, b) => {
      const fa = Number(M.floorOf(a.w)), fb = Number(M.floorOf(b.w));
      if (fa !== fb) return fb - fa;
      const order = (x) => (x.w === "분만실" ? 99 : Number(x.w.slice(M.floorOf(x.w).length)));
      return order(a) - order(b);
    });
    return rows;
  }

  function nameHTML(list, mine) {
    if (!list.length) return '<span class="rs-none">미지정</span>';
    return list.map((x) => '<span class="rs-person' + (mine && M.nameMatches(x.name, mine) ? " mine" : "") + '">' + esc(x.name) + "</span>").join('<span class="rs-sep">·</span>');
  }

  function floorHTML(sheet, date, mine) {
    const rows = floorRows(sheet, date);
    let lastFloor = "";
    const body = rows.map((r) => {
      const f = M.floorOf(r.w);
      const floorCell = f !== lastFloor ? '<div class="rs-floor">' + f + '층</div>' : '<div class="rs-floor"></div>';
      lastFloor = f;
      const hit = mine && r.list.some((x) => M.nameMatches(x.name, mine));
      const groups = [...new Set(r.list.map((x) => x.group))];
      return '<div class="rs-frow' + (hit ? " hit" : "") + (f !== rows[0] && floorCell.includes("층") ? " newfloor" : "") + '">' + floorCell +
        '<div class="rs-ward">' + (r.w === "분만실" ? "분만실" : esc(r.w)) + '</div>' +
        '<div class="rs-who">' + (r.mapped ? nameHTML(r.list, mine) : '<span class="rs-none">미지정</span>') + '</div>' +
        '<div class="rs-grp">' + groups.map(badge).join("") + '</div></div>';
    }).join("");
    return '<div class="card rs-floor-card"><div class="rs-fhead"><span>층</span><span>병동</span><span>담당자</span><span>조</span></div>' + body + '</div>' +
      (sheet.fallback === false ? "" : '<p class="roster-help">오른쪽 칸이 비어 있는 날은 같은 줄 왼쪽 사람이 오른쪽 칸의 층까지 담당하는 것으로 표시합니다. (설정에서 변경 가능)</p>');
  }

  function groupHTML(sheet, date, mine) {
    const a = M.dayAssignments(sheet, date);
    const cells = sheet.days[date] || {};
    return M.GROUPS.map((g) => {
      const rows = M.ROWS.map((r) => ["L", "R"].map((s) => {
        const k = g + r + s;
        const x = a[k];
        const label = M.targetsLabel(x.targets.join(","));
        if (!label && !cells[k]) return "";
        const hit = mine && M.nameMatches(x.name, mine);
        const carried = x.via && x.via !== k;
        return '<div class="rs-grow' + (hit ? " hit" : "") + '"><div class="rs-slot">' + r[1] + (s === "L" ? " 왼쪽" : " 오른쪽") + '</div>' +
          '<div class="rs-slotfloors">' + esc(label || "—") + '</div>' +
          '<div class="rs-who">' + (x.name ? '<span class="rs-person' + (hit ? " mine" : "") + '">' + esc(x.name) + "</span>" + (carried ? '<small class="rs-carried">왼쪽과 동일</small>' : "") : '<span class="rs-none">미지정</span>') + '</div></div>';
      }).join("")).join("");
      return '<div class="card rs-group-card"><div class="rs-ghead">' + badge(g) + '</div>' + rows + '</div>';
    }).join("");
  }

  function mineHTML(mine) {
    const month = currentMonth();
    const sheet = getSheet(month);
    const dates = M.sheetDates(month);
    const today = sheet.days[R.date] ? floorRows(sheet, R.date).filter((r) => r.list.some((x) => M.nameMatches(x.name, mine))) : [];
    const days = dates.filter((d) => {
      const cells = sheet.days[d];
      if (!cells) return false;
      const a = M.dayAssignments(sheet, d);
      return M.SLOT_KEYS.some((k) => M.nameMatches(a[k].name, mine) || M.nameMatches(cells[k], mine));
    });
    const todayTxt = today.length ? today.map((r) => (r.w === "분만실" ? "분만실" : r.w)).join(", ") : "없음";
    const daysTxt = days.length ? days.map((d) => '<button type="button" class="rs-daychip' + (d === R.date ? " active" : "") + '" data-goto="' + d + '">' + Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) + "(" + kstWeekday(d) + ")</button>").join("") : "없음";
    return '<div class="card rs-mine"><div><b>' + esc(mine) + '</b> · ' + esc(fmtDate(R.date, kstWeekday)) + ' 담당: ' + esc(todayTxt) + '</div>' +
      '<div class="rs-minedays"><span>' + esc(month) + ' 근무일 (' + days.length + '일)</span><div class="rs-chips">' + daysTxt + '</div></div></div>';
  }

  function renderNames() {
    const names = M.allNames(getSheet(currentMonth()));
    $("rsNames").innerHTML = names.map((n) => '<option value="' + esc(n) + '"></option>').join("");
  }

  function renderSheet() {
    const month = currentMonth();
    if ($("rsMonth").value !== month) $("rsMonth").value = month;
    $("rsOriginalMonth").textContent = month;
    const sheet = getSheet(month);
    const dates = M.sheetDates(month);
    const today = ctx.getToday();
    const head1 = '<tr><th rowspan="2" class="rs-sticky">날짜</th>' + M.GROUPS.map((g) => '<th colspan="6" class="rs-gh ' + g + '">' + GROUP_NAME[g] + "</th>").join("") + "</tr>";
    const head2 = "<tr>" + M.SLOT_KEYS.map((k) => '<th class="' + k.slice(0, 2) + '">' + k.slice(3, 4) + k.slice(4) + "</th>").join("") + "</tr>";
    const body = dates.map((d) => {
      const cells = sheet.days[d] || {};
      const sat = M.weekdayIdx(d) === 6;
      return '<tr class="' + (d === today ? "today " : "") + (sat ? "sat " : "") + (d === R.date ? "sel" : "") + '" data-date="' + d + '">' +
        '<th class="rs-sticky"><button type="button" class="rs-datebtn" data-day="' + d + '">' + Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) + '<small>' + WD[M.weekdayIdx(d)] + "</small></button></th>" +
        M.SLOT_KEYS.map((k) => '<td class="' + k.slice(0, 2) + '"><input class="rs-cell" data-date="' + d + '" data-slot="' + k + '" value="' + esc(cells[k] || "") + '" maxlength="20" list="rsNames" autocomplete="off" aria-label="' + d + " " + M.slotLabel(k) + '"></td>').join("") +
        "</tr>";
    }).join("");
    const wrap = $("rsGrid");
    // 입력 중이면 다시 그리지 않음
    if (wrap.contains(document.activeElement) && document.activeElement.classList.contains("rs-cell")) { renderNames(); return; }
    wrap.innerHTML = '<table class="rs-grid"><thead>' + head1 + head2 + "</thead><tbody>" + body + "</tbody></table>";
    renderNames();
  }

  function renderSettings() {
    const month = currentMonth();
    const sheet = getSheet(month);
    const slots = M.slotsOf(sheet);
    const rows = M.GROUPS.map((g) => '<tr class="rs-gh-row"><th colspan="3">' + badge(g) + "</th></tr>" + M.ROWS.map((r) => ["L", "R"].map((s) => {
      const k = g + r + s;
      return '<tr><td class="rs-slotname">' + r[1] + (s === "L" ? " 왼쪽" : " 오른쪽") + '</td>' +
        '<td><input class="rs-slotinput" data-slot="' + k + '" value="' + esc(slots[k] || "") + '" placeholder="예: 161,162" aria-label="' + M.slotLabel(k) + ' 담당 병동"></td>' +
        '<td class="rs-slotlabel">' + esc(M.targetsLabel(slots[k]) || "—") + "</td></tr>";
    }).join("")).join("")).join("");
    const assigned = new Set();
    M.SLOT_KEYS.forEach((k) => M.parseTargets(slots[k]).forEach((t) => assigned.add(t)));
    const unmapped = [...M.WARDS, ...M.EXTRA_TARGETS].filter((w) => !assigned.has(w));
    const html = '<div class="card"><h2 class="card-title">조별 담당 병동 <small>' + esc(month) + '</small></h2>' +
      '<p class="roster-help">근무표 오른쪽 범례에 따라 각 칸(조-순번-왼쪽/오른쪽)이 맡는 병동을 쉼표로 입력합니다. "16층(1,2)"처럼 적어도 됩니다. 이 달 근무표에만 적용됩니다.</p>' +
      '<table class="rs-slots"><tbody>' + rows + '</tbody></table>' +
      '<p class="roster-help">어느 칸에도 없는 병동: ' + (unmapped.length ? esc(unmapped.join(", ")) + " (층별 보기에서 미지정)" : "없음") + '</p>' +
      '<label class="rs-check"><input id="rsFallback" type="checkbox"' + (sheet.fallback === false ? "" : " checked") + '> 오른쪽 칸이 비어 있으면 왼쪽 사람이 오른쪽 칸 병동까지 담당</label>' +
      '<div class="action-row"><button class="btn" type="button" data-rs="resetSlots">기본 범례로 되돌리기</button><button class="btn primary" type="button" data-rs="saveSlots">설정 저장</button></div></div>';
    const box = $("rsSettings");
    if (box.contains(document.activeElement)) return;
    if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
  }

  function renderPanels() {
    document.querySelectorAll("#rsPanelSwitch .seg").forEach((b) => b.classList.toggle("active", b.dataset.panel === R.panel));
    $("rsViewPanel").classList.toggle("hidden", R.panel !== "view");
    $("rsSheetPanel").classList.toggle("hidden", R.panel !== "sheet");
    $("rsSettingsPanel").classList.toggle("hidden", R.panel !== "settings");
  }

  function renderAll() {
    renderDateNav();
    renderNotice();
    renderPanels();
    renderView();
    if (R.panel === "sheet") renderSheet();
    if (R.panel === "settings") renderSettings();
    if (R.dayEdit) renderDayEditor(false);
    ctx.onRosterChange?.();
  }

  /* ---------------- 하루 편집 ---------------- */
  function openDayEditor(date) {
    R.dayEdit = date;
    renderDayEditor(true);
    $("rsDayBackdrop").classList.remove("hidden");
    $("rsDaySheet").classList.remove("hidden");
    document.body.classList.add("sheet-open");
  }
  function closeDayEditor() {
    R.dayEdit = null;
    $("rsDayBackdrop").classList.add("hidden");
    $("rsDaySheet").classList.add("hidden");
    document.body.classList.remove("sheet-open");
    renderSheet();
  }
  function renderDayEditor(force) {
    const date = R.dayEdit;
    if (!date) return;
    const body = $("rsDayBody");
    if (!force && body.contains(document.activeElement)) return;
    const sheet = sheetForDate(date);
    const cells = sheet.days[date] || {};
    const slots = M.slotsOf(sheet);
    $("rsDayTitle").innerHTML = esc(date) + " <small>" + kstWeekday(date) + "요일</small>";
    body.innerHTML = M.GROUPS.map((g) => '<div class="rs-daygroup"><div class="rs-ghead">' + badge(g) + "</div>" +
      M.ROWS.map((r) => '<div class="rs-dayrow">' + ["L", "R"].map((s) => {
        const k = g + r + s;
        return '<label class="rs-daycell"><span>' + r[1] + (s === "L" ? " 왼쪽" : " 오른쪽") + ' <small>' + esc(M.targetsLabel(slots[k]) || "담당 없음") + '</small></span>' +
          '<input class="rs-cell" data-date="' + date + '" data-slot="' + k + '" value="' + esc(cells[k] || "") + '" maxlength="20" list="rsNames" autocomplete="off"></label>';
      }).join("") + "</div>").join("") + "</div>").join("") +
      '<div class="action-row"><button type="button" class="btn danger small" id="rsDayClear">이 날 비우기</button></div>';
    renderNames();
  }
  function prevSheetDate(date) {
    let d = M.addDays(date, -1);
    for (let i = 0; i < 3 && M.weekdayIdx(d) === 0; i++) d = M.addDays(d, -1);
    return d;
  }

  /* ---------------- 엑셀 ---------------- */
  async function xlsx() { return loadScript(XLSX_URL, "XLSX"); }
  const HEADER = ["날짜", "요일", ...M.SLOT_KEYS.map(M.slotLabel)];

  function sheetRows(month, sheet, { blank = false } = {}) {
    const rows = [HEADER];
    M.sheetDates(month).forEach((d) => {
      const cells = blank ? {} : (sheet.days[d] || {});
      rows.push([d, WD[M.weekdayIdx(d)], ...M.SLOT_KEYS.map((k) => cells[k] || "")]);
    });
    return rows;
  }
  function slotRows(sheet) {
    const slots = M.slotsOf(sheet || {});
    const rows = [["칸", "담당 병동", "층 표기"]];
    M.SLOT_KEYS.forEach((k) => rows.push([M.slotLabel(k), slots[k] || "", M.targetsLabel(slots[k])]));
    rows.push([]);
    rows.push(["오른쪽 칸이 비어 있으면 왼쪽 사람이 담당", sheet && sheet.fallback === false ? "아니오" : "예"]);
    return rows;
  }
  async function downloadWorkbook(month, blank) {
    const X = await xlsx();
    const sheet = getSheet(month);
    const wb = X.utils.book_new();
    const ws = X.utils.aoa_to_sheet(sheetRows(month, sheet, { blank }));
    ws["!cols"] = [{ wch: 12 }, { wch: 5 }, ...M.SLOT_KEYS.map(() => ({ wch: 9 }))];
    X.utils.book_append_sheet(wb, ws, "근무표");
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(slotRows(blank ? null : sheet)), "담당층설정");
    X.writeFile(wb, (blank ? "근무표_양식_" : "근무표_") + month + ".xlsx");
  }
  function downloadCsv(month) {
    const rows = sheetRows(month, getSheet(month));
    const csv = "\ufeff" + rows.map((r) => r.map(ctx.csvCell).join(",")).join("\r\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "근무표_" + month + ".csv");
  }

  function excelDate(v, X) {
    if (v instanceof Date) return new Date(v.getTime() + 12 * 3600 * 1000).toISOString().slice(0, 10);
    if (typeof v === "number" && X?.SSF) {
      const p = X.SSF.parse_date_code(v);
      if (p) return p.y + "-" + String(p.m).padStart(2, "0") + "-" + String(p.d).padStart(2, "0");
    }
    const s = String(v ?? "").trim();
    let m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s);
    if (m) return m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0");
    return "";
  }
  function headerSlot(h) {
    const t = String(h ?? "").replace(/\s+/g, "");
    let m = /^([123])조-?([123])-?(L|R|왼쪽|오른쪽|좌|우)$/i.exec(t);
    if (!m) m = /^g([123])r([123])([LR])$/i.exec(t);
    if (!m) return "";
    const s = /^(L|왼쪽|좌)$/i.test(m[3]) ? "L" : "R";
    return "g" + m[1] + "r" + m[2] + s;
  }

  function parseWorkbookRows(sheets, X) {
    // sheets: [{name, rows}]
    const main = sheets.find((s) => s.rows.some((r) => r.some((c) => String(c ?? "").trim() === "날짜"))) || sheets[0];
    const hi = main.rows.findIndex((r) => r.some((c) => String(c ?? "").trim() === "날짜"));
    if (hi < 0) throw new Error("'날짜' 열이 있는 근무표 양식을 찾지 못했습니다. 엑셀 양식을 내려받아 사용해 주세요.");
    const header = main.rows[hi];
    const dateCol = header.findIndex((c) => String(c ?? "").trim() === "날짜");
    const cols = {};
    header.forEach((h, i) => { const k = headerSlot(h); if (k) cols[i] = k; });
    if (!Object.keys(cols).length) throw new Error("조 칸 머리글(예: 1조-1L)을 찾지 못했습니다. 엑셀 양식을 내려받아 사용해 주세요.");
    const days = {};
    const skipped = [];
    main.rows.slice(hi + 1).forEach((r) => {
      const d = excelDate(r[dateCol], X);
      if (!d || !M.validDate(d)) return;
      const cells = {};
      Object.entries(cols).forEach(([i, k]) => { const n = M.cleanName(r[Number(i)]); if (n) cells[k] = n; });
      if (Object.keys(cells).length) days[d] = cells;
    });
    let slots = null, fallback = true;
    const ss = sheets.find((s) => /설정|담당/.test(s.name));
    if (ss) {
      const tmp = {};
      ss.rows.forEach((r) => {
        const k = headerSlot(r[0]);
        if (k) { tmp[k] = M.legendToTargets(String(r[1] ?? "")); return; }
        if (/오른쪽 칸이 비어/.test(String(r[0] ?? "")) && /아니오|아니요|N/i.test(String(r[1] ?? ""))) fallback = false;
      });
      if (Object.keys(tmp).length) { slots = { ...M.DEFAULT_SLOTS }; M.SLOT_KEYS.forEach((k) => { if (k in tmp) slots[k] = tmp[k]; }); }
    }
    const dates = Object.keys(days).sort();
    let month = currentMonth();
    if (dates.length) {
      const counts = {};
      dates.forEach((d) => { const m = M.sheetMonthOf(d); counts[m] = (counts[m] || 0) + 1; });
      month = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    }
    return { month, days, slots, fallback, skipped };
  }

  function parseJson(text) {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object") throw new Error("JSON 형식이 올바르지 않습니다.");
    const sheet = M.normalizeSheet(v);
    const month = M.validMonth(v.month) ? v.month : currentMonth();
    return { month, days: sheet.days, slots: sheet.slots, fallback: sheet.fallback, skipped: [] };
  }

  async function importFile(file) {
    if (!file) return;
    try {
      let parsed;
      if (/\.json$/i.test(file.name) || file.type === "application/json") {
        parsed = parseJson(await file.text());
      } else if (/\.csv$/i.test(file.name)) {
        const X = await xlsx();
        const text = (await file.text()).replace(/^\ufeff/, "");
        const wb = X.read(text, { type: "string", raw: true });
        parsed = parseWorkbookRows([{ name: "근무표", rows: X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }) }], X);
      } else if (/\.(xlsx|xls)$/i.test(file.name)) {
        const X = await xlsx();
        const wb = X.read(await file.arrayBuffer(), { type: "array", cellDates: true });
        parsed = parseWorkbookRows(wb.SheetNames.map((n) => ({ name: n, rows: X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" }) })), X);
      } else {
        toast("엑셀(.xlsx, .xls), CSV 또는 JSON 파일을 선택해 주세요.");
        return;
      }
      openImportPreview(parsed, file.name);
    } catch (e) {
      console.error("roster import error", e);
      toast(e?.message && /[가-힣]/.test(e.message) ? e.message : "파일을 읽지 못했습니다.");
    }
  }

  function openImportPreview(p, fileName) {
    R.imp = p;
    const dates = M.sheetDates(p.month);
    const filled = Object.values(p.days).reduce((n, c) => n + Object.keys(c).length, 0);
    const outside = Object.keys(p.days).filter((d) => !dates.includes(d));
    const existing = Object.keys(getSheet(p.month).days).length;
    const preview = { days: p.days, slots: p.slots, fallback: p.fallback };
    const rows = dates.map((d) => {
      const c = p.days[d] || {};
      return "<tr><th>" + Number(d.slice(5, 7)) + "/" + Number(d.slice(8)) + " " + WD[M.weekdayIdx(d)] + "</th>" + M.SLOT_KEYS.map((k) => "<td>" + esc(c[k] || "") + "</td>").join("") + "</tr>";
    }).join("");
    $("rsImpBody").innerHTML =
      '<div class="field"><label class="field-label" for="rsImpMonth">저장할 근무표 월</label><input id="rsImpMonth" class="r-input" type="month" value="' + esc(p.month) + '"></div>' +
      '<p class="roster-muted">' + esc(fileName) + " · 입력된 칸 " + filled + "개 · 날짜 " + Object.keys(p.days).length + "일" + (p.slots ? " · 담당층 설정 포함" : "") + "</p>" +
      (existing ? '<p class="preview-note">이 달에 이미 저장된 시트(' + existing + '일)가 있습니다. 저장하면 이 달 시트가 파일 내용으로 교체됩니다.</p>' : "") +
      (outside.length ? '<p class="preview-note">이 달 근무표 범위 밖의 날짜: ' + esc(outside.join(", ")) + "</p>" : "") +
      '<div class="rs-grid-wrap"><table class="rs-grid preview"><thead><tr><th>날짜</th>' + M.SLOT_KEYS.map((k) => "<th>" + M.slotLabel(k) + "</th>").join("") + "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
      '<p class="roster-help">내용을 확인한 뒤 저장하세요. 저장 후에도 시트 편집에서 고칠 수 있습니다.</p>';
    void preview;
    $("rsImpBackdrop").classList.remove("hidden");
    $("rsImpSheet").classList.remove("hidden");
    document.body.classList.add("sheet-open");
  }
  function closeImport() {
    R.imp = null;
    $("rsImpBackdrop").classList.add("hidden");
    $("rsImpSheet").classList.add("hidden");
    document.body.classList.remove("sheet-open");
  }
  async function saveImport() {
    if (!R.imp) return;
    const m = $("rsImpMonth").value;
    const month = M.validMonth(m) ? m : R.imp.month;
    const p = R.imp;
    const ok = await saveSheet(month, (s) => {
      s.days = JSON.parse(JSON.stringify(p.days));
      if (p.slots) s.slots = { ...p.slots };
      s.fallback = p.fallback !== false;
    });
    if (ok) {
      closeImport();
      R.panel = "sheet";
      const dates = M.sheetDates(month);
      if (!dates.includes(R.date)) { R.date = dates.find((d) => d >= month + "-01") || dates[0]; R.followToday = false; }
      images.setMonth(month);
      renderAll();
      toast(month + " 근무표 시트를 저장했습니다.");
    }
  }

  /* ---------------- 병동 화면 연동 ---------------- */
  function assigneeText(ward, date = ctx.getToday()) {
    if (M.weekdayIdx(date) === 0) return "";
    const sheet = sheetForDate(date);
    if (!sheet.days[date]) return "";
    const list = M.wardAssignee(sheet, date, ward);
    return list.map((x) => x.name).join("·");
  }
  function renderWardHint() {
    const el = $("wardRosterHint");
    const ward = ctx.getEditingWard?.();
    if (!el || !ward) return;
    const date = ctx.getToday();
    const sheet = sheetForDate(date);
    let text = "";
    if (M.weekdayIdx(date) !== 0 && sheet.days[date]) {
      const list = M.wardAssignee(sheet, date, ward);
      const slots = M.slotsOf(sheet);
      const mapped = M.SLOT_KEYS.some((k) => M.parseTargets(slots[k]).includes(ward));
      if (list.length) text = "오늘 담당자: " + list.map((x) => x.name + " (" + GROUP_NAME[x.group] + ")").join(", ");
      else text = mapped ? "오늘 담당자: 미지정" : "오늘 담당자: 미지정 (근무표 담당층 설정에 없는 병동)";
    }
    el.textContent = text;
    el.classList.toggle("hidden", !text);
  }

  /* ---------------- 이벤트 ---------------- */
  function setDate(d) {
    if (!M.validDate(d)) return;
    R.date = d;
    R.followToday = d === ctx.getToday();
    images.setMonth(currentMonth());
    renderAll();
  }
  function stepDay(n) {
    let d = M.addDays(R.date, n);
    if (M.weekdayIdx(d) === 0) d = M.addDays(d, n);
    setDate(d);
  }

  $("rsPrev").addEventListener("click", () => stepDay(-1));
  $("rsNext").addEventListener("click", () => stepDay(1));
  $("rsToday").addEventListener("click", () => setDate(ctx.getToday()));
  $("rsDate").addEventListener("change", (e) => setDate(e.target.value));
  $("rsPanelSwitch").addEventListener("click", (e) => {
    const b = e.target.closest(".seg"); if (!b) return;
    R.panel = b.dataset.panel; renderAll();
  });
  $("rsModeSwitch").addEventListener("click", (e) => {
    const b = e.target.closest(".seg"); if (!b) return;
    R.mode = b.dataset.mode; renderView();
  });
  $("rsMyName").addEventListener("input", (e) => {
    R.myName = e.target.value.trim();
    try { localStorage.setItem(MY_NAME_KEY, R.myName); } catch (err) {}
    renderView();
  });
  $("rsMyClear").addEventListener("click", () => {
    R.myName = ""; $("rsMyName").value = "";
    try { localStorage.removeItem(MY_NAME_KEY); } catch (err) {}
    renderView();
  });
  $("rsMine").addEventListener("click", (e) => {
    const b = e.target.closest("[data-goto]"); if (b) setDate(b.dataset.goto);
  });
  $("rsMonthPrev").addEventListener("click", () => setMonth(M.shiftMonth(currentMonth(), -1)));
  $("rsMonthNext").addEventListener("click", () => setMonth(M.shiftMonth(currentMonth(), 1)));
  $("rsMonth").addEventListener("change", (e) => { if (M.validMonth(e.target.value)) setMonth(e.target.value); });
  function setMonth(month) {
    const dates = M.sheetDates(month);
    const today = ctx.getToday();
    setDate(dates.includes(today) ? today : (dates.find((d) => d >= month + "-01") || dates[0]));
  }

  view.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-rs]");
    if (!b) return;
    const op = b.dataset.rs;
    const month = currentMonth();
    if (op === "retry") connect();
    else if (op === "gotoSheet") { R.panel = "sheet"; renderAll(); }
    else if (op === "template") { try { await downloadWorkbook(month, true); } catch (err) { toast("엑셀 양식을 만들지 못했습니다."); } }
    else if (op === "exportXlsx") { try { await downloadWorkbook(month, false); } catch (err) { toast("엑셀 파일을 만들지 못했습니다."); } }
    else if (op === "exportCsv") downloadCsv(month);
    else if (op === "import") $("rsImportFile").click();
    else if (op === "clearMonth") {
      const ok = await confirmDialog("이달 시트 비우기", month + " 근무표 시트의 이름을 모두 지울까요? 담당층 설정은 유지됩니다.", "비우기");
      if (ok && await saveSheet(month, (s) => { s.days = {}; })) toast("이달 시트를 비웠습니다.");
    } else if (op === "migrate") {
      const months = localMonths();
      let done = 0;
      for (const m of months) {
        const local = lsGet("wardBloodDraws.rosterSheet.fallback." + m);
        if (!local) continue;
        const norm = M.normalizeSheet(local);
        const fb = ctx.getFb();
        try {
          const data = M.toFirebase(norm);
          if (!norm.slots) delete data.slots;
          await fb.set(fb.ref(fb.db, "rosterSheet/" + m), data);
          lsSet("wardBloodDraws.rosterSheet.fallback." + m, null);
          done++;
        } catch (err) { toast("옮기지 못했습니다. 공유 연결을 확인해 주세요."); break; }
      }
      if (done) toast(done + "개월 시트를 공유 시트로 옮겼습니다.");
      renderAll();
    } else if (op === "discard") {
      const ok = await confirmDialog("기기 시트 삭제", "이 기기에만 저장된 근무표 시트를 삭제할까요?", "삭제");
      if (!ok) return;
      localMonths().forEach((m) => lsSet("wardBloodDraws.rosterSheet.fallback." + m, null));
      renderAll();
    } else if (op === "saveSlots") {
      const next = {};
      let bad = "";
      document.querySelectorAll("#rsSettings .rs-slotinput").forEach((inp) => {
        const raw = inp.value.trim();
        const norm = raw ? M.legendToTargets(raw) : "";
        if (raw && !norm) bad = raw;
        next[inp.dataset.slot] = norm;
      });
      if (bad) { toast("'" + bad + "' 에서 병동을 찾지 못했습니다. 예: 161,162 또는 16층(1,2)"); return; }
      const fbOn = $("rsFallback").checked;
      $("rsSettings").dataset.html = "";
      if (await saveSheet(month, (s) => { s.slots = next; s.fallback = fbOn; })) toast("담당층 설정을 저장했습니다.");
      renderAll();
    } else if (op === "resetSlots") {
      const ok = await confirmDialog("기본 범례로 되돌리기", month + " 담당층 설정을 기본 범례(12월 근무표 기준)로 되돌릴까요?", "되돌리기");
      if (!ok) return;
      $("rsSettings").dataset.html = "";
      if (await saveSheet(month, (s) => { s.slots = null; s.fallback = true; })) toast("기본 범례로 되돌렸습니다.");
      renderAll();
    }
  });
  $("rsImportFile").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; importFile(f); });

  async function commitCell(inp) {
    const ok = await setCell(inp.dataset.date, inp.dataset.slot, inp.value);
    if (ok) inp.classList.remove("dirty");
  }
  ["rsGrid", "rsDayBody"].forEach((id) => {
    const el = $(id);
    el.addEventListener("change", (e) => { if (e.target.classList.contains("rs-cell")) commitCell(e.target); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.classList.contains("rs-cell")) { e.preventDefault(); e.target.blur(); } });
  });
  $("rsGrid").addEventListener("click", (e) => {
    const b = e.target.closest("[data-day]");
    if (b) { R.date = b.dataset.day; R.followToday = R.date === ctx.getToday(); openDayEditor(b.dataset.day); renderDateNav(); }
  });
  $("rsDayClose").addEventListener("click", closeDayEditor);
  $("rsDayDone").addEventListener("click", closeDayEditor);
  $("rsDayBackdrop").addEventListener("click", closeDayEditor);
  $("rsDayPrevBtn").addEventListener("click", async () => {
    const date = R.dayEdit; if (!date) return;
    const prev = prevSheetDate(date);
    const src = sheetForDate(prev).days[prev];
    if (!src || !Object.keys(src).length) { toast(prev + " 근무표가 비어 있습니다."); return; }
    const ok = await confirmDialog("이전 날 복사", prev + " 근무표를 " + date + "에 복사할까요? 이 날의 기존 이름은 바뀝니다.", "복사");
    if (!ok) return;
    const month = M.sheetMonthOf(date);
    if (await saveSheet(month, (s) => { s.days[date] = { ...src }; })) { renderDayEditor(true); toast("복사했습니다."); }
  });
  $("rsDayBody").addEventListener("click", async (e) => {
    if (e.target.id !== "rsDayClear") return;
    const date = R.dayEdit; if (!date) return;
    const ok = await confirmDialog("이 날 비우기", date + " 근무표의 이름을 모두 지울까요?", "비우기");
    if (!ok) return;
    if (await saveSheet(M.sheetMonthOf(date), (s) => { delete s.days[date]; })) { renderDayEditor(true); toast("비웠습니다."); }
  });
  $("rsImpClose").addEventListener("click", closeImport);
  $("rsImpCancel").addEventListener("click", closeImport);
  $("rsImpBackdrop").addEventListener("click", closeImport);
  $("rsImpSave").addEventListener("click", saveImport);

  const images = createRosterImage({
    ...ctx,
    importExcel: (file) => importFile(file),
    isReady: () => R.initialized,
  });
  // 원본 사진 영역은 접어 둔 '원본 근무표 사진' 안에 배치
  const anchor = $("rosterNoticeAnchor");
  const imgSection = $("rosterImageSection");
  if (anchor && imgSection) anchor.parentElement.appendChild(imgSection);

  return {
    connect() {
      R.initialized = true;
      connect();
      images.ready();
    },
    render: renderAll,
    renderWardHint,
    assigneeText,
    open() {
      if (ctx.getMode() === "firebase" && R.status === "local") connect();
      images.setMonth(currentMonth());
      renderAll();
      images.open();
    },
    rollover(prev, now) {
      if (R.followToday) R.date = now;
      images.setMonth(currentMonth());
      renderAll();
    },
  };
}
