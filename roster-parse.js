// 월별 채혈자 명단 — 엑셀/CSV 및 사진 인식 결과 변환
const ALIASES = {
  name: ["이름", "성명", "채혈자", "채혈자명", "채혈자이름", "채혈담당자", "담당자", "직원", "직원명", "근무자", "근무자명", "사원명", "간호사", "채혈직원", "인력", "name", "staff"],
  date: ["날짜", "일자", "일", "근무일", "근무일자", "채혈일", "채혈일자", "근무날짜", "date", "day"],
  area: ["담당", "담당층", "담당병동", "병동", "층", "층수", "구역", "배치", "근무지", "담당구역", "장소", "area", "ward", "floor"],
  shift: ["근무", "구분", "근무구분", "근무시간", "시간", "시간대", "교대", "당직", "듀티", "shift", "duty"],
  note: ["비고", "메모", "특이사항", "참고", "기타", "note", "memo", "remark", "remarks"],
};

const text = (v) => v === null || v === undefined ? "" : String(v).trim();
const keyOf = (v) => text(v).toLowerCase().replace(/[\s_\-()/\[\]:.]/g, "");
const pad = (n) => String(n).padStart(2, "0");

export function validMonth(m) {
  return typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
}
export function validDate(d) {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split("-").map(Number);
  return validMonth(d.slice(0, 7)) && day >= 1 && day <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function parseDate(v, month, date1904 = false) {
  if (v === null || v === undefined || text(v) === "") return { date: "", ok: true };
  let y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7)), d = NaN;
  const fail = { date: text(v), ok: false };

  if (v instanceof Date) {
    if (isNaN(v.getTime())) return fail;
    y = v.getFullYear(); m = v.getMonth() + 1; d = v.getDate();
  } else if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 1 && v <= 31) d = v;
    else if (v >= 20000 && v < 100000) {
      const dt = new Date(Date.UTC(1899, 11, 30) + (Math.floor(v) + (date1904 ? 1462 : 0)) * 86400000);
      y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate();
    } else if (Number.isInteger(v) && v >= 19000101 && v <= 99991231) {
      const s = String(v);
      y = +s.slice(0, 4); m = +s.slice(4, 6); d = +s.slice(6, 8);
    } else return fail;
  } else {
    let s = text(v).replace(/\n/g, " ").trim();
    s = s.replace(/\s*[\[(]\s*(?:[월화수목금토일](?:요일)?|mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\s*[\])]\s*$/i, "");
    s = s.replace(/\s+(?:[월화수목금토일](?:요일)?|mon|tue|wed|thu|fri|sat|sun)\s*$/i, "");
    let a;
    if ((a = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?\.?(?:[T ]\d{1,2}:\d{2}(?::\d{2})?.*)?$/))) {
      y = +a[1]; m = +a[2]; d = +a[3];
    } else if ((a = s.match(/^(\d{4})(\d{2})(\d{2})$/))) {
      y = +a[1]; m = +a[2]; d = +a[3];
    } else if ((a = s.match(/^(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?\.?$/))) {
      m = +a[1]; d = +a[2];
    } else if ((a = s.match(/^(\d{1,2})\s*일?$/))) {
      d = +a[1];
    } else return fail;
  }
  if (![y, m, d].every(Number.isInteger)) return fail;
  const date = String(y).padStart(4, "0") + "-" + pad(m) + "-" + pad(d);
  return validDate(date, month) ? { date, ok: true } : { date, ok: false };
}

