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
  en: string;
  ru: string;
}

const L = (ko: string, uz: string, en: string, ru: string): Record<Lang, string> => ({ ko, uz, en, ru });

export const EXTERIOR_SOP: SopStep[] = [
  {
    n: 0, target_sec: 80,
    title: L('준비 · 위치', 'Tayyorgarlik · joy', 'Prep · position', 'Подготовка · место'),
    body: L(
      '세차 카트를 차 옆에 안전하게 세우고 비상등·조명을 확인하세요. 세차 전 360° 사진과 주의 태그(기스주의 등)를 먼저 확인합니다.',
      'Aravani mashina yoniga xavfsiz qoʻying, chiroqni tekshiring. Avval 360° rasm va ogohlantirish teglarini koʻring.',
      'Park the cart safely beside the car, check hazards and light. Take the 360° before photo and read warning tags first.',
      'Поставьте тележку безопасно рядом с авто, проверьте свет. Сначала фото 360° до мойки и теги-предупреждения.'),
    pass: L('전 사진 저장 · 기스 위치 확인', 'Oldin rasm saqlandi · chizilish joyi aniq', 'Before photo saved · damage pinned', 'Фото «до» сохранено · царапины отмечены'),
  },
  {
    n: 1, target_sec: 20,
    title: L('도구 세팅', 'Asboblarni tayyorlash', 'Tool setup', 'Набор инструментов'),
    body: L(
      '타월을 구역별로 정렬하세요(바디·유리·하단·휠·실내). 케미컬은 손이 닿는 곳에 세워 둡니다.',
      'Sochiqlarni zona boʻyicha ajrating (korpus·oyna·pastki·gʻildirak·salon). Kimyoviy vositalar qoʻl ostida boʻlsin.',
      'Sort towels by zone (body, glass, lower, wheel, interior). Keep chemicals upright within reach.',
      'Разложите полотенца по зонам (кузов, стекло, низ, колёса, салон). Химия стоит под рукой.'),
    pass: L('올바른 타월 세트를 들고 있음', 'Toʻgʻri sochiq toʻplami qoʻlda', 'Correct towel set in hand', 'Нужный набор полотенец в руках'),
  },
  {
    n: 2, target_sec: 90,
    title: L('상부 프리린스', 'Yuqori qismga pre-rinse', 'Upper pre-rinse', 'Предварительный смачивающий состав'),
    body: L(
      '루프 → 후드 → 유리 → 상부 패널 순서로 압축공기/워터리스 프리린스를 뿌립니다. 물은 200–300cc 이하로.',
      'Tom → kapot → oyna → yuqori panellar tartibida siqilgan havo/waterless pre-rinse seping. Suv 200–300cc dan oshmasin.',
      'Spray compressed-air/waterless pre-rinse on roof → hood → glass → upper panels. Keep water under 200–300 cc.',
      'Нанесите состав по порядку: крыша → капот → стёкла → верхние панели. Воды не более 200–300 мл.'),
    pass: L('표면이 약하게 젖어 있음 (흐르지 않음)', 'Yuza yengil nam, oqib ketmaydi', 'Surface lightly wet, not dripping', 'Поверхность слегка влажная, без потёков'),
  },
  {
    n: 3, target_sec: 330,
    title: L('도장면 클리닝', 'Korpusni tozalash', 'Paint cleaning', 'Очистка кузова'),
    body: L(
      '접은 극세사로 한 면당 한 패널만, 직선으로 위→아래. 패널마다 뒤집어 새 면을 쓰고 원을 그리지 않습니다.',
      'Buklangan mikrofibra bilan har panelga alohida yuza, toʻgʻri chiziqda yuqoridan pastga. Har paneldan keyin buklang, aylana harakat qilmang.',
      'Folded microfiber: one face per panel, straight top-to-bottom passes. Flip after each panel — never circles.',
      'Сложенная микрофибра: одна сторона на панель, прямые движения сверху вниз. Переворачивайте после панели, без кругов.'),
    pass: L('줄무늬 없음 · 건식 문지름 없음', 'Iz qolmadi · quruq ishqalash yoʻq', 'No streaks, no dry rubbing', 'Без разводов и сухого трения'),
  },
  {
    n: 4, target_sec: 90,
    title: L('유리 외부', 'Tashqi oynalar', 'Exterior glass', 'Наружные стёкла'),
    body: L(
      '전용 유리 케미컬 + 유리 타월. `전체유리`/`유리막` 태그가 있으면 물때 제거와 발수 코팅을 추가합니다.',
      'Maxsus oyna kimyosi + oyna sochiq. `Barcha oynalar`/qoplama tegi boʻlsa, suv dogʻlari va gidrofob qoplama qoʻshiladi.',
      'Dedicated glass chemical + glass towel. If tagged `all_glass` / `glass_coating`, add water-spot removal and sealant.',
      'Специальное средство и полотенце для стекла. С тегом `всё стекло` добавьте удаление пятен и антидождь.'),
    pass: L('45°에서 줄무늬 없음 · 코팅 버프 완료', '45° dan iz yoʻq · qoplama bufflangan', 'Streak-free from 45° · sealant buffed', 'Без разводов под 45° · покрытие отполировано'),
  },
  {
    n: 5, target_sec: 80,
    title: L('하단 · 실리', 'Pastki qism · polo', 'Lower body · sills', 'Низ кузова · пороги'),
    body: L(
      '별도 하단 타월로 실리, 범퍼 립, 휠 아치 가장자리를 닦습니다. 바디 타월과 절대 섞지 마세요.',
      'Alohida pastki sochiq bilan polo, bamper labi, gʻildirak arkalari tozalanadi. Korpus sochigʻi bilan aralashtirmang.',
      'Separate lower towel for sills, bumper lip and wheel-arch edges. Never mix with the body towel.',
      'Отдельным полотенцем для низа: пороги, кромка бампера, арки. Не смешивайте с полотенцем кузова.'),
    pass: L('하단 립 깨끗 · 바디 타월 오염 없음', 'Pastki lab toza · korpus sochigʻi toza', 'Lower lip clean, body towel stays clean', 'Низ чист, полотенце кузова чистое'),
  },
  {
    n: 6, target_sec: 120,
    title: L('휠', 'Gʻildiraklar', 'Wheels', 'Колёса'),
    body: L(
      '휠 클리너를 뿌리고 잠시 둔 뒤 휠 타월로 한쪽씩 닦습니다. 패널에 튀지 않게 하세요.',
      'Gʻildirak tozalagichini seping, biroz kuting, keyin gʻildirak sochigʻi bilan bittadan artib chiqing. Panelga sachratmang.',
      'Spray wheel cleaner, let it dwell, then wipe one wheel at a time with the wheel towel. Avoid splashing panels.',
      'Нанесите очиститель, дайте выдержку и протрите по одному колесу. Не брызгайте на кузов.'),
    pass: L('브레이크 분진 제거 · 페이스 깨끗', 'Tormoz changi yoʻq · disk toza', 'Brake dust removed · face clean', 'Тормозная пыль удалена · диск чист'),
    warning: L('바디 타월을 휠에 쓰지 마세요', 'Korpus sochigʻini gʻildirakka ishlatmang', 'Never use a body towel on wheels', 'Не используйте полотенце кузова на колёсах'),
  },
  {
    n: 7, target_sec: 45,
    title: L('타이어', 'Shinalar', 'Tyres', 'Шины'),
    body: L(
      '타이어 드레싱을 스펀지로 얇게 바르고 남는 액은 닦아냅니다(튀는 것 방지).',
      'Shina dressingini gubka bilan yupqa surting, ortigʻini artib tashlang (sachramasin).',
      'Apply tyre dressing thinly with a sponge and wipe excess to avoid sling.',
      'Нанесите состав для шин губкой тонким слоем, излишки сотрите.'),
    pass: L('균일한 새틴 광택 · 얼룩 없음', 'Bir xil satin yaltiroq · dogʻ yoʻq', 'Even satin finish, no blotches', 'Ровный сатиновый блеск, без пятен'),
  },
  {
    n: 8, target_sec: 120,
    title: L('왁스 · 코팅', 'Mum · qoplama', 'Wax · coating', 'Воск · покрытие'),
    body: L(
      '패널별로 얇게 바르고 깨끗한 극세사로 버프합니다. `Wax` 태그가 있으면 시간을 더 주세요.',
      'Panelma-panel yupqa surting va toza mikrofibra bilan bufflang. `Mum` tegi boʻlsa koʻproq vaqt ajrating.',
      'Apply thin panel by panel and buff with a clean plush towel. Add time when tagged `wax`.',
      'Наносите тонко по панелям и полируйте чистым полотенцем. С тегом `воск` добавьте время.'),
    pass: L('균일한 광택 · 헤이즈 없음', 'Bir xil yaltiroq · xiralik yoʻq', 'Uniform gloss, no haze', 'Ровный блеск, без мутности'),
  },
  {
    n: 9, target_sec: 60,
    title: L('최종 점검', 'Yakuniy tekshiruv', 'Final check', 'Финальная проверка'),
    body: L(
      '45° 각도로 한 바퀴 돌며 미러·핸들·연료캡·도어 잼을 확인합니다. 주변 정리 후 후 사진 촬영 → 완료.',
      '45° burchakdan aylanib, oyna·tutqich·yonilgʻi qopqogʻi·eshik oraliqlarini tekshiring. Atrofni tozalab, keyin rasm → bajarildi.',
      'Walk around at 45°: mirrors, handles, fuel cap, door jambs. Tidy up, take after photos → Done.',
      'Обойдите под углом 45°: зеркала, ручки, лючок, проёмы дверей. Уберите за собой, фото «после» → готово.'),
    pass: L('후 사진 4장 · 도구 정리 · 주변 깨끗', '4 ta keyin rasm · asboblar joyida · atrof toza', '4 after photos · tools returned · area clean', '4 фото «после» · инструменты убраны · чисто'),
  },
];

