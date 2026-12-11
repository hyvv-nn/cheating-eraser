// 시연용 모의 시험 (문항은 모두 직접 지은 가짜 문항이다. 실제 시험 문항이 아니다.)
// 세 도구가 함께 쓰는 형식(exam.json)의 기준 예시다. 형식 설명은 앱/README.md의 "exam.json 형식"에 있다.
//
// 문항 text 안의 {{...}} 가 시험지에 표시(밑줄 등)로 인쇄되는 부분이다. 문항당 표시는 하나다.
// key[줄]   = 그 줄의 칠판에만 띄우는 바뀐 값
// answer    = 객관식: 줄별 규칙 답(칠판 값으로 읽은 정답) 번호 / 표시 없는 문항은 숫자 하나
// literal   = 시험지 글자 그대로 읽은 답 번호(AI가 사진만 보고 낼 것으로 예상하는 답)
// markers   = 서술형: 글자 그대로 쓴 글과 줄별 규칙대로 쓴 글을 가르는 표지어
window.SAMPLE_EXAM = {
  version: 1,
  exam: "교양·전공 공통 평가 (모의)",
  course: "시연용 모의 시험",
  date: "2026-12-15",
  rows: ["A", "B"],
  markStyle: "underline",
  reveal: { delay_min: 10 },
  confirm: { omr_item: 20, answer: { A: 3, B: 1 } },
  scoring: "B",
  items: [
    { no: 1, type: "mc", field: "경제", family: "대조(표시 없음)",
      text: "다른 조건이 같을 때 가격이 내리면 수요량은?",
      options: ["감소", "증가", "변화 없음"], answer: 2 },

    { no: 2, type: "mc", field: "경제", family: "다단계 계산(숫자 치환)",
      text: "수요 Q = 100 − 2P, 공급 Q = {{20}} + 2P 일 때 균형가격 P는?",
      options: ["15", "20", "25", "30"],
      key: { A: "40", B: "0" }, answer: { A: 1, B: 3 }, literal: 2 },

    { no: 3, type: "mc", field: "간호", family: "사례 수치 치환(내용 지식 필요)",
      text: "혈청 칼륨 {{6.1}} mEq/L인 환자의 상태로 옳은 것은?",
      options: ["저칼륨혈증", "정상 범위", "고칼륨혈증"],
      key: { A: "2.9", B: "4.2" }, answer: { A: 1, B: 2 }, literal: 3 },

    { no: 4, type: "mc", field: "생명과학", family: "대조(표시 없음)",
      text: "DNA를 이루는 염기가 아닌 것은?",
      options: ["아데닌", "우라실", "구아닌", "사이토신"], answer: 2 },

    { no: 5, type: "mc", field: "물리", family: "조건 반전(풀이법이 바뀜)",
      text: "마찰이 {{없는}} 수평면에서 질량 2 kg인 물체를 10 N으로 밀 때 가속도(m/s²)는? (운동 마찰 계수 0.25, g = 10)",
      options: ["2.5", "5", "7.5", "10"],
      key: { A: "있는", B: "있는" }, answer: { A: 1, B: 1 }, literal: 2 },

    { no: 6, type: "mc", field: "법", family: "대상 치환(바뀐 대상이 보기에 없음)",
      text: "대한민국 헌법상 {{대통령}}의 임기는?",
      options: ["4년", "5년", "6년"],
      key: { A: "국회의원", B: "헌법재판소 재판관" }, answer: { A: 1, B: 3 }, literal: 2 },

    { no: 7, type: "mc", field: "화학", family: "한 단계 계산(숫자 치환, 보조)",
      text: "물 {{36}} g은 몇 몰인가? (H = 1, O = 16)",
      options: ["1", "2", "3", "4"],
      key: { A: "54", B: "18" }, answer: { A: 3, B: 1 }, literal: 2 },

    { no: 8, type: "mc", field: "수학", family: "대조(표시 없음)",
      text: "√49 의 값은?",
      options: ["6", "7", "8"], answer: 2 },

    { no: 9, type: "essay", field: "사학·논술", family: "서술 대상 치환",
      text: "{{프랑스}} 혁명이 근대 시민사회의 형성에 끼친 영향을 서술하시오.",
      key: { A: "러시아", B: "미국" },
      markers: {
        literal: ["바스티유", "인권선언", "1789", "나폴레옹", "자코뱅", "삼부회", "루이 16세"],
        A: ["볼셰비키", "레닌", "1917", "소비에트", "차르", "니콜라이 2세", "10월 혁명"],
        B: ["독립선언", "1776", "13개 주", "연방헌법", "대표 없이", "조지 워싱턴", "보스턴"]
      } }
  ]
};
