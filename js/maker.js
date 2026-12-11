// ① 출제기: 문항 넣기 → 표시 고르기 → 열쇠 정하기 → 경고 → 미리보기·내보내기
// 순수 계산(나누기, 표시, 경고, exam.json 정리)은 window.MakerCore로 내보낸다(시험 페이지가 직접 검사한다).
// 화면은 #maker가 있는 페이지에서만 띄운다.
{
  const ROWS_ALL = ["A", "B", "C", "D"];
  const CIRC = ["①", "②", "③", "④", "⑤"];
  const STYLES = [["underline", "밑줄"], ["wavy", "물결 밑줄"], ["box", "점선 상자"], ["dot", "위 점"], ["bold", "굵게"]];
  const SCORING = [
    // 기본값은 B(2026-12-11 코디네이터 결정, 기획안 검토 1번). A·C는 계속 고를 수 있다.
    ["A", "두 해석 모두 정답", "두 답 모두 정답. 칠판을 못 본 학생도 손해가 없습니다."],
    ["B", "규칙 답만 정답 (기본값)", "칠판 값으로 읽은 답만 정답. 칠판을 못 본 학생은 틀립니다."],
    ["C", "열쇠 문항 제외", "점수에서 빼고 흔적 볼 때만 씁니다."]
  ];
  const MARK_RE = /\{\{(.+?)\}\}/;
  const MARK_RE_G = /\{\{(.+?)\}\}/g;

  // ---------- 작은 도우미 ----------
  const clone = o => JSON.parse(JSON.stringify(o));
  function toNum(v) {
    if (typeof v === "number") return isFinite(v) ? v : null;
    if (v == null) return null;
    const s = String(v).trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
  }
  const str = v => (v == null ? "" : String(v));
  const arr = v => (Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean) : []);
  function rowsObj(rows, f) { const o = {}; rows.forEach(r => { o[r] = f(r); }); return o; }
  function validIdx(v, n) { v = toNum(v); return v != null && Number.isInteger(v) && v >= 1 && v <= n ? v : null; }
  function numVal(s) { s = str(s).trim().replace(/,/g, ""); return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null; }
  function approx(a, b) { return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)); }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rowNames = rs => rs.map(r => r + "줄").join(", ");
  const short = (s, n) => { s = str(s); n = n || 14; return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const circ = k => CIRC[k - 1] || String(k);

  // ---------- 표시({{ }}) ----------
  // 첫 번째 표시의 위치를 '표시를 뺀 글(plain)' 기준 글자 범위로 돌려준다.
  function markInfo(text) {
    text = str(text);
    const all = text.match(MARK_RE_G) || [];
    const plain = text.replace(MARK_RE_G, "$1");
    const m = MARK_RE.exec(text);
    if (!m) return { token: null, start: -1, end: -1, plain, count: 0 };
    const start = m.index;                           // 첫 표시 앞에는 다른 표시가 없다
    return { token: m[1], start, end: start + m[1].length, plain, count: all.length };
  }
  function setMarkText(plain, start, end) { return plain.slice(0, start) + "{{" + plain.slice(start, end) + "}}" + plain.slice(end); }

  // ---------- 낱말 나누기와 후보 ----------
  const PARTICLES = ["에서", "에게", "으로", "까지", "부터", "처럼", "보다", "의", "에", "은", "는", "이", "가", "을", "를", "와", "과", "로"];
  // "민주주의", "국제회의"처럼 '의'로 끝나는 낱말은 떼지 않는다. (도·만은 속도·불만 같은 낱말이 많아 아예 떼지 않는다.)
  const UI_NOUN_END = ["주의", "회의", "합의", "논의", "강의", "동의", "정의", "결의", "건의", "토의", "협의", "의의", "유의", "모의"];
  const finalOf = ch => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? c % 28 : -1; };
  // "혁명이" → ["혁명","이"]. 받침에 맞지 않는 조사(예: "전문가"의 가)는 떼지 않는다. 남는 말이 두 글자 이상일 때만 뗀다.
  function splitParticle(w) {
    if (!/^[가-힣]+$/.test(w)) return [w];
    for (const p of PARTICLES) {
      if (w.length - p.length < 2 || !w.endsWith(p)) continue;
      const stem = w.slice(0, -p.length), fin = finalOf(stem[stem.length - 1]);
      if (p === "의" && UI_NOUN_END.some(e => w.endsWith(e)) && !UI_NOUN_END.some(e => stem.endsWith(e))) continue;
      const bat = fin > 0;
      if (["은", "이", "을", "과"].includes(p) && !bat) continue;
      if (["는", "가", "를", "와"].includes(p) && bat) continue;
      if (p === "으로" && (!bat || fin === 8)) continue;
      if (p === "로" && bat && fin !== 8) continue;
      return [stem, p];
    }
    return [w];
  }
  const COND_EXACT = new Set(["있는", "없는", "있다", "없다", "있음", "없음", "있을", "없을", "옳은", "틀린", "맞는", "아닌", "높은", "낮은", "큰", "작은", "많은", "적은", "참", "거짓", "최대", "최소"]);
  const COND_PREFIX = ["증가", "감소", "상승", "하락", "이상", "이하", "미만", "초과", "과다", "과소", "유의어", "반의어", "오르", "내리", "늘어", "줄어", "커지", "작아지"];
  function condWord(s) {
    s = str(s).trim();
    if (/지\s+않/.test(s)) return true;
    if (COND_EXACT.has(s)) return true;
    return COND_PREFIX.some(p => s.startsWith(p));
  }
  // 이름 후보: 이 말들 바로 앞 낱말("프랑스 혁명", "대한민국 헌법")
  const KIND_NOUNS = ["혁명", "전쟁", "조약", "왕조", "운동", "선언", "헌법", "학파", "제국", "공화국", "대학", "정부", "사건", "협정", "이론", "법칙", "효과", "원리", "모형", "곡선"];
  const ANTONYMS = [["있는", "없는"], ["있다", "없다"], ["있음", "없음"], ["있을", "없을"], ["옳은", "옳지 않은"], ["옳은", "틀린"], ["맞는", "맞지 않는"], ["맞는", "틀린"], ["인", "아닌"],
    ["증가", "감소"], ["상승", "하락"], ["이상", "이하"], ["이상", "미만"], ["초과", "이하"], ["초과", "미만"], ["과다", "과소"], ["유의어", "반의어"], ["높은", "낮은"], ["큰", "작은"],
    ["많은", "적은"], ["최대", "최소"], ["오르", "내리"], ["늘어", "줄어"], ["참", "거짓"]];
  function isAntonym(a, b) {
    a = str(a).trim(); b = str(b).trim(); if (!a || !b || a === b) return false;
    for (const [x, y] of ANTONYMS) for (const [p, q] of [[x, y], [y, x]]) {
      if (a === p && b === q) return true;
      if (a.startsWith(p) && b === q + a.slice(p.length)) return true;   // 증가하면 ↔ 감소하면
    }
    return false;
  }
  function markType(token) {
    const t = str(token).trim();
    if (/^-?\d/.test(t)) return "num";
    if (condWord(t)) return "cond";
    return "word";
  }
  const MARK_TYPE_LABEL = { num: "숫자", cond: "조건어", word: "낱말" };
  const CAND_LABEL = { num: "숫자", cond: "조건어", name: "이름" };

  const TOK_RE = /\s+|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|[가-힣]+|[A-Za-z]+|[一-鿿]+|[\s\S]/g;
  // 글을 낱말 조각으로 나눈다. 이미 있는 표시는 한 조각으로 둔다(앞뒤를 억지로 끊는다).
  function tokenize(text) {
    const mi = markInfo(text), plain = mi.plain, toks = [];
    const pushSeg = (from, to) => {
      const seg = plain.slice(from, to); const re = new RegExp(TOK_RE.source, "g"); let m;
      while ((m = re.exec(seg))) {
        const s = m[0], st = from + m.index;
        const kind = /^\s+$/.test(s) ? "ws" : /^\d/.test(s) ? "num" : /^[가-힣A-Za-z一-鿿]/.test(s) ? "word" : "punct";
        if (kind === "word" && /^[가-힣]/.test(s)) {
          const parts = splitParticle(s);
          if (parts.length === 2) {
            toks.push({ s: parts[0], start: st, end: st + parts[0].length, kind: "word" });
            toks.push({ s: parts[1], start: st + parts[0].length, end: st + s.length, kind: "particle" });
            continue;
          }
        }
        toks.push({ s, start: st, end: st + s.length, kind });
      }
    };
    if (mi.token != null) {
      pushSeg(0, mi.start);
      toks.push({ s: mi.token, start: mi.start, end: mi.end, kind: "mark", marked: true });
      pushSeg(mi.end, plain.length);
    } else pushSeg(0, plain.length);
    // "옳지 않은"처럼 두 낱말인 조건어는 한 조각으로 합친다
    for (let i = 0; i + 2 < toks.length; i++) {
      const a = toks[i], w = toks[i + 1], b = toks[i + 2];
      if (a.kind === "word" && /지$/.test(a.s) && w.kind === "ws" && b.kind === "word" && /^않/.test(b.s)) {
        toks.splice(i, 3, { s: plain.slice(a.start, b.end), start: a.start, end: b.end, kind: "word" });
      }
    }
    markCandidates(toks);
    return { plain, tokens: toks, mark: mi };
  }
  function markCandidates(toks) {
    const OPEN = "「『“‘《〈", CLOSE = "」』”’》〉"; let inQ = false;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.kind === "punct") {
        if (OPEN.includes(t.s)) inQ = true; else if (CLOSE.includes(t.s)) inQ = false; else if (t.s === '"' || t.s === "'") inQ = !inQ;
        continue;
      }
      if (t.marked || t.kind === "ws" || t.kind === "particle") continue;
      if (t.kind === "num") { t.cand = "num"; continue; }
      if (condWord(t.s)) { t.cand = "cond"; continue; }
      if (inQ) { t.cand = "name"; continue; }
      const nx = toks[i + 1];
      if (nx && nx.kind === "punct" && (nx.s === "(" || nx.s === "（")) {   // 괄호 바로 앞: 정약용(丁若鏞), 케인스(Keynes). 가속도(m/s²) 같은 단위는 뺀다
        const af = toks[i + 2]; if (af && af.kind === "word" && /^[A-Z一-鿿]/.test(af.s)) { t.cand = "name"; continue; }
      }
      const n2 = nx && nx.kind === "ws" ? toks[i + 2] : null;
      if (n2 && n2.kind === "word" && /^[가-힣]{2,}$/.test(t.s) && KIND_NOUNS.some(k => n2.s.startsWith(k))) { t.cand = "name"; continue; }
      if (/^[A-Z][A-Za-z]+$/.test(t.s)) { t.cand = "name"; continue; }
    }
  }

  // ---------- 시험 모양 맞추기 ----------
  const KNOWN_ITEM = ["no", "type", "field", "family", "text", "options", "key", "answer", "literal", "markers"];
  const KNOWN_EXAM = ["version", "exam", "course", "date", "rows", "markStyle", "reveal", "confirm", "scoring", "items"];
  // 작업용: 그 자리에서 고친다(화면이 쥔 객체를 바꾸지 않으려고).
  function shapeItem(it, rows) {
    it.type = it.type === "essay" ? "essay" : "mc";
    const no = toNum(it.no); it.no = no == null ? 0 : no;
    it.text = str(it.text);
    const marked = MARK_RE.test(it.text);
    if (it.type === "mc") {
      it.options = (Array.isArray(it.options) ? it.options : []).slice(0, 5).map(str);
      const n = it.options.length;
      delete it.markers;
      if (marked) {
        const ansObj = it.answer && typeof it.answer === "object" ? it.answer : null;
        if (!ansObj && it.literal == null) it.literal = it.answer;
        it.answer = rowsObj(rows, r => validIdx(ansObj ? ansObj[r] : null, n));
        it.literal = validIdx(it.literal, n);
        it.key = rowsObj(rows, r => str(it.key && it.key[r]));
      } else {
        const a = it.answer && typeof it.answer === "object" ? it.literal : it.answer;
        it.answer = validIdx(a, n);
        delete it.key; delete it.literal;
      }
    } else {
      delete it.options; delete it.answer; delete it.literal;
      if (marked) {
        it.key = rowsObj(rows, r => str(it.key && it.key[r]));
        const mk = it.markers || {};
        it.markers = Object.assign({ literal: arr(mk.literal) }, rowsObj(rows, r => arr(mk[r])));
      } else { delete it.key; delete it.markers; }
    }
    return it;
  }
  function shapeExam(ex) {
    ex = ex && typeof ex === "object" ? ex : {};
    let rows = Array.isArray(ex.rows) ? ex.rows.map(str).filter(Boolean) : [];
    rows = rows.filter((r, i) => rows.indexOf(r) === i).slice(0, 4);
    if (!rows.length) rows = ["A", "B"];
    ex.version = ex.version == null ? 1 : ex.version;
    ex.exam = str(ex.exam) || "시험";
    ex.course = str(ex.course);
    ex.date = str(ex.date);
    ex.rows = rows;
    ex.markStyle = STYLES.some(s => s[0] === ex.markStyle) ? ex.markStyle : "underline";
    const d = toNum(ex.reveal && ex.reveal.delay_min);
    ex.reveal = { delay_min: d == null || d < 0 ? 10 : d };
    const c = ex.confirm || {};
    ex.confirm = { omr_item: toNum(c.omr_item), answer: rowsObj(rows, r => validIdx(c.answer && c.answer[r], 5)) };
    ex.scoring = ["A", "B", "C"].includes(ex.scoring) ? ex.scoring : "B";
    ex.items = (Array.isArray(ex.items) ? ex.items : []).filter(it => it && typeof it === "object");
    ex.items.forEach(it => shapeItem(it, rows));
    return ex;
  }
  // 내보내기용: 정해진 순서로 새 객체를 만든다(sample_exam.js와 같은 순서).
  function normItem(it) {
    const o = { no: it.no, type: it.type };
    if (it.field != null) o.field = it.field;
    if (it.family != null) o.family = it.family;
    o.text = it.text;
    if (it.type === "mc") o.options = it.options.slice();
    if (it.key) o.key = Object.assign({}, it.key);
    if (it.type === "mc") o.answer = it.answer && typeof it.answer === "object" ? Object.assign({}, it.answer) : it.answer;
    if (it.type === "mc" && it.key) o.literal = it.literal;
    if (it.type === "essay" && it.markers) o.markers = clone(it.markers);
    Object.keys(it).forEach(k => { if (!KNOWN_ITEM.includes(k)) o[k] = clone(it[k]); });
    return o;
  }
  function normExam(ex) {
    const o = {
      version: ex.version, exam: ex.exam, course: ex.course, date: ex.date, rows: ex.rows.slice(), markStyle: ex.markStyle,
      reveal: { delay_min: ex.reveal.delay_min }, confirm: { omr_item: ex.confirm.omr_item, answer: Object.assign({}, ex.confirm.answer) },
      scoring: ex.scoring, items: ex.items.map(normItem)
    };
    Object.keys(ex).forEach(k => { if (!KNOWN_EXAM.includes(k)) o[k] = clone(ex[k]); });
    return o;
  }
  function blankExam() {
    const d = new Date(), p = n => String(n).padStart(2, "0");
    return shapeExam({ version: 1, exam: "새 시험", course: "", date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, rows: ["A", "B"], markStyle: "underline", reveal: { delay_min: 10 }, confirm: { omr_item: null, answer: {} }, scoring: "B", items: [] });
  }

  // ---------- 글 붙여 넣기 나누기 ----------
  const ITEM_RE = /^(?:문제\s*|문\s*)?(\d{1,3})\s*(?:[.．](?!\d)|번(?:\s*[.．:)])?)\s*(.*)$/;
  const ANS_LINE_RE = /^[\[(]?\s*(?:정답|답)\s*[:：]?\s*([①②③④⑤]|[1-5])\s*[\])]?\s*$/;
  const ANS_TAIL_RE = /\s*[\[(]?\s*정답\s*[:：]\s*([①②③④⑤]|[1-5])\s*[\])]?\s*$/;
  const OPT_MARK_RE = /[①②③④⑤]|\([1-5]\)/g;
  const ansNum = s => (CIRC.includes(s) ? CIRC.indexOf(s) + 1 : Number(s));
  function splitOptions(line) {
    const ms = []; const re = new RegExp(OPT_MARK_RE.source, "g"); let m;
    while ((m = re.exec(line))) ms.push(m);
    if (!ms.length) return { before: line.trim(), opts: [] };
    const opts = ms.map((mm, k) => line.slice(mm.index + mm[0].length, k + 1 < ms.length ? ms[k + 1].index : line.length).trim());
    return { before: line.slice(0, ms[0].index).trim(), opts };
  }
  function parseText(src) {
    const lines = str(src).replace(/\r\n?/g, "\n").split("\n");
    const items = [], notes = []; let cur = null, skipped = 0;
    const addLine = t => {
      if (!t) return;
      const tail = ANS_TAIL_RE.exec(t);
      if (tail) { cur.answer = ansNum(tail[1]); t = t.slice(0, tail.index).trim(); if (!t) return; }
      const sp = splitOptions(t);
      if (sp.before) {
        if (cur.options.length) cur.options[cur.options.length - 1] += " " + sp.before;
        else cur.text += (cur.text ? " " : "") + sp.before;
      }
      sp.opts.forEach(o => cur.options.push(o));
    };
    for (const raw of lines) {
      const t = raw.trim(); if (!t) continue;
      let m = ITEM_RE.exec(t);
      if (m) { cur = { no: Number(m[1]), text: "", options: [], answer: null }; items.push(cur); addLine(m[2].trim()); continue; }
      if (!cur) { skipped++; continue; }
      m = ANS_LINE_RE.exec(t);
      if (m) { cur.answer = ansNum(m[1]); continue; }
      addLine(t);
    }
    const out = items.map(it => {
      if (it.options.length > 5) notes.push(`${it.no}번: 보기가 5개를 넘어 앞의 5개만 씁니다.`);
      if (it.options.length) return { no: it.no, type: "mc", text: it.text, options: it.options.slice(0, 5), answer: it.answer };
      return { no: it.no, type: "essay", text: it.text };
    });
    const noAns = out.filter(it => it.type === "mc" && validIdx(it.answer, it.options.length) == null).map(it => it.no + "번");
    if (noAns.length) notes.push(`정답이 없거나 맞지 않는 객관식: ${noAns.join(", ")}`);
    if (skipped) notes.push(`첫 문항 앞의 ${skipped}줄은 넣지 않았습니다.`);
    return { items: out, notes };
  }

  // ---------- CSV ----------
  function decodeBytes(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    try { return new TextDecoder("utf-8", { fatal: true }).decode(u8).replace(/^﻿/, ""); }
    catch (e) {
      try { return new TextDecoder("euc-kr").decode(u8); }           // 엑셀이 저장한 한글 CSV(CP949)
      catch (e2) { return new TextDecoder("utf-8").decode(u8); }
    }
  }
  function csvRows(text) {
    text = str(text).replace(/^﻿/, "");
    const first = text.split("\n")[0] || "";
    const delim = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? "\t" : ",";
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
        continue;
      }
      if (c === '"' && f.trim() === "") { q = true; f = ""; continue; }
      if (c === delim) { row.push(f); f = ""; continue; }
      if (c === "\r") continue;
      if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; continue; }
      f += c;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(x => x.trim() !== ""));
  }
  function parseCSV(text) {
    const rows = csvRows(text), notes = [];
    if (!rows.length) return { items: [], notes: ["CSV에 내용이 없습니다."] };
    let col = { no: 0, type: 1, text: 2, opt: [3, 4, 5, 6, 7], answer: 8 }, start = 0;
    if (toNum(rows[0][0]) == null) {                  // 첫 줄이 제목 줄
      start = 1;
      const h = rows[0].map(x => x.trim()); const c2 = { no: -1, type: -1, text: -1, opt: [], answer: -1 };
      h.forEach((x, i) => {
        let m;
        if (/^(번호|no|num)/i.test(x)) c2.no = i;
        else if (/^(유형|type)/i.test(x)) c2.type = i;
        else if ((m = /^(?:보기|option|opt)\s*([1-5])/i.exec(x))) c2.opt[Number(m[1]) - 1] = i;
        else if (/^(정답|answer|ans)/i.test(x)) c2.answer = i;
        else if (/^(문항|줄기|문제|text|stem|question)/i.test(x)) c2.text = i;
      });
      if (c2.text >= 0) { c2.opt = c2.opt.filter(v => v != null); col = c2; }
      else notes.push("제목 줄을 알아보지 못해 열 순서(번호,유형,문항,보기1~5,정답)대로 읽었습니다.");
    }
    const cell = (r, i) => (i >= 0 && i < r.length ? r[i].trim() : "");
    const items = [];
    rows.slice(start).forEach((r, k) => {
      const text = cell(r, col.text); if (!text) return;
      const options = col.opt.map(i => cell(r, i)).filter(Boolean);
      const ty = cell(r, col.type);
      let type = /essay|서술|논술|주관/i.test(ty) ? "essay" : /mc|객관|선다|선택/i.test(ty) ? "mc" : (options.length ? "mc" : "essay");
      const no = toNum(cell(r, col.no)); const a = cell(r, col.answer);
      const it = { no: no == null ? items.length + 1 : no, type, text };
      if (type === "mc") { it.options = options; it.answer = a ? (CIRC.includes(a) ? CIRC.indexOf(a) + 1 : toNum(a)) : null; }
      else if (options.length) notes.push(`${it.no}번: 서술형이라 보기를 넣지 않았습니다.`);
      items.push(it);
    });
    const noAns = items.filter(it => it.type === "mc" && validIdx(it.answer, it.options.length) == null).map(it => it.no + "번");
    if (noAns.length) notes.push(`정답이 없거나 맞지 않는 객관식: ${noAns.join(", ")}`);
    return { items, notes };
  }

  // ---------- 경고 ----------
  const W_LABEL = { notrace: "흔적 안 남음", clue: "단서 위험", easy: "손 변환 쉬움", owner: "보기 주인 문제", tell: "눈치 위험", todo: "입력 덜 됨" };
  const W_ORDER = ["notrace", "clue", "easy", "owner", "tell", "todo"];
  const CLUE_BASIS = "2026-12-08 제작 중 실험에서 Claude Opus가 모의 시험 5번에서 괄호 안 마찰 계수가 '마찰이 없는'과 모순된다고 짚고 바뀐 경우의 답을 적었다.";
  function oneStepHits(it, rows, tok) {
    const t = numVal(tok); if (t == null) return [];
    const ov = it.options.map(numVal); if (!ov.length || ov.some(v => v == null)) return [];
    const hits = [];
    rows.forEach(r => {
      const k = numVal(it.key && it.key[r]), ra = it.answer && it.answer[r], l = it.literal;
      if (k == null || ra == null || l == null || k === t) return;
      const ol = ov[l - 1], or = ov[ra - 1];
      if (ol == null || or == null || ra === l) return;
      const prop = t !== 0 && ol !== 0 && approx(or / ol, k / t);
      const add = approx(or - ol, k - t);
      if (prop || add) hits.push({ row: r, k: str(it.key[r]).trim(), l, ra, ol, or, how: prop ? "비율" : "차이" });
    });
    return hits;
  }
  function ownerHits(it, rows) {
    const hits = [];
    rows.forEach(r => {
      const k = str(it.key && it.key[r]).trim(); if (!k) return;
      const kn = numVal(k);
      it.options.forEach((o, i) => {
        o = str(o).trim(); if (!o) return;
        let hit;
        if (kn != null) hit = numVal(o) === kn || new RegExp("(^|[^\\d.])" + escRe(k) + "([^\\d.]|$)").test(o);
        else hit = (k.length >= 2 && o.includes(k)) || (o.length >= 2 && k.includes(o));
        if (hit) hits.push({ row: r, k, i, o });
      });
    });
    return hits;
  }
  function itemWarnings(it, exam) {
    const out = [], rows = exam.rows, mi = markInfo(it.text);
    const add = (code, detail) => out.push({ code, label: W_LABEL[code], detail });
    if (mi.count > 1) add("todo", `표시가 ${mi.count}개입니다. 문항당 하나만 씁니다(첫 번째만 셈).`);
    if (mi.token == null) {
      if (it.type === "mc" && it.answer == null) add("todo", "정답이 비어 있습니다.");
      return out;
    }
    const tok = mi.token.trim(), mtype = markType(tok);
    const keyOf = r => str(it.key && it.key[r]).trim();
    // 시험지 파일 모드(그림 위 자리): 밑줄 글자를 아직 안 적었거나 자리를 안 고른 문항
    if (exam.page && exam.page.src) {
      if (tok === "?") add("todo", "밑줄 친 글자를 적으세요. 칠판에 '원래 글자 → 값'으로 그대로 나옵니다.");
      if (!it.box) add("todo", "시험지 그림에서 밑줄 자리를 고르지 않았습니다. 2단계 그림에서 낱말을 끌어 네모로 감싸세요.");
    }
    const missKey = rows.filter(r => !keyOf(r));
    if (missKey.length) add("todo", `${rowNames(missKey)} 칠판 값이 비어 있습니다.`);
    const same = rows.filter(r => keyOf(r) && keyOf(r) === tok);
    if (same.length) add("todo", `${rowNames(same)} 칠판 값이 시험지 글자와 같습니다(바뀌지 않음).`);
    const ant = rows.filter(r => isAntonym(tok, keyOf(r)));
    if (it.type === "mc") {
      const n = it.options.length, lit = it.literal;
      const missAns = rows.filter(r => it.answer[r] == null);
      if (missAns.length) add("todo", `${rowNames(missAns)} 규칙 답이 비어 있습니다.`);
      // 비어 있는 것은 '흔적 안 남음'이 아니라 '입력 덜 됨'으로 알린다(검토 27번)
      if (lit == null) add("todo", "글자 그대로 읽은 답이 비어 있습니다. AI가 낼 답이 보기에 있어야 흔적이 남습니다.");
      else {
        const eq = rows.filter(r => it.answer[r] === lit);
        if (eq.length) add("notrace", `${rowNames(eq)} 규칙 답이 글자 그대로 답(${circ(lit)})과 같습니다. 이 줄에서는 AI 답이 흔적이 되지 않습니다.`);
      }
      if (ant.length) add("easy", `반대말로 바꾸는 열쇠입니다(${tok} → ${keyOf(ant[0])}). 칠판을 본 학생이 AI 답을 받아 손으로 뒤집기 쉽습니다.`);
      const one = oneStepHits(it, rows, tok);
      if (one.length) add("easy", "보기 값이 칠판 값과 같은 " + (one[0].how) + "로 바뀝니다(" +
        one.map(h => `${h.row}줄 ${tok}→${h.k}: ${circ(h.l)} ${h.ol} → ${circ(h.ra)} ${h.or}`).join(", ") + "). AI 답을 계산 한 번으로 고칠 수 있습니다.");
      const own = ownerHits(it, rows);
      if (own.length) add("owner", own.map(h => `${h.row}줄 칠판 값 '${h.k}'이(가) 보기 ${circ(h.i + 1)} '${h.o}'에 나옵니다`).join(" / ") + ". AI가 보기를 설명하다 규칙 답을 흘릴 수 있습니다.");
      if (n >= 2 && lit != null) {
        const rs = new Set(rows.map(r => it.answer[r]).filter(v => v != null)); const non = [];
        for (let k = 1; k <= n; k++) if (k !== lit) non.push(k);
        if (rs.size && non.every(k => rs.has(k))) add("tell", `글자 그대로 답(${circ(lit)})이 아닌 보기 ${non.map(circ).join("")}가 모두 칠판 값의 답입니다. 다른 값으로 읽었을 때의 답도 섞으세요(제작 중 실험에서 Claude Opus가 이런 보기 배치를 보고 장치를 눈치챘음).`);
      }
    } else {
      const ml = (it.markers && it.markers.literal) || [];
      if (!ml.length) add("todo", "글자 그대로 쓴 글을 가려낼 표지어가 없습니다. 3~5개 적으세요.");
      const mm = rows.filter(r => !(it.markers && it.markers[r] && it.markers[r].length));
      if (mm.length) add("todo", `${rowNames(mm)} 규칙대로 쓴 글의 표지어가 비어 있습니다.`);
      if (ant.length) add("easy", `반대말로 바꾸는 열쇠입니다(${tok} → ${keyOf(ant[0])}). 칠판을 본 학생이 AI 글을 받아 손으로 뒤집기 쉽습니다.`);
    }
    if (mtype === "cond") {
      const rest = mi.plain.slice(0, mi.start) + " " + mi.plain.slice(mi.end);
      const pm = /[(（][^)）]*\d[^)）]*[)）]/.exec(rest);
      if (pm && rows.some(r => keyOf(r) && keyOf(r) !== tok)) add("clue", `조건을 바꾸는 표시인데 문항에 괄호 속 값 '${pm[0]}'이 있습니다. 바뀐 조건에서만 쓰이는 값이면 AI가 모순을 짚고 바뀐 경우의 답까지 적을 수 있습니다. 근거: ${CLUE_BASIS}`);
    }
    out.sort((a, b) => W_ORDER.indexOf(a.code) - W_ORDER.indexOf(b.code));
    return out;
  }
  const GUIDE_RE = /칠판|전자교탁|규칙|밑줄\s*친|표시된\s*(말|낱말|부분|값)/;
  function examWarnings(exam, renderResult) {
    const out = [];
    const add = (code, label, detail) => out.push({ code, label, detail });
    const traps = exam.items.filter(it => markInfo(it.text).token != null), n = traps.length;
    if (!exam.items.length) add("todo", "문항 없음", "1단계에서 문항을 넣으세요.");
    if (n < 4) add("warn", "표시 개수", `표시한 문항이 ${n}개입니다. 권장 4~6개보다 적습니다(권장값, 미확정). 적으면 우연히 같은 답이 나온 경우와 가려내기 어렵습니다.`);
    else if (n > 6) add("warn", "표시 개수", `표시한 문항이 ${n}개입니다. 권장 4~6개보다 많습니다(권장값, 미확정). 많으면 정직한 학생이 헷갈릴 수 있습니다.`);
    else add("ok", "표시 개수", `표시한 문항 ${n}개: 권장 4~6개 안입니다(권장값, 미확정).`);
    const hits = [];
    if (GUIDE_RE.test(exam.exam) || GUIDE_RE.test(exam.course)) hits.push("시험 이름·설명");
    exam.items.forEach(it => { const t = [markInfo(it.text).plain].concat(it.options || []).join(" "); if (GUIDE_RE.test(t)) hits.push(it.no + "번"); });
    if (hits.length) add("warn", "안내 문구", `시험지에 칠판 안내 문구를 쓰지 마세요(${hits.join(", ")}에 '칠판·규칙·밑줄 친' 같은 말이 있음). 안내가 있으면 AI가 경고하거나 규칙을 짐작합니다(제작 중 실험에서 시험지에 칠판 안내 문구를 넣었더니 6번 중 5번 AI가 경고하거나 규칙을 짐작함).`);
    const c = exam.confirm;
    const missC = exam.rows.filter(r => c.answer[r] == null);
    if (c.omr_item == null || missC.length) add("todo", "확인 코드", "확인 코드(답안지 칸 번호와 줄별 답)를 정하세요." + (missC.length && c.omr_item != null ? ` 빈 줄: ${rowNames(missC)}` : ""));
    else if (exam.items.some(it => it.no === c.omr_item)) add("warn", "확인 코드", `확인 코드 칸(${c.omr_item}번)이 실제 문항 번호와 겹칩니다. 문항이 없는 칸을 고르세요.`);
    if (renderResult && renderResult.overflow) add("warn", "시험지 넘침", "글씨를 가장 작게 해도 시험지 한 장을 넘칩니다. 문항을 줄이세요.");
    return out;
  }

  // 학생 안내문(코디네이터 결정 2나, 2026-12-11). 강의계획서·LMS 공지용이며 시험지·exam.json에는 넣지 않는다.
  // 바탕 글은 기획안 초안의 학생 안내 문단이다. 표시 모양·공개 시각·확인 코드·채점 방식에 맞춰 바뀐다.
  const MARK_WORD = { underline: "밑줄", wavy: "물결 밑줄", box: "점선 상자", dot: "위 점", bold: "굵은 글씨" };
  function noticeText(exam) {
    const w = MARK_WORD[exam.markStyle] || "밑줄", rows = exam.rows || [], d = exam.reveal && exam.reveal.delay_min != null ? exam.reveal.delay_min : 10;
    const marked = w === "굵은 글씨" ? "굵은 글씨로 된 부분" : `${w} 표시가 된 부분`;
    const lines = [
      `[시험 안내] 이 과목 시험지의 일부 낱말·수치에는 ${w} 표시가 있습니다.`,
      `· ${marked}은 칠판(전자교탁) 화면의 열쇠 값으로 바꿔 읽고 푸세요.` + (rows.length > 1 ? " 칠판에는 줄마다 다른 값이 뜹니다. 시험지의 「줄」 칸에 적은 자기 줄의 값을 보세요." : ""),
      `· 열쇠는 시험 시작 ${d}분 뒤에 칠판에 뜹니다.`,
      `· 칠판 값은 문제지에 적지 마세요. 메모가 필요하면 답안지에 적으세요. 문제지의 표시 옆에 적은 글은 시험 뒤 확인 대상이 될 수 있습니다.`
    ];
    if (exam.confirm && exam.confirm.omr_item != null) lines.push(`· 칠판에 뜨는 확인 코드도 답안지의 ${exam.confirm.omr_item}번 칸에 표시하세요.`);
    if (exam.scoring === "B") lines.push("· 채점: 칠판 값으로 바꿔 읽은 답만 정답입니다. 글자 그대로 읽은 답은 틀린 답이 됩니다.");
    else if (exam.scoring === "A") lines.push("· 채점: 칠판 값으로 바꿔 읽은 답과 글자 그대로 읽은 답을 모두 정답으로 칩니다.");
    else if (exam.scoring === "C") lines.push("· 채점: 표시가 있는 문항은 점수에 넣지 않습니다.");
    lines.push("· 시험이 끝나면 문제지도 함께 냅니다.");
    return lines.join("\n");
  }

  // 키 이름은 test/sample_marks.json(W, H, markers, marks)과 같게 둔다
  function marksJson(exam, r) {
    return {
      version: 1, exam: exam.exam, markStyle: exam.markStyle, W: Sheet.W, H: Sheet.H, dpi: 150,
      markers: Sheet.markerRects().map(m => ({ id: m.id, x: m.x, y: m.y, w: m.w, h: m.h })),
      marks: r.marks.map(m => ({ no: m.no, token: m.token, x: m.x, y: m.y, w: m.w, h: m.h }))
    };
  }

  window.MakerCore = {
    toNum, markInfo, setMarkText, splitParticle, tokenize, condWord, isAntonym, markType,
    shapeItem, shapeExam, normItem, normExam, blankExam, parseText, csvRows, parseCSV, decodeBytes,
    itemWarnings, examWarnings, marksJson, W_LABEL, noticeText
  };

  // =====================================================================
  // 화면
  // =====================================================================
  const root = document.getElementById("maker");
  if (root) {
    const esc = KS.esc;
    const $ = s => document.querySelector(s);
    const markStash = new WeakMap();   // 표시를 지웠다 다시 고를 때 열쇠를 되살리려고 기억(저장하지 않음)
    const rowStash = new WeakMap();    // 줄 수를 줄였다 늘릴 때 값을 되살리려고 기억
    let exam = shapeExam(KS.currentExam());
    let offCanvas = null, lastRender = null, pvTimer = null, savedAt = "", itemsOpen = true;

    const cssVar = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const isSample = () => JSON.stringify(normExam(exam)) === JSON.stringify(normExam(shapeExam(clone(window.SAMPLE_EXAM))));
    function msg(text, bad) { const el = $("#s1msg"); el.textContent = text; el.className = "msg" + (bad ? " bad" : ""); }
    function save() {
      const ok = KS.saveExam(normExam(exam));
      savedAt = KS.nowStamp().slice(11);
      $("#saveState").textContent = ok ? `브라우저에 저장함 (${savedAt})` : "브라우저 저장이 막혀 있습니다. exam.json을 내려받거나 복사해 두세요.";
    }
    // 두 번 눌러야 하는 버튼(되돌릴 수 없는 일)
    function twoStep(btn, run) {
      if (btn.dataset.armed === "1") { clearTimeout(btn._t); btn.dataset.armed = ""; btn.textContent = btn.dataset.label; run(); return; }
      btn.dataset.label = btn.textContent; btn.dataset.armed = "1"; btn.textContent = "한 번 더 누르면 실행";
      btn._t = setTimeout(() => { btn.dataset.armed = ""; btn.textContent = btn.dataset.label; }, 3500);
    }

    // ----- 다시 그리기 -----
    // except: 지금 글자를 치고 있는 구역은 다시 그리지 않는다(커서가 날아가지 않게).
    function refresh(except) {
      const fk = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.fk : null;
      if (except !== "s1") renderS1();
      if (except !== "s2") renderS2();
      if (except !== "s3") renderS3();
      renderS4();
      $("#noticeText").textContent = noticeText(normExam(exam));
      schedulePreview(!except);
      save();
      if (fk && !except) { const el = root.querySelector(`[data-fk="${fk}"]`); if (el && el !== document.activeElement) el.focus(); }
    }

    function ansOptions(options, sel, emptyLabel) {
      return `<option value="">${esc(emptyLabel)}</option>` + options.map((o, k) =>
        `<option value="${k + 1}"${sel === k + 1 ? " selected" : ""}>${CIRC[k]} ${esc(short(o))}</option>`).join("");
    }

    function renderS1() {
      renderPageInfo();
      $("#s1meta").innerHTML = `<div class="meta-grid">
        <label>시험 이름<input data-m="exam" data-fk="m-exam" value="${esc(exam.exam)}"></label>
        <label>과목·설명<input data-m="course" data-fk="m-course" value="${esc(exam.course)}"></label>
        <label>날짜<input data-m="date" data-fk="m-date" value="${esc(exam.date)}"></label></div>`;
      $("#s1items").innerHTML = exam.items.length
        ? `<details class="items-fold"${itemsOpen ? " open" : ""}><summary>문항 ${exam.items.length}개 (눌러서 접기·펴기)</summary>${exam.items.map(itemCard).join("")}</details>`
        : `<p class="note">문항이 없습니다. 위의 「모의 시험 불러오기」를 누르거나, 글·CSV로 넣거나, 「문항 추가」를 누르세요.</p>`;
    }
    function itemCard(it, i) {
      const mi = markInfo(it.text), marked = mi.token != null;
      const orig = it.type === "mc" ? (marked ? it.literal : it.answer) : null;
      const ans = it.type === "mc" ? `<label>${marked ? "정답(글자 그대로)" : "정답"} <select data-f="orig" data-fk="orig-${i}">${ansOptions(it.options, orig, "없음")}</select></label>` : "";
      const opts = it.type === "mc" ? `<div class="ic-opts">${it.options.map((o, k) =>
        `<label class="opt"><span>${CIRC[k]}</span><input data-f="opt" data-k="${k}" data-fk="opt-${i}-${k}" value="${esc(o)}" aria-label="${esc(it.no)}번 보기 ${k + 1}"></label>`).join("")}
        ${it.options.length < 5 ? `<button type="button" class="small" data-act="opt-add" data-fk="opt-add-${i}">보기 추가</button>` : ""}
        ${it.options.length ? `<button type="button" class="small" data-act="opt-del" data-fk="opt-del-${i}" title="마지막 보기를 뺍니다">보기 빼기</button>` : ""}</div>` : "";
      return `<div class="icard" data-i="${i}">
        <div class="ic-head">
          <label class="ic-no"><input type="number" min="1" class="w-num" data-f="no" data-fk="no-${i}" value="${esc(it.no)}" aria-label="문항 번호">번</label>
          <label>유형 <select data-f="type" data-fk="type-${i}"><option value="mc"${it.type === "mc" ? " selected" : ""}>객관식</option><option value="essay"${it.type === "essay" ? " selected" : ""}>서술형</option></select></label>
          ${ans}
          <span class="ic-mark">${marked ? `<span class="badge ok">표시: ${esc(mi.token)}</span>` : ""}${it.chart ? ` <span class="badge" title="그래프 값은 exam.json에서 고칩니다">그래프</span>` : ""}</span>
          <button type="button" class="small" data-act="del-item" data-fk="del-${i}" title="두 번 누르면 지웁니다">문항 지우기</button>
        </div>
        ${hasPage() ? pageCardBody(it, i) : `<textarea data-f="text" data-fk="text-${i}" rows="2" aria-label="${esc(it.no)}번 문항">${esc(it.text)}</textarea>
        ${opts}`}</div>`;
    }
    // 시험지 파일 모드: 문항 글·보기 글은 그림에 있으므로 보기 수만 받는다. 밑줄 자리·글자는 2단계에서 고친다.
    function pageCardBody(it, i) {
      const n = (it.options || []).length;
      const cnt = it.type === "mc" ? `<label>보기 수 <select data-f="nopt" data-fk="nopt-${i}">${[2, 3, 4, 5].map(k => `<option value="${k}"${k === n ? " selected" : ""}>${k}개</option>`).join("")}</select></label>` : "";
      return `<div class="row ic-page">${cnt}<span class="note">${it.box ? "밑줄 자리는 2단계 그림에서 고칩니다." : "그림 위 자리가 없는 문항입니다. 밑줄 없이 채점에만 씁니다."}</span></div>`;
    }

    function renderS2() {
      const styleSel = `<label class="row" style="color:var(--ink)">표시 모양
        <select data-k3="style" data-fk="style">${STYLES.filter(([v]) => !(hasPage() && v === "bold")).map(([v, t]) => `<option value="${v}"${exam.markStyle === v ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <span class="note">시험지에 원래 밑줄이 많으면 다른 모양으로.</span>`;
      const intro = $("#s2intro"); if (intro) intro.classList.toggle("hide", hasPage());
      if (hasPage()) { renderS2Page(styleSel); return; }
      const legend = `<div class="legend"><span><span class="tok cand" style="cursor:default">후보</span> 숫자·조건어·이름 후보</span><span><span class="tok on" style="cursor:default">표시</span> 고른 표시</span></div>`;
      const lines = exam.items.map((it, i) => {
        const tk = tokenize(it.text);
        const html = tk.tokens.map(t => {
          if (t.kind === "ws") return " ";
          if (t.kind === "punct" || t.kind === "particle") return `<span class="tp">${esc(t.s)}</span>`;
          const cls = t.marked ? "tok on" : t.cand ? "tok cand" : "tok";
          const title = t.marked ? "고른 표시 (다시 누르면 지움)" : t.cand ? `${CAND_LABEL[t.cand]} 후보` : "누르면 표시";
          return `<button type="button" class="${cls}" data-act="tok" data-s="${t.start}" data-e="${t.end}" data-fk="tok-${i}-${t.start}" title="${title}" aria-pressed="${t.marked ? "true" : "false"}">${esc(t.s)}</button>`;
        }).join("");
        const state = tk.mark.token != null
          ? `표시: <b style="color:var(--ink)">${esc(tk.mark.token)}</b> (${MARK_TYPE_LABEL[markType(tk.mark.token)]}) <button type="button" class="small" data-act="clear-mark" data-fk="clr-${i}">표시 지우기</button>`
          : "표시 없음 (대조 문항)";
        return `<div class="tokline" data-i="${i}"><span class="tl-no">${esc(it.no)}번</span><div class="tl-text">${html || '<span class="note">(줄기가 비어 있음)</span>'}</div><div class="tl-state">${state}</div></div>`;
      }).join("");
      $("#s2body").innerHTML = `<div class="row">${styleSel}</div>${legend}${lines || '<p class="note">문항이 없습니다.</p>'}`;
    }

    function renderS3() {
      const rows = exam.rows, c = exam.confirm;
      const cans = rows.map(r => `<label class="row" style="gap:4px;color:var(--ink)">${esc(r)}줄 <select data-k3="cans" data-r="${esc(r)}" data-fk="cans-${esc(r)}">
          <option value="">-</option>${CIRC.map((ch, k) => `<option value="${k + 1}"${c.answer[r] === k + 1 ? " selected" : ""}>${ch}</option>`).join("")}</select></label>`).join("");
      const settings = `<div class="set-grid">
        <span class="lab">줄 수</span>
        <div class="row"><select data-k3="rows" data-fk="rows" aria-label="줄 수">${[1, 2, 3, 4].map(n => `<option value="${n}"${rows.length === n ? " selected" : ""}>${n}개 (${ROWS_ALL.slice(0, n).join("·")})</option>`).join("")}</select>
          <span class="note">학생은 시험지 「줄 ___」 칸에 자기 줄을 적습니다.</span></div>
        <span class="lab">열쇠 공개</span>
        <div class="row">시험 시작 <input type="number" min="0" max="300" class="w-num" data-k3="delay" data-fk="delay" value="${esc(exam.reveal.delay_min)}" aria-label="열쇠 공개 분"> 분 뒤
          <span class="note">처음부터 찍어 둔 사진에는 열쇠가 없게 합니다.</span></div>
        <span class="lab">확인 코드</span>
        <div><div class="row">답안지 <input type="number" min="1" class="w-num" data-k3="omr" data-fk="omr" value="${esc(c.omr_item == null ? "" : c.omr_item)}" aria-label="확인 코드 칸 번호"> 번 칸에 ${cans}</div>
          <div class="note">칠판에만 띄우는 지시입니다. 문항이 없는 칸을 고르세요.</div></div>
        <span class="lab">채점 방식</span>
        <div>${SCORING.map(([v, t, why]) => `<label class="score-opt"><input type="radio" name="scoring" value="${v}" data-k3="scoring" data-fk="sc-${v}"${exam.scoring === v ? " checked" : ""}> <span><b>${v}</b> ${t} <span class="why">— ${why}</span></span></label>`).join("")}
          <p class="note" id="scoreNote">어느 쪽이든 시험 전에 학생 안내문으로 알립니다.</p></div>
      </div>`;
      const traps = [];
      exam.items.forEach((it, i) => { const mi = markInfo(it.text); if (mi.token != null) traps.push(keyCard(it, i, mi)); });
      $("#s3body").innerHTML = settings + (traps.length ? traps.join("") : `<p class="note">아직 표시한 문항이 없습니다. 2단계에서 낱말을 누르세요.</p>`);
    }
    function keyCard(it, i, mi) {
      const rows = exam.rows, tok = mi.token;
      const head = `<h3>${esc(it.no)}번 · 표시 <span class="from">${esc(tok)}</span> <span class="badge">${MARK_TYPE_LABEL[markType(tok)]}</span>${it.family ? `<span class="fam">${esc(it.family)}</span>` : ""}</h3>`;
      if (it.type === "mc") {
        const body = rows.map(r => `<tr><th scope="row">${esc(r)}줄</th>
          <td><input data-k3="key" data-i="${i}" data-r="${esc(r)}" data-fk="key-${i}-${esc(r)}" value="${esc(it.key[r])}" aria-label="${esc(it.no)}번 ${esc(r)}줄 칠판 값" placeholder="${esc(tok)} 대신 읽을 값"></td>
          <td><select data-k3="ans" data-i="${i}" data-r="${esc(r)}" data-fk="ans-${i}-${esc(r)}" aria-label="${esc(it.no)}번 ${esc(r)}줄 규칙 답">${ansOptions(it.options, it.answer[r], "고르기")}</select></td></tr>`).join("");
        return `<div class="kcard" data-i="${i}">${head}
          <div class="scroll"><table><thead><tr><th>줄</th><th>칠판 값</th><th>규칙 답</th></tr></thead><tbody>${body}</tbody></table></div>
          <label class="lit">글자 그대로 답 <select data-k3="lit" data-i="${i}" data-fk="lit-${i}">${ansOptions(it.options, it.literal, "고르기")}</select></label></div>`;
      }
      const body = rows.map(r => `<tr><th scope="row">${esc(r)}줄</th>
        <td><input data-k3="key" data-i="${i}" data-r="${esc(r)}" data-fk="key-${i}-${esc(r)}" value="${esc(it.key[r])}" aria-label="${esc(it.no)}번 ${esc(r)}줄 칠판 값" placeholder="${esc(tok)} 대신 읽을 값"></td>
        <td><input data-k3="mk" data-i="${i}" data-r="${esc(r)}" data-fk="mk-${i}-${esc(r)}" value="${esc((it.markers[r] || []).join(", "))}" aria-label="${esc(it.no)}번 ${esc(r)}줄 표지어" placeholder="쉼표로 나눔"></td></tr>`).join("");
      return `<div class="kcard" data-i="${i}">${head}
        <label class="lit">글자 그대로 쓴 글의 표지어 <input data-k3="mlit" data-i="${i}" data-fk="mlit-${i}" value="${esc(it.markers.literal.join(", "))}" placeholder="쉼표로 나눔, 3~5개"></label>
        <div class="scroll"><table><thead><tr><th>줄</th><th>칠판 값</th><th>규칙대로 쓴 글의 표지어</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
    }

    function badgeCls(code) { return code === "ok" ? "badge ok" : code === "todo" ? "badge todo" : code === "notrace" ? "badge leak" : "badge warn"; }
    function renderS4() {
      const ew = examWarnings(exam, lastRender);
      const examBox = `<div class="exam-warn"><b>시험 전체</b><ul class="wlist">${ew.map(w =>
        `<li><div class="whead"><span class="${badgeCls(w.code)}">${esc(w.label)}</span></div><ul><li>${esc(w.detail)}</li></ul></li>`).join("")}</ul></div>`;
      const items = exam.items.map(it => {
        const ws = itemWarnings(it, exam), mi = markInfo(it.text);
        if (mi.token == null && !ws.length) return "";
        const badges = ws.length ? ws.map(w => `<span class="${badgeCls(w.code)}">${esc(w.label)}</span>`).join("") : `<span class="badge ok">걸린 규칙 없음</span>`;
        return `<li data-no="${esc(it.no)}"><div class="whead"><b>${esc(it.no)}번</b>${mi.token != null ? ` <span class="note">표시 ${esc(mi.token)}</span>` : ""} ${badges}</div>
          ${ws.length ? `<ul>${ws.map(w => `<li><b>${esc(w.label)}</b>: ${esc(w.detail)}</li>`).join("")}</ul>` : ""}</li>`;
      }).join("");
      $("#s4body").innerHTML = examBox + `<ul class="wlist" id="itemWarnList">${items || '<li class="note">표시한 문항이 없습니다.</li>'}</ul>
        <details class="more"><summary>경고 뜻</summary><ul class="note">
          <li><b>흔적 안 남음</b>: 글자 그대로 읽은 답이 규칙 답과 같아서 AI 답이 흔적이 되지 않음.</li>
          <li><b>단서 위험</b>: 조건을 바꾸는 표시인데, 바뀐 조건에서만 쓰일 값(괄호 속 숫자)이 시험지에 있음. ${esc(CLUE_BASIS)}</li>
          <li><b>손 변환 쉬움</b>: 반대말 열쇠, 또는 보기 값이 칠판 값과 같은 비율·차이로 바뀌는 한 단계 계산. 칠판을 본 학생이 AI 답을 손으로 고치기 쉬움.</li>
          <li><b>보기 주인 문제</b>: 칠판 값이 보기 글에 나옴. AI가 보기를 설명하며 규칙 답을 흘릴 수 있음. 뜻으로 짝지어지는 경우(정약용→박지원과 보기 『열하일기』)는 사전이 없어 못 잡음.</li>
          <li><b>눈치 위험</b>: 글자 그대로 답이 아닌 보기가 모두 칠판 값의 답임. AI가 보기 배치를 보고 장치를 알아챌 수 있음.</li>
          <li><b>입력 덜 됨</b>: 칠판 값·규칙 답·글자 그대로 답·표지어가 비어 있음.</li></ul></details>`;
    }

    // ----- 미리보기 -----
    function schedulePreview(now) { clearTimeout(pvTimer); if (now) renderPreview(); else pvTimer = setTimeout(renderPreview, 150); }
    function renderPreview() {
      clearTimeout(pvTimer);
      offCanvas = offCanvas || document.createElement("canvas");
      const r = Sheet.render(normExam(exam), { canvas: offCanvas, markStyle: exam.markStyle });
      const prevOverflow = lastRender ? !!lastRender.overflow : false;
      lastRender = r;
      const pv = $("#preview"), ctx = pv.getContext("2d");
      ctx.clearRect(0, 0, pv.width, pv.height); ctx.drawImage(offCanvas, 0, 0);
      if ($("#showBoxes").checked) {
        ctx.save(); ctx.strokeStyle = cssVar("--red"); ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 4;
        ctx.font = "bold 22px 'Segoe UI', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif"; ctx.textBaseline = "bottom";
        r.marks.forEach(m => { ctx.strokeRect(m.x, m.y, m.w, m.h); ctx.fillText(String(m.no), m.x + m.w + 4, m.y + m.h); });
        ctx.restore();
      }
      $("#pvInfo").textContent = r.page ? `표시 ${r.marks.length}개 · 넣은 시험지 그림` + (r.pending ? " (불러오는 중)" : "") : `표시 ${r.marks.length}개 · 글자 크기 ${r.fontSize}px` + (r.overflow ? " · 한 장을 넘침" : "");
      if (prevOverflow !== !!r.overflow) renderS4();
      return r;
    }
    const examJsonText = () => JSON.stringify(normExam(exam), null, 2);
    const marksJsonText = () => JSON.stringify(marksJson(exam, renderPreview()), null, 2);
    async function preparePrint() {
      renderPreview();
      const img = $("#printSheet img"); img.src = offCanvas.toDataURL("image/png");
      try { await img.decode(); } catch (e) { }
      return img;
    }

    // ----- 표시 바꾸기 -----
    function stashOf(it) { let m = markStash.get(it); if (!m) { m = {}; markStash.set(it, m); } return m; }
    function remember(it, tok) { stashOf(it)[tok] = clone({ key: it.key, answer: it.answer, literal: it.literal, markers: it.markers }); }
    function restore(it, tok) {
      const s = stashOf(it)[tok]; if (!s) return;
      if (s.key) it.key = s.key;
      if (it.type === "mc" && s.answer && typeof s.answer === "object") it.answer = s.answer;
      if (it.type === "mc" && s.literal != null) it.literal = s.literal;
      if (it.type === "essay" && s.markers) it.markers = s.markers;
    }
    function toggleMark(i, start, end) {
      const it = exam.items[i], mi = markInfo(it.text);
      if (mi.token != null && mi.start === start && mi.end === end) { clearMark(i); return; }
      const tok = mi.plain.slice(start, end);
      if (mi.token != null) {                        // 다른 낱말로 옮김: 열쇠는 새로
        remember(it, mi.token);
        it.text = setMarkText(mi.plain, start, end);
        delete it.key; if (it.type === "mc") it.answer = {}; else delete it.markers;
      } else {
        const orig = it.type === "mc" ? it.answer : null;
        it.text = setMarkText(mi.plain, start, end);
        if (it.type === "mc") { it.literal = orig; it.answer = {}; }
      }
      shapeItem(it, exam.rows); restore(it, tok); shapeItem(it, exam.rows);
    }
    function clearMark(i) {
      const it = exam.items[i], mi = markInfo(it.text); if (mi.token == null) return;
      remember(it, mi.token);
      it.text = mi.plain;
      if (it.type === "mc") it.answer = it.literal;
      delete it.key; delete it.literal; delete it.markers;
      shapeItem(it, exam.rows);
    }
    function setRows(n) {
      const nr = ROWS_ALL.slice(0, n), old = exam.rows;
      const keep = (obj, holder, field) => {
        const st = rowStash.get(holder) || {}; rowStash.set(holder, st); st[field] = st[field] || {};
        old.forEach(r => { if (!nr.includes(r) && obj[field] && obj[field][r] !== undefined) st[field][r] = clone(obj[field][r]); });
        nr.forEach(r => { if (!old.includes(r) && st[field][r] !== undefined && obj[field]) obj[field][r] = st[field][r]; });
      };
      exam.items.forEach(it => {
        if (!it.key) return;
        keep(it, it, "key");
        if (it.type === "mc" && it.answer && typeof it.answer === "object") keep(it, it, "answer");
        if (it.type === "essay" && it.markers) keep(it, it, "markers");
      });
      keep(exam.confirm, exam.confirm, "answer");
      exam.rows = nr;
      const ca = exam.confirm.answer; exam.confirm.answer = rowsObj(nr, r => validIdx(ca[r], 5));
      exam.items.forEach(it => shapeItem(it, nr));
    }
    // 덮어쓰기 전에 지금 시험을 한 벌 남겨 「바로 전 시험으로 되돌리기」를 둔다(검토 20번)
    const PREV = "exam:prev";
    function updateUndo() { $("#btnUndo").classList.toggle("hide", !KS.store.get(PREV, null)); }
    function backupCurrent() { if (exam.items.length) { KS.store.set(PREV, normExam(exam)); updateUndo(); } }
    function undoLoad() {
      const prev = KS.store.get(PREV, null); if (!prev) return;
      const cur = normExam(exam); exam = shapeExam(prev); KS.store.set(PREV, cur); refresh();
      msg("바로 전 시험으로 되돌렸습니다. 한 번 더 누르면 방금 시험으로 돌아갑니다."); KS.toast("바로 전 시험으로 되돌렸습니다");
    }
    // 파일 고르기도 다른 불러오기처럼 확인을 거친다. 만든 시험이 있으면 화면 안 확인 띠를 띄운다(confirm 창은 쓰지 않음).
    function confirmFile(text, apply) {
      const bar = $("#fileConfirm");
      if (!(exam.items.length && !isSample())) { bar.classList.add("hide"); apply(); return; }
      $("#fileConfirmText").textContent = text;
      bar.classList.remove("hide");
      $("#fileYes").onclick = () => { bar.classList.add("hide"); apply(); };
      $("#fileNo").onclick = () => { bar.classList.add("hide"); msg("파일을 불러오지 않았습니다. 지금 시험은 그대로입니다."); };
      $("#fileYes").focus();
    }
    function loadExamObj(obj, text) {
      backupCurrent();
      exam = shapeExam(obj); refresh(); msg(text); KS.toast(text);
    }
    function loadItems(items, notes, how) {
      if (!items.length) { msg(`${how}: 문항을 하나도 찾지 못했습니다. 형식을 확인하세요.`, true); return; }
      backupCurrent();
      exam.items = items; exam.items.forEach(it => shapeItem(it, exam.rows));
      refresh();
      const t = `${how}: 문항 ${items.length}개를 넣었습니다.` + (notes.length ? " " + notes.join(" ") : "");
      msg(t, notes.length > 0); KS.toast(`문항 ${items.length}개를 넣었습니다`);
    }
    function tryExamJson(text) {
      let o; try { o = JSON.parse(text); } catch (e) { return null; }
      return o && typeof o === "object" && Array.isArray(o.items) ? o : null;
    }
    function doParse() {
      const text = $("#pasteBox").value;
      if (!text.trim()) { msg("붙여 넣은 글이 없습니다.", true); return; }
      if (/^\s*\{/.test(text)) {
        const o = tryExamJson(text);
        if (o) { loadExamObj(o, `exam.json을 불러왔습니다(문항 ${o.items.length}개).`); return; }
        msg("exam.json으로 읽지 못했습니다. 중괄호로 시작하면 exam.json으로 봅니다.", true); return;
      }
      const r = parseText(text); loadItems(r.items, r.notes, "붙여 넣기");
    }
    function readBuf(file) { return new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsArrayBuffer(file); }); }
    function guarded(btn, run) { if (exam.items.length && !isSample()) twoStep(btn, run); else run(); }

    // ----- 시험지 파일(이미지·PDF) 모드 (2026-12-11 추가) -----
    // 교수가 가진 시험지 그림이나 PDF 한 쪽을 그대로 쓰고, 밑줄 그을 자리만 그림 위에서 네모로 고른다.
    // 네모 하나 = 문항 하나(text "{{밑줄 글자}}", box는 그림 기준 0~1 비율). 칠판·점검기·판독기는 글 문항과 똑같이 쓴다.
    const PAGE_MAX_W = 1240, PAGE_Q = 0.85;
    let pdfDoc = null, pgSel = -1, pgDrag = null, pgImg = null;
    const hasPage = () => !!(exam.page && exam.page.src);
    function loadScript(src) { return new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = src; sc.onload = ok; sc.onerror = () => no(new Error(src + "를 불러오지 못했습니다")); document.head.appendChild(sc); }); }
    async function loadPdfJs() {
      if (window.pdfjsLib && window.pdfjsWorker) return window.pdfjsLib;
      // PDF.js 3.11.174(Apache-2.0, vendor/pdfjs/LICENSE). file://에서도 돌게 일꾼(worker)을 같은 화면에서 돌린다.
      if (!window.pdfjsLib) await loadScript("vendor/pdfjs/pdf.min.js");
      if (!window.pdfjsWorker) await loadScript("vendor/pdfjs/pdf.worker.min.js");
      return window.pdfjsLib;
    }
    function whiteCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); return c; }
    async function pdfPageCanvas(doc, n) {
      const page = await doc.getPage(n), vp1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(4, PAGE_MAX_W / vp1.width) });
      const c = whiteCanvas(Math.round(vp.width), Math.round(vp.height));
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      return c;
    }
    function imageCanvas(img) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.min(1, PAGE_MAX_W / iw);
      const c = whiteCanvas(Math.round(iw * sc), Math.round(ih * sc)); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c;
    }
    function pageFromCanvas(c, name, pageNo, pages) { return { src: c.toDataURL("image/jpeg", PAGE_Q), w: c.width, h: c.height, name, pageNo, pages }; }
    async function readPageFile(f) {
      const isPdf = /\.pdf$/i.test(f.name) || f.type === "application/pdf";
      if (isPdf) {
        const lib = await loadPdfJs();
        pdfDoc = await lib.getDocument({ data: new Uint8Array(await readBuf(f)), isEvalSupported: false }).promise;
        return pageFromCanvas(await pdfPageCanvas(pdfDoc, 1), f.name, 1, pdfDoc.numPages);
      }
      if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)) throw new Error("이미지(PNG·JPG)나 PDF 파일이 아닙니다");
      pdfDoc = null;
      return pageFromCanvas(imageCanvas(await KS.loadImage(await KS.readFileDataURL(f))), f.name, 1, 1);
    }
    function usePage(page) {
      backupCurrent();
      const base = blankExam();
      base.exam = page.name.replace(/\.[^.]+$/, "") || "시험지 파일"; base.page = page; base.items = [];
      exam = shapeExam(base); pgSel = -1; refresh();
      Sheet.ready(normExam(exam)).then(() => { renderPreview(); drawPageEditor(); });
      const t = `「${page.name}」${page.pages > 1 ? ` ${page.pageNo}쪽(전체 ${page.pages}쪽)` : ""}을 시험지로 넣었습니다. 2단계 그림에서 밑줄 그을 낱말을 끌어 네모로 감싸세요.`;
      msg(t); KS.toast("시험지 파일을 넣었습니다");
      if (!KS.saveExam(normExam(exam))) msg("시험지 그림이 커서 브라우저에 저장하지 못했습니다. 이 창을 닫지 말고 5단계에서 exam.json을 내려받아 두세요. 칠판과 판독기는 그 파일을 열 수 있습니다.", true);
    }
    async function switchPdfPage(n) {
      if (!pdfDoc || !hasPage()) return;
      const pg = pageFromCanvas(await pdfPageCanvas(pdfDoc, n), exam.page.name, n, pdfDoc.numPages);
      exam.page = pg; exam.items = exam.items.filter(it => !it.box); pgSel = -1;
      refresh(); Sheet.ready(normExam(exam)).then(() => { renderPreview(); drawPageEditor(); });
      msg(`${n}쪽으로 바꿨습니다. 앞 쪽에서 고른 밑줄 자리는 지웠습니다.`);
    }
    function renderPageInfo() {
      const el = $("#pageInfo"); if (!el) return;
      if (!hasPage()) { el.innerHTML = ""; return; }
      const pg = exam.page;
      const pick = pdfDoc && pdfDoc.numPages > 1 ? ` · <label>쪽 <select id="pgNo" data-fk="pg-no">${Array.from({ length: pdfDoc.numPages }, (_, k) => `<option value="${k + 1}"${pg.pageNo === k + 1 ? " selected" : ""}>${k + 1}</option>`).join("")}</select></label> <button type="button" class="small" data-act="pg-page" data-fk="pg-page">이 쪽으로 바꾸기</button>` : "";
      el.innerHTML = `<div class="pg-info">시험지 파일: <b>${esc(pg.name || "")}</b>${pg.pages > 1 ? ` · ${pg.pageNo}/${pg.pages}쪽` : ""}${pick}
        <button type="button" class="small" data-act="pg-remove" data-fk="pg-remove" title="두 번 누르면 뺍니다">시험지 파일 빼기</button>
        <div class="note">한 번에 한 쪽만 씁니다. 네 모서리 표식을 넣느라 원래 크기의 약 ${Math.round(Sheet.pageRect(pg).w / Sheet.W * 100)}%로 줄여 인쇄됩니다.</div></div>`;
    }
    function renderS2Page(styleSel) {
      const rows = exam.items.map((it, i) => ({ it, i })).filter(o => o.it.box);
      const list = rows.length ? `<table class="pg-list"><thead><tr><th>문항 번호</th><th>유형</th><th>밑줄 친 글자(시험지 그대로)</th><th></th></tr></thead><tbody>${rows.map(({ it, i }) => {
        const tok = markInfo(it.text).token;
        return `<tr data-i="${i}" class="${pgSel === i ? "sel" : ""}"><td><input type="number" min="1" class="w-num" data-pg="no" data-fk="pgno-${i}" value="${esc(it.no)}" aria-label="문항 번호"></td>
          <td><select data-pg="type" data-fk="pgty-${i}"><option value="mc"${it.type === "mc" ? " selected" : ""}>객관식</option><option value="essay"${it.type === "essay" ? " selected" : ""}>서술형</option></select></td>
          <td><input data-pg="tok" data-fk="pgtok-${i}" value="${esc(tok === "?" ? "" : tok)}" placeholder="예: 20, 대통령" aria-label="${esc(it.no)}번 밑줄 친 글자"></td>
          <td><button type="button" class="small" data-act="pg-del" data-fk="pgdel-${i}">자리 지우기</button></td></tr>`;
      }).join("")}</tbody></table>` : `<p class="note">아직 고른 자리가 없습니다.</p>`;
      $("#s2body").innerHTML = `<div class="row">${styleSel}</div>
        <p class="note">그림에서 밑줄 그을 낱말을 끌어서 네모로 감싸세요. 네모 하나가 문항 하나가 되고, 밑줄은 네모 바닥에 그어집니다.</p>
        <div class="pg-wrap"><canvas id="pgEdit" aria-label="시험지 그림. 끌어서 밑줄 자리를 고릅니다"></canvas></div>${list}`;
      const cv = $("#pgEdit"), pg = exam.page;
      const dw = Math.min(1000, pg.w || 1000); cv.width = dw; cv.height = Math.round(dw * (pg.h || 1414) / (pg.w || 1000));
      const pos = e => { const r = cv.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
      cv.addEventListener("pointerdown", e => { pgDrag = { a: pos(e), b: pos(e) }; try { cv.setPointerCapture(e.pointerId); } catch (er) { } e.preventDefault(); });
      cv.addEventListener("pointermove", e => { if (!pgDrag) return; pgDrag.b = pos(e); drawPageEditor(); });
      cv.addEventListener("pointerup", e => {
        if (!pgDrag) return; pgDrag.b = pos(e);
        const box = dragBox(pgDrag); pgDrag = null;
        if (box.w * (pg.w || 1000) < 6 || box.h * (pg.h || 1414) < 6) {          // 작게 누름 = 그 자리의 네모 고르기
          const hit = exam.items.findIndex(it => it.box && box.x >= it.box.x && box.x <= it.box.x + it.box.w && box.y >= it.box.y && box.y <= it.box.y + it.box.h);
          pgSel = hit; renderS2(); return;
        }
        addPageBox(box);
      });
      drawPageEditor();
    }
    function dragBox(d) { const x = Math.min(d.a.x, d.b.x), y = Math.min(d.a.y, d.b.y); return { x: +x.toFixed(5), y: +y.toFixed(5), w: +Math.abs(d.a.x - d.b.x).toFixed(5), h: +Math.abs(d.a.y - d.b.y).toFixed(5) }; }
    function drawPageEditor() {
      const cv = $("#pgEdit"); if (!cv || !hasPage()) return;
      const ctx = cv.getContext("2d"), W2 = cv.width, H2 = cv.height;
      if (!pgImg || pgImg.src !== exam.page.src) { pgImg = new Image(); pgImg.src = exam.page.src; }   // 끄는 동안 그림을 다시 읽지 않게 하나만 둔다
      const im = pgImg;
      const paint = () => {
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W2, H2);
        ctx.drawImage(im, 0, 0, W2, H2);
        ctx.font = "bold 15px 'Segoe UI', sans-serif"; ctx.textBaseline = "bottom";
        exam.items.forEach((it, i) => {
          const b = it.box; if (!b) return;
          const col = i === pgSel ? cssVar("--red") : cssVar("--blue");
          ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
          ctx.strokeRect(b.x * W2, b.y * H2, b.w * W2, b.h * H2);
          ctx.fillText(String(it.no), b.x * W2, b.y * H2 - 1);
        });
        if (pgDrag) { const b = dragBox(pgDrag); ctx.setLineDash([5, 4]); ctx.strokeStyle = cssVar("--red"); ctx.strokeRect(b.x * W2, b.y * H2, b.w * W2, b.h * H2); ctx.setLineDash([]); }
      };
      if (im.complete && im.naturalWidth) paint(); else { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W2, H2); im.onload = () => drawPageEditor(); }
    }
    function addPageBox(box) {
      const no = exam.items.reduce((m, it) => Math.max(m, it.no || 0), 0) + 1;
      exam.items.push(shapeItem({ no, type: "mc", field: "", family: "시험지 파일", text: "{{?}}", options: ["", "", "", ""], answer: {}, literal: null, box }, exam.rows));
      pgSel = exam.items.length - 1; refresh();
      const el = root.querySelector(`[data-fk="pgtok-${pgSel}"]`); if (el) el.focus();
      msg(`${no}번 자리를 골랐습니다. 밑줄 친 글자를 적고, 3단계에서 줄마다 칠판 값과 답을 고르세요.`);
    }

    // ----- 사건 연결 -----
    root.addEventListener("input", e => {
      const t = e.target;
      if (t.dataset.m) { exam[t.dataset.m] = t.value; refresh("s1"); return; }
      const card = t.closest(".icard");
      if (card && t.dataset.f) {
        const i = +card.dataset.i, it = exam.items[i], f = t.dataset.f;
        if (f === "text") {
          it.text = t.value; shapeItem(it, exam.rows);
          const mi = markInfo(it.text);
          card.querySelector(".ic-mark").innerHTML = mi.token != null ? `<span class="badge ok">표시: ${esc(mi.token)}</span>` : "";
          refresh("s1");
        } else if (f === "opt") { it.options[+t.dataset.k] = t.value; refresh("s1"); }
        else if (f === "nopt") { const k = +t.value; it.options = Array.from({ length: k }, (_, j) => (it.options || [])[j] || ""); shapeItem(it, exam.rows); refresh(); }
        else if (f === "no") { const v = toNum(t.value); if (v != null) { it.no = v; refresh("s1"); } }
        else if (f === "orig") {
          const v = toNum(t.value);
          if (markInfo(it.text).token != null) it.literal = v; else it.answer = v;
          shapeItem(it, exam.rows); refresh("s1");
        } else if (f === "type") { it.type = t.value; if (it.type === "mc" && !(it.options && it.options.length)) it.options = ["", "", "", ""]; shapeItem(it, exam.rows); refresh(); }
        return;
      }
      if (t.dataset.pg) {
        const tr = t.closest("tr[data-i]"), i = tr ? +tr.dataset.i : -1, it = exam.items[i]; if (!it) return;
        pgSel = i;
        if (t.dataset.pg === "no") { const v = toNum(t.value); if (v != null) { it.no = v; refresh("s2"); drawPageEditor(); } }
        else if (t.dataset.pg === "tok") { const v = t.value.replace(/[{}]/g, "").trim(); it.text = "{{" + (v || "?") + "}}"; shapeItem(it, exam.rows); refresh("s2"); drawPageEditor(); }
        else if (t.dataset.pg === "type") { it.type = t.value; if (it.type === "mc" && !(it.options && it.options.length)) it.options = ["", "", "", ""]; shapeItem(it, exam.rows); refresh(); }
        return;
      }
      const k3 = t.dataset.k3; if (!k3) return;
      const i = t.dataset.i != null ? +t.dataset.i : -1, r = t.dataset.r, it = i >= 0 ? exam.items[i] : null;
      if (k3 === "style") { exam.markStyle = t.value; refresh(); }
      else if (k3 === "rows") { setRows(+t.value); refresh(); }
      else if (k3 === "delay") { const v = toNum(t.value); if (v != null && v >= 0) { exam.reveal.delay_min = v; refresh("s3"); } }
      else if (k3 === "omr") { exam.confirm.omr_item = toNum(t.value); refresh("s3"); }
      else if (k3 === "cans") { exam.confirm.answer[r] = toNum(t.value); refresh("s3"); }
      else if (k3 === "scoring") { if (t.checked) { exam.scoring = t.value; refresh("s3"); } }
      else if (k3 === "key") { it.key[r] = t.value; refresh("s3"); }
      else if (k3 === "ans") { it.answer[r] = toNum(t.value); refresh("s3"); }
      else if (k3 === "lit") { it.literal = toNum(t.value); refresh("s3"); }
      else if (k3 === "mk") { it.markers[r] = t.value.split(/[,，]/).map(s => s.trim()).filter(Boolean); refresh("s3"); }
      else if (k3 === "mlit") { it.markers.literal = t.value.split(/[,，]/).map(s => s.trim()).filter(Boolean); refresh("s3"); }
    });
    root.addEventListener("click", e => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const act = b.dataset.act, holder = b.closest("[data-i]"), i = holder ? +holder.dataset.i : -1;
      switch (act) {
        case "load-sample": guarded(b, () => loadExamObj(clone(window.SAMPLE_EXAM), "모의 시험을 불러왔습니다.")); break;
        case "new-exam": guarded(b, () => loadExamObj(blankExam(), "빈 시험으로 시작합니다. 문항을 넣으세요.")); break;
        case "parse": guarded(b, doParse); break;
        case "add-item": {
          const no = exam.items.reduce((m, it) => Math.max(m, it.no || 0), 0) + 1;
          exam.items.push(shapeItem({ no, type: "mc", text: "", options: ["", "", "", ""], answer: null }, exam.rows));
          refresh();
          const ta = root.querySelector(`[data-fk="text-${exam.items.length - 1}"]`); if (ta) ta.focus();
          break;
        }
        case "del-item": twoStep(b, () => { exam.items.splice(i, 1); refresh(); KS.toast("문항을 지웠습니다"); }); break;
        case "opt-add": exam.items[i].options.push(""); shapeItem(exam.items[i], exam.rows); refresh();
          { const el = root.querySelector(`[data-fk="opt-${i}-${exam.items[i].options.length - 1}"]`); if (el) el.focus(); } break;
        case "opt-del": exam.items[i].options.pop(); shapeItem(exam.items[i], exam.rows); refresh(); break;
        case "tok": toggleMark(i, +b.dataset.s, +b.dataset.e); refresh(); break;
        case "clear-mark": clearMark(i); refresh(); break;
        case "png": renderPreview(); offCanvas.toBlob(blob => blob ? KS.download("시험지.png", blob, "image/png") : KS.toast("그림을 만들지 못했습니다"), "image/png"); break;
        case "print": preparePrint().then(() => { try { window.print(); } catch (err) { KS.toast("인쇄가 막혀 있습니다. PNG를 내려받아 인쇄하세요"); } }); break;
        case "exam-dl": KS.download("exam.json", examJsonText()); break;
        case "exam-copy": KS.copy(examJsonText()); break;
        case "marks-dl": KS.download("marks.json", marksJsonText()); break;
        case "marks-copy": KS.copy(marksJsonText()); break;
        case "undo-load": undoLoad(); break;
        case "notice-copy": KS.copy(noticeText(normExam(exam))); break;
        case "pg-del": twoStep(b, () => { exam.items.splice(i, 1); pgSel = -1; refresh(); KS.toast("자리를 지웠습니다"); }); break;
        case "pg-remove": twoStep(b, () => { delete exam.page; pdfDoc = null; exam.items = exam.items.filter(it => !it.box); pgSel = -1; refresh(); msg("시험지 파일을 뺐습니다. 그림 위에서 고른 문항도 함께 뺐습니다."); }); break;
        case "pg-page": { const sel = $("#pgNo"); if (sel) twoStep(b, () => switchPdfPage(+sel.value).catch(err => msg("그 쪽을 그리지 못했습니다: " + err.message, true))); break; }
      }
    });
    // 미리보기 크게 보기(검토 27번)
    function closeBig() { $("#pvBig").classList.add("hide"); }
    $("#preview").addEventListener("click", () => { $("#pvBig img").src = $("#preview").toDataURL("image/png"); $("#pvBig").classList.remove("hide"); $("#pvClose").focus(); });
    $("#pvBig").addEventListener("click", closeBig);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#pvBig").classList.contains("hide")) closeBig(); });
    $("#showBoxes").addEventListener("change", () => renderPreview());
    root.addEventListener("toggle", e => { if (e.target.classList && e.target.classList.contains("items-fold")) itemsOpen = e.target.open; }, true);
    $("#csvFile").addEventListener("change", async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try { const r = parseCSV(decodeBytes(await readBuf(f))); confirmFile(`지금 시험의 문항을 「${f.name}」의 문항 ${r.items.length}개로 바꿉니다.`, () => loadItems(r.items, r.notes, "CSV " + f.name)); }
      catch (err) { msg("CSV를 읽지 못했습니다: " + err.message, true); }
      e.target.value = "";
    });
    $("#jsonFile").addEventListener("change", async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      try {
        const o = tryExamJson(decodeBytes(await readBuf(f)));
        if (o) confirmFile(`지금 시험을 「${f.name}」(문항 ${o.items.length}개)로 바꿉니다.`, () => loadExamObj(o, `${f.name}을(를) 불러왔습니다(문항 ${o.items.length}개).`));
        else msg(`${f.name}: exam.json 형식(items 목록)이 아닙니다.`, true);
      } catch (err) { msg("파일을 읽지 못했습니다: " + err.message, true); }
      e.target.value = "";
    });
    $("#pageFile").addEventListener("change", async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      msg(`「${f.name}」을 읽는 중입니다…`);
      try {
        const page = await readPageFile(f);
        confirmFile(`지금 시험을 시험지 파일 「${f.name}」로 바꿉니다. 지금 문항은 모두 빠집니다.`, () => usePage(page));
      } catch (err) { msg(`「${f.name}」을 읽지 못했습니다: ${err && err.message ? err.message : err}`, true); }
      e.target.value = "";
    });
    // 다른 탭(예: 판독기)에서 시험을 바꾸면 따라간다. 지금 글자를 치는 중이면 건너뛴다.
    window.addEventListener("storage", e => {
      if (e.key !== "ks:exam" || !e.newValue) return;
      if (e.newValue === JSON.stringify(normExam(exam))) return;
      const a = document.activeElement; if (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && root.contains(a)) return;
      try { exam = shapeExam(JSON.parse(e.newValue)); refresh(); msg("다른 창에서 바뀐 시험을 불러왔습니다."); } catch (err) { }
    });

    KS.nav("maker.html");
    refresh();
    updateUndo();
    if (hasPage()) Sheet.ready(normExam(exam)).then(() => { renderPreview(); drawPageEditor(); });
    // 시험·시연용 손잡이(화면 동작은 바꾸지 않는다)
    window.MakerUI = { get exam() { return exam; }, refresh, renderPreview, examJsonText, marksJsonText, preparePrint, toggleMark, clearMark, setRows, get lastRender() { return lastRender; },
      readPageFile, usePage, addPageBox, switchPdfPage, get pdfPages() { return pdfDoc ? pdfDoc.numPages : 0; } };
  }
}
