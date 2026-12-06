# 데이터 계약과 분석 근거

## 기존 구조와 변경 범위

기존 수집기는 RSS·Yahoo Finance·SEC·OpenDART → URL 중복 제거 → Gemini 교차 요약 → JSON 저장 순서였다. 화면은 단일 문서에서 지표, 인사이트, 종목, 기사 목록을 렌더링했다. 빌드 서버나 런타임 백엔드는 없다.

현재도 GitHub Actions가 JSON을 생성하고 GitHub Pages가 저장소 루트의 HTML/CSS/JS와 JSON을 제공한다. 프론트엔드는 ES 모듈이며 모든 경로는 상대 경로여서 `/insight-board/` 같은 프로젝트 Pages 경로에서 동작한다. npm 패키지는 검증용 개발 의존성뿐이다.

| 파일                           | 역할                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `assets/data-model.mjs`        | 브라우저·수집기가 공유하는 정규화, 구버전 변환, 제목 클러스터, 규칙 기반 대체 데이터 |
| `scripts/collect.mjs`          | 독립 소스 수집·보관, 종목별 실패 격리, 공시 본문 확보                                |
| `scripts/source-utils.mjs`     | 크기 제한 다운로드, DART ZIP XML, 시세·발췌 처리                                     |
| `scripts/insight.mjs`          | Gemini 구조화 출력 프롬프트·응답 스키마·근거 번호 검증                               |
| `schemas/briefing.schema.json` | 저장되는 briefing v2의 JSON Schema                                                   |
| `data/events.json`             | 원문·시각·시간대가 확인된 수동 관리 일정                                             |
| `data/wiki.json`               | 반도체 공급망, 13개 기업, 12개 용어와 자료 출처                                      |

## briefing v2

- `schema_version: 2`, `briefing_id`, `generated_at`, `mode`, `item_count`, `market_snapshot`은 문서 식별과 기준 시점이다.
- `market_regime`: `state`, `label`, `summary`, `sources`, `quote_symbols`, `analysis_kind`. 상태는 `risk_on / risk_off / mixed / neutral / unknown`이다.
- `synthesis_conclusion`: 0~3개의 `{text, sources, quote_symbols}`. 새 AI 응답은 근거가 있는 결론 3개를 모두 검증한 경우에만 수록하며, 없으면 빈 배열로 두고 화면을 렌더링하지 않는다. `synthesis_kind`로 구분한다.
- `domain_summaries`: 거시·정치/정책·기업/주가별 `{domain, summary, sentiment, sources, analysis_kind}` 3개.
- `cross_insights`: `{id, title, domains, trigger, channel, impact, summary, affected_tickers, sentiment, sources, analysis_kind}`. 실제 원문 두 개 이상과 서로 다른 영역 두 개 이상을 요구한다. 기존 `top_insights`도 같은 내용으로 유지한다.
- `policy_issues`: `{id, label, stage, summary, beneficiaries, adversely_affected, sources, analysis_kind, note}`. 단계는 `statement / proposed / passed / implemented / unknown`. 실제 분석이 없으면 목록을 비워 섹션을 숨긴다. unknown 단계 배지와 빈 산업 영향 행은 렌더링하지 않는다.
- `clustered_signals`: `{id, domain, title, representative, related, item_ids, method}`. AI 제안과 무관하게 실제 기사 ID와 제목으로 서버에서 재구성한다. 48시간 이내의 기사에 구체적 이슈 키 또는 정규화 토큰/문자열 유사도 0.56을 적용한다. 영역이 다른 동일 기사도 묶고 `domains`에 영역 합집합을 보존한다. 충돌하는 관세율은 분리하며 은행 예금 상품별 금리 차이는 같은 예금 이슈로 묶는다. 의미 기반 완전 중복 제거는 아니므로 유사한 기사도 별도 이슈로 남을 수 있다.
- `statements`: `{id, actor, statement, interpretation, direct_quote:false, analysis_kind, sources}`. 근거에 등장한 주체만 허용하며 직접 인용을 만들어내지 않는다.
- `stock_insights`: `{symbol, driver_tag, summary, sources, analysis_kind, note}`. 설정한 종목과 관련 근거만 허용하고 태그는 최대 10자다. 구체적 이슈가 없으면 빈 문자열로 두고 표에는 ‘—’를 표시한다.
- `filing_summaries`: `{item_id, ticker, summary, sentiment, content_basis, analysis_kind, sources}`. `excerpt`를 확보한 공시만 AI 해석을 허용한다. 제목만 있을 때는 데이터의 `sentiment:unknown`을 유지하되 화면에는 판정 배지를 붙이지 않고 제목과 원문 링크만 보여준다. 긍정·부정·혼재·중립은 투자 수익을 보장하는 분류가 아니다.
- `upcoming_events`: `{id, title, date, end_date, date_precision, time_zone, source, url, note, domain, status}`. 공식 일정 목록만 사용하고 AI가 날짜를 추가하거나 변경할 수 없다. 시각 지정 이벤트는 한국 시각으로, 날짜만 있는 이벤트는 원문 현지일로 표시한다.

