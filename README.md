# Drive OS — 주행 데이터 대시보드

차량 주행 로그를 수집·정규화하고 실시간 차트, 운전자별 통계와 이상 주행 경고로 보여주는 Vue 기반 팀 프로젝트입니다.

![주행 데이터 대시보드](docs/screenshots/02-visualization.png)

## 한눈에 보기

| 구분 | 내용 |
| --- | --- |
| 개발 | SSAFY 임베디드·웹 관통 프로젝트 5, 2인 팀 |
| 웹 | Vue, Vue Router, Chart.js |
| 데이터 | Firestore 실시간 구독, 로컬 로그 및 합성 시연 데이터 |
| 핵심 | 날짜·사용자 필터, 로그 정규화, 지표·경고·차트 |

## 주요 구현과 고민

- **데이터 정규화:** 시간과 사용자, 로그 등급 및 센서 측정값을 정리합니다. 결측 값과 실제 0을 구분하고 원본 로그도 확인할 수 있습니다.
- **실시간 시각화:** Firestore의 변경을 구독해 차트·표·통계를 갱신합니다. 사용자가 바뀔 때는 구독을 교체하고 해제합니다.
- **신뢰할 수 있는 통계:** 사용자별 시계열을 분리하고, 화면에 표시하는 점의 수와 통계에 사용하는 데이터 범위를 구분합니다. 과속·고온·급가속·급제동 경고 기준을 조정할 수 있습니다.
- **다양한 시연 경로:** 실제 차량 기록이 아닌 합성 데이터, 제공된 원본 샘플, 로컬 업로드와 Firebase 연동을 구분합니다.

[데이터 정규화](src/services/telemetry.js) · [로그 화면](src/views/LogsView.vue) · [스크린샷](docs/screenshots/)

이 저장소는 제출 ZIP에서 소스를 풀어 정리한 것입니다. 두 사람의 공동 작업이므로 구체적인 개인별 담당 범위는 확인 후 구분해야 합니다.

## 제출 당시 실행·검증 안내

아래는 프로젝트의 상세 README입니다. 환경 설정, 데이터 출처, 테스트와 제한 사항을 그대로 확인할 수 있습니다.

---


# Drive OS · 관통 프로젝트 5

**SSAFY 16기 임베디드·웹 | 서울 21반 | 박민지 · 정다은**

PJT4의 차량 인포테인먼트를 이어서 만든 **Vue 기반 실시간 주행 데이터 시각화 시스템**입니다. 기존 인증·프로필·지도·날씨·리포트·챗봇을 Vue 화면으로 옮기고 Firestore 로그를 Chart.js 차트와 통계·이상치 경고로 확인할 수 있게 확장했습니다.

![주행 데이터 시각화](docs/screenshots/02-visualization.png)

## 1. 요구사항과 구현

| 번호 | 우선순위 | 구현 내용 | 주요 파일 |
| --- | --- | --- | --- |
| F501 | 필수 | `telematics_logs` 조회, 원문·Timestamp·센서 값 정규화 | `composables/telemetry.js`, `services/telemetry.js` |
| F502 | 필수 | `onSnapshot`으로 기록 추가·수정·삭제를 지표·차트·표에 반영, 구독 교체·해제 | `services/logSource.js` |
| F503 | 필수 | 사용자별 속도·엔진 온도 선 차트, 평균 가속도·등급 분포 막대 차트, 최고 속도·온도·평균 연비 지표 | `components/TelemetryChart.vue`, `views/LogsView.vue` |
| F504 | 필수 | INFO/WARN/ERROR 선택, 기존 WARNING/CRITICAL 대응, 원본 등급 보존 | `services/telemetry.js`, `logs/functions/parser.js` |
| F505 | 필수 | 시작일·종료일, KST 하루 전체 포함, 날짜 역전 안내 | `views/LogsView.vue` |
| F506 | 필수 | 사용자 ID select, 종합·개별 지표와 차트 갱신 | `views/LogsView.vue` |
| F507 | 필수 | 과속·고온·급가속·급제동 경고, 필터 적용, 분석 임계치 변경 | `services/telemetry.js` |
| F508 | 심화 | 홈·내비게이션·날씨·로그·리포트·챗봇·프로필·로그인·가입·설정·관리자 전체 화면을 Vue SFC와 Router로 전환 | `src/views/`, `src/router.js` |

