import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, RotateCcw, X } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  BrowseFilterState,
  BrowseSortMode,
  Episode,
  Era,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { scoreSearchMatch } from '../lib/atlasData';
import { isOriginalFullPlayable } from '../lib/seriesEntry';
import { buildOntologyLabelMap } from '../lib/formatters';
import { FORMAT_META } from './BrandAssets';
import { BrowseTimelineStrip } from './BrowseTimelineStrip';
import { EpisodeGuideRow } from './EpisodeGuideRow';
import { SpecialsBrowseView, countMatchingSpecialsForScope } from './SpecialsBrowseView';

export interface BrowseGridViewProps {
  dataset: ArchiveDataset;
  mode: 'specials' | 'episodes';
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

export const DEFAULT_BROWSE_FILTERS: BrowseFilterState = {
  query: '',
  eraId: '',
  year: null,
  format: '',
  mood: '',
  onlyFullAvailable: false,
  specialScope: 'multi',
  sort: 'chronological',
};

const PAGE_SIZE = 30;

const AVAILABILITY_RANK: Record<AvailabilityStatus, number> = {
  full_available: 4,
  segmented_only: 3,
  partial_available: 2,
  unavailable_on_youtube: 1,
};

const EPISODE_ERA_QUICK_PILLS: Array<{ id: string; label: string }> = [
  { id: '', label: '전체' },
  { id: 'era-1-reckless', label: '1기 무모한' },
  { id: 'era-2-unreasonable', label: '2기 무리한·퀴즈' },
  { id: 'era-3-early-classic', label: '3기 초기 도약' },
  { id: 'era-4-golden-6', label: '4기 황금기' },
  { id: 'era-5-10th-anniv', label: '5기 10주년' },
  { id: 'era-6-late-finale', label: '6기 후기·종영' },
];

function parseFormatTokens(formatValue: string): string[] {
  return formatValue
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function compareEpisodesBySort(a: Episode, b: Episode, sort: BrowseSortMode): number {
  if (sort === 'newest') {
    return b.global_number - a.global_number;
  }
  if (sort === 'episode_count') {
    return b.youtube.parts.length - a.youtube.parts.length || a.global_number - b.global_number;
  }
  if (sort === 'availability') {
    return (
      AVAILABILITY_RANK[b.youtube.availability_status] -
        AVAILABILITY_RANK[a.youtube.availability_status] || a.global_number - b.global_number
    );
  }
  return a.global_number - b.global_number;
}

export function EpisodesGuideView({
  dataset,
  filters,
  urlMode,
  onFiltersChange,
  onOpenDetail,
  onOpenQueueSheet,
  onSwitchMode,
  otherTabMatchCount,
}: Omit<BrowseGridViewProps, 'mode' | 'seriesGroup' | 'onSeriesGroupChange'>) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filters]);

  const tagLabelMap = useMemo(
    () => buildOntologyLabelMap(dataset.ontology),
    [dataset.ontology]
  );

  const genreOptions = useMemo(() => {
    const axisFormats = dataset.ontology.axes?.format ?? [];
    if (axisFormats.length > 0) {
      return axisFormats.map((item) => ({
        id: item.id,
        label: FORMAT_META[item.id]?.shortKo ?? item.label_ko,
      }));
    }
    return Object.entries(FORMAT_META).map(([id, meta]) => ({
      id,
      label: meta.shortKo,
    }));
  }, [dataset.ontology.axes?.format]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const ep of dataset.episodes) {
      const y = Number(ep.air_date.slice(0, 4));
      if (Number.isFinite(y) && y > 0) years.add(y);
    }
    return [...years].sort((a, b) => a - b);
  }, [dataset.episodes]);

  const { specialsById, erasById } = useMemo(() => {
    const spMap = new Map<string, Special>();
    const eraMap = new Map<string, Era>();
    for (const sp of dataset.specials) spMap.set(sp.special_id, sp);
    for (const era of dataset.eras) eraMap.set(era.era_id, era);
    return { specialsById: spMap, erasById: eraMap };
  }, [dataset.eras, dataset.specials]);

  const normalizedQuery = filters.query.trim().toLowerCase();
  const formatTokens = useMemo(() => parseFormatTokens(filters.format), [filters.format]);

  const filteredEpisodes = useMemo(() => {
    const scored: Array<{ episode: Episode; score: number }> = [];

    for (const ep of dataset.episodes) {
      if (filters.eraId && ep.era_id !== filters.eraId) continue;
      if (filters.year && !ep.air_date.startsWith(String(filters.year))) continue;
      if (
        formatTokens.length > 0 &&
        !formatTokens.some((token) => ep.ontology.format.includes(token))
      ) {
        continue;
      }
      if (filters.mood && !ep.ontology.mood.includes(filters.mood)) continue;
      if (filters.onlyFullAvailable && !isOriginalFullPlayable(ep.youtube.availability_status)) {
        continue;
      }

      let score = 0;
      if (normalizedQuery) {
        const spTitle = ep.special_id ? (specialsById.get(ep.special_id)?.title_ko ?? '') : '';
        score = scoreSearchMatch(normalizedQuery, {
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
        if (score <= 0) continue;
      }

      scored.push({ episode: ep, score });
    }

    scored.sort((a, b) => {
      if (normalizedQuery && b.score !== a.score) {
        return b.score - a.score;
      }
      return compareEpisodesBySort(a.episode, b.episode, filters.sort);
    });

    return scored.map((item) => item.episode);
  }, [
    dataset.episodes,
    filters.eraId,
    filters.mood,
    filters.onlyFullAvailable,
    filters.sort,
    filters.year,
    formatTokens,
    normalizedQuery,
    specialsById,
  ]);

  const computedSpecialMatchCount = useMemo(() => {
    if (typeof otherTabMatchCount === 'number') return otherTabMatchCount;
    if (!normalizedQuery) return 0;
    return countMatchingSpecialsForScope(dataset, 'all', {
      query: filters.query,
      eraId: '',
      year: null,
      format: '',
      mood: '',
      onlyFullAvailable: filters.onlyFullAvailable,
    });
  }, [dataset, filters.onlyFullAvailable, filters.query, normalizedQuery, otherTabMatchCount]);

  const totalItems = filteredEpisodes.length;
  const visibleEpisodes = filteredEpisodes.slice(0, visibleCount);
  const hasMore = totalItems > visibleCount;

  const hasActiveFilters = Boolean(
    filters.query.trim() ||
      filters.eraId ||
      filters.year !== null ||
      filters.format ||
      filters.mood ||
      filters.onlyFullAvailable ||
      filters.sort !== 'chronological'
  );

  const updateFilter = <K extends keyof BrowseFilterState>(
    key: K,
    value: BrowseFilterState[K]
  ) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  const handleResetFilters = () => {
    onFiltersChange({ ...DEFAULT_BROWSE_FILTERS });
  };

  const activeMoodLabel = filters.mood ? (tagLabelMap.get(filters.mood) ?? filters.mood) : null;

  return (
    <section
      data-testid="browse-grid-view"
      className="px-3 sm:px-8 lg:px-12 pt-4 sm:pt-6 pb-10 max-w-[1600px] mx-auto space-y-4"
    >
      {/* Editorial Broadcast Schedule Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-3 border-b border-[rgba(245,242,235,0.10)]">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] font-extrabold tracking-[0.14em] text-[#B3B3B3] uppercase">
            방송 편성표 · 2005–2018
          </p>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-xl sm:text-3xl font-black text-[#F5F2EB] tracking-tight">
              전체 회차 편성표
            </h1>
            <span className="text-[12.5px] sm:text-[13.5px] font-bold text-[#9A9A9A] tabular-nums">
              {totalItems}개
            </span>
          </div>
          <p className="text-[12.5px] text-[#A0A0A0] leading-relaxed">
            1화 무모한 도전부터 616화 종영까지 단편·방영순 회차를 날짜·출연진·원본 파트별로 찾습니다.
          </p>
        </div>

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

          {normalizedQuery && computedSpecialMatchCount > 0 && onSwitchMode && (
            <button
              type="button"
              onClick={() => onSwitchMode('specials')}
              data-testid="cross-tab-switch-specials"
              className="min-h-[32px] px-3 rounded-full bg-[#242424] hover:bg-[#323232] border border-[rgba(245,242,235,0.16)] text-[12px] font-bold text-[#F5F2EB] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>특집에서도 {computedSpecialMatchCount}편 검색됨</span>
              <ArrowRight className="w-3.5 h-3.5 text-[#E50914]" />
            </button>
          )}
        </div>
      </div>

      {/* Exclusive 2005–2018 Broadcast Year Strip + 6-Era Quick Jump Pills */}
      <div className="space-y-2.5">
        <BrowseTimelineStrip
          dataset={dataset}
          selectedYear={filters.year}
          selectedEraId={filters.eraId}
          onSelectYear={(year) => onFiltersChange({ ...filters, year, eraId: '' })}
        />

        {/* 6-Era Quick Jump Pills */}
        <div
          role="group"
          aria-label="기수별 빠른 이동"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
        >
          {EPISODE_ERA_QUICK_PILLS.map((eraPill) => {
            const active = filters.eraId === eraPill.id && filters.year === null;
            return (
              <button
                key={eraPill.id || 'all-eras'}
                type="button"
                data-testid={`episode-era-pill-${eraPill.id || 'all'}`}
                onClick={() =>
                  onFiltersChange({
                    ...filters,
                    eraId: active && eraPill.id !== '' ? '' : eraPill.id,
                    year: null,
                  })
                }
                aria-pressed={active}
                className={`min-h-[32px] px-3 rounded-full text-[11.5px] sm:text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#F5F2EB] text-[#141414]'
                    : 'bg-[#1C1C1C] text-[#D2D2D2] hover:bg-[#2A2A2A] hover:text-white'
                }`}
              >
                {eraPill.label}
              </button>
            );
          })}
        </div>

        {/* Filter Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
          {activeMoodLabel && (
            <div className="flex flex-wrap items-center gap-1.5">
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
            </div>
          )}

          {/* Tight 2-col Selects & Toggles on <sm, inline flex on sm+ */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2">
            <select
              aria-label="연도 선택"
              value={filters.year !== null ? String(filters.year) : ''}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  year: e.target.value ? Number(e.target.value) : null,
                  eraId: '',
                })
              }
              className="min-h-[34px] w-full sm:w-auto px-2.5 rounded-[4px] bg-[#1E1E1E] text-[#E5E5E5] text-[12px] font-semibold border-b border-[rgba(245,242,235,0.14)] focus:outline-none focus:border-[#F5F2EB]/60 cursor-pointer tabular-nums"
            >
              <option value="">전체 연도</option>
              {availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  {y}년
                </option>
              ))}
            </select>

            <select
              aria-label="정렬 기준"
              value={filters.sort}
              onChange={(e) => updateFilter('sort', e.target.value as BrowseSortMode)}
              className="min-h-[34px] w-full sm:w-auto px-2.5 rounded-[4px] bg-[#1E1E1E] text-[#E5E5E5] text-[12px] font-semibold border-b border-[rgba(245,242,235,0.14)] focus:outline-none focus:border-[#F5F2EB]/60 cursor-pointer"
            >
              <option value="chronological">1화부터</option>
              <option value="newest">최신화부터</option>
              <option value="episode_count">파트 많은 순</option>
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

        {/* Genre / Theme Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 border-b border-[rgba(245,242,235,0.08)]">
          <span className="text-[11px] font-semibold text-[#808080] shrink-0 mr-1">장르</span>
          <button
            type="button"
            onClick={() => updateFilter('format', '')}
            aria-pressed={filters.format === ''}
            className={`min-h-[30px] px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              filters.format === ''
                ? 'bg-[#E50914] text-white'
                : 'bg-[#1C1C1C] text-[#B3B3B3] hover:bg-[#2A2A2A] hover:text-white'
            }`}
          >
            전체
          </button>
          {genreOptions.map((genre) => {
            const active = formatTokens.includes(genre.id);
            return (
              <button
                key={genre.id}
                type="button"
                onClick={() => updateFilter('format', active && formatTokens.length === 1 ? '' : genre.id)}
                data-testid={`genre-chip-${genre.id}`}
                aria-pressed={active}
                className={`min-h-[30px] px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#E50914] text-white'
                    : 'bg-[#1C1C1C] text-[#B3B3B3] hover:bg-[#2A2A2A] hover:text-white'
                }`}
              >
                {genre.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Horizontal Broadcast Schedule List */}
      {totalItems === 0 ? (
        <div className="rounded-lg bg-[#181818] border border-[rgba(245,242,235,0.08)] p-10 text-center space-y-3">
          <p className="text-[15px] font-bold text-white">조건에 맞는 회차가 없습니다.</p>
          <p className="text-[13px] text-[#808080]">
            검색어나 연도·시대 필터를 초기화하면 전체 616화 편성표를 다시 볼 수 있습니다.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="min-h-[40px] px-4 rounded-[4px] bg-white text-[#141414] text-[13px] font-extrabold cursor-pointer"
          >
            필터 초기화
          </button>
        </div>
      ) : (
        <div
          data-testid="browse-episodes-list"
          className="flex flex-col divide-y divide-[rgba(245,242,235,0.08)] bg-[#161616] rounded-[6px] border border-[rgba(245,242,235,0.08)] overflow-hidden"
        >
          {visibleEpisodes.map((ep) => (
            <EpisodeGuideRow
              key={ep.episode_id}
              episode={ep}
              special={ep.special_id ? specialsById.get(ep.special_id) : undefined}
              era={erasById.get(ep.era_id)}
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
            더 보기 ({totalItems - visibleCount}개 남음)
          </button>
        </div>
      )}
    </section>
  );
}

export function BrowseGridView(props: BrowseGridViewProps) {
  if (props.mode === 'specials') {
    return (
      <SpecialsBrowseView
        dataset={props.dataset}
        filters={props.filters}
        urlMode={props.urlMode}
        onFiltersChange={props.onFiltersChange}
        onOpenDetail={props.onOpenDetail}
        onOpenQueueSheet={props.onOpenQueueSheet}
        seriesGroup={props.seriesGroup}
        onSeriesGroupChange={props.onSeriesGroupChange}
        onSwitchMode={props.onSwitchMode}
        otherTabMatchCount={props.otherTabMatchCount}
      />
    );
  }

  return (
    <EpisodesGuideView
      dataset={props.dataset}
      filters={props.filters}
      urlMode={props.urlMode}
      onFiltersChange={props.onFiltersChange}
      onOpenDetail={props.onOpenDetail}
      onOpenQueueSheet={props.onOpenQueueSheet}
      onSwitchMode={props.onSwitchMode}
      otherTabMatchCount={props.otherTabMatchCount}
    />
  );
}

export default BrowseGridView;
