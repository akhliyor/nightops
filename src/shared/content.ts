import type { Lang } from './types';

export interface SopStep {
  n: number;
  title: Record<Lang, string>;
  body: Record<Lang, string>;
  target_sec: number;
  pass: Record<Lang, string>;
  warning?: Record<Lang, string>;
}

export interface SpeedLever {
  n: number;
  title: Record<Lang, string>;
  body: Record<Lang, string>;
  saved_min: number;
}

export interface Phrase {
  id: string;
  category: 'manager' | 'customer' | 'safety' | 'courtesy';
  ko: string;
  roman: string;
  uz: string;
}

const L = (ko: string, uz: string): Record<Lang, string> => ({ ko, uz });

export const EXTERIOR_SOP: SopStep[] = [
  {
    n: 0, target_sec: 80,
    title: L("준비 · 위치", "Tayyorgarlik · joy"),
    body: L(
      "세차 카트를 차 옆에 안전하게 세우고 비상등·조명을 확인하세요. 세차 전 360° 사진과 주의 태그(기스주의 등)를 먼저 확인합니다.",
      "Aravani mashina yoniga xavfsiz qoʻying, chiroqni tekshiring. Avval 360° rasm va ogohlantirish teglarini koʻring.",
    ),
    pass: L("전 사진 저장 · 기스 위치 확인", "Oldin rasm saqlandi · chizilish joyi aniq"),
  },
  {
    n: 1, target_sec: 20,
    title: L("도구 세팅", "Asboblarni tayyorlash"),
    body: L(
      "타월을 구역별로 정렬하세요(바디·유리·하단·휠·실내). 케미컬은 손이 닿는 곳에 세워 둡니다.",
      "Sochiqlarni zona boʻyicha ajrating (korpus·oyna·pastki·gʻildirak·salon). Kimyoviy vositalar qoʻl ostida boʻlsin.",
    ),
    pass: L("올바른 타월 세트를 들고 있음", "Toʻgʻri sochiq toʻplami qoʻlda"),
  },
  {
    n: 2, target_sec: 90,
    title: L("상부 프리린스", "Yuqori qismga pre-rinse"),
    body: L(
      "루프 → 후드 → 유리 → 상부 패널 순서로 압축공기/워터리스 프리린스를 뿌립니다. 물은 200–300cc 이하로.",
      "Tom → kapot → oyna → yuqori panellar tartibida siqilgan havo/waterless pre-rinse seping. Suv 200–300cc dan oshmasin.",
    ),
    pass: L("표면이 약하게 젖어 있음 (흐르지 않음)", "Yuza yengil nam, oqib ketmaydi"),
  },
  {
    n: 3, target_sec: 330,
    title: L("도장면 클리닝", "Korpusni tozalash"),
    body: L(
      "접은 극세사로 한 면당 한 패널만, 직선으로 위→아래. 패널마다 뒤집어 새 면을 쓰고 원을 그리지 않습니다.",
      "Buklangan mikrofibra bilan har panelga alohida yuza, toʻgʻri chiziqda yuqoridan pastga. Har paneldan keyin buklang, aylana harakat qilmang.",
    ),
    pass: L("줄무늬 없음 · 건식 문지름 없음", "Iz qolmadi · quruq ishqalash yoʻq"),
  },
  {
    n: 4, target_sec: 90,
    title: L("유리 외부", "Tashqi oynalar"),
    body: L(
      "전용 유리 케미컬 + 유리 타월. `전체유리`/`유리막` 태그가 있으면 물때 제거와 발수 코팅을 추가합니다.",
      "Maxsus oyna kimyosi + oyna sochiq. `Barcha oynalar`/qoplama tegi boʻlsa, suv dogʻlari va gidrofob qoplama qoʻshiladi.",
    ),
    pass: L("45°에서 줄무늬 없음 · 코팅 버프 완료", "45° dan iz yoʻq · qoplama bufflangan"),
  },
  {
    n: 5, target_sec: 80,
    title: L("하단 · 실리", "Pastki qism · polo"),
    body: L(
      "별도 하단 타월로 실리, 범퍼 립, 휠 아치 가장자리를 닦습니다. 바디 타월과 절대 섞지 마세요.",
      "Alohida pastki sochiq bilan polo, bamper labi, gʻildirak arkalari tozalanadi. Korpus sochigʻi bilan aralashtirmang.",
    ),
    pass: L("하단 립 깨끗 · 바디 타월 오염 없음", "Pastki lab toza · korpus sochigʻi toza"),
  },
  {
    n: 6, target_sec: 120,
    title: L("휠", "Gʻildiraklar"),
    body: L(
      "휠 클리너를 뿌리고 잠시 둔 뒤 휠 타월로 한쪽씩 닦습니다. 패널에 튀지 않게 하세요.",
      "Gʻildirak tozalagichini seping, biroz kuting, keyin gʻildirak sochigʻi bilan bittadan artib chiqing. Panelga sachratmang.",
    ),
    pass: L("브레이크 분진 제거 · 페이스 깨끗", "Tormoz changi yoʻq · disk toza"),
    warning: L("바디 타월을 휠에 쓰지 마세요", "Korpus sochigʻini gʻildirakka ishlatmang"),
  },
  {
    n: 7, target_sec: 45,
    title: L("타이어", "Shinalar"),
    body: L(
      "타이어 드레싱을 스펀지로 얇게 바르고 남는 액은 닦아냅니다(튀는 것 방지).",
      "Shina dressingini gubka bilan yupqa surting, ortigʻini artib tashlang (sachramasin).",
    ),
    pass: L("균일한 새틴 광택 · 얼룩 없음", "Bir xil satin yaltiroq · dogʻ yoʻq"),
  },
  {
    n: 8, target_sec: 120,
    title: L("왁스 · 코팅", "Mum · qoplama"),
    body: L(
      "패널별로 얇게 바르고 깨끗한 극세사로 버프합니다. `Wax` 태그가 있으면 시간을 더 주세요.",
      "Panelma-panel yupqa surting va toza mikrofibra bilan bufflang. `Mum` tegi boʻlsa koʻproq vaqt ajrating.",
    ),
    pass: L("균일한 광택 · 헤이즈 없음", "Bir xil yaltiroq · xiralik yoʻq"),
  },
  {
    n: 9, target_sec: 60,
    title: L("최종 점검", "Yakuniy tekshiruv"),
    body: L(
      "45° 각도로 한 바퀴 돌며 미러·핸들·연료캡·도어 잼을 확인합니다. 주변 정리 후 후 사진 촬영 → 완료.",
      "45° burchakdan aylanib, oyna·tutqich·yonilgʻi qopqogʻi·eshik oraliqlarini tekshiring. Atrofni tozalab, keyin rasm → bajarildi.",
    ),
    pass: L("후 사진 4장 · 도구 정리 · 주변 깨끗", "4 ta keyin rasm · asboblar joyida · atrof toza"),
  },
];

