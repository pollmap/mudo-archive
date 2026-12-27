import type { ArchiveDataset, AvailabilityStatus, Episode, Special } from '../types/archive';
import { getEpisodesForSpecial } from './dataLoader';
import { resolveSpecialEntry } from './seriesEntry';

export interface YearlyStreamPoint {
  year: number;
  totalEpisodes: number;
  playableEpisodes: number;
  formatCounts: Record<string, number>;
}

export interface RadarAxisPoint {
  key: string;
  labelKo: string;
  value: number;
  rawLabel: string;
}

export interface RadarSeries {
  id: string;
  labelKo: string;
  subtitleKo: string;
  color: string;
  availabilityStatus: AvailabilityStatus;
  representativeEpisodeId: string;
  specialId?: string;
  axes: RadarAxisPoint[];
}

export type ExplorerYAxisMetric = 'duration_min' | 'episode_count' | 'intensity_score';

export interface ExplorerDatum {
  id: string;
  kind: 'special' | 'episode';
  titleKo: string;
  dateStr: string;
  year: number;
  xPct: number;
  jitterX: number;
  jitterY: number;
  durationMin: number;
  episodeCount: number;
  partsCount: number;
  intensityScore: number;
  primaryFormat: string;
  availabilityStatus: AvailabilityStatus;
  entryEpisodeId: string;
  specialId?: string;
}

const STREAM_START_YEAR = 2005;
const STREAM_END_YEAR = 2018;
const TIMELINE_START_MS = Date.UTC(2005, 0, 1);
const TIMELINE_END_MS = Date.UTC(2019, 0, 1);
const TIMELINE_SPAN_MS = TIMELINE_END_MS - TIMELINE_START_MS;

export const DEFAULT_FLAGSHIP_RADAR_SPECIAL_IDS: readonly string[] = [
  'sp-money-bag',
  'sp-wanted-2015',
  'sp-freeway-festival-2013',
  'sp-totoga-1',
  'sp-infinite-company-2016',
  'sp-myungsoo-12-2011',
  'sp-wrestling-wm7',
  'sp-bobsleigh-2009',
  'sp-rowing-2011',
  'sp-delivery-2015',
  'sp-motchinso-1',
  'sp-election-2014',
];

export const RADAR_AXES_META: ReadonlyArray<{ key: string; labelKo: string }> = [
  { key: 'action_outdoor', labelKo: '야외·추격 액션' },
  { key: 'music_festival', labelKo: '음악·축제 색채' },
  { key: 'sitcom_talk', labelKo: '상황극·입담 케미' },
  { key: 'intensity_tension', labelKo: '몰입·긴장 강도' },
  { key: 'guest_collab', labelKo: '게스트 협업 밀도' },
  { key: 'arc_scale', labelKo: '연작·분량 스케일' },
];

const ERA_COLORS: Readonly<Record<string, string>> = {
  'era-1-reckless': '#94A3B8',
  'era-2-unreasonable': '#60A5FA',
  'era-3-early-classic': '#46D369',
  'era-4-golden-6': '#E50914',
  'era-5-10th-anniv': '#F5C518',
  'era-6-late-finale': '#E2DFD7',
};

const SPECIAL_PALETTE = [
  '#E50914',
  '#F5C518',
  '#60A5FA',
  '#46D369',
  '#F97316',
  '#E2DFD7',
];

const STUDIO_LOCATION_KEYWORDS = [
  'MBC',
  '드림센터',
  '스튜디오',
  '공개홀',
  '사무실 세트',
  '실내 세트',
  '녹음실',
  '연습실',
  '교실',
  '실험 세트',
  '자택',
];

function isPlayableStatus(status: AvailabilityStatus): boolean {
  return status === 'full_available' || status === 'segmented_only';
}

function isNonStudioLocation(loc: string): boolean {
  return !STUDIO_LOCATION_KEYWORDS.some((kw) => loc.includes(kw));
}

function parseDateToXPct(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return 0;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const ms = Date.UTC(year, month, day);
  const rawPct = ((ms - TIMELINE_START_MS) / TIMELINE_SPAN_MS) * 100;
  return Math.max(0, Math.min(100, Math.round(rawPct * 100) / 100));
}

