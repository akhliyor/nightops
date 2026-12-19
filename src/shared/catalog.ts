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

function floors(codes: string[]): FloorMap[] {
  return codes.map((code, i) => ({
    code,
    level_order: parseInt(code.replace('B', ''), 10),
    zones: defaultZones(),
  }));
}

export const ZENITH_SLUG = 'haeundae-zenith';

export const BUILDING_CATALOG: BuildingMap[] = [
  {
    slug: ZENITH_SLUG,
    name: 'Haeundae Doosan We\'ve The Zenith',
    name_ko: '해운대 두산위브더제니스',
    address: '부산 해운대구 우동 1407 (마린시티2로 33)',
    region: 'Busan · Haeundae Marine City',
    underground_levels: 'B1–B5',
    total_spaces: 4469,
    area_residential: 154007,
    area_commercial: 22543,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4', 'B5']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4', '5층': 'B5' },
    floor_order: ['B5', 'B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
    access_notes: '3 towers · 1,788 households · 79 EV chargers · Zenith Square commercial B1–B5',
  },
  {
    slug: 'haeundae-ipark',
    name: 'Haeundae I\'Park',
    name_ko: '해운대 아이파크',
    address: '부산 해운대구 우동 1408',
    region: 'Busan · Marine City',
    underground_levels: 'B1–B4',
    total_spaces: 3120,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'yongho-w',
    name: 'Yongho-dong W',
    name_ko: '용호동 W',
    address: '부산 남구 용호동',
    region: 'Busan · Yongho',
    underground_levels: 'B1–B4',
    total_spaces: 2480,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'centum-star',
    name: 'Centum Star',
    name_ko: '센텀스타',
    address: '부산 해운대구 센텀동로',
    region: 'Busan · Centum City',
    underground_levels: 'B1–B3',
    total_spaces: 1650,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3' },
    floor_order: ['B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'tower-palace',
    name: 'Tower Palace',
    name_ko: '타워팰리스',
    address: '서울 강남구 도곡동',
    region: 'Seoul · Gangnam',
    underground_levels: 'B1–B5',
    total_spaces: 4820,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4', 'B5']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4', '5층': 'B5' },
    floor_order: ['B5', 'B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'banpo-xi',
    name: 'Banpo Xi',
    name_ko: '반포자이',
    address: '서울 서초구 반포동',
    region: 'Seoul · Banpo',
    underground_levels: 'B1–B4',
    total_spaces: 5380,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'haeundae-camelia',
    name: 'Haeundae Camellia',
    name_ko: '해운대 카멜리아',
    address: '부산 해운대구 우동',
    region: 'Busan · Marine City',
    underground_levels: 'B1–B4',
    total_spaces: 2140,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'centum-wbc',
    name: 'Centum WBC',
    name_ko: '센텀시티 WBC',
    address: '부산 해운대구 센텀시티',
    region: 'Busan · Centum City',
    underground_levels: 'B1–B4',
    total_spaces: 1980,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'haeundae-adelis',
    name: 'Haeundae Adelis',
    name_ko: '해운대 아델리스',
    address: '부산 해운대구 우동',
    region: 'Busan · Marine City',
    underground_levels: 'B1–B3',
    total_spaces: 1240,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3' },
    floor_order: ['B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'centum-worldmark',
    name: 'Centum Worldmark',
    name_ko: '월드마크 센텀',
    address: '부산 해운대구 센텀시티',
    region: 'Busan · Centum City',
    underground_levels: 'B1–B3',
    total_spaces: 1520,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3' },
    floor_order: ['B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'marine-city-jade',
    name: 'Marine City Jade',
    name_ko: '마린시티 제이드',
    address: '부산 해운대구 우동',
    region: 'Busan · Marine City',
    underground_levels: 'B1–B4',
    total_spaces: 1760,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3', 'B4']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3', '4층': 'B4' },
    floor_order: ['B4', 'B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
  {
    slug: 'haeundae-venecity',
    name: 'Haeundae Venecity',
    name_ko: '해운대 베네시티',
    address: '부산 해운대구 중동',
    region: 'Busan · Haeundae',
    underground_levels: 'B1–B3',
    total_spaces: 1310,
    source: 'catalog',
    is_catalog: true,
    floors: floors(['B1', 'B2', 'B3']),
    floor_alias: { '1층': 'B1', '2층': 'B2', '3층': 'B3' },
    floor_order: ['B3', 'B2', 'B1'],
    wash_window: '21:00–03:00',
  },
];

export function getCatalogBuilding(slug: string): BuildingMap | undefined {
  return BUILDING_CATALOG.find((b) => b.slug === slug);
}

export function makeCustomBuilding(name: string, levels: number, slug: string): BuildingMap {
  const codes = Array.from({ length: Math.max(1, Math.min(7, levels)) }, (_, i) => `B${i + 1}`);
  return {
    slug,
    name,
    name_ko: name,
    underground_levels: codes.length > 1 ? `B1–B${codes.length}` : 'B1',
    total_spaces: levels * 220,
    source: 'custom',
    is_catalog: false,
    floors: floors(codes),
    floor_alias: Object.fromEntries(codes.map((c) => [`${c.replace('B', '')}층`, c])),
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