export const INTERIOR_SOP: SopStep[] = [
  {
    n: 1, target_sec: 60,
    title: L("키 전달 · 귀중품 확인", "Kalit · qimmatbaho buyumlar"),
    body: L(
      "키 전달 시간을 기록하고 현금·귀중품을 확인합니다. 창문을 살짝 내리고 매트를 꺼냅니다.",
      "Kalit topshirilgan vaqtni yozing, pul va qimmatbaho narsalarni tekshiring. Oynani biroz ochib, gilamchalarni oling.",
    ),
    pass: L("키 사진 · 시간 기록", "Kalit rasmi · vaqt yozildi"),
  },
  {
    n: 2, target_sec: 240,
    title: L("건식 먼지 제거", "Quruq chang tozalash"),
    body: L(
      "브러시와 공기로 송풍구·컵홀더·버튼·시트 틈을 먼저 털어냅니다. 시트는 마른 브러시로.",
      "Choʻtka va havo bilan deflektor·kruжка uslagich·tugmalar·oʻrindiq oraliqlarini tozalang. Oʻrindiqlarni quruq choʻtka bilan.",
    ),
    pass: L("틈새 먼지 없음", "Boʻshliqlarda chang yoʻq"),
  },
  {
    n: 3, target_sec: 480,
    title: L("진공", "Changyutgich"),
    body: L(
      "시트, 바닥, 매트, 트렁크를 진공 청소합니다. 좁은 틈은 crevice 노즐로.",
      "Oʻrindiq, pol, gilamcha, bagajni changyutgich bilan tozalang. Tor joylarga crevice nozul.",
    ),
    pass: L("모래·먼지 없음 · 매트 깨끗", "Qum·chang yoʻq · gilamcha toza"),
  },
  {
    n: 4, target_sec: 360,
    title: L("표면 세정", "Yuza tozalash"),
    body: L(
      "실내 클리너와 실내 타월로 대시보드, 콘솔, 도어, 스티어링 휠을 닦습니다.",
      "Salon tozalagichi va salon sochigʻi bilan panel, konsol, eshik, rulni artib chiqing.",
    ),
    pass: L("끈적임 없음 · 균일한 마감", "Yopishqoqlik yoʻq · bir xil"),
  },
  {
    n: 5, target_sec: 180,
    title: L("내부 유리", "Ichki oynalar"),
    body: L(
      "유리 타월과 유리 클리너로 도어 필러와 앞유리를 닦습니다.",
      "Oyna sochigʻi va tozalagichi bilan eshik ustunlari va old oynani artib chiqing.",
    ),
    pass: L("김서림 자국 없음 · 얼룩 없음", "Dogʻ yoʻq · iz yoʻq"),
  },
  {
    n: 6, target_sec: 180,
    title: L("마감 · 재조립", "Yakun · yigʻish"),
    body: L(
      "컨디셔너로 마감하고 매트를 다시 깔고 최종 확인합니다. 키를 돌려주고 사진을 남깁니다.",
      "Konditsioner bilan yakunlang, gilamchalarni joyiga qoʻying va tekshiring. Kalitni qaytarib, rasmga oling.",
    ),
    pass: L("키 반납 기록 · 후 사진 4장", "Kalit qaytarildi · 4 ta keyin rasm"),
  },
];

