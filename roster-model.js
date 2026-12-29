// 담당층 근무표 시트 — 데이터 모델, 조 칸(slot) → 병동 매핑, 층별 담당자 계산
export const WARDS = ["211", "191", "182", "181", "172", "171", "162", "161", "152", "151", "142", "141", "132", "131", "122", "121", "112", "111", "102", "101", "92", "91", "82", "81", "80", "71"];
export const GROUPS = ["g1", "g2", "g3"];
export const ROWS = ["r1", "r2", "r3"];
export const SIDES = ["L", "R"];
export const SLOT_KEYS = GROUPS.flatMap((g) => ROWS.flatMap((r) => SIDES.map((s) => g + r + s)));
export const EXTRA_TARGETS = ["분만실"];

// 12월 근무표 오른쪽 범례 기준 기본 매핑
export const DEFAULT_SLOTS = {
  g1r1L: "211,191,181", g1r1R: "182",
  g1r2L: "161,162", g1r2R: "171,172",
  g1r3L: "151,152", g1r3R: "",
  g2r1L: "141", g2r1R: "142",
  g2r2L: "132", g2r2R: "",
  g2r3L: "131", g2r3R: "",
  g3r1L: "121,122", g3r1R: "111,112",
  g3r2L: "101,102", g3r2R: "91,분만실",
  g3r3L: "71", g3r3R: "80,81,82",
};

export function slotLabel(key) {
  const m = /^g(\d)(r\d)([LR])$/.exec(key);
  return m ? m[1] + "조-" + m[2][1] + m[3] : key;
}
export function slotParts(key) {
  return { g: key.slice(0, 2), r: key.slice(2, 4), s: key.slice(4) };
}

export function validMonth(m) { return typeof m === "string" && /^\d{4}-\d{2}$/.test(m); }
export function validDate(d) {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, day));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === day;
}
export function addDays(d, n) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}
export function weekdayIdx(d) { // 0=일 … 6=토
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day)).getUTCDay();
}
export function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

// 근무표 한 달 = 그 달 1일이 있는 주(월~토)부터 말일이 있는 주(월~토)까지, 일요일 제외
// 한 주(월~토)는 그 주의 수요일이 속한 달의 근무표에 들어간다. 일요일은 근무표에 없음.
function weekWednesday(d) {
  const w = weekdayIdx(d); // 0=일
  if (w === 0) return null;
  return addDays(d, 3 - w);
}
export function sheetDates(month) {
  const [y, m] = month.split("-").map(Number);
  let d = addDays(month + "-01", -7);
  const stop = new Date(Date.UTC(y, m, 7)).toISOString().slice(0, 10);
  const out = [];
  while (d <= stop) {
    const wed = weekWednesday(d);
    if (wed && wed.slice(0, 7) === month) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}
// 날짜가 속한 근무표 월 (앞뒤 달로 넘어가는 날짜 포함). 일요일은 자기 달.
export function sheetMonthOf(date) {
  const wed = weekWednesday(date);
  return (wed || date).slice(0, 7);
}

export function cleanName(v) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/\s+/g, " ").trim().slice(0, 20);
}

export function parseTargets(str) {
  if (typeof str !== "string") return [];
  return str.split(/[,，\s]+/).map((x) => x.trim()).filter((x) => WARDS.includes(x) || EXTRA_TARGETS.includes(x));
}
export function normalizeTargets(str) {
  return [...new Set(parseTargets(str))].join(",");
}

// 사람이 읽을 수 있는 층 표기 → 병동 목록 (예: "16층(1,2)" → 161,162, "8층(0,1,2)" → 80,81,82, "21(1)" → 211)
export function legendToTargets(text) {
  const t = String(text || "").replace(/\s+/g, "");
  if (!t) return "";
  const out = [];
  // "16층(1,2)" 같은 표기를 먼저 병동 번호로 바꾼 뒤 쉼표로 나눈다
  const flat = t.replace(/(\d{1,2})(?:층)?\(([^)]*)\)/g, (_, f, inner) =>
    inner.split(/[,，]/).filter(Boolean).map((p) => (p === "분만실" ? "분만실" : String(Number(f)) + p)).join(","));
  flat.split(/[,，]/).forEach((x) => {
    const v = x.trim();
    if (WARDS.includes(v) || EXTRA_TARGETS.includes(v)) out.push(v);
  });
  return [...new Set(out)].join(",");
}

export function targetsLabel(str) {
  const list = parseTargets(str);
  if (!list.length) return "";
  const byFloor = new Map();
  const extras = [];
  list.forEach((w) => {
    if (!WARDS.includes(w)) { extras.push(w); return; }
    const f = w.length === 3 ? w.slice(0, 2) : w.slice(0, 1);
    if (!byFloor.has(f)) byFloor.set(f, []);
    byFloor.get(f).push(w.slice(f.length));
  });
  const parts = [...byFloor.entries()].map(([f, us]) => f + "층(" + us.join(",") + ")");
  return parts.concat(extras).join(", ");
}

