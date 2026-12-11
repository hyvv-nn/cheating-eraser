// 회수 문제지 대조 (흔적 판독기 F4). 순수 JS, 외부 라이브러리 없음.
// 순서: 사진에서 모서리 표식 4개 찾기 → 원근 변환(4점 DLT)으로 원본 좌표(1240×1754)에 펴기
//       → 조명 고르기(큰 범위 배경으로 나누기) → 잉크 고르기 → 새 잉크 = 사진 잉크 − (넉넉히 넓힌) 원본 잉크
//       → 잡티 지우고 가까운 덩어리 묶기 → 표시 옆 필기 / 기타 필기 / 표시 변경으로 나누기.
// 판정이 아니라 "새로 생긴 필기가 어디 있는지"만 찾는다. 글씨를 읽지는 않는다(OCR 없음).
(function () {
  "use strict";

  // ---------- 작은 도구 ----------
  function cssVar(name, fallback) {
    try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v || fallback; } catch (e) { return fallback; }
  }
  function colors() { return { red: cssVar("--red", "#c8102e"), blue: cssVar("--blue", "#004483"), ink: cssVar("--ink", "#111"), sub: cssVar("--sub", "#58595b") }; }

  function grayOf(data, n) {             // RGBA → 밝기(0~255)
    const g = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    return g;
  }

  // 배경 밝기 추정: 칸(block)마다 가장 밝은 값 → 이웃 칸까지 넓힘 → 부드럽게 → 원래 크기로 늘림.
  // 글자(가는 선)는 사라지고 종이 밝기만 남는다. 그것으로 나누면 한쪽이 어두운 조명이 지워진다.
  function background(g, w, h, block) {
    const bw = Math.ceil(w / block), bh = Math.ceil(h / block);
    let b = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      let m = 0; const y1 = Math.min(h, (by + 1) * block), x1 = Math.min(w, (bx + 1) * block);
      for (let y = by * block; y < y1; y++) { const row = y * w; for (let x = bx * block; x < x1; x++) { const v = g[row + x]; if (v > m) m = v; } }
      b[by * bw + bx] = m;
    }
    const pass = (src, fn) => {
      const out = new Float32Array(bw * bh);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        const vals = [];
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= bh || xx >= bw) continue; vals.push(src[yy * bw + xx]);
        }
        out[y * bw + x] = fn(vals);
      }
      return out;
    };
    const max = v => Math.max.apply(null, v), mean = v => v.reduce((a, c) => a + c, 0) / v.length;
    b = pass(b, max); b = pass(b, mean); b = pass(b, mean);
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = Math.min(bh - 1, Math.max(0, (y + 0.5) / block - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = Math.min(bw - 1, Math.max(0, (x + 0.5) / block - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
        const a = b[y0 * bw + x0] * (1 - tx) + b[y0 * bw + x1] * tx, c = b[y1 * bw + x0] * (1 - tx) + b[y1 * bw + x1] * tx;
        out[y * w + x] = a * (1 - ty) + c * ty;
      }
    }
    return out;
  }

  // 이진 그림 넓히기(정사각형 r). 가로·세로 두 번에 나눠 빠르게.
  function dilate(mask, w, h, r) {
    const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w; let last = -1e9;
      for (let x = 0; x < w; x++) { if (mask[row + x]) last = x; if (x - last <= r) tmp[row + x] = 1; }
      last = 1e9;
      for (let x = w - 1; x >= 0; x--) { if (mask[row + x]) last = x; if (last - x <= r) tmp[row + x] = 1; }
    }
    for (let x = 0; x < w; x++) {
      let last = -1e9;
      for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 1; }
      last = 1e9;
      for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 1; }
    }
    return out;
  }

  // 연결 요소(8방향). keep(i)가 참인 화소만. 요소마다 넓이·상자·무게중심·극점을 센다.
  function components(w, h, keep, wantPoints) {
    const lab = new Int32Array(w * h), stack = new Int32Array(w * h), comps = [];
    for (let s = 0; s < w * h; s++) {
      if (lab[s] || !keep(s)) continue;
      const id = comps.length + 1; let sp = 0; stack[sp++] = s; lab[s] = id;
      const c = { id, area: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1, sx: 0, sy: 0, border: false, ext: wantPoints ? {} : null };
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p - x) / w;
        c.area++; c.sx += x; c.sy += y;
        if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) c.border = true;
        if (wantPoints) {                 // 8방향 극점(배열을 새로 만들지 않게 직접 비교)
          const e = c.ext;
          if (!e.a || x + y > e.a[0]) e.a = [x + y, x, y];
          if (!e.b || x - y > e.b[0]) e.b = [x - y, x, y];
          if (!e.c || -x - y > e.c[0]) e.c = [-x - y, x, y];
          if (!e.d || y - x > e.d[0]) e.d = [y - x, x, y];
          if (!e.e || x > e.e[0]) e.e = [x, x, y];
          if (!e.f || -x > e.f[0]) e.f = [-x, x, y];
          if (!e.g || y > e.g[0]) e.g = [y, x, y];
          if (!e.h || -y > e.h[0]) e.h = [-y, x, y];
        }
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx; if (xx < 0 || xx >= w) continue;
            const q = yy * w + xx; if (!lab[q] && keep(q)) { lab[q] = id; stack[sp++] = q; }
          }
        }
      }
      c.cx = c.sx / c.area; c.cy = c.sy / c.area;
      comps.push(c);
    }
    return { lab, comps };
  }

  function hullArea(pts) {              // 볼록 껍질 넓이(점 몇 개뿐이라 단순 방식)
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return 0;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    const hull = lo.slice(0, -1).concat(up.slice(0, -1));
    let a = 0; for (let i = 0; i < hull.length; i++) { const u = hull[i], v = hull[(i + 1) % hull.length]; a += u[0] * v[1] - v[0] * u[1]; }
    return Math.abs(a) / 2 + hull.length * 0.5;   // 화소 가장자리 몫을 조금 더함
  }

  // ---------- 1. 모서리 표식 찾기 ----------
  function findMarkers(srcCanvas) {
    const W0 = srcCanvas.width, H0 = srcCanvas.height;
    const s = Math.min(1, 1000 / Math.max(W0, H0));
    const w = Math.round(W0 * s), h = Math.round(H0 * s);
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(srcCanvas, 0, 0, w, h);
    const g = grayOf(cx.getImageData(0, 0, w, h).data, w * h);
    const bg = background(g, w, h, 20);
    const dark = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) dark[i] = g[i] < 0.55 * Math.max(bg[i], 40) ? 1 : 0;
    const { comps } = components(w, h, i => dark[i] === 1, true);
    const minDim = Math.min(w, h), cands = [];
    for (const c of comps) {
      if (c.border) continue;
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, side = Math.sqrt(bw * bh);
      if (side < minDim * 0.012 || side > minDim * 0.14) continue;
      if (bw / bh < 0.4 || bw / bh > 2.5) continue;
      const pts = Object.values(c.ext).map(e => [e[1], e[2]]);
      const fill = c.area / Math.max(1, hullArea(pts));
      if (fill < 0.72 || c.area / (bw * bh) < 0.42) continue;
      // 가운데가 흰가(왼쪽 위 표식): 무게중심 둘레 작은 원 안의 밝은 화소 비율
      const r = Math.max(1, Math.round(side * 0.12)); let n = 0, white = 0;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = Math.round(c.cx + dx), y = Math.round(c.cy + dy); if (x < 0 || y < 0 || x >= w || y >= h) continue;
        n++; if (!dark[y * w + x]) white++;
      }
      cands.push({ c, fill, hollow: n ? white / n : 0, area: c.area, x: c.cx, y: c.cy, box: [c.x0, c.y0, bw, bh] });
    }
    cands.sort((a, b) => b.area - a.area);
    const top = cands.slice(0, 12);
    let best = null;
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) for (let k = j + 1; k < top.length; k++) for (let l = k + 1; l < top.length; l++) {
      const q = [top[i], top[j], top[k], top[l]];
      const areas = q.map(o => o.area); if (Math.max.apply(null, areas) / Math.min.apply(null, areas) > 4) continue;
      const mx = q.reduce((a, o) => a + o.x, 0) / 4, my = q.reduce((a, o) => a + o.y, 0) / 4;
      const ord = q.slice().sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
      let sign = 0, convex = true, area = 0;
      for (let t = 0; t < 4; t++) {
        const a = ord[t], b = ord[(t + 1) % 4], c2 = ord[(t + 2) % 4];
        const cr = (b.x - a.x) * (c2.y - b.y) - (b.y - a.y) * (c2.x - b.x);
        if (sign === 0) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) convex = false;
        area += a.x * b.y - b.x * a.y;
      }
      area = Math.abs(area) / 2;
      if (!convex || area < 0.12 * w * h) continue;
      if (!best || area > best.area) best = { ord, area };
    }
    if (!best) return { ok: false, reason: "모서리 표식 4개를 찾지 못했습니다. 문제지 네 모서리가 모두 보이게 다시 찍어 주세요.", candidates: cands.length };
    // 방향: 가운데가 흰 표식이 왼쪽 위(TL). 없으면 사진이 바로 서 있다고 보고 x+y가 가장 작은 점을 TL로.
    let ord = best.ord, tl = 0, hs = ord.map(o => o.hollow);
    const hmax = Math.max.apply(null, hs), hi = hs.indexOf(hmax);
    const others = hs.filter((v, i) => i !== hi);
    let orientedBy = "hollow";
    if (hmax > 0.3 && Math.max.apply(null, others) < hmax * 0.5) tl = hi;
    else { orientedBy = "position"; let m = 1e18; ord.forEach((o, i) => { if (o.x + o.y < m) { m = o.x + o.y; tl = i; } }); }
    ord = ord.slice(tl).concat(ord.slice(0, tl));            // TL, TR, BR, BL (사진 속 시계 방향)
    return { ok: true, scale: s, small: { w, h }, pts: ord, orientedBy };
  }

  // 표식 위치를 원래 해상도에서 다시 잰다(무게중심, 화소 이하 정밀도)
  function refineMarker(g, W, H, cand, s) {
    const [bx, by, bw, bh] = cand.box;
    const m = 0.45;
    const x0 = Math.max(0, Math.floor((bx - bw * m) / s)), y0 = Math.max(0, Math.floor((by - bh * m) / s));
    const x1 = Math.min(W - 1, Math.ceil((bx + bw * (1 + m)) / s)), y1 = Math.min(H - 1, Math.ceil((by + bh * (1 + m)) / s));
    const rw = x1 - x0 + 1, rh = y1 - y0 + 1, vals = new Float32Array(rw * rh);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) vals[y * rw + x] = g[(y0 + y) * W + x0 + x];
    const sorted = Array.from(vals).sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)], hi = sorted[Math.floor(sorted.length * 0.97)], thr = (lo + hi) / 2;
    const { comps } = components(rw, rh, i => vals[i] < thr, false);
    let big = null; for (const c of comps) if (!big || c.area > big.area) big = c;
    if (!big) return [cand.x / s, cand.y / s];
    return [x0 + big.cx + 0.5, y0 + big.cy + 0.5];
  }

  // ---------- 2. 원근 변환 ----------
  function solve(A, b) {                // 가우스 소거(부분 피벗)
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  // from[i]=(u,v) → to[i]=(x,y) 로 보내는 3×3 행렬(h33=1)
  function homography(from, to) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [u, v] = from[i], [x, y] = to[i];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    const h = solve(A, b); if (!h) return null; h.push(1); return h;
  }
  function apply(Hm, u, v) { const d = Hm[6] * u + Hm[7] * v + 1; return [(Hm[0] * u + Hm[1] * v + Hm[2]) / d, (Hm[3] * u + Hm[4] * v + Hm[5]) / d]; }

  // 원본 좌표(u,v)마다 사진 좌표를 구해 쌍선형으로 가져온다(역방향 사상).
  function warp(src, W, H, Hm, ow, oh) {
    const out = new Uint8ClampedArray(ow * oh * 4), gray = new Float32Array(ow * oh), valid = new Uint8Array(ow * oh);
    for (let v = 0; v < oh; v++) {
      for (let u = 0; u < ow; u++) {
        const d = Hm[6] * u + Hm[7] * v + 1, X = (Hm[0] * u + Hm[1] * v + Hm[2]) / d, Y = (Hm[3] * u + Hm[4] * v + Hm[5]) / d;
        const o = v * ow + u, oo = o * 4;
        if (X < 0 || Y < 0 || X > W - 1.001 || Y > H - 1.001) { out[oo] = out[oo + 1] = out[oo + 2] = 255; out[oo + 3] = 255; gray[o] = 255; continue; }
        const x0 = X | 0, y0 = Y | 0, tx = X - x0, ty = Y - y0, i00 = (y0 * W + x0) * 4, i01 = i00 + 4, i10 = i00 + W * 4, i11 = i10 + 4;
        const w00 = (1 - tx) * (1 - ty), w01 = tx * (1 - ty), w10 = (1 - tx) * ty, w11 = tx * ty;
        const r = src[i00] * w00 + src[i01] * w01 + src[i10] * w10 + src[i11] * w11;
        const g = src[i00 + 1] * w00 + src[i01 + 1] * w01 + src[i10 + 1] * w10 + src[i11 + 1] * w11;
        const b = src[i00 + 2] * w00 + src[i01 + 2] * w01 + src[i10 + 2] * w10 + src[i11 + 2] * w11;
        out[oo] = r; out[oo + 1] = g; out[oo + 2] = b; out[oo + 3] = 255;
        gray[o] = 0.299 * r + 0.587 * g + 0.114 * b; valid[o] = 1;
      }
    }
    return { rgba: out, gray, valid };
  }

  // ---------- 원본 준비(시험지 한 장에 한 번) ----------
  // master: 원본 그림(img 또는 canvas, data URI라야 file://에서 읽힌다), marks: [{no,token,x,y,w,h}]
  function prepareMaster(master, marks, opts) {
    opts = opts || {};
    const w = master.naturalWidth || master.width, h = master.naturalHeight || master.height;
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h); cx.drawImage(master, 0, 0);
    const g = grayOf(cx.getImageData(0, 0, w, h).data, w * h);
    const d0 = new Float32Array(w * h), ink = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) { d0[i] = 1 - g[i] / 255; ink[i] = d0[i] > 0.2 ? 1 : 0; }
    const R = opts.printDilate || 4;
    const printed = dilate(ink, w, h, R);
    const markers = (opts.markers || (window.Sheet ? Sheet.markerRects() : [])).map(r => ({ id: r.id, x: r.x, y: r.y, w: r.w, h: r.h, cx: r.x + r.w / 2, cy: r.y + r.h / 2 }));
    // 판독하지 않는 곳: 모서리 표식 둘레, 종이 가장자리
    const skip = new Uint8Array(w * h), B = 22;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < B || y < B || x >= w - B || y >= h - B) skip[y * w + x] = 1;
    markers.forEach(r => { for (let y = Math.max(0, r.y - 12); y < Math.min(h, r.y + r.h + 12); y++) for (let x = Math.max(0, r.x - 12); x < Math.min(w, r.x + r.w + 12); x++) skip[y * w + x] = 1; });
    // 표시마다 "꾸밈 선"(밑줄 등) 화소: 표시 상자 아래쪽 38%에 있는 원본 진한 잉크
    const marksX = (marks || []).map(m => {
      const dec = [], glyph = [];
      for (let y = m.y; y < m.y + m.h; y++) for (let x = m.x; x < m.x + m.w; x++) {
        if (x < 0 || y < 0 || x >= w || y >= h) continue; const i = y * w + x;
        if (d0[i] > 0.5) { if (y >= m.y + m.h * 0.62) dec.push(i); else glyph.push(i); }
      }
      // "표시 옆" 띠: 표시가 있는 줄 + 그 바로 위·아래의 빈 띠(이웃 인쇄 줄까지). 2026-12-08 추가:
      // 표시 바로 아래·위 줄의 보기에 친 동그라미가 '표시 옆 필기'로 잡히던 문제(합성 정직 표시 9개 중 4개)를 막는다.
      const NEARX = opts.nearMargin || 36, xr0 = Math.max(0, m.x - NEARX), xr1 = Math.min(w - 1, m.x + m.w + NEARX);
      const rowInk = (y) => { for (let x = xr0; x <= xr1; x++) if (d0[y * w + x] > 0.5) return true; return false; };
      let nearTop = m.y, nearBot = m.y + m.h;
      for (let y = m.y - 1; y >= 0 && !rowInk(y); y--) nearTop = y;
      for (let y = m.y + m.h; y < h && !rowInk(y); y++) nearBot = y;
      return Object.assign({}, m, { dec, glyph, nearTop, nearBot });
    });
    return { w, h, canvas: cv, gray: g, d0, printed, skip, markers, marks: marksX };
  }

  // ---------- 3. 한 장 판독 ----------
  // photo: img/canvas, M: prepareMaster 결과. 돌려주는 값: {ok, detections:[...], warped(canvas), corners, ms, ...}
  function analyze(photo, M, opts) {
    opts = opts || {};
    const t0 = performance.now();
    const pw = photo.naturalWidth || photo.width, ph = photo.naturalHeight || photo.height;
    const cap = 2400, s0 = Math.min(1, cap / Math.max(pw, ph));
    const W = Math.round(pw * s0), H = Math.round(ph * s0);
    const pc = document.createElement("canvas"); pc.width = W; pc.height = H;
    const pcx = pc.getContext("2d"); pcx.imageSmoothingQuality = "high"; pcx.drawImage(photo, 0, 0, W, H);
    const src = pcx.getImageData(0, 0, W, H).data;
    const tA = performance.now(); const fm = findMarkers(pc); const tB = performance.now();
    if (!fm.ok) return { ok: false, reason: fm.reason, ms: Math.round(performance.now() - t0) };
    const gFull = grayOf(src, W * H);
    const pts = fm.pts.map(c => refineMarker(gFull, W, H, c, fm.scale)); const tC = performance.now();
    const from = M.markers.map(r => [r.cx, r.cy]);           // TL, TR, BR, BL (원본)
    const Hm = homography(from, pts);
    if (!Hm) return { ok: false, reason: "원근 변환을 구하지 못했습니다.", ms: Math.round(performance.now() - t0) };
    const ow = M.w, oh = M.h, N = ow * oh;
    const wp = warp(src, W, H, Hm, ow, oh);
    const t1 = performance.now();

    // 조명 고르기: 진하기 d = 1 − 밝기/배경
    const bg = background(wp.gray, ow, oh, 16);
    const d = new Float32Array(N);
    for (let i = 0; i < N; i++) { const v = 1 - wp.gray[i] / Math.max(bg[i], 30); d[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
    // 종이 잡음 크기: 원본 잉크가 없는 곳의 진하기 분포(중앙값, MAD)
    const hist = new Uint32Array(1001); let cnt = 0;
    for (let i = 0; i < N; i += 5) { if (M.printed[i] || M.skip[i] || !wp.valid[i]) continue; hist[Math.min(1000, Math.round(d[i] * 1000))]++; cnt++; }
    const pct = (p) => { let acc = 0; const target = cnt * p; for (let k = 0; k <= 1000; k++) { acc += hist[k]; if (acc >= target) return k / 1000; } return 1; };
    const med = pct(0.5), mad = Math.max(0.004, (pct(0.75) - pct(0.25)) / 1.349);
    const Tlo = Math.max(0.08, med + 5 * mad), Thi = Math.max(0.17, med + 9 * mad);

    // 새 잉크 후보: 진하기 ≥ Tlo, 원본 잉크(넓힌 것)·제외 구역 밖
    const cand = new Uint8Array(N);
    for (let i = 0; i < N; i++) cand[i] = (d[i] >= Tlo && !M.printed[i] && !M.skip[i] && wp.valid[i]) ? 1 : 0;
    const cc = components(ow, oh, i => cand[i] === 1, false);
    const blobs = [];
    for (const c of cc.comps) {
      if (c.area < 8) continue;
      let mx = 0; // 덩어리 안 최대 진하기(약한 잡음 덩어리를 거른다: 이력 문턱)
      for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) { const i = y * ow + x; if (cc.lab[i] === c.id && d[i] > mx) mx = d[i]; }
      if (mx < Thi) continue;
      c.maxD = mx; blobs.push(c);
    }
    // 가까운 덩어리 묶기(한 낱말·한 줄 메모를 하나로)
    const GX = 16, GY = 9, parent = blobs.map((_, i) => i);
    const find = i => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (let i = 0; i < blobs.length; i++) for (let j = i + 1; j < blobs.length; j++) {
      const a = blobs[i], b = blobs[j];
      if (a.x0 - GX <= b.x1 && b.x0 - GX <= a.x1 && a.y0 - GY <= b.y1 && b.y0 - GY <= a.y1) parent[find(i)] = find(j);
    }
    const groups = new Map();
    blobs.forEach((b, i) => {
      const r = find(i); let gr = groups.get(r);
      if (!gr) { gr = { x0: 1e9, y0: 1e9, x1: -1, y1: -1, area: 0, maxD: 0, parts: [] }; groups.set(r, gr); }
      gr.x0 = Math.min(gr.x0, b.x0); gr.y0 = Math.min(gr.y0, b.y0); gr.x1 = Math.max(gr.x1, b.x1); gr.y1 = Math.max(gr.y1, b.y1);
      gr.area += b.area; gr.maxD = Math.max(gr.maxD, b.maxD); gr.parts.push(b);
    });

    const NEAR = opts.nearMargin || 36;
    const dets = [];
    const boxDist = (g, m) => {
      const dx = Math.max(m.x - g.x1, 0, g.x0 - (m.x + m.w)), dy = Math.max(m.y - g.y1, 0, g.y0 - (m.y + m.h));
      return Math.sqrt(dx * dx + dy * dy);
    };
    for (const gr of groups.values()) {
      const gw = gr.x1 - gr.x0 + 1, gh = gr.y1 - gr.y0 + 1;
      if (gr.area < 40 || Math.max(gw, gh) < 9) continue;
      // 표시 상자(조금 넓힘) 안에 잉크가 대부분이면 "표시 변경(선이 더해짐)"
      let kind = "other", mark = null, how = "", bestFrac = 0, bestDist = 1e9;
      for (const m of M.marks) {
        const zx0 = m.x - 8, zx1 = m.x + m.w + 8, zy0 = m.y + 4, zy1 = m.y + m.h + 14;
        let inside = 0;
        for (const b of gr.parts) for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
          if (cc.lab[y * ow + x] !== b.id) continue; if (x >= zx0 && x <= zx1 && y >= zy0 && y <= zy1) inside++;
        }
        const frac = inside / gr.area;
        if (frac > bestFrac) { bestFrac = frac; if (frac >= 0.6) { kind = "alter"; mark = m; } }
      }
      if (kind === "alter") how = "표시에 선이 더해짐(덧그음·낙서)";
      else {
        const cy = (gr.y0 + gr.y1) / 2;   // 메모 가운데가 표시의 줄·빈 띠 안에 있어야 "표시 옆"(이웃 줄 글자에 걸친 표시는 기타)
        for (const m of M.marks) { const dd = boxDist(gr, m); if (dd <= NEAR && cy >= m.nearTop - 2 && cy <= m.nearBot + 2 && dd < bestDist) { bestDist = dd; mark = m; kind = "near"; } }
        how = kind === "near" ? "표시 옆 필기" : "기타 필기";
      }
      dets.push({ kind, how, mark: mark ? { no: mark.no, token: mark.token, x: mark.x, y: mark.y, w: mark.w, h: mark.h } : null,
        box: [gr.x0, gr.y0, gw, gh], ink: gr.area, maxDark: +gr.maxD.toFixed(3) });
    }
    // 표시 선이 사라졌는가: 표시마다 밑줄(꾸밈 선) 진하기를 같은 사진의 다른 표시들과 견준다
    const strength = M.marks.map(m => {
      const meas = (idx) => {
        if (!idx.length) return null; let s = 0;
        for (const i of idx) { let mx = 0; const x = i % ow, y = (i - x) / ow;  // 정렬 오차 1~2px 봐줌: 둘레 5×5 최댓값
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const v = d[(y + dy) * ow + x + dx]; if (v > mx) mx = v; }
          s += mx; }
        return s / idx.length;
      };
      return { no: m.no, dec: meas(m.dec), glyph: meas(m.glyph) };
    });
    const decs = strength.map(s => s.dec).filter(v => v != null).sort((a, b) => a - b);
    const medDec = decs.length ? decs[Math.floor(decs.length / 2)] : null;
    strength.forEach((s, k) => {
      if (s.dec == null || medDec == null || decs.length < 3) return;
      s.ratio = +(s.dec / medDec).toFixed(3);
      if (s.ratio < (opts.lostRatio || 0.5)) {
        const m = M.marks[k];
        dets.push({ kind: "alter", how: "표시 선이 사라짐(지움·수정액 가능성)", mark: { no: m.no, token: m.token, x: m.x, y: m.y, w: m.w, h: m.h },
          box: [m.x, Math.round(m.y + m.h * 0.62), m.w, Math.round(m.h * 0.38) + 2], ink: 0, ratio: s.ratio, lost: true });
      }
    });
    const order = { alter: 0, near: 1, other: 2 };
    dets.sort((a, b) => order[a.kind] - order[b.kind] || a.box[1] - b.box[1]);

    // 펴진 사진(색)
    const warped = document.createElement("canvas"); warped.width = ow; warped.height = oh;
    warped.getContext("2d").putImageData(new ImageData(wp.rgba, ow, oh), 0, 0);
    return {
      ok: true, detections: dets, warped, corners: pts.map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]), orientedBy: fm.orientedBy,
      photoSize: [pw, ph], thresholds: { lo: +Tlo.toFixed(3), hi: +Thi.toFixed(3), noiseMed: med, noiseMad: +mad.toFixed(4) }, markStrength: strength,
      msWarp: Math.round(t1 - t0), msParts: { load: Math.round(tA - t0), find: Math.round(tB - tA), refine: Math.round(tC - tB), warp: Math.round(t1 - tC) }, ms: Math.round(performance.now() - t0)
    };
  }

  // ---------- 4. 그리기 ----------
  function boxColor(det, col) { return det.kind === "other" ? col.blue : col.red; }
  // 펴진 사진 축소본 위에 상자를 그린다
  function overlay(res, M, width) {
    const col = colors(), s = (width || 420) / res.warped.width;
    const cv = document.createElement("canvas"); cv.width = Math.round(res.warped.width * s); cv.height = Math.round(res.warped.height * s);
    const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(res.warped, 0, 0, cv.width, cv.height);
    cx.lineWidth = 1; cx.strokeStyle = col.sub; cx.setLineDash([3, 3]);
    M.marks.forEach(m => cx.strokeRect(m.x * s, m.y * s, m.w * s, m.h * s));
    cx.setLineDash([]); cx.lineWidth = 2.5;
    res.detections.forEach(dt => { const [x, y, w, h] = dt.box; cx.strokeStyle = boxColor(dt, col); cx.strokeRect(x * s - 4, y * s - 4, w * s + 8, h * s + 8); });
    return cv;
  }
  // 한 검출의 회수본 조각과 원본 조각(같은 자리, 나란히)
  function cropPair(res, M, det, scale) {
    scale = scale || 2; const col = colors();
    let [x, y, w, h] = det.box; let x0 = x, y0 = y, x1 = x + w, y1 = y + h;
    if (det.mark) { x0 = Math.min(x0, det.mark.x); y0 = Math.min(y0, det.mark.y); x1 = Math.max(x1, det.mark.x + det.mark.w); y1 = Math.max(y1, det.mark.y + det.mark.h); }
    const pad = 26; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(M.w, x1 + pad); y1 = Math.min(M.h, y1 + pad);
    if (x1 - x0 > 520) { const c = (x + w / 2); x0 = Math.max(0, Math.round(c - 260)); x1 = Math.min(M.w, x0 + 520); }
    const grow = (a, b, min, lim) => { if (b - a >= min) return [a, b]; const c = (a + b) / 2; a = Math.max(0, Math.round(c - min / 2)); b = Math.min(lim, a + min); return [Math.max(0, b - min), b]; };
    [x0, x1] = grow(x0, x1, 300, M.w); [y0, y1] = grow(y0, y1, 130, M.h);   // 주변 글자가 보이게 최소 크기
    const cw = x1 - x0, ch = y1 - y0;
    const mk = (img) => {
      const cv = document.createElement("canvas"); cv.width = Math.round(cw * scale); cv.height = Math.round(ch * scale);
      const cx = cv.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(img, x0, y0, cw, ch, 0, 0, cv.width, cv.height);
      if (det.mark) { cx.setLineDash([4, 4]); cx.lineWidth = 1.5; cx.strokeStyle = col.sub; cx.strokeRect((det.mark.x - x0) * scale, (det.mark.y - y0) * scale, det.mark.w * scale, det.mark.h * scale); cx.setLineDash([]); }
      return cv;
    };
    const a = mk(res.warped), b = mk(M.canvas);
    const ax = a.getContext("2d"); ax.lineWidth = 3; ax.strokeStyle = boxColor(det, col);
    ax.strokeRect((x - x0) * scale - 5, (y - y0) * scale - 5, w * scale + 10, h * scale + 10);
    return { photo: a, master: b, region: [x0, y0, cw, ch] };
  }

  window.PaperDiff = { prepareMaster, analyze, overlay, cropPair, homography, apply, findMarkers, colors };
})();
