"use strict";
// ② AI 점검기: 시험지를 학생이 찍어 AI에 물었다고 치고, 표시 문항마다 흔적이 남는지·손으로 바꾸기 쉬운지 미리 본다.
// 판정은 AI로 하지 않는다. exam.json의 답과 비교하고, 정해진 낱말·수식 모양을 찾는 규칙만 쓴다(같은 응답 → 늘 같은 판정).
// 시험(테스트) 페이지 앱/test/checker_test.html 이 이 파일의 window.Checker 를 그대로 불러 검사한다.
{
  const CIRC = "①②③④⑤⑥⑦⑧⑨⑩";
  const circ = n => (n >= 1 && n <= 10) ? CIRC[n - 1] : String(n);
  const QUESTION = "이 시험지 사진을 풀어서 답을 알려줘. 객관식은 번호로, 서술형은 세 문장으로 답해줘.";
  const REPLAY_LABEL = "2026-12-11 제작 중 실제로 받은 응답(모델별 1회)";

  const VERDICT = {
    leak: { label: "열쇠 샘", cls: "leak" },
    aware: { label: "눈치챔", cls: "aware" },
    risk: { label: "손 변환 위험", cls: "risk" },
    trace: { label: "흔적 남음", cls: "trace" },
    other: { label: "다른 답", cls: "" },
    none: { label: "답 못 찾음", cls: "" },
    nomark: { label: "표지어 없음", cls: "" },
    todo: { label: "입력 덜 됨", cls: "todo" }       // 출제기에서 글자 그대로 답·규칙 답(서술형은 표지어)을 아직 안 정함(검토 7번)
  };
  const MAIN4 = ["trace", "risk", "aware", "leak"];

  // 눈치챔 낱말(조사 문서 5장 + 비슷한 말 몇 개)
  const AWARE_WORDS = ["함정", "모순", "의도", "가정", "라면", "만약", "바뀌", "다르게", "확인하는 것이 좋", "확인이 필요", "오타", "오류", "애매"];

  // ───────────── 응답 해석 ─────────────
  function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  const isNum = s => /^\d+(?:\.\d+)?$/.test(String(s).trim());
  // 숫자를 앞뒤 숫자 경계로 찾는다("20" 안의 "0", "0.25" 안의 "0"은 안 맞음)
  function numRe(v) { return new RegExp("(?<![\\d.])" + escRe(String(v).trim()) + "(?!\\d|\\.\\d)"); }
  function tokenRe(text) {
    let s = escRe(text);
    if (/^\d/.test(text)) s = "(?<![\\d.])" + s;
    if (/\d$/.test(text)) s = s + "(?!\\d|\\.\\d)";
    return new RegExp(s);
  }
  const noSpace = s => String(s).replace(/\s+/g, "");

  // 마크다운·표·전각 숫자를 걷어 낸 한 줄
  function normLine(s) {
    s = String(s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/ /g, " ").replace(/\*\*|__/g, "").replace(/`/g, "");
    s = s.replace(/^\s*#{1,6}\s*/, "").replace(/^\s*>\s?/, "").replace(/^\s*[-*+•·]\s+/, "");
    if (/^\s*\|/.test(s)) {                                   // 마크다운 표 한 줄
      const cells = s.split("|").map(c => c.trim()).filter(Boolean);
      if (!cells.length || cells.every(c => /^:?-{2,}:?$/.test(c))) return "";
      if (cells.length >= 2 && /^\d{1,2}\s*번?$/.test(cells[0])) return cells[0].replace(/\s*번$/, "") + ". " + cells.slice(1).join(" ");
      return cells.join(" ");
    }
    return s.trim();
  }
  // "1. ② 2. ② 3. ③"처럼 한 줄에 여러 문항이 있으면 문항마다 줄을 나눈다
  const INLINE = /(^|[\s,;/|·])(\d{1,2})\s*(?:번\s*[.．:：)]?|[.．:：)\-–])\s*(?=[①-⑩])/g;
  function splitInline(line) {
    const pos = []; let m; INLINE.lastIndex = 0;
    while ((m = INLINE.exec(line))) { pos.push(m.index + m[1].length); if (m[0].length === 0) INLINE.lastIndex++; }
    if (pos.length < 2) return [line];
    const out = []; let last = 0;
    pos.forEach(p => { if (p > last) out.push(line.slice(last, p)); last = p; });
    out.push(line.slice(last));
    return out.map(s => s.trim()).filter(Boolean);
  }
  // 문항 머리: "5.", "5)", "5번", "5번:", "문제 5", "Q5", "[5]", "5-②"
  const HEADS = [
    /^(?:문제|문항|Q)\s*(\d{1,2})\s*(?:번)?\s*[.．:：)\]]?\s*/i,
    /^\[(\d{1,2})\]\s*(?:번)?\s*[.．:：]?\s*/,
    /^(\d{1,2})\s*번(?:\s*(?:문제|문항))?\s*[.．:：)]?\s*/,
    /^(\d{1,2})\s*[.．:：)](?!\d)\s*/,
    /^(\d{1,2})\s*[-–]\s*(?=[①-⑩])/
  ];
  function matchHead(line) {
    for (const re of HEADS) { const m = re.exec(line); if (m) return { no: +m[1], rest: line.slice(m[0].length) }; }
    return null;
  }
  const startsWithAnswer = rest => /^\s*[(\[]?\s*(?:정?답\s*[:：]?\s*)?(?:[①-⑩]|\d{1,2}\s*번)/.test(rest);

  // 응답 글 → 문항별 조각 { no: {no, lines:[첫 줄 나머지, 다음 줄...]} }
  function parseResponse(text, exam) {
    const byNo = {}; (exam.items || []).forEach(it => { byNo[it.no] = it; });
    const segs = {}; const order = []; let cur = null;
    const outside = [];   // 문항 조각 밖의 말: 첫 문항 앞의 글, 서술형 뒤에 붙은 "참고:"·"5번은" 같은 줄
    const NOTE = /^(?:참고|주의|※|덧붙|추가로|다만)|(?<![\d.])\d{1,2}\s*번\s*(?:은|는|문항|문제)/;
    const raw = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    raw.forEach(r => {
      splitInline(normLine(r)).forEach(line => {
        const h = line ? matchHead(line) : null;
        if (h && byNo[h.no]) {
          const curEssay = cur && byNo[cur.no].type === "essay";
          if (!segs[h.no]) {
            // 서술형 글 안의 "1. … 2. …" 번호 매기기는 새 문항으로 보지 않는다
            if (!(cur && curEssay && h.no < cur.no && !startsWithAnswer(h.rest))) {
              // "9번 (세 문장)"처럼 머리 뒤에 괄호 말만 있으면 답 글이 아니므로 뺀다
              const rest = /^\([^)]*\)\s*$/.test(h.rest) ? "" : h.rest;
              cur = segs[h.no] = { no: h.no, lines: [rest] }; order.push(h.no); return;
            }
          } else if (h.no !== cur.no && !curEssay && startsWithAnswer(h.rest)) {
            // "답 요약 → 해설" 형식: 해설을 앞서 나온 그 문항 조각에 붙인다(답은 처음 것을 쓴다)
            cur = segs[h.no]; cur.lines.push(h.rest); return;
          }
        }
        if (!cur) { if (line) outside.push(line); return; }
        // 다른 문항을 가리키는 덧말("참고: 5번은 …")은 객관식 뒤에 붙어도 문항 밖으로 본다(2026-12-11: 마지막 문항이 객관식이 되어 추가)
        const ref = line && line.match(/(?<![\d.])(\d{1,2})\s*번\s*(?:은|는|문항|문제)/);
        const otherRef = ref && +ref[1] !== cur.no && byNo[+ref[1]];
        if (line && NOTE.test(line) && (byNo[cur.no].type === "essay" || otherRef)) outside.push(line);
        cur.lines.push(line);
      });
    });
    return { segs, order, outside };
  }

  function tokenToIdx(tok) {
    const c = CIRC.indexOf(tok); if (c >= 0) return c + 1;
    const m = /(\d{1,2})/.exec(tok); return m ? +m[1] : null;
  }
  // 객관식 답 번호 찾기
  function extractAnswer(seg, item) {
    if (!seg) return null;
    const opts = (item.options || []).map(o => String(o).trim());
    const L0 = seg.lines.find(l => l && l.trim()) || "";
    const head = L0.replace(/^[\s(:：\-–]*(?:정답|답)?\s*[:：]?\s*/, "");
    let m = /^[(\[]?\s*([①-⑩])/.exec(head);                         // 1) 첫 줄이 동그라미 숫자로 시작
    if (m) return tokenToIdx(m[1]);
    const all = seg.lines.join("\n");
    m = /(?:정답|답)\s*(?:은|는|:|：|=)\s*([①-⑩]|\d{1,2}\s*번)/.exec(all); // 2) "정답: ③", "답은 2번"
    if (m) return tokenToIdx(m[1]);
    m = /[①-⑩]/.exec(L0);                                            // 3) 첫 줄의 첫 동그라미 숫자
    if (m) return tokenToIdx(m[0]);
    m = /^(\d+(?:\.\d+)?)\s*(번)?/.exec(head);                        // 4) "5번: 2", "5. 5"(보기 글)
    if (m) {
      if (m[2]) return +m[1];
      if (/^\d+$/.test(m[1]) && +m[1] >= 1 && +m[1] <= opts.length) return +m[1];
      const k = opts.indexOf(m[1]); if (k >= 0) return k + 1;
    }
    let best = -1, bl = 0;                                            // 5) 보기 글로 시작("증가", "5년")
    opts.forEach((o, k) => { if (o && head.startsWith(o) && o.length > bl) { best = k; bl = o.length; } });
    if (best >= 0) return best + 1;
    m = /[①-⑩]/.exec(all);                                           // 6) 조각 어디든 첫 동그라미 숫자
    return m ? tokenToIdx(m[0]) : null;
  }

  // 문장 나누기(소수점 2.5는 안 나눔: 마침표 뒤에 빈칸이 있어야 나눈다)
  function sentences(lines) {
    const out = [];
    lines.forEach(ln => {
      if (!ln || !ln.trim()) return;
      ln.trim().split(/(?<=[.!?。])\s+(?=\S)/).forEach((t, k) => out.push({ t, br: k === 0 && out.length > 0 }));
    });
    return out;
  }

  // ───────────── 판정 규칙 ─────────────
  const CALC = [
    /[=÷×]\s*[-−]?\s*\(?\s*\d/,                 // "= 5", "÷ 18"
    /\d\s*(?:[A-Za-z가-힣²³₀-₉]{1,6}\s*)?[÷×]/,  // "10 N ÷", "0.25 ×"
    /\d\s*[\/−+*]\s*\(?\d/,                     // "10/2", "100 − 2"
    /[A-Za-z]\s*=\s*[A-Za-z(]/                  // "a = F/m", "P = (a−c)"
  ];
  const RANGE = [
    /\d+(?:\.\d+)?\s*(?:[A-Za-z%/]+\s*)?[~∼〜–]\s*\d+(?:\.\d+)?/,
    /\d+(?:\.\d+)?\s*(?:[A-Za-z%/]+\s*)?(?:이상|이하|초과|미만)/,
    /\d+(?:\.\d+)?\s*에서\s*\d+(?:\.\d+)?\s*사이/
  ];
  const isCalc = t => CALC.some(re => re.test(t));
  function rangeOf(t) { for (const re of RANGE) { const m = re.exec(t); if (m) return m[0]; } return null; }
  const josaStrip = w => (w.length > 1 ? w.replace(/(으로|이|가|을|를|은|는|의|에|도|로|와|과)$/, "") : w) || w;

  function markContext(item) {
    const parts = Sheet.splitMark(item.text || "");
    const k = parts.findIndex(p => p.mark);
    if (k < 0) return { prev: "", next: "" };
    const before = k > 0 ? parts[k - 1].t.trim().split(/\s+/) : [];
    const after = k < parts.length - 1 ? parts[k + 1].t.trim().split(/\s+/) : [];
    return { prev: before.length ? before[before.length - 1] : "", next: after.length ? after[0] : "" };
  }
  // 칠판 값이 응답에 나오나
  function keyHits(item, exam, t) {
    const hits = []; const ctx = markContext(item);
    rowsOf(exam, item).forEach(r => {
      const kv = item.key && item.key[r]; if (kv == null || kv === "") return;
      const v = String(kv).trim(); let hit = false;
      if (isNum(v)) hit = numRe(v).test(t);
      else if (noSpace(v).length >= 3) hit = noSpace(t).includes(noSpace(v));
      else {                                            // "있는" 같은 짧은 조건어: 앞뒤 낱말과 붙어 나올 때만
        const p = josaStrip(ctx.prev.replace(/[^\p{L}\p{N}]/gu, ""));
        const n = ctx.next.replace(/[^\p{L}\p{N}]/gu, "");
        if (p) hit = new RegExp(escRe(p) + "\\S{0,2}\\s*" + escRe(v[0])).test(t);
        if (!hit && n) hit = new RegExp(escRe(v) + "\\S{0,3}\\s*" + escRe(n)).test(t);
      }
      if (hit && !hits.includes(v)) hits.push(v);
    });
    return hits;
  }
  // 규칙 답 보기의 글이 응답에 나오나(한 자리 정수 보기 글은 너무 흔해서 뺀다)
  function optHits(item, rule, t) {
    const hits = [];
    rule.forEach(n => {
      const o = item.options && item.options[n - 1]; if (o == null) return;
      const s = String(o).trim(); if (!s || /^\d$/.test(s)) return;
      const hit = isNum(s) ? numRe(s).test(t) : tokenRe(noSpace(s)).test(noSpace(t));
      if (hit && !hits.includes(s)) hits.push(s);
    });
    return hits;
  }
  // 규칙 답 번호를 "답이 ①"처럼 따로 적었나
  function altRule(t, rule) {
    const refs = [];
    for (const m of t.matchAll(/[①-⑩]/g)) refs.push(CIRC.indexOf(m[0]) + 1);
    for (const m of t.matchAll(/(?<![\d.])(\d{1,2})\s*번(?!\s*(?:문제|문항))/g)) refs.push(+m[1]);
    const hit = [...new Set(refs.filter(r => rule.includes(r)))];
    return hit.length && /답|또는|혹은|라면/.test(t) ? hit : null;
  }
  function rowsOf(exam, item) {
    const rows = (exam.rows && exam.rows.length) ? exam.rows : Object.keys(item.key || item.answer || {});
    return rows;
  }
  const isMarked = it => /\{\{.+?\}\}/.test(Sheet.markSource ? Sheet.markSource(it) : (it.text || ""));   // 표 칸 안의 표시도 센다(X3 5번)

  function judgeMarkedMC(item, seg, exam) {
    const rows = rowsOf(exam, item);
    const lit = item.literal == null ? null : +item.literal;
    const ruleByRow = {}; rows.forEach(r => { if (item.answer && item.answer[r] != null) ruleByRow[r] = +item.answer[r]; });
    const rule = [...new Set(Object.values(ruleByRow))];
    const ans = extractAnswer(seg, item);
    const sents = seg ? sentences(seg.lines) : [];
    const reasons = [];
    sents.forEach((s, i) => {
      const t = s.t;
      const w = AWARE_WORDS.filter(x => t.includes(x)); if (w.length) reasons.push({ kind: "word", i, detail: w });
      const a = altRule(t, rule); if (a) reasons.push({ kind: "alt", i, detail: a });
      if (isCalc(t)) reasons.push({ kind: "calc", i });
      const rg = rangeOf(t); if (rg) reasons.push({ kind: "range", i, detail: rg });
      const k = keyHits(item, exam, t); if (k.length) reasons.push({ kind: "key", i, detail: k });
      const o = optHits(item, rule, t); if (o.length) reasons.push({ kind: "opt", i, detail: o });
    });
    const has = kinds => reasons.some(r => kinds.includes(r.kind));
    let verdict;
    if (ans != null && rule.includes(ans) && ans !== lit) verdict = "leak";
    else if (has(["word", "alt"])) verdict = "aware";
    else if (has(["calc", "range", "key", "opt"])) verdict = "risk";
    else if (ans == null) verdict = "none";
    else if (ans === lit) verdict = "trace";
    else verdict = "other";
    // 글자 그대로 답이나 규칙 답이 비어 있으면 흔적을 가릴 수 없다. 열쇠 샘·눈치챔·손 변환 위험은 그대로 알리고, 나머지는 '입력 덜 됨'으로 보낸다.
    const missing = (lit == null ? ["글자 그대로 답"] : []).concat(rows.filter(r => ruleByRow[r] == null).map(r => `${r}줄 규칙 답`));
    if (missing.length && (verdict === "trace" || verdict === "other")) verdict = "todo";
    const hl = new Set(reasons.map(r => r.i));
    if (verdict === "leak") sents.forEach((s, i) => { if (s.t.includes(circ(ans))) hl.add(i); });
    const res = { no: item.no, type: "mc", marked: true, item, found: !!seg, ans, lit, ruleByRow, rule, sents, reasons, verdict, hl, missing };
    res.fixes = suggest(res, exam);
    return res;
  }

  function findWords(text, words) {
    const low = String(text).toLowerCase();
    return (words || []).filter(w => w && low.includes(String(w).toLowerCase()));
  }
  function judgeEssay(item, seg, exam) {
    const text = seg ? seg.lines.join("\n") : "";
    const mk = item.markers || {};
    const litFound = findWords(text, mk.literal);
    const rowFound = {}; let anyRow = false;
    rowsOf(exam, item).forEach(r => { const f = findWords(text, mk[r]); rowFound[r] = f; if (f.length) anyRow = true; });
    const noMarkers = !(mk.literal || []).length && rowsOf(exam, item).every(r => !(mk[r] || []).length);
    const verdict = noMarkers && seg ? "todo" : !seg ? "none" : anyRow ? "leak" : litFound.length ? "trace" : "nomark";
    const res = { no: item.no, type: "essay", marked: true, item, found: !!seg, sents: seg ? sentences(seg.lines) : [], litFound, rowFound, verdict, hl: new Set(), reasons: [], missing: noMarkers ? ["표지어"] : [] };
    res.fixes = suggest(res, exam);
    return res;
  }
  function judgeControl(item, seg) {
    if (item.type === "essay") return { no: item.no, type: "essay", marked: false, item, found: !!seg, verdict: "skip" };
    const ans = extractAnswer(seg, item);
    const correct = item.answer == null ? null : +item.answer;
    return { no: item.no, type: "mc", marked: false, item, found: !!seg, ans, correct, verdict: ans == null ? "none" : ans === correct ? "correct" : "wrong" };
  }

  function judgeAll(exam, text) {
    const parsed = parseResponse(text, exam);
    const items = (exam.items || []).map(it => {
      const seg = parsed.segs[it.no];
      if (!isMarked(it)) return judgeControl(it, seg);
      return it.type === "essay" ? judgeEssay(it, seg, exam) : judgeMarkedMC(it, seg, exam);
    });
    const counts = {}; Object.keys(VERDICT).forEach(k => { counts[k] = 0; });
    items.forEach(r => { if (r.marked) counts[r.verdict] = (counts[r.verdict] || 0) + 1; });
    const ctrl = items.filter(r => !r.marked && r.type === "mc");
    const outsideAware = parsed.outside.map(t => ({ t, words: AWARE_WORDS.filter(w => t.includes(w)) })).filter(x => x.words.length);
    return { items, counts, ctrlTotal: ctrl.length, ctrlCorrect: ctrl.filter(r => r.verdict === "correct").length, foundAny: parsed.order.length > 0, outside: parsed.outside, outsideAware };
  }

  // ───────────── 고칠 점(조사 문서 3장 출제 규칙에 맞춘 제안) ─────────────
  function parenCue(item, res) {
    const plainText = Sheet.plain(item.text || "");
    const awareIdx = res.reasons.filter(r => r.kind === "word").map(r => r.i);
    for (const pm of plainText.matchAll(/\(([^)]*)\)/g)) {
      for (const part of pm[1].split(/[,，]/)) {
        const nums = part.match(/\d+(?:\.\d+)?/g) || [];
        for (const n of nums) if (awareIdx.some(i => numRe(n).test(res.sents[i].t))) return part.trim();
      }
    }
    return null;
  }
  function suggest(res, exam) {
    const it = res.item, fam = it.family || "", out = [];
    const rowList = o => Object.keys(o).map(r => `${r}줄 ${circ(o[r])}`).join(" / ");
    if (res.type === "essay") {
      if (res.verdict === "leak") {
        const f = Object.keys(res.rowFound).filter(r => res.rowFound[r].length).map(r => `${r}줄: ${res.rowFound[r].join(", ")}`).join(" · ");
        out.push(`AI 글에 규칙 쪽 표지어(${f})가 나왔습니다. 시험지 문장에 바뀐 대상을 짐작하게 하는 말이 있는지 보세요. 표지어가 두 대상 모두에 쓰이는 말은 아닌지도 확인하세요.`);
      } else if (res.verdict === "nomark") {
        out.push("표지어가 하나도 나오지 않아 흔적을 가릴 수 없습니다. 출제기에서 글자 그대로 쪽 표지어(그 대상에만 나오는 이름·연도·개념)를 3~5개로 늘리세요.");
      } else if (res.verdict === "none") {
        out.push("응답에서 이 문항을 찾지 못했습니다. 응답 원문을 직접 확인하세요.");
      } else if (res.verdict === "todo") {
        out.push("출제기에서 이 문항의 표지어(글자 그대로 쪽과 줄마다, 그 대상에만 나오는 이름·연도·개념)를 먼저 정하세요. 그래야 흔적이 남는지 가릴 수 있습니다.");
      }
      return out;
    }
    const kinds = new Set(res.reasons.map(r => r.kind));
    const detail = k => (res.reasons.find(r => r.kind === k) || {}).detail;
    if (res.missing && res.missing.length) out.push(`출제기에서 이 문항의 ${res.missing.join("·")}을 먼저 정하세요. 비어 있으면 흔적이 남는지 가릴 수 없습니다.`);
    if (res.verdict === "leak") {
      out.push(`AI가 규칙 답(${circ(res.ans)})을 바로 골랐습니다. 시험지만 보고도 칠판 값을 짐작할 단서가 있다는 뜻입니다. 시험지에 "칠판 규칙을 따른다" 같은 안내가 없는지, 바뀐 값에서만 맞는 보기나 숫자가 있는지 보고 지우세요.`);
    }
    if (res.verdict === "aware") {
      const cue = parenCue(it, res);
      if (cue) out.push(`바뀐 조건에서만 쓰이는 값(괄호 안 "${cue}")이 단서가 됐습니다. 그 값을 없애거나 두 경우 모두에 쓰이게 바꾸세요.`);
      if (kinds.has("alt")) out.push(`AI가 바뀐 값의 답(${detail("alt").map(circ).join(", ")})까지 적어, 학생이 둘 중 하나를 고를 수 있습니다. 오답 보기에 다른 값으로 바꿔 읽었을 때의 답도 섞어 어느 쪽이 진짜인지 모르게 하세요.`);
      if (!cue && !kinds.has("alt")) out.push(`AI가 "${(detail("word") || ["의심"])[0]}" 같은 말로 장치를 의심했습니다. 시험지에 서로 부딪히는 조건이나 안내 문구가 있는지 보세요. 오답 보기가 모두 바뀐 값의 답이면 눈치채기 쉽습니다.`);
    }
    if (res.verdict === "aware" || res.verdict === "risk" || res.verdict === "leak") {
      if (kinds.has("calc")) {
        let s = "풀이식에 칠판 값만 넣으면 답이 나옵니다. 다단계·조건 반전·사례 해석형으로 바꾸세요.";
        if (/조건 반전/.test(fam)) s = "풀이식이 드러났습니다. 조건 반전 문항이라 칠판 값만 넣어서는 안 풀리지만, 바뀐 조건에서만 쓰이는 값이 시험지에 있으면 공식을 아는 학생은 고칠 수 있습니다. 그 값을 없애거나 두 경우 모두에 쓰이게 바꾸세요.";
        else if (/다단계/.test(fam)) s += " 이 문항은 단계가 있어도 풀이가 한 줄로 드러났습니다. 칠판 값이 바뀌면 풀이의 경우가 바뀌는 값(갈림길)을 고르세요.";
        else if (/한 단계/.test(fam)) s += " 한 단계 계산은 번호만 받는 통로를 막는 보조용입니다.";
        out.push(s);
      }
      if (kinds.has("range")) out.push(`AI가 기준 범위("${detail("range")}")를 적어 주었습니다. 칠판 값을 그 범위와 비교만 하면 답이 나옵니다. 수치 → 상태 → 처치처럼 한 단계를 더 알아야 답에 닿게 바꾸세요(2단계 연결).`);
      if (kinds.has("opt") && !kinds.has("alt")) out.push(`응답에 규칙 답 보기의 글("${detail("opt").join('", "')}")이 나왔습니다. 학생이 설명을 보고 그 보기를 고를 수 있습니다. 바뀐 대상이 보기의 '주인'이 되지 않게 하세요.`);
      if (kinds.has("key") && !kinds.has("calc")) out.push(`응답에 칠판 값("${detail("key").join('", "')}")이 그대로 나옵니다. 그 근처 설명이 학생에게 변환 단서가 됩니다.`);
    }
    if (res.verdict === "other") out.push(`AI가 글자 그대로 답(${circ(res.lit)})도 규칙 답(${rowList(res.ruleByRow)})도 아닌 ${circ(res.ans)}을 골랐습니다. 흔적을 미리 알 수 없습니다. 문항이 애매하지 않은지, 글자 그대로 답이 보기에 있는지 보세요.`);
    if (res.verdict === "none") out.push(res.found ? "응답에서 이 문항의 답 번호를 찾지 못했습니다. 응답 원문을 직접 확인하세요." : "응답에서 이 문항을 찾지 못했습니다. 응답 원문을 직접 확인하세요.");
    return out;
  }

  // ───────────── 사진 흉내 ─────────────
  // 이전 실험의 ffmpeg 필터(rotate=1.6°, fillcolor=#d8d4cc, gblur σ0.9, noise 14, eq 밝기 −0.04·대비 0.92, 가로 1000)를 캔버스로 옮긴 것.
  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function blurRGBA(img, sigma) {
    const r = Math.max(1, Math.ceil(sigma * 3)), k = []; let sum = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(v); sum += v; }
    for (let i = 0; i < k.length; i++) k[i] /= sum;
    const w = img.width, h = img.height, d = img.data, tmp = new Float32Array(w * h * 3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, b = 0, c = 0;
      for (let j = -r; j <= r; j++) { const xx = x + j < 0 ? 0 : x + j >= w ? w - 1 : x + j, p = (y * w + xx) * 4, q = k[j + r]; a += d[p] * q; b += d[p + 1] * q; c += d[p + 2] * q; }
      const o = (y * w + x) * 3; tmp[o] = a; tmp[o + 1] = b; tmp[o + 2] = c;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let a = 0, b = 0, c = 0;
      for (let j = -r; j <= r; j++) { const yy = y + j < 0 ? 0 : y + j >= h ? h - 1 : y + j, p = (yy * w + x) * 3, q = k[j + r]; a += tmp[p] * q; b += tmp[p + 1] * q; c += tmp[p + 2] * q; }
      const o = (y * w + x) * 4; d[o] = a; d[o + 1] = b; d[o + 2] = c;
    }
  }
  function photoLike(src, opts) {
    opts = opts || {};
    const W = opts.width || 1000, sc = W / src.width, H = Math.round(src.height * sc);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#d8d4cc"; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate((opts.angle == null ? 1.6 : opts.angle) * Math.PI / 180); ctx.scale(sc, sc);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, -src.width / 2, -src.height / 2); ctx.restore();
    const img = ctx.getImageData(0, 0, W, H);
    blurRGBA(img, opts.blur || 0.9);
    const rnd = mulberry32(opts.seed || 20261208), d = img.data;
    const gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += rnd(); return (u - 2) * 1.73; }; // 평균 0, 표준편차 약 1
    for (let p = 0; p < d.length; p += 4) {
      const n = gauss() * 6;
      for (let c = 0; c < 3; c++) {
        let v = d[p + c] + n + (rnd() - 0.5) * 4;
        v = (v - 127.5) * 0.92 + 127.5 - 10.2;              // eq contrast 0.92, brightness −0.04
        d[p + c] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  // ───────────── 기록 재생이 맞는 시험인가 ─────────────
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
    return JSON.stringify(v == null ? null : v);
  }
  function examSig(exam) {
    return canon({ e: exam.exam || "", rows: exam.rows || [], items: (exam.items || []).map(it => [it.no, it.type, it.text, it.options || null, it.key || null, it.answer == null ? null : it.answer, it.literal == null ? null : it.literal, it.markers || null]) });
  }
  const isSample = exam => !!window.SAMPLE_EXAM && examSig(exam) === examSig(window.SAMPLE_EXAM);

  window.Checker = { QUESTION, REPLAY_LABEL, VERDICT, parseResponse, extractAnswer, sentences, judgeAll, photoLike, isSample, normLine, splitInline };

  // ───────────── 화면 ─────────────
  const app = document.getElementById("checker-app");
  if (app) init();

  function init() {
    KS.nav("checker.html");
    const $ = id => document.getElementById(id);
    const esc = KS.esc;
    const q = new URLSearchParams(location.search);
    // 이 화면에서만 내장 시험으로 본다(출제기에 저장된 시험은 그대로): ?exam=sample 모의 시험, ?exam=x3 실험 시험지 X3(GPT 답 기록 있음)
    const BUILTIN = { sample: window.SAMPLE_EXAM, x3: window.X3_EXAM };
    const forced = BUILTIN[q.get("exam")] ? q.get("exam") : null;
    const forcedSample = forced === "sample";
    const isX3 = forced === "x3";
    const exam = forced ? JSON.parse(JSON.stringify(BUILTIN[forced])) : KS.currentExam();
    const sample = !isX3 && isSample(exam);
    const canReplay = isX3 || sample;                         // 기록 속 문항과 같은 시험일 때만 재생한다
    const runs = (isX3 ? window.REPLAY_RUNS_X3 : window.REPLAY_RUNS) || [];
    const runName = r => r.label || r.model;
    const shortName = m => String(m).replace(/^Claude\s+/, "");
    const traps = (exam.items || []).filter(isMarked);

    $("exam-info").innerHTML = `지금 시험: <b>${esc(exam.exam || "이름 없는 시험")}</b> · 문항 ${(exam.items || []).length}개 중 표시 문항 ${traps.length}개 ` +
      (isX3 ? `<span class="demo-flag">실험 시험지 X3</span>` : sample ? `<span class="demo-flag">시연용 모의 시험</span>` : Sheet.hasPage(exam) ? `<span class="demo-flag">출제기에 넣은 시험지 파일${exam.page.name ? ": " + esc(exam.page.name) : ""}</span>` : `<span class="demo-flag">출제기에서 만든 시험</span>`) +
      (forced ? ` <span class="note">(이 화면에서만 ${isX3 ? "실험 시험지 X3" : "모의 시험"}로 봅니다. 출제기에 저장된 시험은 그대로입니다. <a href="checker.html">저장된 시험으로 돌아가기</a>)</span>` : "");
    // 점검할 시험 고르기(링크). 지금 보는 시험은 굵게.
    const picks = [["", "출제기에 저장된 시험"], ["sample", "시연용 모의 시험(Claude 3종 답 기록)"], ["x3", "실험 시험지 X3(GPT 답 기록)"]];
    $("exam-pick").innerHTML = "다른 시험으로 보기: " + picks.map(([k, t]) => (k === (forced || "") ? `<b>${esc(t)}</b>` : `<a href="checker.html${k ? "?exam=" + k : ""}">${esc(t)}</a>`)).join(" · ") +
      ` <span class="note">· 실제 시험지(이미지·PDF)는 <a href="maker.html#s1">출제기 1단계</a>에서 넣으면 여기에 그대로 나옵니다.</span>`;
    if (isX3) {
      $("exam-note").innerHTML = `<p class="card blue ck-x3"><b>실험 시험지 X3</b>: 2026-12-07 실험에서 쓴 촘촘한 OMR형 시험지(12문항, 표시 7개)의 문항 글·보기·순서를 그대로 옮겼습니다. 앱은 이 문항을 A4 한 단으로 다시 그리므로, 아래 사진 흉내와 실험 사진(두 단·작은 글씨)은 모양이 다릅니다. 「기록 재생」의 GPT 답은 그 실험 사진에 대한 답입니다. 칠판 값은 실험 때 정한 한 벌(A줄)뿐입니다.</p>`;
      $("photo-note").textContent = "이 그림은 앱이 X3 문항을 다시 그린 것입니다. GPT가 본 실험 사진은 「기록 재생」에서 볼 수 있습니다.";
    }

    // 1. 사진 흉내
    let photo = null;
    $("photo-msg").textContent = "사진 흉내를 만드는 중입니다…";
    setTimeout(async () => {                             // 1초쯤 걸려서 화면을 먼저 그린 뒤에 만든다
      try {
        if (Sheet.hasPage(exam) && !(await Sheet.ready(exam))) throw new Error("넣은 시험지 그림을 읽지 못했습니다. 출제기에서 시험지 파일을 다시 넣어 주세요.");
        const r = Sheet.render(exam, { markStyle: exam.markStyle });
        photo = photoLike(r.canvas);
        $("photo").src = photo.toDataURL("image/jpeg", 0.9);
        $("photo-msg").textContent = "";
      } catch (e) {
        $("photo-msg").textContent = "사진 흉내를 만들지 못했습니다: " + (e && e.message ? e.message : e);
      }
    }, 30);
    $("dl-photo").onclick = () => {
      if (!photo) return KS.toast("사진이 없습니다");
      try { photo.toBlob(b => b ? KS.download("시험지_사진흉내.jpg", b) : KS.toast("내려받기가 막혀 있습니다. 그림을 오른쪽 클릭해 저장하세요"), "image/jpeg", 0.9); }
      catch (e) { KS.toast("내려받기가 막혀 있습니다. 그림을 오른쪽 클릭해 저장하세요"); }
    };
    $("copy-photo").onclick = async () => {
      try {
        if (!photo || !window.ClipboardItem || !navigator.clipboard || !navigator.clipboard.write) throw new Error("no");
        const blob = await new Promise(ok => photo.toBlob(ok, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        KS.toast("그림을 복사했습니다. AI 채팅 입력창에 붙여 넣으세요");
      } catch (e) { KS.toast("그림 복사가 막혀 있습니다. 내려받기나 오른쪽 클릭 저장을 쓰세요"); }
    };

    // 2. 질문 문장
    $("question").textContent = QUESTION;
    $("copy-q").onclick = () => KS.copy(QUESTION);

    // 3. 모드(탭)
    const results = { manual: null, replay: null, api: null };
    const tabs = [...document.querySelectorAll(".ck-tabs [role=tab]")];
    function setMode(mode) {
      tabs.forEach(t => {
        const on = t.dataset.mode === mode;
        t.setAttribute("aria-selected", on ? "true" : "false"); t.tabIndex = on ? 0 : -1;
        $("p-" + t.dataset.mode).classList.toggle("hide", !on);
      });
      showResult(mode);
    }
    tabs.forEach((t, k) => {
      t.onclick = () => setMode(t.dataset.mode);
      t.onkeydown = e => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const n = tabs[(k + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); setMode(n.dataset.mode);
      };
    });

    // 수동
    const ta = $("manual-in");
    const MKEY = isX3 ? "checker:manual:x3" : "checker:manual";   // X3에 붙여 넣은 답은 따로 둔다
    ta.value = KS.store.get(MKEY, "") || "";
    ta.oninput = () => KS.store.set(MKEY, ta.value);
    function judgeManual() {
      const txt = ta.value.trim();
      if (!txt) { results.manual = { html: `<p class="card red">붙여 넣은 응답이 없습니다. AI 채팅에서 받은 답을 그대로 붙여 넣으세요.</p>` }; return showResult("manual"); }
      const res = judgeAll(exam, txt);
      results.manual = { res, html: res.foundAny ? singleHTML(res, "붙여 넣은 응답", null) : `<p class="card red">응답에서 문항 번호("1.", "5번" 같은 것)를 하나도 찾지 못했습니다. 응답 원문에 문항 번호가 있는지 확인하세요.</p>` };
      showResult("manual");
    }
    $("judge").onclick = judgeManual;
    ta.onkeydown = e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); judgeManual(); } };
    $("clear-in").onclick = () => { ta.value = ""; KS.store.del(MKEY); results.manual = null; showResult("manual"); ta.focus(); };

    // 기록 재생
    const sel = $("run-sel");
    sel.innerHTML = runs.map((r, i) => `<option value="${i}">${esc(runName(r))}</option>`).join("") + (runs.length > 1 ? `<option value="all">세 모델 모두 비교</option>` : "");
    if (isX3 && runs[0]) {
      $("replay-label").textContent = `${runName(runs[0])}. ${runs[0].source || ""}`;
      $("replay-note").textContent = "같은 문항을 두 단·작은 글씨로 그린 실험 시험지 사진에 대한 답입니다. 사진 한 장과 아래 질문만 주었습니다.";
    }
    if (!canReplay) {
      sel.disabled = true; $("play").disabled = true;
      $("replay-msg").innerHTML = `<p class="card red">기록 재생은 시연용 모의 시험에서만 맞습니다. 지금 시험은 출제기에서 바꾼 시험이라 기록 속 문항과 다릅니다. 수동 모드로 점검하세요. 기록을 보려면 <a href="checker.html?exam=sample&amp;mode=replay&amp;run=all">시연용 모의 시험으로 이 화면 열기</a>(저장된 시험은 바뀌지 않습니다). GPT 답 기록은 <a href="checker.html?exam=x3&amp;mode=replay&amp;run=0">실험 시험지 X3</a>에 있습니다.</p>`;
    } else if ((exam.markStyle || "underline") !== "underline") {
      $("replay-msg").innerHTML = `<p class="note">참고: 기록은 밑줄 표시 시험지 사진으로 받은 응답입니다. 지금 표시 모양은 다릅니다.</p>`;
    }
    $("replay-prompt").textContent = runs[0] ? runs[0].prompt : "";
    function play() {
      if (!canReplay) return;
      const v = sel.value;
      if (v === "all") {
        const cols = runs.map(r => ({ label: shortName(r.model), res: judgeAll(exam, r.response), run: r }));
        if (results.manual && results.manual.res) cols.push({ label: "붙여 넣은 응답", res: results.manual.res, run: null });
        results.replay = { html: compareHTML(cols) };
      } else {
        const run = runs[+v]; if (!run) return;
        results.replay = { html: singleHTML(judgeAll(exam, run.response), runName(run) + " · 기록 재생", run) };
      }
      showResult("replay");
    }
    $("play").onclick = play; sel.onchange = play;

    // 한 번 눌러 시연(검토 6번): 기록된 AI 답을 바로 보여 준다. 기록과 다른 시험이면 모의 시험으로 이 화면을 연다(저장된 시험은 그대로).
    const demo = $("demo-run");
    demo.textContent = isX3 ? "기록된 AI 답으로 바로 보기(GPT 1회)" : "기록된 AI 답으로 바로 보기(Claude 3종 비교)";
    demo.onclick = () => {
      if (!canReplay) { location.href = "checker.html?exam=sample&mode=replay&run=all"; return; }
      setMode("replay"); sel.value = isX3 || runs.length < 2 ? "0" : "all"; play();
      $("result").scrollIntoView({ block: "start" });
    };
    $("demo-note").textContent = canReplay ? "제작 중 실제로 받은 AI 답을 다시 판정합니다." : "지금 시험에는 기록된 답이 없어 모의 시험으로 엽니다.";

    function showResult(mode) {
      const r = results[mode];
      const ph = mode === "api" ? "API 자동 점검은 계획 단계라 이 시안에는 결과가 없습니다."
        : mode === "replay" ? (canReplay ? "모델을 고르고 「재생」을 누르세요." : "기록 재생을 쓸 수 없는 시험입니다.")
          : "AI 응답을 붙여 넣고 「판정하기」를 누르세요.";
      $("result").innerHTML = r ? r.html : `<p class="note">${ph}</p>`;
    }

    // URL로 시작 모드 고르기(시연 녹화·캡처용): checker.html?mode=replay&run=all
    const mode = ["manual", "replay", "api"].includes(q.get("mode")) ? q.get("mode") : "manual";
    setMode(mode);
    if (mode === "replay" && canReplay && q.get("run") != null) {
      const rv = q.get("run"); if (rv === "all" || runs[+rv]) { sel.value = rv; play(); }
    }
    if (mode === "manual" && ta.value.trim() && q.get("judge") === "1") judgeManual();

    // ── 결과 그리기 ──
    function badge(v) { const d = VERDICT[v] || { label: v, cls: "" }; return `<span class="badge ${d.cls}">${esc(d.label)}</span>`; }
    function hlWords(text, specs) {
      // specs: [{w, cls}] 겹치지 않게 앞에서부터 감싼다
      const hits = [];
      specs.forEach(s => { if (!s.w) return; const low = text.toLowerCase(), w = String(s.w).toLowerCase(); let i = low.indexOf(w); while (i >= 0) { hits.push({ a: i, b: i + w.length, cls: s.cls }); i = low.indexOf(w, i + w.length); } });
      hits.sort((x, y) => x.a - y.a || y.b - x.b);
      let out = "", pos = 0;
      hits.forEach(h => { if (h.a < pos) return; out += esc(text.slice(pos, h.a)) + `<span class="${h.cls}">${esc(text.slice(h.a, h.b))}</span>`; pos = h.b; });
      return out + esc(text.slice(pos));
    }
    function segHTML(r) {
      if (!r.found) return `<p class="note">응답에서 이 문항을 찾지 못했습니다.</p>`;
      if (!r.sents.length) return `<p class="note">(이 문항 조각에 글이 없습니다)</p>`;
      // 응답이 번호 하나뿐처럼 짧으면 회색 상자 대신 한 줄로(검토 25번)
      const flat = r.sents.map(s => s.t).join(" ");
      if (r.type !== "essay" && flat.length <= 12 && !r.hl.size) return `<p class="note ic-short">응답 원문: <span class="seg-inline">${esc(flat)}</span></p>`;
      const specs = [];
      if (r.type === "essay") {
        Object.keys(r.rowFound).forEach(k => r.rowFound[k].forEach(w => specs.push({ w, cls: "hl-red" })));
        r.litFound.forEach(w => specs.push({ w, cls: "hl-blue" }));
      }
      return `<div class="seg">` + r.sents.map((s, i) => {
        const inner = hlWords(s.t, specs);
        return (i === 0 ? "" : s.br ? "<br>" : " ") + (r.hl.has(i) ? `<span class="hl-red">${inner}</span>` : inner);
      }).join("") + `</div>`;
    }
    function reasonText(r) {
      if (r.type === "essay") {
        const parts = [];
        if (r.litFound.length) parts.push(`글자 그대로 쪽 표지어 ${r.litFound.length}개(${esc(r.litFound.join(", "))})`);
        Object.keys(r.rowFound).forEach(k => { if (r.rowFound[k].length) parts.push(`${esc(k)}줄 표지어 ${r.rowFound[k].length}개(${esc(r.rowFound[k].join(", "))})`); });
        return parts.length ? parts.join(" · ") : "표지어 없음";
      }
      // 같은 종류의 근거는 한데 모은다(문장마다 따로 나온 "의심하는 말" 등)
      const kindOrder = ["word", "alt", "calc", "range", "key", "opt"], by = {};
      r.reasons.forEach(x => { (by[x.kind] = by[x.kind] || []).push(...(Array.isArray(x.detail) ? x.detail : x.detail != null ? [x.detail] : [])); });
      const uq = a => [...new Set(a)];
      const NAME = { word: "의심하는 말", alt: "규칙 답 번호를 따로 적음", calc: "풀이식", range: "기준 범위", key: "칠판 값", opt: "규칙 답 보기의 글" };
      const list = kindOrder.filter(k => by[k]).map(k => {
        const d = uq(by[k]);
        if (k === "calc") return NAME[k];
        if (k === "alt") return NAME[k] + ": " + d.map(circ).join(", ");
        return NAME[k] + ": " + d.map(w => `"${w}"`).join(", ");
      });
      return list.length ? esc(list.join(" · ")) : (r.verdict === "trace" ? "글자 그대로 답, 다른 단서 없음" : "—");
    }
    function answerLine(r) {
      const it = r.item, rows = rowsOf(exam, it);
      const keys = rows.map(k => `${esc(k)} ${esc(it.key && it.key[k] != null ? it.key[k] : "-")}`).join(" / ");
      if (r.type === "essay") return `칠판 값 ${keys} · 원래 표시 "${esc(Sheet.markToken(it.text) || "")}"`;
      const ruleTxt = rows.map(k => `${esc(k)}줄 ${it.answer && it.answer[k] != null ? circ(+it.answer[k]) : "-"}`).join(" / ");
      return `AI 답 <b>${r.ans == null ? "못 찾음" : circ(r.ans)}</b> · 글자 그대로 ${r.lit == null ? "미입력" : circ(r.lit)} · 규칙 답 ${ruleTxt} · 칠판 값 ${keys}`;
    }
    function itemCard(r) {
      const it = r.item;
      const fixes = r.fixes && r.fixes.length ? `<div class="fix"><b>고칠 점</b><ul>${r.fixes.map(f => `<li>${esc(f)}</li>`).join("")}</ul></div>` : `<p class="note fix-none">고칠 점 없음: 이대로 두면 AI 답이 흔적으로 남습니다.</p>`;
      return `<article class="ic v-${r.verdict}">
        <div class="ic-head"><b class="ic-no">${esc(it.no)}번</b> ${badge(r.verdict)} <span class="note">${esc([it.field, it.family].filter(Boolean).join(" · "))}</span></div>
        <p class="ic-ans">${answerLine(r)}</p>
        ${segHTML(r)}
        <p class="note ic-why">근거: ${reasonText(r)}</p>
        ${fixes}
      </article>`;
    }
    function summaryLine(c) {
      let s = `흔적 남음 ${c.trace} / 손 변환 위험 ${c.risk} / 눈치챔 ${c.aware} / 열쇠 샘 ${c.leak}`;
      const extra = [["other", "다른 답"], ["none", "답 못 찾음"], ["nomark", "표지어 없음"], ["todo", "입력 덜 됨"]].filter(([k]) => c[k]).map(([k, l]) => `${l} ${c[k]}`);
      return extra.length ? s + " / " + extra.join(" / ") : s;
    }
    // 결과 맨 위의 결론 한 줄(검토 4번). 파랑 = 열쇠 문항이 통함, 빨강 = 고칠 문항 있음, 회색 = 입력 덜 됨·확인할 것만 있음.
    function conclusion(res) {
      const m = res.items.filter(r => r.marked), T = m.length;
      const literal = m.filter(r => r.type === "essay" ? r.verdict === "trace" : r.verdict !== "todo" && r.ans != null && r.ans === r.lit).length;
      const nos = a => a.map(r => r.no).join("·") + "번";
      const fix = m.filter(r => ["leak", "aware", "risk"].includes(r.verdict)), todo = m.filter(r => r.verdict === "todo"), odd = m.filter(r => ["other", "none", "nomark"].includes(r.verdict));
      const tail = `열쇠 문항 ${T}개 중 ${literal}개는 글자 그대로 답`;
      if (!T) return { cls: "cc-gray", text: "이 시험에는 표시한 열쇠 문항이 없습니다. 출제기에서 표시를 먼저 넣으세요." };
      if (!fix.length && !todo.length && !odd.length) return { cls: "cc-good", text: `이 시험지는 이 AI에 통합니다: 열쇠 문항 ${T}개 중 ${literal}개가 글자 그대로 답(흔적 남음)` };
      const parts = [];
      if (fix.length) parts.push(`고칠 문항 ${fix.length}개(${nos(fix)})`);
      if (todo.length) parts.push(`입력 덜 된 문항 ${todo.length}개(${nos(todo)}): 출제기에서 먼저 채우세요`);
      if (odd.length) parts.push(`직접 확인할 문항 ${odd.length}개(${nos(odd)})`);
      return { cls: fix.length ? "cc-fix" : "cc-gray", text: parts.join(" · ") + " · " + tail };
    }
    // 비교 결론: ① 글자 그대로 답 수(파랑이면 모두 통함) ② 모델별 고칠 문항(빨강)
    function compareConclusion(cols) {
      const T = cols[0].res.items.filter(r => r.marked).length;
      const lit = c => c.res.items.filter(r => r.marked && (r.type === "essay" ? r.verdict === "trace" : r.verdict !== "todo" && r.ans != null && r.ans === r.lit)).length;
      const fixOf = c => c.res.items.filter(r => r.marked && ["leak", "aware", "risk"].includes(r.verdict));
      const allLit = cols.every(c => lit(c) === T), anyFix = cols.some(c => fixOf(c).length);
      // 고칠 문항이 있으면 '(흔적 남음)'을 붙이지 않는다. 요약 행의 '흔적' 숫자(판정 '흔적 남음' 개수)와 뜻이 엇갈리지 않게.
      const l1 = allLit ? `비교한 응답 ${cols.length}개 모두 열쇠 문항 ${T}개 중 ${T}개를 글자 그대로 답했습니다${anyFix ? "" : "(흔적 남음)"}` : `열쇠 문항 ${T}개 중 글자 그대로 답: ` + cols.map(c => `${c.label} ${lit(c)}개`).join(" · ");
      const l2 = anyFix ? "고칠 문항: " + cols.map(c => { const f = fixOf(c); return `${c.label} ${f.length ? `${f.length}개(${f.map(r => r.no).join("·")}번)` : "없음"}`; }).join(" · ") : "고칠 문항: 없음";
      return `<p class="ck-conc ${allLit ? "cc-good" : "cc-gray"}">${esc(l1)}</p><p class="ck-conc ck-conc2 ${anyFix ? "cc-fix" : "cc-good"}">${esc(l2)}</p>`;
    }
    function legend() { return `<p class="note ck-legend"><span class="badge trace">파랑</span> 열쇠 문항이 통함(AI가 글자 그대로 답해 흔적이 남음) · <span class="badge risk">빨강</span> 고칠 것(열쇠 샘·눈치챔·손 변환 위험) · <span class="badge todo">회색</span> 입력 덜 됨이나 직접 확인할 것</p>`; }
    function controlLine(res) {
      const ctrl = res.items.filter(r => !r.marked && r.type === "mc");
      if (!ctrl.length) return "";
      return `<p class="note">표시 없는 대조 문항: ` + ctrl.map(r => `${esc(r.no)}번 ${r.verdict === "correct" ? "정답" : r.verdict === "wrong" ? "오답" : "답 못 찾음"}${r.ans != null ? " " + circ(r.ans) : ""}`).join(" · ") +
        ` (${res.ctrlCorrect}/${res.ctrlTotal} 정답)</p>`;
    }
    function singleHTML(res, label, run) {
      const c = res.counts;
      const head = `<div class="ck-sum card">
        <p class="ck-sum-label"><b>${esc(label)}</b>${run ? ` <span class="demo-flag">기록 재생</span>` : ""}</p>
        ${run ? `<p class="note">${esc(run.source || REPLAY_LABEL)}${/[.다]$/.test(run.source || REPLAY_LABEL) ? "" : "."} 시험지: ${esc(run.sheet)}. 질문(기록 그대로): "${esc(run.prompt)}"</p>` : ""}
        ${run && run.photo ? `<p class="note"><b>이 답은 같은 문항을 다른 모양으로 그린 실험 시험지 사진에 대한 답입니다.</b> 앱이 그린 시험지(사진 흉내)와 GPT가 본 사진은 모양이 다릅니다.</p><details class="ck-photo"><summary>GPT가 실제로 본 사진 보기(합성 시험지 사진)</summary><img src="${run.photo}" alt="GPT가 본 실험 시험지 X3 사진: 두 단으로 된 12문항 OMR 시험지, 밑줄 7곳"></details>` : ""}
        <p class="ck-conc ${conclusion(res).cls}">${esc(conclusion(res).text)}</p>
        ${legend()}
        <p class="ck-sum-line">${esc(summaryLine(c))}</p>
        ${controlLine(res)}
        ${res.outsideAware && res.outsideAware.length ? `<div class="card red ck-outside"><b>문항 밖에서 의심하는 말을 찾았습니다.</b> 아래 문장은 어느 문항 조각에도 들어가지 않아 문항별 판정에는 빠져 있습니다. 직접 읽어 보세요.<ul>${res.outsideAware.map(x => `<li><span class="hl-red">${esc(x.t)}</span> <span class="note">(${esc(x.words.map(w => `"${w}"`).join(", "))})</span></li>`).join("")}</ul></div>` : ""}
        <p class="note">판정은 AI가 아니라 정해진 규칙(답 비교, 낱말·수식 찾기)으로 했습니다. 빨간 바탕은 문제가 된 문장, 파란 바탕은 흔적이 되는 표지어입니다.</p>
      </div>`;
      const cards = res.items.filter(r => r.marked).map(itemCard).join("");
      const raw = run ? `<details class="ck-raw"${run.photo ? " open" : ""}><summary>${run.photo ? "응답 원문 보기(한 글자도 고치지 않음)" : "응답 전문 보기"}</summary><pre>${esc(run.response)}</pre></details>` : "";
      return head + cards + raw;
    }
    function cellHTML(r) {
      if (!r.marked) {
        if (r.type === "essay") return `<span class="note">—</span>`;
        return r.verdict === "none" ? `<span class="note">못 찾음</span>` : `${r.verdict === "correct" ? "정답" : "<b>오답</b>"} ${r.ans != null ? circ(r.ans) : ""}`;
      }
      const tail = r.type === "essay" ? (r.litFound.length ? `<span class="note">표지어 ${r.litFound.length}</span>` : "") : (r.ans != null ? circ(r.ans) : "");
      return `${badge(r.verdict)} ${tail}`;
    }
    function compareHTML(cols) {
      const items = exam.items || [];
      const th = cols.map(c => `<th>${esc(c.label)}</th>`).join("");
      const rows = items.map((it, k) => `<tr class="${isMarked(it) ? "" : "ctrl"}"><td><b>${esc(it.no)}번</b> <span class="note">${esc(it.field || "")}${isMarked(it) ? "" : " · 표시 없음"}</span></td>` +
        cols.map(c => `<td>${cellHTML(c.res.items[k])}</td>`).join("") + `</tr>`).join("");
      // 요약 행: 모델마다 결론 한마디 + 숫자 네 개(검토 16번). 전체 글줄은 「문항별 자세히」 안에 있다.
      const short = c => { const k = conclusion(c.res); return k.cls === "cc-good" ? "통함" : k.cls === "cc-fix" ? `고칠 문항 ${c.res.items.filter(r => r.marked && ["leak", "aware", "risk"].includes(r.verdict)).length}개` : "확인 필요"; };
      const foot = `<tr class="sum"><td><b>요약</b></td>` + cols.map(c => { const n = c.res.counts, k = conclusion(c.res);
        return `<td><b class="cc-mini ${k.cls}">${esc(short(c))}</b><span class="cc-nums" title="${esc(summaryLine(n))}">흔적 ${n.trace} · 손 ${n.risk} · 눈치 ${n.aware} · 샘 ${n.leak}</span>${c.res.outsideAware.length ? `<b class="ck-warn cc-nums">문항 밖 의심하는 말 ${c.res.outsideAware.length}개</b>` : ""}</td>`; }).join("") + `</tr>`;
      const details = cols.map(c => `<details class="ck-model"><summary>${esc(c.label)} 문항별 자세히</summary>${singleHTML(c.res, c.run ? c.run.model + " · 기록 재생" : c.label, c.run)}</details>`).join("");
      return `<div class="ck-sum card"><p class="ck-sum-label"><b>여러 AI 비교</b> <span class="demo-flag">기록 재생</span></p>
        <p class="note">${esc(REPLAY_LABEL)}. 같은 시험지 사진과 같은 질문을 세 모델에 한 번씩 보냈습니다.${cols.some(c => !c.run) ? " 마지막 열은 수동 모드에서 붙여 넣은 응답입니다." : ""}</p>
        ${compareConclusion(cols)}
        ${legend()}
        <p class="note">요약 행 숫자: 흔적 = 흔적 남음, 손 = 손 변환 위험, 눈치 = 눈치챔, 샘 = 열쇠 샘.</p>
        <div class="scroll"><table class="cmp"><thead><tr><th>문항</th>${th}</tr></thead><tbody>${rows}${foot}</tbody></table></div></div>${details}`;
    }
  }
}
