import { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Info,
  ListVideo,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tv,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  Special,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getEpisodesForSpecial } from '../lib/dataLoader';
import {
  buildOrderedSpecialArc,
  buildSeriesEntryUnits,
  getPartOrdinalInfo,
  getSpecialCastMembers,
  resolveSpecialEntry,
} from '../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import {
  getBookmarkedEpisodeIds,
  getContinueWatching,
  getEpisodeWatchStatus,
  getNextUnwatchedPartIndex,
  getWatchedPartKeySet,
} from '../lib/watchStore';
import { MudoEmblem } from './BrandAssets';
import {
  AvailabilityBadge,
  buildOntologyLabelMap,
  formatEpisodeNumberLabel,
} from './EpisodeCard';
import {
  SpecialThumbnailCollage,
  ThumbnailImage,
  getEpisodeThumbnailUrls,
} from './ThumbnailImage';

export interface QuickLaunchCardProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onOpenYouTubeGuide: () => void;
  onGoExploreSpecials: () => void;
  onGoExploreOntology?: () => void;
  onGoExploreBeginner: () => void;
  onGoTaste: () => void;
}

function getDailySeedIndex(length: number): number {
  if (length <= 0) return 0;
  const now = new Date();
  const key = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return hash % length;
}

interface RailCardItem {
  id: string;
  title: string;
  yearLabel: string;
  metaLabel: string;
  castMembers: string[];
  special?: Special;
  orderedArc: Episode[];
  entryEpisode: Episode;
  activeEpisode: Episode;
  watchedCount: number;
  totalCount: number;
  isColdStart: boolean;
}

function buildRailItemsForFormats(
  dataset: ArchiveDataset,
  watchState: WatchState,
  formats: string[],
  limit = 14
): RailCardItem[] {
  const formatSet = new Set(formats);
  const items: RailCardItem[] = [];
  const usedEpisodeIds = new Set<string>();

  for (const sp of dataset.specials) {
    if (!sp.ontology.format.some((f) => formatSet.has(f))) continue;
    const spEps = getEpisodesForSpecial(sp.special_id, dataset);
    if (spEps.length === 0) continue;

    const resolution = resolveSpecialEntry(sp, spEps, watchState, dataset);
    const entryEp = resolution.entryEpisode;
    if (!entryEp) continue;

    const activeEp = resolution.isColdStart
      ? entryEp
      : (resolution.resumeEpisode ?? entryEp);

    for (const ep of resolution.orderedArc) {
      usedEpisodeIds.add(ep.episode_id);
    }

    const castMembers = getSpecialCastMembers(sp, dataset);
    const startYear = sp.start_date.slice(0, 4);
    const endYear = sp.end_date.slice(0, 4);
    const yearLabel = startYear === endYear ? startYear : `${startYear}~${endYear}`;

    items.push({
      id: sp.special_id,
      title: sp.title_ko,
      yearLabel,
      metaLabel:
        resolution.orderedArc.length >= 2
          ? `1화부터 · ${resolution.orderedArc.length}화`
          : `통산 ${entryEp.global_number}화`,
      castMembers,
      special: sp,
      orderedArc: resolution.orderedArc,
      entryEpisode: entryEp,
      activeEpisode: activeEp,
      watchedCount: resolution.watchedCount,
      totalCount: resolution.totalCount,
      isColdStart: resolution.isColdStart,
    });
  }

  for (const ep of dataset.episodes) {
    if (usedEpisodeIds.has(ep.episode_id)) continue;
    if (!ep.ontology.format.some((f) => formatSet.has(f))) continue;
    const status = getEpisodeWatchStatus(watchState, ep.episode_id);
    items.push({
      id: ep.episode_id,
      title: ep.title_ko,
      yearLabel: ep.air_date.slice(0, 4),
      metaLabel: `통산 ${ep.global_number}화`,
      castMembers: ep.cast_members,
      orderedArc: [ep],
      entryEpisode: ep,
      activeEpisode: ep,
      watchedCount: status === 'watched' ? 1 : 0,
      totalCount: 1,
      isColdStart: status === 'unwatched',
    });
  }

  // Prioritize playable episodes while preserving chronological variety
  items.sort((a, b) => {
    const aPlayable = a.entryEpisode.youtube.availability_status !== 'unavailable_on_youtube' ? 1 : 0;
    const bPlayable = b.entryEpisode.youtube.availability_status !== 'unavailable_on_youtube' ? 1 : 0;
    if (aPlayable !== bPlayable) return bPlayable - aPlayable;
    return b.entryEpisode.global_number - a.entryEpisode.global_number;
  });

  return items.slice(0, limit);
}

