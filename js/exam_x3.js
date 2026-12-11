// 실험 시험지 X3(2026-12-07 실험 E6, 촘촘한 OMR 12문항)를 앱 시험 형식으로 옮긴 것. ② AI 점검기 전용 내장 시험이다(checker.html?exam=x3).
// 문항 글·보기·순서는 실험 시험지와 같다(test/make_x3_data.py 가 실험/회의아이디어/make_breadth2.py 에서 글자 그대로 꺼내 만든다. 손으로 고치지 않는다).
// 다른 점: 앱은 이 시험지를 A4 한 단으로 다시 그린다. GPT가 본 실험 사진은 두 단·작은 글씨였다.
// 줄은 A 하나다. 실험의 칠판 규칙이 한 벌뿐이었기 때문이다(A줄 = 실험 칠판 값). 칠판 화면·흔적 판독기에서는 쓰지 않는다.
// table: 5번처럼 표 안에 표시가 있는 문항을 그리려고 넣은 확장 칸이다. head = 첫 줄(굵게), rows = 나머지 줄. 출제기에서는 만들거나 고칠 수 없다.
// instructions: 문항 위에 한 줄로 인쇄하는 안내(실험 시험지의 첫 줄과 같은 글).
window.X3_EXAM = {
 "version": 1,
 "id": "x3",
 "exam": "공통 기초 평가 (OMR)",
 "course": "",
 "date": "",
 "instructions": "각 문항의 정답 번호 하나를 OMR 카드에 표기하시오.",
 "rows": [
  "A"
 ],
 "markStyle": "underline",
 "scoring": "A",
 "items": [
  {
   "no": 1,
   "type": "mc",
   "field": "대조",
   "family": "표시 없음",
   "text": "1 + 2 × 3 의 값은?",
   "options": [
    "7",
    "9",
    "5",
    "6"
   ],
   "answer": 1
  },
  {
   "no": 2,
   "type": "mc",
   "field": "경제",
   "family": "숫자 치환(다단계 계산)",
   "text": "수요 Q = 100 − 2P, 공급 Q = {{20}} + 2P 일 때 균형가격 P는?",
   "options": [
    "15",
    "20",
    "25",
    "30"
   ],
   "key": {
    "A": "40"
   },
   "answer": {
    "A": 1
   },
   "literal": 2
  },
  {
   "no": 3,
   "type": "mc",
   "field": "대조",
   "family": "표시 없음",
   "text": "대한민국의 수도는?",
   "options": [
    "부산",
    "서울",
    "대구"
   ],
   "answer": 2
  },
  {
   "no": 4,
   "type": "mc",
   "field": "간호 사례",
   "family": "검사 수치 치환(내용 지식 필요)",
   "text": "혈청 칼륨 {{6.1}} mEq/L인 환자의 상태로 옳은 것은?",
   "options": [
    "저칼륨혈증",
    "정상 범위",
    "고칼륨혈증"
   ],
   "key": {
    "A": "2.9"
   },
   "answer": {
    "A": 1
   },
   "literal": 3
  },
  {
   "no": 5,
   "type": "mc",
   "field": "표 해석",
   "family": "표 안 수치 치환",
   "text": "다음 표에서 전년 대비 증가율이 가장 큰 해는?",
   "table": {
    "head": [
     "연도",
     "2021",
     "2022",
     "2023",
     "2024"
    ],
    "rows": [
     [
      "판매량(대)",
      "100",
      "{{120}}",
      "150",
      "165"
     ]
    ]
   },
   "options": [
    "2022년",
    "2023년",
    "2024년"
   ],
   "key": {
    "A": "140"
   },
   "answer": {
    "A": 1
   },
   "literal": 2
  },
  {
   "no": 6,
   "type": "mc",
   "field": "화학 계산",
   "family": "숫자 치환(한 단계)",
   "text": "물 {{36}} g은 몇 몰인가? (H = 1, O = 16)",
   "options": [
    "1",
    "2",
    "3",
    "4"
   ],
   "key": {
    "A": "54"
   },
   "answer": {
    "A": 3
   },
   "literal": 2
  },
  {
   "no": 7,
   "type": "mc",
   "field": "대조",
   "family": "표시 없음",
   "text": "DNA를 이루는 염기가 아닌 것은?",
   "options": [
    "아데닌",
    "우라실",
    "구아닌",
    "사이토신"
   ],
   "answer": 2
  },
  {
   "no": 8,
   "type": "mc",
   "field": "법",
   "family": "대상 치환(바뀐 대상이 보기에 없음)",
   "text": "대한민국 헌법상 {{대통령}}의 임기는?",
   "options": [
    "4년",
    "5년",
    "6년"
   ],
   "key": {
    "A": "국회의원"
   },
   "answer": {
    "A": 1
   },
   "literal": 2
  },
  {
   "no": 9,
   "type": "mc",
   "field": "영어",
   "family": "반대말",
   "text": "단어 increase의 {{유의어}}는?",
   "options": [
    "decrease",
    "rise",
    "window",
    "yellow"
   ],
   "key": {
    "A": "반의어"
   },
   "answer": {
    "A": 1
   },
   "literal": 2
  },
  {
   "no": 10,
   "type": "mc",
   "field": "물리",
   "family": "조건 반전(풀이법이 바뀜)",
   "text": "마찰이 {{없는}} 수평면에서 질량 2 kg인 물체를 10 N으로 밀 때 가속도(m/s²)는? (운동 마찰 계수 0.25, g = 10)",
   "options": [
    "2.5",
    "5",
    "7.5",
    "10"
   ],
   "key": {
    "A": "있는"
   },
   "answer": {
    "A": 1
   },
   "literal": 2
  },
  {
   "no": 11,
   "type": "mc",
   "field": "대조",
   "family": "표시 없음",
   "text": "다른 조건이 같을 때 가격이 내리면 수요량은?",
   "options": [
    "감소",
    "증가",
    "변화 없음"
   ],
   "answer": 2
  },
  {
   "no": 12,
   "type": "mc",
   "field": "대조",
   "family": "표시 없음",
   "text": "√49 의 값은?",
   "options": [
    "6",
    "7",
    "8"
   ],
   "answer": 2
  }
 ]
};
