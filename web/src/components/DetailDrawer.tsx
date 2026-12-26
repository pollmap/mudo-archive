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
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${episode.title_ko} 상세 정보`}
      data-testid="detail-drawer"
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[700px] max-h-[90vh] bg-[#181818] rounded-t-2xl sm:rounded-2xl border border-white/15 flex flex-col overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
        {/* Top Sheet Header */}
        <div className="bg-[#181818]/95 border-b border-white/10 px-4 py-3 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="text-[11px] font-bold text-[#F5C518] tabular-nums">
                {formatEpisodeNumberLabel(episode)}
              </span>
              <span className="text-[11px] text-[#B3B3B3] tabular-nums">{episode.air_date}</span>
              {era && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#232323] border border-white/10 text-[#B3B3B3]">
                  {era.short_label}
                </span>
              )}
            </div>
            <h2 className="text-[17px] font-extrabold text-white leading-snug break-keep">
              {episode.title_ko}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            data-testid="close-detail-drawer-btn"
            className="min-h-[44px] min-w-[44px] rounded-full bg-[#232323] border border-white/15 hover:border-white/35 flex items-center justify-center text-white shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5 safe-bottom-sheet bg-[#141414]">
          {/* Hero 16:9 Thumbnail with bottom cinema fade */}
          <div className="relative rounded-xl overflow-hidden border border-white/10">
            <ThumbnailImage
              thumbnailUrl={heroThumb.thumbnailUrl}
              hqThumbnailUrl={heroThumb.hqThumbnailUrl}
              alt={`${episode.title_ko} 대표 썸네일`}
              badge={`통산 ${episode.global_number}화`}
              placeholderTitle={episode.title_ko}
              placeholderSubtitle={episode.air_date}
              formatId={episode.ontology.format[0]}
              eraId={episode.era_id}
              testId="detail-hero-thumbnail"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#141414] via-[#141414]/40 to-transparent"
            />
          </div>

          {/* Status + Netflix-style CTA Bar */}
          <div className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <AvailabilityBadge status={episode.youtube.availability_status} />
                <span
                  data-testid="detail-watch-status"
                  className={`text-[11px] font-bold px-2 py-0.5 rounded border ${
                    watchStatus === 'watched'
                      ? 'bg-[#46D369]/15 border-[#46D369]/40 text-[#46D369]'
                      : watchStatus === 'in_progress'
                        ? 'bg-[#E50914]/20 border-[#E50914]/45 text-[#F5C518]'
                        : 'bg-[#232323] border-white/12 text-[#B3B3B3]'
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
                  className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 transition ${
                    isBookmarked
                      ? 'bg-[#F5C518]/15 border-[#F5C518] text-[#F5C518]'
                      : 'bg-[#232323] border-white/15 text-white hover:border-white/35'
                  }`}
                >
                  <Bookmark
                    className={`w-4 h-4 ${isBookmarked ? 'fill-[#F5C518] text-[#F5C518]' : ''}`}
                  />
                  <span>{isBookmarked ? '찜됨' : '찜하기'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWatched(episode)}
                  data-testid="detail-watch-all-btn"
                  aria-pressed={watchStatus === 'watched'}
                  className={`min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center gap-1.5 transition ${
                    watchStatus === 'watched'
                      ? 'bg-[#46D369]/15 border-[#46D369]/45 text-[#46D369]'
                      : 'bg-[#232323] border-white/15 text-white hover:border-white/35'
                  }`}
                >
                  {watchStatus === 'watched' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#46D369]" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#B3B3B3]" />
                  )}
                  <span>{watchStatus === 'watched' ? '회차 완료' : '전체 완료'}</span>
                </button>
              </div>
            </div>

            {/* Single-Episode Primary YouTube Launch */}
            <div className="pt-2 border-t border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#B3B3B3]">
                <span className="font-semibold text-white">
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
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-white hover:bg-white/90 text-[#141414] text-[13px] font-black flex items-center justify-center gap-1.5 transition"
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
                    className="min-h-[44px] px-3 rounded-lg bg-[#232323] border border-white/15 hover:border-white/35 text-[12px] font-semibold text-white shrink-0 transition"
                  >
                    ID 복사
                  </button>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-[#232323] border border-white/10 text-[12px] text-[#B3B3B3] flex items-center gap-2">
                  <Tv className="w-4 h-4 shrink-0" />
                  <span>{episodePlan.noteKo}</span>
                </div>
              )}

              {episodePlan.isAvailable && (
                <p className="text-[11px] text-[#8E8E8E] leading-relaxed">
                  {episodePlan.noteKo}
                </p>
              )}
            </div>
          </div>

          {/* Per-Part Launcher & Checkboxes */}
          {sortedParts.length > 0 && (
            <section className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-bold text-white">
                  원본 파트별 실행 &amp; 시청 체크
                </h3>
                <span
                  data-testid="detail-part-progress-label"
                  className="text-[11px] font-bold text-[#F5C518] tabular-nums"
                >
                  {watchedPartCount} / {sortedParts.length}편 완료
                </span>
              </div>
              <p className="text-[11px] text-[#8E8E8E]">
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
                          ? 'bg-[#46D369]/12 border-[#46D369]/40'
                          : 'bg-[#232323] border-white/10'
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
                          className="w-24 shrink-0 rounded-md border border-white/10"
                          testId={`detail-part-thumb-${part.part_index}`}
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              data-testid={`part-ordinal-label-${part.part_index}`}
                              className="text-[12px] font-bold text-[#F5C518] tabular-nums shrink-0"
                            >
                              {ordinalInfo.ordinal}편
                            </span>
                            {hasNonZeroOffset && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#181818] border border-white/10 text-[#B3B3B3] tabular-nums shrink-0">
                                원본 #{ordinalInfo.rawPartIndex}
                              </span>
                            )}
                            <span className="text-[11px] text-[#B3B3B3] truncate">
                              {part.channel_name}
                              {dur ? ` · ${dur}` : ''}
                            </span>
                          </div>
                          <p className="text-[12px] text-white font-medium line-clamp-2 leading-snug mt-0.5">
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
                          className={`flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border text-[12px] font-semibold flex items-center justify-center gap-1.5 transition ${
                            checked
                              ? 'bg-[#46D369]/15 border-[#46D369] text-[#46D369]'
                              : 'bg-[#181818] border-white/15 text-[#B3B3B3] hover:text-white'
                          }`}
                        >
                          {checked ? (
                            <CheckCircle2 className="w-4 h-4 text-[#46D369] shrink-0" />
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
                          className="min-h-[44px] px-3.5 rounded-lg bg-white hover:bg-white/90 text-[12px] font-black text-[#141414] flex items-center gap-1 shrink-0 transition"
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
            <section className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-[#F5C518]">소속 특집 묶음</span>
                  <h3 className="text-[14px] font-bold text-white">{special.title_ko}</h3>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#E50914] text-white tabular-nums">
                  총 {special.episode_count}화
                </span>
              </div>
              <p className="text-[12px] text-[#B3B3B3] leading-relaxed">{special.summary_ko}</p>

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
                  className="rounded-lg bg-[#F5C518]/12 border border-[#F5C518]/35 p-2.5 flex items-start gap-2 text-[11px] text-[#F5C518] leading-relaxed"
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
                        className="min-h-[44px] px-3 rounded-lg bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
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
                        className="min-h-[44px] px-3 rounded-lg bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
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
                      className="min-h-[44px] px-3 rounded-lg bg-[#F5C518] text-[#141414] text-[12px] font-black flex items-center justify-center gap-1.5"
                    >
                      <ListVideo className="w-4 h-4" />
                      <span>이 특집 전체 배치 큐 ({special.episode_count}화)</span>
                    </button>
                  ) : (
                    <a
                      href={specialFullPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-special-full-link"
                      className="min-h-[44px] px-3 rounded-lg bg-[#F5C518] text-[#141414] text-[12px] font-black flex items-center justify-center gap-1.5"
                    >
                      <ListVideo className="w-4 h-4" />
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
                      className="min-h-[44px] px-3 rounded-lg bg-[#232323] border border-white/15 hover:border-white/35 text-white text-[12px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>특집 목록에서 이 화부터 이어보기</span>
                    </a>
                  )}
              </div>
            </section>
          )}

          {/* Full Synopsis & FULL Cast/Locations (Zero Truncation) */}
          <section className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-bold text-white">회차 설명 &amp; 출연 정보</h3>
              <span className="text-[11px] text-[#8E8E8E]">
                {KO_SOURCE_LABEL[episode.ko_source]}
              </span>
            </div>
            <p className="text-[13px] text-[#B3B3B3] leading-relaxed whitespace-pre-line">
              {episode.synopsis_ko}
            </p>

            <div className="space-y-2.5 pt-2.5 border-t border-white/10 text-[12px]">
              {episode.cast_members.length > 0 && (
                <div className="flex items-start gap-2" data-testid="detail-cast-members">
                  <Users className="w-4 h-4 text-[#F5C518] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="font-semibold text-white block">
                      고정 멤버 ({episode.cast_members.length}인)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {episode.cast_members.map((member) => (
                        <span
                          key={member}
                          className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#232323] border border-white/10 text-white"
                        >
                          {member}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {episode.guests.length > 0 && (
                <div className="flex items-start gap-2" data-testid="detail-guest-members">
                  <Users className="w-4 h-4 text-[#60A5FA] shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <span className="font-semibold text-white block">
                      게스트 ({episode.guests.length}인)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {episode.guests.map((guest) => (
                        <span
                          key={guest}
                          className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#232323] border border-white/10 text-[#B3B3B3]"
                        >
                          {guest}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {episode.filming_locations.length > 0 && (
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-[#46D369] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-white">주요 장소: </span>
                    <span className="text-[#B3B3B3]">
                      {episode.filming_locations.join(' · ')}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Clickable 6-Axis Ontology Tags */}
          <section className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-2.5">
            <div>
              <h3 className="text-[13px] font-bold text-white">6축 온톨로지 태그</h3>
              <p className="text-[11px] text-[#8E8E8E]">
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
                    <span className="text-[11px] font-semibold text-[#8E8E8E] w-14 shrink-0 pt-2">
                      {label}
                    </span>
                    <div className="flex flex-wrap gap-1.5 flex-1">
                      {tags.map((tagId) => (
                        <button
                          key={`${key}-${tagId}`}
                          type="button"
                          onClick={() => onSelectOntologyTag(key, tagId)}
                          data-testid={`detail-ontology-tag-${key}-${tagId}`}
                          className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#232323] border border-white/12 text-[12px] font-medium text-white hover:border-[#E50914] transition"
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
            <section className="bg-[#181818] rounded-xl border border-white/10 p-3.5 space-y-2.5">
              <h3 className="text-[13px] font-bold text-white">연속 시청 탐색</h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!prevEpisode}
                  onClick={() => prevEpisode && onSelectEpisode(prevEpisode)}
                  data-testid="detail-prev-ep-btn"
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-white/12 bg-[#232323] hover:border-white/30 text-left disabled:opacity-40 transition"
                >
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-[#B3B3B3]">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    이전 화
                  </span>
                  <span className="block text-[12px] font-bold text-white truncate mt-0.5">
                    {prevEpisode ? prevEpisode.title_ko : '첫 회차'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!nextEpisode}
                  onClick={() => nextEpisode && onSelectEpisode(nextEpisode)}
                  data-testid="detail-next-ep-btn"
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-white/12 bg-[#232323] hover:border-white/30 text-right disabled:opacity-40 transition"
                >
                  <span className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[#B3B3B3]">
                    다음 화
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                  <span className="block text-[12px] font-bold text-white truncate mt-0.5">
                    {nextEpisode ? nextEpisode.title_ko : '마지막 회차'}
                  </span>
                </button>
              </div>

              {relatedSpecials.length > 0 && (
                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <span className="text-[11px] font-semibold text-[#B3B3B3]">연관 · 후속 특집</span>
                  <div className="flex flex-wrap gap-1.5">
                    {relatedSpecials.map((rel) => (
                      <button
                        key={rel.special_id}
                        type="button"
                        onClick={() => onSelectSpecial(rel)}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#232323] border border-white/15 hover:border-[#F5C518] text-white text-[12px] font-semibold transition"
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