export const STEAM_SOP: SopStep[] = [
  {
    n: 1, target_sec: 120,
    title: L("사전 점검", "Oldindan tekshiruv"),
    body: L(
      "차가 식었는지 확인하고 EV 충전구·센서·카메라·창틀 고무를 피합니다. 엔진룸에 스팀을 직접 쏘지 않습니다.",
      "Mashina soviganini tekshiring, EV porti·sensor·kamera·rezina qirralardan chetlaning. Dvigatel boʻlimiga bugʻ toʻgʻridan-toʻgʻri sepmang.",
    ),
    pass: L("EV·센서 보호 확인", "EV·sensor himoyasi tekshirildi"),
    warning: L("EV 충전 케이블 근처 금지", "EV kabeli yonida ishlamang"),
  },
  {
    n: 2, target_sec: 300,
    title: L("스팀 분사", "Bugʻ sepish"),
    body: L(
      "노즐을 트림·유리에서 15–20cm 이상 유지하고 구역별로 충분히 머문 뒤 닦아냅니다.",
      "Nozulni trim·oynadan 15–20cm uzoqda tuting, zonama-zona yetarli ushlab, keyin artib chiqing.",
    ),
    pass: L("오염 제거 · 손상 없음", "Ifloslik ketdi · zarar yoʻq"),
  },
  {
    n: 3, target_sec: 180,
    title: L("닦기 · 살균", "Artish · sterilizatsiya"),
    body: L(
      "스팀 세이프 극세사로 문 잼·송풍구·시트를 닦습니다. 물기 남지 않게 마무리합니다.",
      "Steam-safe mikrofibra bilan eshik oraliqlari·deflektor·oʻrindiqlarni artib chiqing. Namlik qolmasin.",
    ),
    pass: L("건조 완료 · 얼룩 없음", "Quruq · dogʻ yoʻq"),
  },
  {
    n: 4, target_sec: 120,
    title: L("최종 확인 · 사진", "Yakuniy tekshiruv · rasm"),
    body: L(
      "45° 각도로 점검하고 후 사진을 촬영합니다. 장비를 식히고 안전하게 보관합니다.",
      "45° dan tekshirib, keyin rasmga oling. Uskunani sovutib, xavfsiz joyga qoʻying.",
    ),
    pass: L("후 사진 저장 · 장비 정리", "Keyin rasm · uskuna joyida"),
  },
];

