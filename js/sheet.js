// 시험지 그리기: 세 도구가 함께 쓰는 하나뿐인 시험지 렌더러.
// 시험지 그림(canvas)과 표시 좌표(marks)를 같은 계산에서 함께 만든다. 그래서 둘이 어긋나지 않는다.
// 크기: A4 세로, 150dpi 기준 1240 × 1754 px. 네 모서리에 정렬 표식(검은 사각형)을 찍는다.
// 왼쪽 위 표식만 가운데가 하얗다(방향 구분용).
(function () {
  const W = 1240, H = 1754;
  const MK = 56, INSET = 36;                       // 모서리 표식 크기와 여백
  const LEFT = 110, RIGHT = W - 110, TOP = 300, BOTTOM = H - 130;
  const SERIF = "'Batang','바탕','NanumMyeongjo','Noto Serif KR',serif";
  const CIRC = ["①", "②", "③", "④", "⑤"];

  function markerRects() {
    return [
      { id: "TL", x: INSET, y: INSET },
      { id: "TR", x: W - INSET - MK, y: INSET },
      { id: "BR", x: W - INSET - MK, y: H - INSET - MK },
      { id: "BL", x: INSET, y: H - INSET - MK }
    ].map(r => ({ ...r, w: MK, h: MK, cx: r.x + MK / 2, cy: r.y + MK / 2 }));
  }

  // "앞 {{표시}} 뒤" → [{t:"앞 "},{t:"표시",mark:true},{t:" 뒤"}]
  function splitMark(text) {
    const out = []; const re = /\{\{(.+?)\}\}/g; let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ t: text.slice(last, m.index) });
      out.push({ t: m[1], mark: true }); last = re.lastIndex;
    }
    if (last < text.length) out.push({ t: text.slice(last) });
    return out;
  }
  function markToken(text) { const m = /\{\{(.+?)\}\}/.exec(text || ""); return m ? m[1] : null; }
  function plain(text) { return (text || "").replace(/\{\{(.+?)\}\}/g, "$1"); }
  // 표시를 찾을 글: 문항 글 + 표(table) 칸. 표는 점검기 내장 시험 X3의 5번처럼 표 안에 표시가 있는 문항에만 쓴다.
  function tableCells(it) { const t = it && it.table; return t ? [].concat(t.head || [], ...(t.rows || [])).map(c => String(c == null ? "" : c)) : []; }
  function markSource(it) { return [(it && it.text) || ""].concat(tableCells(it)).join(" "); }

  // 낱말 단위로 줄을 나눈다. 표시 낱말은 쪼개지 않는다. 너무 긴 낱말은 글자 단위로 자른다.
  function layoutRuns(ctx, runs, x0, maxX, lineH) {
    const units = [];
    runs.forEach(r => {
      if (r.mark) { units.push({ t: r.t, mark: true }); return; }
      r.t.split(/(\s+)/).forEach(p => { if (p) units.push({ t: p, space: /^\s+$/.test(p) }); });
    });
    const lines = [[]]; let x = x0;
    units.forEach(u => {
      const w = ctx.measureText(u.t).width;
      if (u.space) { if (lines[lines.length - 1].length) { lines[lines.length - 1].push({ ...u, x, w }); x += w; } return; }
      if (x + w > maxX && lines[lines.length - 1].length) {
        const ln = lines[lines.length - 1];
        while (ln.length && ln[ln.length - 1].space) ln.pop();
        lines.push([]); x = x0;
      }
      if (w > maxX - x0 && !u.mark) {               // 아주 긴 낱말: 글자 단위
        for (const ch of u.t) {
          const cw = ctx.measureText(ch).width;
          if (x + cw > maxX) { lines.push([]); x = x0; }
          lines[lines.length - 1].push({ t: ch, x, w: cw }); x += cw;
        }
        return;
      }
      lines[lines.length - 1].push({ ...u, x, w }); x += w;
    });
    return lines.filter(l => l.length);
  }

  function drawMarkDecoration(ctx, style, x, baseY, w, fs) {
    ctx.save(); ctx.strokeStyle = "#000"; ctx.fillStyle = "#000";
    if (style === "wavy") {
      ctx.lineWidth = 2; ctx.beginPath();
      const y = baseY + fs * 0.24, amp = 3, per = 9;
      for (let i = 0; i <= w; i += 1) { const yy = y + Math.sin(i / per * Math.PI * 2) * amp; i ? ctx.lineTo(x + i, yy) : ctx.moveTo(x, yy); }
      ctx.stroke();
    } else if (style === "box") {
      ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
      ctx.strokeRect(x - 4, baseY - fs * 0.92, w + 8, fs * 1.22);
    } else if (style === "dot") {
      const n = Math.max(1, Math.round(w / (fs * 0.9)));
      for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(x + w * (i + 0.5) / n, baseY - fs * 1.02, 2.6, 0, Math.PI * 2); ctx.fill(); }
    } else if (style !== "bold") {                  // 기본: 밑줄
      ctx.lineWidth = 2.6; ctx.beginPath();
      const y = baseY + fs * 0.2; ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.stroke();
    }
    ctx.restore();
  }

  // 문항 아래 표(있을 때만). 첫 줄(head)은 굵게. 칸 안의 {{...}}는 표시로 그리고 marks에 넣는다. 돌려주는 값: 다음 줄 글자 바닥(y).
  function drawTable(ctx, it, style, fs, x0, y, marks) {
    const rows = [].concat(it.table.head ? [it.table.head] : [], it.table.rows || []);
    const tfs = Math.round(fs * 0.88), pad = Math.round(tfs * 0.6), rh = Math.round(tfs * 1.6);
    const fontOf = ri => `${ri === 0 && it.table.head ? "bold " : ""}${tfs}px ${SERIF}`;
    const nC = Math.max.apply(null, rows.map(r => r.length));
    const cw = [];
    for (let c = 0; c < nC; c++) {
      let w = 0;
      rows.forEach((r, ri) => { ctx.font = fontOf(ri); w = Math.max(w, ctx.measureText(plain(String(r[c] == null ? "" : r[c]))).width); });
      cw.push(Math.ceil(w + pad * 2));
    }
    const top = Math.round(y - fs * 0.95), totalW = cw.reduce((a, b) => a + b, 0);
    ctx.save(); ctx.strokeStyle = "#000"; ctx.lineWidth = 1.5;
    ctx.strokeRect(x0, top, totalW, rh * rows.length);
    for (let ri = 1; ri < rows.length; ri++) { ctx.beginPath(); ctx.moveTo(x0, top + rh * ri); ctx.lineTo(x0 + totalW, top + rh * ri); ctx.stroke(); }
    let cx = x0; for (let c = 0; c < nC - 1; c++) { cx += cw[c]; ctx.beginPath(); ctx.moveTo(cx, top); ctx.lineTo(cx, top + rh * rows.length); ctx.stroke(); }
    ctx.restore();
    rows.forEach((r, ri) => {
      ctx.font = fontOf(ri);
      const base = Math.round(top + rh * ri + rh / 2 + tfs * 0.36);
      let left = x0;
      for (let c = 0; c < nC; c++) {
        const parts = splitMark(String(r[c] == null ? "" : r[c]));
        const tw = parts.reduce((a, p) => a + ctx.measureText(p.t).width, 0);
        let x = left + (cw[c] - tw) / 2;
        parts.forEach(p => {
          const w = ctx.measureText(p.t).width;
          ctx.fillText(p.t, x, base);
          if (p.mark) {
            drawMarkDecoration(ctx, style, x, base, w, tfs);
            marks.push({ no: it.no, token: p.t, x: Math.round(x - 6), y: Math.round(base - tfs * 1.05), w: Math.round(w + 12), h: Math.round(tfs * 1.5) });
          }
          x += w;
        });
        left += cw[c];
      }
    });
    ctx.font = `${fs}px ${SERIF}`;
    return top + rh * rows.length + Math.round(fs * 1.25);
  }

  // exam: exam.json 객체. opts.markStyle로 표시 모양을 덮어쓸 수 있다.
  // 돌려주는 값: { canvas, marks:[{no,token,x,y,w,h}], overflow, fontSize }
  function render(exam, opts) {
    opts = opts || {};
    const style = opts.markStyle || exam.markStyle || "underline";
    const cv = opts.canvas || document.createElement("canvas");
    cv.width = W; cv.height = H;
    const ctx = cv.getContext("2d");
    let result = null;
    for (const fs of [27, 25, 23, 21, 19]) {        // 넘치면 글씨를 줄인다
      result = drawAll(ctx, exam, style, fs);
      if (!result.overflow) break;
    }
    result.canvas = cv;
    return result;
  }

  function drawAll(ctx, exam, style, fs) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#000";
    markerRects().forEach(r => {
      ctx.fillRect(r.x, r.y, r.w, r.h);
      if (r.id === "TL") { ctx.fillStyle = "#fff"; ctx.fillRect(r.x + 18, r.y + 18, 20, 20); ctx.fillStyle = "#000"; }
    });
    ctx.textBaseline = "alphabetic";
    // 머리
    ctx.font = `bold 40px ${SERIF}`; ctx.textAlign = "center";
    ctx.fillText(exam.exam || "시험", W / 2, 150);
    ctx.font = `22px ${SERIF}`;
    const sub = [exam.course, exam.date].filter(Boolean).join("  ·  ");
    if (sub) ctx.fillText(sub, W / 2, 192);
    ctx.textAlign = "left"; ctx.font = `22px ${SERIF}`;
    ctx.fillText("좌석 번호 ________     줄 ______", RIGHT - 380, 246);
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(LEFT, 262); ctx.lineTo(RIGHT, 262); ctx.stroke();

    const lineH = Math.round(fs * 1.62), marks = [];
    let y = TOP;
    if (exam.instructions) {                        // 문항 위 안내 한 줄(있을 때만. 모의 시험에는 없어 그림이 바뀌지 않는다)
      ctx.font = `22px ${SERIF}`; ctx.fillText(exam.instructions, LEFT, y); y += 54;
    }
    (exam.items || []).forEach(it => {
      ctx.font = `${fs}px ${SERIF}`;
      const head = `${it.no}. `; const hw = ctx.measureText(head).width;
      ctx.fillText(head, LEFT, y);
      const lines = layoutRuns(ctx, splitMark(it.text || ""), LEFT + hw, RIGHT, lineH);
      lines.forEach((ln, li) => {
        ln.forEach(u => {
          if (u.space) return;
          if (u.mark && style === "bold") ctx.font = `bold ${fs}px ${SERIF}`;
          ctx.fillText(u.t, u.x, y);
          if (u.mark) {
            u.w = ctx.measureText(u.t).width;
            drawMarkDecoration(ctx, style, u.x, y, u.w, fs);
            marks.push({ no: it.no, token: u.t, x: Math.round(u.x - 6), y: Math.round(y - fs * 1.05), w: Math.round(u.w + 12), h: Math.round(fs * 1.5) });
            ctx.font = `${fs}px ${SERIF}`;
          }
        });
        if (li < lines.length - 1) y += lineH;
      });
      y += lineH;
      if (it.table && (it.table.head || it.table.rows)) y = drawTable(ctx, it, style, fs, LEFT + hw + 10, y, marks);
      if (it.type === "mc" && it.options) {
        const ox0 = LEFT + hw + 10, gap = fs * 1.6; let ox = ox0;
        it.options.forEach((o, k) => {
          const s = `${CIRC[k] || (k + 1) + ")"} ${o}`; const w = ctx.measureText(s).width;
          if (ox + w > RIGHT && ox > ox0) { y += lineH; ox = ox0; }
          ctx.fillText(s, ox, y); ox += w + gap;
        });
        y += lineH;
      } else if (it.type === "essay") {
        y += Math.round(fs * 0.6);
      }
      y += Math.round(fs * 0.55);
    });
    ctx.font = `18px ${SERIF}`; ctx.textAlign = "center";
    ctx.fillText("문제지는 답안지와 함께 제출합니다.", W / 2, H - 92);
    ctx.textAlign = "left";
    return { marks, overflow: y > BOTTOM, fontSize: fs, contentBottom: y };
  }

  window.Sheet = { W, H, render, markerRects, splitMark, markToken, plain, markSource, CIRC };
})();
