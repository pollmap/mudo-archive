import { useMemo } from 'react';
import { Clock, Info, Layers, ListVideo, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  SeriesEntryUnit,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { AVAILABILITY_META, AvailabilityBadge, formatDurationKo } from '../lib/formatters';
import { buildUnitLinkPlan, isAnyPlayableStatus, isOriginalFullPlayable } from '../lib/seriesEntry';
import { FORMAT_META } from './BrandAssets';
import {
  getEpisodeThumbnailUrls,
  getSpecialPreviewThumbnails,
  ThumbnailImage,
} from './ThumbnailImage';

export interface SpecialSeriesCardProps {
  unit: SeriesEntryUnit;
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const MAX_INLINE_ARC_STEPS = 5;

function formatSpecialDateRange(special: Special | undefined, entryEpisode: Episode): string {
  const start = special?.start_date || entryEpisode.air_date;
  const end = special?.end_date || start;
  if (!start) return '';
  const fmt = (d: string) => d.replace(/-/g, '.');
  if (!end || start === end) return fmt(start);
  if (start.slice(0, 4) === end.slice(0, 4)) {
    return `${fmt(start)} ~ ${fmt(end.slice(5))}`;
  }
  return `${fmt(start)} ~ ${fmt(end)}`;
}

function getArcStepStatusClass(ep: Episode): string {
  const status = ep.youtube.availability_status;
  if (isOriginalFullPlayable(status)) {
    return 'bg-[#252525] hover:bg-[#323232] text-[#F5F2EB] border-[rgba(70,211,105,0.34)]';
  }
  if (isAnyPlayableStatus(status)) {
    return 'bg-[#24221B] hover:bg-[#302D22] text-[#F5C518] border-[rgba(245,197,24,0.32)]';
  }
  return 'bg-[#1B1B1B] hover:bg-[#252525] text-[#808080] border-[rgba(245,242,235,0.10)]';
}

export function SpecialSeriesCard({
  unit,
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: SpecialSeriesCardProps) {
  const plan = useMemo(() => buildUnitLinkPlan(unit, urlMode, dataset), [unit, urlMode, dataset]);
  const epThumb = useMemo(() => getEpisodeThumbnailUrls(unit.entryEpisode), [unit.entryEpisode]);
  const fallbackPreview = useMemo(
    () =>
      !epThumb.thumbnailUrl && unit.special
        ? getSpecialPreviewThumbnails(unit.special, unit.orderedArc)[0]
        : undefined,
    [epThumb.thumbnailUrl, unit.special, unit.orderedArc]
  );

  const orderedArc = unit.orderedArc.length > 0 ? unit.orderedArc : [unit.entryEpisode];
  const isMultiArc = orderedArc.length >= 2;
  const requiresBatchSheet = plan.batches.length > 1;
  const formatMeta = unit.primaryFormat ? FORMAT_META[unit.primaryFormat] : undefined;
  const seriesGroupLabel =
    unit.special?.series_group_label?.replace(/\s*계보$/, '') ??
    formatMeta?.shortKo ??
    '특집';
  const dateRange = formatSpecialDateRange(unit.special, unit.entryEpisode);

  const totalDurationSec = useMemo(() => {
    if (unit.special && unit.special.total_duration_sec > 0) {
      return unit.special.total_duration_sec;
    }
    const arcPartSec = orderedArc.reduce(
      (sum, ep) => sum + ep.youtube.parts.reduce((pSum, p) => pSum + (p.duration_sec || 0), 0),
      0
    );
    if (arcPartSec > 0) return arcPartSec;
    const estMin = orderedArc.reduce((sum, ep) => sum + (ep.runtime_min_est || 0), 0);
    return estMin * 60;
  }, [orderedArc, unit.special]);

  const durationLabel = formatDurationKo(totalDurationSec);
  const inlineArcSteps = orderedArc.slice(0, MAX_INLINE_ARC_STEPS);
  const remainingArcCount = Math.max(0, orderedArc.length - MAX_INLINE_ARC_STEPS);
  const availabilityMeta = AVAILABILITY_META[unit.availability_status];

  const playlistBadgeText = plan.isAvailable
    ? plan.level === 1 && plan.playlistId
      ? '공식 PL'
      : '연속 큐'
    : null;

  return (
    <article
      data-testid={`title-card-${unit.id}`}
      className="group bg-[#181818] hover:bg-[#1E1E1E] rounded-[6px] overflow-hidden flex flex-col border border-[rgba(245,242,235,0.09)] hover:border-[rgba(245,242,235,0.20)] transition-colors duration-200"
    >
      {/* Top 16:9 Representative Arc Thumbnail */}
      <div className="relative aspect-video w-full overflow-hidden bg-[#141414]">
        <button
          type="button"
          onClick={() => onOpenDetail(unit.entryEpisode)}
          aria-label={`${unit.title_ko} 아크 상세 보기`}
          className="w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer"
        >
          <ThumbnailImage
            thumbnailUrl={
              epThumb.thumbnailUrl ?? unit.special?.thumbnail_url ?? fallbackPreview?.thumbnailUrl
            }
            hqThumbnailUrl={epThumb.hqThumbnailUrl ?? fallbackPreview?.hqThumbnailUrl}
            alt={`${unit.title_ko} 대표 썸네일`}
            badge={isMultiArc ? `${orderedArc.length}부작` : `${unit.entryEpisode.global_number}화`}
            placeholderTitle={unit.title_ko}
            placeholderSubtitle={dateRange || unit.yearLabel}
            formatId={unit.primaryFormat}
            eraId={unit.eraId}
            className="rounded-none group-hover:scale-[1.02] transition-transform duration-300"
          />
        </button>

        {/* Top-Left Editorial Series Arc Marker */}
        <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 px-2 py-0.5 rounded-[3px] bg-black/80 backdrop-blur-sm border border-white/10">
          <span
            aria-hidden="true"
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              isMultiArc ? 'bg-[#E50914]' : 'bg-[#B3B3B3]'
            }`}
          />
          <span className="text-[10.5px] font-extrabold text-[#F5F2EB] leading-none tabular-nums">
            {isMultiArc ? `${orderedArc.length}부작 연작` : `단편 · ${unit.entryEpisode.global_number}화`}
          </span>
        </div>

        {/* Top-Right Playlist / Queue Indicator */}
        {playlistBadgeText && (
          <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-black/80 backdrop-blur-sm border border-white/10">
            <ListVideo
              className={`w-3 h-3 shrink-0 ${
                plan.level === 1 && plan.playlistId ? 'text-[#60A5FA]' : 'text-[#F5C518]'
              }`}
            />
            <span
              className={`text-[10px] font-bold leading-none ${
                plan.level === 1 && plan.playlistId ? 'text-[#93C5FD]' : 'text-[#F5F2EB]'
              }`}
            >
              {playlistBadgeText}
            </span>
          </div>
        )}

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#181818] via-[#181818]/45 to-transparent"
        />
      </div>

      {/* Editorial Card Body */}
      <div className="p-4 pt-2.5 flex-1 flex flex-col justify-between gap-3.5 min-w-0">
        <div className="space-y-2.5 min-w-0">
          {/* Meta Header: Lineage Group + Date Range + Runtime + Status */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-[3px] text-[10.5px] font-bold shrink-0"
                style={{
                  backgroundColor: formatMeta?.softBg ?? 'rgba(245, 242, 235, 0.08)',
                  color: formatMeta?.color ?? '#D2D2D2',
                }}
              >
                {seriesGroupLabel}
              </span>
              <span className="text-[11px] font-semibold text-[#B3B3B3] tabular-nums truncate">
                {dateRange}
              </span>
            </div>
            <AvailabilityBadge status={unit.availability_status} />
          </div>

          {/* Series Title + Runtime/Parts Summary */}
          <div className="space-y-1 min-w-0">
            <h3 className="text-[16px] sm:text-[17px] font-extrabold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
              {unit.title_ko}
            </h3>

            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#9A9A9A] tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Layers className="w-3 h-3 text-[#808080]" />
                <span>{isMultiArc ? `총 ${orderedArc.length}화` : '단편 1화'}</span>
              </span>
              {durationLabel && (
                <>
                  <span aria-hidden="true" className="text-[#555555]">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#808080]" />
                    <span>{durationLabel}</span>
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-[#555555]">
                ·
              </span>
              <span style={{ color: availabilityMeta.color }} className="font-semibold">
                {plan.isAvailable ? `원본 ${plan.totalVideos}편` : '미등록'}
              </span>
            </div>
          </div>

          {/* 2-Line Series Synopsis */}
          {unit.summary_ko && (
            <p className="text-[12.5px] text-[#B8B8B8] leading-relaxed line-clamp-2 break-keep">
              {unit.summary_ko}
            </p>
          )}

          {/* Interactive Episode Arc Step Strip */}
          <div
            aria-label={`${unit.title_ko} 구성 회차`}
            className="pt-1 flex flex-wrap items-center gap-1.5"
          >
            {inlineArcSteps.map((ep, idx) => (
              <button
                key={ep.episode_id}
                type="button"
                onClick={() => onOpenDetail(ep)}
                title={`${idx + 1}화 · ${ep.title_ko} (${ep.air_date})`}
                aria-label={`${unit.title_ko} ${idx + 1}화 ${ep.title_ko} 상세 보기`}
                className={`min-h-[26px] px-2 rounded-[3px] border text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${getArcStepStatusClass(
                  ep
                )}`}
              >
                {isMultiArc ? `${idx + 1}화` : `통산 ${ep.global_number}화`}
              </button>
            ))}

            {remainingArcCount > 0 && (
              <button
                type="button"
                onClick={() => onOpenDetail(unit.entryEpisode)}
                className="min-h-[26px] px-2 rounded-[3px] bg-[#222222] hover:bg-[#2E2E2E] border border-[rgba(245,242,235,0.14)] text-[#D2D2D2] hover:text-white text-[11px] font-semibold tabular-nums transition-colors cursor-pointer"
              >
                +{remainingArcCount}화 더보기
              </button>
            )}
          </div>
        </div>

        {/* Bottom Primary & Detail CTAs */}
        <div className="flex items-center gap-2 pt-2.5 border-t border-[rgba(245,242,235,0.08)]">
          {plan.isAvailable && plan.primaryUrl ? (
            requiresBatchSheet ? (
              <button
                type="button"
                onClick={() => onOpenQueueSheet(plan, unit.title_ko)}
                data-testid={`title-card-play-${unit.id}`}
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="truncate">
                  {isMultiArc ? `1화부터 정주행 (${plan.batches.length}묶음)` : '바로 재생'}
                </span>
              </button>
            ) : (
              <a
                href={plan.primaryUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`title-card-play-${unit.id}`}
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-white hover:bg-white/90 text-[#141414] text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                <span className="truncate">{isMultiArc ? '1화부터 정주행' : '바로 재생'}</span>
              </a>
            )
          ) : (
            <span
              data-testid={`title-card-play-${unit.id}`}
              className="flex-1 min-w-0 min-h-[40px] px-3 rounded-[4px] bg-[#242424] text-[#808080] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Tv className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">원본 미등록</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => onOpenDetail(unit.entryEpisode)}
            data-testid={`title-card-detail-${unit.id}`}
            aria-label={`${unit.title_ko} 아크 상세 정보`}
            className="min-h-[40px] px-3.5 rounded-[4px] bg-[#2A2A2A] hover:bg-[#383838] text-[#F5F2EB] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span>아크·상세</span>
          </button>
        </div>
      </div>
    </article>
  );
}

export default SpecialSeriesCard;
