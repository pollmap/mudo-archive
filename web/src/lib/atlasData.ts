import type { ArchiveDataset, Episode, Special } from '../types/archive';
import { getEntryEpisodeForSpecial, getEpisodesForSpecial } from './dataLoader';
import { resolveSpecialEntry } from './seriesEntry';

export interface BroadcastMatrixYear {
  year: number;
  episodes: Episode[];
  count: number;
  eraIds: string[];
}

export interface LineageMilestone {
  special: Special;
  entryEpisode: Episode;
  year: number;
  positionPct: number;
  spanPct: number;
  lane: 0 | 1;
}

export interface LineageTrack {
  id: 'music' | 'chase' | 'company' | 'sports';
  labelKo: string;
  descriptionKo: string;
  milestones: LineageMilestone[];
}

export interface SearchMatchTexts {
  title: string;
  titleEn?: string;
  specialTitle?: string;
  episodeTitles?: string[];
  episodeNumbers?: Array<number | string>;
  cast?: string[];
  guests?: string[];
  synopsis?: string;
  locations?: string[];
  globalNumber?: number;
  airDate?: string;
}

const ATLAS_START_YEAR = 2005;
const ATLAS_END_YEAR = 2018;
const TIMELINE_START_MS = Date.UTC(2005, 0, 1);
const TIMELINE_END_MS = Date.UTC(2019, 0, 1);
const TIMELINE_SPAN_MS = TIMELINE_END_MS - TIMELINE_START_MS;

interface LineageTrackConfig {
  id: LineageTrack['id'];
  labelKo: string;
  descriptionKo: string;
  canonicalSpecialIds: readonly string[];
  fallbackPredicate: (sp: Special) => boolean;
}

const LINEAGE_TRACK_CONFIGS: readonly LineageTrackConfig[] = [
  {
    id: 'music',
    labelKo: '가요제 · 토토가',
    descriptionKo: '2007 강변북로부터 2018 토토가 3까지 이어진 무도 음악 프로젝트 계보',
    canonicalSpecialIds: [
      'sp-gangbyeon-festival-2007',
      'sp-olympic-duet-2009',
      'sp-westcoast-festival-2011',
      'sp-singer-own-right-2011',
      'sp-how-about-this-2013',
      'sp-freeway-festival-2013',
      'sp-totoga-1',
      'sp-yeongdong-festival-2015',
      'sp-totoga-2-sechskies',
      'sp-totoga-3-hot',
    ],
    fallbackPredicate: (sp) =>
      sp.series_group_id === 'group:music' || sp.ontology.format.includes('music_festival'),
  },
  {
    id: 'chase',
    labelKo: '추격전',
    descriptionKo: '서울 도심을 무대로 규칙과 배신이 진화한 무도 대표 심리·추격 연작',
    canonicalSpecialIds: [
      'sp-seoul-tour-2007',
      'sp-money-bag',
      'sp-pimple-break',
      'sp-catch-tail-2009',
      'sp-good-brothers-2010',
      'sp-seven-special',
      'sp-speed-2011',
      'sp-tv-war-2011',
      'sp-minority-report-2013',
      'sp-money-bag-2',
      'sp-hard-day-2015',
      'sp-wanted-2015',
      'sp-mudori-go-2016',
      'sp-hidden-card-2017',
    ],
    fallbackPredicate: (sp) =>
      sp.series_group_id === 'group:chase' || sp.ontology.format.includes('chase'),
  },
  {
    id: 'company',
    labelKo: '무한상사',
    descriptionKo: '야유회 콩트에서 8주년 뮤지컬·2016 액션 스릴러로 확장된 오피스 연작',
    canonicalSpecialIds: [
      'sp-infinite-company-2011',
      'sp-infinite-company-2012',
      'sp-infinite-company-gd-2012',
      'sp-infinite-company-2013',
      'sp-infinite-company-2016',
    ],
    fallbackPredicate: (sp) =>
      sp.series_group_id === 'group:company' ||
      sp.title_ko.includes('무한상사') ||
      sp.ontology.format.includes('sitcom_skit'),
  },
  {
    id: 'sports',
    labelKo: '장기 · 스포츠 도전',
    descriptionKo: '수개월 훈련과 대형 미션으로 무모함의 스케일을 넓힌 장기 프로젝트 계보',
    canonicalSpecialIds: [
      'sp-worldcup-2006',
      'sp-sport-dance-2007',
      'sp-aerobics-2008',
      'sp-bobsleigh-2009',
      'sp-rice-2009',
      'sp-ny-kfood-2009',
      'sp-wrestling-wm7',
      'sp-rowing-2011',
      'sp-speed-racer-2014',
      'sp-brazil-cheer-2014',
      'sp-relay-toon-2016',
      'sp-gravity-2016',
    ],
    fallbackPredicate: (sp) =>
      sp.series_group_id === 'group:sports' || sp.ontology.format.includes('long_project'),
  },
];