명세서의 표와 상세 설명에서 F505/F506 내용이 다릅니다. **날짜 필터, 사용자 조회, 기본 계정 비밀번호 없이 바로 접근**을 모두 구현했습니다. 기본 SSAFY 계정은 PJT4의 `Account.useGuest()`를 사용합니다.

### 추가·개선 사항

- 운전자별 시간 좌표를 사용하여 다른 사용자의 기록을 선으로 연결하지 않습니다.
- 결측 센서는 `null`, 실제 `0`은 측정값입니다. 없는 지표는 **데이터 없음**으로 표시합니다.
- 원본 시각 오류로 수집 시각을 대신 사용한 기록은 분석에서 제외하고 사유·원문을 확인할 수 있습니다. 저장된 원문은 삭제하지 않습니다.
- 표는 20행 단위, 시계열은 사용자당 최대 250개 점으로 표시합니다. 통계와 경고는 필터 결과 전체에서 계산합니다.
- UTF-8·로그 형식을 파일 전체에서 검사한 뒤 저장하며 로컬 저장은 하나의 IndexedDB 트랜잭션을 사용합니다.
- Firebase 사용자·기간 필터는 서버 쿼리에 적용합니다. `user ASC + timestamp DESC` 복합 인덱스와 원문·메시지 필드 인덱스 제외 설정을 포함했습니다.
- 모바일 화면, 다크·라이트 테마, 원문 상세, 조절 가능한 분석 기준을 제공합니다.

## 2. PJT4에서 이어진 기능

| 화면 | 유지·전환한 기능 |
| --- | --- |
| 홈 | 인사말·현재 프로필·지도·주행 요약·앱 진입 |
| 내비게이션 | 장소·주소 검색, 최근 검색, 현재 위치, 무료/최단/추천 경로, 거리·시간·통행료, 경로·주행 가이드 |
| 날씨 | 현재 위치 또는 서울 기준, OpenWeather의 3시간 간격 예보 카드, 가로/세로 보기 |
| 리포트 | 사용자별 추정 거리·주행 횟수·안전 점수·급가속/급제동·소모품 교체 |
| AI 챗봇 | 회원 권한, 로그 분석 문맥, 응답 스트리밍·중지, 음성 입력·읽기, 계정별 대화 보관, 출처를 표시한 로컬 분석 응답 |
| 프로필·인증 | 기본 SSAFY 계정, 이메일/비밀번호·Google 로그인, 가입·이메일 중복 확인 |
| 설정 | 닉네임·사진·비밀번호·배경, 지도 마커·경로 색상·테마 |
| 관리자 | 회원 검색·조회, 다른 회원 역할 변경, 자기 권한 변경 방지 |

**전체 UI는 Vue가 렌더링합니다.** 기존 DOM UI 컨트롤러나 iframe은 사용하지 않습니다. `legacy/`에는 인증·통신·분석·음성의 순수 서비스만 재사용합니다.

## 3. 빠른 실행

### 소스 실행

제출 ZIP을 별도 프로젝트 폴더에 압축 해제합니다. Node.js **22.12 이상**을 준비하고 압축을 푼 폴더에서 실행합니다.

```powershell
npm ci
npm run dev
```

브라우저: **http://127.0.0.1:5173**

- 이 작업 폴더의 `public/config.js`는 PJT4 설정을 재사용합니다.
- 제출 ZIP의 설정은 빈 예시입니다. 외부 연결 없이 합성 시연·원본 샘플·로컬 로그 분석을 사용할 수 있습니다.
- 설정 파일이 없다면 아래 명령으로 준비합니다. 이미 설정한 파일은 덮어쓰지 않습니다.

```powershell
Copy-Item .\config.example.js .\public\config.js
```

### 빌드된 화면 실행

제출 ZIP에는 바로 시연할 수 있는 `dist/`도 포함되어 있습니다.

```powershell
python tools/serve.py --port 8000
```

브라우저: **http://127.0.0.1:8000**

소스 설정은 `public/config.js`, 빌드 화면 설정은 `dist/config.js`입니다. 새로 빌드하면 public 설정이 dist에 복사됩니다. HTML을 파일로 직접 여는 대신 HTTP 서버를 사용합니다. 포함된 서버는 Windows에서도 JavaScript MIME 형식을 정확히 지정합니다.

