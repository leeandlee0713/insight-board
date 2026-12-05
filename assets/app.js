const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const load = p => fetch(`data/${p}?t=${Date.now()}`, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
const SVG = 'http://www.w3.org/2000/svg';
const fmt = (v, d = 2) => v == null || !isFinite(v) ? '—' : v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
const sign = v => v > 0.0001 ? 'up' : v < -0.0001 ? 'down' : 'flat';
const arrow = v => v > 0.0001 ? '▲' : v < -0.0001 ? '▼' : '–';
const pct = v => `${arrow(v)} ${fmt(Math.abs(v), 2)}%`;
const kst = t => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const SENT = { positive: '긍정', negative: '부정', mixed: '혼재', neutral: '중립' };

const [cfg, market, briefing, items] = await Promise.all([fetch('config.json').then(r => r.json()), load('market.json'), load('briefing.json'), load('items.json')]);
const quotes = new Map((market?.quotes || []).map(q => [q.symbol, q]));
$('#stamp').textContent = market ? `시세 ${kst(market.updatedAt)} · 브리핑 ${briefing ? kst(briefing.generated_at) : '—'} 기준` : '데이터 수집 전';

// ---------- 1단 KPI ----------
function spark(series) {
  const w = 160, h = 28, ys = series.map(p => p[1]);
  if (ys.length < 2) return '';
  const min = Math.min(...ys), max = Math.max(...ys), sx = i => (i / (ys.length - 1)) * w, sy = v => h - 2 - ((v - min) / (max - min || 1)) * (h - 4);
  const d = ys.map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="#cbd5e1" stroke-width="1.5" vector-effect="non-scaling-stroke"/><circle cx="${sx(ys.length - 1)}" cy="${sy(ys.at(-1))}" r="2.5" fill="var(--ink)"/></svg>`;
}
$('#kpis').innerHTML = cfg.indices.map(i => {
  const q = quotes.get(i.symbol);
  if (!q) return `<div class="kpi"><span class="kpi-label">${esc(i.label)}</span><span class="kpi-value">—</span></div>`;
  const d = i.unit === '%' ? 3 : i.symbol === 'KRW=X' ? 1 : 2;
  return `<div class="kpi"><span class="kpi-label">${esc(i.label)}</span><span class="kpi-value num">${fmt(q.price, d)}</span><span class="kpi-delta num ${sign(q.changePct)}">${pct(q.changePct)}</span>${spark(q.series || [])}</div>`;
}).join('');

// ---------- 2단 인사이트 ----------
const ins = briefing?.top_insights || [];
$('#ins-meta').textContent = briefing ? `${ins.length}개 · ${briefing.mode === 'gemini' ? 'AI 교차 분석' : '규칙 기반 묶음'} · 기사 ${briefing.item_count}건 검토` : '';
// 근거 기사를 영역별로 번갈아 보여 준다(교차 근거가 첫 화면에 보이도록).
const mix = src => { const by = {}; src.forEach(s => (by[s.domain] ||= []).push(s)); const qs = Object.values(by), out = []; for (let i = 0; out.length < src.length; i++) qs.forEach(q => q[i] && out.push(q[i])); return out; };
const label = new Map(cfg.watchlist.map(w => [w.symbol, w.label]));
$('#insights').innerHTML = ins.length ? ins.map(x => `<li class="ins">
  <div class="ins-doms">${x.domains.map(d => `<b>${esc(d)}</b>`).join(' × ')}</div>
  <h3>${esc(x.title)}</h3>
  <p>${esc(x.summary)}</p>
  <div class="ins-foot"><span>관점 <span class="sent">${SENT[x.sentiment] || '중립'}</span></span>${x.affected_tickers.length ? `<span>관련 종목 ${x.affected_tickers.map(t => esc(label.get(t) || t)).join(', ')}</span>` : ''}</div>
  <ul class="ins-src">${mix(x.sources).slice(0, 4).map(s => `<li>${esc(s.domain)} · <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> <span class="meta">${esc(s.source || '')}</span></li>`).join('')}</ul>
</li>`).join('') : `<li class="empty">아직 교차 인사이트가 없습니다. 다음 수집(30분 주기) 후 표시됩니다.</li>`;

// ---------- 차트 1: 관심 종목 등락률 (수평 막대, 0 기준) ----------
function bars() {
  const rows = cfg.watchlist.map(w => ({ label: w.label, v: quotes.get(w.symbol)?.changePct })).filter(r => r.v != null).sort((a, b) => b.v - a.v);
  if (!rows.length) return '<p class="empty">시세 없음</p>';
  // 축은 항상 0을 포함한다. 라벨은 왼쪽, 값은 오른쪽 고정 열(우측 정렬)에 직접 표기.
  const W = 440, rowH = 26, L = 104, R = 64, H = rows.length * rowH + 8;
  const lo = Math.min(0, ...rows.map(r => r.v)), hi = Math.max(0, ...rows.map(r => r.v));
  const sx = v => L + (v - lo) / (hi - lo || 1) * (W - L - R), x0 = sx(0);
  const g = rows.map((r, i) => {
    const y = 4 + i * rowH, a = sx(Math.min(0, r.v)), b = sx(Math.max(0, r.v));
    return `<text x="${L - 10}" y="${y + 16}" text-anchor="end" class="lbl">${esc(r.label)}</text>
      <rect x="${a.toFixed(1)}" y="${y + 5}" width="${Math.max(b - a, 1).toFixed(1)}" height="14" fill="${r.v >= 0 ? 'var(--up)' : 'var(--down)'}"/>
      <text x="${W}" y="${y + 16}" text-anchor="end" class="val ${sign(r.v)}" fill="currentColor">${arrow(r.v)} ${fmt(Math.abs(r.v))}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="관심 종목 전일 대비 등락률"><line x1="${x0}" x2="${x0}" y1="0" y2="${H}" stroke="var(--ink)" stroke-width="1"/>${g}</svg>`;
}
$('#bars').innerHTML = bars();

// ---------- 차트 2: 한 달 흐름 (첫날=100, 직접 라벨) ----------
function lines() {
  const pick = [['^KS11', '코스피', 'var(--oi-1)'], ['^GSPC', 'S&P 500', 'var(--oi-2)'], ['KRW=X', '원/달러', '#cbd5e1']];
  const ser = pick.map(([s, n, c]) => ({ n, c, pts: (quotes.get(s)?.series || []).map(([t, v], _, a) => [t, v / a[0][1] * 100]) })).filter(s => s.pts.length > 2);
  if (!ser.length) return '<p class="empty">시세 없음</p>';
  const W = 440, H = 200, L = 34, R = 74, T = 10, B = 22;
  const ts = ser.flatMap(s => s.pts.map(p => p[0])), vs = ser.flatMap(s => s.pts.map(p => p[1]));
  const t0 = Math.min(...ts), t1 = Math.max(...ts), lo = Math.floor(Math.min(...vs) - 0.5), hi = Math.ceil(Math.max(...vs) + 0.5);
  const sx = t => L + (t - t0) / (t1 - t0 || 1) * (W - L - R), sy = v => T + (hi - v) / (hi - lo || 1) * (H - T - B);
  const grid = [lo, 100, hi].filter((v, i, a) => a.indexOf(v) === i).map(v => `<line x1="${L}" x2="${W - R}" y1="${sy(v)}" y2="${sy(v)}" stroke="${v === 100 ? 'rgba(20,20,19,.35)' : 'rgba(20,20,19,.10)'}"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="val">${v}</text>`).join('');
  // 직접 라벨 겹침 방지
  const ends = ser.map(s => ({ s, y: sy(s.pts.at(-1)[1]) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
  const paths = ser.map(s => `<path d="${s.pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join('')}" fill="none" stroke="${s.c}" stroke-width="${s.c.startsWith('#cb') ? 1.5 : 2}"/>`).join('');
  const labels = ends.map(e => `<text x="${W - R + 6}" y="${e.y + 4}" class="lbl">${esc(e.s.n)} <tspan class="val">${fmt(e.s.pts.at(-1)[1], 1)}</tspan></text>`).join('');
  const dates = [t0, t1].map((t, i) => `<text x="${sx(t)}" y="${H - 4}" text-anchor="${i ? 'end' : 'start'}">${new Date(t).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="코스피, S&P 500, 원/달러 한 달 지수화 추이">${grid}${paths}${labels}${dates}</svg>`;
}
$('#lines').innerHTML = lines();

// ---------- 3단 상세 표 + 드로어 ----------
const filings = (items || []).filter(i => i.kind === 'filing').sort((a, b) => b.published - a.published);
const tbody = $('#watch tbody');
tbody.innerHTML = cfg.watchlist.map(w => {
  const q = quotes.get(w.symbol), s = q?.series || [];
  const m1 = s.length > 1 ? (s.at(-1)[1] / s[0][1] - 1) * 100 : null;
  const f = filings.find(x => x.ticker === w.symbol);
  const cur = q ? (q.currency === 'KRW' ? fmt(q.price, 0) + '원' : '$' + fmt(q.price)) : '—';
  return `<tr data-sym="${esc(w.symbol)}" tabindex="0" aria-expanded="false"><td>${esc(w.label)}</td><td class="num">${cur}</td><td class="num ${q ? sign(q.changePct) : ''}">${q ? pct(q.changePct) : '—'}</td><td class="num ${m1 == null ? '' : sign(m1)}">${m1 == null ? '—' : pct(m1)}</td><td>${f ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.title.replace(w.label + ' ', ''))}</a> <span class="meta">${new Date(f.published).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</span>` : '<span class="meta">없음</span>'}</td></tr>`;
}).join('');
function toggle(tr) {
  const open = tr.nextElementSibling?.classList.contains('drawer');
  tbody.querySelectorAll('.drawer').forEach(d => { d.previousElementSibling.setAttribute('aria-expanded', 'false'); d.remove(); });
  if (open) return;
  const w = cfg.watchlist.find(x => x.symbol === tr.dataset.sym);
  const rel = (items || []).filter(i => i.ticker === w.symbol || i.title.includes(w.label)).sort((a, b) => (b.published || 0) - (a.published || 0)).slice(0, 6);
  const row = document.createElement('tr'); row.className = 'drawer';
  row.innerHTML = `<td colspan="5">${rel.length ? `<ul>${rel.map(i => `<li><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a> <span class="meta">${esc(i.source || '')} · ${kst(i.published || i.firstSeen)}</span></li>`).join('')}</ul>` : '<span class="meta">최근 72시간 관련 공시·기사 없음</span>'}</td>`;
  tr.after(row); tr.setAttribute('aria-expanded', 'true');
}
tbody.addEventListener('click', e => { if (e.target.closest('a')) return; const tr = e.target.closest('tr[data-sym]'); if (tr) toggle(tr); });
tbody.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-sym]')) { e.preventDefault(); toggle(e.target); } });

// ---------- 최근 시그널 ----------
$('#signals').innerHTML = (items || []).slice(0, 80).map(i => `<div class="sig"><time>${kst(i.published || i.firstSeen)}</time><span>${esc(i.domain)}</span><a href="${esc(i.url)}" target="_blank" rel="noopener">${esc(i.title)}</a></div>`).join('') || '<p class="empty">수집 전</p>';
