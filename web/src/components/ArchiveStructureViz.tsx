import { useMemo } from 'react';
import { Calendar, Layers, Play, Users } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  Special,
  WatchState,
  YearSummary,
} from '../types/archive';
import { getEntryEpisodeForSpecial, getEraById, getSpecialById } from '../lib/dataLoader';
import {
  EARLY_GUEST_MEMBERS,
  ERA_BANDS,
  MEMBER_TENURES,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TIMELINE_YEARS,
  getDarkFormatColor,
} from '../lib/mudoTimeline';
import { getEraCastMembers } from '../lib/seriesEntry';
import { getYearCompletionStats } from '../lib/watchStore';
import { FormatIconBadge } from './BrandAssets';

interface ArchiveStructureVizProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  onFilterByEra: (eraId: string) => void;
  onFilterByFormat: (formatId: string) => void;
  onFilterByYear: (year: number) => void;
  onFilterByPlayableFull: () => void;
  onFilterByMember?: (memberId: string) => void;
  onOpenEpisode: (episode: Episode) => void;
  onOpenSpecial?: (special: Special) => void;
}

const AVAILABILITY_SEGMENTS: Array<{
  key: AvailabilityStatus;
  label: string;
  color: string;
  textColor: string;
}> = [
  { key: 'full_available', label: '완편', color: '#46D369', textColor: '#46D369' },
  { key: 'segmented_only', label: '분할', color: '#60A5FA', textColor: '#60A5FA' },
  { key: 'partial_available', label: '부분', color: '#F5C518', textColor: '#F5C518' },
  { key: 'unavailable_on_youtube', label: '미등록', color: '#525252', textColor: '#9CA3AF' },
];

