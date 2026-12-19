import type { BuildingMap, CatalogCompany, FloorMap, Zone } from './types';

export const COMPANY_PRESETS: CatalogCompany[] = [
  { key: 'yujin', name_ko: '유진세차', name: 'Yujin Auto Life' },
  { key: 'gotcha', name_ko: '갓차', name: 'Gotcha' },
  { key: 'instawash', name_ko: '인스타워시', name: 'Instawash' },
  { key: 'carpeople', name_ko: '카앤피플', name: 'Car & People' },
  { key: 'steamdoctor', name_ko: '스팀닥터', name: 'Steam Doctor' },
];

const ZONE_LAYOUT: Array<{ code: string; x: number; y: number; w: number; h: number; start: string; end: string }> = [
  { code: 'A', x: 0.04, y: 0.08, w: 0.28, h: 0.38, start: 'A01', end: 'A30' },
  { code: 'B', x: 0.36, y: 0.08, w: 0.28, h: 0.38, start: 'B01', end: 'B30' },
  { code: 'C', x: 0.68, y: 0.08, w: 0.28, h: 0.38, start: 'C01', end: 'C30' },
  { code: 'D', x: 0.04, y: 0.54, w: 0.28, h: 0.38, start: 'D01', end: 'D30' },
  { code: 'E', x: 0.36, y: 0.54, w: 0.28, h: 0.38, start: 'E01', end: 'E30' },
  { code: 'F', x: 0.68, y: 0.54, w: 0.28, h: 0.38, start: 'F01', end: 'F70' },
];

export function defaultZones(): Zone[] {
  return ZONE_LAYOUT.map((z, i) => ({
    code: z.code, x: z.x, y: z.y, w: z.w, h: z.h,
    pillar_start: z.start, pillar_end: z.end, sort_order: i,
  }));
}

/** Build B1..Bn floor maps (level_order = n, i.e. Bn is the deepest). */
function floorsFromLevels(levels: number): FloorMap[] {
  return Array.from({ length: Math.max(1, Math.min(7, levels)) }, (_, i) => {
    const code = `B${i + 1}`;
    return { code, level_order: i + 1, zones: defaultZones() };
  });
}

function floors(codes: string[]): FloorMap[] {
  return codes.map((code) => ({ code, level_order: parseInt(code.replace('B', ''), 10), zones: defaultZones() }));
}

function aliases(levels: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 1; i <= levels; i++) out[`${i}층`] = `B${i}`;
  return out;
}

function busan(input: {
  slug: string; name: string; name_ko: string; address: string; region: string;
  levels: number; spaces: number; notes: string; areas?: { res?: number; com?: number };
}): BuildingMap {
  const codes = Array.from({ length: input.levels }, (_, i) => `B${i + 1}`);
  return {
    slug: input.slug,
    name: input.name,
    name_ko: input.name_ko,
    address: input.address,
    region: input.region,
    underground_levels: input.levels > 1 ? `B1–B${input.levels}` : 'B1',
    total_spaces: input.spaces,
    area_residential: input.areas?.res,
    area_commercial: input.areas?.com,
    source: 'catalog',
    is_catalog: true,
    floors: floors(codes),
    floor_alias: aliases(input.levels),
    floor_order: [...codes].reverse(),
    wash_window: '21:00–03:00',
    access_notes: input.notes,
  };
}

export const ZENITH_SLUG = 'haeundae-zenith';

/**
 * Real Busan complexes seeded from public 국토교통부 건축물대장 / K-apt facts
 * (households, towers, underground floors, total parking spaces).
 */
