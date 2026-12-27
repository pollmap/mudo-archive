import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, RotateCcw, Sparkles, X } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  BrowseFilterState,
  BrowseSortMode,
  Episode,
  SeriesEntryUnit,
  Special,
  SpecialScopeFilter,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { scoreSearchMatch } from '../lib/atlasData';
import { getEpisodesForSpecial } from '../lib/dataLoader';
import {
  getSpecialCastMembers,
  isOriginalFullPlayable,
  resolveSpecialEntry,
} from '../lib/seriesEntry';
import { buildOntologyLabelMap } from '../lib/formatters';
import { FORMAT_META } from './BrandAssets';
import { SpecialSeriesCard } from './SpecialSeriesCard';

export interface SpecialsBrowseViewProps {
  dataset: ArchiveDataset;
  filters: BrowseFilterState;
  urlMode: YouTubeUrlMode;
  onFiltersChange: (next: BrowseFilterState) => void;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  seriesGroup?: string;
  onSeriesGroupChange?: (group: string) => void;
  onSwitchMode?: (nextMode: 'specials' | 'episodes') => void;
  otherTabMatchCount?: number;
}

const PAGE_SIZE = 24;

const AVAILABILITY_RANK: Record<AvailabilityStatus, number> = {
  full_available: 4,
  segmented_only: 3,
  partial_available: 2,
  unavailable_on_youtube: 1,
};

export const SPECIAL_LINEAGE_SEGMENTS = [
  { id: 'all', label: '전체 연작' },
  { id: 'chase', label: '추격전' },
  { id: 'music', label: '가요제·음악' },
  { id: 'company', label: '무한상사·상황극' },
  { id: 'sports', label: '장기·스포츠' },
  { id: 'travel', label: '해외 원정' },
  { id: 'calendar', label: '달력·감동' },
] as const;

export function isMultiEpisodeSpecial(sp: Special): boolean {
  return (
    sp.episode_count >= 2 ||
    Boolean(sp.entry_episode_id && !sp.episode_ids.includes(sp.entry_episode_id))
  );
}

export function matchesSpecialSeriesSegment(sp: Special, segmentId: string): boolean {
  if (!segmentId || segmentId === 'all') return true;
  if (segmentId === 'chase') {
    return sp.series_group_id === 'group:chase' || sp.ontology.format.includes('chase');
  }
  if (segmentId === 'music') {
    return (
      sp.series_group_id === 'group:music' || sp.ontology.format.includes('music_festival')
    );
  }
  if (segmentId === 'company') {
    return (
      sp.series_group_id === 'group:company' || sp.ontology.format.includes('sitcom_skit')
    );
  }
  if (segmentId === 'sports') {
    return sp.series_group_id === 'group:sports' || sp.ontology.format.includes('long_project');
  }
  if (segmentId === 'travel') {
    return (
      sp.series_group_id === 'group:travel' || sp.ontology.format.includes('travel_variety')
    );
  }
  if (segmentId === 'calendar') {
    return (
      sp.series_group_id === 'group:calendar' ||
      sp.series_group_id === 'group:anniversary' ||
      sp.ontology.format.includes('calendar_annual') ||
      sp.ontology.format.includes('documentary_empathy')
    );
  }
  return true;
}

