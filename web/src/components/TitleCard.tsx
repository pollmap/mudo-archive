import { useMemo } from 'react';
import { Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  SeriesEntryUnit,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { AVAILABILITY_META, AvailabilityBadge } from '../lib/formatters';
import { buildUnitLinkPlan } from '../lib/seriesEntry';
import {
  getEpisodeThumbnailUrls,
  getSpecialPreviewThumbnails,
  ThumbnailImage,
} from './ThumbnailImage';

export interface TitleCardProps {
  unit: SeriesEntryUnit;
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  variant?: 'rail' | 'grid';
  cardTestId?: string;
  playTestId?: string;
  detailTestId?: string;
  castTestId?: string;
  showCast?: boolean;
}

export function TitleCard({
  unit,
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  variant = 'rail',
  cardTestId,
  playTestId,
  detailTestId,
  castTestId,
  showCast = false,
}: TitleCardProps) {
  const plan = useMemo(() => buildUnitLinkPlan(unit, urlMode, dataset), [unit, urlMode, dataset]);
  const epThumb = useMemo(() => getEpisodeThumbnailUrls(unit.entryEpisode), [unit.entryEpisode]);
  const fallbackPreview = useMemo(
    () =>
      !epThumb.thumbnailUrl && unit.special
        ? getSpecialPreviewThumbnails(unit.special, unit.orderedArc)[0]
        : undefined,
    [epThumb.thumbnailUrl, unit.special, unit.orderedArc]
  );

  const isMultiEpisodeSpecial = unit.kind === 'special' && unit.orderedArc.length >= 2;
  const requiresBatchSheet = plan.batches.length > 1;
  const availabilityMeta = AVAILABILITY_META[unit.availability_status];

  const metaLabel = isMultiEpisodeSpecial
    ? `${unit.yearLabel} · ${unit.orderedArc.length}화`
    : `${unit.yearLabel} · 통산 ${unit.entryEpisode.global_number}화`;

  const resolvedCardTestId = cardTestId ?? `title-card-${unit.id}`;
  const resolvedPlayTestId = playTestId ?? `title-card-play-${unit.id}`;
  const resolvedDetailTestId = detailTestId ?? `title-card-detail-${unit.id}`;

  const renderThumbnailArtwork = () => (
    <button
      type="button"
      onClick={() => onOpenDetail(unit.entryEpisode)}
      aria-label={`${unit.title_ko} 상세 정보 보기`}
      className="w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer"
    >
      <ThumbnailImage
        thumbnailUrl={
          epThumb.thumbnailUrl ?? unit.special?.thumbnail_url ?? fallbackPreview?.thumbnailUrl
        }
        hqThumbnailUrl={epThumb.hqThumbnailUrl ?? fallbackPreview?.hqThumbnailUrl}
        alt={`${unit.title_ko} 썸네일`}
        badge={isMultiEpisodeSpecial ? `${unit.orderedArc.length}화` : `${unit.entryEpisode.global_number}화`}
        placeholderTitle={unit.title_ko}
        placeholderSubtitle={unit.yearLabel}
        formatId={unit.primaryFormat}
        eraId={unit.eraId}
        className="rounded-none"
      />
    </button>
  );

  const renderCircularPlayAction = (sizeCls: string, testId?: string) => {
    if (plan.isAvailable && plan.primaryUrl) {
      if (requiresBatchSheet) {
        return (
          <button
            type="button"
            data-testid={testId}
            onClick={() => onOpenQueueSheet(plan, unit.title_ko)}
            aria-label={`${unit.title_ko} 재생 큐 열기`}
            className={`${sizeCls} rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95 shrink-0 cursor-pointer`}
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        );
      }
      return (
        <a
          href={plan.primaryUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={testId}
          aria-label={`${unit.title_ko} YouTube 재생`}
          className={`${sizeCls} rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95 shrink-0`}
        >
          <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
        </a>
      );
    }

    return (
      <span
        aria-label={`${unit.title_ko} 원본 미등록`}
        className={`${sizeCls} rounded-full bg-black/75 text-[#808080] flex items-center justify-center shrink-0`}
      >
        <Tv className="w-3 h-3" />
      </span>
    );
  };

  if (variant === 'grid') {
    return (
      <article
        data-testid={resolvedCardTestId}
        className="group bg-[#181818] hover:bg-[#202020] rounded-[4px] overflow-hidden flex flex-col transition-colors duration-200 border-b border-[rgba(245,242,235,0.08)]"
      >
        <div className="relative aspect-video w-full overflow-hidden bg-[#181818]">
          {renderThumbnailArtwork()}

          {isMultiEpisodeSpecial && (
            <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-black/75 backdrop-blur-sm">
              <span className="text-[10px] font-black text-[#E50914] leading-none">N</span>
              <span className="text-[10px] font-bold text-white leading-none tabular-nums">
                {unit.orderedArc.length}화
              </span>
            </div>
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#181818] to-transparent"
          />
        </div>

        <div className="p-3.5 pt-2 flex-1 flex flex-col justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#B3B3B3] tabular-nums truncate">
                {unit.kind === 'episode'
                  ? `통산 ${unit.entryEpisode.global_number}화 · ${unit.entryEpisode.air_date}`
                  : metaLabel}
              </span>
              <AvailabilityBadge status={unit.availability_status} />
            </div>

            <h3 className="text-[15px] font-bold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
              {unit.title_ko}
            </h3>

            {showCast && unit.castMembers.length > 0 && (
              <p
                data-testid={castTestId}
                className="text-[12px] text-[#808080] line-clamp-1"
              >
                {unit.castMembers.join(', ')}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {plan.isAvailable && plan.primaryUrl ? (
              requiresBatchSheet ? (
                <button
                  type="button"
                  onClick={() => onOpenQueueSheet(plan, unit.title_ko)}
                  data-testid={resolvedPlayTestId}
                  className="flex-1 min-w-0 min-h-[38px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span className="truncate">재생</span>
                </button>
              ) : (
                <a
                  href={plan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid={resolvedPlayTestId}
                  className="flex-1 min-w-0 min-h-[38px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span className="truncate">재생</span>
                </a>
              )
            ) : (
              <span className="flex-1 min-w-0 min-h-[38px] px-3 rounded-[4px] bg-[#262626] text-[#808080] text-[12px] font-semibold inline-flex items-center justify-center">
                미등록
              </span>
            )}

            <button
              type="button"
              onClick={() => onOpenDetail(unit.entryEpisode)}
              data-testid={resolvedDetailTestId}
              aria-label={`${unit.title_ko} 상세 정보`}
              className="min-h-[38px] px-3 rounded-[4px] bg-[#2E2E2E] hover:bg-[#3E3E3E] text-white text-[12px] font-semibold inline-flex items-center justify-center gap-1 shrink-0 transition-colors cursor-pointer"
            >
              <Info className="w-3.5 h-3.5" />
              <span>상세</span>
            </button>
          </div>
        </div>
      </article>
    );
  }

  // Clean borderless 16:9 artwork tile + 2-line caption for Netflix horizontal rails
  return (
    <article
      data-testid={resolvedCardTestId}
      className="group nf-card-zoom relative w-[220px] sm:w-[250px] lg:w-[270px] shrink-0 snap-start"
    >
      {/* 16:9 Media Tile + Desktop Hover Overlay / Touch Quick-Play */}
      <div className="relative aspect-video w-full rounded-[4px] overflow-hidden bg-[#181818] shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
        {renderThumbnailArtwork()}

        {/* Subtle Top-Left Series Badge */}
        {isMultiEpisodeSpecial && (
          <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-black/75 backdrop-blur-sm">
            <span className="text-[10px] font-black text-[#E50914] leading-none">N</span>
            <span className="text-[10px] font-bold text-white leading-none tabular-nums">
              {unit.orderedArc.length}화
            </span>
          </div>
        )}

        {/* Touch Quick-Play Corner Action (shown on @media (hover: none)) */}
        <div className="nf-touch-quickplay absolute bottom-1.5 right-1.5 z-10 items-center justify-center">
          {renderCircularPlayAction('w-7 h-7')}
        </div>

        {/* Desktop Hover Preview Overlay (hidden on touch via @media (hover: none)) */}
        <div className="nf-card-hover-overlay pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141414]/95 via-[#141414]/45 to-transparent flex flex-col justify-end p-2.5">
          <div className="pointer-events-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {renderCircularPlayAction('w-8 h-8', resolvedPlayTestId)}
              <button
                type="button"
                onClick={() => onOpenDetail(unit.entryEpisode)}
                data-testid={resolvedDetailTestId}
                aria-label={`${unit.title_ko} 상세 정보`}
                className="w-8 h-8 rounded-full border border-white/50 bg-[#181818]/85 hover:border-white hover:bg-white/15 text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </div>
            <span
              className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-[2px] bg-black/75"
              style={{ color: availabilityMeta.color }}
            >
              {availabilityMeta.label}
            </span>
          </div>
        </div>
      </div>

      {/* Crisp 2-Line Caption Below Artwork (no duplicate Play/Info footer strip) */}
      <button
        type="button"
        onClick={() => onOpenDetail(unit.entryEpisode)}
        className="w-full text-left mt-1.5 px-0.5 focus:outline-none cursor-pointer"
      >
        <h3 className="text-[13px] font-bold text-[#E5E5E5] group-hover:text-white leading-snug line-clamp-1 transition-colors">
          {unit.title_ko}
        </h3>
        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#808080] tabular-nums">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: availabilityMeta.color }}
          />
          <span className="truncate">{metaLabel}</span>
        </div>
      </button>
    </article>
  );
}

export default TitleCard;