function getEpisodeDurationMin(ep: Episode): number {
  const partSec = ep.youtube.parts.reduce((sum, p) => sum + (p.duration_sec || 0), 0);
  if (partSec > 0) {
    return Math.round((partSec / 60) * 10) / 10;
  }
  return ep.runtime_min_est > 0 ? ep.runtime_min_est : 60;
}

function computeEpisodeIntensityScore(ep: Episode): number {
  const o = ep.ontology;
  const moods = new Set(o.mood);
  const themes = new Set(o.themes);
  const vcs = new Set(o.viewing_context);
  const base =
    o.intensity === 'high_focus' ? 80 : o.intensity === 'medium_engage' ? 56 : 28;
  const mod =
    (moods.has('high_tension') ? 8 : 0) +
    (vcs.has('binge_arc') ? 5 : 0) +
    (themes.has('betrayal_mindgame') ? 4 : 0) +
    (vcs.has('deep_fan_cut') ? 3 : 0) -
    (moods.has('comfort_laugh') ? 6 : 0) -
    (vcs.has('meal_companion') ? 5 : 0);
  return Math.max(12, Math.min(98, base + mod));
}

export function buildYearlyStreamData(dataset: ArchiveDataset): YearlyStreamPoint[] {
  const byYear = new Map<number, Episode[]>();
  for (let y = STREAM_START_YEAR; y <= STREAM_END_YEAR; y += 1) {
    byYear.set(y, []);
  }

  for (const ep of dataset.episodes) {
    const year = Number(ep.air_date.slice(0, 4));
    if (!Number.isFinite(year) || year < STREAM_START_YEAR || year > STREAM_END_YEAR) {
      continue;
    }
    byYear.get(year)?.push(ep);
  }

  const points: YearlyStreamPoint[] = [];
  for (let y = STREAM_START_YEAR; y <= STREAM_END_YEAR; y += 1) {
    const eps = byYear.get(y) ?? [];
    const formatCounts: Record<string, number> = {};
    let playableEpisodes = 0;

    for (const ep of eps) {
      if (isPlayableStatus(ep.youtube.availability_status)) {
        playableEpisodes += 1;
      }
      const primaryFmt = ep.ontology.format[0] ?? 'talk_studio';
      formatCounts[primaryFmt] = (formatCounts[primaryFmt] ?? 0) + 1;
    }

    points.push({
      year: y,
      totalEpisodes: eps.length,
      playableEpisodes,
      formatCounts,
    });
  }

  return points;
}

