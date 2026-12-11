// 칠판(전자교탁) 화면: 시험 중에는 "시험 중"과 시간만, 공개 시각이 되면 줄별 열쇠와 확인 코드를 크게 띄운다.
// 시작·공개 시각은 KS.store "boardlog"에 남긴다. 경과 시간은 저장한 시작 시각으로 계산하므로 새로 고쳐도 이어진다.
// 시연·시험용: board.html?delay_sec=15 처럼 열면 공개 지연을 초 단위로 바꾼다(화면에 그 사실을 표시한다).
//
// v2(2026-12-11, 검토 1·9번):
// - 어느 시험을 띄우나: 시험 중이면 "시작할 때 복사해 둔 시험"(KS.store "boardsnap") > 칠판에서 연 exam.json("board:exam")
//   > 출제기에 저장된 시험("exam") > 시연용 모의 시험. 복사본은 log.json에 넣지 않는다(열쇠가 공개 전 기록 화면에 보이지 않게).
// - 모의 시험을 띄우고 있으면 화면 맨 위에 "시연용 모의 시험입니다" 띠를 크게 띄운다.
// - 「지금 공개」는 두 번 눌러야 열린다. 「학생 화면」은 메뉴·조작 버튼·기록을 숨긴다(?view=student).
{
  const CIRC = ["①", "②", "③", "④", "⑤"];
  const toNum = v => { if (typeof v === "number") return isFinite(v) ? v : null; const s = String(v == null ? "" : v).trim(); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
  // 줄별 열쇠 목록(순수 계산). 규칙 답(정답 번호)은 칠판에 절대 띄우지 않는다.
  function keyLines(exam) {
    const rows = exam.rows || [];
    const traps = (exam.items || []).filter(it => /\{\{.+?\}\}/.test(it.text || ""));
    const c = exam.confirm || {};
    return rows.map(r => ({
      row: r,
      lines: traps.map(it => ({ no: it.no, from: Sheet.markToken(it.text), to: String((it.key && it.key[r]) == null ? "" : it.key[r]).trim() })),
      confirm: c.omr_item != null && c.answer && c.answer[r] != null ? { omr: c.omr_item, ans: c.answer[r], text: `답안지 ${c.omr_item}번 칸에 ${CIRC[c.answer[r] - 1] || c.answer[r]}` } : null
    }));
  }
  function fmtDur(ms) {
    const t = Math.max(0, Math.floor(ms / 1000)), p = n => String(n).padStart(2, "0");
    return `${p(Math.floor(t / 3600))}:${p(Math.floor(t / 60) % 60)}:${p(t % 60)}`;
  }
  function fmtLeft(ms) {
    if (ms <= 0) return "곧";
    if (ms < 60000) return Math.ceil(ms / 1000) + "초";
    return Math.ceil(ms / 60000) + "분";
  }
  // 학생에게 띄우는 안내(검토 2번 (가)). 시험지에는 넣지 않는다(시험지에 안내가 있으면 AI가 경고하고 답을 짐작했다).
  const RULE_TEXT = "칠판 값은 문제지에 적지 마세요. 메모가 필요하면 답안지에 적으세요. 문제지의 표시 옆에 적은 글은 시험 뒤 확인 대상이 될 수 있습니다.";
  const DEMO_TEXT = "시연용 모의 시험입니다. 실제 시험은 출제기에서 저장한 exam.json을 여세요";
  window.BoardCore = { keyLines, fmtDur, fmtLeft, RULE_TEXT, DEMO_TEXT };

  const board = document.getElementById("board");
  if (board) {
    const esc = KS.esc, $ = s => document.querySelector(s);
    const clone = o => JSON.parse(JSON.stringify(o));
    const params = new URLSearchParams(location.search);
    const delaySecOverride = toNum(params.get("delay_sec"));
    let student = params.get("view") === "student";

    // 칠판이 쓸 시험(시험 중이 아닐 때): 칠판에서 연 파일 > 출제기에 저장된 시험 > 모의 시험
    function baseExam() {
      const f = KS.store.get("board:exam", null);
      if (f && Array.isArray(f.exam && f.exam.items)) return { exam: f.exam, src: "file", name: f.name || "exam.json" };
      const s = KS.store.get("exam", null);
      if (s && Array.isArray(s.items)) return { exam: s, src: "saved" };
      return { exam: clone(window.SAMPLE_EXAM), src: "none" };
    }
    let base = baseExam();
    let exam = base.exam, frozen = false;
    let log = KS.store.get("boardlog", null);
    let lastState = "", changedWhileFrozen = false;

    const delayMs = () => delaySecOverride != null && delaySecOverride >= 0 ? delaySecOverride * 1000 : (toNum(exam.reveal && exam.reveal.delay_min) ?? 10) * 60000;
    const delayText = () => delaySecOverride != null && delaySecOverride >= 0 ? `${delaySecOverride}초(시연용)` : `${toNum(exam.reveal && exam.reveal.delay_min) ?? 10}분`;
    function newLog() {
      const o = { version: 1, exam: exam.exam || "", rows: (exam.rows || []).slice(), delay_min: toNum(exam.reveal && exam.reveal.delay_min) ?? 10, events: [] };
      if (delaySecOverride != null) o.delay_sec_override = delaySecOverride;
      return o;
    }
    // 지난 시험(연습 포함) 기록으로 열면 열쇠가 바로 뜨지 않게 한다.
    // 가정: 시험 이름이 다르거나, 시작한 지 6시간이 넘은 기록은 지난 기록으로 보고 이어 가지 않는다.
    const STALE_MS = 6 * 3600 * 1000;
    let prevLog = null;
    function isStale(l) {
      const s = l.events.find(e => e.type === "start"); if (!s) return false;
      return (l.exam || "") !== (base.exam.exam || "") || Date.now() - s.ms > STALE_MS || s.ms > Date.now() + 60000;
    }
    if (!log || !Array.isArray(log.events)) log = newLog();
    else if (isStale(log)) { prevLog = log; log = newLog(); }
    const ev = type => log.events.find(e => e.type === type);
    const shownLog = () => (log.events.length || !prevLog ? log : prevLog);
    const saveLog = () => { KS.store.set("boardlog", log); $("#logPre").textContent = JSON.stringify(shownLog(), null, 2); };
    const state = () => (ev("reveal") ? "revealed" : ev("start") ? "running" : "idle");

    // 시험 중이면 시작할 때의 시험으로 고정한다. 복사본이 없는 예전 기록이면 지금 시험을 복사해 둔다.
    function freeze() {
      const s = ev("start");
      if (!s) { frozen = false; exam = base.exam; return; }
      const snap = KS.store.get("boardsnap", null);
      if (snap && snap.start_ms === s.ms && snap.exam && Array.isArray(snap.exam.items)) exam = snap.exam;
      else { exam = clone(base.exam); KS.store.set("boardsnap", { start_ms: s.ms, exam }); }
      frozen = true;
    }
    freeze();

    function start() {
      if (ev("start")) return;
      const now = Date.now(); base = baseExam(); exam = clone(base.exam); log = newLog(); prevLog = null;
      log.events.push({ type: "start", at: KS.nowStamp(new Date(now)), ms: now });
      KS.store.set("boardsnap", { start_ms: now, exam });
      frozen = true; changedWhileFrozen = false;
      saveLog(); render(); KS.toast("시험 시작 시각을 남겼습니다. 이 시험의 열쇠는 지금 내용으로 고정됩니다");
    }
    function reveal(how) {
      const s = ev("start"); if (!s || ev("reveal")) return;
      const now = Date.now();
      log.events.push({ type: "reveal", how, at: KS.nowStamp(new Date(now)), ms: now, after_sec: Math.round((now - s.ms) / 1000) });
      saveLog(); render();
      if (!document.fullscreenElement) window.scrollTo(0, 0);   // 기록을 보느라 내려가 있어도 열쇠가 보이게
    }
    function resetLog() {
      KS.store.del("boardsnap"); base = baseExam(); exam = base.exam; frozen = false; changedWhileFrozen = false;
      log = newLog(); prevLog = null; saveLog(); render(); KS.toast("기록을 지웠습니다");
    }
    const isDemo = () => KS.isSampleExam(exam);
    const emptyKeys = () => keyLines(exam).reduce((n, k) => n + k.lines.filter(l => !l.to).length, 0);

    function renderStage() {
      const st = state(), stage = $("#bdStage");
      if (st === "idle") {
        stage.innerHTML = student
          ? `<div class="bd-big">시험 시작 전</div>
             <div class="bd-mid">열쇠는 시험 시작 ${esc(delayText())} 뒤에 이 화면에 뜹니다</div>`
          : `<div class="bd-big">시험 시작 전</div>
          <div class="bd-mid">「시험 시작」을 누르면 시간을 잽니다</div>
          <div class="bd-small">열쇠는 시작 ${esc(delayText())} 뒤에 이 화면에 뜹니다. 학생에게 보일 때는 「학생 화면」을 누르세요.</div>` + (prevLog ? (() => {
            const ps = prevLog.events.find(e => e.type === "start"), pr = prevLog.events.find(e => e.type === "reveal");
            return `<div class="bd-small" id="bdPrev">이전 기록이 있습니다(${esc(prevLog.exam || "이름 없음")}, ${esc(ps.at)} 시작${pr ? ", " + esc(pr.at) + " 공개" : ""}). 지난 시험 기록으로 보고 이어 가지 않았습니다. 아래 기록에서 내려받을 수 있고, 「시험 시작」을 누르면 새 기록으로 바뀝니다.</div>`;
          })() : "");
      } else if (st === "running") {
        stage.innerHTML = `<div class="bd-big">시험 중</div>
          <div class="bd-mid">경과 <b id="bdElapsed">00:00:00</b></div>
          <div class="bd-mid">열쇠 공개까지 <b id="bdLeft"></b></div>`;
      } else {
        const kl = keyLines(exam), r = ev("reveal"), styleCls = "s-" + (exam.markStyle || "underline");
        const nTraps = kl.length ? kl[0].lines.length : 0;
        const cols = kl.map(k => `<div class="bd-col">
            <div class="bd-rowname">${esc(k.row)}줄</div>
            ${k.lines.map(l => `<div class="bd-line"><span class="bd-no">${esc(l.no)}번</span><span class="bd-from ${esc(styleCls)}">${esc(l.from)}</span> <span class="bd-arr">→</span>&nbsp;${l.to ? `<b class="bd-to">${esc(l.to)}</b>` : `<span class="bd-empty">—</span>`}</div>`).join("")}
            ${k.confirm ? `<div class="bd-confirm">${esc(k.confirm.text)}</div>` : ""}
          </div>`).join("");
        stage.innerHTML = nTraps
          ? `<div class="bd-head"><span class="lead2">시험지에 표시된 말을 자기 줄의 값으로 바꿔 읽고 푸세요</span><span class="bd-at">열쇠 공개 ${esc(r.at.slice(11, 16))}</span></div>
             <div class="bd-rule" id="bdRule">${esc(RULE_TEXT)}</div>
             <div class="bd-keys" style="grid-template-columns:repeat(${kl.length},minmax(0,1fr))">${cols}</div>`
          : `<div class="bd-big">열쇠 없음</div><div class="bd-mid">이 시험에는 표시한 문항이 없습니다. 출제기에서 표시를 고르세요.</div>`;
      }
    }
    function srcText() {
      if (frozen) return "시작할 때 복사해 둔 시험(출제기를 고쳐도 이번 시험의 열쇠는 바뀌지 않음)";
      return base.src === "file" ? `칠판에서 연 파일(${base.name})` : base.src === "saved" ? "출제기에 저장된 시험" : "저장된 시험 없음 → 시연용 모의 시험";
    }
    function render() {
      $("#bdTitle").innerHTML = `<b>${esc(exam.exam || "시험")}</b>${exam.course ? " · " + esc(exam.course) : ""}`;
      const st = state();
      $("#bdDemo").classList.toggle("hide", !isDemo());
      $("#btnStart").disabled = st !== "idle";
      $("#btnReveal").disabled = st !== "running";
      $("#bdFile").disabled = st !== "idle";
      $("#bdFileLab").classList.toggle("off", st !== "idle");
      $("#btnUnfile").classList.toggle("hide", !(st === "idle" && base.src === "file"));
      const nT = keyLines(exam).length ? keyLines(exam)[0].lines.length : 0, ek = emptyKeys();
      $("#bdNote").innerHTML = `<b>${esc(srcText())}</b> · 표시 문항 ${nT}개 · 줄 ${esc((exam.rows || []).join("·") || "없음")} · 열쇠 공개: 시작 ${esc(delayText())} 뒤` +
        (ek ? ` · <span class="bd-warn">빈 칠판 값 ${ek}개(출제기에서 채우세요)</span>` : "") +
        (changedWhileFrozen ? ` · <span class="bd-warn">출제기의 시험이 바뀌었지만 이번 시험에는 반영하지 않았습니다</span>` : "");
      document.body.classList.toggle("bd-student", student);
      $("#btnView").textContent = student ? "감독관 화면" : "학생 화면";
      renderStage(); lastState = st; tick(); fit();
      $("#logPre").textContent = JSON.stringify(shownLog(), null, 2);
    }
    function tick() {
      const now = Date.now(), s = ev("start"), r = ev("reveal");
      let clock = "지금 " + KS.nowStamp(new Date(now)).slice(11, 16);
      if (s) clock += " · 경과 " + fmtDur(now - s.ms);
      $("#bdClock").textContent = clock;
      if (s && !r) {
        const left = delayMs() - (now - s.ms);
        if (left <= 0) { reveal("auto"); return; }
        const el = $("#bdElapsed"), lf = $("#bdLeft");
        if (el) el.textContent = fmtDur(now - s.ms);
        if (lf) { const t = fmtLeft(left); if (lf.textContent !== t) lf.textContent = t; }
      }
      if (state() !== lastState) render();
    }
    // 화면 높이에 맞춰 가장 큰 글자 크기를 찾는다(스크롤 없이 한 화면). 좁은 화면(휴대폰)에서는 하지 않는다.
    function fit() {
      const stage = $("#bdStage");
      const nav = document.querySelector("nav.top");
      const navH = nav && getComputedStyle(nav).display !== "none" ? nav.offsetHeight : 0;
      if (!document.fullscreenElement) board.style.height = innerWidth > 700 ? Math.max(420, innerHeight - navH) + "px" : "";
      else board.style.height = "";
      if (innerWidth <= 700) { stage.style.fontSize = ""; return; }
      let lo = 12, hi = Math.max(40, Math.min(innerHeight * 0.22, innerWidth * 0.12));
      for (let k = 0; k < 16; k++) {
        const mid = (lo + hi) / 2; stage.style.fontSize = mid + "px";
        if (stage.scrollHeight <= stage.clientHeight + 1 && stage.scrollWidth <= stage.clientWidth + 1) lo = mid; else hi = mid;
      }
      // 꽉 채우면 너무 커 보여서(2026-12-09 사용자 의견) 들어가는 최대 크기의 85%로 쓴다.
      stage.style.fontSize = Math.floor(lo * 0.85) + "px";
    }

    // 두 번 눌러야 하는 버튼(되돌릴 수 없는 일)
    function twoStep(btn, run, armed) {
      if (btn.dataset.armed === "1") { clearTimeout(btn._t); btn.dataset.armed = ""; btn.textContent = btn.dataset.label; run(); return; }
      btn.dataset.label = btn.textContent; btn.dataset.armed = "1"; btn.textContent = armed;
      btn._t = setTimeout(() => { btn.dataset.armed = ""; btn.textContent = btn.dataset.label; }, 3500);
    }
    function setStudent(on) {
      student = !!on;
      const q = new URLSearchParams(location.search);
      if (student) q.set("view", "student"); else q.delete("view");
      try { history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q.toString() : "")); } catch (e) { }
      render(); window.scrollTo(0, 0);
    }
    function leaveStudent() {
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => { }); }
      if (student) setStudent(false);
    }
    $("#btnStart").addEventListener("click", start);
    $("#btnReveal").addEventListener("click", e => twoStep(e.currentTarget, () => reveal("manual"), "한 번 더 누르면 공개합니다"));
    $("#btnReset").addEventListener("click", e => twoStep(e.currentTarget, resetLog, "한 번 더 누르면 지웁니다"));
    $("#btnView").addEventListener("click", () => setStudent(!student));
    $("#bdBack").addEventListener("click", leaveStudent);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && student && !document.fullscreenElement) setStudent(false); });
    $("#btnFull").addEventListener("click", () => {
      try {
        if (document.fullscreenElement) { document.exitFullscreen().catch(() => { }); return; }
        const p = board.requestFullscreen ? board.requestFullscreen() : null;
        if (p && p.catch) p.catch(() => KS.toast("전체 화면이 막혀 있습니다. 브라우저의 F11을 쓰세요"));
        else if (!p) KS.toast("전체 화면이 막혀 있습니다. 브라우저의 F11을 쓰세요");
      } catch (err) { KS.toast("전체 화면이 막혀 있습니다. 브라우저의 F11을 쓰세요"); }
    });
    document.addEventListener("fullscreenchange", () => { $("#btnFull").textContent = document.fullscreenElement ? "전체 화면 끝내기" : "전체 화면"; fit(); });
    let rz = null; window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(fit, 80); });
    $("#logDl").addEventListener("click", () => KS.download("log.json", JSON.stringify(shownLog(), null, 2)));
    $("#logCopy").addEventListener("click", () => KS.copy(JSON.stringify(shownLog(), null, 2)));
    // 시험 파일(exam.json) 열기: 이 칠판에서만 쓴다(출제기에 저장된 시험은 바꾸지 않는다). 시험 중에는 막는다.
    $("#bdFile").addEventListener("change", async e => {
      const f = e.target.files && e.target.files[0]; e.target.value = ""; if (!f) return;
      if (state() !== "idle") { KS.toast("시험 중에는 시험 파일을 바꿀 수 없습니다. 「기록 지우고 처음으로」 뒤에 여세요"); return; }
      let o = null;
      try { o = JSON.parse((await KS.readFileText(f)).replace(/^﻿/, "")); } catch (err) { o = null; }
      if (!o || typeof o !== "object" || !Array.isArray(o.items)) { KS.toast(`${f.name}: exam.json 형식(items 목록)이 아닙니다`); return; }
      if (!Array.isArray(o.rows) || !o.rows.length) o.rows = ["A", "B"];
      KS.store.set("board:exam", { name: f.name, at: KS.nowStamp(), exam: o });
      base = baseExam(); exam = base.exam;
      render(); KS.toast(`${f.name}을(를) 열었습니다(문항 ${o.items.length}개)`);
    });
    $("#btnUnfile").addEventListener("click", () => {
      if (state() !== "idle") return;
      KS.store.del("board:exam"); base = baseExam(); exam = base.exam; render(); KS.toast("칠판에서 연 파일을 닫았습니다");
    });
    // 출제기에서 시험을 고치면: 시험 전에는 따라가고, 시험 중에는 시작할 때의 시험을 그대로 둔다.
    window.addEventListener("storage", e => {
      if (e.key === "ks:exam" || e.key === "ks:board:exam") {
        base = baseExam();
        if (frozen) { changedWhileFrozen = true; render(); }
        else { exam = base.exam; render(); }
      } else if (e.key === "ks:boardlog") {
        const l = KS.store.get("boardlog", null);
        if (l && Array.isArray(l.events) && !isStale(l)) { log = l; prevLog = null; freeze(); render(); }
      }
    });

    KS.nav("board.html");
    render();
    setInterval(tick, 250);
    window.BoardUI = { start, reveal, resetLog, fit, setStudent, get log() { return log; }, get exam() { return exam; }, get frozen() { return frozen; }, get student() { return student; }, state };
  }
}
