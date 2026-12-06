# Insight Board 작업 규칙

## 프로젝트와 디자인
- 정적 GitHub Pages 사이트다. RSS, Yahoo Finance, SEC EDGAR, OpenDART 수집 경로를 유지한다. 비밀키는 GitHub Actions secrets에서만 읽고 정적 파일에 기록하지 않는다.
- UI 작업 전 `.agents/skills/ui-design/SKILL.md`를 읽고 적용한다. 이 스킬은 기존 HTML/CSS에서 추출한 규칙이며 Claude 파일의 복제본이 아니다.
- 따뜻한 종이 배경·잉크·형광 노랑 강조 하나·1px 선, MaruBuri 제목·Pretendard 본문·JetBrains Mono 숫자, 왼쪽 정렬, 8px 간격 체계를 유지한다. 상승 빨강▲·하락 파랑▼.
- 역할 원고(`data/roles.json`, `data/editorial.json`, `data/explain.json`)는 근거표 `facts`(F번호)에 있는 숫자만 쓴다. 매주 사실을 다시 확인해 `reviewed_at`을 갱신한다. 30분마다 도는 Gemini는 화두별 `today_note` 한 문장만 덧붙인다. 강한 그림자·그라데이션·장식 이모지·중복 대제목을 넣지 않는다.
- 숫자는 단위와 기준 시각을 표시한다. 색과 ▲▼를 병행하고 원화는 정수, 금리 변화는 bp로 표기한다.
- 360~420px에서 문서 가로 넘침이 없어야 한다. 클릭 설명, 키보드 접근, 모달 포커스 복원, reduced-motion을 지원한다.
- 쉬운 한국어로 사실·분석·가설을 구분한다. 근거 없는 인과·정책 단계·시총·미래 일정을 만들지 않는다. 비어 있는 분석 블록과 개발자 상태 문구는 숨긴다.

## 변경과 검증
- 수정 전에 파일 목록과 계획을 간단히 설명한다. 작업 브랜치에서 구현하고 `npm run check`, `npm run test:browser`를 통과시킨다.
- 데이터 스키마 변경은 구버전·빈 데이터·수집 실패를 처리한다. 생성 자료의 출처와 생성 시간을 보존한다.
- PR에서 변경·검증·제약을 기록하고 CI 통과 후 병합한다. 이미 사용자에게 승인된 병합·배포는 재확인하지 않는다.
- 병합 직전 최신 main을 반영한다. 수집 봇과 다른 작업자의 변경을 보존하고 force push를 하지 않는다. 충돌은 양쪽 의도를 검토한다.
- Pages 배포 성공과 실제 운영 파일을 확인한다. 배포되지 않았거나 검증되지 않은 내용을 완료라고 보고하지 않는다.