function computeDnaAxesForGroup(
  episodes: Episode[],
  specialsById: Map<string, Special>,
  special?: Special
): RadarAxisPoint[] {
  if (episodes.length === 0) {
    return RADAR_AXES_META.map((meta) => ({
      key: meta.key,
      labelKo: meta.labelKo,
      value: 0,
      rawLabel: '0점',
    }));
  }

  const n = episodes.length;
  let actionSum = 0;
  let musicSum = 0;
  let sitcomSum = 0;
  let intensitySum = 0;
  let guestEpisodes = 0;
  let totalGuests = 0;
  let totalDurationMin = 0;
  let multiArcEpisodeCount = 0;

  for (const ep of episodes) {
    const o = ep.ontology;
    const fmts = new Set(o.format);
    const themes = new Set(o.themes);
    const moods = new Set(o.mood);
    const subs = new Set(ep.sub_themes ?? []);
    const locs = ep.filming_locations ?? [];
    const castLen = ep.cast_members?.length ?? 0;

    // 1. action_outdoor
    const fmtA = Math.min(
      46,
      (fmts.has('chase') ? 40 : 0) +
        (fmts.has('travel_variety') ? 32 : 0) +
        (fmts.has('physical_challenge') ? 28 : 0) +
        (fmts.has('long_project') ? 26 : 0)
    );
    const thmA = Math.min(
      22,
      (themes.has('betrayal_mindgame') ? 12 : 0) +
        (themes.has('teamwork_crisis') ? 12 : 0) +
        (subs.has('sub:psychological_chase') ? 8 : 0) +
        (subs.has('sub:extreme_survival') ? 8 : 0)
    );
    const nonStudioRatio =
      locs.length > 0
        ? locs.filter((l) => isNonStudioLocation(l)).length / locs.length
        : 0;
    const locDiversity = Math.min(8, locs.length * 2);
    const moodA = moods.has('high_tension') ? 8 : 0;
    actionSum += Math.min(98, fmtA + thmA + nonStudioRatio * 18 + locDiversity + moodA);

    // 2. music_festival
    const fmtM = Math.min(
      50,
      (fmts.has('music_festival') ? 46 : 0) +
        (fmts.has('calendar_annual') ? 20 : 0) +
        (fmts.has('documentary_empathy') ? 12 : 0)
    );
    const thmM = Math.min(
      32,
      (themes.has('nostalgia_retro') ? 16 : 0) +
        (themes.has('audience_together') ? 16 : 0) +
        (subs.has('sub:90s_revival') ? 10 : 0) +
        (subs.has('sub:fan_concert') ? 12 : 0) +
        (subs.has('sub:music_festival_stage') ? 12 : 0)
    );
    const moodM = Math.min(
      16,
      (moods.has('nostalgic') ? 10 : 0) + (moods.has('touching_warm') ? 6 : 0)
    );
    musicSum += Math.min(98, fmtM + thmM + moodM);

    // 3. sitcom_talk
    const fmtS = Math.min(
      46,
      (fmts.has('sitcom_skit') ? 42 : 0) +
        (fmts.has('talk_studio') ? 40 : 0) +
        (fmts.has('calendar_annual') ? 10 : 0)
    );
    const thmS = Math.min(
      28,
      (themes.has('parody_movie') ? 14 : 0) +
        (themes.has('character_chemistry') ? 16 : 0) +
        (themes.has('food_mukbang') ? 10 : 0) +
        (subs.has('sub:office_satire') ? 8 : 0) +
        (subs.has('sub:duo_tiki_taka') ? 8 : 0)
    );
    const moodS = Math.min(
      20,
      (moods.has('comfort_laugh') ? 10 : 0) + (moods.has('chaotic_absurd') ? 12 : 0)
    );
    const castS = Math.min(8, Math.max(0, castLen - 4) * 3);
    sitcomSum += Math.min(98, fmtS + thmS + moodS + castS);

    // 4. intensity_tension
    intensitySum += computeEpisodeIntensityScore(ep);

    // 5. guest_collab
    const uniqueGuests = new Set(
      (ep.guests ?? []).map((g) => g.trim()).filter(Boolean)
    ).size;
    if (uniqueGuests > 0) {
      guestEpisodes += 1;
      totalGuests += uniqueGuests;
    }

    // 6. arc_scale
    totalDurationMin += getEpisodeDurationMin(ep);
    const sp = ep.special_id ? specialsById.get(ep.special_id) : undefined;
    if (sp && sp.episode_count >= 2 && sp.special_type !== 'season_era') {
      multiArcEpisodeCount += 1;
    }
  }

  const actionVal = Math.max(0, Math.min(100, Math.round(actionSum / n)));
  const musicVal = Math.max(0, Math.min(100, Math.round(musicSum / n)));
  const sitcomVal = Math.max(0, Math.min(100, Math.round(sitcomSum / n)));
  const intensityVal = Math.max(0, Math.min(100, Math.round(intensitySum / n)));

  const guestRatio = guestEpisodes / n;
  const avgGuestsPerEp = totalGuests / n;
  const guestVal = Math.max(
    0,
    Math.min(
      98,
      Math.round(guestRatio * 34 + Math.min(64, Math.sqrt(avgGuestsPerEp / 10) * 64))
    )
  );

  let arcVal: number;
  let arcRawLabel: string;
  if (special) {
    const durationMin =
      special.total_duration_sec > 0
        ? Math.round((special.total_duration_sec / 60) * 10) / 10
        : Math.round(totalDurationMin * 10) / 10;
    const epCount = Math.max(1, special.episode_count || episodes.length);
    arcVal = Math.max(
      0,
      Math.min(
        98,
        Math.round(Math.sqrt(epCount / 10) * 58 + Math.min(40, (durationMin / 240) * 40))
      )
    );
    arcRawLabel = `${epCount}부작 · ${Math.round(durationMin)}분`;
  } else {
    const multiArcShare = multiArcEpisodeCount / n;
    const avgDur = totalDurationMin / n;
    arcVal = Math.max(
      0,
      Math.min(98, Math.round(multiArcShare * 62 + Math.min(36, (avgDur / 75) * 36)))
    );
    arcRawLabel = `연작 ${Math.round(multiArcShare * 100)}% · 평균 ${Math.round(avgDur)}분`;
  }

  return [
    {
      key: 'action_outdoor',
      labelKo: '야외·추격 액션',
      value: actionVal,
      rawLabel: `${actionVal}점`,
    },
    {
      key: 'music_festival',
      labelKo: '음악·축제 색채',
      value: musicVal,
      rawLabel: `${musicVal}점`,
    },
    {
      key: 'sitcom_talk',
      labelKo: '상황극·입담 케미',
      value: sitcomVal,
      rawLabel: `${sitcomVal}점`,
    },
    {
      key: 'intensity_tension',
      labelKo: '몰입·긴장 강도',
      value: intensityVal,
      rawLabel: `${intensityVal}점`,
    },
    {
      key: 'guest_collab',
      labelKo: '게스트 협업 밀도',
      value: guestVal,
      rawLabel: `출연률 ${Math.round(guestRatio * 100)}% · 평균 ${avgGuestsPerEp.toFixed(1)}인`,
    },
    {
      key: 'arc_scale',
      labelKo: '연작·분량 스케일',
      value: arcVal,
      rawLabel: arcRawLabel,
    },
  ];
}