export const SAFETY_SOP: SopStep[] = [
  {
    n: 1, target_sec: 30,
    title: L("램프 · 차량 통행", "Rampa · transport"),
    body: L(
      "지하 램프에서는 차량에 항상 주의하세요. 어두운 구간은 밝은 조끼와 조명을 사용합니다.",
      "Yer osti rampasida transportga doim ehtiyot boʻling. Qorongʻi joylarda yorqin jilet va chiroq ishlating.",
    ),
    pass: L("안전거리 확보", "Xavfsiz masofa"),
  },
  {
    n: 2, target_sec: 30,
    title: L("EV 충전기", "EV quvvatlash"),
    body: L(
      "전기차 충전구와 케이블 근처에 물·케미컬을 뿌리지 마세요. 충전 덮개가 닫혀 있는지 확인합니다.",
      "EV quvvatlash porti va kabeli yoniga suv·kimyoviy vosita sepmang. Qopqoq yopiqligini tekshiring.",
    ),
    pass: L("충전기 주변 건조 유지", "Quvvatlash atrofi quruq"),
  },
  {
    n: 3, target_sec: 30,
    title: L("미끄럼 · 젖은 바닥", "Sirpanish · hoʻl pol"),
    body: L(
      "물이 고인 곳에는 미끄럼 표시를 두거나 즉시 닦습니다. 케미컬은 장갑 후 사용합니다.",
      "Suv toʻplangan joyga ogohlantirish qoʻying yoki darhol artib tashlang. Kimyoviy vositalarni qoʻlqop bilan ishlating.",
    ),
    pass: L("미끄럼 위험 없음", "Sirpanish xavfi yoʻq"),
  },
  {
    n: 4, target_sec: 30,
    title: L("허리 · 들기", "Bel · koʻtarish"),
    body: L(
      "무거운 카트는 끌지 말고 밀고, 무릎을 굽혀 들어 올립니다.",
      "Ogʻir aravani tortmang, itaring; tizzani bukib koʻtaring.",
    ),
    pass: L("올바른 자세 유지", "Toʻgʻri holat"),
  },
  {
    n: 5, target_sec: 30,
    title: L("비상 연락", "Favqulodda aloqa"),
    body: L(
      "사고·부상 시 119에 연락하고 팀장님께 즉시 알립니다. 관리사무소 번호를 미리 확인하세요.",
      "Baxtsiz hodisa yoki jarohatda 119 ga qoʻngʻiroq qiling va menejerga darhol xabar bering. Boshqaruv idorasi raqamini oldindan bilib oling.",
    ),
    pass: L("비상 번호 저장", "Favqulodda raqamlar saqlangan"),
  },
];

