// Firebase Realtime Database 설정
// Firebase 콘솔 > 프로젝트 설정 > 내 앱(웹) 의 firebaseConfig 값을 그대로 붙여 넣으세요.
// databaseURL 이 비어 있으면 앱은 "미리보기 모드"(이 기기 localStorage 저장)로 동작합니다.
export const FIREBASE_CONFIG = {
  apiKey: "",
  authDomain: "",
  databaseURL: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: "",
};

// 간단한 입장 PIN. 비워 두면 잠금 화면 없이 바로 열립니다.
// 주의: 이 값은 브라우저에 전달되는 코드에 들어 있으므로 강력한 보안 수단은 아닙니다.
export const APP_PIN = "";