export const INTERIOR_SOP: SopStep[] = [
  {
    n: 1, target_sec: 60,
    title: L('키 전달 · 귀중품 확인', 'Kalit · qimmatbaho buyumlar', 'Key handover · valuables', 'Ключ · ценности'),
    body: L(
      '키 전달 시간을 기록하고 현금·귀중품을 확인합니다. 창문을 살짝 내리고 매트를 꺼냅니다.',
      'Kalit topshirilgan vaqtni yozing, pul va qimmatbaho narsalarni tekshiring. Oynani biroz ochib, gilamchalarni oling.',
      'Log the key handover time, note cash and valuables. Crack windows open and take mats out.',
      'Зафиксируйте время передачи ключа, отметьте ценности. Приоткройте окна и выньте коврики.'),
    pass: L('키 사진 · 시간 기록', 'Kalit rasmi · vaqt yozildi', 'Key photo · time logged', 'Фото ключа · время записано'),
  },
  {
    n: 2, target_sec: 240,
    title: L('건식 먼지 제거', 'Quruq chang tozalash', 'Dry dust removal', 'Сухая уборка пыли'),
    body: L(
      '브러시와 공기로 송풍구·컵홀더·버튼·시트 틈을 먼저 털어냅니다. 시트는 마른 브러시로.',
      'Choʻtka va havo bilan deflektor·kruжка uslagich·tugmalar·oʻrindiq oraliqlarini tozalang. Oʻrindiqlarni quruq choʻtka bilan.',
      'Brush and blow vents, cup holders, buttons and seat seams dry first. Seats with a dry brush.',
      'Щёткой и воздухом продуйте дефлекторы, подстаканники, кнопки и швы сидений. Сиденья — сухой щёткой.'),
    pass: L('틈새 먼지 없음', 'Boʻshliqlarda chang yoʻq', 'No dust in seams', 'Пыли в щелях нет'),
  },
  {
    n: 3, target_sec: 480,
    title: L('진공', 'Changyutgich', 'Vacuum', 'Пылесос'),
    body: L(
      '시트, 바닥, 매트, 트렁크를 진공 청소합니다. 좁은 틈은 crevice 노즐로.',
      'Oʻrindiq, pol, gilamcha, bagajni changyutgich bilan tozalang. Tor joylarga crevice nozul.',
      'Vacuum seats, floor, mats and trunk. Use the crevice nozzle for tight gaps.',
      'Пропылесосьте сиденья, пол, коврики, багажник. Для щелей — узкая насадка.'),
    pass: L('모래·먼지 없음 · 매트 깨끗', 'Qum·chang yoʻq · gilamcha toza', 'No sand or dust · mats clean', 'Песка и пыли нет · коврики чистые'),
  },
  {
    n: 4, target_sec: 360,
    title: L('표면 세정', 'Yuza tozalash', 'Surface cleaning', 'Очистка поверхностей'),
    body: L(
      '실내 클리너와 실내 타월로 대시보드, 콘솔, 도어, 스티어링 휠을 닦습니다.',
      'Salon tozalagichi va salon sochigʻi bilan panel, konsol, eshik, rulni artib chiqing.',
      'Wipe dash, console, doors and steering wheel with interior cleaner and interior towel.',
      'Протрите панель, консоль, двери и руль средством и полотенцем для салона.'),
    pass: L('끈적임 없음 · 균일한 마감', 'Yopishqoqlik yoʻq · bir xil', 'No stickiness · even finish', 'Без липкости · ровная поверхность'),
  },
  {
    n: 5, target_sec: 180,
    title: L('내부 유리', 'Ichki oynalar', 'Interior glass', 'Стёкла изнутри'),
    body: L(
      '유리 타월과 유리 클리너로 도어 필러와 앞유리를 닦습니다.',
      'Oyna sochigʻi va tozalagichi bilan eshik ustunlari va old oynani artib chiqing.',
      'Clean door pillars and windshield with glass towel and cleaner.',
      'Протрите стойки дверей и лобовое стекло полотенцем и средством для стёкол.'),
    pass: L('김서림 자국 없음 · 얼룩 없음', 'Dogʻ yoʻq · iz yoʻq', 'No smudges or streaks', 'Без разводов и пятен'),
  },
  {
    n: 6, target_sec: 180,
    title: L('마감 · 재조립', 'Yakun · yigʻish', 'Finishing · reassembly', 'Финиш · сборка'),
    body: L(
      '컨디셔너로 마감하고 매트를 다시 깔고 최종 확인합니다. 키를 돌려주고 사진을 남깁니다.',
      'Konditsioner bilan yakunlang, gilamchalarni joyiga qoʻying va tekshiring. Kalitni qaytarib, rasmga oling.',
      'Finish with conditioner, put mats back, do final QA. Return the key and take a photo.',
      'Завершите кондиционером, верните коврики, проверьте. Отдайте ключ и сделайте фото.'),
    pass: L('키 반납 기록 · 후 사진 4장', 'Kalit qaytarildi · 4 ta keyin rasm', 'Key return logged · 4 after photos', 'Ключ возвращён · 4 фото «после»'),
  },
];

