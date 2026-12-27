import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  SeriesEntryUnit,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { buildUnitLinkPlan } from '../lib/seriesEntry';
import {
  getEpisodeThumbnailUrls,
  getSpecialPreviewThumbnails,
  ThumbnailImage,
} from './ThumbnailImage';

export interface Top10RailProps {
  title: string;
  items: SeriesEntryUnit[];
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

export function Top10Rail({
  title,
  items,
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: Top10RailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const topItems = items.slice(0, 10);

  const [scrollState, setScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
    activePage: 0,
    totalPages: 1,
  });

  const updateScrollState = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    const canScrollLeft = scrollLeft > 4;
    const canScrollRight = maxScroll > 4 && scrollLeft < maxScroll - 4;
    const totalPages = clientWidth > 0 ? Math.max(1, Math.ceil(scrollWidth / clientWidth)) : 1;
    const activePage =
      maxScroll > 0
        ? Math.min(totalPages - 1, Math.round((scrollLeft / maxScroll) * (totalPages - 1)))
        : 0;

    setScrollState((prev) =>
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight &&
      prev.activePage === activePage &&
      prev.totalPages === totalPages
        ? prev
        : { canScrollLeft, canScrollRight, activePage, totalPages }
    );
  }, []);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    updateScrollState();

    el.addEventListener('scroll', updateScrollState, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollState);
      observer.observe(el);
    }
    window.addEventListener('resize', updateScrollState);

    return () => {
      el.removeEventListener('scroll', updateScrollState);
      observer?.disconnect();
      window.removeEventListener('resize', updateScrollState);
    };
  }, [topItems.length, updateScrollState]);

  if (topItems.length === 0) {
    return null;
  }

  const scrollByAmount = (direction: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.8));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  return (
    <section
      aria-label={title}
      data-testid="top10-rail"
      className="relative z-10 space-y-2 min-w-0"
    >
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-[2px] bg-[#E50914] text-white text-[10px] font-black tracking-wider leading-none shrink-0">
            TOP 10
          </span>
          <h2 className="text-base sm:text-xl font-bold text-white tracking-tight truncate">
            {title}
          </h2>
        </div>

        {scrollState.totalPages > 1 && (
          <div
            aria-hidden="true"
            className="hidden md:flex items-center gap-1 shrink-0"
          >
            {Array.from({ length: Math.min(scrollState.totalPages, 6) }).map((_, idx) => (
              <span
                key={idx}
                className={`h-[2px] w-3 rounded-full transition-colors ${
                  idx === scrollState.activePage ? 'bg-[#E5E5E5]' : 'bg-[#4D4D4D]'
                }`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="nf-rail-group relative max-w-[1440px] mx-auto">
        {/* Desktop Hover Chevron Left */}
        {scrollState.canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={`${title} 왼쪽으로 스크롤`}
            className="nf-rail-arrow hidden md:flex items-center justify-center absolute left-1 top-5 bottom-10 w-10 z-20 rounded-[4px] bg-black/75 hover:bg-black/95 text-white cursor-pointer"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}

        {/* Horizontal Scroll Rail */}
        <div
          ref={railRef}
          data-scroll-rail="true"
          className="w-full max-w-full overflow-x-auto no-scrollbar snap-x snap-mandatory flex items-start gap-4 sm:gap-6 px-3 sm:px-6 lg:px-10 py-5 -my-3"
        >
          {topItems.map((unit, idx) => {
            const rank = idx + 1;
            const plan = buildUnitLinkPlan(unit, urlMode, dataset);
            const epThumb = getEpisodeThumbnailUrls(unit.entryEpisode);
            const fallbackPreview =
              !epThumb.thumbnailUrl && unit.special
                ? getSpecialPreviewThumbnails(unit.special, unit.orderedArc)[0]
                : undefined;
            const isMultiEpisodeSpecial = unit.kind === 'special' && unit.orderedArc.length >= 2;
            const requiresBatchSheet = plan.batches.length > 1;

            return (
              <article
                key={unit.id}
                data-testid={`top10-item-${rank}`}
                className="group nf-card-zoom shrink-0 snap-start flex flex-col items-end relative"
              >
                <div className="flex items-end">
                  {/* Editorial Outline Rank Number (uniform cap-height & baseline across 1-10) */}
                  <div
                    aria-hidden="true"
                    className={`${
                      rank >= 10 ? 'w-[96px] sm:w-[120px]' : 'w-[64px] sm:w-[82px]'
                    } h-[84px] sm:h-[106px] shrink-0 -mr-3.5 sm:-mr-4 z-0 select-none pointer-events-none flex items-end justify-end`}
                  >
                    <svg
                      viewBox={rank >= 10 ? '0 0 112 100' : '0 0 76 100'}
                      preserveAspectRatio="xMaxYMax meet"
                      className="w-full h-full overflow-visible"
                    >
                      <text
                        x={rank >= 10 ? '108' : '70'}
                        y="93"
                        textAnchor="end"
                        fill="#141414"
                        stroke="#7A766E"
                        strokeWidth="2.5"
                        vectorEffect="non-scaling-stroke"
                        strokeLinejoin="round"
                        letterSpacing={rank >= 10 ? '-5' : '0'}
                        style={{
                          fontSize: '92px',
                          fontWeight: 900,
                          fontFamily:
                            '"Pretendard Variable", "Pretendard", "Netflix Sans", sans-serif',
                        }}
                      >
                        {rank}
                      </text>
                    </svg>
                  </div>

                  {/* Crisp 16:9 Representative Thumbnail Card */}
                  <div className="w-[155px] sm:w-[195px] shrink-0 relative z-10">
                    <div className="relative aspect-video w-full rounded-[4px] overflow-hidden bg-[#181818] shadow-[0_6px_18px_rgba(0,0,0,0.65)]">
                      <button
                        type="button"
                        onClick={() => onOpenDetail(unit.entryEpisode)}
                        aria-label={`TOP ${rank} ${unit.title_ko} 상세 보기`}
                        className="w-full h-full block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5F2EB]/70 cursor-pointer"
                      >
                        <ThumbnailImage
                          thumbnailUrl={
                            epThumb.thumbnailUrl ??
                            unit.special?.thumbnail_url ??
                            fallbackPreview?.thumbnailUrl
                          }
                          hqThumbnailUrl={epThumb.hqThumbnailUrl ?? fallbackPreview?.hqThumbnailUrl}
                          alt={`${unit.title_ko} 썸네일`}
                          badge={`TOP ${rank}`}
                          placeholderTitle={unit.title_ko}
                          placeholderSubtitle={unit.yearLabel}
                          formatId={unit.primaryFormat}
                          eraId={unit.eraId}
                          className="rounded-none"
                        />
                      </button>

                      {isMultiEpisodeSpecial && (
                        <div className="pointer-events-none absolute top-1.5 left-1.5 flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-black/75 backdrop-blur-sm">
                          <span className="text-[9.5px] font-black text-[#E50914] leading-none">
                            N
                          </span>
                          <span className="text-[9.5px] font-bold text-[#F5F2EB] leading-none tabular-nums">
                            {unit.orderedArc.length}화
                          </span>
                        </div>
                      )}

                      {/* Quick Play Action Button */}
                      <div className="absolute bottom-1.5 right-1.5 z-10">
                        {plan.isAvailable && plan.primaryUrl ? (
                          requiresBatchSheet ? (
                            <button
                              type="button"
                              data-testid={`top10-play-${rank}`}
                              onClick={() => onOpenQueueSheet(plan, unit.title_ko)}
                              aria-label={`${unit.title_ko} 재생 큐 열기`}
                              className="w-7 h-7 rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95 cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            </button>
                          ) : (
                            <a
                              href={plan.primaryUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`top10-play-${rank}`}
                              aria-label={`${unit.title_ko} YouTube 재생`}
                              className="w-7 h-7 rounded-full bg-white/95 hover:bg-white text-[#141414] flex items-center justify-center shadow-md transition-transform active:scale-95"
                            >
                              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                            </a>
                          )
                        ) : (
                          <span
                            aria-label="원본 미등록"
                            className="w-7 h-7 rounded-full bg-black/70 text-[#808080] flex items-center justify-center"
                          >
                            <Tv className="w-3 h-3" />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2-line caption directly underneath thumbnail */}
                <button
                  type="button"
                  onClick={() => onOpenDetail(unit.entryEpisode)}
                  className="w-[155px] sm:w-[195px] text-left mt-1.5 focus:outline-none cursor-pointer"
                >
                  <p className="text-[12px] sm:text-[13px] font-bold text-[#E5E5E5] group-hover:text-white line-clamp-1 transition-colors">
                    {unit.title_ko}
                  </p>
                  <p className="text-[10.5px] text-[#808080] tabular-nums line-clamp-1">
                    {isMultiEpisodeSpecial
                      ? `${unit.yearLabel} · ${unit.orderedArc.length}화`
                      : `${unit.yearLabel} · ${unit.entryEpisode.global_number}화`}
                  </p>
                </button>
              </article>
            );
          })}
        </div>

        {/* Desktop Hover Chevron Right */}
        {scrollState.canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={`${title} 오른쪽으로 스크롤`}
            className="nf-rail-arrow hidden md:flex items-center justify-center absolute right-1 top-5 bottom-10 w-10 z-20 rounded-[4px] bg-black/75 hover:bg-black/95 text-white cursor-pointer"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}
      </div>
    </section>
  );
}

export default Top10Rail;
