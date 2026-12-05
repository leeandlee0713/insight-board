# 시장·정책 교차 브리핑 (insight-board)

정치·정책 뉴스, 거시 지표, 기업 공시·주가를 함께 모은 뒤, 두 영역 이상을 엮은 **교차 인사이트**로 정리합니다. 30분마다 자동으로 갱신하고 GitHub Pages에 올립니다.

## 구조

| 단계 | 내용 | 파일 |
|---|---|---|
| 수집 | 구글 뉴스 RSS 11개 쿼리, 연준 보도자료, Yahoo 시세(지수 8·종목 8), SEC EDGAR, OpenDART를 `Promise.allSettled`로 병렬 수집합니다. 소스 하나가 실패해도 나머지는 계속 진행합니다. | `scripts/collect.mjs` |
| 중복 제거 | URL을 SHA-256으로 해시해 `state/seen.json`(cursor 포함, 14일 보관)과 비교하고, 새로 들어온 것만 신규로 표시합니다. | 〃 |
| 교차 분석 | Gemini가 36시간 안의 기사를 번호로 참조해 인사이트를 만듭니다. 근거가 실제 목록에 있고 두 영역 이상에 걸친 것만 통과시킵니다. 키가 없으면 규칙 기반 묶음 모드(`mode: "rule"`)로 동작합니다. | `scripts/insight.mjs` |
| 출력 | `data/briefing.json` → `{briefing_id, market_snapshot, top_insights:[{title, domains, summary, affected_tickers, sentiment, sources[]}]}` | `data/` |
| 화면 | 1단 KPI 5개와 스파크라인 → 2단 인사이트와 원인 차트 2개 → 3단 관심 종목 표(행을 누르면 공시와 기사가 펼쳐짐) | `index.html`, `assets/` |
| 디자인 점검 | 그라데이션, 보라색, 글래스, 이모지, 대문자, 파이 차트를 차단하고 tabular-nums와 keep-all이 적용됐는지 확인합니다. | `scripts/slop-audit.mjs` |

## 설정 (Settings → Secrets and variables → Actions)

| 이름 | 필수 | 용도 |
|---|---|---|
| `GEMINI_API_KEY` | 권장 | 교차 인사이트 문장 생성. 없으면 규칙 기반 묶음 모드로 동작합니다. aistudio.google.com에서 무료로 발급받을 수 있습니다. |
| `DART_API_KEY` | 선택 | 국내 공시. opendart.fss.or.kr에서 무료로 발급받을 수 있습니다. |
| `SEC_USER_AGENT` | 선택 | SEC 요청 식별용입니다(예: `insight-board 내이메일@example.com`). |

관심 종목, 지수, 뉴스 쿼리는 `config.json`에서 고칩니다. 지수는 3~5개로 유지해야 디자인 점검을 통과합니다.

## 매일 쓰는 법

- 그냥 사이트를 열면 됩니다. 30분마다 자동으로 갱신됩니다.
- 바로 갱신하려면 Actions → "시장·정책 브리핑 갱신" → Run workflow를 누릅니다. 인사이트를 다시 만들려면 `force_insight`를 체크합니다.
- 수집 상태는 사이트 하단의 "수집 상태 보기"(`data/status.json`)에서 확인합니다.

투자 권유가 아닙니다. 시세는 지연될 수 있으니 원문 링크를 확인하세요.