export const STEAM_SOP: SopStep[] = [
  {
    n: 1, target_sec: 120,
    title: L('사전 점검', 'Oldindan tekshiruv', 'Pre-check', 'Проверка перед работой'),
    body: L(
      '차가 식었는지 확인하고 EV 충전구·센서·카메라·창틀 고무를 피합니다. 엔진룸에 스팀을 직접 쏘지 않습니다.',
      'Mashina soviganini tekshiring, EV porti·sensor·kamera·rezina qirralardan chetlaning. Dvigatel boʻlimiga bugʻ toʻgʻridan-toʻgʻri sepmang.',
      'Check the car is cool; avoid EV ports, sensors, cameras and window seals. Never steam directly into the engine bay.',
      'Убедитесь, что авто остыло; избегайте портов EV, датчиков, камер и уплотнителей. Не направляйте пар в моторный отсек.'),
    pass: L('EV·센서 보호 확인', 'EV·sensor himoyasi tekshirildi', 'EV & sensor protection checked', 'Защита EV и датчиков проверена'),
    warning: L('EV 충전 케이블 근처 금지', 'EV kabeli yonida ishlamang', 'Never near EV charging cables', 'Не работайте у кабелей зарядки EV'),
  },
  {
    n: 2, target_sec: 300,
    title: L('스팀 분사', 'Bugʻ sepish', 'Steam application', 'Подача пара'),
    body: L(
      '노즐을 트림·유리에서 15–20cm 이상 유지하고 구역별로 충분히 머문 뒤 닦아냅니다.',
      'Nozulni trim·oynadan 15–20cm uzoqda tuting, zonama-zona yetarli ushlab, keyin artib chiqing.',
      'Keep the nozzle 15–20 cm from trim and glass; dwell per zone, then wipe.',
      'Держите сопло в 15–20 см от пластика и стекла; выдержите и протрите.'),
    pass: L('오염 제거 · 손상 없음', 'Ifloslik ketdi · zarar yoʻq', 'Contamination lifted · no damage', 'Загрязнение снято · повреждений нет'),
  },
  {
    n: 3, target_sec: 180,
    title: L('닦기 · 살균', 'Artish · sterilizatsiya', 'Wipe · sanitise', 'Протирка · санитарная обработка'),
    body: L(
      '스팀 세이프 극세사로 문 잼·송풍구·시트를 닦습니다. 물기 남지 않게 마무리합니다.',
      'Steam-safe mikrofibra bilan eshik oraliqlari·deflektor·oʻrindiqlarni artib chiqing. Namlik qolmasin.',
      'Wipe door jambs, vents and seats with a steam-safe microfiber. Leave no moisture.',
      'Протрите проёмы, дефлекторы и сиденья микрофиброй. Не оставляйте влагу.'),
    pass: L('건조 완료 · 얼룩 없음', 'Quruq · dogʻ yoʻq', 'Dry · no blotches', 'Сухо · без пятен'),
  },
  {
    n: 4, target_sec: 120,
    title: L('최종 확인 · 사진', 'Yakuniy tekshiruv · rasm', 'Final QA · photos', 'Финальная проверка · фото'),
    body: L(
      '45° 각도로 점검하고 후 사진을 촬영합니다. 장비를 식히고 안전하게 보관합니다.',
      '45° dan tekshirib, keyin rasmga oling. Uskunani sovutib, xavfsiz joyga qoʻying.',
      'Inspect at 45° and take after photos. Let equipment cool and store safely.',
      'Осмотрите под 45° и сделайте фото. Дайте оборудованию остыть и уберите.'),
    pass: L('후 사진 저장 · 장비 정리', 'Keyin rasm · uskuna joyida', 'After photos saved · kit stored', 'Фото «после» · оборудование убрано'),
  },
];

