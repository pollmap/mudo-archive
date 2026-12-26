import { useMemo } from 'react';
import { Calendar, Layers, Play } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  Special,
  WatchState,
  YearSummary,
} from '../types/archive';
import { getEntryEpisodeForSpecial, getEraById, getSpecialById } from '../lib/dataLoader';
import { getYearCompletionStats } from '../lib/watchStore';
import { FormatIconBadge } from './BrandAssets';

interface ArchiveStructureVizProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  onFilterByEra: (eraId: string) => void;
  onFilterByFormat: (formatId: string) => void;
  onFilterByYear: (year: number) => void;
  onFilterByPlayableFull: () => void;
  onOpenEpisode: (episode: Episode) => void;
  onOpenSpecial?: (special: Special) => void;
}

const AVAILABILITY_SEGMENTS: Array<{
  key: AvailabilityStatus;
  label: string;
  color: string;
  textColor: string;
}> = [
  { key: 'full_available', label: '완편', color: '#157347', textColor: '#157347' },
  { key: 'segmented_only', label: '분할', color: '#1D4ED8', textColor: '#1D4ED8' },
  { key: 'partial_available', label: '부분', color: '#F4B400', textColor: '#B45309' },
  { key: 'unavailable_on_youtube', label: '미등록', color: '#CBD5E1', textColor: '#5A5D66' },
];

