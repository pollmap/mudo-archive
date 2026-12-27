import { useMemo } from 'react';
import type { ArchiveDataset } from '../types/archive';
import { buildBroadcastMatrix } from '../lib/atlasData';

export interface BrowseTimelineStripProps {
  dataset: ArchiveDataset;
  selectedYear: number | null;
  selectedEraId?: string;
  onSelectYear: (year: number | null) => void;
}

export function BrowseTimelineStrip({
  dataset,
  selectedYear,
  selectedEraId = '',
  onSelectYear,
}: BrowseTimelineStripProps) {
  const years = useMemo(() => buildBroadcastMatrix(dataset), [dataset]);
  const maxCount = useMemo(
    () => Math.max(1, ...years.map((item) => item.count)),
    [years]
  );

  const selectedEntry = useMemo(
    () => (selectedYear !== null ? years.find((item) => item.year === selectedYear) : undefined),
    [selectedYear, years]
  );

  const selectedEra = useMemo(
    () => (selectedEraId ? dataset.eras.find((e) => e.era_id === selectedEraId) : undefined),
    [dataset.eras, selectedEraId]
  );

  return (
    <div
      data-testid="browse-timeline-strip"
      className="bg-[#181818]/85 border border-[rgba(245,242,235,0.09)] rounded-[6px] px-3 py-2.5 sm:px-4 sm:py-3 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-bold text-[#F5F2EB] tracking-tight">연도별 방영 편성</span>
          <span className="text-[#808080] tabular-nums hidden min-[360px]:inline">2005–2018</span>
          {selectedEntry && (
            <span className="text-[#F5C518] font-bold tabular-nums">
              · {selectedEntry.year}년 {selectedEntry.count}화
            </span>
          )}
          {!selectedEntry && selectedEra && (
            <span className="text-[#E50914] font-bold">· {selectedEra.short_label}</span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {selectedYear !== null ? (
            <button
              type="button"
              onClick={() => onSelectYear(null)}
              data-testid="browse-timeline-clear"
              className="px-2 py-0.5 rounded-[3px] bg-[#262626] hover:bg-[#343434] text-[11px] font-semibold text-[#F5F2EB] transition-colors cursor-pointer"
            >
              전체 연도
            </button>
          ) : (
            <span className="text-[11px] text-[#808080]">막대를 눌러 연도 필터</span>
          )}
        </div>
      </div>

      <div
        role="group"
        aria-label="연도별 방영 회차 수"
        className="grid grid-cols-[repeat(14,minmax(0,1fr))] gap-[3px] sm:gap-1.5 items-end"
      >
        {years.map((item, idx) => {
          const isSelected = selectedYear === item.year;
          const isInSelectedEra =
            selectedYear === null && Boolean(selectedEraId) && item.eraIds.includes(selectedEraId);
          const isStrikeDip = item.year === 2012;
          const heightPct =
            item.count > 0 ? Math.max(14, Math.round((item.count / maxCount) * 100)) : 4;
          const shortYear = String(item.year).slice(2);
          const showOnNarrow = idx % 2 === 0;

          let barColorClass = 'bg-[rgba(245,242,235,0.42)] group-hover:bg-[#F5F2EB]';
          if (isSelected) {
            barColorClass = 'bg-[#E50914]';
          } else if (selectedYear !== null) {
            barColorClass = 'bg-[#363636] group-hover:bg-[#666666]';
          } else if (selectedEraId) {
            barColorClass = isInSelectedEra
              ? 'bg-[#E50914]/80 group-hover:bg-[#E50914]'
              : 'bg-[#333333] group-hover:bg-[#5A5A5A]';
          } else if (isStrikeDip) {
            barColorClass = 'bg-[#F5C518]/80 group-hover:bg-[#F5C518]';
          }

          return (
            <button
              key={item.year}
              type="button"
              data-testid={`browse-year-bar-${item.year}`}
              aria-pressed={isSelected}
              aria-label={`${item.year}년 ${item.count}화${isStrikeDip ? ' (파업 결방)' : ''}`}
              title={`${item.year}년 · ${item.count}화${isStrikeDip ? ' (파업 결방)' : ''}`}
              onClick={() => onSelectYear(isSelected ? null : item.year)}
              className="group flex flex-col items-center gap-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#F5F2EB]/70 rounded-[2px] cursor-pointer min-w-0"
            >
              <span
                className={`text-[9.5px] tabular-nums leading-none hidden sm:inline transition-colors ${
                  isSelected || isInSelectedEra
                    ? 'text-[#F5F2EB] font-bold'
                    : isStrikeDip
                      ? 'text-[#F5C518]'
                      : 'text-[#808080] group-hover:text-[#D2D2D2]'
                }`}
              >
                {item.count}
              </span>

              <div className="w-full h-8 sm:h-10 flex items-end justify-center px-[1px]">
                <div
                  className={`w-full rounded-t-[2px] transition-colors ${barColorClass}`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>

              <span
                className={`text-[10px] tabular-nums leading-none whitespace-nowrap transition-colors ${
                  showOnNarrow ? 'inline' : 'hidden min-[400px]:inline'
                } ${
                  isSelected || isInSelectedEra
                    ? 'text-white font-extrabold'
                    : isStrikeDip
                      ? 'text-[#F5C518] font-semibold'
                      : 'text-[#808080] group-hover:text-[#D2D2D2]'
                }`}
              >
                {shortYear}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default BrowseTimelineStrip;