export const SPEED_LEVERS: SpeedLever[] = [
  { n: 1, saved_min: 2.5, title: L("왕복 없는 동선", "Qaytishsiz marshrut"), body: L("층 순서 → 지그재그 구역 → 기둥 번호 순으로 한 번에 도세요. 한 밤 30–50분을 아낍니다.", "Qavat → zona zigzag → ustun raqami tartibida bir yurishda boring. Bir kechada 30–50 daq tejaladi.") },
  { n: 2, saved_min: 1.5, title: L("차량 기억으로 찾기 제거", "Xotira bilan qidirishni yoʻqotish"), body: L("번호판 4자리 → 모델·색상·마지막 위치가 자동 표시됩니다. 새벽 문자 왕복이 사라집니다.", "Raqam 4 xonasi → model, rang, oxirgi joy avtomatik chiqadi. Tungi xabarlar yoʻqoladi.") },
  { n: 3, saved_min: 1, title: L("구역 단위 묶음 처리", "Zona boʻyicha guruhlash"), body: L("팀장님 층 힌트는 참고만 하고, 앱의 구역 순서를 따릅니다. 걷는 거리가 가장 큰 절약 포인트입니다.", "Menejer qavat maslahati faqat eslatma; ilovaning zona tartibiga amal qiling. Yurish masofasi eng katta tejam.") },
  { n: 4, saved_min: 0.8, title: L("타월 경제", "Sochiq tejamkorligi"), body: L("들어가기 전에 4–6장 미리 접고, 한 면당 한 패널씩 뒤집어 씁니다. 중간에 새 타월을 찾지 않습니다.", "Kirishdan oldin 4–6 sochiqni buklang, har panelga yangi yuza. Oʻrtada yangi sochiq qidirmang.") },
  { n: 5, saved_min: 0.7, title: L("케미컬 순서 최적화", "Kimyoviy vositalar tartibi"), body: L("프리린스 → 케미컬 디웰 중 유리 → 바디 → 하단 → 휠 → 타이어 → 왁스. 디웰 시간은 무료 시간입니다.", "Pre-rinse → kimyoviy kuchayish paytida oyna → korpus → pastki → gʻildirak → shina → mum. Kutish vaqti bepul vaqt.") },
  { n: 6, saved_min: 0.5, title: L("휠은 나중, 타이어 드레싱은 맨 마지막", "Gʻildirak keyin, shina dressinqi eng oxirida"), body: L("바디를 보호하고 드레싱이 튀지 않게 합니다. 빨간 휠 타월은 카트에 따로 둡니다.", "Korpusni himoya qiladi, dressing sachramaydi. Qizil gʻildirak sochigʻi aravada alohida turisin.") },
  { n: 7, saved_min: 0.5, title: L("QA는 마무리 때 60초만", "QA faqat oxirida 60 soniya"), body: L("5cm가 아니라 45° 각도에서 한 바퀴 봅니다. 후 사진이 곧 QA 증빙입니다.", "5cm emas, 45° burchakdan bir aylaning. Keyin rasm QA dalili.") },
  { n: 8, saved_min: 0.4, title: L("특수 태그는 시간 예고", "Maxsus teglar vaqtni oldindan aytadi"), body: L("HUD에 `+4분` 같은 추가 시간이 표시되어 팀장님과 같은 기준을 봅니다.", "HUD da `+4 daq` kabi qoʻshimcha vaqt koʻrinadi — menejer bilan bir xil mezon.") },
  { n: 9, saved_min: 0.4, title: L("속도 피드백", "Tezlik qaytmasi"), body: L("평균과 남은 시간이 보입니다. 차 한 대당 1분을 아끼면 26대에서 26분을 법니다.", "Oʻrtacha va qolgan vaqt koʻrinadi. Har mashinada 1 daq tejalish 26 mashinada 26 daq beradi.") },
  { n: 10, saved_min: 0.3, title: L("재작업 없는 첫 완성", "Qayta ishlamasdan birinchi marta toʻgʻri"), body: L("전 사진·기스 표시·태그별 SOP로 48시간 A/S를 예방합니다. 재세차는 10분을 잡아먹습니다.", "Oldin rasm·chizilish belgisi·teg SOP 48 soatlik A/S oldini oladi. Qayta yuvish 10 daqni yeydi.") },
  { n: 11, saved_min: 0, title: L("안전이 먼저", "Xavfsizlik birinchi"), body: L("램프 차량, 젖은 바닥, EV 케이블, 허리 — 안전을 이기는 속도는 없습니다.", "Rampa transporti, hoʻl pol, EV kabeli, bel — xavfsizlikdan ustun tezlik yoʻq.") },
];