export default function ArchiveStructureViz({
  dataset,
  watchState,
  onFilterByEra,
  onFilterByFormat,
  onFilterByYear,
  onFilterByPlayableFull,
  onFilterByMember,
  onOpenEpisode,
  onOpenSpecial,
}: ArchiveStructureVizProps) {
  const totalEpisodes = dataset.episodes.length || dataset.coverageReport.total_episodes || 1;
  const statusCounts = dataset.coverageReport.status_counts;

  const yearWatchMap = useMemo(() => {
    const stats = getYearCompletionStats(watchState, dataset.episodes);
    return new Map(stats.map((s) => [s.year, s]));
  }, [watchState, dataset.episodes]);

  const eraBreakdown = useMemo(() => {
    const countMap = new Map<string, number>();
    const playableMap = new Map<string, number>();
    for (const ep of dataset.episodes) {
      countMap.set(ep.era_id, (countMap.get(ep.era_id) ?? 0) + 1);
      if (ep.youtube.availability_status !== 'unavailable_on_youtube') {
        playableMap.set(ep.era_id, (playableMap.get(ep.era_id) ?? 0) + 1);
      }
    }
    return dataset.eras.map((era) => ({
      era,
      count: countMap.get(era.era_id) ?? era.episode_count,
      playable: playableMap.get(era.era_id) ?? 0,
      fullCast: getEraCastMembers(era, dataset.episodes),
    }));
  }, [dataset.eras, dataset.episodes]);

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

  // Yearly summaries (2005..2018) with FULL cast list preserved
  const yearSummaries: YearSummary[] = useMemo(() => {
    const epCastByYear = new Map<number, string[]>();
    for (const ep of dataset.episodes) {
      const y = Number(ep.air_date.slice(0, 4));
      if (!Number.isFinite(y) || y <= 0) continue;
      let list = epCastByYear.get(y);
      if (!list) {
        list = [];
        epCastByYear.set(y, list);
      }
      for (const rawName of ep.cast_members ?? []) {
        const name = rawName.trim();
        if (name && !list.includes(name)) list.push(name);
      }
    }

    if (dataset.ontology.years && dataset.ontology.years.length > 0) {
      return [...dataset.ontology.years]
        .sort((a, b) => a.year - b.year)
        .map((ys) => {
          const mergedCast = [...ys.key_cast];
          for (const c of epCastByYear.get(ys.year) ?? []) {
            if (!mergedCast.includes(c)) mergedCast.push(c);
          }
          return {
            ...ys,
            key_cast: mergedCast,
          };
        });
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
          for (const c of ep.cast_members) castSet.add(c);
          if (ep.special_id) {
            specialCounts.set(ep.special_id, (specialCounts.get(ep.special_id) ?? 0) + 1);
          }
        }

        const highlight_special_ids = [...specialCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 4)
          .map(([id]) => id);

        return {
          year,
          episode_count: eps.length,
          era_ids: eraIds,
          key_cast: [...castSet],
          availability_counts,
          highlight_special_ids,
        };
      });
  }, [dataset.ontology.years, dataset.episodes]);

  const maxYearEpisodes = Math.max(1, ...yearSummaries.map((y) => y.episode_count));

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

  const toPct = (decYear: number) =>
    ((decYear - TIMELINE_START_YEAR) / (TIMELINE_END_YEAR - TIMELINE_START_YEAR)) * 100;

  return (
    <section
      data-testid="archive-structure-viz"
      aria-label="전체 아카이브 구조 및 연도별 매트릭스"
      className="space-y-8 text-white"
    >
      {/* 1. 616-Episode Availability & X-Axis Annual Broadcast Volume Chart */}
      <div className="space-y-4 pb-6 border-b border-white/10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-extrabold text-[#F5C518] flex items-center gap-1.5 uppercase tracking-wider">
              <Layers className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
              <span>전체 {dataset.episodes.length}화 아카이브 구조</span>
            </span>
            <h2 className="text-[19px] md:text-[22px] font-black text-white tracking-tight mt-0.5">
              2005–2018 방송량 · 원본 수록 분포
            </h2>
          </div>
          <button
            type="button"
            onClick={onFilterByPlayableFull}
            data-testid="structure-filter-full-btn"
            className="min-h-[42px] px-4 rounded-full bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold transition-colors shrink-0"
          >
            완편·분할만 보기 ({statusCounts.full_available + statusCounts.segmented_only}화)
          </button>
        </div>

        {/* Overall Proportion Bar */}
        <div className="space-y-2.5">
          <div
            className="w-full h-3.5 rounded-full overflow-hidden flex bg-[#232323]"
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
                  className="h-full"
                />
              );
            })}
          </div>

          {/* Clean Inline Legend (1-col at 320px, 2-col at >=380px, 4-col on md+) */}
          <div
            data-testid="structure-legend-grid"
            className="grid grid-cols-1 min-[380px]:grid-cols-2 md:grid-cols-4 gap-2"
          >
            {AVAILABILITY_SEGMENTS.map((seg) => {
              const val = statusCounts[seg.key] ?? 0;
              const pct = Math.round((val / totalEpisodes) * 1000) / 10;
              return (
                <div
                  key={seg.key}
                  data-testid={`structure-legend-item-${seg.key}`}
                  className="py-1.5 px-2.5 rounded-lg bg-[#181818] border border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span
                      data-testid={`structure-legend-label-${seg.key}`}
                      className="text-[12px] font-bold text-white whitespace-nowrap"
                    >
                      {seg.label}
                    </span>
                  </div>
                  <span
                    className="text-[12px] font-extrabold tabular-nums whitespace-nowrap shrink-0"
                    style={{ color: seg.textColor }}
                  >
                    {val}화 ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* X-Axis Annual Episode Density Vertical Column Chart (2005 -> 2018) */}
        <div className="pt-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#B3B3B3] mb-2">
            <span className="font-bold text-white">연도별 방영 편수 (X축: 2005–2018)</span>
            <span className="tabular-nums">막대 클릭 시 해당 연도 필터 · 2012 파업 공백(28화)</span>
          </div>
          <div className="w-full bg-[#181818] rounded-2xl border border-white/10 px-2.5 sm:px-4 pt-4 pb-2.5">
            <div className="w-full grid grid-cols-[repeat(14,minmax(0,1fr))] gap-[3px] sm:gap-1.5 items-end h-[124px] pb-1 border-b border-white/10">
              {yearSummaries.map((ys) => {
                const heightPct = Math.max(12, Math.round((ys.episode_count / maxYearEpisodes) * 100));
                return (
                  <button
                    key={ys.year}
                    type="button"
                    onClick={() => onFilterByYear(ys.year)}
                    title={`${ys.year}년 총 ${ys.episode_count}화 보기`}
                    aria-label={`${ys.year}년 ${ys.episode_count}화 보기`}
                    className="group h-full min-w-0 flex flex-col items-center justify-end gap-1 focus:outline-none"
                  >
                    <span className="text-[8.5px] sm:text-[10px] font-extrabold text-[#8E8E8E] group-hover:text-[#F5C518] tabular-nums leading-none">
                      {ys.episode_count}
                    </span>
                    <div
                      className="w-full max-w-[34px] rounded-t-sm sm:rounded-t-md overflow-hidden flex flex-col-reverse bg-[#232323] group-hover:ring-2 group-hover:ring-[#F5C518] transition"
                      style={{ height: `${heightPct}%` }}
                    >
                      {AVAILABILITY_SEGMENTS.map((seg) => {
                        const c = ys.availability_counts[seg.key] ?? 0;
                        if (c <= 0) return null;
                        return (
                          <div
                            key={seg.key}
                            style={{
                              height: `${(c / ys.episode_count) * 100}%`,
                              backgroundColor: seg.color,
                            }}
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="w-full grid grid-cols-[repeat(14,minmax(0,1fr))] gap-[3px] sm:gap-1.5 pt-1.5">
              {yearSummaries.map((ys) => (
                <span
                  key={ys.year}
                  className="text-center text-[9px] sm:text-[10.5px] font-bold text-[#B3B3B3] tabular-nums"
                >
                  {String(ys.year).slice(2)}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Interactive X-Axis Cast Tenure Timeline (11 Core + 4 Early 2005 Members) */}
      <div
        data-testid="cast-tenure-timeline"
        className="space-y-3 pb-6 border-b border-white/10"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="text-[11px] font-extrabold text-[#F5C518] flex items-center gap-1.5 uppercase tracking-wider">
              <Users className="w-3.5 h-3.5 text-[#E50914]" />
              <span>2005–2018 고정 출연진 11인 + 초창기 4인 연대기</span>
            </span>
            <h3 className="text-[17px] md:text-[19px] font-black text-white mt-0.5">
              멤버 변천사 타임라인
            </h3>
          </div>
          <p className="text-[11px] text-[#B3B3B3]">
            고정 멤버 이름을 누르면 해당 멤버 회차를 모아봅니다 (하하 08~10 군복무 공백 포함)
          </p>
        </div>

        <div className="w-full bg-[#181818] rounded-2xl border border-white/10 p-3 sm:p-4 space-y-1">
          {/* Year axis header */}
          <div className="flex items-center gap-2 pb-1">
            <div className="w-[52px] sm:w-[68px] shrink-0 text-[10px] font-extrabold text-[#8E8E8E]">
              멤버
            </div>
            <div className="flex-1 relative h-4">
              {TIMELINE_YEARS.filter(
                (y) => y === 2005 || y === 2008 || y === 2011 || y === 2014 || y === 2018
              ).map((y) => (
                <span
                  key={y}
                  style={{ left: `${Math.min(96, Math.max(4, toPct(y)))}%` }}
                  className="absolute -translate-x-1/2 text-[9.5px] sm:text-[10px] font-extrabold text-[#8E8E8E] tabular-nums"
                >
                  {y}
                </span>
              ))}
            </div>
            <div className="hidden sm:block w-[124px] shrink-0 text-right text-[10px] font-bold text-[#8E8E8E]">
              활동 기간
            </div>
          </div>

          {/* 11 Core Members */}
          {MEMBER_TENURES.map((member) => (
            <button
              key={member.id}
              type="button"
              onClick={() => onFilterByMember?.(member.id)}
              disabled={!onFilterByMember}
              aria-label={`${member.nameKo} (${member.roleHint}) 회차 보기`}
              className="w-full flex items-center gap-2 py-1.5 border-t border-white/[0.06] first:border-t-0 hover:bg-[#232323] rounded-lg px-1 -mx-1 text-left transition-colors"
            >
              <span className="w-[52px] sm:w-[68px] shrink-0 text-[11px] sm:text-[12px] font-extrabold text-white truncate">
                {member.nameKo}
              </span>
              <div className="flex-1 relative h-3.5 sm:h-4 rounded-full bg-[#232323] overflow-hidden">
                {ERA_BANDS.map((band) => (
                  <div
                    key={band.eraId}
                    style={{
                      left: `${toPct(band.startYear)}%`,
                      width: `${Math.max(1, toPct(band.endYear) - toPct(band.startYear))}%`,
                    }}
                    className="absolute top-0 bottom-0 border-r border-white/10 pointer-events-none"
                  />
                ))}
                {member.spans.map(([startY, endY], idx) => (
                  <span
                    key={idx}
                    style={{
                      left: `${toPct(startY)}%`,
                      width: `${Math.max(2, toPct(endY) - toPct(startY))}%`,
                      backgroundColor: member.color,
                    }}
                    className="absolute top-0.5 bottom-0.5 rounded-full opacity-95"
                  />
                ))}
              </div>
              <span className="hidden sm:block w-[124px] shrink-0 text-right text-[10px] font-semibold text-[#B3B3B3] tabular-nums truncate">
                {member.roleHint}
              </span>
            </button>
          ))}

          {/* 2005 Early Members Sub-strip */}
          <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
            <p className="text-[10px] font-extrabold text-[#F5C518] px-1">
              2005 원년 · 무모한/무리한 도전 초창기 멤버
            </p>
            {EARLY_GUEST_MEMBERS.map((member) => (
              <div
                key={member.id}
                className="w-full flex items-center gap-2 py-1 px-1 -mx-1"
              >
                <span className="w-[52px] sm:w-[68px] shrink-0 text-[11px] font-bold text-[#B3B3B3] truncate">
                  {member.nameKo}
                </span>
                <div className="flex-1 relative h-3 rounded-full bg-[#232323] overflow-hidden">
                  {member.spans.map(([startY, endY], idx) => (
                    <span
                      key={idx}
                      style={{
                        left: `${toPct(startY)}%`,
                        width: `${Math.max(1.8, toPct(endY) - toPct(startY))}%`,
                        backgroundColor: member.color,
                      }}
                      className="absolute top-0.5 bottom-0.5 rounded-full opacity-90"
                    />
                  ))}
                </div>
                <span className="hidden sm:block w-[124px] shrink-0 text-right text-[10px] font-medium text-[#8E8E8E] tabular-nums truncate">
                  {member.roleHint}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. Era & All 9 Formats (Side-by-side on desktop, stacked on mobile, ZERO truncation!) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pb-6 border-b border-white/10">
        {/* 6 Broadcast Eras with FULL getEraCastMembers */}
        <div className="space-y-3">
          <div>
            <h3 className="text-[16px] font-black text-white">6개 방송 시대</h3>
            <p className="text-[12px] text-[#B3B3B3]">시대를 누르면 해당 시기 특집만 모아봅니다.</p>
          </div>
          <div className="divide-y divide-white/10 bg-[#181818] rounded-2xl border border-white/10 overflow-hidden">
            {eraBreakdown.map(({ era, count, playable, fullCast }) => {
              const widthPct = Math.max(5, Math.round((count / totalEpisodes) * 100));
              const band = ERA_BANDS.find((b) => b.eraId === era.era_id);
              return (
                <button
                  key={era.era_id}
                  type="button"
                  onClick={() => onFilterByEra(era.era_id)}
                  data-testid={`structure-era-bar-${era.era_id}`}
                  className="w-full px-4 py-3 text-left hover:bg-[#232323] transition-colors space-y-1.5"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] font-extrabold text-white">
                      {era.name_ko}
                    </span>
                    <span className="text-[12px] font-extrabold text-[#F5C518] tabular-nums shrink-0">
                      {count}화 <span className="font-semibold text-[#B3B3B3]">(재생 {playable})</span>
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#8E8E8E] leading-relaxed break-keep">
                    {era.start_date.slice(0, 7)} ~ {era.end_date.slice(0, 7)} ·{' '}
                    <span
                      data-testid={`structure-era-cast-${era.era_id}`}
                      className="font-semibold text-[#E5E5E5]"
                    >
                      {fullCast.join(' · ')}
                    </span>
                  </p>
                  <div className="w-full h-1.5 rounded-full bg-[#2E2E2E] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${widthPct}%`,
                        backgroundColor: band?.accent ?? '#E50914',
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* All 9 Core Formats */}
        <div className="space-y-3">
          <div>
            <h3 className="text-[16px] font-black text-white">9대 핵심 포맷</h3>
            <p className="text-[12px] text-[#B3B3B3]">장르·포맷을 누르면 해당 계보 특집으로 이동합니다.</p>
          </div>
          <div className="divide-y divide-white/10 bg-[#181818] rounded-2xl border border-white/10 overflow-hidden">
            {formatBreakdown.map((fmt) => {
              const widthPct = Math.max(6, Math.round((fmt.count / maxFormatCount) * 100));
              const accent = getDarkFormatColor(fmt.id).accent;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => onFilterByFormat(fmt.id)}
                  data-testid={`structure-format-bar-${fmt.id}`}
                  className="w-full px-4 py-2.5 text-left hover:bg-[#232323] transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <FormatIconBadge formatId={fmt.id} label={fmt.labelKo} size="sm" />
                    <span className="text-[12px] font-extrabold text-white tabular-nums shrink-0">
                      {fmt.count}화
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#2E2E2E] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${widthPct}%`, backgroundColor: accent }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. 2005–2018 Yearly Matrix (FULL Cast Roster, ALL Highlight Specials, Zero Truncation) */}
      <div data-testid="yearly-matrix-section" className="space-y-4">
        <div className="flex items-end justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#F5C518] shrink-0" />
              <h3 className="text-[18px] font-black text-white">
                2005–2018 연도별 연표
              </h3>
            </div>
            <p className="text-[12px] text-[#B3B3B3] mt-0.5">
              각 해의 전체 고정 멤버와 수록 현황, 대표 특집(1화 바로 진입)을 정리했습니다.
            </p>
          </div>
          <span className="text-[12px] font-extrabold px-2.5 py-1 rounded-full bg-[#E50914] text-white tabular-nums shrink-0">
            {yearSummaries.length}개년
          </span>
        </div>

        <div className="divide-y divide-white/10 bg-[#181818] rounded-2xl border border-white/10 overflow-hidden">
          {yearSummaries.map((ys) => {
            const watchStat = yearWatchMap.get(ys.year);
            const watchedCount = watchStat?.watchedCount ?? 0;
            const watchPct =
              ys.episode_count > 0 ? Math.round((watchedCount / ys.episode_count) * 100) : 0;
            const primaryEra = ys.era_ids[0] ? getEraById(ys.era_ids[0], dataset) : undefined;
            const highlightSpecials = ys.highlight_special_ids
              .map((id) => getSpecialById(id, dataset))
              .filter((sp): sp is Special => Boolean(sp));

            return (
              <div
                key={ys.year}
                data-testid={`year-matrix-row-${ys.year}`}
                className="p-4 flex flex-col md:flex-row md:items-start gap-3 md:gap-5 hover:bg-[#232323]/70 transition-colors"
              >
                {/* Left Column: Bold Year Pill */}
                <button
                  type="button"
                  onClick={() => onFilterByYear(ys.year)}
                  data-testid={`year-matrix-filter-${ys.year}`}
                  className="self-start min-h-[44px] px-3.5 py-2 rounded-xl bg-[#232323] border border-white/15 hover:border-[#F5C518] text-white flex md:flex-col items-center md:items-start justify-center gap-2 md:gap-0.5 shrink-0 md:w-[92px] transition-colors"
                >
                  <span className="text-[16px] font-black tabular-nums leading-none">
                    {ys.year}
                  </span>
                  <span className="text-[11px] font-bold text-[#F5C518] tabular-nums">
                    {ys.episode_count}화 보기
                  </span>
                </button>

                {/* Right Column: Era + FULL Cast + Availability Bar + ALL Highlight Specials */}
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="text-[11.5px] font-extrabold px-2 py-0.5 rounded bg-white/10 text-[#F5C518] shrink-0">
                        {primaryEra ? primaryEra.short_label : `${ys.year}년`}
                      </span>
                      {ys.key_cast.length > 0 && (
                        <span
                          data-testid={`year-cast-full-${ys.year}`}
                          className="text-[12px] font-semibold text-[#E5E5E5] leading-snug break-keep"
                        >
                          {ys.key_cast.join(' · ')}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-extrabold text-[#B3B3B3] tabular-nums shrink-0">
                      시청 <strong className="text-white">{watchedCount}/{ys.episode_count}</strong> ({watchPct}%)
                    </span>
                  </div>

                  {/* Clean Availability Proportion Bar */}
                  <div className="w-full h-2 rounded-full overflow-hidden flex bg-[#2E2E2E]">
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

                  {/* Flagship Specials (All Highlight Specials, Never Clipped) */}
                  {highlightSpecials.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {highlightSpecials.map((sp) => (
                        <button
                          key={sp.special_id}
                          type="button"
                          onClick={() => handleOpenSpecialPart1(sp)}
                          data-testid={`year-highlight-special-${ys.year}-${sp.special_id}`}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#232323] border border-white/10 hover:border-[#F5C518] text-[12px] font-bold text-white inline-flex items-center gap-1.5 max-w-full transition-colors"
                        >
                          <Play className="w-2.5 h-2.5 fill-[#F5C518] text-[#F5C518] shrink-0" />
                          <span className="truncate">{sp.title_ko}</span>
                          {sp.episode_count >= 2 && (
                            <span className="text-[10px] text-[#8E8E8E] tabular-nums shrink-0">
                              {sp.episode_count}화
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