`mode: gemini`여도 일부 영역만 AI일 수 있다. 각 필드의 `analysis_kind`와 `synthesis_kind`를 우선하여 대체 분석이 AI 결과로 잘못 표시되지 않게 한다. API 키 없음, 제한·타임아웃·잘못된 응답, 근거 부족 시 유효한 규칙 기반 문서를 반환한다. 규칙 기반 카드는 인과 분석이 완료됐다고 주장하지 않는다.

## 시세·공시 수집

Yahoo Finance 일봉 1년과 메타데이터를 요청한다. `fiftyTwoWeekHigh`와 `drawdownPct=(price/high-1)*100`를 저장한다. 메타데이터가 없으면 충분한 1년 일봉의 고가를 사용하며, 1개월 고점을 대신 쓰지 않는다. 고가가 없으면 낙폭은 `null`/‘—’다. 전일 기준 가격은 `regularMarketPreviousClose` 또는 `previousClose`, 그다음 최근 일봉 전일 종가를 사용한다. 1년 차트의 `chartPreviousClose`를 전일 종가로 사용하지 않는다.

`marketTime`은 실제 거래 시각, `fetchedAt`은 수집 시각이다. 일부 종목 수집이 실패해도 그 종목의 이전 값에 `stale:true`를 붙여 보존한다. 사이트는 지연 시세·기준 시점을 표시하며 실시간 체결 데이터로 소개하지 않는다.

SEC는 8-K/10-Q/10-K/6-K 원문, DART는 관심 종목의 기업코드별 공시 전체 유형을 조회한다. DART 기업코드는 공식 ZIP을 읽어 30일 캐시한다. 본문 발췌는 회당 최대 8건, 실패한 문서는 24시간 후 재시도한다. 다운로드·압축 해제 용량을 제한하며 API 키가 포함된 요청 URL을 오류 메시지에 남기지 않는다. 뉴스는 72시간, 공시는 45일 보관한다. AI에는 최근 36시간 뉴스 최대 100건과 최근 45일 공시 최대 20건을 전달한다. 이 제한으로 일부 항목은 제목 기반 대체 표시를 유지할 수 있다.

## 위키와 일정 편집

`wiki.categories[]`에 `id`, `label`, `enabled`, `description`을 둔다. 사용 가능한 분야에는 `stages[]`, `companies[]`, `terms[]`, `sources[]`, `flow_note`를 추가한다. 미완성 분야는 `enabled:false`로 두며 탭 버튼 자체를 숨긴다.

기업은 `id/name/flag/country/ticker/stage/business/position`, 강점 두 개 `strengths`, 리스크 두 개 `risks`, `market_cap:{label,as_of,note,url}`, `sources`로 관리한다. 시가총액은 2026-12-04~06에 확인한 참고 규모로 자동 갱신되지 않는다. 기업의 사업 설명과 강점·리스크는 원문을 바탕으로 한 편집 요약이다. 공급망은 개념도이며 장비가 후공정에도 공급되고 제조 기업이 패키징을 겸하는 점을 명시한다. 기업 `ticker`가 관심 종목과 일치하면 최근 수집된 등락률을 함께 표시한다.

