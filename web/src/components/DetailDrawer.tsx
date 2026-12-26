import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  Circle,
  ExternalLink,
  ListVideo,
  MapPin,
  Play,
  Tv,
  Users,
  X,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  Era,
  KoSource,
  OntologyAxisKey,
  OntologyConfig,
  PlaylistEntry,
  Special,
  WatchState,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getDatasetSync, getPlaylistById } from '../lib/dataLoader';
import { buildOrderedSpecialArc, getPartOrdinalInfo } from '../lib/seriesEntry';
import {
  buildEpisodeLinkPlan,
  buildPartWatchUrl,
  buildSpecialLinkPlan,
  getSortedOriginalParts,
} from '../lib/youtubeLinker';
import { getEpisodeWatchStatus, isEpisodeBookmarked, isPartWatched } from '../lib/watchStore';
import {
  AvailabilityBadge,
  buildOntologyLabelMap,
  formatDurationKo,
  formatEpisodeNumberLabel,
} from './EpisodeCard';
import SpecialArcVisualizer from './SpecialArcVisualizer';
import {
  ThumbnailImage,
  getEpisodeThumbnailUrls,
  getPartThumbnailUrls,
} from './ThumbnailImage';

interface DetailDrawerProps {
  episode: Episode | null;
  dataset?: ArchiveDataset;
  era?: Era;
  special?: Special;
  specialEpisodes: Episode[];
  specialPlaylist?: PlaylistEntry;
  prevEpisode?: Episode;
  nextEpisode?: Episode;
  relatedSpecials: Special[];
  ontology: OntologyConfig;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  onClose: () => void;
  onSelectEpisode: (episode: Episode) => void;
  onSelectSpecial: (special: Special) => void;
  onToggleWatched: (episode: Episode) => void;
  onTogglePartWatched: (episode: Episode, partIndex: number) => void;
  onToggleBookmark: (episodeId: string) => void;
  onSelectOntologyTag: (axis: OntologyAxisKey, tagId: string) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const KO_SOURCE_LABEL: Record<KoSource, string> = {
  youtube_official: '공식 YouTube 메타 기반',
  kowiki: '한국어 백과 정리',
  curated_ko: '아카이브 정본 큐레이션',
  enwiki_localized: '방영 기록 아카이브 정리',
};

const AXIS_LABELS: Array<{ key: OntologyAxisKey; label: string }> = [
  { key: 'format', label: '포맷' },
  { key: 'themes', label: '테마' },
  { key: 'members_focus', label: '멤버' },
  { key: 'mood', label: '분위기' },
  { key: 'viewing_context', label: '시청 상황' },
  { key: 'intensity', label: '몰입도' },
];

export default function DetailDrawer({
  episode,
  dataset,
  era,
  special,
  specialEpisodes,
  specialPlaylist,
  prevEpisode,
  nextEpisode,
  relatedSpecials,
  ontology,
  watchState,
  urlMode,
  onClose,
  onSelectEpisode,
  onSelectSpecial,
  onToggleWatched,
  onTogglePartWatched,
  onToggleBookmark,
  onSelectOntologyTag,
  onOpenQueueSheet,
}: DetailDrawerProps) {
  if (!episode) return null;

  const activeDataset = dataset ?? getDatasetSync() ?? undefined;
  const tagLabelMap = buildOntologyLabelMap(ontology);
  const watchStatus = getEpisodeWatchStatus(watchState, episode.episode_id);
  const isBookmarked = isEpisodeBookmarked(watchState, episode.episode_id);

  const heroThumb = getEpisodeThumbnailUrls(episode);
  const episodePlan = buildEpisodeLinkPlan(episode, { urlMode });
  const sortedParts = getSortedOriginalParts(episode);
  const watchedPartCount = sortedParts.filter((p) =>
    isPartWatched(watchState, episode.episode_id, p.part_index)
  ).length;

  const orderedSpecialEpisodes = special
    ? buildOrderedSpecialArc(special, specialEpisodes, activeDataset)
    : [...specialEpisodes].sort((a, b) => a.global_number - b.global_number);

  const showSpecialSection = Boolean(
    special && (special.episode_count > 1 || orderedSpecialEpisodes.length > 1 || special.playlist_id)
  );
  const resolvedSpecialPlaylist =
    specialPlaylist ??
    (special?.playlist_id ? getPlaylistById(special.playlist_id, activeDataset) : undefined);
  const isReverseOrder = Boolean(resolvedSpecialPlaylist?.is_reverse_order);

  const specialFullPlan =
    showSpecialSection && special
      ? buildSpecialLinkPlan(special, orderedSpecialEpisodes, {
          urlMode,
          isReverseOrder,
        })
      : null;
  const specialFromHerePlan =
    showSpecialSection && special
      ? buildSpecialLinkPlan(special, orderedSpecialEpisodes, {
          startFromEpisodeId: episode.episode_id,
          urlMode,
          isReverseOrder,
        })
      : null;

  const fallbackDatasetForViz: ArchiveDataset = activeDataset ?? {
    eras: era ? [era] : [],
    ontology,
    specials: special ? [special, ...relatedSpecials] : relatedSpecials,
    episodes: orderedSpecialEpisodes.length > 0 ? orderedSpecialEpisodes : [episode],
    youtubeCatalog: [],
    playlists: resolvedSpecialPlaylist ? [resolvedSpecialPlaylist] : [],
    coverageReport: {
      generated_at: '',
      total_episodes: orderedSpecialEpisodes.length || 1,
      status_counts: {
        full_available: 0,
        partial_available: 0,
        segmented_only: 0,
        unavailable_on_youtube: 0,
      },
      tier_counts: {
        original_full_part: 0,
        original_single_full: 0,
        original_segmented_playlist: 0,
        edited_highlight: 0,
        edited_compilation: 0,
        unavailable: 0,
      },
      total_youtube_videos_scanned: 0,
      unique_catalog_videos: 0,
      dedup_removed_total: 0,
      excluded_edited_count: 0,
      excluded_live_or_invalid_count: 0,
      unmatched_episode_ids: [],
      ko_source_counts: {
        youtube_official: 0,
        kowiki: 0,
        curated_ko: 0,
        enwiki_localized: 0,
      },
    },
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-[#231F20]/60 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${episode.title_ko} 상세 정보`}
      data-testid="detail-drawer"
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[680px] max-h-[90vh] bg-[#FAF8F2] rounded-t-2xl sm:rounded-2xl border border-[#E4DFD3] flex flex-col overflow-hidden">
        {/* Top Sheet Header */}
        <div className="bg-white border-b border-[#E4DFD3] px-4 py-3 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="text-[11px] font-bold text-[#231F20] tabular-nums">
                {formatEpisodeNumberLabel(episode)}
              </span>
              <span className="text-[11px] text-[#665E60] tabular-nums">{episode.air_date}</span>
              {era && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#FAF8F2] border border-[#E4DFD3] text-[#665E60]">
                  {era.short_label}
                </span>
              )}
            </div>
            <h2 className="text-[17px] font-extrabold text-[#231F20] leading-snug break-keep">
              {episode.title_ko}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            data-testid="close-detail-drawer-btn"
            className="min-h-[44px] min-w-[44px] rounded-lg bg-[#FAF8F2] border border-[#E4DFD3] flex items-center justify-center text-[#231F20] shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 safe-bottom-sheet">
          {/* Hero 16:9 Thumbnail */}
          <ThumbnailImage
            thumbnailUrl={heroThumb.thumbnailUrl}
            hqThumbnailUrl={heroThumb.hqThumbnailUrl}
            alt={`${episode.title_ko} 대표 썸네일`}
            badge={`통산 ${episode.global_number}화`}
            placeholderTitle={episode.title_ko}
            placeholderSubtitle={episode.air_date}
            formatId={episode.ontology.format[0]}
            eraId={episode.era_id}
            className="rounded-xl border border-[#E4DFD3]"
            testId="detail-hero-thumbnail"
          />

          {/* Status + Quick Actions */}
          <div className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <AvailabilityBadge status={episode.youtube.availability_status} />
                <span
                  data-testid="detail-watch-status"
                  className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                    watchStatus === 'watched'
                      ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#147A4B]'
                      : watchStatus === 'in_progress'
                        ? 'bg-[#E8ECDA] border-[#D4DAC0] text-[#231F20]'
                        : 'bg-[#FAF8F2] border-[#E4DFD3] text-[#665E60]'
                  }`}
                >
                  {watchStatus === 'watched'
                    ? '시청 완료'
                    : watchStatus === 'in_progress'
                      ? '시청 중'
                      : '안 본 화'}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleBookmark(episode.episode_id)}
                  data-testid="detail-bookmark-btn"
                  aria-pressed={isBookmarked}
                  className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 ${
                    isBookmarked
                      ? 'bg-[#FFF7D6] border-[#FFCB05] text-[#B45309]'
                      : 'bg-[#FAF8F2] border-[#E4DFD3] text-[#231F20]'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${isBookmarked ? 'fill-[#FFCB05] text-[#B45309]' : ''}`}
                  />
                  <span>{isBookmarked ? '찜됨' : '찜하기'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWatched(episode)}
                  data-testid="detail-watch-all-btn"
                  aria-pressed={watchStatus === 'watched'}
                  className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 ${
                    watchStatus === 'watched'
                      ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#147A4B]'
                      : 'bg-white border-[#E4DFD3] text-[#231F20]'
                  }`}
                >
                  {watchStatus === 'watched' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#147A4B]" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#665E60]" />
                  )}
                  <span>{watchStatus === 'watched' ? '회차 완료' : '전체 완료'}</span>
                </button>
              </div>
            </div>

            {/* Single-Episode Primary YouTube Launch */}
            <div className="pt-2 border-t border-[#E4DFD3]/70 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#665E60]">
                <span className="font-semibold text-[#231F20]">
                  이 회차만 바로 보기 ({episodePlan.strategyLabel})
                </span>
                <span>
                  {sortedParts.length > 0 ? `${sortedParts.length}개 원본 파트` : '미등록'}
                </span>
              </div>

              {episodePlan.isAvailable && episodePlan.primaryUrl ? (
                <div className="flex items-center gap-2">
                  <a
                    href={episodePlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="detail-youtube-launch-link"
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#231F20] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span className="truncate">
                      {episodePlan.level === 1
                        ? '회차 공식 재생목록 열기'
                        : episodePlan.level === 3
                          ? 'YouTube 원본 영상 열기'
                          : 'YouTube 연속 큐로 열기'}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  </a>

                  <button
                    type="button"
                    onClick={() => onOpenQueueSheet(episodePlan, episode.title_ko)}
                    data-testid="detail-open-export-btn"
                    className="min-h-[44px] px-3 rounded-lg bg-[#FAF8F2] border border-[#E4DFD3] text-[12px] font-semibold text-[#231F20] shrink-0"
                  >
                    ID 복사
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-[#F3F4F6] border border-[#E5E7EB] text-[12px] text-[#6B7280] flex items-center gap-2">
                  <Tv className="w-4 h-4 shrink-0" />
                  <span>{episodePlan.noteKo}</span>
                </div>
              )}

              {episodePlan.isAvailable && (
                <p className="text-[11px] text-[#665E60] leading-relaxed">
                  {episodePlan.noteKo}
                </p>
              )}
            </div>
          </div>

          {/* Per-Part Launcher & Checkboxes */}
          {sortedParts.length > 0 && (
            <section className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-bold text-[#231F20]">
                  원본 파트별 실행 &amp; 시청 체크
                </h3>
                <span
                  data-testid="detail-part-progress-label"
                  className="text-[11px] font-semibold text-[#231F20] tabular-nums"
                >
                  {watchedPartCount} / {sortedParts.length}편 완료
                </span>
              </div>
              <p className="text-[11px] text-[#665E60]">
                파트를 모두 체크하면 이 회차가 자동으로 시청 완료 처리됩니다.
              </p>

              <div className="space-y-2">
                {sortedParts.map((part) => {
                  const checked = isPartWatched(watchState, episode.episode_id, part.part_index);
                  const partUrl = buildPartWatchUrl(part.video_id, urlMode);
                  const dur = formatDurationKo(part.duration_sec);
                  const partThumb = getPartThumbnailUrls(part);
                  const ordinalInfo = getPartOrdinalInfo(episode, part.part_index);
                  const hasNonZeroOffset = ordinalInfo.rawPartIndex !== ordinalInfo.ordinal;

                  return (
                    <div
                      key={part.video_id}
                      data-testid={`detail-part-row-${part.part_index}`}
                      className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                        checked
                          ? 'bg-[#ECFDF3] border-[#ABEFC6]'
                          : 'bg-[#FAF8F2] border-[#E4DFD3]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ThumbnailImage
                          thumbnailUrl={partThumb.thumbnailUrl}
                          hqThumbnailUrl={partThumb.hqThumbnailUrl}
                          alt={`${episode.title_ko} ${ordinalInfo.ordinal}편 썸네일`}
                          badge={`${ordinalInfo.ordinal}편`}
                          placeholderTitle={part.title}
                          formatId={episode.ontology.format[0]}
                          eraId={episode.era_id}
                          compact
                          className="w-24 shrink-0 rounded-md border border-[#E4DFD3]"
                          testId={`detail-part-thumb-${part.part_index}`}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              data-testid={`part-ordinal-label-${part.part_index}`}
                              className="text-[12px] font-bold text-[#231F20] tabular-nums shrink-0"
                            >
                              {ordinalInfo.ordinal}편
                            </span>
                            {hasNonZeroOffset && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-[#E4DFD3] text-[#665E60] tabular-nums shrink-0">
                                원본 #{ordinalInfo.rawPartIndex}
                              </span>
                            )}
                            <span className="text-[11px] text-[#665E60] truncate">
                              {part.channel_name}
                              {dur ? ` · ${dur}` : ''}
                            </span>
                          </div>
                          <p className="text-[12px] text-[#231F20] font-medium line-clamp-2 leading-snug mt-0.5">
                            {part.title}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onTogglePartWatched(episode, part.part_index)}
                          data-testid={`part-checkbox-${part.part_index}`}
                          aria-pressed={checked}
                          aria-label={`${ordinalInfo.ordinal}편 시청 완료 체크`}
                          className={`flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
                            checked
                              ? 'bg-white border-[#147A4B] text-[#147A4B]'
                              : 'bg-white border-[#E4DFD3] text-[#665E60]'
                          }`}
                        >
                          {checked ? (
                            <CheckCircle2 className="w-4 h-4 text-[#147A4B] shrink-0" />
                          ) : (
                            <Circle className="w-4 h-4 shrink-0" />
                          )}
                          <span className="truncate">
                            {checked ? '시청 완료됨' : `${ordinalInfo.ordinal}편 완료 체크`}
                          </span>
                        </button>

                        <a
                          href={partUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`part-launch-${part.part_index}`}
                          className="min-h-[44px] px-3.5 rounded-lg bg-white border border-[#E4DFD3] text-[12px] font-semibold text-[#231F20] flex items-center gap-1 shrink-0 hover:border-[#231F20]"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>재생</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Special Playlist Separation Section */}
          {showSpecialSection && special && (
            <section className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-[#B45309]">소속 특집 묶음</span>
                  <h3 className="text-[14px] font-bold text-[#231F20]">{special.title_ko}</h3>
                </div>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#FFF7D6] text-[#B45309] tabular-nums">
                  총 {special.episode_count}화
                </span>
              </div>
              <p className="text-[12px] text-[#665E60] leading-relaxed">{special.summary_ko}</p>

              {orderedSpecialEpisodes.length >= 2 && (
                <SpecialArcVisualizer
                  special={special}
                  dataset={fallbackDatasetForViz}
                  watchState={watchState}
                  activeEpisodeId={episode.episode_id}
                  onSelectEpisode={onSelectEpisode}
                  onSelectSpecial={onSelectSpecial}
                  compact
                />
              )}

              {isReverseOrder && (
                <div
                  data-testid="detail-reverse-order-warning"
                  className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] p-2.5 flex items-start gap-2 text-[11px] text-[#B45309] leading-relaxed"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    이 공식 재생목록은 최신 화부터 <strong>역순 정렬</strong>되어 있습니다. 방영순 정주행을 위해 아래 버튼은 1화부터 순서대로 재생되는 연속 큐로 연결됩니다.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-2">
                {specialFullPlan?.isAvailable && specialFullPlan.primaryUrl && (
                  isReverseOrder ? (
                    specialFullPlan.batches.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQueueSheet(specialFullPlan, `${special.title_ko} · 방영순 큐`)
                        }
                        data-testid="detail-special-chronological-queue-btn"
                        className="min-h-[44px] px-3 rounded-lg bg-[#231F20] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          방영순(정주행) 배치 큐로 보기 ({specialFullPlan.totalVideos}편)
                        </span>
                      </button>
                    ) : (
                      <a
                        href={specialFullPlan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="detail-special-chronological-queue-link"
                        className="min-h-[44px] px-3 rounded-lg bg-[#231F20] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>
                          방영순(정주행) 큐로 보기 ({specialFullPlan.totalVideos}편)
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                      </a>
                    )
                  ) : specialFullPlan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onOpenQueueSheet(specialFullPlan, special.title_ko)}
                      data-testid="detail-special-full-queue-btn"
                      className="min-h-[44px] px-3 rounded-lg bg-[#FFF7D6] border border-[#FFCB05] text-[#231F20] text-[12px] font-bold flex items-center justify-center gap-1.5"
                    >
                      <ListVideo className="w-4 h-4 text-[#B45309]" />
                      <span>이 특집 전체 배치 큐 ({special.episode_count}화)</span>
                    </button>
                  ) : (
                    <a
                      href={specialFullPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-special-full-link"
                      className="min-h-[44px] px-3 rounded-lg bg-[#FFF7D6] border border-[#FFCB05] text-[#231F20] text-[12px] font-bold flex items-center justify-center gap-1.5"
                    >
                      <ListVideo className="w-4 h-4 text-[#B45309]" />
                      <span>이 특집 전체 보기 ({special.episode_count}화)</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-70" />
                    </a>
                  )
                )}

                {specialFromHerePlan?.isAvailable &&
                  specialFromHerePlan.primaryUrl &&
                  specialFromHerePlan.primaryUrl !== specialFullPlan?.primaryUrl && (
                    <a
                      href={specialFromHerePlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-special-from-here-link"
                      className="min-h-[44px] px-3 rounded-lg bg-[#FAF8F2] border border-[#E4DFD3] text-[#231F20] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>특집 목록에서 이 화부터 이어보기</span>
                    </a>
                  )}
              </div>
            </section>
          )}

          {/* Full Synopsis & Cast/Locations */}
          <section className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-bold text-[#231F20]">회차 설명 &amp; 출연 정보</h3>
              <span className="text-[11px] text-[#665E60]">
                {KO_SOURCE_LABEL[episode.ko_source]}
              </span>
            </div>
            <p className="text-[13px] text-[#231F20] leading-relaxed whitespace-pre-line">
              {episode.synopsis_ko}
            </p>

            <div className="space-y-2 pt-2 border-t border-[#E4DFD3]/70 text-[12px]">
              {episode.cast_members.length > 0 && (
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 text-[#231F20] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-[#231F20]">고정 멤버: </span>
                    <span className="text-[#665E60]">{episode.cast_members.join(', ')}</span>
                  </div>
                </div>
              )}

              {episode.guests.length > 0 && (
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-[#231F20]">게스트: </span>
                    <span className="text-[#665E60]">{episode.guests.join(', ')}</span>
                  </div>
                </div>
              )}

              {episode.filming_locations.length > 0 && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-[#147A4B] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-[#231F20]">주요 장소: </span>
                    <span className="text-[#665E60]">
                      {episode.filming_locations.join(' · ')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Clickable 6-Axis Ontology Tags */}
          <section className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-2.5">
            <div>
              <h3 className="text-[13px] font-bold text-[#231F20]">6축 온톨로지 태그</h3>
              <p className="text-[11px] text-[#665E60]">
                태그를 누르면 탐색 탭에서 같은 성향의 에피소드로 바로 이동합니다.
              </p>
            </div>

            <div className="space-y-2">
              {AXIS_LABELS.map(({ key, label }) => {
                const rawVal = episode.ontology[key];
                const tags = Array.isArray(rawVal) ? rawVal : rawVal ? [rawVal] : [];
                if (tags.length === 0) return null;

                return (
                  <div key={key} className="flex items-start gap-2">
                    <span className="text-[11px] font-semibold text-[#665E60] w-14 shrink-0 pt-2">
                      {label}
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {tags.map((tagId) => (
                        <button
                          key={`${key}-${tagId}`}
                          type="button"
                          onClick={() => onSelectOntologyTag(key, tagId)}
                          data-testid={`detail-ontology-tag-${key}-${tagId}`}
                          className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#FAF8F2] border border-[#E4DFD3] text-[12px] font-medium text-[#231F20] hover:border-[#231F20] active:bg-[#E8ECDA]"
                        >
                          #{tagLabelMap.get(tagId) ?? tagId}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Continuous Watching Graph (Prev / Next / Related Specials) */}
          {(prevEpisode || nextEpisode || relatedSpecials.length > 0) && (
            <section className="bg-white rounded-xl border border-[#E4DFD3] p-3.5 space-y-2.5">
              <h3 className="text-[13px] font-bold text-[#231F20]">연속 시청 탐색</h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!prevEpisode}
                  onClick={() => prevEpisode && onSelectEpisode(prevEpisode)}
                  data-testid="detail-prev-ep-btn"
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-[#E4DFD3] bg-[#FAF8F2] text-left disabled:opacity-40"
                >
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-[#665E60]">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    이전 화
                  </span>
                  <span className="block text-[12px] font-bold text-[#231F20] truncate mt-0.5">
                    {prevEpisode ? prevEpisode.title_ko : '첫 회차'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!nextEpisode}
                  onClick={() => nextEpisode && onSelectEpisode(nextEpisode)}
                  data-testid="detail-next-ep-btn"
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-[#E4DFD3] bg-[#FAF8F2] text-right disabled:opacity-40"
                >
                  <span className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[#665E60]">
                    다음 화
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                  <span className="block text-[12px] font-bold text-[#231F20] truncate mt-0.5">
                    {nextEpisode ? nextEpisode.title_ko : '마지막 회차'}
                  </span>
                </button>
              </div>

              {relatedSpecials.length > 0 && (
                <div className="pt-2 border-t border-[#E4DFD3]/70 space-y-1.5">
                  <span className="text-[11px] font-semibold text-[#665E60]">연관 · 후속 특집</span>
                  <div className="flex flex-wrap gap-1.5">
                    {relatedSpecials.map((rel) => (
                      <button
                        key={rel.special_id}
                        type="button"
                        onClick={() => onSelectSpecial(rel)}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#E8ECDA] text-[#231F20] text-[12px] font-semibold"
                      >
                        {rel.title_ko} ({rel.episode_count}화)
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
