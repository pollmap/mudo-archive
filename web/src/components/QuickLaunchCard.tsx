import { useMemo, useState } from 'react';
import {
  Bookmark,
  CalendarRange,
  Compass,
  ExternalLink,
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
import { buildSeriesEntryUnits, getPartOrdinalInfo } from '../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildEpisodeQueuePlan } from '../lib/youtubeLinker';
import {
  getBookmarkedEpisodeIds,
  getContinueWatching,
  getEpisodeWatchStatus,
  getNextUnwatchedPartIndex,
  getWatchedPartKeySet,
} from '../lib/watchStore';
import {
  AvailabilityBadge,
  buildOntologyLabelMap,
  formatEpisodeNumberLabel,
} from './EpisodeCard';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

interface QuickLaunchCardProps {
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
    () => getContinueWatching(watchState, dataset.episodes, 4),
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

  const statusCounts = dataset.coverageReport.status_counts;

  return (
    <div className="space-y-8" data-testid="home-tab-view">
      {/* 1. Editorial Hero — Today's Mudo 1-Tap Pick (Always starts at Part 1) */}
      {todayEpisode && todayPlan && (
        <section
          aria-label="오늘의 무도 추천"
          data-testid="today-mudo-card"
          className="rounded-2xl bg-[#231F20] text-[#FAF8F2] overflow-hidden shadow-[0_12px_36px_rgba(35,31,32,0.14)]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12">
            {/* Hero 16:9 HD Thumbnail */}
            <div className="lg:col-span-7 relative bg-[#181516]">
              <button
                type="button"
                onClick={() => onOpenDetail(todayEpisode)}
                className="w-full h-full block group focus:outline-none"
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
                  className="lg:h-full"
                />
              </button>

              {/* Floating Top Overlay Label */}
              <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#231F20]/85 backdrop-blur-sm text-[11px] font-extrabold text-[#FFCB05]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#FFCB05]" />
                  오늘의 무도 원탭 추천
                </span>
                <button
                  type="button"
                  onClick={() => setPickOffset((prev) => prev + 1)}
                  data-testid="refresh-today-pick-btn"
                  className="pointer-events-auto min-h-[38px] px-3 rounded-full bg-[#231F20]/85 hover:bg-[#231F20] backdrop-blur-sm border border-white/15 text-[#FAF8F2] text-[12px] font-bold flex items-center gap-1.5 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#FFCB05]" />
                  <span>다른 화</span>
                </button>
              </div>
            </div>

            {/* Editorial Metadata & Instant Play CTA */}
            <div className="lg:col-span-5 p-5 md:p-6 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {isTodayMultiPartSeries && (
                    <span
                      data-testid="today-series-entry-badge"
                      className="text-[11px] font-black px-2 py-0.5 rounded bg-[#FFCB05] text-[#231F20] tabular-nums"
                    >
                      특집 1화부터 · 총 {todayArcCount}화 연작
                    </span>
                  )}
                  <span className="text-[11px] font-bold text-[#FFCB05] tabular-nums">
                    {formatEpisodeNumberLabel(todayEpisode)}
                  </span>
                  <span className="text-[11px] text-[#FAF8F2]/65 tabular-nums">
                    {todayEpisode.air_date}
                  </span>
                  {todayEra && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-white/10 text-[#FAF8F2]/85">
                      {todayEra.short_label}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-[20px] md:text-[24px] font-black text-white leading-tight tracking-tight break-keep">
                    {todayEpisode.title_ko}
                  </h2>
                  {todaySpecial && todaySpecial.title_ko !== todayEpisode.title_ko && (
                    <p className="text-[12px] font-bold text-[#FFCB05]/90 mt-1">
                      특집 · {todaySpecial.title_ko} ({todaySpecial.episode_count}화)
                    </p>
                  )}
                  <p className="mt-2.5 text-[13px] text-[#FAF8F2]/75 leading-relaxed line-clamp-3">
                    {todayEpisode.synopsis_ko}
                  </p>
                </div>

                {todayEpisode.cast_members.length > 0 && (
                  <p className="text-[11px] text-[#FAF8F2]/60 leading-relaxed">
                    출연 · {todayEpisode.cast_members.join(' · ')}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  <AvailabilityBadge status={todayEpisode.youtube.availability_status} />
                  {[
                    ...todayEpisode.ontology.format.slice(0, 1),
                    ...todayEpisode.ontology.mood.slice(0, 1),
                    ...todayEpisode.ontology.themes.slice(0, 1),
                  ].map((tagId) => (
                    <span
                      key={tagId}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-white/10 text-[#FAF8F2]/80"
                    >
                      #{tagLabelMap.get(tagId) ?? tagId}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center gap-2">
                {todayPlan.isAvailable && todayPlan.primaryUrl ? (
                  <a
                    href={todayPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="today-mudo-launch-link"
                    className="flex-1 min-w-0 min-h-[46px] px-4 rounded-xl bg-[#FFCB05] text-[#231F20] text-[14px] font-black flex items-center justify-center gap-1.5 hover:brightness-95 active:scale-[0.99] transition"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">
                      {isTodayMultiPartSeries ? '1화부터 바로 보기' : 'YouTube 바로 보기'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled
                    className="flex-1 min-w-0 min-h-[46px] px-4 rounded-xl bg-white/10 text-white/50 text-[13px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <Tv className="w-4 h-4 shrink-0" />
                    <span className="truncate">공식 원본 미등록</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenDetail(todayEpisode)}
                  data-testid="today-mudo-detail-btn"
                  className="min-h-[46px] px-4 rounded-xl bg-white/12 hover:bg-white/20 text-[#FAF8F2] text-[13px] font-bold shrink-0 transition"
                >
                  {isTodayMultiPartSeries ? '특집 아크' : '상세 · 파트'}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 2. Quick Editorial Jump Strip (Clean Borderless Studio Tiles) */}
      <section aria-label="빠른 실행" className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[13px] font-black uppercase tracking-wider text-[#665E60]">
            아카이브 바로가기
          </h2>
          <span className="text-[11px] text-[#665E60] tabular-nums">
            원본 매칭 {statusCounts.full_available + statusCounts.segmented_only + statusCounts.partial_available} / 616화
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={onGoExploreSpecials}
            data-testid="quick-action-specials"
            className="min-h-[84px] p-4 rounded-2xl bg-white border border-[#E4DFD3] hover:border-[#231F20] flex flex-col items-start justify-between text-left transition-colors"
          >
            <ListVideo className="w-5 h-5 text-[#231F20]" />
            <div>
              <p className="text-[14px] font-extrabold text-[#231F20]">특집별 묶음</p>
              <p className="text-[11px] text-[#665E60] tabular-nums mt-0.5">
                {dataset.specials.length}개 특집 1화부터
              </p>
            </div>
          </button>

          {onGoExploreOntology && (
            <button
              type="button"
              onClick={onGoExploreOntology}
              data-testid="quick-action-ontology-timeline"
              className="min-h-[84px] p-4 rounded-2xl bg-[#E8ECDA] border border-[#D4DAC0] hover:border-[#231F20] flex flex-col items-start justify-between text-left transition-colors"
            >
              <CalendarRange className="w-5 h-5 text-[#231F20]" />
              <div>
                <p className="text-[14px] font-extrabold text-[#231F20]">X축 시간 온톨로지</p>
                <p className="text-[11px] text-[#4A503E] mt-0.5">2005–2018 계보·멤버</p>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={onGoExploreBeginner}
            data-testid="quick-action-beginner"
            className="min-h-[84px] p-4 rounded-2xl bg-white border border-[#E4DFD3] hover:border-[#231F20] flex flex-col items-start justify-between text-left transition-colors"
          >
            <Compass className="w-5 h-5 text-[#147A4B]" />
            <div>
              <p className="text-[14px] font-extrabold text-[#231F20]">입문자 명작선</p>
              <p className="text-[11px] text-[#665E60] mt-0.5">대표 레전드 모음</p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleLaunchUnwatchedQueue}
            data-testid="quick-action-unwatched-queue"
            className="min-h-[84px] p-4 rounded-2xl bg-[#FFF7D6] border border-[#F2D35B] hover:border-[#231F20] flex flex-col items-start justify-between text-left transition-colors"
          >
            <Play className="w-5 h-5 fill-[#231F20] text-[#231F20]" />
            <div>
              <p className="text-[14px] font-extrabold text-[#231F20]">안 본 화 큐</p>
              <p className="text-[11px] text-[#855C00] font-bold tabular-nums mt-0.5">
                {unwatchedPlayableEpisodes.length}화 정주행 대기
              </p>
            </div>
          </button>
        </div>

        {/* Taste Picker Editorial Strip */}
        <button
          type="button"
          onClick={onGoTaste}
          data-testid="home-go-taste-btn"
          className="w-full min-h-[60px] px-5 py-3.5 rounded-2xl bg-[#231F20] text-[#FAF8F2] hover:bg-[#322C2E] flex items-center justify-between gap-3 text-left transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FFCB05] text-[#231F20] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-extrabold text-white truncate">
                오늘 뭐 볼지 못 골랐다면? 5단계 취향 고르기
              </p>
              <p className="text-[12px] text-[#FAF8F2]/65 truncate">
                분위기·호흡·멤버 조합·시대 기준으로 오늘의 특집을 1화부터 골라드립니다
              </p>
            </div>
          </div>
          <span className="px-3 py-1.5 rounded-full bg-[#FFCB05] text-[#231F20] text-[12px] font-black shrink-0">
            시작 →
          </span>
        </button>
      </section>

      {/* 3. Continue Watching + Bookmarked Queue (2-Column Editorial Split on Desktop) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-[#E4DFD3]">
        {/* Continue Watching */}
        <section
          aria-label="이어보기"
          data-testid="continue-watching-section"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-[16px] font-black text-[#231F20]">이어보기</h2>
            <span className="text-[12px] font-bold text-[#665E60] tabular-nums">
              진행 중 {continueList.length}화
            </span>
          </div>

          {continueList.length > 0 ? (
            <div className="divide-y divide-[#E4DFD3] bg-white rounded-2xl border border-[#E4DFD3] overflow-hidden">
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
                    className="p-3 flex items-center justify-between gap-2.5"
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
                        <p className="text-[11px] font-bold text-[#665E60] tabular-nums truncate">
                          {formatEpisodeNumberLabel(ep)}
                          {ordinalInfo && ordinalInfo.total > 0
                            ? ` · 다음 ${ordinalInfo.ordinal}/${ordinalInfo.total}번째 영상`
                            : ''}
                        </p>
                        <p className="text-[13px] font-extrabold text-[#231F20] truncate">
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
                        className="min-h-[40px] px-3 rounded-lg bg-[#231F20] text-[#FFCB05] text-[12px] font-extrabold flex items-center gap-1 shrink-0"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          {ordinalInfo && ordinalInfo.total > 0
                            ? `${ordinalInfo.ordinal}번째`
                            : '이어보기'}
                        </span>
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[13px] text-[#665E60] leading-relaxed bg-white/70 rounded-2xl border border-[#E4DFD3] p-4">
              아직 시청 중인 회차가 없습니다. 회차 상세에서 파트를 일부 체크하면 다음 편부터 바로 이어볼 수 있습니다.
            </p>
          )}
        </section>

        {/* Favorites / Rewatch Queue */}
        <section
          aria-label="찜한 에피소드 바로 재생"
          data-testid="favorites-quick-card"
          className="space-y-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Bookmark className="w-4 h-4 fill-[#FFCB05] text-[#231F20]" />
              <h2 className="text-[16px] font-black text-[#231F20]">찜한 에피소드 큐</h2>
            </div>
            <span className="text-[12px] font-extrabold px-2 py-0.5 rounded-full bg-[#FFF7D6] text-[#855C00] tabular-nums">
              {bookmarkedEpisodes.length}화 찜됨
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-[#E4DFD3] p-4 space-y-3">
            {bookmarkedEpisodes.length > 0 ? (
              <>
                <p className="text-[13px] text-[#4A3F42] font-medium truncate">
                  {bookmarkedEpisodes
                    .slice(0, 3)
                    .map((ep) => ep.title_ko)
                    .join(' · ')}
                  {bookmarkedEpisodes.length > 3 ? ` 외 ${bookmarkedEpisodes.length - 3}화` : ''}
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
                        className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-[#231F20] text-[#FFCB05] text-[13px] font-extrabold flex items-center justify-center gap-1.5"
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
                        className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl bg-[#231F20] text-[#FFCB05] text-[13px] font-extrabold flex items-center justify-center gap-1.5"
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
                      className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F3F4F6] text-[#6B7280] text-[12px] font-semibold truncate"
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
                      className="min-h-[44px] px-3.5 rounded-xl bg-[#FAF8F2] border border-[#E4DFD3] text-[12px] font-bold text-[#231F20] shrink-0"
                    >
                      큐 · 복사
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="text-[13px] text-[#665E60] leading-relaxed">
                마음에 드는 레전드 회차의 책갈피(찜) 버튼을 누르면, 여기에서 원탭으로 나만의 정주행 큐를 바로 열 수 있습니다.
              </p>
            )}
          </div>
        </section>
      </div>

      {/* 4. Minimal Footer Bar — Archive Coverage & YouTube Mode */}
      <section className="pt-4 border-t border-[#E4DFD3] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-extrabold text-[#231F20]">
            YouTube 원본 아카이브 직결 ({urlMode === 'android_intent' ? 'Android Intent' : '표준 HTTPS'})
          </p>
          <p className="text-[11px] text-[#665E60] tabular-nums mt-0.5">
            완편 {statusCounts.full_available} · 분할 {statusCounts.segmented_only} · 부분{' '}
            {statusCounts.partial_available} · 미등록 {statusCounts.unavailable_on_youtube} (편집본 0)
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenYouTubeGuide}
          data-testid="home-youtube-guide-btn"
          className="min-h-[40px] px-3.5 rounded-full bg-white border border-[#E4DFD3] hover:border-[#231F20] text-[12px] font-bold text-[#231F20] flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>연결 안내</span>
        </button>
      </section>
    </div>
  );
}
