# 병동 채혈 현황

휴대폰에서 여러 명이 함께 쓰는 병동 채혈 현황판입니다.
GitHub Pages: https://kj4zr97v2t-netizen.github.io/ward-blood-draws/

## 파일 구성

| 파일 | 설명 |
| --- | --- |
| `index.html` | 화면 구조 |
| `styles.css` | 모바일 우선 스타일 (병동 카드 2열 고정) |
| `app.js` | 동작 로직 (병동 입력, 통계, CSV, 자정 초기화, Firebase 연동) |
| `roster-image.js` | 월별 담당층 표 이미지 압축·업로드·확대 보기 |
| `roster.js`, `roster-parse.js` | 월별 채혈자 명단, 엑셀/CSV 및 사진 불러오기 |
| `share.js`, `lib.js` | 현황 공유와 외부 라이브러리 불러오기 |
| `og-image.png` | 링크 미리보기 이미지 (1200 × 630) |
| `firebase-config.js` | Firebase 설정값, 입장 PIN, 카카오 JavaScript 키 |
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
    },
    "roster": {
      ".read": true,
      ".write": true,
      "$month": {
        ".validate": "$month.matches(/^\\d{4}-\\d{2}$/)",
        "$entry": {
          ".validate": "$entry.matches(/^[A-Za-z0-9_-]{1,80}$/) && newData.hasChildren(['name'])",
          "name": {
            ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 40"
          },
          "date": {
            ".validate": "newData.isString() && newData.val().length == 10 && newData.val().matches(/^\\d{4}-\\d{2}-\\d{2}$/) && newData.val().beginsWith($month + '-')"
          },
          "area": {
            ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 100"
          },
          "note": {
            ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 200"
          },
          "updatedAt": {
            ".validate": "newData.isNumber()"
          },
          "$other": {
            ".validate": false
          }
        }
      }
    },
    "rosterImage": {
      "$month": {
        ".read": true,
        ".write": true,
        ".validate": "$month.matches(/^\\d{4}-\\d{2}$/) && newData.hasChildren(['data', 'uploadedAt'])",
        "data": {
          ".validate": "newData.isString() && newData.val().beginsWith('data:image/') && newData.val().length <= 1000000"
        },
        "uploadedBy": {
          ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
        },
        "uploadedAt": {
          ".validate": "newData.isNumber()"
        },
        "$other": {
          ".validate": false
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

## 카톡 공유

- 병동 화면의 **카톡 공유**는 현재 현황과 사이트 주소를 휴대폰의 기본 공유창으로 보냅니다. 공유창을 사용할 수 없는 브라우저에서는 내용을 복사합니다.
- 원하는 경우 카카오 개발자 사이트에서 앱을 만들고 JavaScript SDK의 웹 플랫폼에 `https://kj4zr97v2t-netizen.github.io`를 등록한 뒤, `firebase-config.js`의 `KAKAO_JS_KEY`에 JavaScript 키를 입력하면 카카오 공유를 사용합니다.

## 담당층

- **담당층** 탭의 **새 표 올리기**에서 월별 담당층 표 사진이나 캡처 이미지를 올립니다. 긴 변 최대 2000px의 JPEG로 압축하여 `rosterImage/{YYYY-MM}`에 저장하며, 모든 직원의 화면에 실시간으로 표시됩니다. Firebase Storage나 유료 요금제는 필요하지 않습니다.
- 이미지를 누르면 전체 화면으로 열리고 두 손가락으로 확대하거나 이동할 수 있습니다. 올린 사람의 이름은 선택 사항이며 해당 기기에 기억됩니다.
- PDF는 화면을 캡처하여 이미지로 올립니다. 채혈자 목록과 엑셀 불러오기는 **채혈자 목록으로 관리 (선택)**에 있으며, 사진의 **자동 인식(베타)**은 보조 기능입니다.
- 담당층 표 이미지를 다른 직원과 공유하려면 이 문서의 Firebase 보안 규칙 전체를 Firebase에 게시해야 합니다. 게시 전에는 이미지도 해당 기기에만 저장됩니다.

## 채혈자 목록 (선택)

- 월별 명단은 Firebase Realtime Database의 `roster/{YYYY-MM}/{항목ID}`에 저장됩니다. 각 항목은 이름(`name`, 필수), 날짜(`date`), 담당 층/병동(`area`), 근무/비고(`note`)로 구성되며 빈 선택 항목은 저장하지 않습니다.
- 엑셀/CSV는 목록형(날짜, 이름, 담당, 비고)과 달력형(세로로 이름, 가로로 날짜)을 지원합니다. 사진 인식은 브라우저에서 Tesseract.js로 처리하며, 저장 전에 내용을 확인해야 합니다.
- 기존 Firebase 프로젝트에서는 위 **규칙 전체**를 Realtime Database > **규칙**에 붙여 넣고 **게시**해야 명단이 공유됩니다. 업데이트 전에는 명단이 해당 기기에만 저장됩니다. 규칙을 게시한 뒤 담당층 탭에서 **공유 명단으로 옮기기**를 누르면 기기에 저장된 명단을 공유할 수 있습니다.
- 명단의 채혈자 이름도 데이터베이스 주소를 아는 사람이 읽을 수 있으므로, 필요한 근무 정보만 입력하고 환자 정보는 입력하지 마세요.
