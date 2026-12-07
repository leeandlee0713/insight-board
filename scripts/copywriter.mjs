// 원고 작성기: content/copy-request.json의 과제를 Gemini로 차례로 실행해 out/<id>.json에 저장한다.
// GitHub Actions(copy/** 브랜치 push)에서만 돈다. 키는 secrets에서만 읽고 결과 파일에 남기지 않는다.
import fs from "node:fs/promises";
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) throw new Error("GEMINI_API_KEY 없음");
const API = "https://generativelanguage.googleapis.com/v1beta";
const req = JSON.parse(await fs.readFile("content/copy-request.json", "utf8"));
await fs.mkdir("out", { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 사용 가능한 모델 목록(이름·지원 기능만 기록)
try {
  const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": KEY } });
  const j = await r.json();
  await fs.writeFile("out/_models.json", JSON.stringify((j.models || []).map((m) => ({ name: m.name, display: m.displayName, methods: m.supportedGenerationMethods, thinking: m.thinking, input: m.inputTokenLimit, output: m.outputTokenLimit })), null, 1));
} catch (e) { console.log("models 실패", e.message); }

function extractJSON(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("JSON 파싱 실패");
}

async function call(task, model) {
  const gen = { temperature: task.temperature ?? 0.4, maxOutputTokens: task.maxOutputTokens ?? 32768 };
  if (!task.search) gen.responseMimeType = "application/json";
  if (task.thinking) gen.thinkingConfig = { thinkingLevel: task.thinking };
  const body = {
    systemInstruction: { parts: [{ text: (req.system || "") + "\n" + (task.system || "") }] },
    contents: [{ role: "user", parts: [{ text: task.prompt + (task.search ? "\n\n출력은 설명 없이 JSON 하나만 쓴다." : "") }] }],
    generationConfig: gen,
  };
  if (task.search) body.tools = [{ google_search: {} }];
  const r = await fetch(`${API}/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${(j.error?.message || "").slice(0, 600)} ${JSON.stringify(j.error?.details || []).slice(0, 900)}`);
  const c = j.candidates?.[0];
  const text = (c?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
  if (c?.finishReason && c.finishReason !== "STOP") throw new Error("finish " + c.finishReason + " len " + text.length);
  const data = extractJSON(text);
  const g = c?.groundingMetadata;
  return {
    model,
    data,
    grounding: g ? { queries: g.webSearchQueries || [], sources: (g.groundingChunks || []).map((x) => ({ title: x.web?.title, uri: x.web?.uri })) } : null,
    usage: j.usageMetadata,
  };
}

const only = req.only || (process.env.COPY_ONLY ? process.env.COPY_ONLY.split(",") : null);
for (let task of req.tasks) {
  if (only && !only.includes(task.id)) continue;
  const models = [...(task.models || req.models || [task.model || req.model]), ...(task.fallback || req.fallback || [])].filter(Boolean);
  const errors = [];
  let done = null;
  for (const model of models) {
    const tries = model.includes("neon") ? 1 : task.attempts || 4;
    for (let a = 0; a < tries && !done; a++) {
      try {
        done = await call(task, model);
      } catch (e) {
        if (/thinking/i.test(e.message) && task.thinking) { console.log("thinkingLevel 미지원, 끄고 재시도"); task = { ...task, thinking: null, _nothink: true }; }
        errors.push(`${model}#${a}: ${e.message}`);
        console.log(task.id, model, a, e.message);
        await sleep(/429|quota|RESOURCE/i.test(e.message) ? 40000 : 15000);
      }
    }
    if (done) break;
  }
  await fs.writeFile(`out/${task.id}.json`, JSON.stringify(done ? { ...done, errors } : { failed: true, errors }, null, 1));
  console.log(task.id, done ? "완료 " + done.model : "실패");
  await sleep(req.gap_ms ?? 13000);
}