```powershell
npm run build
npm run preview
```

미리보기 주소: **http://127.0.0.1:4173**

## 4. 데이터 시연

홈이나 메뉴에서 **데이터 시각화**를 선택합니다.

1. **PJT5 합성 시연:** 2026-10-14~15, `demo_minji`, `demo_daeun`, `demo_ssafy`의 144개 합성 기록입니다. 사용자·온도·연비·경고를 확인합니다. 실제 차량이나 팀원의 기록이 아닙니다.
2. **PJT4 원본 샘플:** 기존 `sample-driving-log.txt` 2,665행입니다. INFO 2,544 / WARNING 114 / CRITICAL 7이며 화면에서는 INFO/WARN/ERROR로 표시합니다. 온도·연비는 원본에 없어 빈 지표로 표시합니다.
3. **로컬 업로드:** UTF-8 `.txt`, `.log`, `.jsonl`, `.ndjson`, 최대 20MB, 한 행 200KB를 지원합니다. 파일 검사 후 **검사한 로그 저장**을 눌러야 저장됩니다. 같은 브라우저·실행 주소에서 새로고침해도 IndexedDB 기록이 유지됩니다.
4. **Firebase 실시간:** 연결 설정에서 운영자 계정을 연결합니다. 시연·로컬 자료와 합치지 않으며 오류를 화면에 표시합니다.

지원 원문:

```text
[2026-10-15 09:00:00 | driver_a | INFO | Speed=72 km/h Accel=0.4 m/s² EngineTemp=91 °C FuelEconomy=14.2 km/L Brake=OFF
[2026-10-15 09:01:00 | driver_a | WARN | Speed=112 km/h Accel=3.2 m/s² EngineTemp=111 °C Brake=OFF
```

```json
{"timestamp":"2026-10-15T03:00:00Z","user":"driver_a","level":"ERROR","metrics":{"speed":80,"engineTemp":115,"accel":-3.8,"fuelEconomy":12.1}}
```

시간대 없는 시각은 KST입니다. 서버 정제 문서의 `timestamp`는 **Firestore Timestamp**이며 정규화 모듈은 숫자·ISO 문자열도 해석합니다. Firebase 날짜 쿼리는 포함된 Functions의 Timestamp 스키마를 기준으로 합니다.

| 화면 등급 | 수용하는 원본 |
| --- | --- |
| INFO | INFO |
| WARN | WARN, WARNING |
| ERROR | ERROR, CRITICAL |

센서 수치로 원래 등급을 임의 변경하지 않습니다. `Speed= km/h`처럼 빈 값은 원문에 남고 해당 센서만 결측입니다. 최고값·평균은 측정된 숫자만 사용합니다.

기본 분석 기준: 속도 **100km/h 초과**, 온도 **110°C 초과**, 급가속 **3m/s² 이상**, 급제동 **-3.5m/s² 이하**. 프로젝트 시연용 기준으로 **분석 기준 설정**에서 조절합니다.

## 5. Firebase·외부 API

`config.example.js`의 형식으로 `public/config.js`를 설정합니다. 공개 웹 앱 설정만 사용하며 서비스 계정 private key와 GMS 비밀 키는 브라우저 코드에 넣지 않습니다.

| 설정 | 용도 |
| --- | --- |
| `FIREBASE_CONFIG` | Authentication·Firestore·Storage·프로필 |
| `KAKAO_MAP_APP_KEY` | 지도 SDK·장소 검색 |
| `KAKAO_REST_API_KEY` | Kakao Mobility 경로 탐색 |
| `OPENWEATHER_API_KEY` | 3시간 간격 예보 |
| `GMS_FUNCTION_URL` | 인증 기반 gmsChat 중계 함수 |
| `GMS_PROXY_URL` | 별도로 운영하는 중계 서버 |

Kakao 웹 플랫폼과 Firebase Authentication 승인 도메인에 실행 주소를 등록하고 브라우저 위치·마이크 권한을 허용합니다.

### 계정·로그 운영자