일정은 연준 FOMC 캘린더와 BLS의 2026년 12월 공표 일정을 2026-12-06에 확인했다. 날짜만 지정한 행사는 해당 `time_zone`의 현지일로 종료 여부를 판단하고, 시각이 지정된 발표는 정확한 발표 시각 이후 숨긴다. `time_zone`은 IANA 이름을 사용하고, 시각이 지정된 `date`에는 UTC 오프셋을 포함한다. 새 일정이 없을 때 추측하지 않고 공식 캘린더 링크를 제공한다. 실적 일정도 공식 IR에서 확인한 경우 같은 형식으로 추가한다.

## SPA·접근성·호환성

- `#overview`, `#current?domain=macro&actor=...`, `#stocks?symbol=NVDA`, `#wiki?category=semiconductors&section=terms`로 상태를 복원한다. 서버 리라이트가 필요 없다.
- 주 탭·위키 탭은 방향키/Home/End로 이동한다. 기업 미니 모달은 `<dialog>`로 포커스를 가두고 Escape/닫기/바깥 클릭으로 닫은 뒤 호출 버튼에 포커스를 돌려준다.
- 좁은 화면에서는 종목 표를 카드로, 공급망 기업 탐색을 2열 단계 목록으로 바꾼다. 색상에 더해 ▲/▼와 숫자로 등락을 구분한다. `prefers-reduced-motion`에서는 전환을 끈다.
- 구버전 `top_insights`도 읽되 실제 분석 텍스트만 남기고, 누락된 인과 설명과 내부 상태 배지는 표시하지 않는다. 새로운 필드가 없으면 실제 기사와 시세에서 대체 화면을 만든다. 다음 수집 실행은 구버전 스키마를 감지해 v2를 생성한다.
- 누락·잘못된 JSON·빈 배열·수집 실패가 다른 탭을 막지 않는다. 외부 텍스트는 HTML 이스케이프하고 출처 링크는 자격 증명 없는 HTTP(S)만 허용한다.

## 2026-12-06 품질·모바일 개정

- `assets/content-quality.mjs`의 명시적 주요 매체·공식 기관 허용 목록을 수집 직후, 보관 자료 재정리, AI 입력, 브라우저의 구버전 입력에 공통 적용한다. URL형 매체명은 소유 도메인으로 정규화한다. 비한국어/비영어·잘린 제목·홍보·CSR/광고상 수상 기사를 제외한다. 정상적인 제목 내부 말줄임과 ‘금리 인하’는 보존한다.
- `content_policy_version:3`으로 기존 분석의 재생성을 유도한다. 원문 제목은 그대로 보존하고, 생성 문장의 조사만 `assets/korean.mjs`로 교정한다.
- 거시 상태 배지는 7일 이내 코스피와 S&P500의 평균 전일 대비 등락률로 판정한다. ≤−1%는 부정, ≥+1%는 긍정, 그 사이는 중립이다. 저장된 AI의 중립 판정보다 이 기준을 우선한다.
- 발언 보드는 실제 발언 동사가 있는 제목만 허용하고 일정 예고는 제외한다. 같은 발언 기사는 묶는다. 시장 해석이 없으면 해당 요소를 숨긴다.
- 시사·주식 피드는 처음 20개 이슈, 이후 20개씩 펼친다. 펼친 아코디언을 유지한다.
- Yahoo query1 실패 시 query2에서 같은 1년 차트·메타데이터를 요청한다. 관심 종목의 낙폭이 모두 없으면 열 전체를 숨긴다. 원화 주가는 정수+원으로 표시한다.
- `assets/semiconductor-supply-chain.png`는 사용자 요청에 따라 새로 제작한 1672×941(16:9) 기술 개념도다. 기존 비공개 Google 이미지나 접근 불가능한 Windows 파일을 복제하지 않았다. 흰색·회색·차가운 파란색의 아이소메트릭 구성이다.
- `assets/lightbox.mjs`는 전체 화면 대화상자, 1~6배 확대, 두 손가락 확대, 드래그/스크롤 이동, 맞춤, Escape 및 포커스 복원을 제공한다. 이미지 로드 실패 시 카드 전체를 숨기며 기업 탐색은 유지한다. 관심 종목 기업 버튼에는 최근 수집된 등락률을 표시한다.
- 화면의 면책 문구는 푸터 한 줄로 통합했다. 근거 없는 종합 결론·정책 단계·인과 설명을 대체 문구로 채우지 않는다.

