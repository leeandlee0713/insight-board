# Insight Board 작업 규칙

## 프로젝트와 디자인
- 정적 GitHub Pages 사이트다. RSS, Yahoo Finance, SEC EDGAR, OpenDART 수집 경로를 유지한다. 비밀키는 GitHub Actions secrets에서만 읽고 정적 파일에 기록하지 않는다.
- UI 작업 전 `.agents/skills/ui-design/SKILL.md`를 읽고 적용한다. 이 스킬은 기존 HTML/CSS에서 추출한 규칙이며 Claude 파일의 복제본이 아니다.
- 고대비 흰 바탕·진한 잉크, 화면별 대표 색(오늘 주황·트레이더 파랑·비서관 빨강·학생 초록·사전 청록)과 형광 노랑 강조, MaruBuri 제목·Pretendard 본문·JetBrains Mono 숫자, 왼쪽 정렬, 8px 간격 체계를 유지한다. 상승 빨강▲·하락 파랑▼. 보라·그라데이션 금지.
- 펼침·패널·설명 창은 한 번에 하나만 열리고, 다른 버튼이나 바깥을 누르면 닫힌다(`data-toggle`/`data-panel`, `details.excl`).
- 역할 원고(`data/roles.json`, `data/editorial.json`, `data/explain.json`)는 근거표 `data/facts.json`(F·G 번호)에 있는 숫자만 쓴다. 원고는 `copy/**` 브랜치에 `content/copy-request.json`을 올려 Actions의 `scripts/copywriter.mjs`로 쓴다(모델 순서 gemini-4-neon 추론 보통 → gemini-4-hydrogen → gemini-3.5-flash). 매주 사실을 다시 확인해 `reviewed_at`을 갱신한다.
- 수집 봇은 6시간마다 돈다. Gemini는 화두별 `today_note` 한 문장만 덧붙이고, 하루 한 번 `scripts/review-issues.mjs`가 쟁점(`data/issues.json`)을 최대 3개씩 바꿀지 검토한다. 강한 그림자·그라데이션·장식 이모지·중복 대제목을 넣지 않는다.
- 숫자는 단위와 기준 시각을 표시한다. 색과 ▲▼를 병행하고 원화는 정수, 금리 변화는 bp로 표기한다.
- 360~420px에서 문서 가로 넘침이 없어야 한다. 클릭 설명, 키보드 접근, 모달 포커스 복원, reduced-motion을 지원한다.
- 쉬운 한국어로 사실·분석·가설을 구분한다. 근거 없는 인과·정책 단계·시총·미래 일정을 만들지 않는다. 비어 있는 분석 블록과 개발자 상태 문구는 숨긴다.

## 변경과 검증
- 수정 전에 파일 목록과 계획을 간단히 설명한다. 작업 브랜치에서 구현하고 `npm run check`, `npm run test:browser`를 통과시킨다.
- 데이터 스키마 변경은 구버전·빈 데이터·수집 실패를 처리한다. 생성 자료의 출처와 생성 시간을 보존한다.
- PR에서 변경·검증·제약을 기록하고 CI 통과 후 병합한다. 이미 사용자에게 승인된 병합·배포는 재확인하지 않는다.
- 병합 직전 최신 main을 반영한다. 수집 봇과 다른 작업자의 변경을 보존하고 force push를 하지 않는다. 충돌은 양쪽 의도를 검토한다.
- Pages 배포 성공과 실제 운영 파일을 확인한다. 배포되지 않았거나 검증되지 않은 내용을 완료라고 보고하지 않는다.
