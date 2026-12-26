export interface MemberTenure {
  id: string;
  nameKo: string;
  roleHint: string;
  color: string;
  /** Inclusive [startYearDecimal, endYearDecimal] spans */
  spans: Array<[number, number]>;
}

export interface EraBand {
  eraId: string;
  shortLabel: string;
  fullLabel: string;
  startYear: number;
  endYear: number;
  tint: string;
  accent: string;
}

export const TIMELINE_START_YEAR = 2005.0;
export const TIMELINE_END_YEAR = 2018.5;
export const TIMELINE_YEARS = [
  2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018,
] as const;

export function dateToDecimalYear(dateStr?: string | null, fallbackYear?: number | null): number {
  if (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const y = Number(dateStr.slice(0, 4));
    const m = Number(dateStr.slice(5, 7));
    const d = Number(dateStr.slice(8, 10));
    if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
      return Math.min(
        TIMELINE_END_YEAR - 0.08,
        Math.max(TIMELINE_START_YEAR + 0.05, y + (m - 1) / 12 + (d - 1) / 365)
      );
    }
  }
  if (fallbackYear && Number.isFinite(fallbackYear)) {
    return Math.min(TIMELINE_END_YEAR - 0.1, Math.max(TIMELINE_START_YEAR + 0.1, fallbackYear + 0.45));
  }
  return 2011.5;
}

export const ERA_BANDS: EraBand[] = [
  {
    eraId: 'era-1-reckless',
    shortLabel: '1기 무모한',
    fullLabel: '1기 무모한 도전',
    startYear: 2005.28,
    endYear: 2005.81,
    tint: 'rgba(110, 99, 89, 0.09)',
    accent: '#6E6359',
  },
  {
    eraId: 'era-2-unreasonable',
    shortLabel: '2기 무리한·퀴즈',
    fullLabel: '2기 무리한·퀴즈',
    startYear: 2005.81,
    endYear: 2006.34,
    tint: 'rgba(93, 106, 84, 0.10)',
    accent: '#5D6A54',
  },
  {
    eraId: 'era-3-early-classic',
    shortLabel: '3기 초기 도약',
    fullLabel: '3기 초기·전성기 도약',
    startYear: 2006.34,
    endYear: 2008.42,
    tint: 'rgba(47, 111, 94, 0.07)',
    accent: '#2F6F5E',
  },
  {
    eraId: 'era-4-golden-6',
    shortLabel: '4기 황금기',
    fullLabel: '4기 6~7인 황금기',
    startYear: 2008.42,
    endYear: 2012.56,
    tint: 'rgba(255, 203, 5, 0.11)',
    accent: '#B48200',
  },
  {
    eraId: 'era-5-10th-anniv',
    shortLabel: '5기 10주년·대형',
    fullLabel: '5기 10주년·대형 프로젝트',
    startYear: 2012.56,
    endYear: 2016.0,
    tint: 'rgba(158, 59, 51, 0.07)',
    accent: '#9E3B33',
  },
  {
    eraId: 'era-6-late-finale',
    shortLabel: '6기 후기·종영',
    fullLabel: '6기 후기·시즌1 종영',
    startYear: 2016.0,
    endYear: 2018.28,
    tint: 'rgba(74, 63, 66, 0.08)',
    accent: '#4A3F42',
  },
];

export const MEMBER_TENURES: MemberTenure[] = [
  {
    id: 'yoo_jaeseok',
    nameKo: '유재석',
    roleHint: '전 회차 고정',
    color: '#231F20',
    spans: [[2005.3, 2018.25]],
  },
  {
    id: 'park_myungsoo',
    nameKo: '박명수',
    roleHint: '1기 합류~종영',
    color: '#4A3F42',
    spans: [[2005.38, 2018.25]],
  },
  {
    id: 'jeong_junha',
    nameKo: '정준하',
    roleHint: '2기 합류~종영',
    color: '#854D0E',
    spans: [[2006.2, 2018.25]],
  },
  {
    id: 'jeong_hyungdon',
    nameKo: '정형돈',
    roleHint: '원년~2015.11',
    color: '#0F766E',
    spans: [[2005.3, 2015.88]],
  },
  {
    id: 'no_hongchul',
    nameKo: '노홍철',
    roleHint: '원년~2014.11',
    color: '#B91C1C',
    spans: [[2005.3, 2014.86]],
  },
  {
    id: 'haha',
    nameKo: '하하',
    roleHint: '군복무(08~10) 제외 고정',
    color: '#1D4ED8',
    spans: [
      [2005.92, 2008.15],
      [2010.22, 2018.25],
    ],
  },
  {
    id: 'junjin',
    nameKo: '전진',
    roleHint: '2008.06~2009.10',
    color: '#6D28D9',
    spans: [[2008.45, 2009.82]],
  },
  {
    id: 'gil',
    nameKo: '길',
    roleHint: '2009.04~2014.04',
    color: '#15803D',
    spans: [[2009.3, 2014.3]],
  },
  {
    id: 'hwang_kwanghee',
    nameKo: '황광희',
    roleHint: '2015.05~2017.03',
    color: '#A16207',
    spans: [[2015.35, 2017.24]],
  },
  {
    id: 'yang_sehyung',
    nameKo: '양세형',
    roleHint: '2016.04~종영',
    color: '#0369A1',
    spans: [[2016.3, 2018.25]],
  },
  {
    id: 'jo_seho',
    nameKo: '조세호',
    roleHint: '2018.01~종영',
    color: '#9A3412',
    spans: [[2018.0, 2018.25]],
  },
];