export const SAFETY_SOP: SopStep[] = [
  {
    n: 1, target_sec: 30,
    title: L('램프 · 차량 통행', 'Rampa · transport', 'Ramp & traffic', 'Рампа и движение'),
    body: L('지하 램프에서는 차량에 항상 주의하세요. 어두운 구간은 밝은 조끼와 조명을 사용합니다.', 'Yer osti rampasida transportga doim ehtiyot boʻling. Qorongʻi joylarda yorqin jilet va chiroq ishlating.', 'Always watch for moving cars on garage ramps. Use a bright vest and light in dark areas.', 'Следите за машинами на рампах. В тёмных зонах — яркий жилет и фонарь.'),
    pass: L('안전거리 확보', 'Xavfsiz masofa', 'Safe distance kept', 'Безопасная дистанция'),
  },
  {
    n: 2, target_sec: 30,
    title: L('EV 충전기', 'EV quvvatlash', 'EV chargers', 'Зарядки EV'),
    body: L('전기차 충전구와 케이블 근처에 물·케미컬을 뿌리지 마세요. 충전 덮개가 닫혀 있는지 확인합니다.', 'EV quvvatlash porti va kabeli yoniga suv·kimyoviy vosita sepmang. Qopqoq yopiqligini tekshiring.', 'Never spray water or chemicals near EV charge ports or cables. Check the flap is closed.', 'Не распыляйте воду и химию у портов и кабелей EV. Проверьте, что лючок закрыт.'),
    pass: L('충전기 주변 건조 유지', 'Quvvatlash atrofi quruq', 'Charger area kept dry', 'Зона зарядки сухая'),
  },
  {
    n: 3, target_sec: 30,
    title: L('미끄럼 · 젖은 바닥', 'Sirpanish · hoʻl pol', 'Slip & wet floor', 'Скользкий пол'),
    body: L('물이 고인 곳에는 미끄럼 표시를 두거나 즉시 닦습니다. 케미컬은 장갑 후 사용합니다.', 'Suv toʻplangan joyga ogohlantirish qoʻying yoki darhol artib tashlang. Kimyoviy vositalarni qoʻlqop bilan ishlating.', 'Mark or wipe any puddle immediately. Wear gloves with chemicals.', 'Обозначьте или сразу вытрите лужи. Химию используйте в перчатках.',),
    pass: L('미끄럼 위험 없음', 'Sirpanish xavfi yoʻq', 'No slip hazard', 'Нет риска поскользнуться'),
  },
  {
    n: 4, target_sec: 30,
    title: L('허리 · 들기', 'Bel · koʻtarish', 'Back & lifting', 'Спина и подъём'),
    body: L('무거운 카트는 끌지 말고 밀고, 무릎을 굽혀 들어 올립니다.', 'Ogʻir aravani tortmang, itaring; tizzani bukib koʻtaring.', 'Push heavy carts instead of pulling; lift with bent knees.', 'Толкайте тяжёлую тележку, не тяните; поднимайте, сгибая колени.'),
    pass: L('올바른 자세 유지', 'Toʻgʻri holat', 'Proper posture kept', 'Правильная осанка'),
  },
  {
    n: 5, target_sec: 30,
    title: L('비상 연락', 'Favqulodda aloqa', 'Emergency contact', 'Экстренная связь'),
    body: L('사고·부상 시 119에 연락하고 팀장님께 즉시 알립니다. 관리사무소 번호를 미리 확인하세요.', 'Baxtsiz hodisa yoki jarohatda 119 ga qoʻngʻiroq qiling va menejerga darhol xabar bering. Boshqaruv idorasi raqamini oldindan bilib oling.', 'Call 119 for any accident or injury and tell your manager immediately. Know the management office number.', 'При травме звоните 119 и сразу сообщите менеджеру. Заранее узнайте номер управляющей компании.'),
    pass: L('비상 번호 저장', 'Favqulodda raqamlar saqlangan', 'Emergency numbers saved', 'Экстренные номера сохранены'),
  },
];

