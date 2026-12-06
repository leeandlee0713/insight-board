import { fixKoreanParticles } from "./korean.mjs";
export const CONTENT_POLICY_VERSION = 3;
// Explicit publishers and owned domains. Aggregator URLs never grant publisher trust.
const PUBLISHERS = [
  ["연합뉴스", "연합뉴스|Yonhap", "yna.co.kr"],
  ["연합뉴스TV", "연합뉴스TV", "yonhapnewstv.co.kr"],
  ["연합인포맥스", "연합인포맥스", "einfomax.co.kr"],
  ["뉴스1", "뉴스1|News1", "news1.kr"],
  ["뉴시스", "뉴시스|NEWSIS", "newsis.com"],
  ["한국경제", "한국경제|한경|Hankyung", "hankyung.com"],
  ["한국경제TV", "한국경제TV", "wowtv.co.kr"],
  ["매일경제", "매일경제|매일경제 마켓|매일경제마켓|MK", "mk.co.kr"],
  ["서울경제", "서울경제", "sedaily.com"],
  ["서울경제TV", "서울경제TV", "sentv.co.kr"],
  ["머니투데이", "머니투데이", "mt.co.kr"],
  ["MTN", "MTN|머니투데이방송", "mtn.co.kr"],
  ["이데일리", "이데일리", "edaily.co.kr"],
  ["조선비즈", "조선비즈|Chosunbiz", "biz.chosun.com"],
  ["파이낸셜뉴스", "파이낸셜뉴스", "fnnews.com"],
  ["헤럴드경제", "헤럴드경제", "heraldcorp.com"],
  ["아시아경제", "아시아경제", "asiae.co.kr"],
  ["이투데이", "이투데이", "etoday.co.kr"],
  ["아주경제", "아주경제", "ajunews.com"],
  ["뉴스핌", "뉴스핌", "newspim.com"],
  ["비즈워치", "비즈워치|비즈니스워치", "bizwatch.co.kr"],
  ["조선일보", "조선일보", "chosun.com"],
  ["중앙일보", "중앙일보|The JoongAng", "joongang.co.kr"],
  ["동아일보", "동아일보", "donga.com"],
  ["한겨레", "한겨레", "hani.co.kr"],
  ["경향신문", "경향신문", "khan.co.kr"],
  ["한국일보", "한국일보", "hankookilbo.com"],
  ["세계일보", "세계일보", "segye.com"],
  ["문화일보", "문화일보", "munhwa.com"],
  ["국민일보", "국민일보", "kmib.co.kr"],
  ["서울신문", "서울신문", "seoul.co.kr"],
  ["KBS", "KBS|KBS뉴스", "kbs.co.kr"],
  ["MBC", "MBC|MBC뉴스", "imbc.com"],
  ["SBS", "SBS|SBS뉴스", "sbs.co.kr"],
  ["SBS Biz", "SBS Biz|SBSBiz", "biz.sbs.co.kr"],
  ["JTBC", "JTBC|JTBC뉴스", "jtbc.co.kr"],
  ["YTN", "YTN", "ytn.co.kr"],
  ["전자신문", "전자신문", "etnews.com"],
  ["디지털타임스", "디지털타임스", "dt.co.kr"],
  ["Reuters", "Reuters|로이터", "reuters.com"],
  ["Bloomberg", "Bloomberg|블룸버그", "bloomberg.com"],
  ["CNBC", "CNBC", "cnbc.com"],
  ["Financial Times", "Financial Times|파이낸셜타임스", "ft.com"],
  [
    "Wall Street Journal",
    "Wall Street Journal|The Wall Street Journal|WSJ",
    "wsj.com",
  ],
  ["BBC", "BBC|BBC News", "bbc.com|bbc.co.uk"],
  ["AP", "AP|AP News|Associated Press", "apnews.com"],
  ["Federal Reserve", "Federal Reserve|연준", "federalreserve.gov"],
  ["한국은행", "한국은행", "bok.or.kr"],
  ["BLS", "BLS", "bls.gov"],
  ["SEC", "SEC|SEC EDGAR", "sec.gov"],
  ["OpenDART", "OpenDART|DART|전자공시", "dart.fss.or.kr|opendart.fss.or.kr"],
];
const blocked =
  /vietnam\.vn|위키트리|wikitree|브런치|brunch|프리미엄콘텐츠|premium\.naver|네이버 프리미엄/i;
