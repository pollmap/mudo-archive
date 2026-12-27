import { useEffect, useMemo, useRef } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Copy,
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
  PlaylistEntry,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getEpisodesForSpecial, getPlaylistById } from '../lib/dataLoader';
import {
  buildOrderedSpecialArc,
  getPartOrdinalInfo,
  getSpecialCastMembers,
} from '../lib/seriesEntry';
import {
  buildEpisodeLinkPlan,
  buildPartWatchUrl,
  buildSpecialLinkPlan,
  getSortedOriginalParts,
} from '../lib/youtubeLinker';
import {
  AvailabilityBadge,
  buildOntologyLabelMap,
  formatDurationKo,
  formatEpisodeNumberLabel,
} from '../lib/formatters';
import { FORMAT_META } from './BrandAssets';
import {
  ThumbnailImage,
  getEpisodeThumbnailUrls,
  getPartThumbnailUrls,
  getSpecialPreviewThumbnails,
} from './ThumbnailImage';

export interface DetailModalProps {
  episode: Episode | null;
  dataset: ArchiveDataset;
  era?: Era;
  special?: Special;
  specialEpisodes: Episode[];
  specialPlaylist?: PlaylistEntry;
  prevEpisode?: Episode;
  nextEpisode?: Episode;
  relatedSpecials: Special[];
  urlMode: YouTubeUrlMode;
  disableEscape?: boolean;
  onClose: () => void;
  onSelectEpisode: (episode: Episode) => void;
  onSelectSpecial: (special: Special) => void;
  onSelectFilter: (filter: { format?: string; mood?: string }) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

export function DetailModal({
  episode,
  dataset,
  era,
  special,
  specialEpisodes,
  specialPlaylist,
  prevEpisode,
  nextEpisode,
  relatedSpecials,
  urlMode,
  disableEscape = false,
  onClose,
  onSelectEpisode,
  onSelectSpecial,
  onSelectFilter,
  onOpenQueueSheet,
}: DetailModalProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const isOpen = Boolean(episode);
    if (isOpen && !wasOpenRef.current) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      wasOpenRef.current = true;
      window.requestAnimationFrame(() => {
        closeBtnRef.current?.focus();
      });
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        prev.focus();
      }
    }
  }, [episode]);

  useEffect(() => {
    return () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    if (episode && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [episode?.episode_id]);

  useEffect(() => {
    if (!episode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (disableEscape) return;
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [episode, disableEscape]);

  useEffect(() => {
    if (!episode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [episode]);

  const tagLabelMap = useMemo(
    () => buildOntologyLabelMap(dataset.ontology),
    [dataset.ontology]
  );

  if (!episode) return null;

  const heroThumb = getEpisodeThumbnailUrls(episode);
  const episodePlan = buildEpisodeLinkPlan(episode, { urlMode });
  const sortedParts = getSortedOriginalParts(episode);

  const orderedSpecialEpisodes = special
    ? buildOrderedSpecialArc(special, specialEpisodes, dataset)
    : [...specialEpisodes].sort((a, b) => a.global_number - b.global_number);

  const showSpecialSection = Boolean(
    special && (special.episode_count > 1 || orderedSpecialEpisodes.length > 1)
  );
  const resolvedSpecialPlaylist =
    specialPlaylist ??
    (special?.playlist_id ? getPlaylistById(special.playlist_id, dataset) : undefined);
  const isReverseOrder = Boolean(resolvedSpecialPlaylist?.is_reverse_order);

  const specialFullPlan =
    showSpecialSection && special
      ? buildSpecialLinkPlan(special, orderedSpecialEpisodes, {
          urlMode,
          isReverseOrder,
        })
      : null;

  // Merge episode cast and special cast without any truncation
  const fullCastMembers = (() => {
    const seen = new Set<string>();
    const combined: string[] = [];
    const specialCast = special ? getSpecialCastMembers(special, dataset) : [];
    for (const name of [...episode.cast_members, ...specialCast]) {
      const trimmed = name.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        combined.push(trimmed);
      }
    }
    return combined;
  })();

  // Deduplicate guests and exclude anyone already listed in fullCastMembers
  const displayGuests = (() => {
    const fullCastSet = new Set(fullCastMembers);
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const name of episode.guests) {
      const trimmed = name.trim();
      if (trimmed && !fullCastSet.has(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        combined.push(trimmed);
      }
    }
    return combined;
  })();

  // Distinct representative 16:9 stills for multi-episode specials
  const arcStills = showSpecialSection
    ? orderedSpecialEpisodes
        .map((spEp, idx) => ({
          ep: spEp,
          ordinal: idx + 1,
          thumb: getEpisodeThumbnailUrls(spEp),
        }))
        .filter(
          (
            item
          ): item is {
            ep: Episode;
            ordinal: number;
            thumb: { thumbnailUrl: string; hqThumbnailUrl: string | null };
          } => Boolean(item.thumb.thumbnailUrl)
        )
        .filter(
          (item, idx, arr) =>
            arr.findIndex((other) => other.thumb.thumbnailUrl === item.thumb.thumbnailUrl) === idx
        )
    : [];

  const showSpecialTitleBadge = Boolean(
    special && special.title_ko.trim() !== episode.title_ko.trim()
  );

  const formatTags = episode.ontology.format ?? [];
  const moodTags = episode.ontology.mood ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`${episode.title_ko} 상세 정보`}
      data-testid="detail-modal"
    >
      {/* Backdrop */}
      <div
        className="nf-fade-in fixed inset-0 bg-black/75 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Container */}
      <div
        ref={scrollContainerRef}
        className="nf-modal-in relative z-10 w-full max-w-[860px] max-h-[92vh] bg-[#181818] text-white rounded-t-2xl sm:rounded-xl overflow-y-auto shadow-[0_24px_64px_rgba(0,0,0,0.9)] safe-bottom-sheet"
      >
        {/* Top 16:9 Hero Preview */}
        <div className="relative w-full overflow-hidden bg-[#141414]">
          <ThumbnailImage
            key={episode.episode_id}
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
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#181818] via-[#181818]/40 to-black/25"
          />

          {/* Floating Close Button */}
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="상세 창 닫기"
            data-testid="close-detail-modal-btn"
            className="absolute top-3.5 right-3.5 z-20 w-10 h-10 rounded-full bg-[#181818]/90 hover:bg-[#2C2C2C] text-white flex items-center justify-center shadow-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Overlaid Hero Title + Netflix CTA */}
          <div className="relative sm:absolute sm:inset-x-0 sm:bottom-0 px-5 sm:px-7 pb-4 pt-2 sm:pt-10 -mt-12 sm:mt-0 z-10 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <AvailabilityBadge status={episode.youtube.availability_status} />
              {showSpecialTitleBadge && special && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-[3px] bg-[#E50914] text-white">
                  {special.title_ko}
                </span>
              )}
            </div>

            <h2 className="text-xl sm:text-3xl font-black text-[#F5F2EB] leading-tight break-keep drop-shadow">
              {episode.title_ko}
            </h2>

            <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
              {episodePlan.isAvailable && episodePlan.primaryUrl ? (
                episodePlan.batches.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => onOpenQueueSheet(episodePlan, episode.title_ko)}
                    data-testid="detail-youtube-launch-link"
                    className="min-h-[42px] px-6 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>재생 ({episodePlan.batches.length}묶음)</span>
                  </button>
                ) : (
                  <a
                    href={episodePlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="detail-youtube-launch-link"
                    className="min-h-[42px] px-6 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current shrink-0" />
                    <span>재생</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-70 shrink-0" />
                  </a>
                )
              ) : (
                <span
                  data-testid="detail-youtube-unavailable"
                  className="min-h-[42px] px-5 rounded-[4px] bg-[#2B2B2B] text-[#B3B3B3] text-[13px] font-semibold inline-flex items-center gap-2"
                >
                  <Tv className="w-4 h-4 shrink-0" />
                  <span>YouTube 원본 미등록</span>
                </span>
              )}

              <button
                type="button"
                onClick={() => onOpenQueueSheet(episodePlan, episode.title_ko)}
                data-testid="detail-open-export-btn"
                className="min-h-[42px] px-4 rounded-[4px] bg-[#2B2B2B]/90 hover:bg-[#3A3A3A] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Copy className="w-4 h-4 text-[#D2D2D2]" />
                <span>큐·ID 복사</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="px-5 sm:px-7 py-5 space-y-7">
          {/* 2-Column Episode Info */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Left Column: Air Date, Episode Number, Era, Full Synopsis */}
            <div className="md:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-[13px] tabular-nums">
                <span className="font-bold text-[#46D369]">통산 {episode.global_number}화</span>
                <span className="text-[#808080]">·</span>
                <span className="text-[#D2D2D2]">{episode.air_date}</span>
                {era && (
                  <>
                    <span className="text-[#808080]">·</span>
                    <span className="px-2 py-0.5 rounded-[4px] bg-[#262626] text-[#D2D2D2] text-[11px] font-semibold">
                      {era.short_label}
                    </span>
                  </>
                )}
              </div>

              <p className="text-[12px] text-[#808080] tabular-nums">
                {formatEpisodeNumberLabel(episode)}
                {sortedParts.length > 0 ? ` · 원본 ${sortedParts.length}개 파트` : ''}
              </p>

              <p className="text-[14px] text-[#D2D2D2] leading-relaxed whitespace-pre-line break-keep">
                {episode.synopsis_ko || special?.summary_ko || '상세 줄거리 정보가 준비 중입니다.'}
              </p>

              {episodePlan.isAvailable && (
                <p className="text-[12px] text-[#808080] leading-relaxed">{episodePlan.noteKo}</p>
              )}
            </div>

            {/* Right Column: Full Cast, Guests, Locations, Clickable Format & Mood Tags */}
            <div className="md:col-span-5 space-y-3.5 text-[13px]">
              {fullCastMembers.length > 0 && (
                <div data-testid="detail-cast-members" className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[#808080] text-[12px] font-semibold">
                    <Users className="w-3.5 h-3.5" />
                    <span>출연진 ({fullCastMembers.length}인)</span>
                  </div>
                  <p className="text-[#E5E5E5] leading-relaxed break-keep">
                    {fullCastMembers.join(', ')}
                  </p>
                </div>
              )}

              {displayGuests.length > 0 && (
                <div data-testid="detail-guest-members" className="space-y-1">
                  <span className="block text-[#808080] text-[12px] font-semibold">
                    게스트 ({displayGuests.length}인)
                  </span>
                  <p className="text-[#D2D2D2] leading-relaxed break-keep">
                    {displayGuests.join(', ')}
                  </p>
                </div>
              )}

              {episode.filming_locations.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-[#808080] text-[12px] font-semibold">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>촬영지</span>
                  </div>
                  <p className="text-[#D2D2D2] leading-relaxed break-keep">
                    {episode.filming_locations.join(' · ')}
                  </p>
                </div>
              )}

              {(formatTags.length > 0 || moodTags.length > 0) && (
                <div className="space-y-2 pt-1">
                  <span className="block text-[#808080] text-[12px] font-semibold">
                    장르 · 분위기 태그 (클릭하여 탐색)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {formatTags.map((formatId) => {
                      const label =
                        FORMAT_META[formatId]?.labelKo ?? tagLabelMap.get(formatId) ?? formatId;
                      return (
                        <button
                          key={`fmt-${formatId}`}
                          type="button"
                          onClick={() => onSelectFilter({ format: formatId })}
                          data-testid={`detail-tag-format-${formatId}`}
                          className="min-h-[32px] px-2.5 py-1 rounded-[4px] bg-[#262626] hover:bg-[#E50914] text-[#E5E5E5] hover:text-white text-[12px] font-semibold transition-colors cursor-pointer"
                        >
                          {label}
                        </button>
                      );
                    })}
                    {moodTags.map((moodId) => {
                      const label = tagLabelMap.get(moodId) ?? moodId;
                      return (
                        <button
                          key={`mood-${moodId}`}
                          type="button"
                          onClick={() => onSelectFilter({ mood: moodId })}
                          data-testid={`detail-tag-mood-${moodId}`}
                          className="min-h-[32px] px-2.5 py-1 rounded-[4px] bg-[#222222] hover:bg-white text-[#B3B3B3] hover:text-[#141414] text-[12px] font-medium transition-colors cursor-pointer"
                        >
                          #{label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Multi-part Special Episodes Section */}
          {showSpecialSection && special && orderedSpecialEpisodes.length > 0 && (
            <section aria-label="특집 회차 목록" className="space-y-3.5 pt-4 border-t border-[rgba(245,242,235,0.10)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[16px] font-bold text-[#F5F2EB]">
                    회차 · {special.title_ko}
                  </h3>
                  <p className="text-[12px] text-[#808080] tabular-nums">
                    총 {orderedSpecialEpisodes.length}화 · {special.start_date} ~ {special.end_date}
                  </p>
                </div>

                {specialFullPlan?.isAvailable && specialFullPlan.primaryUrl && (
                  isReverseOrder ? (
                    specialFullPlan.batches.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenQueueSheet(specialFullPlan, `${special.title_ko} · 방영순 큐`)
                        }
                        data-testid="detail-special-chronological-queue-btn"
                        className="min-h-[38px] px-3.5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>방영순 배치 큐 ({specialFullPlan.totalVideos}편)</span>
                      </button>
                    ) : (
                      <a
                        href={specialFullPlan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="detail-special-chronological-queue-link"
                        className="min-h-[38px] px-3.5 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>방영순 정주행 큐 ({specialFullPlan.totalVideos}편)</span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                      </a>
                    )
                  ) : specialFullPlan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => onOpenQueueSheet(specialFullPlan, special.title_ko)}
                      data-testid="detail-special-full-queue-btn"
                      className="min-h-[38px] px-3.5 rounded-[4px] bg-[#2B2B2B] hover:bg-[#3A3A3A] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <ListVideo className="w-4 h-4" />
                      <span>특집 전체 배치 큐 ({orderedSpecialEpisodes.length}화)</span>
                    </button>
                  ) : (
                    <a
                      href={specialFullPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="detail-special-full-link"
                      className="min-h-[38px] px-3.5 rounded-[4px] bg-[#2B2B2B] hover:bg-[#3A3A3A] text-white text-[12px] font-bold inline-flex items-center gap-1.5"
                    >
                      <ListVideo className="w-4 h-4" />
                      <span>특집 전체 재생 ({orderedSpecialEpisodes.length}화)</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-75" />
                    </a>
                  )
                )}
              </div>

              {arcStills.length >= 2 && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-semibold tracking-wide text-[#808080]">
                    회차별 대표 장면 ({arcStills.length}컷)
                  </span>
                  <div
                    aria-label="특집 회차별 대표 장면"
                    className="flex items-start gap-2.5 overflow-x-auto no-scrollbar pb-1"
                  >
                    {arcStills.map((still) => {
                      const isActiveStill = still.ep.episode_id === episode.episode_id;
                      return (
                        <button
                          key={still.ep.episode_id}
                          type="button"
                          onClick={() => onSelectEpisode(still.ep)}
                          data-testid={`detail-arc-still-${still.ep.episode_id}`}
                          aria-pressed={isActiveStill}
                          className={`group shrink-0 w-40 sm:w-48 text-left focus:outline-none cursor-pointer transition-opacity ${
                            isActiveStill ? 'opacity-100' : 'opacity-80 hover:opacity-100'
                          }`}
                        >
                          <div
                            className={`relative rounded-[4px] overflow-hidden bg-[#141414] ${
                              isActiveStill
                                ? 'ring-2 ring-[#E50914]'
                                : 'ring-1 ring-[rgba(245,242,235,0.12)]'
                            }`}
                          >
                            <ThumbnailImage
                              thumbnailUrl={still.thumb.thumbnailUrl}
                              hqThumbnailUrl={still.thumb.hqThumbnailUrl}
                              alt={`${still.ep.title_ko} 대표 장면`}
                              compact
                              className="w-full rounded-none"
                            />
                          </div>
                          <p className="mt-1.5 text-[11.5px] font-bold text-[#F5F2EB] truncate tabular-nums">
                            {still.ordinal}화 · {still.ep.title_ko}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {isReverseOrder && (
                <div
                  data-testid="detail-reverse-order-warning"
                  className="rounded-[4px] bg-[#F5C518]/12 px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#F5C518] leading-relaxed"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    이 공식 재생목록은 최신 화부터 <strong>역순 정렬</strong>되어 있습니다. 1화부터
                    순서대로 시청할 수 있도록 위 버튼은 방영순 연속 큐로 연결됩니다.
                  </span>
                </div>
              )}

              <div className="divide-y divide-[rgba(245,242,235,0.08)] bg-[#141414]/60 overflow-hidden">
                {orderedSpecialEpisodes.map((spEp, index) => {
                  const isCurrent = spEp.episode_id === episode.episode_id;
                  const spEpThumb = getEpisodeThumbnailUrls(spEp);
                  const spEpPlan = buildEpisodeLinkPlan(spEp, { urlMode });

                  return (
                    <div
                      key={spEp.episode_id}
                      data-testid={`detail-special-ep-row-${spEp.episode_id}`}
                      className={`flex items-center gap-3 p-3 transition-colors ${
                        isCurrent ? 'bg-[#262626]' : 'hover:bg-[#202020]'
                      }`}
                    >
                      <span className="w-10 whitespace-nowrap text-center text-[13px] sm:text-[14px] font-bold text-[#B3B3B3] tabular-nums shrink-0">
                        {index + 1}화
                      </span>

                      <button
                        type="button"
                        onClick={() => onSelectEpisode(spEp)}
                        className="shrink-0 cursor-pointer focus:outline-none"
                        aria-label={`${spEp.title_ko} 상세 선택`}
                      >
                        <ThumbnailImage
                          thumbnailUrl={spEpThumb.thumbnailUrl}
                          hqThumbnailUrl={spEpThumb.hqThumbnailUrl}
                          alt={spEp.title_ko}
                          compact
                          className="w-24 sm:w-28 rounded-[4px]"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectEpisode(spEp)}
                        className="min-w-0 flex-1 text-left cursor-pointer focus:outline-none"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-bold text-white truncate">
                            {spEp.title_ko}
                          </span>
                          {isCurrent && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#E50914] text-white shrink-0">
                              현재 선택
                            </span>
                          )}
                        </div>
                        <p className="text-[12px] text-[#808080] tabular-nums mt-0.5">
                          통산 {spEp.global_number}화 · {spEp.air_date}
                        </p>
                      </button>

                      {spEpPlan.isAvailable && spEpPlan.primaryUrl ? (
                        spEpPlan.batches.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => onOpenQueueSheet(spEpPlan, spEp.title_ko)}
                            aria-label={`${spEp.title_ko} 재생 큐 열기`}
                            data-testid={`detail-special-ep-play-${spEp.episode_id}`}
                            className="min-h-[36px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span className="hidden sm:inline">큐 열기</span>
                          </button>
                        ) : (
                          <a
                            href={spEpPlan.primaryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`${spEp.title_ko} 바로 재생`}
                            data-testid={`detail-special-ep-play-${spEp.episode_id}`}
                            className="min-h-[36px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors whitespace-nowrap"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span className="hidden sm:inline">재생</span>
                          </a>
                        )
                      ) : (
                        <span className="text-[11px] text-[#808080] shrink-0 px-2">미등록</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Original Video Parts List (NO watch checkboxes!) */}
          {sortedParts.length > 0 && (
            <section aria-label="원본 영상 파트" className="space-y-3 pt-4 border-t border-[rgba(245,242,235,0.10)]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[16px] font-bold text-[#F5F2EB]">원본 영상 파트</h3>
                <span className="text-[12px] text-[#808080] tabular-nums">
                  총 {sortedParts.length}편
                </span>
              </div>

              <div className="divide-y divide-[rgba(245,242,235,0.08)] bg-[#141414]/60 overflow-hidden">
                {sortedParts.map((part) => {
                  const partUrl = buildPartWatchUrl(part.video_id, urlMode);
                  const dur = formatDurationKo(part.duration_sec);
                  const partThumb = getPartThumbnailUrls(part);
                  const ordinalInfo = getPartOrdinalInfo(episode, part.part_index);

                  return (
                    <div
                      key={part.video_id}
                      data-testid={`detail-part-row-${part.part_index}`}
                      className="flex items-center gap-3 p-3 hover:bg-[#202020] transition-colors"
                    >
                      <ThumbnailImage
                        thumbnailUrl={partThumb.thumbnailUrl}
                        hqThumbnailUrl={partThumb.hqThumbnailUrl}
                        alt={`${episode.title_ko} ${ordinalInfo.ordinal}편 썸네일`}
                        badge={`${ordinalInfo.ordinal}편`}
                        placeholderTitle={part.title}
                        formatId={episode.ontology.format[0]}
                        eraId={episode.era_id}
                        compact
                        className="w-24 shrink-0 rounded-[4px]"
                        testId={`detail-part-thumb-${part.video_id}`}
                      />

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            data-testid={`part-ordinal-label-${part.part_index}`}
                            className="text-[12px] font-bold text-[#F5C518] tabular-nums shrink-0"
                          >
                            {ordinalInfo.ordinal}편
                          </span>
                          <span className="text-[12px] text-[#808080] truncate">
                            {part.channel_name}
                            {dur ? ` · ${dur}` : ''}
                          </span>
                        </div>
                        <p className="text-[13px] text-white font-medium line-clamp-2 leading-snug">
                          {part.title}
                        </p>
                      </div>

                      <a
                        href={partUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid={`part-launch-${part.part_index}`}
                        className="min-h-[38px] px-3.5 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>재생</span>
                      </a>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Related Specials + Prev/Next Episode Navigation */}
          {(relatedSpecials.length > 0 || prevEpisode || nextEpisode) && (
            <section
              aria-label="함께 볼 만한 특집 및 인접 회차"
              className="space-y-4 pt-4 border-t border-[rgba(245,242,235,0.10)]"
            >
              {relatedSpecials.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-[16px] font-bold text-[#F5F2EB]">함께 볼 만한 특집</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {relatedSpecials.map((rel) => {
                      const relEpisodes = buildOrderedSpecialArc(
                        rel,
                        getEpisodesForSpecial(rel.special_id, dataset),
                        dataset
                      );
                      const relEntryEp =
                        (rel.entry_episode_id
                          ? relEpisodes.find((e) => e.episode_id === rel.entry_episode_id)
                          : undefined) ?? relEpisodes[0];
                      const relThumb = relEntryEp
                        ? getEpisodeThumbnailUrls(relEntryEp)
                        : { thumbnailUrl: null, hqThumbnailUrl: null };
                      const relFallback = !relThumb.thumbnailUrl
                        ? getSpecialPreviewThumbnails(rel, relEpisodes)[0]
                        : undefined;
                      return (
                        <button
                          key={rel.special_id}
                          type="button"
                          onClick={() => onSelectSpecial(rel)}
                          data-testid={`detail-related-special-${rel.special_id}`}
                          className="group text-left bg-[#141414]/80 hover:bg-[#222222] border-b border-[rgba(245,242,235,0.10)] rounded-[4px] overflow-hidden transition-colors cursor-pointer"
                        >
                          <ThumbnailImage
                            thumbnailUrl={
                              relThumb.thumbnailUrl ??
                              rel.thumbnail_url ??
                              relFallback?.thumbnailUrl
                            }
                            hqThumbnailUrl={
                              relThumb.hqThumbnailUrl ?? relFallback?.hqThumbnailUrl
                            }
                            alt={`${rel.title_ko} 대표 썸네일`}
                            badge={
                              rel.episode_count >= 2 ? `특집 · ${rel.episode_count}화` : undefined
                            }
                            placeholderTitle={rel.title_ko}
                            placeholderSubtitle={rel.start_date.slice(0, 4)}
                            formatId={rel.ontology.format[0]}
                            eraId={rel.era_id}
                            className="rounded-none"
                          />
                          <div className="p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11px] text-[#808080] tabular-nums">
                              <span>{rel.start_date.slice(0, 4)}</span>
                              <span>총 {rel.episode_count}화</span>
                            </div>
                            <p className="text-[13px] font-bold text-[#F5F2EB] line-clamp-1">
                              {rel.title_ko}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(prevEpisode || nextEpisode) && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={!prevEpisode}
                    onClick={() => prevEpisode && onSelectEpisode(prevEpisode)}
                    data-testid="detail-prev-ep-btn"
                    className="min-h-[48px] px-3.5 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#2E2E2E] text-left disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
                  >
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[#808080]">
                      <ArrowLeft className="w-3.5 h-3.5" />
                      이전 화
                    </span>
                    <span className="block text-[13px] font-bold text-white truncate mt-0.5">
                      {prevEpisode ? prevEpisode.title_ko : '첫 회차'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!nextEpisode}
                    onClick={() => nextEpisode && onSelectEpisode(nextEpisode)}
                    data-testid="detail-next-ep-btn"
                    className="min-h-[48px] px-3.5 py-2.5 rounded-[4px] bg-[#222222] hover:bg-[#2E2E2E] text-right disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-default"
                  >
                    <span className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[#808080]">
                      다음 화
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                    <span className="block text-[13px] font-bold text-white truncate mt-0.5">
                      {nextEpisode ? nextEpisode.title_ko : '마지막 회차'}
                    </span>
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default DetailModal;
