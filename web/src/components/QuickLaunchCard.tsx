import { useMemo, useState } from 'react';
import {
  Bookmark,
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
import {
  buildSeriesEntryUnits,
  getPartOrdinalInfo,
} from '../lib/seriesEntry';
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

  // Today's Mudo Pick: series-entry units (never cold-start on Part 2+ of a multi-part special)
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
    <div className="space-y-4" data-testid="home-tab-view">
      {/* 1. Today's Mudo 1-tap Recommendation */}
      {todayEpisode && todayPlan && (
        <section
          aria-label="오늘의 무도 추천"
          data-testid="today-mudo-card"
          className="bg-white rounded-2xl border border-[#E4E1D8] overflow-hidden"
        >
          <div className="bg-[#1B2E59] text-white px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2 h-2 rounded-full bg-[#F4B400] shrink-0" />
              <span className="text-[12px] font-bold tracking-tight truncate">
                오늘의 무도 원탭 추천
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPickOffset((prev) => prev + 1)}
              data-testid="refresh-today-pick-btn"
              className="min-h-[44px] px-3 rounded-lg bg-white/10 hover:bg-white/20 text-[12px] font-semibold flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>다른 화</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onOpenDetail(todayEpisode)}
            className="w-full block border-b border-[#E4E1D8]"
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

          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {isTodayMultiPartSeries && (
                <span
                  data-testid="today-series-entry-badge"
                  className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-[#FEF6DC] border border-[#F4B400] text-[#B45309] tabular-nums"
                >
                  특집 1화부터 · 총 {todayArcCount}화 연작
                </span>
              )}
              <span className="text-[11px] font-bold text-[#1B2E59] tabular-nums">
                {formatEpisodeNumberLabel(todayEpisode)}
              </span>
              <span className="text-[11px] text-[#5A5D66] tabular-nums">
                {todayEpisode.air_date}
              </span>
              {todayEra && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F6F5F0] border border-[#E4E1D8] text-[#5A5D66]">
                  {todayEra.short_label}
                </span>
              )}
            </div>

            <div>
              <h2 className="text-[18px] font-extrabold text-[#141519] leading-snug break-keep">
                {todayEpisode.title_ko}
              </h2>
              {todaySpecial && todaySpecial.title_ko !== todayEpisode.title_ko && (
                <p className="text-[12px] font-semibold text-[#B45309] mt-0.5">
                  특집 · {todaySpecial.title_ko} ({todaySpecial.episode_count}화)
                </p>
              )}
              <p className="mt-1.5 text-[13px] text-[#5A5D66] leading-relaxed line-clamp-3">
                {todayEpisode.synopsis_ko}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <AvailabilityBadge status={todayEpisode.youtube.availability_status} />
              {[
                ...todayEpisode.ontology.format.slice(0, 1),
                ...todayEpisode.ontology.mood.slice(0, 1),
                ...todayEpisode.ontology.themes.slice(0, 1),
              ].map((tagId) => (
                <span
                  key={tagId}
                  className="text-[11px] px-2 py-0.5 rounded bg-[#F6F5F0] text-[#5A5D66]"
                >
                  #{tagLabelMap.get(tagId) ?? tagId}
                </span>
              ))}
            </div>

            <div className="pt-1 flex items-center gap-2">
              {todayPlan.isAvailable && todayPlan.primaryUrl ? (
                <a
                  href={todayPlan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="today-mudo-launch-link"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F4B400] text-[#141519] text-[13px] font-extrabold flex items-center justify-center gap-1.5 hover:brightness-95 active:scale-[0.99] transition"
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
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F3F4F6] text-[#6B7280] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                >
                  <Tv className="w-4 h-4 shrink-0" />
                  <span className="truncate">공식 원본 미등록</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenDetail(todayEpisode)}
                data-testid="today-mudo-detail-btn"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#F6F5F0] border border-[#E4E1D8] text-[13px] font-semibold text-[#141519] shrink-0"
              >
                {isTodayMultiPartSeries ? '특집 상세 · 아크' : '상세 · 파트'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 2. Continue Watching (이어보기) */}
      <section
        aria-label="이어보기"
        data-testid="continue-watching-section"
        className="bg-white rounded-2xl border border-[#E4E1D8] p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-bold text-[#141519]">이어보기</h2>
          <span className="text-[11px] text-[#5A5D66] tabular-nums">
            진행 중 {continueList.length}화
          </span>
        </div>

        {continueList.length > 0 ? (
          <div className="space-y-2">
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
                  className="rounded-xl bg-[#F6F5F0] border border-[#E4E1D8] p-2.5 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onOpenDetail(ep)}
                    className="min-w-0 flex-1 text-left min-h-[44px] flex items-center gap-2.5"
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
                      className="w-20 shrink-0 rounded-lg border border-[#E4E1D8]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-[#1B2E59] tabular-nums truncate">
                        {formatEpisodeNumberLabel(ep)}
                        {ordinalInfo && ordinalInfo.total > 0
                          ? ` · 다음 ${ordinalInfo.ordinal}/${ordinalInfo.total}번째 영상${
                              ordinalInfo.rawPartIndex !== ordinalInfo.ordinal
                                ? ` (원본 ${ordinalInfo.rawPartIndex}편)`
                                : ''
                            }`
                          : ''}
                      </p>
                      <p className="text-[13px] font-bold text-[#141519] truncate">{ep.title_ko}</p>
                    </div>
                  </button>

                  {nextPlan.isAvailable && nextPlan.primaryUrl && (
                    <a
                      href={nextPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid={`continue-launch-${ep.episode_id}`}
                      className="min-h-[44px] px-3 rounded-lg bg-[#1B2E59] text-white text-[12px] font-semibold flex items-center gap-1 shrink-0"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>
                        {ordinalInfo && ordinalInfo.total > 0
                          ? `${ordinalInfo.ordinal}번째 재생`
                          : '이어보기'}
                      </span>
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[12px] text-[#5A5D66] leading-relaxed">
            아직 시청 중인 회차가 없습니다. 회차 상세에서 파트를 일부만 체크하면 다음 편부터 바로 이어볼 수 있습니다.
          </p>
        )}
      </section>

      {/* 3. Favorites / Rewatch Queue (찜한 에피소드 바로 재생) */}
      <section
        aria-label="찜한 에피소드 바로 재생"
        data-testid="favorites-quick-card"
        className="bg-white rounded-2xl border border-[#E4E1D8] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Bookmark className="w-4 h-4 fill-[#F4B400] text-[#B45309]" />
            <h2 className="text-[14px] font-bold text-[#141519]">찜한 에피소드 바로 재생</h2>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#FEF6DC] text-[#B45309] tabular-nums">
            {bookmarkedEpisodes.length}화 찜됨
          </span>
        </div>

        {bookmarkedEpisodes.length > 0 ? (
          <>
            <p className="text-[12px] text-[#5A5D66] truncate">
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
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#1B2E59] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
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
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#1B2E59] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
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
                  className="min-h-[44px] px-3 rounded-xl bg-[#F6F5F0] border border-[#E4E1D8] text-[12px] font-semibold text-[#141519] shrink-0"
                >
                  큐 · 복사
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="text-[12px] text-[#5A5D66] leading-relaxed">
            마음에 드는 레전드 회차의 책갈피(찜) 버튼을 누르면, 여기에서 원탭으로 나만의 정주행 큐를 바로 열 수 있습니다.
          </p>
        )}
      </section>

      {/* 4. Quick Actions */}
      <section aria-label="빠른 실행" className="space-y-2">
        <h2 className="text-[13px] font-bold text-[#5A5D66] px-0.5">빠르게 골라보기</h2>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={onGoExploreSpecials}
            data-testid="quick-action-specials"
            className="min-h-[76px] p-3 rounded-xl bg-white border border-[#E4E1D8] hover:border-[#1B2E59]/40 flex flex-col items-start justify-between text-left"
          >
            <ListVideo className="w-4 h-4 text-[#1B2E59]" />
            <div>
              <p className="text-[12px] font-bold text-[#141519]">특집별 묶음</p>
              <p className="text-[10px] text-[#5A5D66] tabular-nums">
                {dataset.specials.length}개 특집
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={onGoExploreBeginner}
            data-testid="quick-action-beginner"
            className="min-h-[76px] p-3 rounded-xl bg-white border border-[#E4E1D8] hover:border-[#1B2E59]/40 flex flex-col items-start justify-between text-left"
          >
            <Compass className="w-4 h-4 text-[#157347]" />
            <div>
              <p className="text-[12px] font-bold text-[#141519]">입문자 추천</p>
              <p className="text-[10px] text-[#5A5D66]">대표 명작선</p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleLaunchUnwatchedQueue}
            data-testid="quick-action-unwatched-queue"
            className="min-h-[76px] p-3 rounded-xl bg-[#FEF6DC] border border-[#F4B400]/70 hover:border-[#B45309] flex flex-col items-start justify-between text-left"
          >
            <Play className="w-4 h-4 fill-[#B45309] text-[#B45309]" />
            <div>
              <p className="text-[12px] font-bold text-[#141519]">안 본 화 큐</p>
              <p className="text-[10px] text-[#B45309] font-semibold tabular-nums">
                {unwatchedPlayableEpisodes.length}화 대기
              </p>
            </div>
          </button>
        </div>

        {/* Taste Picker Banner */}
        <button
          type="button"
          onClick={onGoTaste}
          data-testid="home-go-taste-btn"
          className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-white border border-[#E4E1D8] hover:border-[#1B2E59]/40 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#E9EEF7] text-[#1B2E59] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[#141519] truncate">
                오늘 뭐 볼지 못 골랐다면? 5단계 취향 고르기
              </p>
              <p className="text-[11px] text-[#5A5D66] truncate">
                분위기·호흡·멤버·시대 기준으로 딱 맞는 특집 추천
              </p>
            </div>
          </div>
          <span className="text-[12px] font-bold text-[#1B2E59] shrink-0">시작</span>
        </button>
      </section>

      {/* 5. Coverage & YouTube Guide Trigger */}
      <section className="bg-white rounded-2xl border border-[#E4E1D8] p-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-bold text-[#141519]">
            YouTube 원본 아카이브 연결 ({urlMode === 'android_intent' ? 'Android Intent' : '표준 HTTPS'})
          </p>
          <p className="text-[11px] text-[#5A5D66] tabular-nums truncate mt-0.5">
            완편 {statusCounts.full_available} · 분할 {statusCounts.segmented_only} · 부분{' '}
            {statusCounts.partial_available} · 미등록 {statusCounts.unavailable_on_youtube}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenYouTubeGuide}
          data-testid="home-youtube-guide-btn"
          className="min-h-[44px] px-3 rounded-lg bg-[#F6F5F0] border border-[#E4E1D8] text-[12px] font-semibold text-[#1B2E59] flex items-center gap-1 shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>연결 안내</span>
        </button>
      </section>
    </div>
  );
}