export const SPEED_LEVERS: SpeedLever[] = [
  { n: 1, saved_min: 2.5, title: L('왕복 없는 동선', 'Qaytishsiz marshrut', 'Zero-backtrack route', 'Маршрут без возвратов'), body: L('층 순서 → 지그재그 구역 → 기둥 번호 순으로 한 번에 도세요. 한 밤 30–50분을 아낍니다.', 'Qavat → zona zigzag → ustun raqami tartibida bir yurishda boring. Bir kechada 30–50 daq tejaladi.', 'Floor order → serpentine zones → pillar numbers in one sweep. Saves 30–50 min a night.', 'Порядок этажей → змейкой по зонам → по номерам колонн за один проход. Экономит 30–50 мин за ночь.') },
  { n: 2, saved_min: 1.5, title: L('차량 기억으로 찾기 제거', 'Xotira bilan qidirishni yoʻqotish', 'Car Memory kills the search loop', 'Память авто убирает поиск'), body: L('번호판 4자리 → 모델·색상·마지막 위치가 자동 표시됩니다. 새벽 문자 왕복이 사라집니다.', 'Raqam 4 xonasi → model, rang, oxirgi joy avtomatik chiqadi. Tungi xabarlar yoʻqoladi.', 'Plate digits → model, colour and last location auto-fill. No more 2 AM texts.', 'Цифры номера → модель, цвет и место подставляются сами. Больше никаких ночных сообщений.') },
  { n: 3, saved_min: 1.0, title: L('구역 단위 묶음 처리', 'Zona boʻyicha guruhlash', 'Batch by zone, not list order', 'Группировка по зонам'), body: L('팀장님 층 힌트는 참고만 하고, 앱의 구역 순서를 따릅니다. 걷는 거리가 가장 큰 절약 포인트입니다.', 'Menejer qavat maslahati faqat eslatma; ilovaning zona tartibiga amal qiling. Yurish masofasi eng katta tejam.', 'Treat floor hints as advisory; follow the app’s zone order. Walking distance is the biggest saving.', 'Подсказки об этажах — совет; следуйте порядку зон в приложении. Ходьба — главная экономия.') },
  { n: 4, saved_min: 0.8, title: L('타월 경제', 'Sochiq tejamkorligi', 'Towel economy', 'Экономия полотенец'), body: L('들어가기 전에 4–6장 미리 접고, 한 면당 한 패널씩 뒤집어 씁니다. 중간에 새 타월을 찾지 않습니다.', 'Kirishdan oldin 4–6 sochiqni buklang, har panelga yangi yuza. Oʻrtada yangi sochiq qidirmang.', 'Pre-fold 4–6 towels; one face per panel, flip. Never hunt for a clean side mid-car.', 'Заранее сложите 4–6 полотенец; одна сторона на панель. Не ищите чистое полотенце посреди авто.') },
  { n: 5, saved_min: 0.7, title: L('케미컬 순서 최적화', 'Kimyoviy vositalar tartibi', 'Chemical order of operations', 'Порядок химии'), body: L('프리린스 → 케미컬 디웰 중 유리 → 바디 → 하단 → 휠 → 타이어 → 왁스. 디웰 시간은 무료 시간입니다.', 'Pre-rinse → kimyoviy kuchayish paytida oyna → korpus → pastki → gʻildirak → shina → mum. Kutish vaqti bepul vaqt.', 'Pre-rinse → glass while chemical dwells → body → lower → wheels → tyres → wax. Dwell time is free time.', 'Состав → стекло во время выдержки → кузов → низ → колёса → шины → воск. Выдержка — бесплатное время.') },
  { n: 6, saved_min: 0.5, title: L('휠은 나중, 타이어 드레싱은 맨 마지막', 'Gʻildirak keyin, shina dressinqi eng oxirida', 'Wheels late, tyre dressing last', 'Колёса позже, шины в самом конце'), body: L('바디를 보호하고 드레싱이 튀지 않게 합니다. 빨간 휠 타월은 카트에 따로 둡니다.', 'Korpusni himoya qiladi, dressing sachramaydi. Qizil gʻildirak sochigʻi aravada alohida turisin.', 'Protects the paint and prevents sling. Keep the red wheel towel on the cart.', 'Защищает кузов и исключает брызги. Красное полотенце для колёс — на тележке.') },
  { n: 7, saved_min: 0.5, title: L('QA는 마무리 때 60초만', 'QA faqat oxirida 60 soniya', 'Two-pass QA for 60s at the end', 'Проверка 60 секунд в конце'), body: L('5cm가 아니라 45° 각도에서 한 바퀴 봅니다. 후 사진이 곧 QA 증빙입니다.', '5cm emas, 45° burchakdan bir aylaning. Keyin rasm QA dalili.', 'Check from 45°, not 5 cm. The after photo is your QA proof.', 'Смотрите под 45°, а не с 5 см. Фото «после» — ваше доказательство.') },
  { n: 8, saved_min: 0.4, title: L('특수 태그는 시간 예고', 'Maxsus teglar vaqtni oldindan aytadi', 'Special tags announce the time', 'Особые теги предупреждают о времени'), body: L('HUD에 `+4분` 같은 추가 시간이 표시되어 팀장님과 같은 기준을 봅니다.', 'HUD da `+4 daq` kabi qoʻshimcha vaqt koʻrinadi — menejer bilan bir xil mezon.', 'HUD shows the extra time (`+4 min`) so you and the manager share one yardstick.', 'HUD показывает добавку (`+4 мин`) — у вас с менеджером одна мерка.') },
  { n: 9, saved_min: 0.4, title: L('속도 피드백', 'Tezlik qaytmasi', 'Pace feedback', 'Обратная связь по темпу'), body: L('평균과 남은 시간이 보입니다. 차 한 대당 1분을 아끼면 26대에서 26분을 법니다.', 'Oʻrtacha va qolgan vaqt koʻrinadi. Har mashinada 1 daq tejalish 26 mashinada 26 daq beradi.', 'See your average and ETA. Saving 1 minute per car over 26 cars saves 26 minutes.', 'Видите среднее и время финиша. Минута на авто × 26 = 26 минут.') },
  { n: 10, saved_min: 0.3, title: L('재작업 없는 첫 완성', 'Qayta ishlamasdan birinchi marta toʻgʻri', 'Right first time — no rework', 'С первого раза — без переделок'), body: L('전 사진·기스 표시·태그별 SOP로 48시간 A/S를 예방합니다. 재세차는 10분을 잡아먹습니다.', 'Oldin rasm·chizilish belgisi·teg SOP 48 soatlik A/S oldini oladi. Qayta yuvish 10 daqni yeydi.', 'Before photo, damage pins and tag SOPs prevent 48h rework. A re-wash costs 10 minutes.', 'Фото «до», метки повреждений и SOP по тегам предотвращают переделки 48ч. Перемывка — это минус 10 минут.') },
  { n: 11, saved_min: 0.0, title: L('안전이 먼저', 'Xavfsizlik birinchi', 'Safety first', 'Безопасность прежде всего'), body: L('램프 차량, 젖은 바닥, EV 케이블, 허리 — 안전을 이기는 속도는 없습니다.', 'Rampa transporti, hoʻl pol, EV kabeli, bel — xavfsizlikdan ustun tezlik yoʻq.', 'Ramp traffic, wet floors, EV cables, your back — no speed is worth an injury.', 'Транспорт на рампе, скользкий пол, кабели EV, спина — скорость не стоит травмы.') },
];

