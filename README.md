# 병동 채혈 현황

휴대폰에서 여러 명이 함께 쓰는 병동 채혈 현황판입니다.
GitHub Pages: https://kj4zr97v2t-netizen.github.io/ward-blood-draws/

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 |
| `styles.css` | 모바일 우선 스타일 (병동 카드 2열 고정) |
| `app.js` | 동작 로직 (병동 입력, 통계, CSV, 자정 초기화, Firebase 연동) |
| `firebase-config.js` | Firebase 설정값과 입장 PIN |
| `.nojekyll` | GitHub Pages가 파일을 그대로 제공하도록 함 |

## 동작 방식

- **미리보기 모드**: `firebase-config.js`의 `databaseURL`이 비어 있으면 이 모드로 실행됩니다. 데이터는 그 휴대폰의 브라우저(localStorage)에만 저장되고, 화면 확인용 예시 데이터가 들어 있습니다. 상단 표시는 `미리보기 모드`입니다.
- **실시간 모드**: `databaseURL`을 넣으면 Firebase Realtime Database의 `daily/{YYYY-MM-DD}/{병동번호}` 경로를 `onValue`로 구독합니다. 한 휴대폰에서 저장하면 다른 휴대폰에도 곧바로 반영되고, 상단 표시는 `실시간 연결됨`입니다.
- **매일 자정(한국 시간) 초기화**: 기록은 한국 시간 날짜(`YYYY-MM-DD`)별로 저장됩니다. 00:00이 지나면 병동 화면은 자동으로 26개 병동 모두 `미입력`인 새 날짜로 바뀌고, 이전 날짜 기록은 그대로 남아 월간·연간 통계에 합산됩니다. 별도의 예약 작업(서버 스케줄러)은 필요 없습니다.
- **통계**: 기록 일수 = 한 병동이라도 입력된 날의 수, 일평균 채혈 = 총 채혈 건수 ÷ 기록 일수, 평균 수행률 = 기록된 날들의 (완료 병동 수 ÷ 26) 평균.
- **CSV 다운로드**: 선택한 월 또는 연도의 병동별 기록과 일별 요약을 UTF-8(BOM 포함) CSV로 내려받아 Excel에서 한글이 깨지지 않습니다.

## Firebase 실시간 동기화 연결 방법

1. [Firebase 콘솔](https://console.firebase.google.com/)에서 **프로젝트 추가** (Google 애널리틱스는 꺼도 됩니다).
2. 왼쪽 메뉴 **빌드 > Realtime Database > 데이터베이스 만들기**
   - 위치: `asia-southeast1`(싱가포르) 또는 `us-central1`
   - 보안 규칙: **잠금 모드**로 시작
3. **규칙** 탭에 아래 규칙을 붙여 넣고 **게시**:

```json
{
  "rules": {
    "daily": {
      ".read": true,
      ".write": true,
      "$date": {
        ".validate": "$date.matches(/^\\d{4}-\\d{2}-\\d{2}$/)",
        "$ward": {
          ".validate": "!newData.exists() || newData.hasChildren(['status', 'count'])",
          "status": { ".validate": "newData.isString() && newData.val().matches(/^(none|progress|done|other)$/)" },
          "count": { ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 999" },
          "barcode": { ".validate": "newData.isString() && newData.val().matches(/^(O|partial|X)$/)" },
          "tag": { ".validate": "newData.isString() && newData.val().matches(/^(Help|last)$/)" },
          "memo": { ".validate": "newData.isString() && newData.val().length <= 200" },
          "updatedAt": { ".validate": "newData.isNumber()" },
          "$other": { ".validate": false }
        }
      }
    }
  }
}
```

4. **프로젝트 설정(톱니바퀴) > 일반 > 내 앱**에서 웹 앱(`</>`)을 추가하고, 표시되는 `firebaseConfig` 값을 복사합니다.
5. 이 저장소의 `firebase-config.js`에 값을 붙여 넣습니다. `databaseURL`은 반드시 들어 있어야 합니다
   (예: `https://프로젝트ID-default-rtdb.asia-southeast1.firebasedatabase.app`).
   필요하면 `APP_PIN`에 입장 PIN을 넣습니다(예: `APP_PIN: "1234"`). 비워 두면 잠금 화면이 없습니다.
6. 변경 내용을 `main` 브랜치에 올리면 1~2분 뒤 사이트에 반영되고, 상단 표시가 `실시간 연결됨`으로 바뀝니다.

### 참고

- 위 규칙은 로그인한 사람만 쓰도록 막지는 않습니다. 사이트 주소와 데이터베이스 주소를 아는 사람은 기록을 읽고 쓸 수 있고, `APP_PIN`은 화면 잠금일 뿐 데이터베이스를 보호하지는 않습니다. 환자 이름·등록번호 같은 개인정보는 메모에 적지 마세요.
- 미리보기 모드에서 입력한 내용은 각 휴대폰에만 남아 있으며, Firebase로 옮겨지지 않습니다.