export function autoMap(row = []) {
  const map = { date: -1, name: -1, area: -1, shift: -1, note: -1 };
  const used = new Set();
  const keys = row.map((v) => typeof v === "string" ? keyOf(v) : "");
  const fields = ["name", "date", "area", "note", "shift"];
  fields.forEach((f) => {
    for (const alias of ALIASES[f]) {
      const i = keys.findIndex((k, idx) => k && !used.has(idx) && k === alias);
      if (i >= 0) { map[f] = i; used.add(i); return; }
    }
  });
  fields.forEach((f) => {
    if (map[f] >= 0) return;
    const aliases = ALIASES[f].filter((a) => a.length >= 2);
    // 담당자처럼 다른 항목의 정확한 이름인 열은 다시 쓰지 않음
    const i = keys.findIndex((k, idx) => {
      if (!k || used.has(idx) || k.length > 12) return false;
      if (fields.some((o) => o !== f && ALIASES[o].includes(k))) return false;
      return aliases.some((a) => k.includes(a));
    });
    if (i >= 0) { map[f] = i; used.add(i); }
  });
  return map;
}

function isDateCell(v, month) {
  if (v === null || v === undefined || text(v) === "") return false;
  if (typeof v === "string" && /^[가-힣]+$/.test(v.trim())) return false;
  return parseDate(v, month).ok;
}

export function detectLayout(rows, month) {
  let single = -1;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const row = rows[i] || [];
    const dateCols = row.map((v, c) => isDateCell(v, month) ? c : -1).filter((c) => c >= 0);
    const map = autoMap(row);
    if (dateCols.length >= 2 && map.date < 0) {
      const numericSet = dateCols.length;
      if (map.name >= 0 || numericSet >= 3 || (row.length && typeof row[0] === "string" && numericSet >= 2)) {
        return makeConfig("grid", i, rows, month);
      }
    }
    if (map.name >= 0) {
      const mapped = Object.values(map).filter((v) => v >= 0).length;
      const nonEmpty = row.filter((v) => text(v) !== "").length;
      if (mapped >= 2) return makeConfig("list", i, rows, month);
      if (single < 0 && nonEmpty === 1 && ALIASES.name.includes(keyOf(row[map.name]))) single = i;
    }
  }
  if (single >= 0) return makeConfig("list", single, rows, month);
  const first = rows.findIndex((r) => r && r.some((v) => text(v) !== ""));
  const start = first < 0 ? 0 : first;
  const cfg = makeConfig("list", start - 1, rows, month);
  const row = rows[start] || [];
  if (row.length > 1 && isDateCell(row[0], month)) cfg.map = { date: 0, name: 1, area: row.length > 2 ? 2 : -1, shift: -1, note: row.length > 3 ? 3 : -1 };
  else cfg.map = { date: -1, name: 0, area: row.length > 1 ? 1 : -1, shift: -1, note: row.length > 2 ? 2 : -1 };
  return cfg;
}

