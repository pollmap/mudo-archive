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

export interface FormatColorToken {
  id: string;
  labelKo: string;
  shortLabelKo: string;
  accent: string;
  bg: string;
  border: string;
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
    tint: 'rgba(163, 163, 163, 0.09)',
    accent: '#A3A3A3',
  },
  {
    eraId: 'era-2-unreasonable',
    shortLabel: '2기 무리한·퀴즈',
    fullLabel: '2기 무리한·퀴즈',
    startYear: 2005.81,
    endYear: 2006.34,
    tint: 'rgba(167, 139, 250, 0.10)',
    accent: '#A78BFA',
  },
  {
    eraId: 'era-3-early-classic',
    shortLabel: '3기 초기 도약',
    fullLabel: '3기 초기·전성기 도약',
    startYear: 2006.34,
    endYear: 2008.42,
    tint: 'rgba(45, 212, 191, 0.08)',
    accent: '#2DD4BF',
  },
  {
    eraId: 'era-4-golden-6',
    shortLabel: '4기 황금기',
    fullLabel: '4기 6~7인 황금기',
    startYear: 2008.42,
    endYear: 2012.56,
    tint: 'rgba(245, 197, 24, 0.11)',
    accent: '#F5C518',
  },
  {
    eraId: 'era-5-10th-anniv',
    shortLabel: '5기 10주년·대형',
    fullLabel: '5기 10주년·대형 프로젝트',
    startYear: 2012.56,
    endYear: 2016.0,
    tint: 'rgba(229, 9, 20, 0.09)',
    accent: '#F87171',
  },
  {
    eraId: 'era-6-late-finale',
    shortLabel: '6기 후기·종영',
    fullLabel: '6기 후기·시즌1 종영',
    startYear: 2016.0,
    endYear: 2018.28,
    tint: 'rgba(96, 165, 250, 0.09)',
    accent: '#60A5FA',
  },
];

export const MEMBER_TENURES: MemberTenure[] = [
  {
    id: 'yoo_jaeseok',
    nameKo: '유재석',
    roleHint: '전 회차 고정',
    color: '#F5C518',
    spans: [[2005.3, 2018.25]],
  },
  {
    id: 'park_myungsoo',
    nameKo: '박명수',
    roleHint: '1기 합류~종영',
    color: '#FB923C',
    spans: [[2005.38, 2018.25]],
  },
  {
    id: 'jeong_junha',
    nameKo: '정준하',
    roleHint: '2기 합류~종영',
    color: '#FBBF24',
    spans: [[2006.2, 2018.25]],
  },
  {
    id: 'jeong_hyungdon',
    nameKo: '정형돈',
    roleHint: '원년~2015.11',
    color: '#2DD4BF',
    spans: [[2005.3, 2015.88]],
  },
  {
    id: 'no_hongchul',
    nameKo: '노홍철',
    roleHint: '원년~2014.11',
    color: '#F87171',
    spans: [[2005.3, 2014.86]],
  },
  {
    id: 'haha',
    nameKo: '하하',
    roleHint: '군복무(08~10) 제외 고정',
    color: '#60A5FA',
    spans: [
      [2005.92, 2008.15],
      [2010.22, 2018.25],
    ],
  },
  {
    id: 'junjin',
    nameKo: '전진',
    roleHint: '2008.06~2009.10',
    color: '#A78BFA',
    spans: [[2008.45, 2009.82]],
  },
  {
    id: 'gil',
    nameKo: '길',
    roleHint: '2009.04~2014.04',
    color: '#46D369',
    spans: [[2009.3, 2014.3]],
  },
  {
    id: 'hwang_kwanghee',
    nameKo: '황광희',
    roleHint: '2015.05~2017.03',
    color: '#FACC15',
    spans: [[2015.35, 2017.24]],
  },
  {
    id: 'yang_sehyung',
    nameKo: '양세형',
    roleHint: '2016.04~종영',
    color: '#38BDF8',
    spans: [[2016.3, 2018.25]],
  },
  {
    id: 'jo_seho',
    nameKo: '조세호',
    roleHint: '2018.01~종영',
    color: '#FB7185',
    spans: [[2018.0, 2018.25]],
  },
];