function parseDateToPct(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) {
    return 0;
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const ms = Date.UTC(year, month, day);
  const rawPct = ((ms - TIMELINE_START_MS) / TIMELINE_SPAN_MS) * 100;
  return Math.max(0, Math.min(100, Math.round(rawPct * 100) / 100));
}

export function buildBroadcastMatrix(dataset: ArchiveDataset): BroadcastMatrixYear[] {
  const byYear = new Map<number, Episode[]>();
  for (let y = ATLAS_START_YEAR; y <= ATLAS_END_YEAR; y += 1) {
    byYear.set(y, []);
  }

  for (const ep of dataset.episodes) {
    const year = Number(ep.air_date.slice(0, 4));
    if (!Number.isFinite(year) || year < ATLAS_START_YEAR || year > ATLAS_END_YEAR) {
      continue;
    }
    const list = byYear.get(year);
    if (list) {
      list.push(ep);
    }
  }

  const matrix: BroadcastMatrixYear[] = [];
  for (let y = ATLAS_START_YEAR; y <= ATLAS_END_YEAR; y += 1) {
    const eps = [...(byYear.get(y) ?? [])].sort((a, b) => a.global_number - b.global_number);
    const eraIds: string[] = [];
    const seenEra = new Set<string>();
    for (const ep of eps) {
      if (ep.era_id && !seenEra.has(ep.era_id)) {
        seenEra.add(ep.era_id);
        eraIds.push(ep.era_id);
      }
    }
    matrix.push({
      year: y,
      episodes: eps,
      count: eps.length,
      eraIds,
    });
  }

  return matrix;
}

