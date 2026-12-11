// ③ 흔적 판독기 화면.
// 원칙: 판정하지 않는다. 서로 다른 근거가 2종 이상 겹칠 때만 "추가 확인 권장". 1종은 "참고".
// 근거 종류: (가) 답 패턴 = F1 AI 예상 답 일치 또는 F2 다른 줄 열쇠 일치(같은 원인에서 나올 수 있어 1종으로 셈)
//           (나) 회수 문제지 흔적 = F4. 확인 코드(F3)는 근거가 아니라 해석을 돕는 정보.
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = KS.esc;
  const CIRC = ["①", "②", "③", "④", "⑤", "⑥"];
  // 문턱(화면 문구와 같이 바꿀 것)
  const F1_STRONG_K = 3, F1_STRONG_P = 0.01, F1_WEAK_K = 2;
  const F2_K = 3, F2_FRAC = 0.75, F2_P = 0.01;

  const st = {
    exam: null, examFrom: "current", answersText: null, answersName: "", seatsText: null, seatsName: "",
    photos: [], mock: false, students: [], seatMap: null, warnings: [], photoRes: {}, photoOrder: [], master: null, ran: false,
    masterPng: null, marksJson: null
  };
  const settings = Object.assign({ scoring: null, nearCounts: true, summaryOnly: false, seatView: false }, KS.store.get("reader:settings", {}));
  const saveSettings = () => KS.store.set("reader:settings", settings);

  // ---------------- 파일 읽기·CSV ----------------
  function readText(file) {           // UTF-8로 읽고, 깨지면 EUC-KR(엑셀 한글 CSV)로 다시 읽는다
    return new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => {
        const buf = r.result;
        try { ok(new TextDecoder("utf-8", { fatal: true }).decode(buf)); }
        catch (e) { try { ok(new TextDecoder("euc-kr").decode(buf)); } catch (e2) { ok(new TextDecoder("utf-8").decode(buf)); } }
      };
      r.onerror = no; r.readAsArrayBuffer(file);
    });
  }
  function parseCSV(text) {
    text = String(text || "").replace(/^﻿/, "");
    const rows = []; let row = [], f = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
      if (c === '"') { q = true; continue; }
      if (c === ",") { row.push(f); f = ""; continue; }
      if (c === "\r") continue;
      if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; continue; }
      f += c;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return rows.filter(r => r.some(v => String(v).trim() !== ""));
  }
  function normSeat(s) {
    s = String(s == null ? "" : s).trim().toUpperCase().replace(/\s+/g, "");
    const m = /^([A-Z])[-_]?0*(\d+)$/.exec(s);
    return m ? `${m[1]}-${String(+m[2]).padStart(2, "0")}` : s;
  }
  function seatFromName(name) {
    const base = String(name).replace(/\.[^.]+$/, "");
    const m = /([A-Za-z])[-_ ]?(\d{1,3})/.exec(base);
    return m ? normSeat(m[1] + "-" + m[2]) : normSeat(base);
  }
  function toNum(v) {
    v = String(v == null ? "" : v).trim(); if (!v) return null;
    const ci = CIRC.indexOf(v[0]); if (ci >= 0) return ci + 1;
    const n = parseInt(v, 10); return isNaN(n) ? null : n;
  }
  const isTrap = it => /\{\{.+?\}\}/.test(it.text || "");
  const markOf = it => Sheet.markToken(it.text) || "";
  function trapList(exam) {
    return (exam.items || []).filter(it => isTrap(it) && ((it.type === "mc" && it.literal != null) || (it.type === "essay" && it.markers && it.markers.literal)));
  }
  function examLines(exam, students) {
    if (exam.rows && exam.rows.length) return exam.rows.slice();
    return Array.from(new Set(students.map(s => s.line).filter(Boolean))).sort();
  }

  function parseAnswers(text, exam) {
    const rows = parseCSV(text), warn = [];
    if (rows.length < 2) throw new Error("답 CSV에 학생 줄이 없습니다.");
    const head = rows[0].map(h => String(h).trim().replace(/\s+/g, ""));
    const find = names => head.findIndex(h => names.indexOf(h) >= 0);
    const iSeat = find(["좌석", "좌석번호", "seat"]), iLine = find(["줄", "line", "row"]), iConf = find(["확인코드", "확인", "confirm"]);
    if (iSeat < 0) throw new Error("답 CSV 첫 줄에 '좌석' 열이 없습니다.");
    const essays = (exam.items || []).filter(it => it.type === "essay");
    const col = {};
    (exam.items || []).forEach(it => {
      let k = head.indexOf(String(it.no)); if (k < 0) k = head.indexOf(it.no + "번");
      if (k < 0 && it.type === "essay") { k = head.indexOf("서술" + it.no); if (k < 0 && essays.length === 1) k = head.indexOf("서술"); }
      if (k >= 0) col[it.no] = k; else warn.push(`${it.no}번 문항 열이 없습니다(빈 답으로 봅니다).`);
    });
    const seen = new Set(), lines = exam.rows || [];
    const students = rows.slice(1).map(r => {
      const seat = normSeat(r[iSeat]);
      let line = iLine >= 0 ? String(r[iLine] || "").trim().toUpperCase() : "";
      if (!line && /^[A-Z]-/.test(seat)) line = seat[0];
      if (lines.length && lines.indexOf(line) < 0) warn.push(`좌석 ${seat}: 줄 '${line}'이 시험의 줄(${lines.join(", ")})에 없습니다.`);
      if (seen.has(seat)) warn.push(`좌석 ${seat}가 두 번 나옵니다.`); seen.add(seat);
      // 잘못된 값은 지금처럼 빈 답(또는 그 숫자)으로 두되, 좌석별로 알린다(검토 15번). 읽는 값은 바꾸지 않는다.
      if (seat && r.length < head.length) warn.push(`좌석 ${seat}: 칸이 ${head.length - r.length}개 모자랍니다(빈 답으로 봅니다).`);
      const ans = {}, essay = {};
      (exam.items || []).forEach(it => {
        const v = col[it.no] != null ? r[col[it.no]] : "";
        if (it.type === "essay") essay[it.no] = String(v || "");
        else {
          ans[it.no] = toNum(v);
          const raw = String(v == null ? "" : v).trim(), n = (it.options || []).length;
          if (seat && raw && ans[it.no] == null) warn.push(`좌석 ${seat} ${it.no}번: 숫자가 아닌 답 '${raw}'(빈 답으로 봅니다).`);
          else if (seat && ans[it.no] != null && n && (ans[it.no] < 1 || ans[it.no] > n)) warn.push(`좌석 ${seat} ${it.no}번: 보기에 없는 번호 ${ans[it.no]}.`);
        }
      });
      const conf = iConf >= 0 ? toNum(r[iConf]) : null;
      if (seat && iConf >= 0 && String(r[iConf] || "").trim() && (conf == null || conf < 1 || conf > 5)) warn.push(`좌석 ${seat}: 확인코드 '${String(r[iConf]).trim()}'는 1~5가 아닙니다.`);
      return { seat, line, ans, essay, confirm: conf };
    }).filter(s => s.seat);
    if (exam.confirm && iConf < 0) warn.push("'확인코드' 열이 없어 확인 코드를 맞춰 보지 않습니다.");
    return { students, warn };
  }
  function parseSeats(text) {
    const rows = parseCSV(text); if (rows.length < 2) return null;
    const head = rows[0].map(h => String(h).trim());
    const i = n => head.indexOf(n);
    const iS = i("좌석"), iL = i("줄"), iR = i("행"), iC = i("열");
    if (iS < 0 || iR < 0 || iC < 0) throw new Error("좌석표 CSV에는 좌석, 행, 열 열이 있어야 합니다.");
    const map = {};
    rows.slice(1).forEach(r => { const s = normSeat(r[iS]); if (s) map[s] = { line: iL >= 0 ? String(r[iL]).trim().toUpperCase() : "", row: +r[iR], col: +r[iC] }; });
    return map;
  }

  // ---------------- 분류·통계 ----------------
  function classifyEssay(text, it) {
    text = String(text || ""); if (!text.trim()) return null;
    let best = null, bestN = 0, tie = false;
    Object.keys(it.markers || {}).forEach(k => {
      const n = (it.markers[k] || []).filter(w => w && text.indexOf(w) >= 0).length;
      if (n > bestN) { best = k; bestN = n; tie = false; } else if (n > 0 && n === bestN) tie = true;
    });
    return bestN > 0 && !tie ? best : null;
  }
  // 덫 문항 한 개에 대한 응답 범주: literal(글자 그대로) / rule(자기 줄 규칙 답) / row:X(다른 줄 X의 규칙 답) / other / blank
  function respCat(s, it, lines) {
    if (it.type === "essay") {
      const c = classifyEssay(s.essay[it.no], it);
      if (c === "literal") return "literal"; if (c === s.line) return "rule"; if (c) return "row:" + c; return s.essay[it.no] && s.essay[it.no].trim() ? "unknown" : "blank";
    }
    const v = s.ans[it.no]; if (v == null) return "blank";
    if (v === it.literal) return "literal";
    const a = it.answer || {};
    if (v === a[s.line]) return "rule";
    for (const L of lines) if (L !== s.line && v === a[L] && a[L] !== a[s.line] && a[L] !== it.literal) return "row:" + L;
    return "other";
  }
  function discriminates(it, mine, other) {
    if (it.type === "essay") return !!(it.markers && it.markers[other] && it.markers[other].length) && other !== mine;
    const a = it.answer || {}; return a[other] != null && a[other] !== a[mine] && a[other] !== it.literal;
  }
  function tailProb(ps, k) {           // 포아송-이항 분포 P(X ≥ k)
    let dp = [1];
    for (const p of ps) { const nd = new Array(dp.length + 1).fill(0); for (let j = 0; j < dp.length; j++) { nd[j] += dp[j] * (1 - p); nd[j + 1] += dp[j] * p; } dp = nd; }
    let s = 0; for (let j = k; j < dp.length; j++) s += dp[j]; return Math.min(1, s);
  }
  function oneIn(p) {
    if (!(p > 0)) return "약 1/∞";
    const N = 1 / p;
    if (N < 1.5) return "흔함(1/1 수준)";
    let r; if (N < 100) r = Math.round(N); else { const e = Math.pow(10, Math.floor(Math.log10(N)) - 1); r = Math.round(N / e) * e; }
    return "약 1/" + r.toLocaleString("ko-KR");
  }
  const pct = x => Math.round(x * 100) + "%";

  function analyze() {
    const ex = st.exam, S = st.students, traps = trapList(ex), lines = examLines(ex, S);
    S.forEach(s => { s.cat = {}; traps.forEach(it => s.cat[it.no] = respCat(s, it, lines)); });
    S.forEach(s => {
      const others = S.filter(o => o !== s), n = others.length;
      const items = traps.map(it => {
        const c = others.filter(o => o.cat[it.no] === "literal").length;
        return { it, mine: s.cat[it.no], lit: s.cat[it.no] === "literal", share: n ? c / n : 0, c, n, p: (c + 1) / (n + 2) };
      });
      const k = items.filter(x => x.lit).length, p = tailProb(items.map(x => x.p), k);
      s.f1 = { k, n: traps.length, p, items, strong: k >= F1_STRONG_K && p < F1_STRONG_P, weak: k >= F1_WEAK_K };
      // F2: 다른 줄 열쇠
      let best = null;
      lines.filter(L => L !== s.line).forEach(L => {
        const D = traps.filter(it => discriminates(it, s.line, L)); if (D.length < 2) return;
        const same = S.filter(o => o !== s && o.line === s.line);
        const its = D.map(it => { const c = same.filter(o => o.cat[it.no] === "row:" + L).length; return { it, match: s.cat[it.no] === "row:" + L, p: (c + 1) / (same.length + 2) }; });
        const m = its.filter(x => x.match).length, pp = tailProb(its.map(x => x.p), m);
        const c = { other: L, m, n: D.length, p: pp, items: its, strong: m >= F2_K && m / D.length >= F2_FRAC && pp < F2_P };
        if (!best || c.m > best.m || (c.m === best.m && c.p < best.p)) best = c;
      });
      s.f2 = best;
      // F3: 확인 코드
      const cf = ex.confirm;
      if (!cf || !cf.answer) s.f3 = { st: "na" };
      else if (s.confirm == null) s.f3 = { st: "blank" };
      else if (s.confirm === cf.answer[s.line]) s.f3 = { st: "ok" };
      else { const L = lines.find(L => L !== s.line && cf.answer[L] === s.confirm); s.f3 = L ? { st: "otherline", line: L } : { st: "wrong" }; }
      // F4: 회수 문제지
      const pr = st.photoRes[s.seat];
      if (pr && pr.res && pr.res.ok) {
        const d = pr.res.detections;
        s.f4 = { res: pr.res, name: pr.name, near: d.filter(x => x.kind === "near"), alter: d.filter(x => x.kind === "alter"), other: d.filter(x => x.kind === "other") };
        s.f4.counted = s.f4.alter.concat(settings.nearCounts ? s.f4.near : []);
      } else s.f4 = pr ? { failed: pr.res ? pr.res.reason : "판독 실패", name: pr.name, counted: [], near: [], alter: [], other: [] } : null;
      s.pattern = s.f1.strong || !!(s.f2 && s.f2.strong);
      s.trace = !!(s.f4 && s.f4.counted.length);
      s.types = (s.pattern ? 1 : 0) + (s.trace ? 1 : 0);
      s.weak = !s.types && (s.f1.weak || !!(s.f4 && s.f4.near.length && !settings.nearCounts));
      s.minP = Math.min(s.f1.strong || s.f1.weak ? s.f1.p : 1, s.f2 && s.f2.strong ? s.f2.p : 1);
    });
    const rec = S.filter(s => s.types >= 2).sort((a, b) => a.minP - b.minP || a.seat.localeCompare(b.seat));
    const group = s => s.types === 1 && s.pattern && s.f3.st === "ok" ? 0 : s.types === 1 && s.trace && !s.pattern ? 1 : s.types === 1 ? 2 : 3;
    const ref = S.filter(s => s.types === 1 || (s.types === 0 && s.weak)).sort((a, b) => group(a) - group(b) || a.minP - b.minP || a.seat.localeCompare(b.seat));
    return { traps, lines, rec, ref };
  }

  // ---------------- 채점 ----------------
  function score(s, policy) {
    let pts = 0, max = 0;
    (st.exam.items || []).forEach(it => {
      if (it.type !== "mc") return;
      const trap = isTrap(it) && it.literal != null; if (trap && policy === "C") return;
      max++; const v = s.ans[it.no];
      const right = typeof it.answer === "object" ? (it.answer || {})[s.line] : it.answer;
      if (v != null && (v === right || (trap && policy === "A" && v === it.literal))) pts++;
    });
    return [pts, max];
  }

  // ---------------- 화면: 카드 ----------------
  const reviewKey = () => "reader:reviews:" + (st.mock ? "mock" : st.datasetId || "data");
  const getReviews = () => KS.store.get(reviewKey(), {});
  function setReview(seat, patch) { const r = getReviews(); r[seat] = Object.assign({}, r[seat] || {}, patch, { at: KS.nowStamp() }); KS.store.set(reviewKey(), r); showStore(); return r[seat]; }

  function answerText(it, s) {
    if (it.type === "essay") {
      const c = classifyEssay(s.essay[it.no], it), key = it.key || {};
      if (c === "literal") return `글자 그대로(${markOf(it)})`;
      if (c) return `${c}줄 대상(${key[c] || c})`;
      return "판별 안 됨";
    }
    const v = s.ans[it.no]; if (v == null) return "빈칸";
    return `${CIRC[v - 1] || v} ${(it.options || [])[v - 1] || ""}`;
  }
  function f3Text(s) {
    switch (s.f3.st) {
      // 2026-12-11 코디네이터 결정 3: '참고' 머리 안내("구별할 수 없다")와 부딪히지 않게 고침
      case "ok": return s.pattern && s.f1.strong ? "확인 코드는 맞게 씀(칠판은 본 것으로 보임). 칠판을 보고도 바꿔 읽기를 잊는 경우가 있어 이것만으로는 근거로 쓰지 않습니다." : "확인 코드는 맞게 씀(칠판을 봤음)";
      case "wrong": return "확인 코드가 틀림 → 칠판을 못 봤을 수 있음";
      case "otherline": return `확인 코드가 ${s.f3.line}줄 코드와 같음 → 다른 줄 칠판을 봤을 수 있음`;
      case "blank": return "확인 코드가 비어 있음";
      default: return "이 시험에는 확인 코드가 없음";
    }
  }
  function alternatives(s) {
    const a = [];
    if (s.f1.strong || s.f1.weak) a.push("규칙(칠판 열쇠)을 잊었거나 늦게 봤을 수 있음");
    if (s.f3.st === "wrong" || s.f3.st === "blank") a.push("칠판을 못 봤을 수 있음");
    if (s.f2 && s.f2.strong) a.push("옆 줄 칠판을 자기 줄 것으로 착각했을 수 있음");
    if (s.f4 && s.f4.near.length) a.push("규칙 안내를 놓쳤을 수 있음(칠판 값은 문제지에 적지 말고 메모는 답안지에 하라는 안내)", "자기 풀이 메모일 수 있음 → 아래 그림으로 직접 확인");
    if (s.f4 && s.f4.alter.some(d => !d.lost)) a.push("풀이 중에 밑줄을 그었거나 펜이 미끄러졌을 수 있음");
    if (s.f4 && s.f4.alter.some(d => d.lost)) a.push("인쇄가 흐리거나 접힘·빛 반사 때문일 수 있음");
    if (!s.types && s.f1.weak) a.push("정직한 학생도 이 정도는 우연히 나올 수 있음");
    return a;
  }
  function detLine(d) {
    const m = d.mark ? `표시 [${esc(d.mark.token)}](${d.mark.no}번)` : "";
    if (d.kind === "near") return `회수 문제지: ${m} 바로 옆에 새 필기`;
    if (d.kind === "alter") return d.lost ? `회수 문제지: ${m}의 밑줄이 사라짐(지움·수정액 가능성)` : `회수 문제지: ${m}에 선이 더해짐(덧그음·낙서)`;
    return "회수 문제지: 표시와 떨어진 곳의 필기";
  }
  function pairEl(s, d) {
    const p = PaperDiff.cropPair(s.f4.res, st.master, d, 2);
    const box = document.createElement("div"); box.className = "pair";
    const f1 = document.createElement("figure"), f2 = document.createElement("figure");
    p.photo.setAttribute("role", "img"); p.photo.setAttribute("aria-label", "회수 문제지 조각");
    p.master.setAttribute("role", "img"); p.master.setAttribute("aria-label", "원본 조각");
    f1.appendChild(p.photo); f2.appendChild(p.master);
    f1.insertAdjacentHTML("beforeend", "<figcaption>회수 문제지(사진을 펴서 맞춤)</figcaption>");
    f2.insertAdjacentHTML("beforeend", "<figcaption>원본 같은 자리</figcaption>");
    box.append(f1, f2); return box;
  }

  // 결정 13 B2(2026-12-11): 확인 코드가 옆 줄 코드이거나, 답이 옆 줄 열쇠로 푼 답과 맞는 학생은 '추가 확인 권장'에 그대로 두되
  // 카드 맨 위에 "옆 줄 착각 가능성"을 크게 띄운다. 옆자리 답을 베낀 경우와 남는 흔적이 같아 이 도구로는 구별할 수 없기 때문이다.
  // 화면 안내만 더한다. 누가 권장·참고인지(analyze)는 바꾸지 않는다.
  function otherLineSigns(s) {
    const a = [];
    if (s.f3 && s.f3.st === "otherline") a.push(`확인 코드가 ${s.f3.line}줄 코드와 같음`);
    if (s.f2 && s.f2.strong) a.push(`답이 ${s.f2.other}줄 열쇠로 푼 답과 같음(${s.f2.m}/${s.f2.n}문항)`);
    return a;
  }
  const B2_TEXT = "옆 줄 칠판을 잘못 봤을 가능성이 높음. 옆자리 답을 베낀 경우와 남는 흔적이 같아서 이 도구로는 둘을 구별할 수 없음. 면담으로 확인.";

  // 카드 겉면의 셀 수 있는 사실(검토 3번, 2026-12-11). 판정 기준(F1_STRONG_P 등)은 그대로이고, 보이는 글만 바꾼다.
  const REFCALC_NOTE = "문항끼리 독립이라는 가정의 값이며, 규칙을 깜빡한 경우는 반영하지 않음.";
  function f1Fact(s) { return s.f1.k === s.f1.n ? `열쇠 문항 ${s.f1.n}개 모두 AI 예상 답과 같음` : `열쇠 문항 ${s.f1.n}개 중 ${s.f1.k}개가 AI 예상 답과 같음`; }
  // 같은 패턴인 다른 학생: AI 예상 답과 같은 열쇠 문항(내부 이름 trap·덫) 수가 이 학생 이상인 학생
  function f1Same(s) { const o = st.students.filter(x => x !== s); return { c: o.filter(x => x.f1 && x.f1.k >= s.f1.k).length, n: o.length }; }
  function f2Fact(s) { return `${s.line}줄 학생인데, 두 줄 답이 갈리는 열쇠 문항 ${s.f2.n}개 중 ${s.f2.m}개가 ${s.f2.other}줄 열쇠로 푼 답과 같음`; }
  // 같은 줄 학생 가운데 그 줄 열쇠로 푼 답이 이 학생 이상인 학생
  function f2Same(s) {
    const same = st.students.filter(x => x !== s && x.line === s.line), D = s.f2.items.map(x => x.it), L = "row:" + s.f2.other;
    return { c: same.filter(x => D.filter(it => x.cat[it.no] === L).length >= s.f2.m).length, n: same.length };
  }
  // 근거마다 '왜 살펴보나'(검토 5번). 밑줄 사라짐·덧그음의 까닭은 기획안에 따로 적힌 것이 없어 가능한 경우만 적었다(가정).
  const WHY = {
    f1: "왜 살펴보나: 시험지 사진만 본 AI는 표시를 글자 그대로 읽어 이 답을 냅니다. 칠판을 본 학생은 보통 칠판 값으로 풀어 다른 답이 됩니다.",
    f2: "왜 살펴보나: 자기 줄이 아닌 다른 줄의 칠판 값으로 푼 답입니다. 옆 줄 칠판을 잘못 봤거나 다른 줄 학생의 답을 봤을 때 나옵니다.",
    near: "왜 살펴보나: 칠판 값을 문제지의 표시 옆에 적어 두면 그 문제지를 찍은 사진에 열쇠가 함께 실려, AI가 칠판대로 푼 답을 낼 수 있습니다. 그래서 시험 전에 '칠판 값은 문제지에 적지 말고, 메모는 답안지에'라고 안내한 행동입니다. 규칙을 잊은 정직한 학생도 적을 수 있어, 이것 하나만으로는 「참고」입니다.",
    alter: "왜 살펴보나: 표시는 인쇄 때 정해진 자리라 시험 중에 바뀔 일이 적습니다. 표시를 지우거나 덧쓰면 그 자리에 다른 값을 적은 사진을 만들 수 있습니다. 실제로 무엇을 했는지는 아래 그림으로 직접 확인하세요."
  };

  function card(s, kind) {
    const el = document.createElement("article");
    el.className = "card " + (kind === "rec" ? "red" : "ref");
    el.dataset.seat = s.seat;
    const b2 = kind === "rec" ? otherLineSigns(s) : [];
    const flag = st.mock ? ' <span class="demo-flag">모의 데이터</span>' : "";
    const title = kind === "rec" ? `추가 확인 권장 · 좌석 ${esc(s.seat)} (근거 ${s.types}종)` :
      s.types ? `참고 · 좌석 ${esc(s.seat)} (근거 1종)` : `참고 · 좌석 ${esc(s.seat)} (약한 신호)`;
    el.innerHTML = (b2.length ? `<div class="b2note" role="note"><b>옆 줄 칠판을 잘못 봤을 가능성이 높음.</b> 옆자리 답을 베낀 경우와 남는 흔적이 같아서 이 도구로는 둘을 구별할 수 없음. <b>면담으로 확인.</b><span class="note">이렇게 본 까닭: ${esc(b2.join(" · "))}</span></div>` : "") +
      `<h3>${title}${flag}</h3><p class="note">${esc(s.line)}줄${st.seatMap && st.seatMap[s.seat] ? ` · ${st.seatMap[s.seat].row}행 ${st.seatMap[s.seat].col}열` : ""}</p>`;
    if (b2.length) el.dataset.b2 = "1";
    const ul = document.createElement("ol"); ul.className = "ev"; let n = 0;
    const tag = (on) => on ? `<span class="tag">${CIRC[n++] || n}</span>` : `<span class="tag">·</span>`;
    // AI 예상 답 일치. 카드 겉면에는 셀 수 있는 사실만 쓰고, 확률은 접힌 「자세히」 안에 참고 계산으로만 둔다(검토 3번).
    if (s.f1.strong || s.f1.weak) {
      const li = document.createElement("li"), sp = f1Same(s);
      li.innerHTML = `${tag(s.f1.strong)}<b>AI 예상 답 일치</b>: ${esc(f1Fact(s))} · 이 반에서 같은 패턴인 다른 학생 <b>${sp.c}명/${sp.n}명</b>${s.f1.strong ? "" : " <span class=\"note\">(약한 신호 · 근거로 세지 않음)</span>"}
        <div class="note evwhy">${esc(WHY.f1)}</div>
        <details><summary>자세히 (문항별 답 · 참고 계산)</summary><div class="scroll"><table class="mini"><tr><th>문항</th><th>표시</th><th>이 학생 답</th><th class="num">같은 답을 고른 다른 학생</th></tr>
        ${s.f1.items.map(x => `<tr${x.lit ? ' class="hl-row"' : ""}><td>${x.it.no}번</td><td>[${esc(markOf(x.it))}]</td><td>${esc(answerText(x.it, s))}${x.lit && x.it.type !== "essay" ? " · 글자 그대로" : ""}</td><td class="num">${x.lit ? `${x.c}/${x.n}명 (${pct(x.share)})` : "—"}</td></tr>`).join("")}
        </table></div><p class="note">같은 패턴: 열쇠 문항 중 AI 예상 답과 같은 문항이 이 학생만큼(${s.f1.k}개 이상) 있는 학생입니다.</p>
        <p class="note refcalc"><b>참고 계산</b>: 우연이라면 ${esc(oneIn(s.f1.p))}. ${esc(REFCALC_NOTE)} 다른 학생들이 각 문항에서 글자 그대로 답을 고른 비율((고른 수+1)/(학생 수+2))을 문항별 확률로 잡았습니다.</p></details>`;
      ul.appendChild(li);
    }
    // 다른 줄 열쇠 일치
    if (s.f2 && s.f2.strong) {
      const li = document.createElement("li"), sp = f2Same(s);
      li.innerHTML = `${tag(!s.f1.strong)}<b>다른 줄 열쇠 일치</b>: ${esc(f2Fact(s))} · 같은 ${esc(s.line)}줄에서 같은 패턴인 다른 학생 <b>${sp.c}명/${sp.n}명</b>${s.f1.strong ? ' <span class="note">(AI 예상 답 일치와 같은 "답 패턴" 근거라 1종으로 셈)</span>' : ""}
        <div class="note evwhy">${esc(WHY.f2)}</div>
        <details><summary>자세히 (문항별 답 · 참고 계산)</summary><div class="scroll"><table class="mini"><tr><th>문항</th><th>표시</th><th>이 학생 답</th><th>${esc(s.f2.other)}줄 규칙 답과 같음</th></tr>
        ${s.f2.items.map(x => `<tr${x.match ? ' class="hl-row"' : ""}><td>${x.it.no}번</td><td>[${esc(markOf(x.it))}]</td><td>${esc(answerText(x.it, s))}</td><td>${x.match ? "같음" : "—"}</td></tr>`).join("")}</table></div>
        <p class="note">같은 패턴: 같은 줄 학생 가운데 ${esc(s.f2.other)}줄 열쇠로 푼 답이 이 학생만큼(${s.f2.m}개 이상) 있는 학생입니다.</p>
        <p class="note refcalc"><b>참고 계산</b>: 우연이라면 ${esc(oneIn(s.f2.p))}. ${esc(REFCALC_NOTE)}</p></details>`;
      ul.appendChild(li);
    }
    // 회수 문제지 대조
    if (s.f4 && !s.f4.failed) {
      const shown = s.f4.alter.concat(s.f4.near);
      shown.forEach((d, i) => {
        const counted = s.f4.counted.indexOf(d) >= 0;
        const li = document.createElement("li");
        li.innerHTML = `${tag(counted && i === s.f4.alter.concat(s.f4.near).findIndex(x => s.f4.counted.indexOf(x) >= 0))}<b>회수 문제지 대조</b>: ${detLine(d).replace("회수 문제지: ", "")}${counted ? "" : ' <span class="note">(설정에 따라 근거로 세지 않음)</span>'}<div class="note evwhy">${esc(d.kind === "near" ? WHY.near : WHY.alter)}</div>`;
        li.appendChild(pairEl(s, d)); ul.appendChild(li);
      });
      if (s.f4.other.length) {
        const li = document.createElement("li");
        li.innerHTML = `<span class="tag">·</span>그 밖의 필기 ${s.f4.other.length}곳(파랑 · 표시와 떨어져 있어 근거로 세지 않음) <details><summary>그림 보기</summary></details>`;
        const det = li.querySelector("details"); s.f4.other.forEach(d => det.appendChild(pairEl(s, d))); ul.appendChild(li);
      }
    } else if (s.f4 && s.f4.failed) {
      const li = document.createElement("li"); li.innerHTML = `<span class="tag">·</span>회수 문제지 사진(${esc(s.f4.name)})을 판독하지 못함: ${esc(s.f4.failed)}`; ul.appendChild(li);
    }
    el.appendChild(ul);
    const why = document.createElement("div"); why.className = "why";
    why.innerHTML = `<div><b>확인 코드:</b> ${esc(f3Text(s))}</div><div style="margin-top:4px"><b>다른 설명</b><ul>${alternatives(s).map(a => `<li>${esc(a)}</li>`).join("")}</ul></div>`;
    el.appendChild(why);
    el.insertAdjacentHTML("beforeend", `<p class="disclaim">이 카드는 판정이 아닙니다. 학내 절차에 따라 확인하세요.</p>`);
    const rv = getReviews()[s.seat] || {};
    const box = document.createElement("div"); box.className = "review";
    box.innerHTML = `<button type="button" data-st="checked">확인함</button><button type="button" data-st="na">해당 없음</button>
      <label class="hide" for="memo-${esc(s.seat)}">메모</label><textarea id="memo-${esc(s.seat)}" placeholder="메모(예: 면담 일정, 확인한 내용)">${esc(rv.memo || "")}</textarea><span class="st"></span>`;
    const paint = (r) => {
      box.querySelectorAll("button").forEach(b => { const on = r.status === b.dataset.st; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on ? "true" : "false"); });
      box.querySelector(".st").textContent = r.status ? (r.status === "checked" ? "확인함" : "해당 없음") + " · " + (r.at || "") : "";
    };
    paint(rv);
    box.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
      const cur = getReviews()[s.seat] || {}; const r = setReview(s.seat, { status: cur.status === b.dataset.st ? null : b.dataset.st }); paint(r); KS.toast("저장했습니다");
    }));
    let h = null; box.querySelector("textarea").addEventListener("input", e => { clearTimeout(h); const v = e.target.value; h = setTimeout(() => setReview(s.seat, { memo: v }), 400); });
    el.appendChild(box);
    return el;
  }

  // ---------------- 화면: 요약·사진·점수 ----------------
  function renderItems(A) {
    const S = st.students, N = S.length;
    const rows = A.traps.map(it => {
      const lit = S.filter(s => s.cat[it.no] === "literal").length, rule = S.filter(s => s.cat[it.no] === "rule").length;
      const litTxt = it.type === "essay" ? `${markOf(it)}에 대해 씀` : `${CIRC[it.literal - 1] || it.literal} ${(it.options || [])[it.literal - 1] || ""}`;
      return `<tr><td>${it.no}번</td><td>[${esc(markOf(it))}]</td><td>${esc(litTxt)}</td><td class="barcol" style="min-width:140px"><div class="bar" role="img" aria-label="${pct(lit / N)}"><i style="width:${(lit / N * 100).toFixed(1)}%"></i></div></td><td class="num">${lit}/${N} (${pct(lit / N)})</td><td class="num">${pct(rule / N)}</td></tr>`;
    });
    $("tblItems").innerHTML = `<tr><th>문항</th><th>표시</th><th>글자 그대로 답</th><th class="barcol">비율</th><th class="num">AI 예상 답 고른 학생</th><th class="num">칠판대로 푼 학생</th></tr>` + rows.join("");
  }
  function zoneColor(x) { const p = Math.round(Math.min(1, x) * 85); return `background:color-mix(in srgb, var(--red) ${p}%, var(--bg));color:${p > 45 ? "var(--bg)" : "var(--ink)"}`; }
  function renderZones(A) {
    const wrap = $("zoneWrap"), map = st.seatMap, S = st.students, T = A.traps.length;
    $("seatViewWrap").classList.toggle("hide", settings.summaryOnly || !map);
    if (!map) { wrap.innerHTML = `<p class="empty">좌석표 CSV가 없어 구역 지도를 그리지 않습니다.</p>`; $("zoneNote").textContent = ""; return; }
    const placed = S.filter(s => map[s.seat]);
    const maxR = Math.max.apply(null, placed.map(s => map[s.seat].row)), maxC = Math.max.apply(null, placed.map(s => map[s.seat].col));
    const litOf = s => A.traps.filter(it => s.cat[it.no] === "literal").length;
    const seatView = settings.seatView && !settings.summaryOnly;
    if (seatView) {
      $("zoneNote").textContent = "(좌석 단위: 칸마다 글자 그대로 답 수)";
      let h = `<div class="board" style="max-width:${maxC * 90}px">앞(칠판)</div><div class="zones" style="grid-template-columns:repeat(${maxC},minmax(0,1fr));max-width:${maxC * 90}px">`;
      for (let r = 1; r <= maxR; r++) for (let c = 1; c <= maxC; c++) {
        const s = placed.find(x => map[x.seat].row === r && map[x.seat].col === c);
        h += s ? `<div class="z" style="${zoneColor(litOf(s) / T)}"><b>${litOf(s)}</b><span style="font-size:12px">${esc(s.seat)}</span></div>` : `<div class="z" style="border-style:dashed"></div>`;
      }
      wrap.innerHTML = h + "</div>"; return;
    }
    // 구역: 2열 × 2행 묶음(남는 행·열은 마지막 묶음에 합침)
    const groups = (n) => { const g = Math.max(1, Math.floor(n / 2)); return k => Math.min(g - 1, Math.floor((k - 1) / 2)); };
    const gr = groups(maxR), gc = groups(maxC), nR = gr(maxR) + 1, nC = gc(maxC) + 1;
    const z = []; for (let i = 0; i < nR * nC; i++) z.push({ n: 0, lit: 0, rows: new Set(), cols: new Set() });
    placed.forEach(s => { const m = map[s.seat], k = gr(m.row) * nC + gc(m.col); z[k].n++; z[k].lit += litOf(s); z[k].rows.add(m.row); z[k].cols.add(m.col); });
    const minN = Math.min.apply(null, z.filter(q => q.n).map(q => q.n));
    $("zoneNote").textContent = `(구역마다 ${minN}명 이상 · 열쇠 문항 답 중 글자 그대로 비율)`;
    let h = `<div class="board">앞(칠판)</div><div class="zones" style="grid-template-columns:repeat(${nC},minmax(0,1fr))">`;
    z.forEach(q => {
      const rate = q.n ? q.lit / (q.n * T) : 0;
      const rr = Array.from(q.rows).sort((a, b) => a - b), cc = Array.from(q.cols).sort((a, b) => a - b);
      h += `<div class="z" style="${zoneColor(rate * 2.5)}"><b>${q.n ? pct(rate) : "—"}</b><span style="font-size:12px">${rr[0]}~${rr[rr.length - 1]}행 · ${cc[0]}~${cc[cc.length - 1]}열 · ${q.n}명</span></div>`;
    });
    wrap.innerHTML = h + `</div><p class="note">작은 분반에서는 구역이 사실상 개인을 가리킬 수 있습니다. 색이 진할수록 비율이 높습니다.</p>`;
  }
  function renderPhotos() {
    const box = $("photoList"); box.innerHTML = "";
    const names = st.photoOrder;
    $("cntPhoto").textContent = names.length ? `사진 ${names.length}장` : "";
    if (!names.length) { box.innerHTML = `<p class="empty">회수 문제지 사진을 넣지 않았습니다.</p>`; return; }
    const known = new Set(st.students.map(s => s.seat));
    names.forEach(seat => {
      const pr = st.photoRes[seat]; const el = document.createElement("div"); el.className = "card";
      const flag = st.mock ? ' <span class="demo-flag">합성 사진</span>' : "";
      if (!pr.res || !pr.res.ok) { el.innerHTML = `<h3>${esc(seat)}${flag}</h3><p class="note">${esc(pr.name)}</p><p>판독하지 못함: ${esc(pr.res ? pr.res.reason : "")}</p>`; box.appendChild(el); return; }
      const d = pr.res.detections, nN = d.filter(x => x.kind === "near").length, nA = d.filter(x => x.kind === "alter").length, nO = d.filter(x => x.kind === "other").length;
      el.innerHTML = `<h3>${esc(seat)}${flag}</h3><p class="note">${esc(pr.name)}${known.has(seat) ? "" : " · <b>답 CSV에 없는 좌석</b>"}</p>
        <p>${d.length ? `${nN ? `<b>표시 옆 필기 ${nN}</b> · ` : ""}${nA ? `<b>표시 변경 ${nA}</b> · ` : ""}${nO ? `기타 필기 ${nO}` : ""}`.replace(/ · $/, "") : "새 필기 없음"}</p>`;
      const cv = PaperDiff.overlay(pr.res, st.master, 460); cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `${seat} 회수 문제지 판독 그림`);
      el.appendChild(cv); box.appendChild(el);
    });
  }
  function renderScores() {
    const pol = settings.scoring || st.exam.scoring || "B";
    document.querySelectorAll('input[name="scoring"]').forEach(r => { r.checked = r.value === pol; });
    let diff = 0;
    const rows = st.students.slice().sort((a, b) => a.seat.localeCompare(b.seat)).map(s => {
      const sc = { A: score(s, "A"), B: score(s, "B"), C: score(s, "C") };
      if (sc.A[0] !== sc.B[0]) diff++;
      return `<tr><td>${esc(s.seat)}</td><td>${esc(s.line)}</td>${["A", "B", "C"].map(p => `<td class="num${p === pol ? " sel" : ""}">${sc[p][0]}/${sc[p][1]}</td>`).join("")}</tr>`;
    });
    $("tblScore").innerHTML = `<tr><th>좌석</th><th>줄</th>${["A", "B", "C"].map(p => `<th class="num${p === pol ? " sel" : ""}">정책 ${p}${p === pol ? "(선택)" : ""}</th>`).join("")}</tr>` + rows.join("");
    $("cntScore").textContent = `선택: 정책 ${pol}${pol === "B" ? "(기본값)" : ""} · 정책 A와 B에서 점수가 다른 학생 ${diff}명`;
  }

  function render() {
    if (!st.ran) return;
    const A = analyze(); st.last = A;
    $("out").classList.remove("hide");
    $("personal").classList.toggle("hide", settings.summaryOnly);
    $("personalHidden").classList.toggle("hide", !settings.summaryOnly);
    const rec = $("listRec"), ref = $("listRef"); rec.innerHTML = ""; ref.innerHTML = "";
    if (!settings.summaryOnly) {
      A.rec.forEach(s => rec.appendChild(card(s, "rec")));
      A.ref.forEach(s => ref.appendChild(card(s, "ref")));
      if (!A.rec.length) rec.innerHTML = `<p class="empty">없음. 근거가 2종 이상 겹친 학생이 없습니다.</p>`;
      if (!A.ref.length) ref.innerHTML = `<p class="empty">없음.</p>`;
    }
    $("cntRec").textContent = `${A.rec.length}명`; $("cntRef").textContent = `${A.ref.length}명`;
    renderItems(A); renderZones(A); renderPhotos(); renderScores();
    window.__READER = {
      mock: st.mock, rec: A.rec.map(s => s.seat), ref: A.ref.map(s => s.seat),
      students: st.students.map(s => ({ seat: s.seat, line: s.line, types: s.types, weak: s.weak, f1: { k: s.f1.k, n: s.f1.n, p: s.f1.p, strong: s.f1.strong },
        f2: s.f2 ? { other: s.f2.other, m: s.f2.m, n: s.f2.n, p: s.f2.p, strong: s.f2.strong } : null, f3: s.f3.st,
        f4: s.f4 ? (s.f4.failed ? { failed: s.f4.failed } : { near: s.f4.near.map(d => d.mark && d.mark.no), alter: s.f4.alter.map(d => d.mark && d.mark.no), other: s.f4.other.length }) : null,
        alt: alternatives(s), f3text: f3Text(s) })),
      b2: A.rec.filter(s => otherLineSigns(s).length).map(s => s.seat),
      photos: st.photoOrder.map(seat => { const r = st.photoRes[seat].res; return { seat, ok: !!(r && r.ok), ms: r && r.ms, dets: r && r.ok ? r.detections.map(d => d.kind + (d.mark ? ":" + d.mark.no : "")) : [] }; })
    };
    document.body.dataset.ready = String(Date.now());
  }

  // ---------------- 내보내기 ----------------
  function exportObj() {
    const A = st.last || analyze(), R = getReviews();
    const cardObj = (s, rec) => Object.assign({
      좌석: s.seat, 줄: s.line, 근거종류수: s.types }, rec && otherLineSigns(s).length ? { 안내: B2_TEXT + " (" + otherLineSigns(s).join(" · ") + ")" } : {}, {
      근거: [].concat(
        s.f1.strong || s.f1.weak ? [`AI 예상 답 일치: ${f1Fact(s)}, 이 반에서 같은 패턴인 다른 학생 ${f1Same(s).c}명/${f1Same(s).n}명${s.f1.strong ? "" : " (약한 신호)"}`] : [],
        s.f2 && s.f2.strong ? [`다른 줄 열쇠 일치: ${f2Fact(s)}, 같은 줄에서 같은 패턴인 다른 학생 ${f2Same(s).c}명/${f2Same(s).n}명`] : [],
        s.f4 && !s.f4.failed ? s.f4.alter.concat(s.f4.near).map(d => detLine(d).replace(/&#39;|&quot;|&amp;|&lt;|&gt;/g, m => ({ "&#39;": "'", "&quot;": '"', "&amp;": "&", "&lt;": "<", "&gt;": ">" }[m])) + (s.f4.counted.indexOf(d) >= 0 ? "" : " (근거로 세지 않음)")) : []),
      참고계산: [].concat(
        s.f1.strong || s.f1.weak ? [`AI 예상 답 일치: 우연이라면 ${oneIn(s.f1.p)}`] : [],
        s.f2 && s.f2.strong ? [`다른 줄 열쇠 일치: 우연이라면 ${oneIn(s.f2.p)}`] : []).map(t => t + ". " + REFCALC_NOTE),
      확인코드: f3Text(s), 다른설명: alternatives(s),
      확인: R[s.seat] && R[s.seat].status ? (R[s.seat].status === "checked" ? "확인함" : "해당 없음") : "", 메모: (R[s.seat] && R[s.seat].memo) || "", 기록시각: (R[s.seat] && R[s.seat].at) || ""
    });
    return {
      도구: "흔적 판독기(부정행위 지우개)", 내보낸시각: KS.nowStamp(), 모의데이터: st.mock, 시험: st.exam.exam || "",
      원칙: "이 기록은 판정이 아니다. 서로 다른 근거가 2종 이상 겹칠 때만 추가 확인 권장으로 올렸다. 학내 절차에 따라 확인한다.",
      설정: { 채점정책: settings.scoring || st.exam.scoring || "B", 표시옆필기를근거로셈: settings.nearCounts, 요약만보기: settings.summaryOnly },
      학생수: st.students.length, 회수문제지사진수: st.photoOrder.length,
      추가확인권장: settings.summaryOnly ? "요약만 보기라 개인 목록을 내보내지 않음" : A.rec.map(s => cardObj(s, true)),
      참고: settings.summaryOnly ? "요약만 보기라 개인 목록을 내보내지 않음" : A.ref.map(s => cardObj(s, false)),
      문항요약: A.traps.map(it => ({ 문항: it.no, 표시: markOf(it), 글자그대로답비율: +(st.students.filter(s => s.cat[it.no] === "literal").length / st.students.length).toFixed(3) }))
    };
  }

  // ---------------- 입력·실행 ----------------
  function isSample(exam) {
    return !!window.SAMPLE_EXAM && JSON.stringify(exam.items) === JSON.stringify(SAMPLE_EXAM.items) && (exam.markStyle || "underline") === (SAMPLE_EXAM.markStyle || "underline");
  }
  function hash(t) { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function showStatus() {
    const ex = st.exam || KS.currentExam();
    $("examName").textContent = (st.examFrom === "file" ? "넣은 시험: " : st.examFrom === "mock" ? "모의 시험: " : "지금 시험: ") + (ex.exam || "(이름 없음)");
    const parts = [];
    parts.push(st.answersText ? `답 CSV <b>${esc(st.answersName)}</b>` : "답 CSV 없음");
    parts.push(st.seatsText ? `좌석표 <b>${esc(st.seatsName)}</b>` : "좌석표 없음");
    parts.push(`사진 <b>${st.photos.length}</b>장`);
    if (st.masterPng) parts.push(`시험지 PNG <b>${esc(st.masterPng.name)}</b>` + (st.marksJson ? ` · marks.json <b>${esc(st.marksJson.name)}</b>` : ""));
    // 주의가 많으면 앞 6건만 보이고 나머지는 펼쳐 볼 수 있게 한다(좌석별 경고가 묻히지 않게, 검토 15번)
    $("status").innerHTML = parts.join(" · ") + (st.warnings.length ? `<br>주의: ${st.warnings.slice(0, 6).map(esc).join(" / ")}${st.warnings.length > 6 ? `<details class="warnmore"><summary>주의 ${st.warnings.length - 6}건 더 보기</summary><ul>${st.warnings.slice(6).map(w => `<li>${esc(w)}</li>`).join("")}</ul></details>` : ""}` : "");
    $("mockbar").classList.toggle("hide", !st.mock);
  }
  function leaveMock() {
    if (!st.mock) return;
    st.mock = false; st.exam = null; st.examFrom = "current"; st.answersText = null; st.seatsText = null; st.photos = []; st.ran = false; st.masterPng = null; st.marksJson = null;
    $("selMaster").value = "render"; $("out").classList.add("hide");
  }
  const tick = () => new Promise(r => setTimeout(r, 0));

  async function run() {
    if (!st.answersText) { KS.toast("답 CSV를 넣어 주세요. 또는 '모의 데이터로 시연'을 누르세요"); return; }
    const btns = [$("btnRun"), $("btnMock")]; btns.forEach(b => b.disabled = true);
    try {
      st.exam = st.exam || KS.currentExam();
      st.warnings = [];
      const pa = parseAnswers(st.answersText, st.exam); st.students = pa.students; st.warnings.push(...pa.warn);
      st.seatMap = null;
      if (st.seatsText) { try { st.seatMap = parseSeats(st.seatsText); } catch (e) { st.warnings.push(e.message); } }
      st.datasetId = hash(st.answersText);
      st.photoRes = {}; st.photoOrder = [];
      if (st.photos.length) {
        let mode = $("selMaster").value;
        if (mode === "bundled" && !isSample(st.exam)) { st.warnings.push("시연용 원본 그림은 모의 시험에만 맞습니다. 이 PC에서 다시 그린 원본으로 대조했습니다."); mode = "render"; }
        if (mode === "file" && !st.masterPng) { st.warnings.push("인쇄에 쓴 시험지 PNG를 넣지 않아 이 PC에서 다시 그린 원본으로 대조했습니다."); mode = "render"; }
        $("progress").textContent = "원본 준비 중…"; await tick();
        if (mode === "bundled") { const img = await KS.loadImage(DEMO_PHOTOS.master); st.master = PaperDiff.prepareMaster(img, DEMO_PHOTOS.marks); }
        else if (mode === "file") {
          // 출제기가 내보낸 시험지 PNG(와 marks.json)를 그대로 원본으로 쓴다(검토 14번). 인쇄한 PC와 판독하는 PC의 글꼴이 달라도 위치가 맞는다.
          const img = await KS.loadImage(st.masterPng.src), r = Sheet.render(st.exam);
          let marks = st.marksJson && Array.isArray(st.marksJson.marks) ? st.marksJson.marks : null;
          const markers = st.marksJson && Array.isArray(st.marksJson.markers) && st.marksJson.markers.length === 4 ? st.marksJson.markers : null;
          const box = a => JSON.stringify(a.map(m => [m.no, m.x, m.y, m.w, m.h]));
          if (!marks) { marks = r.marks; st.warnings.push("marks.json을 넣지 않아 표시 위치는 이 PC에서 다시 그린 시험지의 위치를 썼습니다."); }
          else if (box(marks) !== box(r.marks)) st.warnings.push("넣은 marks.json의 표시 위치가 이 PC에서 다시 그린 시험지와 다릅니다(글꼴 차이 등). 넣은 파일의 위치로 대조했습니다.");
          if ((img.naturalWidth || img.width) !== Sheet.W || (img.naturalHeight || img.height) !== Sheet.H) st.warnings.push(`넣은 시험지 PNG의 크기가 출제기 그림(${Sheet.W}×${Sheet.H})과 다릅니다. 출제기에서 내려받은 PNG인지 확인하세요.`);
          st.master = PaperDiff.prepareMaster(img, marks, markers ? { markers } : undefined);
        }
        else {
          const r = Sheet.render(st.exam); st.master = PaperDiff.prepareMaster(r.canvas, r.marks);
          // 모의 시험인데 이 PC 글꼴로 그린 표시 위치가 시연용 원본과 다르면 알린다(합성 사진은 시연용 원본에 맞춰져 있음)
          if (isSample(st.exam) && window.DEMO_PHOTOS && JSON.stringify(r.marks.map(m => [m.x, m.y, m.w, m.h])) !== JSON.stringify(DEMO_PHOTOS.marks.map(m => [m.x, m.y, m.w, m.h])))
            st.warnings.push("이 PC 글꼴로 다시 그린 원본이 시연용 원본 그림과 다릅니다. 시연용 합성 회수 문제지 사진을 넣었다면 '대조할 원본'을 '시연용 원본 그림'으로 바꿔 다시 판독하세요.");
        }
        for (let i = 0; i < st.photos.length; i++) {
          const p = st.photos[i];
          $("progress").textContent = `회수 문제지 판독 중 ${i + 1}/${st.photos.length} (${p.name})`; await tick();
          let res;
          try { const img = await KS.loadImage(p.src); res = PaperDiff.analyze(img, st.master); }
          catch (e) { res = { ok: false, reason: "그림을 읽지 못했습니다" }; }
          if (st.photoRes[p.seat]) st.warnings.push(`좌석 ${p.seat} 사진이 여러 장입니다. 마지막 장(${p.name})을 씁니다.`);
          else st.photoOrder.push(p.seat);
          st.photoRes[p.seat] = { name: p.name, res };
        }
      }
      $("progress").textContent = `판독 끝: 학생 ${st.students.length}명, 사진 ${st.photoOrder.length}장`;
      st.ran = true; showStatus(); render();
    } catch (e) {
      $("progress").textContent = ""; KS.toast(e.message || String(e)); st.warnings.push(e.message || String(e)); showStatus();
    } finally { btns.forEach(b => b.disabled = false); }
  }

  // ---------------- 이 PC에 남는 기록(확인함·메모) 보기·지우기 ----------------
  // 판독 결과·답·사진은 저장하지 않는다. 확인 기록만 "ks:reader:reviews:<자료>"에 남는다(검토 12번·코디네이터 결정 7).
  const REVIEW_PREFIX = "ks:reader:reviews:";
  function reviewKeys() { const ks = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(REVIEW_PREFIX) === 0) ks.push(k); } } catch (e) { } return ks; }
  function showStore() {
    let seats = 0, last = "";
    reviewKeys().forEach(k => { let o = {}; try { o = JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { } Object.values(o).forEach(r => { if (r && (r.status || r.memo)) seats++; if (r && r.at && r.at > last) last = r.at; }); });
    $("storeInfo").textContent = seats ? `이 PC에 저장된 판독 기록: 시험 ${reviewKeys().length}개, 학생 ${seats}명 분, 마지막 기록 ${last || "알 수 없음"}` : "이 PC에 저장된 판독 기록이 없습니다.";
    $("btnWipe").disabled = !reviewKeys().length;
  }
  function wipeReviews() {
    const ks = reviewKeys(); ks.forEach(k => { try { localStorage.removeItem(k); } catch (e) { } });
    showStore(); render(); KS.toast(`판독 기록을 지웠습니다(${ks.length}개 묶음)`);
  }
  function twoStepBtn(btn, run, armed) {
    if (btn.dataset.armed === "1") { clearTimeout(btn._t); btn.dataset.armed = ""; btn.textContent = btn.dataset.label; run(); return; }
    btn.dataset.label = btn.textContent; btn.dataset.armed = "1"; btn.textContent = armed;
    btn._t = setTimeout(() => { btn.dataset.armed = ""; btn.textContent = btn.dataset.label; }, 3500);
  }

  function startMock() {
    if (!window.MOCK_DATA || !window.DEMO_PHOTOS) { KS.toast("모의 데이터 파일을 읽지 못했습니다"); return; }
    st.mock = true; st.exam = JSON.parse(JSON.stringify(SAMPLE_EXAM)); st.examFrom = "mock";
    st.answersText = MOCK_DATA.answersCsv; st.answersName = "모의 답(30명)";
    st.seatsText = MOCK_DATA.seatsCsv; st.seatsName = "모의 좌석표";
    st.photos = DEMO_PHOTOS.photos.map(p => ({ name: p.name, seat: normSeat(p.seat), src: p.src }));
    st.masterPng = null; st.marksJson = null;
    $("selMaster").value = "bundled";
    ["fExam", "fAns", "fSeat", "fPhoto", "fMaster", "fMarks"].forEach(id => $(id).value = "");
    showStatus(); return run();
  }

  function template() {
    const ex = st.exam || KS.currentExam();
    const mc = (ex.items || []).filter(it => it.type === "mc").map(it => it.no);
    const es = (ex.items || []).filter(it => it.type === "essay");
    const head = ["좌석", "줄"].concat(mc.map(String), es.length === 1 ? ["서술"] : es.map(it => "서술" + it.no), ex.confirm ? ["확인코드"] : []);
    return "﻿" + head.join(",") + "\r\n";
  }

  function init() {
    // 설정 칸
    const pol = settings.scoring || (KS.currentExam().scoring) || "B";
    document.querySelectorAll('input[name="scoring"]').forEach(r => { r.checked = r.value === pol; r.addEventListener("change", () => { settings.scoring = r.value; saveSettings(); render(); }); });
    $("optNear").checked = !!settings.nearCounts; $("optSummary").checked = !!settings.summaryOnly; $("optSeatView").checked = !!settings.seatView;
    $("optNear").addEventListener("change", e => { settings.nearCounts = e.target.checked; saveSettings(); render(); });
    $("optSummary").addEventListener("change", e => { settings.summaryOnly = e.target.checked; saveSettings(); render(); });
    $("optSeatView").addEventListener("change", e => { settings.seatView = e.target.checked; saveSettings(); render(); });
    $("btnMock").addEventListener("click", startMock);
    $("btnRun").addEventListener("click", run);
    $("btnTpl").addEventListener("click", () => KS.download("답_양식.csv", template(), "text/csv;charset=utf-8"));
    $("btnTplCopy").addEventListener("click", () => KS.copy(template().replace(/^﻿/, "")));
    $("btnExport").addEventListener("click", () => KS.download(`흔적판독_확인기록_${KS.nowStamp().replace(/[: ]/g, "-")}.json`, JSON.stringify(exportObj(), null, 2)));
    $("btnCopy").addEventListener("click", () => KS.copy(JSON.stringify(exportObj(), null, 2)));
    $("fExam").addEventListener("change", async e => {
      const f = e.target.files[0]; if (!f) return; leaveMock();
      try { const ex = JSON.parse(await readText(f)); if (!ex || !Array.isArray(ex.items)) throw new Error("items가 없습니다"); st.exam = ex; st.examFrom = "file"; KS.toast("시험을 읽었습니다"); }
      catch (err) { KS.toast("exam.json을 읽지 못했습니다: " + err.message); }
      showStatus();
    });
    $("fAns").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; leaveMock(); st.answersText = await readText(f); st.answersName = f.name; showStatus(); });
    $("fSeat").addEventListener("change", async e => { const f = e.target.files[0]; if (!f) return; leaveMock(); st.seatsText = await readText(f); st.seatsName = f.name; showStatus(); });
    $("fPhoto").addEventListener("change", async e => {
      const fs = Array.from(e.target.files || []); if (!fs.length) return; leaveMock();
      st.photos = [];
      for (const f of fs) st.photos.push({ name: f.name, seat: seatFromName(f.name), src: await KS.readFileDataURL(f) });
      showStatus();
    });
    $("fMaster").addEventListener("change", async e => {
      const f = e.target.files[0]; if (!f) return; leaveMock();
      st.masterPng = { name: f.name, src: await KS.readFileDataURL(f) }; $("selMaster").value = "file"; showStatus();
    });
    $("fMarks").addEventListener("change", async e => {
      const f = e.target.files[0]; if (!f) return; leaveMock();
      try { const o = JSON.parse(await readText(f)); if (!o || !Array.isArray(o.marks)) throw new Error("marks 목록이 없습니다"); o.name = f.name; st.marksJson = o; KS.toast("marks.json을 읽었습니다"); }
      catch (err) { st.marksJson = null; KS.toast("marks.json을 읽지 못했습니다: " + err.message); }
      showStatus();
    });
    $("btnWipe").addEventListener("click", e => twoStepBtn(e.currentTarget, wipeReviews, "한 번 더 누르면 지웁니다"));
    // 답 CSV 견본(모의 자료 앞 세 줄)
    if (window.MOCK_DATA) {
      const rows = parseCSV(MOCK_DATA.answersCsv).slice(0, 4);
      $("sampleCsv").innerHTML = `<table><tr>${rows[0].map(h => `<th>${esc(h)}</th>`).join("")}</tr>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${esc(c.length > 14 ? c.slice(0, 13) + "…" : c)}</td>`).join("")}</tr>`).join("")}</table>`;
    }
    showStore();
    showStatus();
    if (/[?&]demo=1/.test(location.search)) startMock();
  }
  // 시험용으로 해석기만 밖에 보인다(화면 동작에는 쓰지 않음)
  window.ReaderInternals = { parseCSV, normSeat, seatFromName, tailProb, oneIn, classifyEssay };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
