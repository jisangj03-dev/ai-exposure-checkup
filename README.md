# AI 노출 진단서

작은 브랜드나 가게의 홍보를 맡은 사람이 월요일 아침에 "손님이 GPT 같은 대화형 AI나 네이버 AI 브리핑에 우리 업종을 물으면 우리 이름이 나오나, 안 나온다면 이번 주에 무엇부터 고치나"를 정할 때 여는 한 장짜리 진단서입니다.

지금은 AI 여섯 곳에 같은 질문을 하나씩 쳐 보고 답을 복사해 모으거나, 해외 유료 도구에 가입해 질문을 직접 넣어야 합니다. 그렇게 해도 "그래서 뭘 하라는 건지"는 남습니다. 이 앱은 업체 이름 한 줄이면 됩니다. 가입도 질문 입력도 필요 없습니다. 아래 다섯 가지를 한 장에 모아 줍니다.

- **이번 주 할 일 3가지**: 아래 숫자에서 바로 손댈 수 있는 것만 골랐습니다. 이 부분은 앱의 해석이라고 화면에 표시합니다.
- **AI별 성적**: 최근 4주 동안 대화형 AI 셋(GPT, Claude, Gemini)과 검색 AI 셋(네이버 AI 브리핑, 네이버 AI탭, 구글 AI 개요)이 각각 이 업종 질문에 답한 수와 그중 우리 이름이 나온 수입니다. 화면에는 GenRank가 쓰는 이름(예: GPT-6 Luna)이 그대로 나옵니다. 같은 AI에서 가장 많이 나온 경쟁 업체도 함께 보여 줍니다. 측정되지 않은 AI는 0이 아니라 "측정 안 됨"으로 표시합니다.
- **놓친 질문**: 검색이 많은 질문인데 우리 이름이 한 번도 안 나온 질문입니다. 그 자리에 나온 업체와 AI가 실제로 한 말을 같이 보여 줍니다.
- **빈 출처**: AI가 이 업종을 답하면서 자주 인용하는 사이트인데, 우리 이름이 나온 답에서는 인용되지 않은 곳입니다.
- **순위 변화**: 지난주와 비교해 몇 계단 오르내렸는지입니다.

주소(`/d/<업체 id>`)를 그대로 보내면 같은 진단서가 열립니다. 인쇄 버튼으로 PDF로 저장해 회의에 가져갈 수 있습니다. GenRank.com이 매주 새로 측정하므로, 다음 주에 다시 열면 할 일을 해낸 뒤 숫자가 달라졌는지 바로 확인할 수 있습니다.

출처: [GenRank.com](https://www.genrank.com) 한국어 주간 측정치(API v2). 화면의 숫자는 API가 준 값 그대로 쓰고, 가중치를 다시 매기거나 비율을 새로 만들지 않습니다.

## 쓰는 법

1. 첫 화면에 업체 이름이나 홈페이지 주소를 넣고 **찾기**를 누릅니다.
2. 후보 목록에서 업체를 고르면 진단서가 열립니다.

로그인은 필요 없습니다.

## 데이터를 어떻게 쓰나

진단서 한 장은 서버(`src/worker.js`, `src/report.js`)가 GenRank.com API v2를 불러 만듭니다. 브라우저는 API를 직접 부르지 않으며 키도 보지 않습니다.

| 진단서 칸 | 부르는 API |
|---|---|
| 업체·대표 분야·순위·순위 변화 | `GET /entities/{id}/overview` (categories, trend, runs) |
| AI별 성적·가장 많이 나온 곳 | `GET /categories/{key}/matrix?pin={id}` |
| 놓친 질문 고르기 | `GET /entities/{id}` 의 질문별 4주 노출 + `GET /categories/{key}/questions` 의 검색 수요 |
| 놓친 질문의 실제 AI 답 | `GET /questions/results?slugs=…` |
| 빈 출처 | `GET /categories/{key}/citations` 와 overview의 sources 비교 |
| 같은 답에 함께 나온 곳 | overview의 co_mentions |
| 업체 찾기 | `GET /entities/search` |

### 호출 한도를 지키는 방법

- 새 업체 진단 한 번에 API를 6번 부르고, 한도는 최대 8회분을 씁니다(overview 1번, 동시에 4번, 놓친 질문 묶음 1번. 묶음은 질문 수만큼 세므로 최대 3회분).
- 결과는 Cloudflare KV에 저장해 둡니다. 진단서는 6시간, 검색은 하루 동안 보관하므로 같은 업체를 다시 열 때는 API를 부르지 않습니다.
- 응답 헤더 `X-Quota-Remaining`을 보고 남은 하루 한도가 20 아래로 떨어지면 새 진단을 멈춥니다. 이미 만든 진단서는 계속 열리고, 새 진단은 "오늘 한도가 찼다"고 안내합니다.
- `429`와 `503`은 `Retry-After`를 그대로 화면에 전해 초를 세고 다시 시도합니다. `301`(합쳐진 업체)은 새 주소로 옮기고, `410`(사라진 업체)과 `404`는 그 사실을 알려 줍니다.

## 직접 실행하기

Node.js 20 이상이 필요합니다. 따로 설치할 패키지는 없습니다(`wrangler`는 `npx`로 실행합니다).

```sh
git clone https://github.com/jisangj03-dev/ai-exposure-checkup.git
cd ai-exposure-checkup
```

**API 키 없이 가짜 데이터로 보기.** 실제 측정치가 아닌 예시 업체(예시치과 등)로 모든 화면을 볼 수 있습니다.

```sh
echo MOCK=1 > .dev.vars
npx wrangler@4 dev
```

브라우저에서 `http://localhost:8787/d/ex-me` 를 엽니다.

**실제 데이터로 보기.** genrank.com/api-key 에서 받은 키를 `.dev.vars`에 넣습니다. 이 파일은 `.gitignore`에 있어 저장소에 올라가지 않습니다.

```sh
echo GENRANK_API_KEY=여기에_키 > .dev.vars
npx wrangler@4 dev
```

**시험.** 가짜 응답으로 진단서 계산을 확인합니다.

```sh
node --test
```

**배포(Cloudflare Workers 무료 요금제).**

```sh
npx wrangler@4 kv namespace create CACHE      # 나온 id를 wrangler.jsonc 의 kv_namespaces 에 넣습니다
npx wrangler@4 secret put GENRANK_API_KEY     # 키는 비밀 값으로만 둡니다
npx wrangler@4 deploy
```

## 파일

- `src/worker.js`: API 경로(`/api/search`, `/api/report/:id`), GenRank 호출, 캐시, 한도 보호, 오류 변환
- `src/report.js`: API 응답을 진단서 한 장으로 엮는 계산(순수 함수)
- `src/mock.js`: 키 없이 실행할 때 쓰는 가짜 응답(`MOCK=1`일 때만 사용)
- `public/`: 화면(HTML·CSS·JS 세 파일, 빌드 없음)
- `test/`: 가짜 응답으로 진단서 계산을 확인하는 시험

## 만든 방법

기획·코드·화면 문구는 AI 코딩 도구 Claude Code로 만들었습니다.