export const PHRASES: Phrase[] = [
  { id: "p1", category: "manager", ko: "기둥 F69 4483 차량 못 찾았어요. 위치 알려주세요.", roman: "Gidung F69 4483 charyang mot chajat-sseoyo. Wichi allyeo-juseyo.", uz: "F69 ustunda 4483 mashinani topmadim. Joyini ayting." },
  { id: "p2", category: "manager", ko: "이 차 키가 없어요.", roman: "I cha ki-ga eopseoyo.", uz: "Bu mashinaning kaliti yoʻq." },
  { id: "p3", category: "manager", ko: "오염이 심해서 세차가 어려워요. 사진 보냈습니다.", roman: "Oyeom-i simhaeseo secha-ga eoryeowo-yo. Sajin bonaet-seumnida.", uz: "Juda iflos, yuvish qiyin. Rasm yubordim." },
  { id: "p4", category: "manager", ko: "기스 발견했습니다. 사진 찍었습니다.", roman: "Giseu balgyeon-haet-seumnida. Sajin jjigeot-seumnida.", uz: "Chizilganini topdim. Rasm oldim." },
  { id: "p5", category: "manager", ko: "공간이 좁아서 문을 열기 어려워요.", roman: "Gonggan-i jopaseo mun-eul yeolgi eoryeowo-yo.", uz: "Joy tor, eshikni ochish qiyin." },
  { id: "p6", category: "customer", ko: "세차 시작하겠습니다.", roman: "Secha sijak-haet-seumnida.", uz: "Yuvishni boshlaymiz." },
  { id: "p7", category: "customer", ko: "세차 완료했습니다. 감사합니다.", roman: "Secha wallyo-haet-seumnida. Gamsahamnida.", uz: "Yuvib boʻldim. Rahmat." },
  { id: "p8", category: "customer", ko: "차를 조금 이동해 주시면 세차가 가능합니다.", roman: "Cha-reul jogeum idong-hae jusimyeon secha-ga ganeung-hamnida.", uz: "Mashinani biroz suring, iltimos." },
  { id: "p9", category: "customer", ko: "차 키를 주세요.", roman: "Cha ki-reul juseyo.", uz: "Kalitni bering, iltimos." },
  { id: "p10", category: "safety", ko: "위험! 물 가까이에 전기차 충전기가 있어요.", roman: "Wiheom! Mul gakka-i-e jeongicha chungjeongi it-seoyo.", uz: "Xavf! EV quvvatlash moslamasi suv yonida." },
  { id: "p11", category: "safety", ko: "바닥이 미끄럽습니다. 조심하세요.", roman: "Badag-i mikkeureop-seumnida. Josim-haseyo.", uz: "Pol silliq. Ehtiyot boʻling." },
  { id: "p12", category: "courtesy", ko: "안녕하세요. 세차 담당입니다.", roman: "Annyeong-haseyo. Secha damdang-imnida.", uz: "Assalomu alaykum. Yuvish xodimiman." },
  { id: "p13", category: "courtesy", ko: "죄송합니다, 잠시만 기다려 주세요.", roman: "Joesong-hamnida, jamsiman gidaryeo juseyo.", uz: "Kechirasiz, biroz kuting." },
  { id: "p14", category: "manager", ko: "팀장님, 오늘 몇 시에 마감인가요?", roman: "Timjang-nim, oneul myeot si-e magam-in-gayo?", uz: "Menejer, bugun soat nechada tugaymiz?" },
  { id: "p15", category: "manager", ko: "오늘 세차 완료했습니다. 감사합니다.", roman: "Oneul secha wallyo-haet-seumnida. Gamsahamnida.", uz: "Bugungi yuvish tugadi. Rahmat." },
];


export interface ResidentNoticeTemplate {
  key: 'done' | 'scratch' | 'rework' | 'move' | 'cantwork';
  titleKey: string;
  build: (v: { plate: string; floor: string; pillar: string; building: string; date: string }) => string;
  buildUz: (v: { plate: string; floor: string; pillar: string; building: string; date: string }) => string;
}

const won = (y: number, m: number, d: number) => `${y}년 ${m}월 ${d}일`;

