import { useMemo, useState } from 'react';
import { Dices, Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  SeriesEntryUnit,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { getEraById } from '../lib/dataLoader';
import { AvailabilityBadge } from '../lib/formatters';
import { buildUnitLinkPlan } from '../lib/seriesEntry';
import { getEpisodeThumbnailUrls, ThumbnailImage } from './ThumbnailImage';

export interface HeroBillboardProps {
  unit: SeriesEntryUnit;
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onShuffleNext: () => void;
}

export function HeroBillboard({
  unit,
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onShuffleNext,
}: HeroBillboardProps) {
  const [diceTick, setDiceTick] = useState(0);

  const plan = useMemo(() => buildUnitLinkPlan(unit, urlMode, dataset), [unit, urlMode, dataset]);
  const epThumb = useMemo(() => getEpisodeThumbnailUrls(unit.entryEpisode), [unit.entryEpisode]);
  const era = useMemo(() => getEraById(unit.eraId, dataset), [unit.eraId, dataset]);

  const isMultiEpisodeSpecial = unit.kind === 'special' && unit.orderedArc.length >= 2;
  const requiresBatchSheet = plan.batches.length > 1;
  const synopsis = unit.summary_ko || unit.entryEpisode.synopsis_ko;

  const handleShuffle = () => {
    setDiceTick((prev) => prev + 1);
    onShuffleNext();
  };

  return (
    <section
      aria-label="대표 추천작"
      data-testid="hero-billboard"
      className="relative w-full min-h-[300px] sm:min-h-[480px] lg:min-h-[580px] flex items-end overflow-hidden bg-[#141414]"
    >
      {/* Subtle ambient radial CSS wash below/behind backdrop (zero distorted <img>) */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse 95% 70% at 65% 24%, rgba(229, 9, 20, 0.18) 0%, rgba(245, 197, 24, 0.07) 38%, rgba(20, 20, 20, 0.94) 76%, #141414 100%)',
        }}
      />

      {/* Crossfading cinema backdrop: 3:2 on mobile (ratio 1.50), 16:9 on sm+ (ratio 1.78) */}
      <div key={unit.id} className="absolute inset-0 nf-hero-enter pointer-events-none">
        <div className="relative sm:absolute sm:inset-x-0 sm:top-0 aspect-[3/2] sm:aspect-video w-full overflow-hidden">
          <ThumbnailImage
            thumbnailUrl={epThumb.thumbnailUrl ?? unit.special?.thumbnail_url}
            hqThumbnailUrl={epThumb.hqThumbnailUrl}
            alt={`${unit.title_ko} 대표 배경`}
            placeholderTitle={unit.title_ko}
            placeholderSubtitle={unit.yearLabel}
            formatId={unit.primaryFormat}
            eraId={unit.eraId}
            fillContainer
            testId="hero-billboard-thumbnail"
          />
          {/* Dissolve bottom & top edges smoothly into #141414 */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#141414]/85 via-[#141414]/35 to-black/55"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-20 sm:h-28 bg-gradient-to-t from-[#141414] via-[#141414]/85 to-transparent"
          />
        </div>

        {/* Top header-area scrim for crisp nav contrast across 320px/390px/1440px */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-24 sm:h-32 bg-gradient-to-b from-black/80 via-black/40 to-transparent"
        />

        {/* Editorial double vignette scrims: bottom canvas fade + left readability gradient */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/55 to-transparent"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#141414]/95 via-[#141414]/65 sm:via-[#141414]/55 to-transparent"
        />
      </div>

      {/* Left-bottom Editorial Hero Content */}
      <div
        key={`content-${unit.id}`}
        className="relative z-10 w-full max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-20 sm:pt-28 pb-5 sm:pb-12 lg:pb-20 nf-hero-enter"
      >
        <div className="max-w-[600px] space-y-3 sm:space-y-4">
          {/* Restrained Crimson Micro-Eyebrow */}
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block w-3.5 h-[2px] bg-[#E50914] shrink-0"
            />
            <span className="text-[11px] sm:text-[12px] font-extrabold tracking-[0.16em] text-[#E50914] uppercase">
              {isMultiEpisodeSpecial ? '레전드 특집' : '무도 에피소드'}
            </span>
          </div>

          {/* Bold Archival Bone Hero Title */}
          <h1
            data-testid="hero-title"
            className="text-[26px] sm:text-[38px] lg:text-[46px] font-black text-[#F5F2EB] leading-[1.12] tracking-tight break-keep drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]"
          >
            {unit.title_ko}
          </h1>

          {/* Metadata Row: Green Original Full + Year + Episode Count + Era */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12.5px] sm:text-[13.5px] font-semibold text-[#D2D2D2] tabular-nums">
            {unit.availability_status === 'full_available' ? (
              <span className="text-[#46D369] font-extrabold">원본 완편</span>
            ) : (
              <AvailabilityBadge status={unit.availability_status} />
            )}
            <span aria-hidden="true" className="text-[#808080]">
              ·
            </span>
            <span>{unit.yearLabel}</span>
            <span aria-hidden="true" className="text-[#808080]">
              ·
            </span>
            <span>
              {isMultiEpisodeSpecial
                ? `총 ${unit.orderedArc.length}화`
                : `통산 ${unit.entryEpisode.global_number}화`}
            </span>
            {era && (
              <>
                <span aria-hidden="true" className="text-[#808080]">
                  ·
                </span>
                <span className="px-1.5 py-0.5 rounded-[2px] bg-[rgba(245,242,235,0.08)] text-[11px] font-bold text-[#F5F2EB]">
                  {era.short_label}
                </span>
              </>
            )}
          </div>

          {/* 2-line Synopsis */}
          {synopsis && (
            <p className="text-[13px] sm:text-[15px] text-[#E5E5E5] leading-relaxed line-clamp-2 break-keep drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)]">
              {synopsis}
            </p>
          )}

          {/* 3 Crisp Netflix CTAs */}
          <div className="pt-1 flex flex-wrap items-center gap-2 sm:gap-3">
            {plan.isAvailable && plan.primaryUrl ? (
              requiresBatchSheet ? (
                <button
                  type="button"
                  data-testid="hero-launch-link"
                  onClick={() => onOpenQueueSheet(plan, unit.title_ko)}
                  className="min-h-[42px] sm:min-h-[46px] px-5 sm:px-6 rounded-[4px] bg-white hover:bg-white/85 active:scale-[0.98] text-[#141414] text-[14px] sm:text-[15px] font-extrabold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shadow-lg"
                >
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current shrink-0" />
                  <span>재생</span>
                </button>
              ) : (
                <a
                  href={plan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="hero-launch-link"
                  className="min-h-[42px] sm:min-h-[46px] px-5 sm:px-6 rounded-[4px] bg-white hover:bg-white/85 active:scale-[0.98] text-[#141414] text-[14px] sm:text-[15px] font-extrabold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shadow-lg"
                >
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current shrink-0" />
                  <span>재생</span>
                </a>
              )
            ) : (
              <button
                type="button"
                disabled
                data-testid="hero-launch-link"
                className="min-h-[42px] sm:min-h-[46px] px-5 sm:px-6 rounded-[4px] bg-[#2B2B2B] text-[#808080] text-[14px] font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-not-allowed"
              >
                <Tv className="w-4 h-4 shrink-0" />
                <span>원본 미등록</span>
              </button>
            )}

            <button
              type="button"
              data-testid="hero-detail-btn"
              onClick={() => onOpenDetail(unit.entryEpisode)}
              className="min-h-[42px] sm:min-h-[46px] px-4 sm:px-5 rounded-[4px] bg-[#6D6D6E]/70 hover:bg-[#6D6D6E]/90 active:scale-[0.98] text-white text-[14px] sm:text-[15px] font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap backdrop-blur-sm"
            >
              <Info className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              <span>상세 정보</span>
            </button>

            <button
              type="button"
              data-testid="hero-shuffle-btn"
              onClick={handleShuffle}
              className="min-h-[42px] sm:min-h-[46px] px-3.5 sm:px-4 rounded-[4px] bg-black/55 hover:bg-white/15 active:scale-[0.98] border border-white/30 text-white text-[13.5px] sm:text-[14.5px] font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap backdrop-blur-sm"
            >
              <Dices
                key={diceTick}
                className={`w-4 h-4 shrink-0 ${diceTick > 0 ? 'nf-dice-spin' : ''}`}
              />
              <span>다른 랜덤 화</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export default HeroBillboard;