## 2026-12-07 역할별 대화·시장·학습 화면

- `.agents/skills/ui-design/SKILL.md`와 `AGENTS.md`는 기존 디자인 토큰·CSS·HTML에서 추출한 프로젝트 지침이다. 저장소에 없는 Claude 문서를 복제하지 않았다.
- `data/editorial.json`은 출처를 갖춘 10개 화두의 질문·판단·행동·반증 조건이다. `data/desk.json`은 이를 최근 7일 보도·공시·시세·일정과 연결한 생성 문서다. 사실 목록은 원문 데이터로만 만들고 Gemini는 설명과 판단을 작성한다.
- `scripts/build-desk.mjs`는 기본 `gemini-3.5-flash-lite` (`GEMINI_DESK_MODEL` 또는 `GEMINI_MODEL`로 변경 가능)로 2개 화두씩, 최대 2요청 동시 실행한다. 일시적인 API 오류와 시간 초과는 한 번 재시도한다. 근거 ID, 필수 문장, 수치를 검사하고 실패 주제는 출처가 연결된 조건별 판단으로 유지한다. `analysis_kind`로 실제 Gemini 결과를 구분한다. 입력 근거의 서명이 달라지면 이전 AI 결과를 재사용하지 않는다.
- 뉴스 보관·검색·화면 피드 범위는 7일로 늘렸다. 기존 교차 브리핑의 최근 36시간 기준은 그대로이며, 보고 화면에는 실제 확보한 자료의 시작·끝 시각을 표시한다. 수집망은 전체 국내외 뉴스를 빠짐없이 포괄하지 않으며, 국내·국제는 제목 키워드로 분류한다.
- 시장 화면은 15개 지수·금리·통화·원자재·변동성 지표를 우선하고 관심 종목 8개는 펼침 영역에 둔다. 금리는 수익률 차이×100으로 bp를 표시한다. 5·21거래일 비교는 각 자산의 실제 일봉 6·22개를 요구하며 부족하면 값을 만들지 않는다. 서로 다른 거래 시점과 선물 계약 교체의 한계를 설명창에서 밝힌다.
- `data/wiki.json`은 반도체·AI 인프라·기후테크·금융업 4개 분야, 기업 프로필 31개(중복 역할 포함), 학습 질문 8개를 담는다. 시가총액은 출처·기준일이 있는 기존 자료만 유지한다. 새 기업의 미확인 시총은 숨긴다. 장단점은 사업 구조에 대한 해석이다.
- `data/learning.json`은 클릭 설명과 보고 질문을 관리한다. 그림·이미지 확대 모듈은 사용자 요청으로 제거했다. 공급망은 HTML 흐름도에 기업 버튼을 배치하며 모바일은 세로로 읽는다. 학습 완료는 브라우저 localStorage에만 저장한다.
- `#overview?lens=trader`, `#current?scope=domestic`, `#stocks?period=week`, `#wiki?category=finance&section=study`로 필터·학습 위치를 복원한다. 메모 복사는 사용자가 버튼을 누를 때만 실행하며 클립보드 실패 시 선택 가능한 텍스트 창을 제공한다.
- 수집 워크플로는 관련 코드가 main에 반영돼도 실행해 신규 지표를 채운다. 기존 30분 주기와 수동 실행도 유지한다. 외부 서비스 오류 시 마지막 시세와 조건별 판단을 보존한다.
