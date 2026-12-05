// 교차 인사이트: [정치·정책] × [거시 지표] × [기업 공시/주가]를 묶는다. 기사 1:1 요약 금지.
// GEMINI_API_KEY가 없으면 규칙 기반(키워드 군집) 모드로 동작하고 mode: "rule"로 표시한다.
const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const DOMAINS = ['정치·정책', '거시', '기업·주가'];

const SYSTEM = `너는 한국어 시장·정책 브리핑 데스크다. 입력은 최근 36시간의 기사·공시 목록(번호가 붙음)과 시장 스냅샷이다.
기사를 하나씩 요약하지 말고, 서로 다른 영역([정치·정책], [거시], [기업·주가]) 중 최소 2개를 엮은 '교차 인사이트'를 3~6개 만든다.
규칙:
- 각 인사이트는 sources에 근거 기사 번호를 2개 이상 넣고, 그 번호의 기사들이 실제로 서로 다른 영역이어야 한다.
- 입력에 없는 사실·수치·발언·전망 수치를 만들지 않는다. 시장 스냅샷의 숫자만 인용할 수 있다.
- summary는 2~3문장, 120~220자. 무엇과 무엇이 어떻게 연결되는지(경로)를 쓴다. 투자 권유·매수/매도 표현 금지.
- 상투어(주목된다, 귀추가 주목된다, 시사하는 바가 크다, 핵심적인 역할) 금지. 엠대시 금지.
- affected_tickers는 입력 watchlist 심볼만.
- sentiment: positive | negative | mixed | neutral (해당 자산 관점).
출력 JSON: {"top_insights":[{"title":"30자 이내","domains":["정치·정책","거시"],"summary":"","affected_tickers":[""],"sentiment":"","sources":[1,5]}]}`;

async function gemini(prompt) {
  const r = await fetch(`${API}/${process.env.GEMINI_MODEL || 'gemini-flash-latest'}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.3, responseMimeType: 'application/json' } }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const t = (await r.json()).candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}';
  return JSON.parse(t.replace(/^```(json)?|```$/g, ''));
}

function snapshot(market) {
  const q = market?.quotes || [];
  return q.filter(x => x.price != null).map(x => ({ symbol: x.symbol, label: x.label, price: +x.price.toFixed(2), changePct: +x.changePct.toFixed(2) }));
}

const STOP = new Set('the a of to in and for on 기자 뉴스 오늘 관련 대해 위해 지난 이번 올해 내년 발표 전망 예정 최대 최고 하락 상승 마감 출발 기록'.split(' '));
const words = t => t.replace(/[^가-힣A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 2 && !STOP.has(w));

function ruleBased(items, watch) {
  // 서로 다른 영역의 기사를 공통 키워드로 묶는다(분석 문장은 만들지 않고 근거만 연결).
  const idx = new Map();
  items.forEach((it, i) => new Set(words(it.title)).forEach(w => { if (!idx.has(w)) idx.set(w, []); idx.get(w).push(i); }));
  const cand = [...idx.entries()].map(([w, ids]) => ({ w, ids, doms: new Set(ids.map(i => items[i].domain)) }))
    .filter(c => c.doms.size >= 2 && c.ids.length >= 3).sort((a, b) => b.doms.size - a.doms.size || b.ids.length - a.ids.length);
  const used = new Set(), out = [];
  for (const c of cand) {
    if (out.length >= 5 || used.has(c.w)) continue;
    const ids = c.ids.slice(0, 6); used.add(c.w);
    const doms = [...new Set(ids.map(i => items[i].domain))]; if (doms.length < 2) continue;
    const tickers = watch.filter(w => ids.some(i => items[i].title.includes(w.label) || items[i].ticker === w.symbol)).map(w => w.symbol);
    out.push({ title: `'${c.w}' 이슈, ${doms.join(' × ')} 동시 보도`, domains: doms, summary: `최근 36시간 '${c.w}'를 다룬 ${c.ids.length}건이 ${doms.join(', ')} 영역에서 함께 나왔다. 근거 기사를 직접 확인할 것(자동 분석 키 미설정, 규칙 기반 묶음).`, affected_tickers: tickers, sentiment: 'neutral', sources: ids });
  }
  return out;
}

export async function crossInsights({ items, market, newIds = new Set() }) {
  const cfg = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../config.json', import.meta.url), 'utf8'));
  const list = items.slice(0, 120);
  let mode = 'rule', raw;
  if (process.env.GEMINI_API_KEY) {
    const lines = list.map((it, i) => `${i + 1}. [${it.domain}] ${it.title} (${it.source || ''}${newIds.has(it.id) ? ', 신규' : ''})`).join('\n');
    const prompt = `시장 스냅샷:\n${JSON.stringify(snapshot(market))}\n\nwatchlist: ${cfg.watchlist.map(w => w.symbol + '=' + w.label).join(', ')}\n\n기사·공시:\n${lines}`;
    try { raw = (await gemini(prompt)).top_insights || []; mode = 'gemini'; } catch (e) { console.error('gemini 실패, 규칙 기반으로 대체:', e.message); }
  }
  if (!raw) raw = ruleBased(list.map(x => x), cfg.watchlist).map(x => ({ ...x, sources: x.sources.map(i => i + 1) }));
  const symbols = new Set(cfg.watchlist.map(w => w.symbol));
  // 검증: 근거 번호가 실제 목록에 있고, 근거들이 2개 이상 영역에 걸친 것만 남긴다.
  const top = raw.map(x => {
    const srcs = [...new Set((x.sources || []).map(Number))].filter(n => n >= 1 && n <= list.length).map(n => list[n - 1]);
    const doms = [...new Set(srcs.map(s => s.domain))];
    return {
      title: String(x.title || '').slice(0, 40), domains: doms.filter(d => DOMAINS.includes(d)),
      summary: String(x.summary || '').replace(/[—–]/g, ', '),
      affected_tickers: (x.affected_tickers || []).filter(t => symbols.has(t)),
      sentiment: ['positive', 'negative', 'mixed', 'neutral'].includes(x.sentiment) ? x.sentiment : 'neutral',
      sources: srcs.map(s => ({ title: s.title, url: s.url, source: s.source, domain: s.domain })),
    };
  }).filter(x => x.sources.length >= 2 && x.domains.length >= 2);
  const kst = new Date(Date.now() + 9 * 3600e3).toISOString();
  return { briefing_id: `brf-${kst.slice(0, 16).replace(/[-:T]/g, '')}`, generated_at: new Date().toISOString(), mode, market_snapshot: snapshot(market), top_insights: top, item_count: list.length };
}