export const EARLY_GUEST_MEMBERS: MemberTenure[] = [
  {
    id: 'pyo_youngho',
    nameKo: '표영호',
    roleHint: '1기 원년 (2005.04~2005.05)',
    color: '#D4D4D8',
    spans: [[2005.31, 2005.36]],
  },
  {
    id: 'lee_kyun',
    nameKo: '이켠',
    roleHint: '1기 무모한 (2005.05~2005.10)',
    color: '#A3E635',
    spans: [[2005.37, 2005.81]],
  },
  {
    id: 'lee_yunseok',
    nameKo: '이윤석',
    roleHint: '2기 무리한 (2005.10~2005.12)',
    color: '#93C5FD',
    spans: [[2005.82, 2005.95]],
  },
  {
    id: 'jo_hyeryun',
    nameKo: '조혜련',
    roleHint: '2기 무리한 (2005.10~2005.12)',
    color: '#F472B6',
    spans: [[2005.82, 2005.95]],
  },
];

export const DARK_FORMAT_COLORS: Record<string, FormatColorToken> = {
  chase: {
    id: 'chase',
    labelKo: '추격전·심리전',
    shortLabelKo: '추격전',
    accent: '#E50914',
    bg: 'rgba(229, 9, 20, 0.16)',
    border: 'rgba(229, 9, 20, 0.42)',
  },
  music_festival: {
    id: 'music_festival',
    labelKo: '가요제·음악·공연',
    shortLabelKo: '가요제·음악',
    accent: '#F5C518',
    bg: 'rgba(245, 197, 24, 0.16)',
    border: 'rgba(245, 197, 24, 0.42)',
  },
  sitcom_skit: {
    id: 'sitcom_skit',
    labelKo: '무한상사·상황극·콩트',
    shortLabelKo: '무한상사·콩트',
    accent: '#FB923C',
    bg: 'rgba(251, 146, 60, 0.16)',
    border: 'rgba(251, 146, 60, 0.42)',
  },
  talk_studio: {
    id: 'talk_studio',
    labelKo: '무한뉴스·토론·스튜디오',
    shortLabelKo: '토크·스튜디오',
    accent: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.16)',
    border: 'rgba(96, 165, 250, 0.42)',
  },
  long_project: {
    id: 'long_project',
    labelKo: '장기 프로젝트·스포츠',
    shortLabelKo: '장기 프로젝트',
    accent: '#46D369',
    bg: 'rgba(70, 211, 105, 0.16)',
    border: 'rgba(70, 211, 105, 0.42)',
  },
  travel_variety: {
    id: 'travel_variety',
    labelKo: '여행·해외·바캉스',
    shortLabelKo: '해외·여행',
    accent: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.16)',
    border: 'rgba(45, 212, 191, 0.42)',
  },
  physical_challenge: {
    id: 'physical_challenge',
    labelKo: '초기 대결·극한 알바·몸개그',
    shortLabelKo: '도전·극한알바',
    accent: '#A78BFA',
    bg: 'rgba(167, 139, 250, 0.16)',
    border: 'rgba(167, 139, 250, 0.42)',
  },
  calendar_annual: {
    id: 'calendar_annual',
    labelKo: '달력·연말정산·명절',
    shortLabelKo: '달력·연말',
    accent: '#F472B6',
    bg: 'rgba(244, 114, 182, 0.16)',
    border: 'rgba(244, 114, 182, 0.42)',
  },
  documentary_empathy: {
    id: 'documentary_empathy',
    labelKo: '배달·역사·공익·감동',
    shortLabelKo: '배달·역사·감동',
    accent: '#38BDF8',
    bg: 'rgba(56, 189, 248, 0.16)',
    border: 'rgba(56, 189, 248, 0.42)',
  },
};

export function getDarkFormatColor(formatId: string): FormatColorToken {
  return (
    DARK_FORMAT_COLORS[formatId] ?? {
      id: formatId,
      labelKo: formatId,
      shortLabelKo: formatId,
      accent: '#B3B3B3',
      bg: 'rgba(255, 255, 255, 0.10)',
      border: 'rgba(255, 255, 255, 0.24)',
    }
  );
}
