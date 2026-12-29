// 외부 라이브러리는 필요할 때만 불러옵니다.
const scripts = new Map();
export function loadScript(src, globalName) {
  if (window[globalName]) return Promise.resolve(window[globalName]);
  if (scripts.has(src)) return scripts.get(src);
  const p = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    const timer = setTimeout(() => fail(), 30000);
    function fail() {
      clearTimeout(timer);
      s.remove();
      scripts.delete(src);
      reject(new Error("라이브러리를 불러오지 못했습니다."));
    }
    s.onload = () => {
      clearTimeout(timer);
      if (window[globalName]) resolve(window[globalName]);
      else fail();
    };
    s.onerror = fail;
    document.head.appendChild(s);
  });
  scripts.set(src, p);
  return p;
}

export const SITE_URL = "https://kj4zr97v2t-netizen.github.io/ward-blood-draws/";