function parseFormatTokens(formatValue: string): string[] {
  return formatValue
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function specialMatchesFilters(
  sp: Special,
  spEpisodes: Episode[],
  options: {
    eraId: string;
    year: number | null;
    formatTokens: string[];
    mood: string;
    onlyFullAvailable: boolean;
    seriesGroup: string;
    normalizedQuery: string;
  }
): number | null {
  if (options.eraId && sp.era_id !== options.eraId) return null;
  if (
    options.formatTokens.length > 0 &&
    !options.formatTokens.some((token) => sp.ontology.format.includes(token))
  ) {
    return null;
  }
  if (options.mood && !sp.ontology.mood.includes(options.mood)) return null;
  if (options.onlyFullAvailable && !isOriginalFullPlayable(sp.availability_status)) {
    return null;
  }
  if (!matchesSpecialSeriesSegment(sp, options.seriesGroup)) {
    return null;
  }

  if (options.year) {
    const yearStr = String(options.year);
    const matchesYear =
      spEpisodes.some((ep) => ep.air_date.startsWith(yearStr)) ||
      (sp.start_date.slice(0, 4) <= yearStr && sp.end_date.slice(0, 4) >= yearStr);
    if (!matchesYear) return null;
  }

  if (options.normalizedQuery) {
    const score = scoreSearchMatch(options.normalizedQuery, {
      title: sp.title_ko,
      titleEn: spEpisodes.map((e) => e.title_en).filter(Boolean).join(' '),
      specialTitle: sp.title_ko,
      episodeTitles: spEpisodes.map((e) => e.title_ko),
      episodeNumbers: spEpisodes.flatMap((e) => [e.episode_number, e.global_number]),
      cast: Array.from(new Set(spEpisodes.flatMap((e) => e.cast_members))),
      guests: Array.from(new Set(spEpisodes.flatMap((e) => e.guests))),
      locations: Array.from(new Set(spEpisodes.flatMap((e) => e.filming_locations))),
      synopsis: `${sp.summary_ko} ${spEpisodes.map((e) => e.synopsis_ko).join(' ')}`,
      airDate: [sp.start_date, sp.end_date, ...spEpisodes.map((e) => e.air_date)].join(' '),
    });
    if (score <= 0) return null;
    return score;
  }

  return 0;
}

export function countMatchingSpecialsForScope(
  dataset: ArchiveDataset,
  scope: SpecialScopeFilter,
  filters: Pick<
    BrowseFilterState,
    'query' | 'eraId' | 'year' | 'format' | 'mood' | 'onlyFullAvailable'
  >,
  seriesGroup = 'all'
): number {
  const normalizedQuery = filters.query.trim().toLowerCase();
  const formatTokens = parseFormatTokens(filters.format);
  let count = 0;

  for (const sp of dataset.specials) {
    const isMulti = isMultiEpisodeSpecial(sp);
    if (scope === 'multi' && !isMulti) continue;
    if (scope === 'single' && isMulti) continue;

    const spEpisodes = getEpisodesForSpecial(sp.special_id, dataset);
    const score = specialMatchesFilters(sp, spEpisodes, {
      eraId: filters.eraId,
      year: filters.year,
      formatTokens,
      mood: filters.mood,
      onlyFullAvailable: filters.onlyFullAvailable,
      seriesGroup,
      normalizedQuery,
    });
    if (score !== null) count += 1;
  }

  return count;
}

function specialToUnit(
  special: Special,
  spEpisodes: Episode[],
  dataset: ArchiveDataset,
  episodesById: Map<string, Episode>
): SeriesEntryUnit | null {
  const resolution = resolveSpecialEntry(special, spEpisodes, dataset);
  const entryEpisode =
    resolution.entryEpisode ??
    (special.entry_episode_id ? episodesById.get(special.entry_episode_id) : undefined) ??
    spEpisodes[0];
  if (!entryEpisode) return null;

  const startYear = special.start_date?.slice(0, 4) ?? '';
  const endYear = special.end_date?.slice(0, 4) ?? '';
  const yearLabel =
    startYear && endYear
      ? startYear === endYear
        ? startYear
        : `${startYear}~${endYear}`
      : startYear || endYear || entryEpisode.air_date.slice(0, 4);

  return {
    kind: 'special',
    id: special.special_id,
    title_ko: special.title_ko,
    summary_ko: special.summary_ko || entryEpisode.synopsis_ko,
    availability_status: special.availability_status,
    yearLabel,
    castMembers: getSpecialCastMembers(special, spEpisodes),
    primaryFormat: special.ontology.format[0] ?? entryEpisode.ontology.format[0],
    viewingContexts:
      special.ontology.viewing_context.length > 0
        ? special.ontology.viewing_context
        : entryEpisode.ontology.viewing_context,
    eraId: special.era_id || entryEpisode.era_id,
    special,
    orderedArc: resolution.orderedArc.length > 0 ? resolution.orderedArc : [entryEpisode],
    entryEpisode,
    resolution,
  };
}

function compareSpecialsBySort(a: Special, b: Special, sort: BrowseSortMode): number {
  if (sort === 'newest') {
    if (b.start_date !== a.start_date) return b.start_date.localeCompare(a.start_date);
    if (b.end_date !== a.end_date) return b.end_date.localeCompare(a.end_date);
    return a.special_id.localeCompare(b.special_id);
  }
  if (sort === 'episode_count') {
    if (b.episode_count !== a.episode_count) return b.episode_count - a.episode_count;
    if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
    return a.special_id.localeCompare(b.special_id);
  }
  if (sort === 'availability') {
    const diff =
      AVAILABILITY_RANK[b.availability_status] - AVAILABILITY_RANK[a.availability_status];
    if (diff !== 0) return diff;
    if (b.episode_count !== a.episode_count) return b.episode_count - a.episode_count;
    return a.start_date.localeCompare(b.start_date);
  }
  if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
  return a.special_id.localeCompare(b.special_id);
}

export function SpecialsBrowseView({
  dataset,
  filters,
  urlMode,
  onFiltersChange,
  onOpenDetail,
  onOpenQueueSheet,
  seriesGroup,
  onSeriesGroupChange,
  onSwitchMode,
  otherTabMatchCount,
}: SpecialsBrowseViewProps) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [localSeriesGroup, setLocalSeriesGroup] = useState('all');

  const activeSeriesGroup = seriesGroup ?? localSeriesGroup;
  const setActiveSeriesGroup = (nextGroup: string) => {
    if (onSeriesGroupChange) {
      onSeriesGroupChange(nextGroup);
    } else {
      setLocalSeriesGroup(nextGroup);
    }
  };

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filters, activeSeriesGroup]);

  const tagLabelMap = useMemo(
    () => buildOntologyLabelMap(dataset.ontology),
    [dataset.ontology]
  );

  const { episodesById, episodesBySpecialId, multiTotalCount, singleTotalCount } = useMemo(() => {
    const epMap = new Map<string, Episode>();
    const epBySpMap = new Map<string, Episode[]>();
    let multiCount = 0;
    let singleCount = 0;

    for (const ep of dataset.episodes) {
      epMap.set(ep.episode_id, ep);
    }
    for (const sp of dataset.specials) {
      epBySpMap.set(sp.special_id, getEpisodesForSpecial(sp.special_id, dataset));
      if (isMultiEpisodeSpecial(sp)) {
        multiCount += 1;
      } else {
        singleCount += 1;
      }
    }
    return {
      episodesById: epMap,
      episodesBySpecialId: epBySpMap,
      multiTotalCount: multiCount,
      singleTotalCount: singleCount,
    };
  }, [dataset]);

  const normalizedQuery = filters.query.trim().toLowerCase();
  const formatTokens = useMemo(() => parseFormatTokens(filters.format), [filters.format]);

  const { filteredSpecialUnits, singleMatchesCount, allMatchesCount } = useMemo(() => {
    const scored: Array<{ special: Special; spEpisodes: Episode[]; score: number }> = [];
    let singleMatches = 0;
    let allMatches = 0;

    for (const sp of dataset.specials) {
      const spEpisodes = episodesBySpecialId.get(sp.special_id) ?? [];
      const score = specialMatchesFilters(sp, spEpisodes, {
        eraId: filters.eraId,
        year: filters.year,
        formatTokens,
        mood: filters.mood,
        onlyFullAvailable: filters.onlyFullAvailable,
        seriesGroup: activeSeriesGroup,
        normalizedQuery,
      });
      if (score === null) continue;

      allMatches += 1;
      const isMulti = isMultiEpisodeSpecial(sp);
      if (!isMulti) singleMatches += 1;

      if (filters.specialScope === 'multi' && !isMulti) continue;
      if (filters.specialScope === 'single' && isMulti) continue;

      scored.push({ special: sp, spEpisodes, score });
    }

    scored.sort((a, b) => {
      if (normalizedQuery && b.score !== a.score) {
        return b.score - a.score;
      }
      return compareSpecialsBySort(a.special, b.special, filters.sort);
    });

    const units: SeriesEntryUnit[] = [];
    for (const item of scored) {
      const unit = specialToUnit(item.special, item.spEpisodes, dataset, episodesById);
      if (unit) units.push(unit);
    }

    return {
      filteredSpecialUnits: units,
      singleMatchesCount: singleMatches,
      allMatchesCount: allMatches,
    };
  }, [
    activeSeriesGroup,
    dataset,
    episodesById,
    episodesBySpecialId,
    filters.eraId,
    filters.mood,
    filters.onlyFullAvailable,
    filters.sort,
    filters.specialScope,
    filters.year,
    formatTokens,
    normalizedQuery,
  ]);

  // Compute cross-tab episode match count if not provided by parent
  const computedEpisodeMatchCount = useMemo(() => {
    if (typeof otherTabMatchCount === 'number') return otherTabMatchCount;
    if (!normalizedQuery) return 0;

    let count = 0;
    for (const ep of dataset.episodes) {
      if (filters.onlyFullAvailable && !isOriginalFullPlayable(ep.youtube.availability_status)) {
        continue;
      }
      const spTitle = ep.special_id
        ? (dataset.specials.find((s) => s.special_id === ep.special_id)?.title_ko ?? '')
        : '';
      const score = scoreSearchMatch(normalizedQuery, {
        title: ep.title_ko,
        titleEn: ep.title_en,
        specialTitle: spTitle,
        episodeNumbers: [ep.episode_number],
        globalNumber: ep.global_number,
        cast: ep.cast_members,
        guests: ep.guests,
        locations: ep.filming_locations,
        synopsis: ep.synopsis_ko,
        airDate: ep.air_date,
      });
      if (score > 0) count += 1;
    }
    return count;
  }, [dataset.episodes, dataset.specials, filters.onlyFullAvailable, normalizedQuery, otherTabMatchCount]);

  const totalItems = filteredSpecialUnits.length;
  const visibleSpecials = filteredSpecialUnits.slice(0, visibleCount);
  const hasMore = totalItems > visibleCount;

  const hasActiveFilters = Boolean(
    filters.query.trim() ||
      filters.eraId ||
      filters.year !== null ||
      filters.format ||
      filters.mood ||
      filters.onlyFullAvailable ||
      filters.specialScope !== 'multi' ||
      activeSeriesGroup !== 'all' ||
      filters.sort !== 'chronological'
  );

  const updateFilter = <K extends keyof BrowseFilterState>(
    key: K,
    value: BrowseFilterState[K]
  ) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  const handleResetFilters = () => {
    setActiveSeriesGroup('all');
    onFiltersChange({
      query: '',
      eraId: '',
      year: null,
      format: '',
      mood: '',
      onlyFullAvailable: false,
      specialScope: 'multi',
      sort: 'chronological',
    });
  };

  const activeMoodLabel = filters.mood ? (tagLabelMap.get(filters.mood) ?? filters.mood) : null;
  const activeFormatLabel = useMemo(() => {
    if (formatTokens.length === 0) return null;
    if (
      formatTokens.length === 2 &&
      formatTokens.includes('long_project') &&
      formatTokens.includes('travel_variety')
    ) {
      return '장기 도전 · 해외 특집';
    }
    return formatTokens
      .map((id) => FORMAT_META[id]?.labelKo ?? tagLabelMap.get(id) ?? id)
      .join(' · ');
  }, [formatTokens, tagLabelMap]);

  const showExpandSingleBanner =
    filters.specialScope === 'multi' &&
    totalItems > 0 &&
    singleMatchesCount > 0 &&
    Boolean(
      normalizedQuery ||
        filters.format ||
        filters.mood ||
        filters.eraId ||
        activeSeriesGroup !== 'all'
    );

  return (
    <section
      data-testid="browse-grid-view"
      className="px-3 sm:px-8 lg:px-12 pt-4 sm:pt-6 pb-10 max-w-[1600px] mx-auto space-y-4"
    >
      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[rgba(245,242,235,0.10)]">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-extrabold tracking-[0.14em] text-[#E50914] uppercase">
            기획 시리즈 · 연작 아크
          </p>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
              특집 컬렉션
            </h1>
            <span className="text-[12.5px] sm:text-[13.5px] font-bold text-[#9A9A9A] tabular-nums">
              {totalItems}편
            </span>
          </div>
          <p className="text-[12.5px] text-[#A0A0A0] leading-relaxed">
            여러 주에 걸쳐 이어진 대표 기획 시리즈를 아크 단위로 묶어 1화부터 정주행합니다.
          </p>
        </div>

        {/* Search context + Cross-Tab Switcher */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {filters.query.trim() && (
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[4px] bg-[#1D1D1D] text-[12px] text-[#D2D2D2]">
              <span>
                &ldquo;<strong className="text-[#F5F2EB]">{filters.query.trim()}</strong>&rdquo;
              </span>
              <button
                type="button"
                onClick={() => updateFilter('query', '')}
                aria-label="검색어 지우기"
                className="w-5 h-5 rounded-full bg-[#2C2C2C] hover:bg-[#3A3A3A] flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {normalizedQuery && computedEpisodeMatchCount > 0 && onSwitchMode && (
            <button
              type="button"
              onClick={() => onSwitchMode('episodes')}
              data-testid="cross-tab-switch-episodes"
              className="min-h-[32px] px-3 rounded-full bg-[#242424] hover:bg-[#323232] border border-[rgba(245,242,235,0.16)] text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>전체 회차에서도 {computedEpisodeMatchCount}화 검색됨</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#E50914]" />
            </button>
          )}
        </div>
      </div>

      {/* Series Lineage / Category Segments (Distinct from Episodes Timeline Strip) */}
      <div className="space-y-2.5">
        <div
          role="group"
          aria-label="특집 시리즈 계보 분류"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
        >
          {SPECIAL_LINEAGE_SEGMENTS.map((seg) => {
            const active = activeSeriesGroup === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setActiveSeriesGroup(seg.id)}
                data-testid={`special-lineage-${seg.id}`}
                aria-pressed={active}
                className={`min-h-[34px] px-3.5 rounded-[4px] text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                  active
                    ? 'bg-[#E50914] border-[#E50914] text-white'
                    : 'bg-[#191919] border-[rgba(245,242,235,0.10)] text-[#C8C8C8] hover:bg-[#252525] hover:text-white'
                }`}
              >
                {seg.label}
              </button>
            );
          })}
        </div>

        {/* Scope Pills + Active Tag Badges + Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 pb-2 border-b border-[rgba(245,242,235,0.08)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="특집 구성 구분"
              className="inline-flex flex-wrap items-center gap-1"
            >
              {(
                [
                  {
                    id: 'multi',
                    label: `연작 2화+ (${multiTotalCount})`,
                    testId: 'special-scope-multi',
                  },
                  {
                    id: 'single',
                    label: `단편 특집 (${singleTotalCount})`,
                    testId: 'special-scope-single',
                  },
                  {
                    id: 'all',
                    label: `전체 ${dataset.specials.length}편`,
                    testId: 'special-scope-all',
                  },
                ] as Array<{ id: SpecialScopeFilter; label: string; testId: string }>
              ).map((scope) => {
                const active = filters.specialScope === scope.id;
                return (
                  <button
                    key={scope.id}
                    type="button"
                    onClick={() => updateFilter('specialScope', scope.id)}
                    data-testid={scope.testId}
                    aria-pressed={active}
                    className={`min-h-[32px] px-3 rounded-full text-[11.5px] sm:text-[12px] font-bold transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#F5F2EB] text-[#141414]'
                        : 'bg-[#1D1D1D] text-[#D2D2D2] hover:bg-[#2C2C2C] hover:text-white'
                    }`}
                  >
                    {scope.label}
                  </button>
                );
              })}
            </div>

            {activeFormatLabel && (
              <span
                data-testid="active-format-filter-badge"
                className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-[#2A2A2A] border border-[rgba(245,242,235,0.18)] text-[#F5F2EB] text-[11.5px] font-bold"
              >
                <span>#{activeFormatLabel}</span>
                <button
                  type="button"
                  onClick={() => updateFilter('format', '')}
                  aria-label="장르 필터 해제"
                  className="hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}

            {activeMoodLabel && (
              <span
                data-testid="active-mood-filter-badge"
                className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full bg-[#E50914] text-white text-[11.5px] font-bold"
              >
                <span>#{activeMoodLabel}</span>
                <button
                  type="button"
                  onClick={() => updateFilter('mood', '')}
                  aria-label="분위기 필터 해제"
                  data-testid="clear-mood-filter-btn"
                  className="hover:opacity-80 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            )}
          </div>

          {/* Tight 2-col Selects & Toggles on <sm, inline flex on sm+ */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
            <select
              aria-label="시대 선택"
              value={filters.eraId}
              onChange={(e) => updateFilter('eraId', e.target.value)}
              className="min-h-[34px] w-full sm:w-auto px-2.5 rounded-[4px] bg-[#1E1E1E] text-[#E5E5E5] text-[12px] font-semibold border-b border-[rgba(245,242,235,0.14)] focus:outline-none focus:border-[#F5F2EB]/60 cursor-pointer"
            >
              <option value="">전체 시대</option>
              {dataset.eras.map((era) => (
                <option key={era.era_id} value={era.era_id}>
                  {era.short_label}
                </option>
              ))}
            </select>

            <select
              aria-label="정렬 기준"
              value={filters.sort}
              onChange={(e) => updateFilter('sort', e.target.value as BrowseSortMode)}
              className="min-h-[34px] w-full sm:w-auto px-2.5 rounded-[4px] bg-[#1E1E1E] text-[#E5E5E5] text-[12px] font-semibold border-b border-[rgba(245,242,235,0.14)] focus:outline-none focus:border-[#F5F2EB]/60 cursor-pointer"
            >
              <option value="chronological">방영순</option>
              <option value="newest">최신순</option>
              <option value="episode_count">화수 많은 순</option>
              <option value="availability">재생 가능순</option>
            </select>

            <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => updateFilter('onlyFullAvailable', !filters.onlyFullAvailable)}
                data-testid="toggle-only-full"
                aria-pressed={filters.onlyFullAvailable}
                className={`flex-1 sm:flex-none min-h-[34px] px-2.5 sm:px-3 rounded-[4px] text-[11.5px] sm:text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  filters.onlyFullAvailable
                    ? 'bg-[#46D369] text-[#141414]'
                    : 'bg-[#1E1E1E] text-[#D2D2D2] hover:bg-[#2C2C2C] hover:text-white'
                }`}
              >
                원본 완편만
              </button>

              <button
                type="button"
                onClick={handleResetFilters}
                data-testid="reset-filters-btn"
                disabled={!hasActiveFilters}
                aria-label="필터 초기화"
                className="min-h-[34px] px-2.5 rounded-[4px] bg-[#1E1E1E] hover:bg-[#2C2C2C] disabled:opacity-40 text-[#D2D2D2] text-[11.5px] sm:text-[12px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer disabled:cursor-default whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>초기화</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 1-Click Banner to include Single-Episode Specials when filtered multi also has single matches */}
      {showExpandSingleBanner && (
        <div
          data-testid="specials-expand-single-banner"
          className="rounded-[5px] bg-[#1B1B1B] border border-[rgba(245,242,235,0.12)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]"
        >
          <span className="text-[#C8C8C8] inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
            <span>
              단편 특집 <strong className="text-white tabular-nums">{singleMatchesCount}편</strong>도
              조건에 맞습니다.
            </span>
          </span>
          <button
            type="button"
            onClick={() => updateFilter('specialScope', 'all')}
            data-testid="expand-to-all-specials-btn"
            className="min-h-[30px] px-3 rounded-[4px] bg-[#2B2B2B] hover:bg-[#3A3A3A] text-[#F5F2EB] font-bold transition-colors cursor-pointer whitespace-nowrap"
          >
            단편 특집 포함 전체({dataset.specials.length}편)에서 보기
          </button>
        </div>
      )}

      {/* Results Grid (Wide Editorial Series Arc Cards: 1/2/3 cols) */}
      {totalItems === 0 ? (
        <div className="rounded-lg bg-[#181818] border border-[rgba(245,242,235,0.08)] p-10 text-center space-y-3">
          <p className="text-[15px] font-bold text-white">조건에 맞는 특집이 없습니다.</p>
          <p className="text-[13px] text-[#808080]">
            {filters.specialScope !== 'all' && allMatchesCount > 0
              ? `단편 특집을 포함한 전체 범위에는 ${allMatchesCount}편이 있습니다.`
              : '검색어나 필터를 초기화하면 전체 무한도전 특집 컬렉션을 다시 볼 수 있습니다.'}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {filters.specialScope !== 'all' && allMatchesCount > 0 && (
              <button
                type="button"
                onClick={() => updateFilter('specialScope', 'all')}
                data-testid="empty-expand-to-all-btn"
                className="min-h-[40px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[13px] font-extrabold cursor-pointer"
              >
                단편 특집 포함 전체({dataset.specials.length}편)에서 보기
              </button>
            )}
            <button
              type="button"
              onClick={handleResetFilters}
              className="min-h-[40px] px-4 rounded-[4px] bg-white text-[#141414] text-[13px] font-extrabold cursor-pointer"
            >
              필터 초기화
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="browse-specials-list"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5"
        >
          {visibleSpecials.map((unit) => (
            <SpecialSeriesCard
              key={unit.id}
              unit={unit}
              dataset={dataset}
              urlMode={urlMode}
              onOpenDetail={onOpenDetail}
              onOpenQueueSheet={onOpenQueueSheet}
            />
          ))}
        </div>
      )}

      {/* Load More Pagination */}
      {hasMore && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            data-testid="browse-load-more-btn"
            className="min-h-[44px] px-6 rounded-[4px] bg-[#262626] hover:bg-[#343434] text-white text-[13px] font-bold transition-colors cursor-pointer tabular-nums"
          >
            더 보기 ({totalItems - visibleCount}편 남음)
          </button>
        </div>
      )}
    </section>
  );
}

export default SpecialsBrowseView;
