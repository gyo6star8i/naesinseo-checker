# 전보내신서 점검기

구미교육지원청 관내 전보 내신서(유·초등 교원)의 작성 오류를 점검하고, 해당 학교 교감에게 보낼 수정 요청 문구를 만들어 주는 웹앱입니다.

## 개인정보 보호

- 내신서 PDF는 **브라우저 안에서만** 읽습니다. 서버로 보내지 않습니다.
- 페이지에 CSP(`default-src 'none'`)를 걸어 외부 통신을 막았습니다. 인터넷이 끊긴 상태에서도 동작합니다.
- 이 저장소에는 실제 내신서 PDF를 올리지 않습니다(`.gitignore`에서 `*.pdf` 제외).

## 사용법

1. NEIS에서 전보내신서 PDF를 내려받습니다.
2. `index.html`을 브라우저(크롬·엣지)로 엽니다. (파일을 더블클릭해서 열어도 됩니다.)
3. PDF를 끌어다 놓으면 점검 결과와 안내 문구가 나옵니다.

## 구성

| 파일 | 내용 |
|---|---|
| `index.html` | 배포용 단일 파일 (pdf.js 4.10.38 내장) |
| `src/core.js` | PDF 파싱과 점검 규칙. 급지표·기준일·포상 배점은 맨 위 `CONFIG`에서 수정 |
| `src/ui.html` | 화면 |
| `guide/index.html` | 교사용 내신서 작성 가이드. 오른쪽 위에서 자가 점검기와 서로 바로가기 (https://gyo6star8i.github.io/naesinseo-checker/guide/) |
| `status/index.html` | 관내 학교별 내신 현황(전입 가능 인원·병설유 내신 희망·연구학교). `status/data.json`을 읽음 (https://gyo6star8i.github.io/naesinseo-checker/status/) |
| `scripts/update_status.py` | 현황 시트를 받아 `status/data.json`을 만드는 스크립트. `.github/workflows/update-status.yml`이 4시간마다 실행 |
| `src/build.py` | `core.js`·`ui.html`·pdf.js를 합쳐 단일 HTML을 만드는 스크립트 |
| `docs/내신서_양식구조.md` | 내신서 양식 분석 메모 |

## 다시 빌드하기

```bash
npm install pdfjs-dist@4.10.38
python3 src/build.py index.html
```

## 근거 규정

「2027. 3. 1.자 시행 교육공무원(유·초등) 인사관리기준 및 실무요령」
