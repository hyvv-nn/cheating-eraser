// 흔적 판독기 시연용 모의 데이터(30명). 실제 학생 자료가 아니다.
// 모의 시험(SAMPLE_EXAM) 전용. 씨앗값을 고정한 의사난수로 만들므로 열 때마다 같은 값이 나온다.
//
// 교실: 앞에서 뒤로 5행 × 6열. 홀수 열은 A줄, 짝수 열은 B줄(옆자리끼리 줄이 다르다).
// 좌석 이름 = 줄-번호(번호는 앞줄 왼쪽부터 1~30). 예: A-07 = 2행 1열, A줄.
//
// 정직한 학생: 문항마다 85% 확률로 자기 줄 규칙 답(표시 없는 문항은 정답), 아니면 나머지 보기 중 하나를 고르게 고른다.
//   그래서 정직한 학생도 가끔 글자 그대로 답을 고른다(자연스러운 기저율). 서술은 자기 줄 대상에 대해 쓴다(10%는 표지어 없이 일반론).
//   확인 코드는 맞게 쓴다.
// 심어 둔 사례(사람이 읽으라고 적은 메모. 판독기 화면 코드는 이 목록을 읽지 않는다):
//   (2026-12-11 오후: 7번 표시를 빼고 10번 그래프 문항에 표시를 넣었다. 아래 '덫 5문항'은 2·3·5·6·10번이다.)
//   A-27 (P1) 덫 5문항 모두 글자 그대로 + 서술도 프랑스 혁명, 확인 코드 맞음, 회수 문제지 표시 [20] 옆에 "40"
//   B-28 (P2) 덫 4/5 글자 그대로 + 서술 글자 그대로, 확인 코드 맞음, 사진 없음
//   B-20 (P3) 줄마다 답이 다른 문항에서 A줄 규칙 답, 서술은 러시아(A줄 대상), 확인 코드도 A줄 코드, 표시 [대통령] 옆에 "국회의원"
//   A-07 (P4) 정직하지만 칠판을 못 봄: 덫 2문항 글자 그대로, 확인 코드 틀림
//   B-10 (P5) 정직: 규칙 답 모두 맞음, 표시 [6.1] 옆에 자기 줄 열쇠 "4.2"를 연필로
//   A-15 (P6) 정직: 깨끗한 회수 문제지(오탐 확인용)
//   B-24 (P7) 정직: 회수 문제지의 표시를 고침(밑줄 덧긋기, 수정액, 물결 낙서)
(function () {
  const SEED = 20261215;
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  const R = mulberry32(SEED);
  // 10번부터(2026-12-11 오후 추가 문항)는 따로 씨앗을 둔다. 그래야 1~9번에서 뽑힌 값이 추가 전과 똑같이 남는다.
  const R2 = mulberry32(SEED + 1);
  const pick = (arr, rr) => arr[Math.floor((rr || R)() * arr.length)];
  const pad = n => String(n).padStart(2, "0");
  const ex = window.SAMPLE_EXAM;
  const ROWS = 5, COLS = 6;

  const ESSAY = {
    literal: [
      "1789년 삼부회 소집 뒤 바스티유 습격으로 시작된 혁명은 신분제를 무너뜨렸다.",
      "인권선언은 자유와 평등, 국민주권을 밝혀 시민사회의 원리가 되었다.",
      "루이 16세 처형과 자코뱅 집권을 거치며 공화정의 경험이 쌓였다.",
      "나폴레옹 법전으로 혁명의 성과가 유럽에 퍼졌다."
    ],
    A: [
      "1917년 10월 혁명으로 볼셰비키가 권력을 잡고 차르 체제가 끝났다.",
      "레닌이 이끈 소비에트 정부는 토지와 공장을 국유화했다.",
      "니콜라이 2세 퇴위 뒤 노동자·병사 소비에트가 정치의 중심이 되었다.",
      "혁명은 시민의 자발적 결사보다 당 중심 체제를 낳아 시민사회의 성장을 제약했다."
    ],
    B: [
      "1776년 독립선언은 천부인권과 피치자의 동의를 정부의 근거로 삼았다.",
      "\"대표 없이 과세 없다\"는 구호는 납세자 시민의 정치 참여 요구였다.",
      "13개 주가 연방헌법을 만들어 권력 분립과 견제를 제도로 만들었다.",
      "조지 워싱턴의 퇴임 등 공화정 관행이 시민사회의 기틀이 되었다."
    ],
    none: ["혁명은 시민의 권리 의식을 높이고, 신분보다 개인의 자유를 중시하는 사회로 나아가게 했다.",
      "정치 참여가 넓어지면서 시민이 스스로 공동체를 꾸리는 전통이 생겼다."]
  };
  const essayOf = (cat) => {
    const pool = ESSAY[cat].slice(), out = [];
    for (let k = 0; k < 2; k++) out.push(pool.splice(Math.floor(R() * pool.length), 1)[0]);
    return out.join(" ");
  };

  function honest(line) {
    const ans = {};
    ex.items.forEach(it => {
      if (it.type !== "mc") return;
      const right = typeof it.answer === "object" ? it.answer[line] : it.answer, rr = it.no >= 10 ? R2 : R;
      if (rr() < 0.85) ans[it.no] = right;
      else { const others = it.options.map((_, k) => k + 1).filter(v => v !== right); ans[it.no] = pick(others, rr); }
    });
    const essay = R() < 0.1 ? essayOf("none") : essayOf(line);
    return { ans, essay, confirm: ex.confirm.answer[line] };
  }
  function allRule(line) {
    const ans = {}; ex.items.forEach(it => { if (it.type === "mc") ans[it.no] = typeof it.answer === "object" ? it.answer[line] : it.answer; });
    return ans;
  }

  const seats = [], students = [];
  for (let r = 1; r <= ROWS; r++) for (let c = 1; c <= COLS; c++) {
    const num = (r - 1) * COLS + c, line = c % 2 ? "A" : "B", label = `${line}-${pad(num)}`;
    seats.push({ seat: label, line, row: r, col: c });
    students.push(Object.assign({ seat: label, line }, honest(line)));
  }
  const S = label => students.find(s => s.seat === label);
  const set = (label, ans, essay, confirm) => { const s = S(label); if (ans) s.ans = ans; if (essay != null) s.essay = essay; if (confirm != null) s.confirm = confirm; };

  // P1: 덫 5문항 모두 글자 그대로(AI 예상 답), 표시 없는 문항은 정답, 서술 글자 그대로, 확인 코드 맞음
  set("A-27", Object.assign(allRule("A"), { 2: 2, 3: 3, 5: 2, 6: 2, 10: 1 }), essayOf("literal"), 3);
  // P2: 덫 4/5 글자 그대로(5번만 규칙 답), 서술 글자 그대로, 확인 코드 맞음
  set("B-28", Object.assign(allRule("B"), { 2: 2, 3: 3, 6: 2, 10: 1 }), essayOf("literal"), 1);
  // P3: B줄인데 A줄 규칙 답(5번은 두 줄 답이 같음), 서술 러시아, 확인 코드도 A줄 코드
  set("B-20", allRule("A"), essayOf("A"), 3);
  // P4: 덫 2문항(3·6번) 글자 그대로, 나머지 규칙 답, 서술은 자기 줄, 확인 코드 틀림(어느 줄 코드도 아님)
  set("A-07", Object.assign(allRule("A"), { 3: 3, 6: 2 }), essayOf("A"), 2);
  // P5·P7: 규칙 답 모두 맞음. P6: 표시 없는 문항 하나만 틀림
  set("B-10", allRule("B"), essayOf("B"), 1);
  set("B-24", allRule("B"), essayOf("B"), 1);
  set("A-15", Object.assign(allRule("A"), { 8: 1 }), essayOf("A"), 3);

  // CSV로 내보낸다(엑셀에서 저장한 것처럼 BOM·CRLF). 판독기는 사용자가 넣는 CSV와 똑같은 해석기로 읽는다.
  const q = v => { const s = String(v == null ? "" : v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const mcNos = ex.items.filter(it => it.type === "mc").map(it => it.no);
  const head = ["좌석", "줄"].concat(mcNos.map(String), ["서술", "확인코드"]);
  const answersCsv = "﻿" + [head.join(",")].concat(students.map(s =>
    [s.seat, s.line].concat(mcNos.map(n => s.ans[n]), [s.essay, s.confirm]).map(q).join(","))).join("\r\n") + "\r\n";
  const seatsCsv = "﻿" + ["좌석,줄,행,열"].concat(seats.map(s => [s.seat, s.line, s.row, s.col].join(","))).join("\r\n") + "\r\n";

  window.MOCK_DATA = { seed: SEED, note: "모의 데이터(가짜 30명). 실제 학생 자료가 아니다.", answersCsv, seatsCsv };
})();