export function makeConfig(layout, header, rows, month) {
  const row = header >= 0 ? rows[header] || [] : [];
  const map = autoMap(row);
  const dateCols = row.map((v, c) => isDateCell(v, month) ? c : -1).filter((c) => c >= 0);
  let gridName = map.name;
  if (gridName < 0) {
    const firstDate = dateCols.length ? dateCols[0] : row.length;
    const candidates = row.map((_, c) => c).filter((c) => c < firstDate);
    gridName = candidates.find((c) => !/^(번호|순번|no|연번|#)$/i.test(keyOf(row[c]))) ?? 0;
  }
  return {
    layout, header, map, gridName,
    gridArea: map.area >= 0 && !dateCols.includes(map.area) ? map.area : -1,
    cellMode: "auto",
    fillDates: false,
  };
}

const SHIFT_RE = /^(?:D|E|N|M|OFF|O|휴무|휴|휴일|연차|연가|오전|오후|주간|야간|당직|교육|휴가|대휴|병가|반차|오전근무|오후근무|day|evening|night)$/i;
function looksArea(s) {
  return /^(?:\d{1,3}\s*(?:층|병동|호|f|F)?|\d{1,3}\s*[~∼\-/,]\s*\d{1,3}(?:\s*[~∼\-/,]\s*\d{1,3})*\s*(?:층|병동)?)$/i.test(s.trim()) || /^\d{1,3}층|^\d{1,3}병동/.test(s.trim());
}

export function convertTable(rows, cfg, month, merges = [], date1904 = false) {
  const data = rows.map((r) => [...(r || [])]);
  // 병합 셀: 머리글 아래의 병합된 값만 채움
  merges.forEach((mg) => {
    if (!mg || mg.s.r <= cfg.header) return;
    const value = data[mg.s.r]?.[mg.s.c];
    for (let r = mg.s.r; r <= Math.min(mg.e.r, data.length - 1); r++) {
      for (let c = mg.s.c; c <= mg.e.c; c++) {
        if (!data[r]) data[r] = [];
        if (text(data[r][c]) === "") data[r][c] = value ?? "";
      }
    }
  });
  const out = [];
  let skipped = 0;
  const get = (r, c) => c >= 0 ? data[r]?.[c] ?? "" : "";
  const str = (v) => v instanceof Date ? parseDate(v, month).date : text(v);
  const isTotal = (name) => /^(합계|총계|소계|인원합계|총인원|total)$/i.test(keyOf(name));

  if (cfg.layout === "grid") {
    if (cfg.header < 0) return { entries: [], skipped: 0 };
    const head = rows[cfg.header] || [];
    const cols = head.map((v, c) => ({ c, v })).filter(({ c, v }) => c !== cfg.gridName && c !== cfg.gridArea && isDateCell(v, month));
    for (let r = cfg.header + 1; r < data.length; r++) {
      const name = str(get(r, cfg.gridName));
      if (!name) {
        if ((data[r] || []).some((v, c) => c !== cfg.gridName && cols.some((x) => x.c === c) && !/^(?:[월화수목금토일](?:요일)?|mon|tue|wed|thu|fri|sat|sun)$/i.test(text(v)) && text(v))) skipped++;
        continue;
      }
      if (isTotal(name)) continue;
      const baseArea = str(get(r, cfg.gridArea));
      cols.forEach(({ c, v }) => {
        const cell = str(get(r, c));
        if (!cell || /^[-–—]$/.test(cell)) return;
        const p = parseDate(v, month, date1904);
        let area = baseArea, note = "";
        const asNote = cfg.cellMode === "note" || (cfg.cellMode === "auto" && SHIFT_RE.test(cell));
        if (asNote) note = cell;
        else area = baseArea && baseArea !== cell ? baseArea + " / " + cell : cell;
        out.push({ date: p.date, name, area, note });
      });
    }
  } else {
    let lastDate = "";
    for (let r = cfg.header + 1; r < data.length; r++) {
      if (!(data[r] || []).some((v) => text(v) !== "")) continue;
      const name = str(get(r, cfg.map.name));
      const rawDate = get(r, cfg.map.date);
      let p = cfg.map.date >= 0 ? parseDate(rawDate, month, date1904) : { date: "", ok: true };
      if (p.date) lastDate = p.date;
      else if (cfg.fillDates && cfg.map.date >= 0) p = { date: lastDate, ok: true };
      if (!name || isTotal(name)) {
        if (!isTotal(name)) skipped++;
        continue;
      }
      const note = [str(get(r, cfg.map.shift)), str(get(r, cfg.map.note))].filter(Boolean).join(" / ");
      out.push({ date: p.date, name, area: str(get(r, cfg.map.area)), note });
    }
  }
  return { entries: out, skipped };
}

const OCR_DATE = /(?:\d{4}\s*[-./]\s*\d{1,2}\s*[-./]\s*\d{1,2}|\d{4}\s*년\s*\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\s*\/\s*\d{1,2}|(?<!\d)\d{1,2}\s*일(?![가-힣]))(?:\s*\(\s*[월화수목금토일]\s*\))?/;

export function parseOcr(raw, month) {
  const out = [];
  let sectionDate = "";
  String(raw || "").split(/\r?\n/).forEach((original) => {
    let line = original.replace(/[|｜]/g, " ").replace(/\s+/g, " ").trim();
    if (!line || !/[\p{L}\p{N}]/u.test(line)) return;
    const compact = keyOf(line);
    const headerWords = ["날짜", "일자", "이름", "성명", "채혈자", "채혈자명", "담당", "담당자", "병동", "층", "담당층", "담당병동", "비고", "근무", "메모", "번호", "요일", "근무시간"];
    let restHeader = compact;
    [...headerWords].sort((a, b) => b.length - a.length).forEach((w) => { restHeader = restHeader.split(w).join(""); });
    if (!restHeader) return;
    if (/채혈자?명단|채혈근무표|근무표|채혈일정표/.test(compact) && compact.length < 30 && !OCR_DATE.test(line)) return;

    let date = sectionDate;
    let match = line.match(OCR_DATE);
    if (!match) {
      const lead = line.match(/^(?:\d{1,2}\.\d{1,2}\.?|\d{1,2}일)(?=\s|$)/);
      if (lead) match = lead;
      else {
        const plain = line.match(/^(\d{1,2})\s+(?=[가-힣])/);
        if (plain && +plain[1] >= 1 && +plain[1] <= 31) match = plain;
      }
    }
    if (match) {
      const p = parseDate(match[0].replace(/\s+/g, ""), month);
      date = p.date;
      line = (line.slice(0, match.index) + " " + line.slice(match.index + match[0].length)).trim();
    }
    line = line.replace(/^[\[(]\s*[월화수목금토일]\s*[\])]/, "").trim();
    if (!line.replace(/[\s,:;\-·]/g, "")) {
      if (match) sectionDate = date;
      return;
    }
    line = line.replace(/^[·•*\-:;,.\s]+/, "");

    // 쉼표로만 나열된 이름: 김민수, 이영희, 박지민
    if (/[,，]/.test(line)) {
      const parts = line.split(/[,，]/).map((x) => x.trim()).filter(Boolean);
      if (parts.length > 1 && parts.every((x) => /^[가-힣]{2,4}$/.test(x) && !looksArea(x) && !SHIFT_RE.test(x))) {
        parts.forEach((name) => out.push({ date, name, area: "", note: "" }));
        return;
      }
    }
    let tokens = line.split(/[\s,，;]+/).filter(Boolean);
    // 한글 한 글자씩 띄어 인식된 이름 복원
    if (tokens.length >= 3 && tokens.slice(0, 3).every((t) => /^[가-힣]$/.test(t)) && !(tokens[3] && /^[가-힣]$/.test(tokens[3]))) {
      tokens = [tokens.slice(0, 3).join(""), ...tokens.slice(3)];
    }
    // 숫자와 단위가 분리된 경우: 15 층
    const joined = [];
    tokens.forEach((t) => {
      if (/^(층|병동)$/.test(t) && joined.length && /^\d+(?:[~,\-]\d+)*$/.test(joined[joined.length - 1])) joined[joined.length - 1] += t;
      else joined.push(t);
    });
    tokens = joined;
    if (!tokens.length) return;

    let ni = tokens.findIndex((t) => /^[가-힣]{2,5}$/.test(t) && !looksArea(t) && !SHIFT_RE.test(t));
    if (ni < 0) ni = tokens.findIndex((t) => /[가-힣A-Za-z]/.test(t) && !SHIFT_RE.test(t));
    if (ni < 0) ni = 0;
    const name = tokens[ni].replace(/[:：]+$/, "").replace(/[:：]/g, "");
    const areas = [], notes = [];
    tokens.forEach((t, i) => {
      if (i === ni) return;
      if (looksArea(t)) areas.push(t);
      else if (SHIFT_RE.test(t)) notes.push(t);
      else if (!areas.length && !notes.length) areas.push(t);
      else notes.push(t);
    });
    out.push({ date, name, area: areas.join(", "), note: notes.join(" ") });
  });
  return out;
}
