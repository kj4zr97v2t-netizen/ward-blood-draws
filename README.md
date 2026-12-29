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
| `roster.js`, `roster-model.js` | 담당층: 층별 담당자 보기, 근무표 시트 편집, 엑셀/CSV/JSON 불러오기·내보내기 |
| `roster-parse.js` | 이전 채혈자 목록용 변환 코드 (현재 화면에서는 사용하지 않음) |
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
          "status": {
            ".validate": "newData.isString() && newData.val().matches(/^(none|progress|done|other)$/)"
          },
          "count": {
            ".validate": "newData.isNumber() && newData.val() >= 0 && newData.val() <= 999"
          },
          "barcode": {
            ".validate": "newData.isString() && newData.val().matches(/^(O|partial|X)$/)"
          },
          "tag": {
            ".validate": "newData.isString() && newData.val().matches(/^(Help|last)$/)"
          },
          "memo": {
            ".validate": "newData.isString() && newData.val().length <= 200"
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
    },
    "rosterSheet": {
      ".read": true,
      ".write": true,
      "$month": {
        ".validate": "$month.matches(/^\\d{4}-\\d{2}$/)",
        "days": {
          "$date": {
            ".validate": "$date.matches(/^\\d{4}-\\d{2}-\\d{2}$/)",
            "g1": {
              "r1": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r2": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r3": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "$other": {
                ".validate": false
              }
            },
            "g2": {
              "r1": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r2": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r3": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "$other": {
                ".validate": false
              }
            },
            "g3": {
              "r1": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r2": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "r3": {
                "L": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "R": {
                  ".validate": "newData.isString() && newData.val().length > 0 && newData.val().length <= 20"
                },
                "$other": {
                  ".validate": false
                }
              },
              "$other": {
                ".validate": false
              }
            },
            "$other": {
              ".validate": false
            }
          }
        },
        "slots": {
          "g1": {
            "r1": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r2": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r3": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "$other": {
              ".validate": false
            }
          },
          "g2": {
            "r1": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r2": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r3": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "$other": {
              ".validate": false
            }
          },
          "g3": {
            "r1": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r2": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "r3": {
              "L": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "R": {
                ".validate": "newData.isString() && newData.val().length <= 120 && newData.val().matches(/^[0-9,분만실]*$/)"
              },
              "$other": {
                ".validate": false
              }
            },
            "$other": {
              ".validate": false
            }
          },
          "$other": {
            ".validate": false
          }
        },
        "fallback": {
          ".validate": "newData.isBoolean()"
        },
        "updatedAt": {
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

하단 **담당층** 탭은 날짜별 **층별 담당자**를 보여 줍니다.

- 위쪽 날짜 선택(‹ › 버튼, 날짜 누르기, **오늘**)으로 날짜를 고르면 21층부터 7층까지 병동별 담당자와 조(1조·2조·3조)가 표시됩니다. 일요일은 근무표에 없어 이전/다음 날 이동 시 건너뜁니다.
- **층별 / 조별** 전환: 조별 보기에서는 조-순번-왼쪽/오른쪽 칸마다 담당 층과 담당자를 보여 줍니다.
- **내 이름**: 이름을 입력하면 그날 그 사람이 맡은 병동이 강조되고, 그 달 근무일이 날짜 버튼으로 나열됩니다. 이름은 해당 기기에 기억됩니다.
- 병동 탭의 각 병동 카드와 병동 입력 창에도 오늘 담당자 이름이 작게 표시됩니다.

### 근무표 시트

- 저장 위치: `rosterSheet/{YYYY-MM}/days/{YYYY-MM-DD}/{g1|g2|g3}/{r1|r2|r3}/{L|R}` = 이름(1~20자). 한 달 근무표는 그 달의 주(월~토)를 기준으로 하며, 12월 근무표처럼 11/30, 1/1, 1/2처럼 앞뒤 달 날짜가 포함될 수 있습니다(그 주 수요일이 속한 달).
- 조 칸별 담당 병동: `rosterSheet/{YYYY-MM}/slots/...` (쉼표로 구분한 병동 번호, `분만실` 가능). 저장하지 않으면 12월 근무표 오른쪽 범례의 기본값을 사용합니다.
  - 1조: 1 왼쪽 211·191·181 | 1 오른쪽 182 / 2 왼쪽 161·162 | 2 오른쪽 171·172 / 3 왼쪽 151·152
  - 2조: 1 왼쪽 141 | 1 오른쪽 142 / 2 왼쪽 132 / 3 왼쪽 131
  - 3조: 1 왼쪽 121·122 | 1 오른쪽 111·112 / 2 왼쪽 101·102 | 2 오른쪽 91·92(분만실) / 3 왼쪽 71 | 3 오른쪽 80·81·82
  - 92병동은 범례에 없어 기본값에서는 **미지정**입니다. **설정**에서 원하는 칸에 추가할 수 있습니다.
- 오른쪽 칸이 비어 있는 날은 같은 줄 왼쪽 사람이 오른쪽 칸의 병동까지 담당하는 것으로 봅니다(`fallback`, 설정에서 끌 수 있음). 토요일처럼 한 칸에만 이름이 있는 날도 같은 방식으로 처리됩니다.
- **시트 편집**: 행 = 날짜, 열 = 1조-1L … 3조-3R. 칸을 눌러 바로 수정하고, 날짜를 누르면 하루 편집 창(이전 날 복사, 이 날 비우기)이 열립니다. 이름 자동완성은 그 달 시트에 있는 이름을 사용합니다.
- **설정**: 조 칸별 담당 병동과 오른쪽 칸 비었을 때 규칙을 월별로 수정합니다.

### 파일 올리기

- **엑셀 양식 다운로드**: 해당 월의 날짜가 채워진 `.xlsx` (시트 `근무표`: 날짜, 요일, 1조-1L … 3조-3R / 시트 `담당층설정`: 칸별 담당 병동).
- **엑셀 · CSV · JSON 불러오기**: 위 양식의 `.xlsx`, `.xls`, `.csv` 또는 `{ "month": "YYYY-MM", "days": {...}, "slots": {...} }` 형식의 JSON. 미리보기를 확인한 뒤 **저장 (이 달 교체)**을 누르면 그 달 시트가 파일 내용으로 바뀝니다.
- **엑셀로 내보내기**, **CSV 내보내기**(UTF-8 BOM).
- **사진**: 근무표 사진은 **원본 근무표 사진**에 압축 저장되며 눌러서 크게 보고 확대할 수 있습니다(`rosterImage/{YYYY-MM}`). 색칸이 촘촘한 근무표는 브라우저 자동 인식이 정확하지 않아 사진에서 시트로 자동 변환하지 않습니다. 사진을 보고 엑셀 양식에 옮겨 적거나 시트에서 직접 입력해 주세요.
- 이전의 목록형 명단(`roster/{YYYY-MM}`)은 더 이상 화면에서 사용하지 않으며, 규칙에서도 제외했습니다.
- 근무표 시트를 다른 직원과 공유하려면 이 문서의 Firebase 보안 규칙 전체를 Realtime Database > **규칙**에 붙여 넣고 **게시**해야 합니다. 게시 전에는 시트가 해당 기기에만 저장되고, 게시 후 **공유 시트로 옮기기**로 옮길 수 있습니다.
- 근무표의 이름은 데이터베이스 주소를 아는 사람이 읽을 수 있으므로 환자 정보는 입력하지 마세요.
