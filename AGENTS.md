# Insight Board 작업 규칙

## 프로젝트와 디자인
- 정적 GitHub Pages 사이트다. RSS, Yahoo Finance, SEC EDGAR, OpenDART 수집 경로를 유지한다. 비밀키는 GitHub Actions secrets에서만 읽고 정적 파일에 기록하지 않는다.
- UI 작업 전 `.agents/skills/ui-design/SKILL.md`를 읽고 적용한다. 이 스킬은 기존 HTML/CSS에서 추출한 규칙이며 Claude 파일의 복제본이 아니다.
- 2026-12-29 다크 네이비 리서치 테마(사용자 요청): 블랙에 가까운 미드나이트 네이비 바탕(`--paper` #07090F), 콘텐츠 패널 `--surface` #111522, 시장 지표 보드 `--board` #0D1220, 활성·작은 면 `--raise` #1A2132. 글자 `--ink` #F1F3F7·`--ink-2` #BEC7D6·`--ink-3` #9299AB, 선은 흰색 8%/16%. 강조색은 샴페인 골드(`--accent` #F3C77A) 하나만 선택·지금·핵심 버튼에 쓰고, 골드로 채운 면의 글자는 `--on-accent`. 상승 #FD616A▲·하락 #6DA8FF▼. 인쇄는 tokens.css의 @media print가 밝은 지면으로 되돌린다. 구조는 2026-12-07 재설계(조간신문 지면 + 시세판) 그대로: MaruBuri는 큰 제목에만, 본문 Pretendard, 숫자 JetBrains Mono. 4px 간격 격자, 반경 태그 4·버튼 8·카드 12. 보라·그라데이션·발광·글래스모피즘 금지.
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
