// 월별 담당층 표 이미지 — 브라우저에서 압축하여 Realtime Database에 저장
const NAME_KEY = "wardBloodDraws.rosterImage.uploader";

function denied(e) {
  return /permission[_ -]?denied/i.test(String(e?.code || "") + " " + String(e?.message || ""));
}
function safeImage(v) {
  return !!(v && typeof v.data === "string" && /^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v.data));
}
function binarySize(data) {
  const i = data.indexOf(",");
  const b = data.slice(i + 1);
  return Math.floor(b.length * 3 / 4) - (b.endsWith("==") ? 2 : b.endsWith("=") ? 1 : 0);
}

export async function compressRosterImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("사진을 열지 못했습니다. JPG 또는 PNG 이미지를 선택해 주세요."));
      img.src = url;
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error("사진을 열지 못했습니다.");
    let side = Math.min(2000, Math.max(w, h));
    const canvas = document.createElement("canvas");
    for (let attempt = 0; attempt < 8; attempt++) {
      const scale = side / Math.max(w, h);
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const c = canvas.getContext("2d");
      if (!c) throw new Error("사진을 처리하지 못했습니다.");
      c.fillStyle = "#fff";
      c.fillRect(0, 0, canvas.width, canvas.height);
      c.imageSmoothingEnabled = true;
      c.imageSmoothingQuality = "high";
      c.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.8, 0.72, 0.64, 0.56]) {
        const data = canvas.toDataURL("image/jpeg", q);
        if (!data.startsWith("data:image/jpeg;base64,")) throw new Error("사진을 압축하지 못했습니다.");
        if (binarySize(data) <= 700 * 1024 && data.length < 1000000) {
          canvas.width = canvas.height = 1;
          return data;
        }
      }
      side = Math.round(side * 0.8);
    }
    throw new Error("사진 용량을 줄이지 못했습니다. 다른 이미지를 선택해 주세요.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createRosterImage(ctx) {
  const { $, esc, toast, confirmDialog } = ctx;
  const S = {
    month: null, active: false, status: "idle", reason: "",
    remote: null, unsub: null, gen: 0, draft: null, busy: false,
    rendered: null,
  };

  const section = document.createElement("div");
  section.id = "rosterImageSection";
  section.innerHTML =
    '<div id="riNotice" aria-live="polite"></div>' +
    '<div class="card">' +
      '<h2 class="card-title">파일 올리기</h2>' +
      '<button id="riUpload" type="button" class="ri-upload">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>' +
        '<b id="riUploadLabel">눌러서 파일 선택</b>' +
        '<span>근무표 사진 · 캡처 이미지, 엑셀 · CSV · JSON</span>' +
      '</button>' +
      '<input id="riFile" type="file" accept="image/*,.xlsx,.xls,.csv,.json,application/json" hidden>' +
    '</div>' +
    '<div class="card ri-current">' +
      '<div class="ri-head"><h2 class="card-title">담당층 확인 <small id="riMonth"></small></h2><span id="riMeta"></span></div>' +
      '<div id="riContent"></div>' +
      '<div id="riActions" class="ri-actions hidden">' +
        '<button id="riDelete" type="button" class="btn danger small">이미지 삭제</button>' +
        '<button id="riReplace" type="button" class="btn small">이미지 교체</button>' +
      '</div>' +
      '<input id="riReplaceFile" type="file" accept="image/*" hidden>' +
    '</div>';
  $("rosterNotice").before(section);

  const overlays = document.createElement("div");
  overlays.innerHTML =
    '<div id="riBackdrop" class="backdrop hidden"></div>' +
    '<div id="riSheet" class="sheet hidden" role="dialog" aria-modal="true" aria-labelledby="riTitle">' +
      '<div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sheet-head"><h2 id="riTitle" class="sheet-title">담당층 표 올리기</h2><button id="riClose" class="icon-btn" type="button" aria-label="닫기">✕</button></div>' +
      '<div class="sheet-body">' +
        '<div id="riProcessing" class="ocr-loading hidden">이미지를 준비하고 있습니다…</div>' +
        '<img id="riPreview" class="ri-preview hidden" alt="올릴 담당층 표 미리보기">' +
        '<div class="field"><label class="field-label" for="riName">올린 사람 (선택)</label>' +
          '<input id="riName" class="r-input" maxlength="20" autocomplete="name" placeholder="이름 (이 기기에 기억됩니다)"></div>' +
        '<div id="riError" class="r-error" role="alert"></div>' +
      '</div>' +
      '<div class="sheet-foot"><button id="riCancel" class="btn ghost" type="button">취소</button><button id="riSave" class="btn primary" type="button">저장</button></div>' +
    '</div>' +
    '<div id="riViewer" class="ri-viewer hidden" role="dialog" aria-modal="true" aria-label="담당층 표 크게 보기">' +
      '<div class="ri-view-bar"><b id="riViewTitle">담당층 표</b>' +
        '<div class="ri-view-tools">' +
          '<button id="riZoomOut" type="button" aria-label="축소">−</button>' +
          '<button id="riReset" type="button" aria-label="원래 크기">초기화</button>' +
          '<button id="riZoomIn" type="button" aria-label="확대">+</button>' +
          '<button id="riViewClose" type="button" aria-label="크게 보기 닫기">✕</button>' +
        '</div></div>' +
      '<div id="riStage" class="ri-stage"><img id="riFull" alt="담당층 표 확대 이미지" draggable="false"></div>' +
      '<div class="ri-view-help">두 손가락으로 확대하고, 끌어서 이동할 수 있어요.</div>' +
    '</div>';
  while (overlays.firstChild) $("confirmBackdrop").before(overlays.firstChild);

  function localKey(month, preview = ctx.getMode() === "preview") {
    return (preview ? "wardBloodDraws.rosterImage.preview." : "wardBloodDraws.rosterImage.fallback.") + month;
  }
  function getLocal(month = S.month) {
    if (!month) return null;
    try {
      const v = JSON.parse(localStorage.getItem(localKey(month)) || "null");
      return safeImage(v) ? v : null;
    } catch (e) { return null; }
  }
  function putLocal(month, value) {
    try {
      if (value) localStorage.setItem(localKey(month), JSON.stringify(value));
      else localStorage.removeItem(localKey(month));
      return true;
    } catch (e) {
      toast("이 기기의 저장 공간이 부족해 이미지를 저장하지 못했습니다.");
      return false;
    }
  }
  function current() {
    if (S.status === "preview" || S.status === "local") return getLocal();
    if (S.status === "live") return S.remote;
    return null;
  }

  function unsubscribe() {
    S.gen++;
    if (S.unsub) {
      try { S.unsub(); } catch (e) {}
    }
    S.unsub = null;
  }

  function connect() {
    if (!S.active || !S.month) return;
    unsubscribe();
    S.remote = null;
    if (!ctx.isReady()) { S.status = "loading"; render(); return; }
    if (ctx.getMode() === "preview") {
      S.status = "preview";
      render();
      return;
    }
    const fb = ctx.getFb();
    if (!fb) {
      S.status = "local"; S.reason = "offline"; render(); return;
    }
    const gen = S.gen;
    S.status = "loading";
    render();
    try {
      const unsub = fb.onValue(
        fb.ref(fb.db, "rosterImage/" + S.month),
        (snap) => {
          if (gen !== S.gen) return;
          const v = snap.val();
          S.remote = safeImage(v) ? v : null;
          S.status = "live";
          S.reason = "";
          render();
        },
        (err) => {
          if (gen !== S.gen) return;
          S.unsub = null;
          S.status = "local";
          S.reason = denied(err) ? "denied" : "offline";
          render();
        }
      );
      if (gen === S.gen && S.status !== "local") S.unsub = unsub;
    } catch (e) {
      S.status = "local";
      S.reason = denied(e) ? "denied" : "offline";
      render();
    }
  }

  function formatTime(ts) {
    if (!ts) return "";
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul", month: "numeric", day: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: true,
    }).format(new Date(ts));
  }

  function render() {
    if (!S.month) return;
    $("riMonth").textContent = S.month;
    let notice = "";
    if (S.status === "preview") {
      notice = '<div class="preview-note">미리보기 모드: 담당층 표는 이 기기에만 저장됩니다.</div>';
    } else if (S.status === "local") {
      const msg = S.reason === "denied"
        ? "담당층 표 공유가 아직 활성화되지 않았습니다. Firebase 데이터베이스 규칙을 업데이트하면 모든 직원과 공유됩니다. 지금은 이 기기에만 저장되며 다른 직원에게는 보이지 않습니다."
        : "담당층 표 서버에 연결하지 못했습니다. 지금은 이 기기에만 저장됩니다.";
      notice = '<div class="preview-note">' + msg + ' <button type="button" class="linklike" data-ri="retry">공유 연결 다시 확인</button></div>';
    } else if (S.status === "live" && getLocal()) {
      notice = '<div class="preview-note">이 기기에만 저장된 ' + esc(S.month) + ' 담당층 표 이미지가 있습니다.' +
        '<div class="notice-actions"><button type="button" class="btn small primary" data-ri="migrate">공유 담당층 표로 옮기기</button>' +
        '<button type="button" class="btn small" data-ri="discard">기기 이미지 삭제</button></div></div>';
    }
    if ($("riNotice").dataset.html !== notice) {
      $("riNotice").innerHTML = notice;
      $("riNotice").dataset.html = notice;
    }

    const v = current();
    const key = S.month + "|" + S.status;
    const same = S.rendered && S.rendered.key === key && S.rendered.data === (v?.data || "") &&
      S.rendered.at === (v?.uploadedAt || 0) && S.rendered.by === (v?.uploadedBy || "");
    if (!same) {
      S.rendered = { key, data: v?.data || "", at: v?.uploadedAt || 0, by: v?.uploadedBy || "" };
      $("riMeta").textContent = v ? [formatTime(v.uploadedAt), v.uploadedBy || ""].filter(Boolean).join(" · ") : "";
      if (v) {
        $("riContent").innerHTML =
          '<button id="riOpen" type="button" class="ri-open" aria-label="담당층 표 크게 보기"><img id="riImage" alt="' + esc(S.month) + ' 담당층 표"></button>' +
          '<p class="ri-help">이미지를 누르면 크게 열려서 확대해 볼 수 있어요.</p>';
        $("riImage").src = v.data;
      } else {
        $("riContent").innerHTML = '<div class="ri-empty">' +
          (S.status === "loading" || S.status === "idle" ? "담당층 표를 불러오는 중입니다…" : "이 달에 올라온 담당층 표가 없습니다.") + '</div>';
      }
    }
    $("riActions").classList.toggle("hidden", !v);
    updateDraftButtons();
  }

  function updateDraftButtons() {
    const d = S.draft;
    const ready = d && d.data && !S.busy && d.month === S.month && S.status !== "loading" && S.status !== "idle";
    $("riSave").disabled = !ready;
    $("riSave").textContent = S.busy ? "저장 중…" : ready && current() ? "교체하여 저장" : "저장";
  }

  function rememberName(name) {
    try {
      if (name) localStorage.setItem(NAME_KEY, name);
      else localStorage.removeItem(NAME_KEY);
    } catch (e) {}
  }

  function showDraft(d) {
    S.draft = d;
    $("riTitle").innerHTML = "담당층 표 올리기 <small>" + esc(d.month) + "</small>";
    let name = d.uploadedBy || "";
    if (!d.migration) {
      try { name = localStorage.getItem(NAME_KEY) || ""; } catch (e) {}
    }
    $("riName").value = name;
    $("riError").textContent = "";
    $("riPreview").classList.add("hidden");
    $("riPreview").removeAttribute("src");
    $("riProcessing").classList.toggle("hidden", !!d.data);
    if (d.data) showPreview(d.data);
    $("riBackdrop").classList.remove("hidden");
    $("riSheet").classList.remove("hidden");
    document.body.classList.add("sheet-open");
    updateDraftButtons();
  }
  function showPreview(data) {
    $("riProcessing").classList.add("hidden");
    $("riPreview").src = data;
    $("riPreview").classList.remove("hidden");
    updateDraftButtons();
  }

  async function selectImage(file) {
    if (!file) return;
    if (file.size > 40 * 1024 * 1024) { toast("사진이 너무 큽니다. 40MB 이하 이미지를 선택해 주세요."); return; }
    const d = { month: S.month, data: "", migration: false };
    showDraft(d);
    try {
      const data = await compressRosterImage(file);
      if (S.draft !== d) return;
      d.data = data;
      showPreview(data);
    } catch (e) {
      if (S.draft !== d) return;
      $("riProcessing").classList.add("hidden");
      $("riError").textContent = e?.message || "사진을 처리하지 못했습니다.";
    }
  }

  function closeDraft(force = false) {
    if (S.busy && !force) return;
    S.draft = null;
    $("riBackdrop").classList.add("hidden");
    $("riSheet").classList.add("hidden");
    $("riPreview").removeAttribute("src");
    document.body.classList.remove("sheet-open");
  }

  async function write(month, value) {
    if (S.status === "preview" || S.status === "local") {
      const ok = putLocal(month, value);
      if (ok) {
        render();
        toast(!value ? "이미지를 삭제했습니다." : S.status === "preview" ? "이 기기에 저장했습니다." : "공유 저장이 불가능해 이 기기에만 이미지를 저장했습니다.");
      }
      return ok;
    }
    if (S.status !== "live") {
      toast("담당층 표를 불러오는 중입니다. 잠시 후 다시 시도해 주세요.");
      return false;
    }
    const fb = ctx.getFb();
    try {
      const ref = fb.ref(fb.db, "rosterImage/" + month);
      if (value) await fb.set(ref, value);
      else await fb.remove(ref);
      if (S.month === month) S.remote = value;
      render();
      toast(value ? "담당층 표를 저장했습니다." : "이미지를 삭제했습니다.");
      return true;
    } catch (e) {
      if (denied(e)) {
        const ok = putLocal(month, value);
        unsubscribe();
        S.status = "local";
        S.reason = "denied";
        render();
        if (ok) toast("공유 저장 권한이 없어 이 기기에만 이미지를 저장했습니다.");
        return ok;
      }
      toast("이미지를 저장하지 못했습니다. 연결 상태를 확인해 주세요.");
      return false;
    }
  }

  async function saveDraft() {
    const d = S.draft;
    if (!d || !d.data || S.busy || d.month !== S.month) return;
    const name = $("riName").value.trim();
    if (name.length > 20) { $("riError").textContent = "이름은 20자 이내로 입력해 주세요."; return; }
    const value = { data: d.data, uploadedAt: d.migration ? d.uploadedAt : Date.now() };
    if (name) value.uploadedBy = name;
    S.busy = true;
    updateDraftButtons();
    try {
      const ok = await write(d.month, value);
      if (ok) {
        rememberName(name);
        if (d.migration && S.status === "live") putLocal(d.month, null);
        S.busy = false;
        closeDraft();
        render();
      } else {
        $("riError").textContent = "저장하지 못했습니다. 다시 시도해 주세요.";
      }
    } finally {
      S.busy = false;
      updateDraftButtons();
    }
  }

  async function removeImage() {
    const month = S.month;
    if (!current() || S.busy) return;
    if (!await confirmDialog("담당층 표 삭제", month + "의 담당층 표 이미지를 삭제할까요?", "삭제")) return;
    if (month !== S.month) return;
    S.busy = true;
    try { await write(month, null); }
    finally { S.busy = false; render(); }
  }

  /* ---------- 전체 화면 확대 ---------- */
  const V = { open: false, scale: 1, x: 0, y: 0, w: 1, h: 1, points: new Map(), lastTap: 0, tap: null };
  const stage = $("riStage"), full = $("riFull");

  function apply() {
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const w = V.w * V.scale, h = V.h * V.scale;
    if (w <= sw) V.x = (sw - w) / 2;
    else V.x = Math.min(0, Math.max(sw - w, V.x));
    if (h <= sh) V.y = (sh - h) / 2;
    else V.y = Math.min(0, Math.max(sh - h, V.y));
    full.style.width = V.w + "px";
    full.style.height = V.h + "px";
    full.style.transform = "translate(" + V.x + "px," + V.y + "px) scale(" + V.scale + ")";
  }
  function fit() {
    if (!V.open || !full.naturalWidth) return;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    const ratio = Math.min(sw / full.naturalWidth, sh / full.naturalHeight);
    V.w = full.naturalWidth * ratio;
    V.h = full.naturalHeight * ratio;
    V.scale = 1;
    apply();
  }
  function zoom(scale, px = stage.clientWidth / 2, py = stage.clientHeight / 2) {
    const next = Math.max(1, Math.min(8, scale));
    const k = next / V.scale;
    V.x = px - (px - V.x) * k;
    V.y = py - (py - V.y) * k;
    V.scale = next;
    apply();
  }
  function openViewer() {
    const v = current();
    if (!v) return;
    V.open = true;
    V.points.clear();
    V.lastTap = 0;
    $("riViewTitle").textContent = S.month + " 담당층 표";
    $("riViewer").classList.remove("hidden");
    document.body.classList.add("sheet-open");
    full.src = v.data;
    fit();
    $("riViewClose").focus({ preventScroll: true });
  }
  function closeViewer() {
    V.open = false;
    V.points.clear();
    $("riViewer").classList.add("hidden");
    full.removeAttribute("src");
    document.body.classList.remove("sheet-open");
  }
  full.addEventListener("load", fit);
  window.addEventListener("resize", fit);

  function pos(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  stage.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    const p = pos(e);
    V.points.set(e.pointerId, p);
    if (V.points.size === 1) V.tap = { x: p.x, y: p.y, time: Date.now(), moved: false };
    else V.tap = null;
  });
  stage.addEventListener("pointermove", (e) => {
    if (!V.points.has(e.pointerId)) return;
    e.preventDefault();
    const before = [...V.points.values()];
    const prev = V.points.get(e.pointerId);
    const p = pos(e);
    V.points.set(e.pointerId, p);
    if (V.points.size === 1) {
      V.x += p.x - prev.x;
      V.y += p.y - prev.y;
      if (V.tap && Math.hypot(p.x - V.tap.x, p.y - V.tap.y) > 10) V.tap.moved = true;
      apply();
    } else if (V.points.size >= 2) {
      const after = [...V.points.values()];
      const a0 = before[0], b0 = before[1], a1 = after[0], b1 = after[1];
      const d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y);
      const d1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
      const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
      const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
      if (d0 > 0) zoom(V.scale * d1 / d0, m0.x, m0.y);
      V.x += m1.x - m0.x;
      V.y += m1.y - m0.y;
      apply();
    }
  });
  function endPointer(e) {
    if (!V.points.has(e.pointerId)) return;
    V.points.delete(e.pointerId);
    if (e.type === "pointerup" && V.tap && !V.tap.moved && Date.now() - V.tap.time < 300) {
      const now = Date.now();
      if (now - V.lastTap < 320) {
        const p = pos(e);
        if (V.scale > 1.05) fit();
        else zoom(2.5, p.x, p.y);
        V.lastTap = 0;
      } else V.lastTap = now;
    }
    V.tap = null;
  }
  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    const p = pos(e);
    zoom(V.scale * Math.exp(-e.deltaY * 0.002), p.x, p.y);
  }, { passive: false });
  $("riViewer").addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });
  $("riViewer").addEventListener("gesturestart", (e) => e.preventDefault());
  $("riZoomIn").addEventListener("click", () => zoom(V.scale * 1.5));
  $("riZoomOut").addEventListener("click", () => zoom(V.scale / 1.5));
  $("riReset").addEventListener("click", fit);
  $("riViewClose").addEventListener("click", closeViewer);

  /* ---------- 이벤트 ---------- */
  function choose(file) {
    if (!file) return;
    if (/\.(xlsx|xls|csv|json)$/i.test(file.name)) {
      ctx.importExcel(file);
    } else if ((file.type || "").startsWith("image/") || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(file.name)) {
      selectImage(file);
    } else if (/\.pdf$/i.test(file.name) || file.type === "application/pdf") {
      toast("PDF는 화면을 캡처해 이미지로 올려 주세요.");
    } else {
      toast("이미지, 엑셀(.xlsx, .xls), CSV 또는 JSON 파일을 선택해 주세요.");
    }
  }
  $("riUpload").addEventListener("click", () => $("riFile").click());
  $("riReplace").addEventListener("click", () => $("riReplaceFile").click());
  ["riFile", "riReplaceFile"].forEach((id) => {
    $(id).addEventListener("change", (e) => {
      const f = e.target.files[0];
      e.target.value = "";
      choose(f);
    });
  });
  $("riContent").addEventListener("click", (e) => { if (e.target.closest("#riOpen")) openViewer(); });
  $("riDelete").addEventListener("click", removeImage);
  $("riSave").addEventListener("click", saveDraft);
  [$("riClose"), $("riCancel"), $("riBackdrop")].forEach((el) => el.addEventListener("click", () => closeDraft()));

  $("riNotice").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ri]");
    if (!b) return;
    if (b.dataset.ri === "retry") connect();
    else if (b.dataset.ri === "migrate") {
      const v = getLocal();
      if (v) showDraft({ month: S.month, data: v.data, uploadedBy: v.uploadedBy || "", uploadedAt: v.uploadedAt, migration: true });
    } else if (b.dataset.ri === "discard") {
      const month = S.month;
      if (await confirmDialog("기기 이미지 삭제", "이 기기에만 저장된 " + month + " 이미지를 삭제할까요?\n공유된 이미지는 유지됩니다.", "삭제")) {
        putLocal(month, null);
        render();
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !$("confirmBox").classList.contains("hidden")) return;
    if (V.open) closeViewer();
    else if (S.draft) closeDraft();
  });
  window.addEventListener("storage", (e) => {
    if (S.month && e.key === localKey()) render();
  });

  return {
    setMonth(month) {
      if (S.month !== month) {
        S.month = month;
        if (S.active) connect();
      }
    },
    open() {
      if (!S.active) {
        S.active = true;
        connect();
      } else if (S.status === "local" || (ctx.isReady() && S.status === "loading" && !S.unsub)) {
        connect();
      } else render();
    },
    ready() {
      if (S.active && S.status === "loading" && !S.unsub) connect();
    },
    busy: () => !!S.draft || V.open,
  };
}