1. Authentication에서 익명·이메일/비밀번호·Google 로그인을 활성화합니다.
2. 앱 가입 시 `users/{UID}`에 일반 사용자 프로필을 만듭니다.
3. 최초 관리자는 콘솔에서 해당 회원의 `role`을 `admin`으로 지정합니다.
4. 로그 운영자는 **별도 권한**입니다. `operators/{UID}`에 `enabled: true`를 설정합니다.
5. 로그 연결 설정에서 운영자 이메일·비밀번호로 로그인하거나 메인 계정이 운영자일 때 **현재 계정으로 연결**합니다.

비밀번호는 저장하지 않고 별도 로그 연결은 메모리 인증 세션을 사용합니다. 관리자 역할만으로 로그 운영자 권한이 생기지는 않습니다.

### 서버·규칙 배포

본인의 프로젝트를 지정합니다. 이 작업에서는 실제 배포를 수행하지 않았습니다.

```powershell
cd logs/functions
npm ci
cd ../..
firebase login
firebase deploy --project YOUR_PROJECT_ID --only firestore:rules,firestore:indexes,storage,functions
```

Functions는 Node.js 22, `asia-northeast3`를 사용합니다. 원문 저장 후 정제 결과가 보이지 않으면 함수 배포·실행 상태와 조회 필터를 확인합니다.

```text
원문 → raw_telematics_logs → normalizeTelematicsLog (Functions)
     → telematics_logs (Timestamp) → onSnapshot
     → 정규화·필터 → 지표 / Chart.js / 경고 / 표
```

GMS 사용 시 `firebase functions:secrets:set GMS_KEY --project YOUR_PROJECT_ID`로 서버 비밀 값을 준비하고 배포된 함수 주소를 `GMS_FUNCTION_URL`에 입력합니다. 허용 오리진은 `logs/functions/.env.example`을 참고합니다. 연결이 없거나 실패하면 챗봇은 회원 권한을 유지하며 로컬 분석 응답임을 표시합니다.

웹 Hosting이 필요하면 빌드 후 `firebase deploy --project YOUR_PROJECT_ID --only hosting`을 별도로 실행합니다.

## 6. 기술·구조

| 영역 | 확인한 버전·기술 |
| --- | --- |
| UI | Vue 3.5.44, Vue Router 4.6.4 |
| 차트 | Chart.js 4.5.1 |
| 빌드 | Vite 7.3.7, @vitejs/plugin-vue 6.0.10 |
| 클라우드 | Firebase 12.19.0, Authentication·Firestore·Storage·Functions |
| 저장·음성 | IndexedDB, localStorage, Web Speech API |

```text
├── index.html / package.json / vite.config.js
├── config.example.js / public/config.js
├── public/assets/          # PJT4 배경·기본 프로필
├── src/
│   ├── App.vue / router.js / main.js / styles.css
│   ├── views/              # 전체 기능 11개 Vue SFC
│   ├── components/         # AppIcon, HomeMap, TelemetryChart
│   ├── composables/        # 공통 계정·설정·UI·주행 상태
│   ├── services/           # 로그 정규화·분석·소스·지도·날씨
│   └── data/demoLogs.js    # 별도 합성 시연 자료
├── legacy/                 # PJT4 순수 인증·통신·분석·음성 서비스
├── data/                   # 원본 샘플·차량 프로필
├── logs/functions/         # Firebase 정제·GMS 중계
├── logs/*.rules / firestore.indexes.json
├── tests/ / logs/tests/
├── tools/                  # 파서 동기화·검사·제출 압축
├── docs/screenshots/
└── dist/                   # 빌드된 정적 화면
```

Functions 파서 수정 후 `npm test` 또는 `npm run build`를 실행하면 `tools/sync-parser.mjs`가 같은 브라우저 ESM 파서를 생성합니다. 두 파서를 따로 수정하지 않습니다.

## 7. 검증

```powershell
npm test
npm run build
```

