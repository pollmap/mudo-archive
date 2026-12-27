import { useEffect, useState } from 'react';
import type {
  ArchiveDataset,
  Episode,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../types/archive';
import { TemporalStreamMatrix } from './atlas/TemporalStreamMatrix';
import { DnaRadarViz } from './atlas/DnaRadarViz';
import { MultidimExplorerViz } from './atlas/MultidimExplorerViz';
import { LineageContactAtlas } from './atlas/LineageContactAtlas';

export interface ArchiveAtlasSectionProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onSelectYearFilter: (year: number) => void;
}

const CHAPTER_NAV_ITEMS = [
  { id: 'atlas-sec-stream', num: '01', label: '13년 흐름 · 매트릭스' },
  { id: 'atlas-sec-radar', num: '02', label: 'DNA 레이더' },
  { id: 'atlas-sec-explorer', num: '03', label: '4차원 탐색기' },
  { id: 'atlas-sec-lineage', num: '04', label: '연작 계보 · 스틸' },
] as const;

export function ArchiveAtlasSection({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onSelectYearFilter,
}: ArchiveAtlasSectionProps) {
  const [activeChapterId, setActiveChapterId] = useState<string>('atlas-sec-stream');

  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const targets = CHAPTER_NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    if (targets.length === 0) return;

    const visibleRatios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visibleRatios.set(entry.target.id, entry.intersectionRatio);
          } else {
            visibleRatios.delete(entry.target.id);
          }
        }
        if (visibleRatios.size > 0) {
          let bestId = '';
          let bestRatio = -1;
          for (const item of CHAPTER_NAV_ITEMS) {
            const ratio = visibleRatios.get(item.id);
            if (ratio !== undefined && ratio > bestRatio) {
              bestRatio = ratio;
              bestId = item.id;
            }
          }
          if (bestId) {
            setActiveChapterId(bestId);
          }
        }
      },
      {
        rootMargin: '-18% 0px -55% 0px',
        threshold: [0.05, 0.25, 0.5],
      }
    );

    for (const el of targets) {
      observer.observe(el);
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  const playableTotal = dataset.episodes.filter(
    (ep) =>
      ep.youtube.availability_status === 'full_available' ||
      ep.youtube.availability_status === 'segmented_only'
  ).length;

  const handleJump = (sectionId: string) => {
    setActiveChapterId(sectionId);
    const el = document.getElementById(sectionId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section
      aria-label="아카이브 아틀라스 2005–2018"
      data-testid="archive-atlas-section"
      className="scroll-mt-16 md:scroll-mt-20 border-t border-[rgba(245,242,235,0.12)] bg-[#141414] mt-4"
    >
      {/* Editorial Masthead */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10 pt-8 sm:pt-10 pb-6">
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-2 max-w-[780px]">
            <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#E50914] tabular-nums">
              ARCHIVE ATLAS · 2005–2018
            </p>
            <h2 className="text-[22px] sm:text-[28px] lg:text-[32px] font-black text-[#F5F2EB] tracking-tight leading-[1.18] break-keep">
              13년의 기록 {dataset.episodes.length}화 · {dataset.specials.length}편 특집, 궤적과 밀도로 펼친 무한도전 아틀라스
            </h2>
            <p className="text-[13.5px] sm:text-[14.5px] text-[#B3B3B3] leading-relaxed break-keep">
              2005년 무모한 도전부터 2018년 종영까지 방영 흐름·콘텐츠 성격·분량 스케일·연작 계보를 네 가지 시각화로 살피고 원하는 회차의 1화부터 바로 재생합니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-[#808080] tabular-nums shrink-0">
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">전 회차</span>
              <strong className="text-[18px] font-black text-[#F5F2EB]">
                {dataset.episodes.length}화
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">기획 특집</span>
              <strong className="text-[18px] font-black text-[#F5F2EB]">
                {dataset.specials.length}편
              </strong>
            </div>
            <div>
              <span className="block text-[10px] uppercase tracking-[0.12em]">즉시 재생</span>
              <strong className="text-[18px] font-black text-[#46D369]">
                {playableTotal}화
              </strong>
            </div>
          </div>
        </header>
      </div>

      {/* Chapter Jump Nav: static below 768px so mobile keeps full viewport height, sticky on >=768px */}
      <nav
        aria-label="아틀라스 장 이동"
        className="md:sticky md:top-16 z-20 bg-[#141414]/95 backdrop-blur-sm border-t border-b border-[rgba(245,242,235,0.10)]"
      >
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10">
          <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto no-scrollbar py-2">
            {CHAPTER_NAV_ITEMS.map((item) => {
              const isActive = activeChapterId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleJump(item.id)}
                  className={`shrink-0 px-3 py-1.5 rounded-[3px] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                    isActive
                      ? 'bg-[#F5F2EB] text-[#141414]'
                      : 'text-[#B3B3B3] hover:text-[#F5F2EB] hover:bg-[#1C1C1C]'
                  }`}
                >
                  <span className={isActive ? 'text-[#E50914]' : 'text-[#808080]'}>
                    {item.num}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      {/* 4 Full-Bleed Hairline-Separated Editorial Modules */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-10">
        <div
          id="atlas-sec-stream"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10"
        >
          <TemporalStreamMatrix
            dataset={dataset}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
            onSelectYearFilter={onSelectYearFilter}
          />
        </div>

        <div
          id="atlas-sec-radar"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <DnaRadarViz
            dataset={dataset}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
          />
        </div>

        <div
          id="atlas-sec-explorer"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <MultidimExplorerViz
            dataset={dataset}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
          />
        </div>

        <div
          id="atlas-sec-lineage"
          className="scroll-mt-20 md:scroll-mt-32 py-8 sm:py-10 border-t border-[rgba(245,242,235,0.10)]"
        >
          <LineageContactAtlas
            dataset={dataset}
            urlMode={urlMode}
            onOpenDetail={onOpenDetail}
            onOpenQueueSheet={onOpenQueueSheet}
          />
        </div>

        {/* Source Footnote */}
        <footer className="py-5 border-t border-[rgba(245,242,235,0.10)] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#808080]">
          <span>자료: MBC 무한도전 방영 목록 616화 · 공식 YouTube 원본 인덱스</span>
          <span className="tabular-nums">2005.04.23 – 2018.03.31</span>
        </footer>
      </div>
    </section>
  );
}

export default ArchiveAtlasSection;