export function floorOf(w) {
  if (w === "분만실") return "9";
  return w.length === 3 ? w.slice(0, 2) : w.slice(0, 1);
}

// Firebase/저장 값 → 정규화된 시트 { days: {date: {slot: name}}, slots: {slot: "a,b"}, fallback: bool, updatedAt }
export function normalizeSheet(v) {
  const out = { days: {}, slots: null, fallback: true, updatedAt: 0 };
  if (!v || typeof v !== "object") return out;
  if (v.days && typeof v.days === "object") {
    Object.entries(v.days).forEach(([date, day]) => {
      if (!validDate(date) || !day || typeof day !== "object") return;
      const cells = {};
      SLOT_KEYS.forEach((k) => {
        const { g, r, s } = slotParts(k);
        const name = cleanName(day?.[g]?.[r]?.[s]);
        if (name) cells[k] = name;
      });
      if (Object.keys(cells).length) out.days[date] = cells;
    });
  }
  if (v.slots && typeof v.slots === "object") {
    const slots = {};
    let any = false;
    SLOT_KEYS.forEach((k) => {
      const { g, r, s } = slotParts(k);
      const raw = v.slots?.[g]?.[r]?.[s];
      slots[k] = typeof raw === "string" ? normalizeTargets(raw) : "";
      if (typeof raw === "string") any = true;
    });
    if (any) out.slots = slots;
  }
  if (v.fallback === false) out.fallback = false;
  if (typeof v.updatedAt === "number") out.updatedAt = v.updatedAt;
  return out;
}

export function slotsOf(sheet) {
  return sheet && sheet.slots ? { ...DEFAULT_SLOTS, ...sheet.slots } : { ...DEFAULT_SLOTS };
}

// 저장용 Firebase 형태 (빈 값은 넣지 않음)
export function toFirebase(sheet, { includeSlots = true } = {}) {
  const out = { updatedAt: Date.now() };
  const days = {};
  Object.entries(sheet.days || {}).forEach(([date, cells]) => {
    const day = {};
    SLOT_KEYS.forEach((k) => {
      const name = cleanName(cells[k]);
      if (!name) return;
      const { g, r, s } = slotParts(k);
      day[g] = day[g] || {};
      day[g][r] = day[g][r] || {};
      day[g][r][s] = name;
    });
    if (Object.keys(day).length) days[date] = day;
  });
  if (Object.keys(days).length) out.days = days;
  if (includeSlots && sheet.slots) {
    const slots = {};
    SLOT_KEYS.forEach((k) => {
      const { g, r, s } = slotParts(k);
      slots[g] = slots[g] || {};
      slots[g][r] = slots[g][r] || {};
      slots[g][r][s] = normalizeTargets(sheet.slots[k] || "");
    });
    out.slots = slots;
  }
  if (sheet.fallback === false) out.fallback = false;
  return out;
}

// 하루의 칸별 담당자: 오른쪽 칸이 비어 있으면(설정 시) 왼쪽 사람이 오른쪽 칸 병동까지 담당
export function dayAssignments(sheet, date) {
  const cells = (sheet && sheet.days && sheet.days[date]) || {};
  const slots = slotsOf(sheet);
  const fallback = !(sheet && sheet.fallback === false);
  const res = {}; // slot -> { name, via, targets: [] }
  GROUPS.forEach((g) => ROWS.forEach((r) => {
    const L = g + r + "L", R = g + r + "R";
    const ln = cells[L] || "", rn = cells[R] || "";
    res[L] = { name: ln, via: ln ? L : "", targets: parseTargets(slots[L]) };
    if (rn) res[R] = { name: rn, via: R, targets: parseTargets(slots[R]) };
    else if (ln && fallback) res[R] = { name: ln, via: L, targets: parseTargets(slots[R]) };
    else res[R] = { name: "", via: "", targets: parseTargets(slots[R]) };
  }));
  return res;
}

// 병동/분만실 → [{ name, group, slot }]
export function targetAssignments(sheet, date) {
  const a = dayAssignments(sheet, date);
  const map = {};
  SLOT_KEYS.forEach((k) => {
    a[k].targets.forEach((t) => {
      map[t] = map[t] || [];
      if (a[k].name && !map[t].some((x) => x.name === a[k].name)) map[t].push({ name: a[k].name, group: k.slice(0, 2), slot: k });
    });
  });
  return map;
}

export function wardAssignee(sheet, date, ward) {
  const list = targetAssignments(sheet, date)[ward] || [];
  return list;
}

export function allNames(sheet) {
  const set = new Set();
  Object.values((sheet && sheet.days) || {}).forEach((cells) => Object.values(cells).forEach((n) => n && set.add(n)));
  return [...set].sort((a, b) => a.localeCompare(b, "ko"));
}

export function nameMatches(cellName, query) {
  if (!cellName || !query) return false;
  const c = cellName.replace(/\s+/g, "");
  const q = query.replace(/\s+/g, "");
  return c === q || c.includes(q);
}