export const BUILDING_CATALOG: BuildingMap[] = [
  busan({
    slug: ZENITH_SLUG,
    name: "Haeundae Doosan We've the Zenith",
    name_ko: '해운대 두산위브더제니스',
    address: '부산 해운대구 마린시티2로 33 (우동 1407)',
    region: 'Busan · Haeundae Marine City',
    levels: 5,
    spaces: 3942,
    notes: '3 towers (70·75·80F) · 1,788세대 · 지하 5층 전부 주차(3,942면) · EV 79대 · 2011년 준공 · 출처: Doosan E&C / K-apt (2026-09)',
    areas: { res: 154007, com: 22543 },
  }),
  busan({
    slug: 'haeundae-ipark',
    name: "Haeundae I'Park",
    name_ko: '해운대 아이파크',
    address: '부산 해운대구 마린시티2로 38 (우동 1408)',
    region: 'Busan · Marine City',
    levels: 6,
    spaces: 3351,
    notes: '3 towers (46·66·72F) · 1,631세대 · 지하 6층 · K-apt 주차 3,351면(건축물대장 총괄 3,814면) · EV 67대 · 2011년 준공 · 출처: K-apt / 건축HUB',
  }),
  busan({
    slug: 'wbc-palace',
    name: 'WBC the PALACE',
    name_ko: 'WBC 더 팰리스 (벡스코)',
    address: '부산 해운대구 센텀1로 28 (우동 1523)',
    region: 'Busan · Centum City (BEXCO)',
    levels: 5,
    spaces: 934,
    notes: '2 towers (51F) · 오피스텔 288실 · 지하 5층 주차 · 934면(세대당 3.24대) · 2011년 준공 · 출처: K-apt / KB부동산',
  }),
  busan({
    slug: 'yongho-w',
    name: 'W (Yongho-dong)',
    name_ko: '용호동 W',
    address: '부산 남구 분포로 145 (용호동 954)',
    region: 'Busan · Nam-gu Yongho',
    levels: 6,
    spaces: 3090,
    notes: '4 towers (69F, 246.8m) · 1,488세대 · 지하 6층(아파트 주차 B3–B6, 상가 B1–B2) · 3,090면 · 2018년 준공 · 출처: K-apt / 나무위키',
  }),
  busan({
    slug: 'thesharp-centum-star',
    name: 'The Sharp Centum Star',
    name_ko: '더샵 센텀스타',
    address: '부산 해운대구 센텀동로 123 (재송동 1196)',
    region: 'Busan · Centum City',
    levels: 5,
    spaces: 1850,
    notes: '3 towers (51–60F) · 아파트 629세대 + 오피스텔 219세대 · 지하 5층 주차(지하 1,846면) · 1,850면 · EV 43대 · 2008년 준공 · 출처: K-apt',
  }),
  busan({
    slug: 'trump-world-centum',
    name: 'Trump World Centum',
    name_ko: '트럼프월드 센텀',
    address: '부산 해운대구 센텀동로 9 (우동 1498)',
    region: 'Busan · Centum City',
    levels: 3,
    spaces: 937,
    notes: '4 towers (38F) · 564세대 · 지하 3층 전부 주차(937면) · EV 19대 · 2006년 준공 · 출처: K-apt',
  }),
  busan({
    slug: 'marine-poseidon',
    name: "Marine City Doosan We've Poseidon",
    name_ko: '마린시티 두산위브 포세이돈',
    address: '부산 해운대구 마린시티1로 91 (우동 1410-1)',
    region: 'Busan · Marine City',
    levels: 5,
    spaces: 600,
    notes: '2 towers (45F) · 255세대 · 지하 5층 전부 주차(600면) · EV 19대 · 2007년 준공 · 출처: K-apt',
  }),
  busan({
    slug: 'haeundae-adelis',
    name: 'Haeundae The Sharp Adelis',
    name_ko: '마린시티 아델리스',
    address: '부산 해운대구 마린시티3로 51 (우동 1436-1)',
    region: 'Busan · Marine City',
    levels: 3,
    spaces: 1170,
    notes: '1 tower (47F) · 오피스텔 510실 · 지하 3층 · 1,170면(세대당 2.29대) · 2006년 준공 · 출처: 일신건축 / 부동산지인',
  }),
  busan({
    slug: 'haeundae-camelia',
    name: 'Hyundai Camellia',
    name_ko: '마린시티 카멜리아',
    address: '부산 해운대구 마린시티1로 167 (우동 1433)',
    region: 'Busan · Marine City',
    levels: 3,
    spaces: 749,
    notes: '1 tower (32F) · 290세대 · 지하 3층(지하 709면 + 지상 40면 = 749면) · EV 5대 · 2001년 준공 · 출처: K-apt / 건축HUB',
  }),
  busan({
    slug: 'marine-city-jade',
    name: 'Haeundae Kyungdong Jade',
    name_ko: '마린시티 제이드',
    address: '부산 해운대구 해운대해변로 197 (우동 763)',
    region: 'Busan · Haeundae Beach',
    levels: 6,
    spaces: 886,
    notes: '3 towers (39–47F) · 278세대 · 지하 6층 전부 주차(886면) · EV 10대 · 2012년 준공 · 출처: K-apt / 건축HUB',
  }),
  busan({
    slug: 'lg-metro-city',
    name: 'LG Metro City',
    name_ko: 'LG 메트로시티',
    address: '부산 남구 분포로 111·113 (용호동)',
    region: 'Busan · Nam-gu Yongho',
    levels: 3,
    spaces: 12467,
    notes: '1–5단지 80개 동 (25F) · 7,374세대 · 지하 3층(지하 10,937면 + 지상 1,530면 = 12,467면) · EV 619대 · 2001–2004년 준공 · 출처: K-apt / Wikipedia',
  }),
  busan({
    slug: 'haeundae-hillstate-weve',
    name: 'Haeundae Hillstate We\'ve',
    name_ko: '해운대 힐스테이트 두산위브',
    address: '부산 해운대구 좌동순환로433번길 30 (중동 1525)',
    region: 'Busan · Haeundae Jwa-dong',
    levels: 7,
    spaces: 3911,
    notes: '21 towers (53F) · 2,369세대 · 지하 7층 전부 주차(3,911면) · EV 79대 · 2015년 준공 · 출처: K-apt (공식 단지명: 해운대힐스테이트위브)',
  }),
];

export function getCatalogBuilding(slug: string): BuildingMap | undefined {
  return BUILDING_CATALOG.find((b) => b.slug === slug);
}

export function makeCustomBuilding(name: string, levels: number, slug: string): BuildingMap {
  const n = Math.max(1, Math.min(7, levels));
  const codes = Array.from({ length: n }, (_, i) => `B${i + 1}`);
  return {
    slug,
    name,
    name_ko: name,
    underground_levels: codes.length > 1 ? `B1–B${codes.length}` : 'B1',
    total_spaces: n * 220,
    source: 'custom',
    is_catalog: false,
    floors: floors(codes),
    floor_alias: aliases(n),
    floor_order: [...codes].reverse(),
    wash_window: '21:00–03:00',
  };
}

export function zonesByFloor(building: BuildingMap): Record<string, Zone[]> {
  const out: Record<string, Zone[]> = {};
  for (const f of building.floors) out[f.code] = f.zones;
  return out;
}

export function buildingSearchText(b: BuildingMap): string {
  return `${b.name} ${b.name_ko ?? ''} ${b.address ?? ''} ${b.region ?? ''}`.toLowerCase();
}