export const PHRASES: Phrase[] = [
  { id: 'p1', category: 'manager', ko: '기둥 F69 4483 차량 못 찾았어요. 위치 알려주세요.', roman: 'Gidung F69 4483 charyang mot chajat-sseoyo. Wichi allyeo-juseyo.', uz: 'F69 ustunda 4483 mashinani topmadim. Joyini ayting.', en: 'I can\'t find car 4483 at pillar F69. Where is it?', ru: 'Не нашёл машину 4483, колонна F69. Подскажите место.' },
  { id: 'p2', category: 'manager', ko: '이 차 키가 없어요.', roman: 'I cha ki-ga eopseoyo.', uz: 'Bu mashinaning kaliti yoʻq.', en: 'This car\'s key isn\'t here.', ru: 'У этой машины нет ключа.' },
  { id: 'p3', category: 'manager', ko: '오염이 심해서 세차가 어려워요. 사진 보냈습니다.', roman: 'Oyeom-i simhaeseo secha-ga eoryeowo-yo. Sajin bonaet-seumnida.', uz: 'Juda iflos, yuvish qiyin. Rasm yubordim.', en: 'Heavily dirty — hard to wash. Photo sent.', ru: 'Сильное загрязнение, мойка затруднена. Фото отправил.' },
  { id: 'p4', category: 'manager', ko: '기스 발견했습니다. 사진 찍었습니다.', roman: 'Giseu balgyeon-haet-seumnida. Sajin jjigeot-seumnida.', uz: 'Chizilganini topdim. Rasm oldim.', en: 'Found a scratch. Photo taken.', ru: 'Нашёл царапину. Сфотографировал.' },
  { id: 'p5', category: 'manager', ko: '공간이 좁아서 문을 열기 어려워요.', roman: 'Gonggan-i jopaseo mun-eul yeolgi eoryeowo-yo.', uz: 'Joy tor, eshikni ochish qiyin.', en: 'Space is too tight to open the door.', ru: 'Тесно, дверь не открыть.' },
  { id: 'p6', category: 'customer', ko: '세차 시작하겠습니다.', roman: 'Secha sijak-haet-seumnida.', uz: 'Yuvishni boshlaymiz.', en: 'Starting the wash.', ru: 'Начинаю мойку.' },
  { id: 'p7', category: 'customer', ko: '세차 완료했습니다. 감사합니다.', roman: 'Secha wallyo-haet-seumnida. Gamsahamnida.', uz: 'Yuvib boʻldim. Rahmat.', en: 'Wash is done. Thank you.', ru: 'Мойка готова. Спасибо.' },
  { id: 'p8', category: 'customer', ko: '차를 조금 이동해 주시면 세차가 가능합니다.', roman: 'Cha-reul jogeum idong-hae jusimyeon secha-ga ganeung-hamnida.', uz: 'Mashinani biroz suring, iltimos.', en: 'Please move the car slightly so I can wash it.', ru: 'Пожалуйста, переставьте машину немного.' },
  { id: 'p9', category: 'customer', ko: '차 키를 주세요.', roman: 'Cha ki-reul juseyo.', uz: 'Kalitni bering, iltimos.', en: 'Key, please.', ru: 'Дайте ключ, пожалуйста.' },
  { id: 'p10', category: 'safety', ko: '위험! 물 가까이에 전기차 충전기가 있어요.', roman: 'Wiheom! Mul gakka-i-e jeongicha chungjeongi it-seoyo.', uz: 'Xavf! EV quvvatlash moslamasi suv yonida.', en: 'Danger! EV charger near water.', ru: 'Опасно! Зарядка электромобиля рядом с водой.' },
  { id: 'p11', category: 'safety', ko: '바닥이 미끄럽습니다. 조심하세요.', roman: 'Badag-i mikkeureop-seumnida. Josim-haseyo.', uz: 'Pol silliq. Ehtiyot boʻling.', en: 'Floor is wet. Watch your step.', ru: 'Пол скользкий. Осторожно.' },
  { id: 'p12', category: 'courtesy', ko: '안녕하세요. 세차 담당입니다.', roman: 'Annyeong-haseyo. Secha damdang-imnida.', uz: 'Assalomu alaykum. Yuvish xodimiman.', en: 'Hello, I\'m your car washer.', ru: 'Здравствуйте. Я мойщик.' },
  { id: 'p13', category: 'courtesy', ko: '죄송합니다, 잠시만 기다려 주세요.', roman: 'Joesong-hamnida, jamsiman gidaryeo juseyo.', uz: 'Kechirasiz, biroz kuting.', en: 'Sorry, please wait a moment.', ru: 'Извините, подождите немного.' },
  { id: 'p14', category: 'manager', ko: '팀장님, 오늘 몇 시에 마감인가요?', roman: 'Timjang-nim, oneul myeot si-e magam-in-gayo?', uz: 'Menejer, bugun soat nechada tugaymiz?', en: 'Manager, what time do we finish today?', ru: 'Менеджер, во сколько сегодня заканчиваем?' },
  { id: 'p15', category: 'manager', ko: '오늘 세차 완료했습니다. 감사합니다.', roman: 'Oneul secha wallyo-haet-seumnida. Gamsahamnida.', uz: 'Bugungi yuvish tugadi. Rahmat.', en: 'Done for today. Thank you.', ru: 'Сегодня всё сделано. Спасибо.' },
];

