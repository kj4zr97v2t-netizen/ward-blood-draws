// Firebase Realtime Database 설정
// Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹) 의 firebaseConfig 값을 그대로 붙여 넣으세요.
// databaseURL 이 비어 있으면 앱은 "미리보기 모드"(이 기기 localStorage 저장)로 동작합니다.
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyClCbDffw4dCC1WBnIj7t9v2SuCeWqqhKI",
  authDomain: "ward-blood-draws.firebaseapp.com",
  databaseURL: "https://ward-blood-draws-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "ward-blood-draws",
  storageBucket: "ward-blood-draws.firebasestorage.app",
  messagingSenderId: "581642953530",
  appId: "1:581642953530:web:0d03b0d7a6429d65bee603",
};

// 간단한 입장 PIN. 비워 두면 잠금 화면 없이 바로 열립니다.
// 주의: 이 값은 브라우저에 전달되는 코드에 들어 있으므로 강력한 보안 수단은 아닙니다.
export const APP_PIN = "";

// 카카오 개발자 앱의 JavaScript 키. 비워 두면 휴대폰 기본 공유창 또는 복사를 사용합니다.
export const KAKAO_JS_KEY = "";