export function buildSignatureLineages(dataset: ArchiveDataset): LineageTrack[] {
  const specialsById = new Map<string, Special>();
  for (const sp of dataset.specials) {
    specialsById.set(sp.special_id, sp);
  }

  return LINEAGE_TRACK_CONFIGS.map((config) => {
    const canonicalSpecials: Special[] = [];
    for (const id of config.canonicalSpecialIds) {
      const sp = specialsById.get(id);
      if (sp) canonicalSpecials.push(sp);
    }

    const selectedSpecials =
      canonicalSpecials.length > 0
        ? canonicalSpecials
        : dataset.specials.filter((sp) => config.fallbackPredicate(sp));

    const resolvedItems: Array<{
      special: Special;
      entryEpisode: Episode;
      year: number;
      positionPct: number;
      spanPct: number;
    }> = [];

    for (const sp of selectedSpecials) {
      const spEpisodes = getEpisodesForSpecial(sp.special_id, dataset);
      const resolution = resolveSpecialEntry(sp, spEpisodes, dataset);
      const entryEpisode =
        resolution.entryEpisode ?? getEntryEpisodeForSpecial(sp, dataset);
      if (!entryEpisode) continue;

      const startDate = sp.start_date || entryEpisode.air_date;
      const endDate = sp.end_date || startDate;
      const positionPct = parseDateToPct(startDate);
      const endPct = parseDateToPct(endDate);
      const spanPct = Math.max(0, Math.round((endPct - positionPct) * 100) / 100);
      const year = Number(startDate.slice(0, 4)) || Number(entryEpisode.air_date.slice(0, 4));

      resolvedItems.push({
        special: sp,
        entryEpisode,
        year,
        positionPct,
        spanPct,
      });
    }

    resolvedItems.sort((a, b) => {
      if (a.special.start_date !== b.special.start_date) {
        return a.special.start_date.localeCompare(b.special.start_date);
      }
      if (a.entryEpisode.global_number !== b.entryEpisode.global_number) {
        return a.entryEpisode.global_number - b.entryEpisode.global_number;
      }
      return a.special.special_id.localeCompare(b.special.special_id);
    });

    let lastPosInLane0 = -999;
    let lastPosInLane1 = -999;
    let prevOverallPos = 0;

    const milestones: LineageMilestone[] = resolvedItems.map((item) => {
      const gap0 = item.positionPct - lastPosInLane0;
      const gap1 = item.positionPct - lastPosInLane1;

      let lane: 0 | 1;
      if (gap0 >= 5.5) {
        lane = 0;
      } else if (gap1 >= 5.5) {
        lane = 1;
      } else {
        lane = gap0 >= gap1 ? 0 : 1;
      }

      const chosenLastPos = lane === 0 ? lastPosInLane0 : lastPosInLane1;
      const chosenGap = lane === 0 ? gap0 : gap1;

      let positionPct = Math.max(item.positionPct, prevOverallPos);
      if (chosenGap < 5.5) {
        const minLanePos = Math.round((chosenLastPos + 5.5) * 100) / 100;
        positionPct = Math.min(100, Math.max(positionPct, minLanePos));
      }
      const spanPct = Math.max(0, Math.min(100 - positionPct, item.spanPct));

      if (lane === 0) {
        lastPosInLane0 = positionPct;
      } else {
        lastPosInLane1 = positionPct;
      }
      prevOverallPos = positionPct;

      return {
        ...item,
        positionPct,
        spanPct,
        lane,
      };
    });

    return {
      id: config.id,
      labelKo: config.labelKo,
      descriptionKo: config.descriptionKo,
      milestones,
    };
  });
}

function compactText(value: string): string {
  return value.replace(/\s+/g, '');
}

