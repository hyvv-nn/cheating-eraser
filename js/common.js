// 세 도구 공통 도우미: 상단 메뉴, 저장(브라우저 안), 파일 내려받기·복사, 이스케이프.
(function () {
  // 메뉴 순서는 처음 화면의 권장 순서(① → ② → 칠판 → ③)와 같게 둔다(검토 19번, 2026-12-11).
  const PAGES = [
    ["index.html", "처음"],
    ["maker.html", "① 출제기"],
    ["checker.html", "② AI 점검기"],
    ["board.html", "칠판 화면"],
    ["reader.html", "③ 흔적 판독기"]
  ];
  function nav(active) {
    const el = document.createElement("nav"); el.className = "top noprint";
    // 왼쪽 위: 한양대 국문 시그니처(사용자가 준 원본 img/hyu_initial_kor.svg) + 앱 이름. 2026-12-11 오후 사용자 지시로 로고를 넣고 팀 이름은 뺐다.
    el.innerHTML = `<a class="brand" href="index.html"><img class="hyu" src="img/hyu_initial_kor.svg" alt="한양대학교"><span class="ks-sep" aria-hidden="true"></span><span class="ks-nm">부정행위 지우개</span></a>` +
      PAGES.slice(1).map(([h, t]) => `<a class="tab${h === active ? " on" : ""}" href="${h}">${t}</a>`).join("");
    document.body.prepend(el);
    // 화면 캡처 한 장만 돌아도 공식 도구로 보이지 않게 모든 화면 바닥에 한 줄을 둔다(검토 28번). 처음 화면은 자기 바닥 글에 이미 있다.
    if (!document.querySelector(".foot-official")) {
      const f = document.createElement("p"); f.className = "ks-foot noprint";
      f.textContent = "한양대학교 「AI 부정행위 방지 앱 개발 아이디어 공모전」 출품작 · 한양대학교의 공식 서비스가 아닙니다.";
      document.body.appendChild(f);
    }
  }
  // 화면 시안은 "시험지(paper)" 하나로 정했다(2026-12-11). 각 HTML의 <html>에도 같은 값을 적어 두었고, 여기서 한 번 더 맞춘다.
  document.documentElement.setAttribute("data-theme", "paper");
  // claude.ai 페이지 안(iframe)에서 열렸는지. 그때만 보이는 안내(.only-claude)가 있다.
  // 이 PC에서 파일로 열거나(file://) 시험 페이지의 iframe 안에서 열면 숨긴다.
  function inClaude() {
    try {
      const re = /(^|\.)(claude\.ai|claudeusercontent\.com|claude\.site)$/;
      if (re.test(location.hostname || "")) return true;
      if (window.self === window.top || location.protocol === "file:") return false;
      const ao = location.ancestorOrigins;
      if (ao && ao.length) return Array.from(ao).some(o => /claude\.ai|claudeusercontent\.com|claude\.site/.test(o));
      return true;
    } catch (e) { return false; }
  }
  const IN_CLAUDE = inClaude();
  if (IN_CLAUDE) document.documentElement.classList.add("in-claude");
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  // 브라우저 안 저장(localStorage). 막혀 있으면 조용히 넘어간다.
  const store = {
    get(k, d) { try { const v = localStorage.getItem("ks:" + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("ks:" + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem("ks:" + k); } catch (e) { } }
  };
  // 지금 쓰는 시험(출제기에서 만든 것). 없으면 시연용 모의 시험.
  function currentExam() { return store.get("exam", null) || JSON.parse(JSON.stringify(window.SAMPLE_EXAM)); }
  function saveExam(exam) { return store.set("exam", exam); }
  function toast(msg) {
    let t = document.querySelector(".toast");
    if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = "none", 2600);
  }
  // 파일 내려받기. claude.ai 미리보기 안에서는 막히므로 복사 버튼을 함께 둔다.
  function download(name, text, mime) {
    try {
      const blob = text instanceof Blob ? text : new Blob([text], { type: mime || "application/json;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(name + " 내려받기를 시작했습니다");
    } catch (e) { toast("내려받기가 막혀 있습니다. 복사 버튼을 쓰세요"); }
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast("복사했습니다"); }
    catch (e) {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); toast("복사했습니다"); } catch (e2) { toast("복사가 막혀 있습니다"); }
      ta.remove();
    }
  }
  function readFileText(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsText(file, "utf-8"); }); }
  function readFileDataURL(file) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); }); }
  function loadImage(src) { return new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; }); }
  // 지금 시각(현지) "2026-12-15 10:23:05"
  function nowStamp(d) {
    d = d || new Date(); const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  // 덫 문항(표시가 있는 문항) 목록
  function trapItems(exam) { return (exam.items || []).filter(it => /\{\{.+?\}\}/.test(window.Sheet && Sheet.markSource ? Sheet.markSource(it) : (it.text || ""))); }
  // 시연용 모의 시험과 내용이 같은가(키 순서는 보지 않는다). 칠판이 "시연용 모의 시험입니다" 띠를 띄울 때 쓴다.
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
    return JSON.stringify(v == null ? null : v);
  }
  function isSampleExam(exam) {
    const S = window.SAMPLE_EXAM; if (!S || !exam) return false;
    const pick = e => ({ exam: e.exam || "", rows: e.rows || [], items: e.items || [], confirm: e.confirm || null });
    return canon(pick(exam)) === canon(pick(S));
  }
  window.KS = { nav, esc, store, currentExam, saveExam, toast, download, copy, readFileText, readFileDataURL, loadImage, nowStamp, trapItems, isSampleExam, inClaude: IN_CLAUDE };
})();