function host(value) {
  try {
    return new URL(
      /^www\./i.test(value) ? `https://${value}` : value,
    ).hostname.toLowerCase();
  } catch {
    return "";
  }
}
export function normalizePublisher(raw = "", url = "") {
  if (blocked.test(`${raw} ${url}`)) return "";
  const label = String(raw).trim();
  const named = PUBLISHERS.find(([, aliases]) =>
    aliases.split("|").some((a) => a.toLowerCase() === label.toLowerCase()),
  );
  if (named) return named[0];
  const domain = host(label) || host(url);
  return (
    PUBLISHERS.flatMap(([name, , ds]) => ds.split("|").map((d) => [name, d]))
      .sort((a, b) => b[1].length - a[1].length)
      .find(([, d]) => domain === d || domain.endsWith(`.${d}`))?.[0] || ""
  );
}
export function isCompleteHeadline(title) {
  if (!title || /(?:⋯|…|\.{3})[\s'"’”]*$/.test(title)) return false;
  if (/\[[^\]]*$|【[^】]*$/.test(title)) return false;
  return !/(?:\s하|발표하|강조하|확인하|결정하|추진하|전망하|공개하)$/.test(
    title.trim(),
  );
}
export function isSupportedLanguage(title) {
  const letters = title.match(/\p{L}/gu) || [];
  if (!letters.length) return false;
  const hangul = (title.match(/[가-힣]/g) || []).length;
  if (hangul / letters.length >= 0.2) return true;
  if (
    /[\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Devanagari}]/u.test(
      title,
    )
  )
    return false;
  if (/[ăâđêôơưıİğşĞŞ]|\b(?:của|và|với|için|olarak)\b/i.test(title))
    return false;
  return (title.match(/[a-z]/gi) || []).length / letters.length >= 0.9;
}
export function isPromotional(title) {
  if (
    /\[광고\]|구독 이벤트|연말 페스타|고객 혜택|경품 증정|캠페인.*(?:대상|참여|광고)|(?:광고|어워드).*(?:수상|관왕)|(?:CSR|사회공헌|봉사활동|기부금 전달|장학금 전달|나눔 행사|기탁식)|더 무빙 룸/i.test(
      title,
    )
  )
    return true;
  return (
    /시장|군수|구청장|시의원|도의원|지자체/.test(title) &&
    /표창|격려 방문|기탁|홍보|협약식|봉사|수상/.test(title)
  );
}
export function filterNewsItems(input) {
  return (Array.isArray(input) ? input : []).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    if (item.kind === "filing") return [item];
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const source = normalizePublisher(item.source, item.source_url || item.url);
    return source &&
      !["SEC", "OpenDART"].includes(source) &&
      isCompleteHeadline(title) &&
      isSupportedLanguage(title) &&
      !isPromotional(title)
      ? [{ ...item, source }]
      : [];
  });
}
export function isSpeechHeadline(title) {
  if (
    /주간.*(?:일정|전망)|이번 주.*일정|발언 예정|발언 일정|연설 예정|경제 캘린더/.test(
      title,
    )
  )
    return false;
  return /발언|언급|예고|강조|밝[혀혔힌]|말[했하]|경고|촉구|성명|says|said|warns|stated/i.test(
    title,
  );
}
export function issueTopic(title) {
  const t = String(title);
  if (/관세|tariff/i.test(t) && /300\s*%/.test(t))
    return ["us-tariff-300", "미국 300% 관세"];
  if (/정기예금|예금\s*금리/.test(t))
    return ["bank-deposit-rate", "은행 정기예금 금리"];
  if (
    /연준|파월|FOMC|Federal Reserve/i.test(t) &&
    /금리|rate|통화정책/i.test(t)
  )
    return ["fed-rate", "연준 금리"];
  if (/한국은행|한은/.test(t) && /금리/.test(t))
    return ["bok-rate", "한국은행 기준금리"];
  if (/반도체|chip/i.test(t) && /관세|tariff/i.test(t))
    return ["chip-tariff", "반도체 관세"];
  if (/반도체/.test(t) && /세액공제|지원법/.test(t))
    return ["chip-tax", "반도체 세액공제"];
  if (/원.?달러|달러.?원/.test(t) && /환율/.test(t))
    return ["usd-krw", "원/달러 환율"];
  if (/OPEC/i.test(t) && /감산|증산|유가/.test(t))
    return ["opec-oil", "OPEC 원유 공급"];
  return null;
}
export function sameIssue(a, b) {
  const x = issueTopic(a),
    y = issueTopic(b);
  if (!x || x[0] !== y?.[0]) return false;
  // Contradictory tariff rates must not be coalesced. Deposit offers may differ in rate.
  if (/tariff/.test(x[0])) {
    const p = a.match(/\d+(?:\.\d+)?\s*%/g) || [],
      q = b.match(/\d+(?:\.\d+)?\s*%/g) || [];
    if (p.length && q.length && !p.some((v) => q.includes(v))) return false;
  }
  return true;
}
export const newsPriority = (title) =>
  /관세|기준금리|FOMC|연준|실적|영업이익|환율|물가|반도체|고용|전쟁|tariff|earnings|inflation/i.test(
    title,
  )
    ? 2
    : 1;
const filler =
  /자동 분석 키 미설정|규칙 기반 묶음|구버전 분석|단계 미확인|근거 확인 중|기사 원문에서|AI 판정.*대기|분석.*대기|확인하세요|확인 중입니다|확보하지 못|근거 부족|인과관계.*아직|자동 인과 분석|공통 주제로 묶은|관련 보도 주제이며|제목에서 포착한/;
export function cleanAnalysisText(value, max = 600) {
  const s = typeof value === "string" ? value.trim().slice(0, max) : "";
  return filler.test(s) ? "" : fixKoreanParticles(s);
}
export function cleanDriverTag(value) {
  const s = cleanAnalysisText(value, 40);
  return !s ||
    /^(?:산업 관련|관련 보도|근거 대기|실적 관련|정책 관련|투자 관련|기타|미확인|없음|—)$/.test(
      s,
    )
    ? ""
    : [...s].slice(0, 10).join("");
}
export function specificDriverTag(title) {
  if (/10-Q/i.test(title) && /지연|delay/i.test(title)) return "10-Q 공시지연";
  if (/관세/.test(title) && /외인|외국인/.test(title) && /매도/.test(title))
    return "관세·외인매도";
  if (/HBM/i.test(title) && /수주|공급계약/.test(title)) return "HBM 공급계약";
  if (/실적|영업이익/.test(title) && /상회|서프라이즈/.test(title))
    return "실적 예상상회";
  if (/실적|영업이익/.test(title) && /하회|쇼크/.test(title))
    return "실적 예상하회";
  if (/자사주/.test(title) && /소각/.test(title)) return "자사주 소각";
  if (/수출/.test(title) && /통제|규제/.test(title)) return "수출 통제";
  return "";
}