export default function ArchiveStructureViz({
  dataset,
  watchState,
  onFilterByEra,
  onFilterByFormat,
  onFilterByYear,
  onFilterByPlayableFull,
  onOpenEpisode,
  onOpenSpecial,
}: ArchiveStructureVizProps) {
  const totalEpisodes = dataset.episodes.length || dataset.coverageReport.total_episodes || 1;
  const statusCounts = dataset.coverageReport.status_counts;

  const yearWatchMap = useMemo(() => {
    const stats = getYearCompletionStats(watchState, dataset.episodes);
    return new Map(stats.map((s) => [s.year, s]));
  }, [watchState, dataset.episodes]);

  // Era breakdown counts (fallback to counting episodes if era.episode_count is stale/zero)
  const eraBreakdown = useMemo(() => {
    const countMap = new Map<string, number>();
    const playableMap = new Map<string, number>();
    for (const ep of dataset.episodes) {
      countMap.set(ep.era_id, (countMap.get(ep.era_id) ?? 0) + 1);
      if (ep.youtube.availability_status !== 'unavailable_on_youtube') {
        playableMap.set(ep.era_id, (playableMap.get(ep.era_id) ?? 0) + 1);
      }
    }
    return dataset.eras.map((era) => {
      const count = countMap.get(era.era_id) ?? era.episode_count;
      const playable = playableMap.get(era.era_id) ?? 0;
      return { era, count, playable };
    });
  }, [dataset.eras, dataset.episodes]);

  // Top format breakdown counts across episodes
  const formatBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ep of dataset.episodes) {
      for (const fmtId of ep.ontology.format) {
        counts.set(fmtId, (counts.get(fmtId) ?? 0) + 1);
      }
    }
    return dataset.ontology.axes.format
      .map((item) => ({
        id: item.id,
        labelKo: item.label_ko,
        count: counts.get(item.id) ?? 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [dataset.episodes, dataset.ontology.axes.format]);

  const maxFormatCount = Math.max(1, ...formatBreakdown.map((f) => f.count));

  // Yearly summaries (2005..2018) from ontology.years or computed fallback
  const yearSummaries: YearSummary[] = useMemo(() => {
    if (dataset.ontology.years && dataset.ontology.years.length > 0) {
      return [...dataset.ontology.years].sort((a, b) => a.year - b.year);
    }

    const byYear = new Map<number, Episode[]>();
    for (const ep of dataset.episodes) {
      const y = Number(ep.air_date.slice(0, 4));
      if (!Number.isFinite(y) || y <= 0) continue;
      const list = byYear.get(y);
      if (list) list.push(ep);
      else byYear.set(y, [ep]);
    }

    return [...byYear.keys()]
      .sort((a, b) => a - b)
      .map((year) => {
        const eps = byYear.get(year) ?? [];
        const availability_counts: Record<AvailabilityStatus, number> = {
          full_available: 0,
          partial_available: 0,
          segmented_only: 0,
          unavailable_on_youtube: 0,
        };
        const eraIds: string[] = [];
        const castSet = new Set<string>();
        const specialCounts = new Map<string, number>();

        for (const ep of eps) {
          availability_counts[ep.youtube.availability_status] += 1;
          if (!eraIds.includes(ep.era_id)) eraIds.push(ep.era_id);
          for (const c of ep.cast_members.slice(0, 6)) castSet.add(c);
          if (ep.special_id) {
            specialCounts.set(ep.special_id, (specialCounts.get(ep.special_id) ?? 0) + 1);
          }
        }

        const highlight_special_ids = [...specialCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([id]) => id);

        return {
          year,
          episode_count: eps.length,
          era_ids: eraIds,
          key_cast: [...castSet].slice(0, 6),
          availability_counts,
          highlight_special_ids,
        };
      });
  }, [dataset.ontology.years, dataset.episodes]);

  const handleOpenSpecialPart1 = (special: Special) => {
    if (onOpenSpecial) {
      onOpenSpecial(special);
      return;
    }
    const entryEp = getEntryEpisodeForSpecial(special, dataset);
    if (entryEp) {
      onOpenEpisode(entryEp);
    }
  };

  return (
    <section
      data-testid="archive-structure-viz"
      aria-label="전체 아카이브 구조 및 연도별 매트릭스"
      className="space-y-3"
    >
      {/* 1. 616-Episode Availability Breakdown */}
      <div className="bg-white rounded-xl border border-[#E4E1D8] p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[11px] font-bold text-[#1B2E59] flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>전체 {dataset.episodes.length}화 아카이브 구조</span>
            </span>
            <h2 className="text-[15px] font-extrabold text-[#141519] mt-0.5">
              YouTube 원본 수록 현황
            </h2>
          </div>
          <button
            type="button"
            onClick={onFilterByPlayableFull}
            data-testid="structure-filter-full-btn"
            className="min-h-[44px] px-2.5 rounded-lg bg-[#ECFDF3] border border-[#ABEFC6] text-[11px] font-bold text-[#157347] shrink-0"
          >
            완편·분할 보기
          </button>
        </div>

        {/* Pure SVG/Flex Stacked Bar */}
        <div
          className="w-full h-5 rounded-lg overflow-hidden flex border border-[#E4E1D8] bg-[#F6F5F0]"
          role="img"
          aria-label={`전체 ${totalEpisodes}화 중 완편 ${statusCounts.full_available}화, 분할 ${statusCounts.segmented_only}화, 부분 ${statusCounts.partial_available}화, 미등록 ${statusCounts.unavailable_on_youtube}화`}
        >
          {AVAILABILITY_SEGMENTS.map((seg) => {
            const val = statusCounts[seg.key] ?? 0;
            const pct = (val / totalEpisodes) * 100;
            if (val <= 0) return null;
            return (
              <div
                key={seg.key}
                style={{ width: `${pct}%`, backgroundColor: seg.color }}
                title={`${seg.label} ${val}화 (${pct.toFixed(1)}%)`}
                className="h-full transition-all"
              />
            );
          })}
        </div>

        {/* Legend Grid (1-col at 320px so labels never truncate, 2-col at >=380px) */}
        <div
          data-testid="structure-legend-grid"
          className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-1.5"
        >
          {AVAILABILITY_SEGMENTS.map((seg) => {
            const val = statusCounts[seg.key] ?? 0;
            const pct = Math.round((val / totalEpisodes) * 1000) / 10;
            return (
              <div
                key={seg.key}
                data-testid={`structure-legend-item-${seg.key}`}
                className="rounded-lg bg-[#F6F5F0] border border-[#E4E1D8] px-2.5 py-1.5 flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span
                    data-testid={`structure-legend-label-${seg.key}`}
                    className="text-[11px] font-bold text-[#141519] whitespace-nowrap"
                  >
                    {seg.label}
                  </span>
                </div>
                <span
                  className="text-[11px] font-extrabold tabular-nums whitespace-nowrap shrink-0"
                  style={{ color: seg.textColor }}
                >
                  {val}화 ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Era Breakdown & Format Breakdown */}
      <div className="bg-white rounded-xl border border-[#E4E1D8] p-3.5 space-y-3">
        <div>
          <h3 className="text-[13px] font-bold text-[#141519]">시대별 · 포맷별 분포 (누르면 필터)</h3>
          <p className="text-[11px] text-[#5A5D66] mt-0.5">
            원하는 시대나 포맷 막대를 누르면 해당 특집 목록으로 바로 이동합니다.
          </p>
        </div>

        {/* Era Bars */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-bold text-[#1B2E59]">6개 방송 시대</p>
          <div className="space-y-1.5">
            {eraBreakdown.map(({ era, count, playable }) => {
              const widthPct = Math.max(4, Math.round((count / totalEpisodes) * 100));
              return (
                <button
                  key={era.era_id}
                  type="button"
                  onClick={() => onFilterByEra(era.era_id)}
                  data-testid={`structure-era-bar-${era.era_id}`}
                  className="w-full min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#F6F5F0] border border-[#E4E1D8] hover:border-[#1B2E59] text-left space-y-1 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-[#141519] truncate">{era.name_ko}</span>
                    <span className="font-semibold text-[#1B2E59] tabular-nums shrink-0">
                      {count}화 (재생 {playable})
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#E4E1D8] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#1B2E59]"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Top Format Bars */}
        <div className="pt-2 border-t border-[#E4E1D8] space-y-1.5">
          <p className="text-[11px] font-bold text-[#1B2E59]">9대 핵심 포맷</p>
          <div className="grid grid-cols-1 gap-1.5">
            {formatBreakdown.slice(0, 6).map((fmt) => {
              const widthPct = Math.max(6, Math.round((fmt.count / maxFormatCount) * 100));
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => onFilterByFormat(fmt.id)}
                  data-testid={`structure-format-bar-${fmt.id}`}
                  className="w-full min-h-[44px] px-2.5 py-1.5 rounded-lg bg-[#F6F5F0] border border-[#E4E1D8] hover:border-[#1B2E59] text-left space-y-1 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <FormatIconBadge formatId={fmt.id} label={fmt.labelKo} size="sm" />
                    <span className="text-[11px] font-bold text-[#1B2E59] tabular-nums shrink-0">
                      {fmt.count}화
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#E4E1D8] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#F4B400]"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. 2005–2018 Interactive Yearly Matrix */}
      <div
        data-testid="yearly-matrix-section"
        className="bg-white rounded-xl border border-[#E4E1D8] p-3.5 space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#1B2E59] shrink-0" />
              <h3 className="text-[14px] font-extrabold text-[#141519]">
                2005–2018 연도별 매트릭스
              </h3>
            </div>
            <p className="text-[11px] text-[#5A5D66] mt-0.5">
              연도를 누르면 해당 해의 특집·회차를 모아보고, 대표 특집 배지를 누르면 1화부터 바로 엽니다.
            </p>
          </div>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#E9EEF7] text-[#1B2E59] tabular-nums shrink-0">
            {yearSummaries.length}개년
          </span>
        </div>

        <div className="space-y-2">
          {yearSummaries.map((ys) => {
            const watchStat = yearWatchMap.get(ys.year);
            const watchedCount = watchStat?.watchedCount ?? 0;
            const watchPct =
              ys.episode_count > 0 ? Math.round((watchedCount / ys.episode_count) * 100) : 0;
            const primaryEra = ys.era_ids[0] ? getEraById(ys.era_ids[0], dataset) : undefined;
            const highlightSpecials = ys.highlight_special_ids
              .map((id) => getSpecialById(id, dataset))
              .filter((sp): sp is Special => Boolean(sp))
              .slice(0, 3);

            return (
              <div
                key={ys.year}
                data-testid={`year-matrix-row-${ys.year}`}
                className="rounded-xl bg-[#F6F5F0] border border-[#E4E1D8] p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onFilterByYear(ys.year)}
                    data-testid={`year-matrix-filter-${ys.year}`}
                    className="min-h-[44px] px-2.5 rounded-lg bg-[#1B2E59] text-white text-[13px] font-extrabold tabular-nums flex items-center gap-1.5 shrink-0"
                  >
                    <span>{ys.year}</span>
                    <span className="text-[10px] font-semibold text-[#F4B400]">
                      {ys.episode_count}화
                    </span>
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-1.5 text-[10px]">
                      <span className="font-semibold text-[#141519] truncate">
                        {primaryEra ? primaryEra.short_label : `${ys.year}년`}
                        {ys.key_cast.length > 0 ? ` · ${ys.key_cast.slice(0, 3).join('·')}` : ''}
                      </span>
                      <span className="font-bold text-[#1B2E59] tabular-nums shrink-0">
                        시청 {watchedCount}/{ys.episode_count} ({watchPct}%)
                      </span>
                    </div>

                    {/* Stacked Availability Bar */}
                    <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-[#E4E1D8]">
                      {AVAILABILITY_SEGMENTS.map((seg) => {
                        const count = ys.availability_counts[seg.key] ?? 0;
                        const segPct = ys.episode_count > 0 ? (count / ys.episode_count) * 100 : 0;
                        if (count <= 0) return null;
                        return (
                          <div
                            key={seg.key}
                            style={{ width: `${segPct}%`, backgroundColor: seg.color }}
                            title={`${ys.year}년 ${seg.label} ${count}화`}
                            className="h-full"
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Flagship Special Pills */}
                {highlightSpecials.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {highlightSpecials.map((sp) => (
                      <button
                        key={sp.special_id}
                        type="button"
                        onClick={() => handleOpenSpecialPart1(sp)}
                        data-testid={`year-highlight-special-${ys.year}-${sp.special_id}`}
                        className="min-h-[36px] px-2 py-1 rounded-lg bg-white border border-[#E4E1D8] hover:border-[#1B2E59] text-[11px] font-semibold text-[#141519] flex items-center gap-1 max-w-full"
                      >
                        <Play className="w-2.5 h-2.5 fill-[#F4B400] text-[#B45309] shrink-0" />
                        <span className="truncate">{sp.title_ko}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