- PJT4 변경 전 회귀 테스트 **14개**, 최종 자동 테스트 **51개 통과**.
- 원문·등급, 시각, 결측/0, KST 경계·복합 필터, 전체 통계, 이상치 경계, 다중 사용자 시계열·결측 보존, 시각 오류 제외, 구독 교체·해제, 파일 전체 검사, 가입·권한, 지도·날씨 응답, 챗봇 보호를 검증합니다.
- production 빌드 성공. `config.js`는 런타임 설정용 별도 파일로 유지되어 번들링 제외 안내가 출력됩니다.
- Edge/Chromium 브라우저에서 차트 4개, 복합 필터, 날짜 역전, 센서 누락, 원본 시각 오류 제외, IndexedDB 업로드·새로고침 유지, 원문 상세, 공개 라우트, 게스트 챗봇·관리자 접근 보호, 테마와 모바일 가로 넘침을 확인했습니다.
- 브라우저 검사는 빈 연결 설정과 외부 API 차단 상태입니다. **실제 Firebase 계정 로그인·Storage·서버 규칙 실행·Functions 배포와 지도/날씨/GMS 성공 응답은 검증하지 않았습니다.** 관련 코드는 연결되어 있으며 위 환경 설정 후 확인해야 합니다.

## 8. 화면 캡처

| 화면 | 캡처 |
| --- | --- |
| 홈 | [01-home](docs/screenshots/01-home.png) |
| 시각화 | [02-visualization](docs/screenshots/02-visualization.png) |
| 복합 필터 | [03-filters](docs/screenshots/03-filters.png) |
| 고온 이상치·표 | [04-anomaly](docs/screenshots/04-anomaly.png) |
| PJT4 샘플 | [05-pjt4-sample](docs/screenshots/05-pjt4-sample.png) |
| 로컬 업로드 | [06-local-upload](docs/screenshots/06-local-upload.png) |
| 원문 상세 | [07-raw-log-detail](docs/screenshots/07-raw-log-detail.png) |
| 리포트 | [08-report](docs/screenshots/08-report.png) |
| 프로필 | [09-profiles](docs/screenshots/09-profiles.png) |
| 로그인·가입 | [10-login](docs/screenshots/10-login.png), [11-signup](docs/screenshots/11-signup.png) |
| 지도·날씨 연결 안내 | [12-navigation](docs/screenshots/12-navigation.png), [13-weather](docs/screenshots/13-weather.png) |
| 게스트 챗봇 보호 | [14-chat-guest-guard](docs/screenshots/14-chat-guest-guard.png) |
| 라이트 화면 | [15-settings-light](docs/screenshots/15-settings-light.png), [16-visualization-light](docs/screenshots/16-visualization-light.png) |
| 모바일 | [17-mobile-visualization](docs/screenshots/17-mobile-visualization.png), [18-mobile-profiles](docs/screenshots/18-mobile-profiles.png), [19-mobile-charts](docs/screenshots/19-mobile-charts.png) |

## 9. 팀 구성·분담안

이번 회차 팀원은 **박민지·정다은**입니다. PJT4 소스·자산·샘플을 기반으로 확장했습니다. 아래는 제출·발표를 위한 분담안이며 실제 담당은 팀에서 확인 후 조정할 수 있습니다.

| 팀원 | 분담안 |
| --- | --- |
| 박민지 | 로그 정규화, Firestore 실시간 조회·필터, Chart.js 지표·차트, 이상치 분석 |
| 정다은 | 전체 Vue 전환, 계정·설정·지도·날씨·리포트·챗봇 연결, 반응형 화면·검증·문서 |

## 10. 제출

**`임베디드_웹_관통PJT5_서울_21반_박민지_정다은.zip`**

제출 파일은 다음처럼 분리합니다. **README와 README에서 사용하는 이미지 19개는 ZIP 밖에 둡니다.** README와 이미지 폴더의 상대 위치를 유지해야 이미지 링크가 표시됩니다.

```text
제출물/
├── README.md
├── docs/
│   └── screenshots/        # README에서 사용하는 이미지 19개
└── 임베디드_웹_관통PJT5_서울_21반_박민지_정다은.zip
```

ZIP에는 소스·설정 예시·빌드 결과를 넣으며 README와 실행 화면 캡처는 넣지 않습니다. 이전 ZIP, 명세서·강의 PDF, node_modules, 임시 파일, 비공개 로컬 설정도 제외하고 실행 설정은 빈 예시로 대체합니다. 앱에서 사용하는 배경·프로필 등 실행용 자산은 ZIP에 포함합니다.

GitLab에는 제출물 폴더의 README·이미지 폴더·지정 이름의 ZIP을 함께 업로드합니다. 현재 폴더에 `.git` 메타데이터가 없어 이 작업에서는 원격 push를 수행하지 않았습니다.