export interface ResidentNoticeTemplate {
  key: 'done' | 'scratch' | 'rework' | 'move' | 'cantwork';
  titleKey: string;
  build: (v: { plate: string; floor: string; pillar: string; building: string; date: string }) => string;
}

const won = (y: number, m: number, d: number) => `${y}년 ${m}월 ${d}일`;

export const RESIDENT_NOTICES: ResidentNoticeTemplate[] = [
  {
    key: 'done',
    titleKey: 'notice.done_title',
    build: (v) => `[${v.building}] 안녕하세요. 입주민 차량 ${v.plate} (${v.floor} ${v.pillar}) 출장 세차가 완료되었습니다.\n\n• 작업 일시: ${v.date}\n• 세차 방식: 워터리스 외부 세차\n• 사진 증빙: 앱에서 확인 가능\n\n차량 상태를 꼼꼼히 확인하였습니다. 불편한 점이 있으시면 48시간 이내에 말씀해 주세요. 감사합니다.`,
  },
  {
    key: 'scratch',
    titleKey: 'notice.scratch_title',
    build: (v) => `[${v.building}] 안녕하세요. ${v.floor} ${v.pillar} ${v.plate} 차량 세차 전 상태 확인 안내드립니다.\n\n• 확인 일시: ${v.date}\n• 발견 내용: 기존 기스(스크래치) 흔적이 확인되어 사진으로 기록하였습니다.\n• 작업: 기스 부위를 피해 조심스럽게 세차를 진행하였습니다.\n\n사진 자료는 앱에 보관되어 있으며, 문의 주시면 바로 안내드리겠습니다. 감사합니다.`,
  },
  {
    key: 'rework',
    titleKey: 'notice.rework_title',
    build: (v) => `[${v.building}] 안녕하세요. ${v.floor} ${v.pillar} ${v.plate} 차량 재세차 안내드립니다.\n\n세차 후 점검에서 미흡한 부분이 확인되어, 48시간 이내에 무료로 재세차를 진행해 드립니다.\n\n• 요청 방법: 이 메시지에 답장으로 희망 시간을 알려주세요.\n• 작업 일시: ${v.date} 기준\n\n불편을 드려 죄송합니다. 감사합니다.`,
  },
  {
    key: 'move',
    titleKey: 'notice.move_title',
    build: (v) => `[${v.building}] 안녕하세요. ${v.floor} ${v.pillar} ${v.plate} 차량 세차를 위해 안내드립니다.\n\n주변 공간이 협소하여 세차가 어렵습니다. 차량을 조금만 이동해 주시면 바로 세차를 진행하겠습니다.\n\n• 위치: ${v.floor} ${v.pillar}\n• 기준 일시: ${v.date}\n\n이동 후 답장 주시면 감사하겠습니다.`,
  },
  {
    key: 'cantwork',
    titleKey: 'notice.cantwork_title',
    build: (v) => `[${v.building}] 안녕하세요. ${v.floor} ${v.pillar} ${v.plate} 차량 세차 작업 안내드립니다.\n\n차량 오염이 심하거나 작업 공간이 협소하여 이번 세차를 진행하지 못했습니다. 사진을 첨부하여 기록하였습니다.\n\n• 기준 일시: ${v.date}\n• 다음 방문 시 재진행 또는 별도 안내드리겠습니다.\n\n문의 사항이 있으시면 답장해 주세요. 감사합니다.`,
  },
];

export function noticeDateNow(): string {
  const d = new Date();
  return won(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