export const RESIDENT_NOTICES: ResidentNoticeTemplate[] = [
  {
    key: "done",
    titleKey: "notice.done_title",
    build: (v) => '['+v.building+'] 안녕하세요. 입주민 차량 '+v.plate+' ('+v.floor+' '+v.pillar+') 출장 세차가 완료되었습니다.\n\n• 작업 일시: '+v.date+'\n• 세차 방식: 워터리스 외부 세차\n• 사진 증빙: 앱에서 확인 가능\n\n차량 상태를 꼼꼼히 확인하였습니다. 불편한 점이 있으시면 48시간 이내에 말씀해 주세요. 감사합니다.',
    buildUz: (v) => '['+v.building+'] Assalomu alaykum. '+v.floor+' '+v.pillar+' da joylashgan '+v.plate+' raqamli rezident mashinasi tashqi yuvishdan o‘tdi va ish yakunlandi.\n\n• Ish vaqti: '+v.date+'\n• Yuvish turi: Waterless tashqi yuvish\n• Rasm dalillari: ilovada mavjud\n\nMashina holati sinchiklab tekshirildi. Muammo bo‘lsa, 48 soat ichida xabar bering. Rahmat.',
  },
  {
    key: "scratch",
    titleKey: "notice.scratch_title",
    build: (v) => '['+v.building+'] 안녕하세요. '+v.floor+' '+v.pillar+' '+v.plate+' 차량 세차 전 상태 확인 안내드립니다.\n\n• 확인 일시: '+v.date+'\n• 발견 내용: 기존 기스(스크래치) 흔적이 확인되어 사진으로 기록하였습니다.\n• 작업: 기스 부위를 피해 조심스럽게 세차를 진행하였습니다.\n\n사진 자료는 앱에 보관되어 있으며, 문의 주시면 바로 안내드리겠습니다. 감사합니다.',
    buildUz: (v) => '['+v.building+'] Assalomu alaykum. '+v.floor+' '+v.pillar+' dagi '+v.plate+' raqamli mashina yuvishdan oldingi holati bo‘yicha xabar.\n\n• Tekshiruv vaqti: '+v.date+'\n• Aniqlangan holat: avvaldan mavjud tirnalish izlari borligi aniqlandi va rasmga olindi.\n• Ish: tirnalgan joylarga ehtiyot bo‘lib, ehtiyotkorlik bilan yuvildi.\n\nRasmlar ilovada saqlanadi. Savollar bo‘lsa, darhol javob beramiz. Rahmat.',
  },
  {
    key: "rework",
    titleKey: "notice.rework_title",
    build: (v) => '['+v.building+'] 안녕하세요. '+v.floor+' '+v.pillar+' '+v.plate+' 차량 재세차 안내드립니다.\n\n세차 후 점검에서 미흡한 부분이 확인되어, 48시간 이내에 무료로 재세차를 진행해 드립니다.\n\n• 요청 방법: 이 메시지에 답장으로 희망 시간을 알려주세요.\n• 작업 일시: '+v.date+' 기준\n\n불편을 드려 죄송합니다. 감사합니다.',
    buildUz: (v) => '['+v.building+'] Assalomu alaykum. '+v.floor+' '+v.pillar+' dagi '+v.plate+' raqamli mashinani qayta yuvish bo‘yicha xabar.\n\nYuvishdan keyingi tekshiruvda kamchilik aniqlandi — 48 soat ichida bepul qayta yuvib beramiz.\n\n• So‘rov usuli: shu xabarga javob yozib, qulay vaqtni bildiring.\n• Ish sanasi: '+v.date+' holatiga ko‘ra\n\nNoqulaylik uchun uzr so‘raymiz. Rahmat.',
  },
  {
    key: "move",
    titleKey: "notice.move_title",
    build: (v) => '['+v.building+'] 안녕하세요. '+v.floor+' '+v.pillar+' '+v.plate+' 차량 세차를 위해 안내드립니다.\n\n주변 공간이 협소하여 세차가 어렵습니다. 차량을 조금만 이동해 주시면 바로 세차를 진행하겠습니다.\n\n• 위치: '+v.floor+' '+v.pillar+'\n• 기준 일시: '+v.date+'\n\n이동 후 답장 주시면 감사하겠습니다.',
    buildUz: (v) => '['+v.building+'] Assalomu alaykum. '+v.floor+' '+v.pillar+' dagi '+v.plate+' raqamli mashinani yuvish uchun xabar.\n\nAtrofdagi joy tor, yuvish qiyin. Mashinani biroz surib bersangiz, darhol yuvishni boshlaymiz.\n\n• Joyi: '+v.floor+' '+v.pillar+'\n• Sana: '+v.date+'\n\nSurib bo‘lgach javob yozsangiz, rahmat.',
  },
  {
    key: "cantwork",
    titleKey: "notice.cantwork_title",
    build: (v) => '['+v.building+'] 안녕하세요. '+v.floor+' '+v.pillar+' '+v.plate+' 차량 세차 작업 안내드립니다.\n\n차량 오염이 심하거나 작업 공간이 협소하여 이번 세차를 진행하지 못했습니다. 사진을 첨부하여 기록하였습니다.\n\n• 기준 일시: '+v.date+'\n• 다음 방문 시 재진행 또는 별도 안내드리겠습니다.\n\n문의 사항이 있으시면 답장해 주세요. 감사합니다.',
    buildUz: (v) => '['+v.building+'] Assalomu alaykum. '+v.floor+' '+v.pillar+' dagi '+v.plate+' raqamli mashina yuvish ishi bo‘yicha xabar.\n\nMashina juda iflos yoki joy tor bo‘lgani uchun bu safar yuvilmadi. Rasmga olinib qayd etildi.\n\n• Sana: '+v.date+'\n• Keyingi tashrifda qayta yuvamiz yoki alohida xabar beramiz.\n\nSavollar bo‘lsa javob yozing. Rahmat.',
  },
];

export function noticeDateNow(): string {
  const d = new Date();
  return won(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