function pickEraRepresentativeEpisode(episodes: Episode[]): Episode | undefined {
  if (episodes.length === 0) return undefined;
  const sorted = [...episodes].sort((a, b) => a.global_number - b.global_number);
  const fullWithThumb = sorted.find(
    (e) => e.youtube.availability_status === 'full_available' && Boolean(e.thumbnail_url)
  );
  if (fullWithThumb) return fullWithThumb;
  const playableWithThumb = sorted.find(
    (e) => isPlayableStatus(e.youtube.availability_status) && Boolean(e.thumbnail_url)
  );
  if (playableWithThumb) return playableWithThumb;
  const playable = sorted.find((e) => isPlayableStatus(e.youtube.availability_status));
  return playable ?? sorted[0];
}

function deriveEraAvailabilityStatus(episodes: Episode[]): AvailabilityStatus {
  if (episodes.length === 0) return 'unavailable_on_youtube';
  const fullCount = episodes.filter(
    (e) => e.youtube.availability_status === 'full_available'
  ).length;
  const playableCount = episodes.filter((e) =>
    isPlayableStatus(e.youtube.availability_status)
  ).length;
  if (fullCount / episodes.length >= 0.65) return 'full_available';
  if (playableCount / episodes.length >= 0.65) return 'segmented_only';
  if (playableCount > 0) return 'partial_available';
  return 'unavailable_on_youtube';
}

export function buildArchiveAverageDna(dataset: ArchiveDataset): RadarAxisPoint[] {
  const specialsById = new Map(dataset.specials.map((sp) => [sp.special_id, sp]));
  return computeDnaAxesForGroup(dataset.episodes, specialsById);
}

export function buildEraRadarSeries(dataset: ArchiveDataset): RadarSeries[] {
  const specialsById = new Map(dataset.specials.map((sp) => [sp.special_id, sp]));

  return dataset.eras.map((era, idx) => {
    const eraEps = dataset.episodes
      .filter((ep) => ep.era_id === era.era_id)
      .sort((a, b) => a.global_number - b.global_number);
    const rep = pickEraRepresentativeEpisode(eraEps);
    const startYear = era.start_date.slice(0, 4);
    const endYear = era.end_date.slice(0, 4);

    return {
      id: era.era_id,
      labelKo: era.short_label || era.name_ko,
      subtitleKo: `${startYear}~${endYear} · ${eraEps.length}화`,
      color: ERA_COLORS[era.era_id] ?? SPECIAL_PALETTE[idx % SPECIAL_PALETTE.length],
      availabilityStatus: deriveEraAvailabilityStatus(eraEps),
      representativeEpisodeId: rep?.episode_id ?? '',
      axes: computeDnaAxesForGroup(eraEps, specialsById),
    };
  });
}