interface HorizontalRailProps {
  title: string;
  subtitle?: string;
  items: RailCardItem[];
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onSeeAll?: () => void;
  testId: string;
}

function HorizontalPosterRail({
  title,
  subtitle,
  items,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onSeeAll,
  testId,
}: HorizontalRailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);

  if (items.length === 0) return null;

  const scrollByAmount = (dir: -1 | 1) => {
    if (!railRef.current) return;
    railRef.current.scrollBy({ left: dir * 560, behavior: 'smooth' });
  };

  return (
    <section aria-label={title} data-testid={testId} className="space-y-3 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-baseline gap-2">
          <h2 className="text-[16px] sm:text-[18px] font-black text-white tracking-tight truncate">
            {title}
          </h2>
          {subtitle && (
            <span className="text-[11px] font-semibold text-[#8E8E8E] truncate hidden sm:inline">
              {subtitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onSeeAll && (
            <button
              type="button"
              onClick={onSeeAll}
              className="text-[12px] font-bold text-[#B3B3B3] hover:text-white px-2 py-1 transition-colors"
            >
              모두 보기 →
            </button>
          )}
          <div className="hidden md:flex items-center gap-1">
            <button
              type="button"
              onClick={() => scrollByAmount(-1)}
              aria-label={`${title} 왼쪽으로 스크롤`}
              className="w-8 h-8 rounded-full bg-[#232323] border border-white/15 text-white hover:bg-[#2E2E2E] flex items-center justify-center transition"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollByAmount(1)}
              aria-label={`${title} 오른쪽으로 스크롤`}
              className="w-8 h-8 rounded-full bg-[#232323] border border-white/15 text-white hover:bg-[#2E2E2E] flex items-center justify-center transition"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={railRef}
        data-scroll-rail="true"
        className="w-full max-w-full overflow-x-auto no-scrollbar snap-x snap-mandatory flex gap-3 pb-1"
      >
        {items.map((item) => {
          const targetEpisode = item.isColdStart ? item.entryEpisode : item.activeEpisode;
          const playPlan = buildEpisodeLinkPlan(targetEpisode, { urlMode });
          const epThumb = getEpisodeThumbnailUrls(item.entryEpisode);
          const progressPct =
            item.totalCount > 0 ? Math.round((item.watchedCount / item.totalCount) * 100) : 0;

          return (
            <article
              key={item.id}
              className="group w-[252px] sm:w-[285px] shrink-0 snap-start rounded-xl bg-[#181818] hover:bg-[#232323] border border-white/10 hover:border-white/25 overflow-hidden flex flex-col justify-between transition-all shadow-[0_6px_18px_rgba(0,0,0,0.4)]"
            >
              <div>
                <div className="relative overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(targetEpisode)}
                    className="w-full block text-left focus:outline-none"
                    aria-label={`${item.title} 상세 보기`}
                  >
                    {item.special && item.orderedArc.length >= 2 ? (
                      <SpecialThumbnailCollage
                        special={item.special}
                        episodes={item.orderedArc}
                        className="rounded-none"
                      />
                    ) : (
                      <ThumbnailImage
                        thumbnailUrl={epThumb.thumbnailUrl}
                        hqThumbnailUrl={epThumb.hqThumbnailUrl}
                        alt={`${item.title} 썸네일`}
                        badge={item.metaLabel}
                        placeholderTitle={item.title}
                        placeholderSubtitle={item.yearLabel}
                        formatId={item.entryEpisode.ontology.format[0]}
                        eraId={item.entryEpisode.era_id}
                      />
                    )}
                  </button>

                  <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1">
                    <span className="px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm text-[10px] font-bold text-[#F5C518] border border-white/10 tabular-nums">
                      {item.metaLabel}
                    </span>
                  </div>

                  {progressPct > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15" aria-hidden="true">
                      <div
                        className="h-full"
                        style={{
                          width: `${progressPct}%`,
                          backgroundColor: progressPct >= 100 ? '#46D369' : '#E50914',
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="p-3 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(targetEpisode)}
                    className="text-left w-full block"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#8E8E8E] tabular-nums">
                      <span>{item.yearLabel}</span>
                      <span>
                        {item.watchedCount > 0
                          ? `${item.watchedCount}/${item.totalCount}화 시청`
                          : `통산 ${item.entryEpisode.global_number}화`}
                      </span>
                    </div>
                    <h3 className="text-[14px] font-extrabold text-white leading-snug line-clamp-1 group-hover:text-[#F5C518] transition-colors mt-0.5">
                      {item.title}
                    </h3>
                  </button>

                  {item.castMembers.length > 0 && (
                    <p className="text-[10.5px] text-[#B3B3B3] leading-relaxed break-keep">
                      <span className="font-bold text-white/80">출연 · </span>
                      {item.castMembers.join(' · ')}
                    </p>
                  )}
                </div>
              </div>

              <div className="px-3 pb-3 pt-1 flex items-center gap-1.5">
                {playPlan.isAvailable && playPlan.primaryUrl ? (
                  playPlan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onOpenQueueSheet(playPlan, item.title)}
                      className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-white hover:bg-white/90 text-[#141414] text-[11.5px] font-black flex items-center justify-center gap-1 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span className="truncate">
                        {item.special && item.orderedArc.length >= 2 && item.isColdStart
                          ? '1화부터 보기'
                          : 'YouTube 보기'}
                      </span>
                    </button>
                  ) : (
                    <a
                      href={playPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-white hover:bg-white/90 text-[#141414] text-[11.5px] font-black flex items-center justify-center gap-1 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                      <span className="truncate">
                        {item.special && item.orderedArc.length >= 2 && item.isColdStart
                          ? '1화부터 보기'
                          : 'YouTube 보기'}
                      </span>
                      <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                    </a>
                  )
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-[#232323] text-[#8E8E8E] text-[11.5px] font-semibold flex items-center justify-center gap-1"
                  >
                    <Tv className="w-3.5 h-3.5 shrink-0" />
                    <span>미등록</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenDetail(targetEpisode)}
                  className="min-h-[38px] px-2.5 rounded-lg bg-[#232323] border border-white/15 hover:border-white/35 text-white text-[11.5px] font-bold shrink-0"
                >
                  상세
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export default function QuickLaunchCard({
  dataset,
  watchState,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onOpenYouTubeGuide,
  onGoExploreSpecials,
  onGoExploreOntology,
  onGoExploreBeginner,
  onGoTaste,
}: QuickLaunchCardProps) {
  const [pickOffset, setPickOffset] = useState(0);

  const tagLabelMap = useMemo(() => buildOntologyLabelMap(dataset.ontology), [dataset.ontology]);
  const eraById = useMemo(
    () => new Map(dataset.eras.map((e) => [e.era_id, e])),
    [dataset.eras]
  );
  const specialById = useMemo(
    () => new Map(dataset.specials.map((s) => [s.special_id, s])),
    [dataset.specials]
  );
  const episodeById = useMemo(
    () => new Map(dataset.episodes.map((ep) => [ep.episode_id, ep])),
    [dataset.episodes]
  );

  // Today's Mudo Pick: always starts from Part 1 of multi-part specials
  const candidateUnits = useMemo(() => {
    const unwatchedFull = buildSeriesEntryUnits(dataset, watchState, {
      requireEntryOriginalFull: true,
      excludeCompleted: true,
    });
    if (unwatchedFull.length > 0) return unwatchedFull;

    const allFull = buildSeriesEntryUnits(dataset, watchState, {
      requireEntryOriginalFull: true,
      excludeCompleted: false,
    });
    if (allFull.length > 0) return allFull;

    return buildSeriesEntryUnits(dataset, watchState, {
      requireEntryOriginalFull: false,
      excludeCompleted: false,
    });
  }, [dataset, watchState]);

  const todayUnit = useMemo(() => {
    if (candidateUnits.length === 0) return null;
    const baseIdx = getDailySeedIndex(candidateUnits.length);
    const stride = candidateUnits.length % 37 === 0 ? 41 : 37;
    return candidateUnits[(baseIdx + pickOffset * stride) % candidateUnits.length];
  }, [candidateUnits, pickOffset]);

  const todayEpisode = todayUnit?.entryEpisode ?? null;

  const todayPlan = useMemo(
    () => (todayEpisode ? buildEpisodeLinkPlan(todayEpisode, { urlMode }) : null),
    [todayEpisode, urlMode]
  );

  const continueList = useMemo(
    () => getContinueWatching(watchState, dataset.episodes, 6),
    [watchState, dataset.episodes]
  );

  const bookmarkedEpisodes = useMemo(() => {
    const ids = getBookmarkedEpisodeIds(watchState);
    return ids
      .map((id) => episodeById.get(id))
      .filter((ep): ep is Episode => Boolean(ep));
  }, [watchState, episodeById]);

  const bookmarkedPlan = useMemo(
    () => buildEpisodeQueuePlan(bookmarkedEpisodes, { labelPrefix: '찜 큐', urlMode }),
    [bookmarkedEpisodes, urlMode]
  );

  const unwatchedPlayableEpisodes = useMemo(
    () =>
      dataset.episodes.filter(
        (ep) =>
          getEpisodeWatchStatus(watchState, ep.episode_id) !== 'watched' &&
          ep.youtube.availability_status !== 'unavailable_on_youtube' &&
          ep.youtube.parts.length > 0
      ),
    [dataset.episodes, watchState]
  );

  // Curated Netflix genre rails
  const chaseRail = useMemo(
    () => buildRailItemsForFormats(dataset, watchState, ['chase']),
    [dataset, watchState]
  );
  const musicRail = useMemo(
    () => buildRailItemsForFormats(dataset, watchState, ['music_festival']),
    [dataset, watchState]
  );
  const sitcomRail = useMemo(
    () => buildRailItemsForFormats(dataset, watchState, ['sitcom_skit']),
    [dataset, watchState]
  );
  const expeditionRail = useMemo(
    () => buildRailItemsForFormats(dataset, watchState, ['long_project', 'travel_variety']),
    [dataset, watchState]
  );

  const handleLaunchUnwatchedQueue = () => {
    const skipPartKeys = getWatchedPartKeySet(watchState);
    const plan = buildEpisodeQueuePlan(unwatchedPlayableEpisodes, {
      labelPrefix: '안 본 화 큐',
      urlMode,
      skipPartKeys,
    });
    onOpenQueueSheet(plan, `안 본 화 모아보기 (${unwatchedPlayableEpisodes.length}화)`);
  };

  const todayThumb = todayEpisode ? getEpisodeThumbnailUrls(todayEpisode) : null;

  const todaySpecial: Special | undefined =
    todayUnit?.special ??
    (todayEpisode?.special_id ? specialById.get(todayEpisode.special_id) : undefined);
  const todayArcCount = todayUnit?.orderedArc.length ?? todaySpecial?.episode_count ?? 1;
  const isTodayMultiPartSeries = Boolean(todaySpecial && todayArcCount >= 2);
  const todayEra = todayEpisode ? eraById.get(todayEpisode.era_id) : undefined;
  const todayCastMembers = useMemo(() => {
    if (!todayEpisode) return [];
    if (todaySpecial) {
      const spEps = getEpisodesForSpecial(todaySpecial.special_id, dataset);
      const arc = buildOrderedSpecialArc(todaySpecial, spEps, dataset);
      const seen = new Set<string>();
      const out: string[] = [];
      for (const ep of arc) {
        for (const c of ep.cast_members) {
          if (c && !seen.has(c)) {
            seen.add(c);
            out.push(c);
          }
        }
      }
      if (out.length > 0) return out;
    }
    return todayEpisode.cast_members;
  }, [todayEpisode, todaySpecial, dataset]);

  const todayOntologyTags = todayEpisode
    ? Array.from(
        new Set([
          ...todayEpisode.ontology.format,
          ...todayEpisode.ontology.mood,
          ...todayEpisode.ontology.themes,
        ])
      )
    : [];

  const statusCounts = dataset.coverageReport.status_counts;

  return (
    <div className="space-y-8" data-testid="home-tab-view">
      {/* 1. Full-Bleed 16:9 OTT Hero Billboard */}
      {todayEpisode && todayPlan && (
        <section
          aria-label="오늘의 무도 추천"
          data-testid="today-mudo-card"
          className="relative rounded-2xl bg-[#181818] border border-white/10 overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.65)]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
            {/* 16:9 Cinema Hero Visual */}
            <div className="lg:col-span-7 relative bg-[#141414] flex items-center">
              <button
                type="button"
                onClick={() => onOpenDetail(todayEpisode)}
                className="w-full block group focus:outline-none"
                aria-label={`${todayEpisode.title_ko} 상세 보기`}
              >
                <ThumbnailImage
                  thumbnailUrl={todayThumb?.thumbnailUrl}
                  hqThumbnailUrl={todayThumb?.hqThumbnailUrl}
                  alt={`${todayEpisode.title_ko} 대표 썸네일`}
                  badge={`통산 ${todayEpisode.global_number}화`}
                  placeholderTitle={todayEpisode.title_ko}
                  placeholderSubtitle={todayEpisode.air_date}
                  formatId={todayEpisode.ontology.format[0]}
                  eraId={todayEpisode.era_id}
                  testId="today-mudo-thumbnail"
                />
              </button>

              {/* Left-Bottom Cinema Scrim */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#181818] via-black/20 to-black/35 lg:bg-gradient-to-r lg:from-transparent lg:via-transparent lg:to-[#181818]"
              />

              {/* Top Overlay: Sticker Mudo Logo + Refresh */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/15">
                  <MudoEmblem size={20} className="h-5 w-auto" />
                  <span className="text-[11px] font-black text-white tracking-tight">
                    오늘의 무도 · <span className="text-[#E50914]">N</span> 시리즈
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setPickOffset((prev) => prev + 1)}
                  data-testid="refresh-today-pick-btn"
                  className="pointer-events-auto min-h-[38px] px-3 rounded-full bg-black/75 hover:bg-black/95 backdrop-blur-md border border-white/20 text-white text-[12px] font-bold flex items-center gap-1.5 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#F5C518]" />
                  <span>다른 화</span>
                </button>
              </div>
            </div>

            {/* Right / Bottom Cinema Metadata & Play CTAs */}
            <div className="lg:col-span-5 p-4 sm:p-5 md:p-6 flex flex-col justify-between gap-4 bg-[#181818]">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {isTodayMultiPartSeries && (
                    <span
                      data-testid="today-series-entry-badge"
                      className="text-[11px] font-black px-2 py-0.5 rounded bg-[#E50914] text-white tabular-nums"
                    >
                      특집 1화부터 · 총 {todayArcCount}화 연작
                    </span>
                  )}
                  <span className="text-[11px] font-extrabold text-[#F5C518] tabular-nums">
                    {formatEpisodeNumberLabel(todayEpisode)}
                  </span>
                  <span className="text-[11px] text-[#B3B3B3] tabular-nums">
                    {todayEpisode.air_date}
                  </span>
                  {todayEra && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#232323] border border-white/10 text-[#B3B3B3]">
                      {todayEra.short_label}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-[20px] sm:text-[23px] font-black text-white leading-tight tracking-tight break-keep">
                    {todayEpisode.title_ko}
                  </h2>
                  {todaySpecial && todaySpecial.title_ko !== todayEpisode.title_ko && (
                    <p className="text-[12px] font-bold text-[#F5C518] mt-1">
                      특집 · {todaySpecial.title_ko} ({todaySpecial.episode_count}화)
                    </p>
                  )}
                  <p className="mt-2.5 text-[13px] text-[#B3B3B3] leading-relaxed line-clamp-3">
                    {todayEpisode.synopsis_ko}
                  </p>
                </div>

                {/* FULL Cast Chips (No Truncation) */}
                {todayCastMembers.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10.5px] font-bold text-[#8E8E8E] uppercase tracking-wider">
                      출연진 ({todayCastMembers.length}인)
                    </span>
                    <div className="flex flex-wrap gap-1" data-testid="today-cast-list">
                      {todayCastMembers.map((member) => (
                        <span
                          key={member}
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#232323] border border-white/10 text-white"
                        >
                          {member}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <AvailabilityBadge status={todayEpisode.youtube.availability_status} />
                  {todayOntologyTags.map((tagId) => (
                    <span
                      key={tagId}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#232323] border border-white/10 text-[#B3B3B3]"
                    >
                      #{tagLabelMap.get(tagId) ?? tagId}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-1 flex flex-wrap items-center gap-2">
                {todayPlan.isAvailable && todayPlan.primaryUrl ? (
                  <a
                    href={todayPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="today-mudo-launch-link"
                    className="flex-1 min-w-[185px] min-h-[46px] px-3.5 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13.5px] font-black flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.99] transition"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>
                      {isTodayMultiPartSeries ? '1화부터 바로 보기' : 'YouTube 바로 보기'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex-1 min-w-[185px] min-h-[46px] px-3.5 rounded-xl bg-[#232323] text-[#8E8E8E] text-[13px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Tv className="w-4 h-4 shrink-0" />
                    <span>공식 원본 미등록</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenDetail(todayEpisode)}
                  data-testid="today-mudo-detail-btn"
                  className="flex-1 min-[380px]:flex-initial min-h-[46px] px-3.5 rounded-xl bg-[#232323] hover:bg-[#2E2E2E] border border-white/15 text-white text-[13px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                >
                  <Info className="w-4 h-4 text-[#B3B3B3] shrink-0" />
                  <span>{isTodayMultiPartSeries ? '특집 아크' : '상세 · 아크'}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Continue Watching (Preserving .w-20 + >=80px sibling text E2E layout contract) */}
      <section
        aria-label="이어보기"
        data-testid="continue-watching-section"
        className="space-y-3 min-w-0"
      >
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[16px] sm:text-[18px] font-black text-white">이어보기</h2>
          <span className="text-[12px] font-bold text-[#8E8E8E] tabular-nums">
            진행 중 {continueList.length}화
          </span>
        </div>

        {continueList.length > 0 ? (
          <div
            data-scroll-rail="true"
            className="w-full max-w-full overflow-x-auto no-scrollbar snap-x snap-mandatory flex gap-3 pb-1"
          >
            {continueList.map((ep) => {
              const nextPartIdx = getNextUnwatchedPartIndex(watchState, ep);
              const nextPlan = buildEpisodeLinkPlan(ep, {
                startPartIndex: nextPartIdx,
                urlMode,
              });
              const ordinalInfo =
                nextPartIdx !== undefined ? getPartOrdinalInfo(ep, nextPartIdx) : null;
              const epThumb = getEpisodeThumbnailUrls(ep);

              return (
                <div
                  key={ep.episode_id}
                  data-testid={`continue-item-${ep.episode_id}`}
                  className="w-full sm:w-[340px] shrink-0 snap-start rounded-xl bg-[#181818] border border-white/10 hover:border-white/25 p-3 flex items-center justify-between gap-2.5 transition-colors relative overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onOpenDetail(ep)}
                    className="min-w-0 flex-1 text-left min-h-[44px] flex items-center gap-3"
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
                      className="w-20 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-[#F5C518] tabular-nums truncate">
                        {formatEpisodeNumberLabel(ep)}
                        {ordinalInfo && ordinalInfo.total > 0
                          ? ` · 다음 ${ordinalInfo.ordinal}/${ordinalInfo.total}번째 영상`
                          : ''}
                      </p>
                      <p className="text-[13px] font-extrabold text-white truncate">
                        {ep.title_ko}
                      </p>
                    </div>
                  </button>

                  {nextPlan.isAvailable && nextPlan.primaryUrl && (
                    <a
                      href={nextPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`continue-launch-${ep.episode_id}`}
                      className="min-h-[40px] px-3 rounded-lg bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {ordinalInfo && ordinalInfo.total > 0
                          ? `${ordinalInfo.ordinal}번째`
                          : '이어보기'}
                      </span>
                    </a>
                  )}

                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2.5px] bg-white/10"
                  >
                    <div className="h-full w-1/2 bg-[#E50914]" />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[13px] text-[#8E8E8E] leading-relaxed bg-[#181818] rounded-xl border border-white/10 p-4">
            아직 시청 중인 회차가 없습니다. 회차 상세에서 파트를 일부 체크하면 다음 편부터 바로 이어볼 수 있습니다.
          </p>
        )}
      </section>

      {/* 3. Curated Netflix Genre Horizontal Rails */}
      <HorizontalPosterRail
        title="추격전 · 심리전 컬렉션"
        subtitle="꼬리에 꼬리를 무는 두뇌와 반전"
        items={chaseRail}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        onSeeAll={onGoExploreSpecials}
        testId="home-rail-chase"
      />

      <HorizontalPosterRail
        title="가요제 · 음악 페스티벌"
        subtitle="올림픽대로부터 영동고속도로까지"
        items={musicRail}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        onSeeAll={onGoExploreSpecials}
        testId="home-rail-music"
      />

      <HorizontalPosterRail
        title="무한상사 · 상황극 콩트"
        subtitle="직장인 페이소스와 레전드 캐릭터쇼"
        items={sitcomRail}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        onSeeAll={onGoExploreSpecials}
        testId="home-rail-sitcom"
      />

      <HorizontalPosterRail
        title="장기 프로젝트 & 해외 여행"
        subtitle="봅슬레이·조정·레슬링부터 텔레파시·배낭여행까지"
        items={expeditionRail}
        urlMode={urlMode}
        onOpenDetail={onOpenDetail}
        onOpenQueueSheet={onOpenQueueSheet}
        onSeeAll={onGoExploreSpecials}
        testId="home-rail-expedition"
      />

      {/* 4. Quick Archive Studio Actions & Taste Picker Banner */}
      <section aria-label="빠른 실행" className="space-y-3 pt-2 border-t border-white/10">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[13px] font-black uppercase tracking-wider text-[#B3B3B3]">
            아카이브 바로가기
          </h2>
          <span className="text-[11px] text-[#8E8E8E] tabular-nums">
            원본 매칭 {statusCounts.full_available + statusCounts.segmented_only + statusCounts.partial_available} / 616화
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={onGoExploreSpecials}
            data-testid="quick-action-specials"
            className="min-h-[84px] p-4 rounded-2xl bg-[#181818] hover:bg-[#232323] border border-white/10 hover:border-white/25 flex flex-col items-start justify-between text-left transition-colors"
          >
            <ListVideo className="w-5 h-5 text-[#F5C518]" />
            <div>
              <p className="text-[14px] font-extrabold text-white">특집별 묶음</p>
              <p className="text-[11px] text-[#B3B3B3] tabular-nums mt-0.5">
                {dataset.specials.length}개 특집 1화부터
              </p>
            </div>
          </button>

          {onGoExploreOntology && (
            <button
              type="button"
              onClick={onGoExploreOntology}
              data-testid="quick-action-ontology-timeline"
              className="min-h-[84px] p-4 rounded-2xl bg-[#181818] hover:bg-[#232323] border border-[#E50914]/35 hover:border-[#E50914] flex flex-col items-start justify-between text-left transition-colors"
            >
              <CalendarRange className="w-5 h-5 text-[#E50914]" />
              <div>
                <p className="text-[14px] font-extrabold text-white">X축 시간 온톨로지</p>
                <p className="text-[11px] text-[#B3B3B3] mt-0.5">2005–2018 계보·멤버</p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={onGoExploreBeginner}
            data-testid="quick-action-beginner"
            className="min-h-[84px] p-4 rounded-2xl bg-[#181818] hover:bg-[#232323] border border-white/10 hover:border-white/25 flex flex-col items-start justify-between text-left transition-colors"
          >
            <Compass className="w-5 h-5 text-[#46D369]" />
            <div>
              <p className="text-[14px] font-extrabold text-white">입문자 명작선</p>
              <p className="text-[11px] text-[#B3B3B3] mt-0.5">대표 레전드 모음</p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleLaunchUnwatchedQueue}
            data-testid="quick-action-unwatched-queue"
            className="min-h-[84px] p-4 rounded-2xl bg-[#181818] hover:bg-[#232323] border border-[#F5C518]/35 hover:border-[#F5C518] flex flex-col items-start justify-between text-left transition-colors"
          >
            <Play className="w-5 h-5 fill-[#F5C518] text-[#F5C518]" />
            <div>
              <p className="text-[14px] font-extrabold text-white">안 본 화 큐</p>
              <p className="text-[11px] text-[#F5C518] font-bold tabular-nums mt-0.5">
                {unwatchedPlayableEpisodes.length}화 정주행 대기
              </p>
            </div>
          </button>
        </div>

        {/* Taste Picker Studio Strip */}
        <button
          type="button"
          onClick={onGoTaste}
          data-testid="home-go-taste-btn"
          className="w-full min-h-[60px] px-4 sm:px-5 py-3.5 rounded-2xl bg-[#181818] hover:bg-[#232323] border border-white/15 hover:border-[#F5C518]/50 flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E50914] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-white truncate">
                오늘 뭐 볼지 못 골랐다면? 5단계 취향 고르기
              </p>
              <p className="text-[12px] text-[#B3B3B3] truncate">
                분위기·호흡·멤버 조합·시대 기준으로 오늘의 특집을 1화부터 골라드립니다
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-full bg-[#F5C518] text-[#141414] text-[12px] font-black shrink-0">
            시작 →
          </span>
        </button>
      </section>

      {/* 5. Bookmarked Episodes Queue (Full List, No 3-item Truncation) */}
      <section
        aria-label="찜한 에피소드 바로 재생"
        data-testid="favorites-quick-card"
        className="space-y-3"
      >
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="w-4 h-4 fill-[#F5C518] text-[#F5C518]" />
            <h2 className="text-[16px] font-black text-white">찜한 에피소드 큐</h2>
          </div>
          <span className="text-[12px] font-extrabold px-2.5 py-0.5 rounded-full bg-[#F5C518]/15 border border-[#F5C518]/35 text-[#F5C518] tabular-nums">
            {bookmarkedEpisodes.length}화 찜됨
          </span>
        </div>

        <div className="bg-[#181818] rounded-2xl border border-white/10 p-4 space-y-3">
          {bookmarkedEpisodes.length > 0 ? (
            <>
              <div
                data-scroll-rail="true"
                className="w-full max-w-full overflow-x-auto no-scrollbar flex gap-2.5 pb-1"
              >
                {bookmarkedEpisodes.map((ep) => {
                  const thumb = getEpisodeThumbnailUrls(ep);
                  return (
                    <button
                      key={ep.episode_id}
                      type="button"
                      onClick={() => onOpenDetail(ep)}
                      className="w-[152px] shrink-0 text-left rounded-lg bg-[#232323] border border-white/10 hover:border-white/30 overflow-hidden transition"
                    >
                      <ThumbnailImage
                        thumbnailUrl={thumb.thumbnailUrl}
                        hqThumbnailUrl={thumb.hqThumbnailUrl}
                        alt={`${ep.title_ko} 썸네일`}
                        badge={`${ep.global_number}화`}
                        placeholderTitle={ep.title_ko}
                        formatId={ep.ontology.format[0]}
                        eraId={ep.era_id}
                        compact
                      />
                      <div className="p-2">
                        <p className="text-[10px] font-bold text-[#F5C518] tabular-nums">
                          통산 {ep.global_number}화
                        </p>
                        <p className="text-[11.5px] font-bold text-white truncate">
                          {ep.title_ko}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>

              <p
                data-testid="bookmarks-full-titles"
                className="text-[12.5px] text-[#B3B3B3] font-medium leading-relaxed break-keep"
              >
                {bookmarkedEpisodes.map((ep) => ep.title_ko).join(' · ')}
              </p>

              <div className="flex items-center gap-2">
                {bookmarkedPlan.isAvailable && bookmarkedPlan.primaryUrl ? (
                  bookmarkedPlan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenQueueSheet(
                          bookmarkedPlan,
                          `찜한 에피소드 큐 (${bookmarkedEpisodes.length}화)`
                        )
                      }
                      data-testid="home-play-bookmarks-btn"
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                    >
                      <Play className="w-4 h-4 fill-current shrink-0" />
                      <span className="truncate">
                        찜한 화 배치 큐 ({bookmarkedPlan.totalVideos}편)
                      </span>
                    </button>
                  ) : (
                    <a
                      href={bookmarkedPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="home-play-bookmarks-link"
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
                    >
                      <Play className="w-4 h-4 fill-current shrink-0" />
                      <span className="truncate">
                        찜한 화 바로 재생 ({bookmarkedPlan.totalVideos}편)
                      </span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                    </a>
                  )
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#232323] text-[#8E8E8E] text-[12px] font-semibold truncate"
                  >
                    재생 가능한 YouTube 원본 없음
                  </button>
                )}

                {bookmarkedPlan.isAvailable && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(
                        bookmarkedPlan,
                        `찜한 에피소드 큐 (${bookmarkedEpisodes.length}화)`
                      )
                    }
                    data-testid="home-bookmarks-queue-sheet-btn"
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-bold text-white shrink-0 transition"
                  >
                    큐 · 복사
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="text-[13px] text-[#8E8E8E] leading-relaxed">
              마음에 드는 레전드 회차의 책갈피(찜) 버튼을 누르면, 여기에서 원탭으로 나만의 정주행 큐를 바로 열 수 있습니다.
            </p>
          )}
        </div>
      </section>

      {/* 6. Minimal Dark OTT Footer Bar */}
      <section className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-extrabold text-white">
            YouTube 원본 아카이브 직결 ({urlMode === 'android_intent' ? 'Android Intent' : '표준 HTTPS'})
          </p>
          <p className="text-[11px] text-[#8E8E8E] tabular-nums mt-0.5">
            완편 {statusCounts.full_available} · 분할 {statusCounts.segmented_only} · 부분{' '}
            {statusCounts.partial_available} · 미등록 {statusCounts.unavailable_on_youtube} (편집본 0)
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenYouTubeGuide}
          data-testid="home-youtube-guide-btn"
          className="min-h-[40px] px-3.5 rounded-full bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-bold text-white flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5C518]" />
          <span>연결 안내</span>
        </button>
      </section>
    </div>
  );
}
