import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  ListVideo,
  Play,
  RotateCcw,
  Search,
  Tv,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  OntologyAxisKey,
  Special,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getEntryEpisodeForSpecial, getEpisodesForSpecial, getPlaylistById } from '../lib/dataLoader';
import { buildOrderedSpecialArc, getSpecialCastMembers } from '../lib/seriesEntry';
import { isOriginalFullStatus } from '../lib/tasteEngine';
import { buildSpecialLinkPlan, buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import {
  getEpisodeWatchStatus,
  getWatchedEpisodeIdSet,
  getWatchedPartKeySet,
  isEpisodeBookmarked,
} from '../lib/watchStore';
import ArchiveStructureViz from './ArchiveStructureViz';
import EpisodeCard, {
  AvailabilityBadge,
  buildOntologyLabelMap,
  formatDurationKo,
} from './EpisodeCard';
import OntologyGraphView from './OntologyGraphView';
import SpecialArcVisualizer from './SpecialArcVisualizer';
import {
  SpecialThumbnailCollage,
  ThumbnailImage,
  getEpisodeThumbnailUrls,
} from './ThumbnailImage';
import XAxisArchiveTimeline from './XAxisArchiveTimeline';

export type ExploreViewMode = 'specials' | 'episodes' | 'structure' | 'ontology';
export type SpecialScopeFilter = 'all' | 'multi' | 'single';
export type SpecialSortMode = 'chronological' | 'newest' | 'episode_count' | 'availability';

export interface ExploreFilterState {
  viewMode: ExploreViewMode;
  query: string;
  eraId: string;
  year?: number | null;
  format: string;
  themes: string;
  members_focus: string;
  mood: string;
  viewing_context: string;
  intensity: string;
  onlyFullAvailable: boolean;
  onlyUnwatched: boolean;
  onlyBookmarked: boolean;
  specialScope?: SpecialScopeFilter;
  specialSort?: SpecialSortMode;
}

export const DEFAULT_EXPLORE_FILTERS: ExploreFilterState = {
  viewMode: 'specials',
  query: '',
  eraId: '',
  year: null,
  format: '',
  themes: '',
  members_focus: '',
  mood: '',
  viewing_context: '',
  intensity: '',
  onlyFullAvailable: false,
  onlyUnwatched: false,
  onlyBookmarked: false,
  specialScope: 'all',
  specialSort: 'chronological',
};

interface OntologyExplorerProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  filters: ExploreFilterState;
  onFiltersChange: (next: ExploreFilterState) => void;
  onOpenDetail: (episode: Episode) => void;
  onToggleWatched: (episode: Episode) => void;
  onToggleBookmark: (episodeId: string) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const PAGE_SIZE = 30;

const AXIS_SECTIONS: Array<{ key: OntologyAxisKey; title: string; subtitle: string }> = [
  { key: 'format', title: '장르 · 포맷', subtitle: '추격전, 가요제, 무한상사, 장기 프로젝트 등' },
  { key: 'themes', title: '소재 · 테마', subtitle: '두뇌싸움, 레트로, 패러디, 먹방, 역사' },
  { key: 'members_focus', title: '핵심 멤버 · 조합', subtitle: '하와수, 사기꾼 라인, 개인 활약 및 단체 케미' },
  { key: 'mood', title: '분위기 · 감성', subtitle: '도파민, 밥친구, 대환장 병맛, 감동, 추억' },
  { key: 'viewing_context', title: '시청 상황 · 호흡', subtitle: '단발 1화, 주말 정주행, 새벽, 입문 추천' },
  { key: 'intensity', title: '몰입도', subtitle: '틀어두기 좋음부터 고몰입 추리까지' },
];

function matchesOntologyFilters(
  ontology: Episode['ontology'],
  filters: ExploreFilterState
): boolean {
  if (filters.format && !ontology.format.includes(filters.format)) return false;
  if (filters.themes && !ontology.themes.includes(filters.themes)) return false;
  if (filters.members_focus && !ontology.members_focus.includes(filters.members_focus)) return false;
  if (filters.mood && !ontology.mood.includes(filters.mood)) return false;
  if (filters.viewing_context && !ontology.viewing_context.includes(filters.viewing_context)) {
    return false;
  }
  if (filters.intensity && ontology.intensity !== filters.intensity) return false;
  return true;
}

export default function OntologyExplorer({
  dataset,
  watchState,
  urlMode,
  filters,
  onFiltersChange,
  onOpenDetail,
  onToggleWatched,
  onToggleBookmark,
  onOpenQueueSheet,
}: OntologyExplorerProps) {
  const [showFilters, setShowFilters] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expandedSpecialId, setExpandedSpecialId] = useState<string | null>(null);
  const [specialScope, setSpecialScope] = useState<SpecialScopeFilter>(
    filters.specialScope ?? 'all'
  );
  const [specialSort, setSpecialSort] = useState<SpecialSortMode>(
    filters.specialSort ?? 'chronological'
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filters, specialScope, specialSort]);

  useEffect(() => {
    if (filters.specialScope !== undefined) {
      setSpecialScope(filters.specialScope);
    }
  }, [filters.specialScope]);

  useEffect(() => {
    if (filters.specialSort !== undefined) {
      setSpecialSort(filters.specialSort);
    }
  }, [filters.specialSort]);

  const tagLabelMap = useMemo(() => buildOntologyLabelMap(dataset.ontology), [dataset.ontology]);
  const eraById = useMemo(
    () => new Map(dataset.eras.map((e) => [e.era_id, e])),
    [dataset.eras]
  );
  const specialById = useMemo(
    () => new Map(dataset.specials.map((s) => [s.special_id, s])),
    [dataset.specials]
  );
  const watchedSet = useMemo(() => getWatchedEpisodeIdSet(watchState), [watchState]);
  const watchedPartKeySet = useMemo(() => getWatchedPartKeySet(watchState), [watchState]);

  const activeAxisFilterCount = useMemo(() => {
    let count = 0;
    if (filters.eraId) count += 1;
    if (filters.year) count += 1;
    if (filters.format) count += 1;
    if (filters.themes) count += 1;
    if (filters.members_focus) count += 1;
    if (filters.mood) count += 1;
    if (filters.viewing_context) count += 1;
    if (filters.intensity) count += 1;
    return count;
  }, [filters]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const ep of dataset.episodes) {
      const y = Number(ep.air_date.slice(0, 4));
      if (Number.isFinite(y) && y > 0) years.add(y);
    }
    return [...years].sort((a, b) => a - b);
  }, [dataset.episodes]);

  const normalizedQuery = filters.query.trim().toLowerCase();

  // Filtered Episodes
  const filteredEpisodes = useMemo(() => {
    return dataset.episodes.filter((ep) => {
      if (filters.eraId && ep.era_id !== filters.eraId) return false;
      if (filters.year && !ep.air_date.startsWith(String(filters.year))) return false;
      if (!matchesOntologyFilters(ep.ontology, filters)) return false;
      if (filters.onlyFullAvailable && !isOriginalFullStatus(ep.youtube.availability_status)) {
        return false;
      }
      if (filters.onlyUnwatched && getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched') {
        return false;
      }
      if (filters.onlyBookmarked && !isEpisodeBookmarked(watchState, ep.episode_id)) {
        return false;
      }

      if (normalizedQuery) {
        const spTitle = ep.special_id ? specialById.get(ep.special_id)?.title_ko ?? '' : '';
        const haystack = [
          ep.title_ko,
          ep.title_en,
          ep.synopsis_ko,
          spTitle,
          String(ep.episode_number),
          String(ep.global_number),
          ep.air_date,
          ...ep.cast_members,
          ...ep.guests,
          ...ep.filming_locations,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }

      return true;
    });
  }, [dataset.episodes, filters, normalizedQuery, specialById, watchState]);

  // Filtered & Sorted Specials
  const filteredSpecials = useMemo(() => {
    const matched = dataset.specials.filter((sp) => {
      if (specialScope === 'multi' && sp.episode_count < 2) return false;
      if (specialScope === 'single' && sp.episode_count !== 1) return false;
      if (filters.eraId && sp.era_id !== filters.eraId) return false;
      if (!matchesOntologyFilters(sp.ontology, filters)) return false;
      if (filters.onlyFullAvailable && !isOriginalFullStatus(sp.availability_status)) {
        return false;
      }

      const spEpisodes = getEpisodesForSpecial(sp.special_id, dataset);
      if (filters.year) {
        const yearStr = String(filters.year);
        const matchesYear =
          spEpisodes.some((ep) => ep.air_date.startsWith(yearStr)) ||
          (sp.start_date.slice(0, 4) <= yearStr && sp.end_date.slice(0, 4) >= yearStr);
        if (!matchesYear) return false;
      }
      if (filters.onlyUnwatched) {
        const hasUnwatched = spEpisodes.some(
          (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) !== 'watched'
        );
        if (!hasUnwatched) return false;
      }
      if (filters.onlyBookmarked) {
        const hasBookmarked = spEpisodes.some((ep) =>
          isEpisodeBookmarked(watchState, ep.episode_id)
        );
        if (!hasBookmarked) return false;
      }

      if (normalizedQuery) {
        const epText = spEpisodes
          .map((e) =>
            [
              e.title_ko,
              e.title_en,
              ...e.guests,
              ...e.cast_members,
              ...e.filming_locations,
            ].join(' ')
          )
          .join(' ');
        const haystack = `${sp.title_ko} ${sp.summary_ko} ${sp.start_date} ${sp.end_date} ${epText}`.toLowerCase();
        if (!haystack.includes(normalizedQuery)) return false;
      }

      return true;
    });

    const sorted = [...matched];
    if (specialSort === 'newest') {
      sorted.sort((a, b) => {
        if (b.start_date !== a.start_date) return b.start_date.localeCompare(a.start_date);
        if (b.end_date !== a.end_date) return b.end_date.localeCompare(a.end_date);
        return a.special_id.localeCompare(b.special_id);
      });
    } else if (specialSort === 'episode_count') {
      sorted.sort((a, b) => {
        if (b.episode_count !== a.episode_count) return b.episode_count - a.episode_count;
        if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
        return a.special_id.localeCompare(b.special_id);
      });
    } else if (specialSort === 'availability') {
      const rank: Record<Special['availability_status'], number> = {
        full_available: 4,
        segmented_only: 3,
        partial_available: 2,
        unavailable_on_youtube: 1,
      };
      sorted.sort((a, b) => {
        const diff = rank[b.availability_status] - rank[a.availability_status];
        if (diff !== 0) return diff;
        if (b.episode_count !== a.episode_count) return b.episode_count - a.episode_count;
        return a.start_date.localeCompare(b.start_date);
      });
    } else {
      sorted.sort((a, b) => {
        if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
        return a.special_id.localeCompare(b.special_id);
      });
    }

    return sorted;
  }, [dataset, filters, normalizedQuery, specialScope, specialSort, watchState]);

  // Precompute tag counts across all episodes for Ontology Explorer view
  const tagCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ep of dataset.episodes) {
      const seen = new Set<string>([
        ...ep.ontology.format,
        ...ep.ontology.themes,
        ...ep.ontology.members_focus,
        ...ep.ontology.mood,
        ...ep.ontology.viewing_context,
        ep.ontology.intensity,
      ]);
      for (const tag of seen) {
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return counts;
  }, [dataset.episodes]);

  const updateFilter = <K extends keyof ExploreFilterState>(
    key: K,
    value: ExploreFilterState[K]
  ) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  const resetAllFilters = () => {
    setSpecialScope('all');
    setSpecialSort('chronological');
    onFiltersChange({
      ...DEFAULT_EXPLORE_FILTERS,
      viewMode: filters.viewMode,
    });
  };

  const handleSpecialScopeChange = (nextScope: SpecialScopeFilter) => {
    setSpecialScope(nextScope);
    updateFilter('specialScope', nextScope);
  };

  const handleSpecialSortChange = (nextSort: SpecialSortMode) => {
    setSpecialSort(nextSort);
    updateFilter('specialSort', nextSort);
  };

  const handleOntologyTagSelect = (axis: OntologyAxisKey, tagId: string) => {
    onFiltersChange({
      ...DEFAULT_EXPLORE_FILTERS,
      viewMode: 'episodes',
      [axis]: tagId,
    });
  };

  const handleOpenFilteredQueue = () => {
    const playable = filteredEpisodes.filter(
      (ep) => ep.youtube.availability_status !== 'unavailable_on_youtube' && ep.youtube.parts.length > 0
    );
    const plan = buildEpisodeQueuePlan(playable, {
      labelPrefix: '탐색 큐',
      urlMode,
    });
    onOpenQueueSheet(plan, `탐색 결과 큐 (${playable.length}화)`);
  };

  const activeFilterChips: Array<{ label: string; onClear: () => void }> = [];
  if (filters.year) {
    activeFilterChips.push({
      label: `${filters.year}년`,
      onClear: () => updateFilter('year', null),
    });
  }
  if (filters.eraId) {
    activeFilterChips.push({
      label: eraById.get(filters.eraId)?.short_label ?? filters.eraId,
      onClear: () => updateFilter('eraId', ''),
    });
  }
  const axisKeys: OntologyAxisKey[] = [
    'format',
    'themes',
    'members_focus',
    'mood',
    'viewing_context',
    'intensity',
  ];
  for (const key of axisKeys) {
    const val = filters[key];
    if (val) {
      activeFilterChips.push({
        label: `#${tagLabelMap.get(val) ?? val}`,
        onClear: () => updateFilter(key, ''),
      });
    }
  }

  return (
    <div className="space-y-5 text-white" data-testid="explore-tab-view">
      {/* OTT Cinema Underline Sub-Tab Switch */}
      <div
        role="tablist"
        aria-label="탐색 보기 방식"
        className="border-b border-white/10 grid grid-cols-4 md:flex md:items-center md:gap-2"
      >
        {(
          [
            { id: 'specials', label: '특집 중심' },
            { id: 'episodes', label: '전 회차' },
            { id: 'structure', label: '연대·구조' },
            { id: 'ontology', label: 'X축 온톨로지' },
          ] as const
        ).map((tab) => {
          const active = filters.viewMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              onClick={() => updateFilter('viewMode', tab.id)}
              data-testid={`explore-mode-${tab.id}`}
              aria-selected={active}
              className={`relative min-h-[44px] px-1 min-[380px]:px-2 md:px-5 text-[11px] min-[380px]:text-[12px] md:text-[14px] whitespace-nowrap transition-colors ${
                active
                  ? 'text-white font-black'
                  : 'text-[#8E8E8E] font-semibold hover:text-[#B3B3B3]'
              }`}
            >
              {tab.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t-full bg-[#E50914]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* OTT Search & Collapsible 6-Axis Filter Drawer */}
      {(filters.viewMode === 'specials' || filters.viewMode === 'episodes') && (
        <div className="space-y-2.5 pb-3 border-b border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[#8E8E8E] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={filters.query}
                onChange={(e) => updateFilter('query', e.target.value)}
                placeholder="특집명, 회차, 멤버, 게스트, 장소 검색..."
                data-testid="explore-search-input"
                aria-label="특집명, 회차, 게스트 검색"
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[#232323] border border-white/15 text-[13px] text-white placeholder:text-[#8E8E8E] focus:outline-none focus:border-[#E50914]"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => updateFilter('onlyFullAvailable', !filters.onlyFullAvailable)}
                data-testid="toggle-only-full"
                aria-pressed={filters.onlyFullAvailable}
                className={`min-h-[42px] px-3 rounded-full border text-[12px] font-bold transition-colors ${
                  filters.onlyFullAvailable
                    ? 'bg-[#46D369] border-[#46D369] text-[#141414] font-black'
                    : 'bg-[#232323] border-white/15 text-[#B3B3B3] hover:border-white/40 hover:text-white'
                }`}
              >
                원본 완편만
              </button>

              <button
                type="button"
                onClick={() => updateFilter('onlyUnwatched', !filters.onlyUnwatched)}
                data-testid="toggle-only-unwatched"
                aria-pressed={filters.onlyUnwatched}
                className={`min-h-[42px] px-3 rounded-full border text-[12px] font-bold transition-colors ${
                  filters.onlyUnwatched
                    ? 'bg-[#E50914] border-[#E50914] text-white font-black'
                    : 'bg-[#232323] border-white/15 text-[#B3B3B3] hover:border-white/40 hover:text-white'
                }`}
              >
                안 본 화만
              </button>

              <button
                type="button"
                onClick={() => updateFilter('onlyBookmarked', !filters.onlyBookmarked)}
                data-testid="toggle-only-bookmarked"
                aria-pressed={filters.onlyBookmarked}
                className={`min-h-[42px] px-3 rounded-full border text-[12px] font-bold transition-colors ${
                  filters.onlyBookmarked
                    ? 'bg-[#F5C518] border-[#F5C518] text-[#141414] font-black'
                    : 'bg-[#232323] border-white/15 text-[#B3B3B3] hover:border-white/40 hover:text-white'
                }`}
              >
                찜한 화만
              </button>

              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                data-testid="explore-filter-toggle-btn"
                aria-expanded={showFilters}
                className={`min-h-[42px] px-3 rounded-full border text-[12px] font-bold flex items-center gap-1 shrink-0 transition-colors ${
                  showFilters || activeAxisFilterCount > 0
                    ? 'bg-white border-white text-[#141414] font-black'
                    : 'bg-[#232323] border-white/15 text-white hover:border-white/40'
                }`}
              >
                <Filter className="w-3.5 h-3.5" />
                <span>세부 필터{activeAxisFilterCount > 0 ? ` (${activeAxisFilterCount})` : ''}</span>
              </button>

              {(activeAxisFilterCount > 0 ||
                filters.onlyFullAvailable ||
                filters.onlyUnwatched ||
                filters.onlyBookmarked ||
                specialScope !== 'all' ||
                specialSort !== 'chronological' ||
                filters.query) && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  data-testid="reset-filters-btn"
                  className="min-h-[42px] px-3 rounded-full bg-[#2E2E2E] hover:bg-[#3A3A3A] text-[12px] font-bold text-white flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>초기화</span>
                </button>
              )}
            </div>
          </div>

          {/* Active Axis Filter Pills */}
          {activeFilterChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {activeFilterChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.onClear}
                  className="min-h-[34px] px-3 py-1 rounded-full bg-[#E50914] text-white text-[12px] font-bold flex items-center gap-1.5"
                >
                  <span>{chip.label}</span>
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          )}

          {/* Multi-Axis Dropdown Panel */}
          {showFilters && (
            <div
              data-testid="multi-axis-filter-panel"
              className="pt-3 grid grid-cols-2 md:grid-cols-4 gap-2.5 bg-[#181818] rounded-2xl border border-white/10 p-3.5"
            >
              <label className="block min-w-0">
                <span className="text-[11px] font-bold text-[#8E8E8E] block mb-1">
                  시대 (Era)
                </span>
                <select
                  value={filters.eraId}
                  onChange={(e) => updateFilter('eraId', e.target.value)}
                  data-testid="filter-select-era"
                  className="w-full min-h-[42px] px-2.5 rounded-xl bg-[#232323] border border-white/15 text-[12px] font-medium text-white"
                >
                  <option value="">전체 시대</option>
                  {dataset.eras.map((era) => (
                    <option key={era.era_id} value={era.era_id}>
                      {era.name_ko} ({era.episode_count}화)
                    </option>
                  ))}
                </select>
              </label>

              <label className="block min-w-0">
                <span className="text-[11px] font-bold text-[#8E8E8E] block mb-1">
                  방영 연도
                </span>
                <select
                  value={filters.year ?? ''}
                  onChange={(e) =>
                    updateFilter('year', e.target.value ? Number(e.target.value) : null)
                  }
                  data-testid="filter-select-year"
                  className="w-full min-h-[42px] px-2.5 rounded-xl bg-[#232323] border border-white/15 text-[12px] font-medium text-white"
                >
                  <option value="">전체 연도 (2005~2018)</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}년
                    </option>
                  ))}
                </select>
              </label>

              {(
                [
                  { key: 'format', label: '장르·포맷' },
                  { key: 'themes', label: '테마' },
                  { key: 'members_focus', label: '핵심 멤버' },
                  { key: 'mood', label: '분위기' },
                  { key: 'viewing_context', label: '시청 상황' },
                  { key: 'intensity', label: '몰입도' },
                ] as const
              ).map(({ key, label }) => (
                <label key={key} className="block min-w-0">
                  <span className="text-[11px] font-bold text-[#8E8E8E] block mb-1">
                    {label}
                  </span>
                  <select
                    value={filters[key]}
                    onChange={(e) => updateFilter(key, e.target.value)}
                    data-testid={`filter-select-${key}`}
                    className="w-full min-h-[42px] px-2.5 rounded-xl bg-[#232323] border border-white/15 text-[12px] font-medium text-white"
                  >
                    <option value="">전체</option>
                    {dataset.ontology.axes[key].map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label_ko}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {/* VIEW 1: Specials (OTT Poster Grid + FULL Cast + orderedArc Thumbnail Fix) */}
      {filters.viewMode === 'specials' && (
        <section className="space-y-4" data-testid="explore-specials-list">
          {/* Scope Chips & Sort Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="특집 규모 필터">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'multi', label: '연작 특집(2화+)' },
                  { id: 'single', label: '단편' },
                ] as const
              ).map((chip) => {
                const active = specialScope === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleSpecialScopeChange(chip.id)}
                    data-testid={`special-scope-${chip.id}`}
                    aria-pressed={active}
                    className={`min-h-[40px] px-3 rounded-full text-[12px] font-bold transition-colors ${
                      active
                        ? 'bg-[#E50914] text-white font-black'
                        : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E] hover:text-white'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5">
              <p className="text-[12px] font-extrabold text-[#B3B3B3] tabular-nums">
                특집 <strong className="text-white">{filteredSpecials.length}건</strong>
              </p>
              <select
                value={specialSort}
                onChange={(e) => handleSpecialSortChange(e.target.value as SpecialSortMode)}
                data-testid="special-sort-select"
                aria-label="특집 정렬 기준"
                className="min-h-[40px] px-3 rounded-full bg-[#232323] border border-white/15 text-[12px] font-bold text-white"
              >
                <option value="chronological">방영순</option>
                <option value="newest">최신순</option>
                <option value="episode_count">화수순</option>
                <option value="availability">시청 가능순</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
            {filteredSpecials.slice(0, visibleCount).map((special: Special) => {
              const spEpisodes = getEpisodesForSpecial(special.special_id, dataset);
              const orderedArc = buildOrderedSpecialArc(special, spEpisodes, dataset);
              const castMembers = getSpecialCastMembers(special, dataset);
              const era = eraById.get(special.era_id);
              const playlistMeta = special.playlist_id
                ? getPlaylistById(special.playlist_id, dataset)
                : undefined;
              const isReverseOrder = Boolean(playlistMeta?.is_reverse_order);
              const fullPlan = buildSpecialLinkPlan(special, orderedArc, {
                urlMode,
                isReverseOrder,
              });
              const unwatchedPlan = buildSpecialLinkPlan(special, orderedArc, {
                excludeWatchedIds: watchedSet,
                skipPartKeys: watchedPartKeySet.size > 0 ? watchedPartKeySet : undefined,
                urlMode,
                isReverseOrder,
              });
              const watchedCount = spEpisodes.filter(
                (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched'
              ).length;
              const unwatchedCount = spEpisodes.length - watchedCount;
              const hasInProgress = spEpisodes.some(
                (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) === 'in_progress'
              );
              const progressPct =
                spEpisodes.length > 0
                  ? Math.round((watchedCount / spEpisodes.length) * 100)
                  : 0;
              const isExpanded = expandedSpecialId === special.special_id;
              const durLabel = formatDurationKo(special.total_duration_sec);

              return (
                <article
                  key={special.special_id}
                  data-testid={`special-card-${special.special_id}`}
                  className="group bg-[#181818] rounded-2xl border border-white/10 hover:border-white/25 overflow-hidden flex flex-col justify-between transition-all shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
                >
                  <div>
                    <div className="relative overflow-hidden">
                      <SpecialThumbnailCollage
                        special={special}
                        episodes={orderedArc}
                        className="rounded-none"
                        testId={`special-collage-${special.special_id}`}
                      />
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/80 backdrop-blur-sm text-[#F5C518] text-[11px] font-black tabular-nums border border-white/10">
                        {special.episode_count}화
                      </span>
                      {(watchedCount > 0 || hasInProgress) && (
                        <div className="absolute bottom-0 inset-x-0 h-1 bg-white/15">
                          <div
                            className="h-full transition-all"
                            style={{
                              width: `${Math.max(12, progressPct)}%`,
                              backgroundColor:
                                unwatchedCount === 0 && !hasInProgress ? '#46D369' : '#E50914',
                            }}
                          />
                        </div>
                      )}
                    </div>

                    <div className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-extrabold text-[#B3B3B3] tabular-nums">
                          {special.start_date}
                          {special.end_date !== special.start_date ? ` ~ ${special.end_date}` : ''}
                        </span>
                        {era && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/10 text-[#F5C518]">
                            {era.short_label}
                          </span>
                        )}
                      </div>

                      <h3 className="text-[16px] font-black text-white leading-snug break-keep group-hover:text-[#F5C518] transition-colors">
                        {special.title_ko}
                      </h3>

                      <p className="text-[12.5px] text-[#B3B3B3] leading-relaxed line-clamp-2">
                        {special.summary_ko}
                      </p>

                      {/* FULL Cast Members (ZERO truncation) */}
                      {castMembers.length > 0 && (
                        <p
                          data-testid={`special-cast-${special.special_id}`}
                          className="text-[11.5px] text-[#E5E5E5] leading-relaxed break-keep"
                        >
                          <span className="font-extrabold text-[#F5C518]">출연 · </span>
                          {castMembers.join(' · ')}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        <AvailabilityBadge status={special.availability_status} />
                        {special.total_original_parts > 0 && (
                          <span className="text-[11px] text-[#E5E5E5] bg-[#232323] px-2 py-0.5 rounded-md font-semibold tabular-nums">
                            원본 {special.total_original_parts}편{durLabel ? ` · ${durLabel}` : ''}
                          </span>
                        )}
                        <span className="text-[11px] text-[#B3B3B3] bg-[#232323] px-2 py-0.5 rounded-md tabular-nums">
                          안 본 화 {unwatchedCount}/{special.episode_count}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="px-4 py-3 border-t border-white/10 space-y-2.5 bg-[#151515]">
                    <div className="flex items-center gap-1.5">
                      {fullPlan.isAvailable && fullPlan.primaryUrl ? (
                        fullPlan.batches.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => onOpenQueueSheet(fullPlan, special.title_ko)}
                            className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-white hover:bg-[#F5C518] text-[#141414] text-[12px] font-black flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <ListVideo className="w-4 h-4 shrink-0" />
                            <span className="truncate">특집 배치 큐 열기</span>
                          </button>
                        ) : (
                          <a
                            href={fullPlan.primaryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`special-launch-${special.special_id}`}
                            className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-white hover:bg-[#F5C518] text-[#141414] text-[12px] font-black flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                            <span className="truncate">
                              {fullPlan.level === 1 ? '특집 재생목록 열기' : '특집 연속 재생'}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                          </a>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-[#232323] text-[#8E8E8E] text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed"
                        >
                          <Tv className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">YouTube 원본 미등록</span>
                        </button>
                      )}

                      {unwatchedPlan.isAvailable &&
                        unwatchedCount > 0 &&
                        (unwatchedCount < special.episode_count || hasInProgress) && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenQueueSheet(unwatchedPlan, `${special.title_ko} · 안 본 화`)
                          }
                          className="min-h-[42px] px-2.5 rounded-xl bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold shrink-0 transition-colors"
                        >
                          안 본 화
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSpecialId(isExpanded ? null : special.special_id)
                        }
                        aria-expanded={isExpanded}
                        className="min-h-[42px] px-2.5 rounded-xl bg-[#232323] border border-white/15 hover:border-white/40 text-[12px] font-bold text-white flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <span>회차</span>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    {/* Inline Episode List & Arc Visualizer for Special */}
                    {isExpanded && (
                      <div className="pt-2 border-t border-white/10 space-y-2">
                        {orderedArc.length >= 2 && (
                          <SpecialArcVisualizer
                            special={special}
                            dataset={dataset}
                            watchState={watchState}
                            onSelectEpisode={onOpenDetail}
                            onSelectSpecial={(linkedSp) => {
                              const entryEp = getEntryEpisodeForSpecial(linkedSp, dataset);
                              if (entryEp) onOpenDetail(entryEp);
                            }}
                            compact
                          />
                        )}
                        {spEpisodes.map((ep) => {
                          const st = getEpisodeWatchStatus(watchState, ep.episode_id);
                          const epThumb = getEpisodeThumbnailUrls(ep);
                          return (
                            <button
                              key={ep.episode_id}
                              type="button"
                              onClick={() => onOpenDetail(ep)}
                              className="w-full min-h-[44px] px-2 py-1.5 rounded-xl bg-[#232323] hover:bg-[#2E2E2E] flex items-center justify-between gap-2 text-left transition-colors"
                            >
                              <ThumbnailImage
                                thumbnailUrl={epThumb.thumbnailUrl}
                                hqThumbnailUrl={epThumb.hqThumbnailUrl}
                                alt={`${ep.title_ko} 썸네일`}
                                badge={`${ep.global_number}화`}
                                placeholderTitle={ep.title_ko}
                                formatId={ep.ontology.format[0]}
                                eraId={ep.era_id}
                                compact
                                className="w-16 shrink-0 rounded-md"
                              />
                              <div className="min-w-0 flex-1">
                                <span className="text-[10.5px] font-extrabold text-[#B3B3B3] tabular-nums block truncate">
                                  통산 {ep.global_number}화 · {ep.air_date}
                                </span>
                                <p className="text-[12px] font-bold text-white truncate">
                                  {ep.title_ko}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-bold shrink-0 ${
                                  st === 'watched'
                                    ? 'text-[#46D369]'
                                    : st === 'in_progress'
                                      ? 'text-[#F5C518]'
                                      : 'text-[#8E8E8E]'
                                }`}
                              >
                                {st === 'watched' ? '완료' : st === 'in_progress' ? '진행 중' : '상세'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {filteredSpecials.length === 0 && (
            <div className="bg-[#181818] rounded-2xl border border-white/10 p-8 text-center space-y-3">
              <p className="text-[14px] font-bold text-white">
                조건에 맞는 특집이 없습니다.
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-[42px] px-5 rounded-full bg-[#E50914] text-white text-[12px] font-extrabold"
              >
                필터 초기화
              </button>
            </div>
          )}

          {filteredSpecials.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              className="w-full min-h-[46px] rounded-2xl bg-[#181818] border border-white/15 hover:border-white/40 text-[13px] font-extrabold text-white transition-colors"
            >
              특집 더 보기 (남은 {filteredSpecials.length - visibleCount}건)
            </button>
          )}
        </section>
      )}

      {/* VIEW 2: All Episodes (OTT Poster Grid) */}
      {filters.viewMode === 'episodes' && (
        <section className="space-y-4" data-testid="explore-episodes-list">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] font-extrabold text-[#B3B3B3] tabular-nums">
              에피소드 <strong className="text-white">{filteredEpisodes.length}화</strong>
            </p>
            {filteredEpisodes.length > 0 && (
              <button
                type="button"
                onClick={handleOpenFilteredQueue}
                data-testid="explore-open-filtered-queue-btn"
                className="min-h-[40px] px-3.5 rounded-full bg-[#F5C518] hover:brightness-105 text-[#141414] text-[12px] font-black flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>결과 전체 큐로 열기</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
            {filteredEpisodes.slice(0, visibleCount).map((ep) => (
              <EpisodeCard
                key={ep.episode_id}
                episode={ep}
                eraLabel={eraById.get(ep.era_id)?.short_label}
                specialTitle={ep.special_id ? specialById.get(ep.special_id)?.title_ko : undefined}
                watchStatus={getEpisodeWatchStatus(watchState, ep.episode_id)}
                isBookmarked={isEpisodeBookmarked(watchState, ep.episode_id)}
                urlMode={urlMode}
                tagLabelMap={tagLabelMap}
                onOpenDetail={onOpenDetail}
                onToggleWatched={onToggleWatched}
                onToggleBookmark={onToggleBookmark}
                onOpenQueueSheet={onOpenQueueSheet}
              />
            ))}
          </div>

          {filteredEpisodes.length === 0 && (
            <div className="bg-[#181818] rounded-2xl border border-white/10 p-8 text-center space-y-3">
              <p className="text-[14px] font-bold text-white">
                조건에 맞는 에피소드가 없습니다.
              </p>
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-[42px] px-5 rounded-full bg-[#E50914] text-white text-[12px] font-extrabold"
              >
                필터 초기화
              </button>
            </div>
          )}

          {filteredEpisodes.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              data-testid="explore-load-more-btn"
              className="w-full min-h-[46px] rounded-2xl bg-[#181818] border border-white/15 hover:border-white/40 text-[13px] font-extrabold text-white transition-colors"
            >
              에피소드 더 보기 (남은 {filteredEpisodes.length - visibleCount}화)
            </button>
          )}
        </section>
      )}

      {/* VIEW 3: Archive Structure, 11-Member Cast Timeline & 2005–2018 Yearly Matrix */}
      {filters.viewMode === 'structure' && (
        <ArchiveStructureViz
          dataset={dataset}
          watchState={watchState}
          onFilterByEra={(eraId) =>
            onFiltersChange({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', eraId })
          }
          onFilterByFormat={(formatId) =>
            onFiltersChange({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', format: formatId })
          }
          onFilterByYear={(year) =>
            onFiltersChange({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', year })
          }
          onFilterByMember={(memberId) =>
            onFiltersChange({
              ...DEFAULT_EXPLORE_FILTERS,
              viewMode: 'episodes',
              members_focus: memberId,
            })
          }
          onFilterByPlayableFull={() =>
            onFiltersChange({
              ...DEFAULT_EXPLORE_FILTERS,
              viewMode: 'episodes',
              onlyFullAvailable: true,
            })
          }
          onOpenEpisode={onOpenDetail}
          onOpenSpecial={(sp) => {
            const entryEp = getEntryEpisodeForSpecial(sp, dataset);
            if (entryEp) onOpenDetail(entryEp);
          }}
        />
      )}

      {/* VIEW 4: Full-Archive X-Axis Swimlane Timeline + Lineage Network X-Axis Map + 6-Axis Directory */}
      {filters.viewMode === 'ontology' && (
        <section className="space-y-8" data-testid="explore-ontology-directory">
          <XAxisArchiveTimeline
            dataset={dataset}
            watchState={watchState}
            urlMode={urlMode}
            onOpenEpisode={onOpenDetail}
            onFilterByEra={(eraId) =>
              onFiltersChange({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', eraId })
            }
            onFilterByFormat={(formatId) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'specials',
                format: formatId,
              })
            }
            onFilterByYear={(year) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'specials',
                year,
              })
            }
            onFilterByMember={(memberId) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'episodes',
                members_focus: memberId,
              })
            }
          />

          <OntologyGraphView
            dataset={dataset}
            urlMode={urlMode}
            onOpenEpisode={onOpenDetail}
            onFilterByEra={(eraId) =>
              onFiltersChange({ ...DEFAULT_EXPLORE_FILTERS, viewMode: 'specials', eraId })
            }
            onFilterByFormat={(formatId) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'specials',
                format: formatId,
              })
            }
            onFilterByTheme={(themeId) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'episodes',
                themes: themeId,
              })
            }
            onFilterByMember={(memberId) =>
              onFiltersChange({
                ...DEFAULT_EXPLORE_FILTERS,
                viewMode: 'episodes',
                members_focus: memberId,
              })
            }
          />

          <div className="pt-4 border-t border-white/10 space-y-4">
            <div>
              <h2 className="text-[18px] font-black text-white">6축 온톨로지 태그 색인</h2>
              <p className="text-[12px] text-[#B3B3B3] mt-0.5">
                포맷·소재·핵심 멤버·분위기·시청 상황·몰입도 태그를 누르면 해당 616화 중 일치 회차로 바로 이동합니다.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {AXIS_SECTIONS.map((axisSec) => {
                const items = dataset.ontology.axes[axisSec.key];
                return (
                  <div
                    key={axisSec.key}
                    className="bg-[#181818] rounded-2xl border border-white/10 overflow-hidden flex flex-col"
                  >
                    <div className="px-4 py-3 bg-[#232323] border-b border-white/10">
                      <h3 className="text-[14px] font-black text-white">{axisSec.title}</h3>
                      <p className="text-[11px] text-[#8E8E8E] mt-0.5">{axisSec.subtitle}</p>
                    </div>

                    <div className="divide-y divide-white/[0.06] flex-1">
                      {items.map((item) => {
                        const count = tagCounts.get(item.id) ?? 0;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleOntologyTagSelect(axisSec.key, item.id)}
                            data-testid={`ontology-dir-tag-${axisSec.key}-${item.id}`}
                            className="w-full min-h-[44px] px-4 py-2.5 hover:bg-[#232323] flex items-center justify-between gap-2 text-left transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-[13px] font-bold text-white">{item.label_ko}</p>
                              <p className="text-[11px] text-[#8E8E8E] truncate">
                                {item.description_ko}
                              </p>
                            </div>
                            <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-[#2E2E2E] text-[#F5C518] tabular-nums shrink-0">
                              {count}화
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
