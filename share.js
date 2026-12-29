// 현재 채혈 현황 공유 — 카카오 JS SDK(선택) / Web Share / 복사
import { loadScript, SITE_URL } from "./lib.js";
import * as config from "./firebase-config.js";
const KAKAO_JS_KEY = config.KAKAO_JS_KEY || "";

const KAKAO_SDK = "https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js";

export function createShare(ctx) {
  const { $, toast } = ctx;
  const key = typeof KAKAO_JS_KEY === "string" ? KAKAO_JS_KEY.trim() : "";
  let busy = false;

  async function loadKakao() {
    const K = await loadScript(KAKAO_SDK, "Kakao");
    if (!K.isInitialized()) K.init(key);
    return K;
  }

  function buildText() {
    ctx.checkDateRollover();
    const date = ctx.getToday();
    const wards = [...ctx.WARDS].sort((a, b) => Number(a) - Number(b));
    const st = ctx.dayStats(date);
    const time = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).format(new Date());
    const pick = (fn) => wards.filter((w) => fn(ctx.getRecord(date, w)));
    const lines = [
      `[병동 채혈 현황] ${date} (${ctx.kstWeekday(date)}) ${time}`,
      `완료 ${st.done}/${wards.length} · 채혈 ${st.count}건 · 수행률 ${Math.round(st.rate)}%`,
    ];
    const empty = pick((r) => r.status === "none");
    const progress = pick((r) => r.status === "progress");
    const other = pick((r) => r.status === "other");
    const help = pick((r) => r.tag === "Help");
    const last = pick((r) => r.tag === "last");
    if (empty.length) lines.push("미입력: " + empty.join(", "));
    if (progress.length) lines.push("진행: " + progress.join(", "));
    if (other.length) lines.push("기타: " + other.join(", "));
    if (help.length) lines.push("Help: " + help.join(", "));
    if (last.length) lines.push("마지막: " + last.join(", "));
    return lines.join("\n");
  }

  function legacyCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  function showManual(text) {
    $("shareText").value = text;
    $("shareBackdrop").classList.remove("hidden");
    $("shareSheet").classList.remove("hidden");
    document.body.classList.add("sheet-open");
  }
  function closeManual() {
    $("shareBackdrop").classList.add("hidden");
    $("shareSheet").classList.add("hidden");
    document.body.classList.remove("sheet-open");
  }

  async function copy(text) {
    let ok = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) ok = legacyCopy(text);
    if (ok) toast("복사됐어요. 카톡방에 붙여 넣으세요");
    else {
      showManual(text);
      toast("아래 내용을 길게 눌러 복사한 뒤 카톡방에 붙여 넣으세요.");
    }
  }

  async function share() {
    if (busy) return;
    busy = true;
    const summary = buildText();
    const text = summary + "\n" + SITE_URL;
    try {
      if (key) {
        try {
          const K = await loadKakao();
          const link = { mobileWebUrl: SITE_URL, webUrl: SITE_URL };
          const all = summary.split("\n");
          let description = all.slice(1).join("\n");
          if (description.length > 200) description = description.slice(0, 199) + "…";
          K.Share.sendDefault({
            objectType: "feed",
            content: {
              title: all[0],
              description,
              imageUrl: SITE_URL + "og-image.png",
              imageWidth: 1200,
              imageHeight: 630,
              link,
            },
            buttons: [{ title: "채혈 현황 보기", link }],
          });
          return;
        } catch (e) {
          // 카카오 공유를 사용할 수 없으면 기본 공유로 전환
        }
      }
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: "병동 채혈 현황", text });
          return;
        } catch (e) {
          if (e && e.name === "AbortError") return;
        }
      }
      await copy(text);
    } finally {
      busy = false;
    }
  }

  $("shareBtn").addEventListener("click", share);
  $("shareClose").addEventListener("click", closeManual);
  $("shareBackdrop").addEventListener("click", closeManual);
  $("shareCopy").addEventListener("click", () => copy($("shareText").value));
  if (key) loadKakao().catch(() => {});
}