export function buildSpecialRadarSeries(
  dataset: ArchiveDataset,
  specialIds?: string[]
): RadarSeries[] {
  const specialsById = new Map(dataset.specials.map((sp) => [sp.special_id, sp]));
  const targetIds =
    specialIds && specialIds.length > 0
      ? specialIds
      : [...DEFAULT_FLAGSHIP_RADAR_SPECIAL_IDS];

  const series: RadarSeries[] = [];
  targetIds.forEach((spId, idx) => {
    const sp = specialsById.get(spId);
    if (!sp) return;
    const spEps = getEpisodesForSpecial(sp.special_id, dataset);
    const resolution = resolveSpecialEntry(sp, spEps, dataset);
    const entryEp = resolution.entryEpisode ?? spEps[0];
    if (!entryEp) return;

    const startYear = (sp.start_date || entryEp.air_date).slice(0, 4);
    series.push({
      id: sp.special_id,
      labelKo: sp.title_ko,
      subtitleKo: `${startYear} · ${sp.episode_count}부작`,
      color: SPECIAL_PALETTE[idx % SPECIAL_PALETTE.length],
      availabilityStatus: sp.availability_status,
      representativeEpisodeId: entryEp.episode_id,
      specialId: sp.special_id,
      axes: computeDnaAxesForGroup(resolution.orderedArc, specialsById, sp),
    });
  });

  return series;
}

function hashStringDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function applyDeterministicJitter(items: ExplorerDatum[]): ExplorerDatum[] {
  // Group items sharing the same (year, rounded duration bucket) so overlapping bubbles separate deterministically
  const buckets = new Map<string, ExplorerDatum[]>();
  for (const item of items) {
    const key = `${item.year}:${Math.round(item.durationMin / 8)}`;
    const list = buckets.get(key);
    if (list) {
      list.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  for (const group of buckets.values()) {
    if (group.length <= 1) {
      group[0].jitterX = 0;
      group[0].jitterY = 0;
      continue;
    }
    const sorted = [...group].sort((a, b) => a.id.localeCompare(b.id));
    sorted.forEach((item, idx) => {
      const hashOffset = (hashStringDeterministic(item.id) % 360) * (Math.PI / 180);
      const angle = idx * 2.399963229728653 + hashOffset * 0.15;
      const radius = Math.min(1.4, 0.35 + Math.sqrt(idx) * 0.38);
      item.jitterX = Math.round(Math.cos(angle) * radius * 100) / 100;
      item.jitterY = Math.round(Math.sin(angle) * radius * 100) / 100;
    });
  }

  return items;
}

export function buildExplorerData(
  dataset: ArchiveDataset,
  mode: 'specials' | 'episodes'
): ExplorerDatum[] {
  if (mode === 'episodes') {
    const items: ExplorerDatum[] = dataset.episodes.map((ep) => {
      const dateStr = ep.air_date;
      const year = Number(dateStr.slice(0, 4)) || 2005;
      return {
        id: ep.episode_id,
        kind: 'episode',
        titleKo: ep.title_ko,
        dateStr,
        year,
        xPct: parseDateToXPct(dateStr),
        jitterX: 0,
        jitterY: 0,
        durationMin: getEpisodeDurationMin(ep),
        episodeCount: 1,
        partsCount: ep.youtube.parts.length,
        intensityScore: computeEpisodeIntensityScore(ep),
        primaryFormat: ep.ontology.format[0] ?? 'talk_studio',
        availabilityStatus: ep.youtube.availability_status,
        entryEpisodeId: ep.episode_id,
        specialId: ep.special_id ?? undefined,
      };
    });
    items.sort((a, b) => a.xPct - b.xPct || a.id.localeCompare(b.id));
    return applyDeterministicJitter(items);
  }

  const items: ExplorerDatum[] = dataset.specials.map((sp) => {
    const spEps = getEpisodesForSpecial(sp.special_id, dataset);
    const resolution = resolveSpecialEntry(sp, spEps, dataset);
    const entryEp = resolution.entryEpisode ?? spEps[0];
    const dateStr = sp.start_date || entryEp?.air_date || '2006-05-06';
    const year = Number(dateStr.slice(0, 4)) || 2006;

    const fallbackDurationMin = spEps.reduce(
      (sum, ep) => sum + getEpisodeDurationMin(ep),
      0
    );
    const durationMin =
      sp.total_duration_sec > 0
        ? Math.round((sp.total_duration_sec / 60) * 10) / 10
        : Math.max(10, Math.round(fallbackDurationMin * 10) / 10);

    const episodeCount = Math.max(1, sp.episode_count || spEps.length);
    const partsCount =
      sp.total_original_parts > 0
        ? sp.total_original_parts
        : spEps.reduce((sum, ep) => sum + ep.youtube.parts.length, 0);

    const avgIntensity =
      spEps.length > 0
        ? spEps.reduce((sum, ep) => sum + computeEpisodeIntensityScore(ep), 0) / spEps.length
        : 56;
    const formatThemeDensity = Math.min(
      10,
      (sp.ontology.format.length + sp.ontology.themes.length) * 1.5
    );
    const castGuestSpan = (() => {
      const people = new Set<string>();
      for (const ep of spEps) {
        for (const c of ep.cast_members ?? []) people.add(c);
        for (const g of ep.guests ?? []) people.add(g);
      }
      return Math.min(10, people.size * 0.5);
    })();
    const intensityScore = Math.max(
      12,
      Math.min(100, Math.round(avgIntensity * 0.85 + formatThemeDensity + castGuestSpan))
    );

    return {
      id: sp.special_id,
      kind: 'special',
      titleKo: sp.title_ko,
      dateStr,
      year,
      xPct: parseDateToXPct(dateStr),
      jitterX: 0,
      jitterY: 0,
      durationMin,
      episodeCount,
      partsCount,
      intensityScore,
      primaryFormat: sp.ontology.format[0] ?? entryEp?.ontology.format[0] ?? 'talk_studio',
      availabilityStatus: sp.availability_status,
      entryEpisodeId: entryEp?.episode_id ?? sp.entry_episode_id ?? '',
      specialId: sp.special_id,
    };
  });

  items.sort((a, b) => a.xPct - b.xPct || a.id.localeCompare(b.id));
  return applyDeterministicJitter(items);
}

export function buildContactSheetItems(
  dataset: ArchiveDataset,
  eraId?: string,
  limit = 12
): Episode[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) return [];

  const candidates = dataset.episodes
    .filter((ep) => {
      if (eraId && eraId !== 'all' && ep.era_id !== eraId) return false;
      if (!isPlayableStatus(ep.youtube.availability_status)) return false;
      return Boolean(ep.thumbnail_url);
    })
    .sort((a, b) => a.global_number - b.global_number);

  if (candidates.length <= safeLimit) {
    return candidates;
  }

  // Spread picks evenly across timeline buckets, preferring distinct specials & diverse primary formats
  const selected: Episode[] = [];
  const usedIds = new Set<string>();
  const usedSpecials = new Set<string>();
  const formatUsage = new Map<string, number>();

  for (let slot = 0; slot < safeLimit; slot += 1) {
    const startIdx = Math.floor((slot * candidates.length) / safeLimit);
    const endIdx = Math.max(
      startIdx + 1,
      Math.floor(((slot + 1) * candidates.length) / safeLimit)
    );
    const windowEps = candidates.slice(startIdx, endIdx);

    let bestEp: Episode | undefined;
    let bestScore = -Infinity;

    for (const ep of windowEps) {
      if (usedIds.has(ep.episode_id)) continue;
      const fmt = ep.ontology.format[0] ?? 'talk_studio';
      const fmtCount = formatUsage.get(fmt) ?? 0;
      let score = 0;
      if (ep.youtube.availability_status === 'full_available') score += 4;
      if (ep.special_id && !usedSpecials.has(ep.special_id)) score += 6;
      if (!ep.special_id) score += 2;
      score -= fmtCount * 3;
      if (ep.hq_thumbnail_url) score += 1;

      if (score > bestScore) {
        bestScore = score;
        bestEp = ep;
      }
    }

    if (bestEp) {
      selected.push(bestEp);
      usedIds.add(bestEp.episode_id);
      if (bestEp.special_id) usedSpecials.add(bestEp.special_id);
      const fmt = bestEp.ontology.format[0] ?? 'talk_studio';
      formatUsage.set(fmt, (formatUsage.get(fmt) ?? 0) + 1);
    }
  }

  if (selected.length < safeLimit) {
    for (const ep of candidates) {
      if (selected.length >= safeLimit) break;
      if (!usedIds.has(ep.episode_id)) {
        selected.push(ep);
        usedIds.add(ep.episode_id);
      }
    }
  }

  return selected.sort((a, b) => a.global_number - b.global_number);
}