function scoreSingleTerm(term: string, texts: SearchMatchTexts): number {
  const q = term.trim().toLowerCase();
  if (!q) return 0;
  const qCompact = compactText(q);

  let score = 0;

  // 1. Primary title (highest weight)
  const title = texts.title.trim().toLowerCase();
  if (title) {
    if (title === q) {
      score += 1000;
    } else if (title.startsWith(q)) {
      score += 750;
    } else if (title.includes(q)) {
      score += 500;
    } else if (qCompact.length >= 2 && compactText(title).includes(qCompact)) {
      score += 420;
    }
  }

  // 2. Special title
  if (texts.specialTitle) {
    const st = texts.specialTitle.trim().toLowerCase();
    if (st === q) {
      score += 450;
    } else if (st.startsWith(q)) {
      score += 350;
    } else if (st.includes(q)) {
      score += 280;
    } else if (qCompact.length >= 2 && compactText(st).includes(qCompact)) {
      score += 230;
    }
  }

  // 3. English title
  if (texts.titleEn) {
    const te = texts.titleEn.trim().toLowerCase();
    if (te === q) {
      score += 400;
    } else if (te.startsWith(q)) {
      score += 320;
    } else if (te.includes(q)) {
      score += 240;
    }
  }

  // 4. Episode numbers / globalNumber
  const numTokens = new Set<string>();
  if (typeof texts.globalNumber === 'number' && Number.isFinite(texts.globalNumber)) {
    numTokens.add(String(texts.globalNumber));
    numTokens.add(`${texts.globalNumber}화`);
    numTokens.add(`${texts.globalNumber}회`);
  }
  for (const rawNum of texts.episodeNumbers ?? []) {
    const s = String(rawNum).trim().toLowerCase();
    if (s) {
      numTokens.add(s);
      if (/^\d+$/.test(s)) {
        numTokens.add(`${s}화`);
        numTokens.add(`${s}회`);
      }
    }
  }
  let bestNumScore = 0;
  for (const tok of numTokens) {
    if (tok === q) {
      bestNumScore = Math.max(bestNumScore, 480);
    } else if (tok.startsWith(q) || tok.includes(q)) {
      bestNumScore = Math.max(bestNumScore, 160);
    }
  }
  score += bestNumScore;

  // 5. Sub-episode titles (for specials)
  let bestEpTitleScore = 0;
  for (const rawEpTitle of texts.episodeTitles ?? []) {
    const et = rawEpTitle.trim().toLowerCase();
    if (!et) continue;
    if (et === q) {
      bestEpTitleScore = Math.max(bestEpTitleScore, 320);
    } else if (et.startsWith(q)) {
      bestEpTitleScore = Math.max(bestEpTitleScore, 260);
    } else if (et.includes(q)) {
      bestEpTitleScore = Math.max(bestEpTitleScore, 200);
    } else if (qCompact.length >= 2 && compactText(et).includes(qCompact)) {
      bestEpTitleScore = Math.max(bestEpTitleScore, 170);
    }
  }
  score += bestEpTitleScore;

  // 6. Cast members
  let bestCastScore = 0;
  for (const rawCast of texts.cast ?? []) {
    const c = rawCast.trim().toLowerCase();
    if (!c) continue;
    if (c === q) {
      bestCastScore = Math.max(bestCastScore, 220);
    } else if (c.startsWith(q)) {
      bestCastScore = Math.max(bestCastScore, 170);
    } else if (c.includes(q)) {
      bestCastScore = Math.max(bestCastScore, 130);
    }
  }
  score += bestCastScore;

  // 7. Guests
  let bestGuestScore = 0;
  for (const rawGuest of texts.guests ?? []) {
    const g = rawGuest.trim().toLowerCase();
    if (!g) continue;
    if (g === q) {
      bestGuestScore = Math.max(bestGuestScore, 200);
    } else if (g.startsWith(q)) {
      bestGuestScore = Math.max(bestGuestScore, 150);
    } else if (g.includes(q)) {
      bestGuestScore = Math.max(bestGuestScore, 115);
    }
  }
  score += bestGuestScore;

  // 8. Air date
  if (texts.airDate) {
    const ad = texts.airDate.trim().toLowerCase();
    if (ad === q) {
      score += 180;
    } else if (ad.startsWith(q)) {
      score += 140;
    } else if (ad.includes(q)) {
      score += 100;
    }
  }

  // 9. Filming locations
  let bestLocScore = 0;
  for (const rawLoc of texts.locations ?? []) {
    const loc = rawLoc.trim().toLowerCase();
    if (!loc) continue;
    if (loc === q) {
      bestLocScore = Math.max(bestLocScore, 130);
    } else if (loc.includes(q)) {
      bestLocScore = Math.max(bestLocScore, 90);
    }
  }
  score += bestLocScore;

  // 10. Synopsis
  if (texts.synopsis) {
    const syn = texts.synopsis.trim().toLowerCase();
    if (syn.includes(q)) {
      score += 60;
    } else if (qCompact.length >= 2 && compactText(syn).includes(qCompact)) {
      score += 40;
    }
  }

  return score;
}

export function scoreSearchMatch(query: string, texts: SearchMatchTexts): number {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return 0;

  const phraseScore = scoreSingleTerm(normalized, texts);
  const tokens = normalized.split(/\s+/).filter(Boolean);

  if (tokens.length <= 1) {
    return phraseScore;
  }

  let tokenSum = 0;
  for (const token of tokens) {
    const tokenScore = scoreSingleTerm(token, texts);
    if (tokenScore === 0) {
      return phraseScore;
    }
    tokenSum += tokenScore;
  }

  return phraseScore > 0 ? phraseScore + Math.round(tokenSum * 0.25) : Math.round(tokenSum * 0.6);
}
