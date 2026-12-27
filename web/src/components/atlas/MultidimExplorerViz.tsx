import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../../types/archive';
import {
  buildExplorerData,
  type ExplorerDatum,
  type ExplorerYAxisMetric,
} from '../../lib/atlasVizData';
import { getEpisodesForSpecial, getPlaylistById } from '../../lib/dataLoader';
import { AvailabilityBadge } from '../../lib/formatters';
import { buildOrderedSpecialArc } from '../../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildSpecialLinkPlan } from '../../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from '../ThumbnailImage';

export interface MultidimExplorerVizProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

type ExplorerDatasetMode = 'specials' | 'episodes';

const FORMAT_PALETTE: Record<string, { labelKo: string; color: string }> = {
  chase: { labelKo: '추격전', color: '#E50914' },
  music_festival: { labelKo: '가요제', color: '#F5C518' },
  sitcom_skit: { labelKo: '상황극', color: '#FB923C' },
  long_project: { labelKo: '장기·스포츠', color: '#46D369' },
  travel_variety: { labelKo: '여행', color: '#2DD4BF' },
  talk_studio: { labelKo: '토크', color: '#60A5FA' },
  physical_challenge: { labelKo: '도전', color: '#A78BFA' },
  calendar_annual: { labelKo: '달력·감동', color: '#94A3B8' },
  documentary_empathy: { labelKo: '달력·감동', color: '#94A3B8' },
};

const FORMAT_FILTER_OPTIONS: ReadonlyArray<{ id: string; labelKo: string; color?: string }> = [
  { id: 'all', labelKo: '전체' },
  { id: 'chase', labelKo: '추격전', color: '#E50914' },
  { id: 'music_festival', labelKo: '가요제', color: '#F5C518' },
  { id: 'sitcom_skit', labelKo: '상황극', color: '#FB923C' },
  { id: 'long_project', labelKo: '장기·스포츠', color: '#46D369' },
  { id: 'travel_variety', labelKo: '여행', color: '#2DD4BF' },
  { id: 'talk_studio', labelKo: '토크', color: '#60A5FA' },
  { id: 'physical_challenge', labelKo: '도전', color: '#A78BFA' },
];

const SVG_W = 880;
const SVG_H = 380;
const PAD_L = 54;
const PAD_R = 24;
const PAD_T = 26;
const PAD_B = 38;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const YEAR_TICKS = [2005, 2008, 2010, 2012, 2014, 2016, 2018] as const;

function isPlayableRing(status: AvailabilityStatus): boolean {
  return status === 'full_available' || status === 'segmented_only';
}

function getFormatMeta(fmt: string): { labelKo: string; color: string } {
  return FORMAT_PALETTE[fmt] ?? { labelKo: '기타', color: '#94A3B8' };
}

function formatAxisMetricValue(datum: ExplorerDatum, metric: ExplorerYAxisMetric): number {
  if (metric === 'duration_min') return datum.durationMin;
  if (metric === 'episode_count') {
    return datum.kind === 'episode' ? Math.max(1, datum.partsCount) : datum.episodeCount;
  }
  return datum.intensityScore;
}

export function MultidimExplorerViz({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: MultidimExplorerVizProps) {
  const [mode, setMode] = useState<ExplorerDatasetMode>('specials');
  const [yMetric, setYMetric] = useState<ExplorerYAxisMetric>('duration_min');
  const [formatFilter, setFormatFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string>('sp-money-bag');

  const specialsData = useMemo(() => buildExplorerData(dataset, 'specials'), [dataset]);
  const episodesData = useMemo(() => buildExplorerData(dataset, 'episodes'), [dataset]);

  const episodesById = useMemo(
    () => new Map<string, Episode>(dataset.episodes.map((ep) => [ep.episode_id, ep])),
    [dataset.episodes]
  );
  const specialsById = useMemo(
    () => new Map<string, Special>(dataset.specials.map((sp) => [sp.special_id, sp])),
    [dataset.specials]
  );

  const rawItems = mode === 'specials' ? specialsData : episodesData;

  const filteredItems = useMemo(() => {
    if (formatFilter === 'all') return rawItems;
    return rawItems.filter((d) => d.primaryFormat === formatFilter);
  }, [formatFilter, rawItems]);

  useEffect(() => {
    if (filteredItems.some((d) => d.id === selectedId)) return;
    const preferred =
      filteredItems.find((d) => d.id === 'sp-money-bag') ??
      filteredItems.find((d) => d.specialId === 'sp-money-bag') ??
      filteredItems.find((d) => isPlayableRing(d.availabilityStatus)) ??
      filteredItems[0];
    if (preferred) {
      setSelectedId(preferred.id);
    }
  }, [filteredItems, selectedId]);

  const activeDatum = useMemo(() => {
    return (
      filteredItems.find((d) => d.id === selectedId) ??
      rawItems.find((d) => d.id === selectedId) ??
      filteredItems[0]
    );
  }, [filteredItems, rawItems, selectedId]);

  // Compute Y scale
  const yScale = useMemo(() => {
    const vals = rawItems.map((d) => formatAxisMetricValue(d, yMetric));
    const maxVal = Math.max(10, ...vals);

    if (yMetric === 'intensity_score') {
      const ticks = [20, 40, 60, 80, 100];
      return {
        toY: (v: number) => PAD_T + PLOT_H - ((Math.max(0, Math.min(100, v)) - 10) / 90) * PLOT_H,
        ticks: ticks.map((t) => ({ value: t, label: `${t}점` })),
      };
    }

    if (yMetric === 'episode_count') {
      const maxSqrt = Math.sqrt(maxVal);
      const minSqrt = 1;
      const span = Math.max(0.5, maxSqrt - minSqrt);
      const candidateTicks = [1, 2, 4, 8, 12, 20, 27].filter((t) => t <= maxVal + 1);
      if (candidateTicks.length === 0) candidateTicks.push(1);
      return {
        toY: (v: number) => {
          const s = Math.sqrt(Math.max(1, v));
          const norm = Math.max(0, Math.min(1, (s - minSqrt) / span));
          return PAD_T + PLOT_H - norm * PLOT_H;
        },
        ticks: candidateTicks.map((t) => ({
          value: t,
          label: mode === 'episodes' ? `${t}파트` : `${t}화`,
        })),
      };
    }

    // duration_min: non-linear sqrt Y-scaling so dense 40–180m specials separate cleanly
    const niceMax =
      mode === 'episodes'
        ? Math.max(120, Math.ceil(maxVal / 20) * 20)
        : Math.max(800, Math.ceil(maxVal / 100) * 100);
    const maxSqrt = Math.sqrt(niceMax);
    const baseTicks =
      mode === 'episodes'
        ? [15, 30, 60, 90, 120]
        : [60, 150, 300, 500, 800];
    const ticks = baseTicks.filter((t) => t <= niceMax);
    if (niceMax > 850) {
      ticks.push(niceMax);
    }
    return {
      toY: (v: number) => {
        const clamped = Math.max(0, Math.min(niceMax, v));
        const norm = Math.sqrt(clamped) / Math.max(1, maxSqrt);
        return PAD_T + PLOT_H - norm * PLOT_H;
      },
      ticks: ticks.map((t) => ({ value: t, label: `${t}분` })),
    };
  }, [mode, rawItems, yMetric]);

  const maxSizeSeed = useMemo(() => {
    return Math.max(
      1,
      ...rawItems.map((d) =>
        mode === 'specials' ? Math.max(1, d.partsCount || d.durationMin / 20) : Math.max(1, d.durationMin)
      )
    );
  }, [mode, rawItems]);

  const plottedBubbles = useMemo(() => {
    return filteredItems.map((d) => {
      const clampedXPct = Math.max(0.8, Math.min(99.2, d.xPct + d.jitterX));
      const x = PAD_L + (clampedXPct / 100) * PLOT_W;
      const baseY = yScale.toY(formatAxisMetricValue(d, yMetric));
      const y = Math.max(PAD_T + 8, Math.min(PAD_T + PLOT_H - 8, baseY + d.jitterY * 3.8));
      const sizeVal =
        mode === 'specials'
          ? Math.max(1, d.partsCount || d.durationMin / 20)
          : Math.max(1, d.durationMin);
      const minR = mode === 'specials' ? 4.4 : 3.4;
      const maxR = mode === 'specials' ? 15.5 : 8.8;
      const r = minR + Math.sqrt(sizeVal / maxSizeSeed) * (maxR - minR);
      return { datum: d, x, y, r: Math.round(r * 10) / 10 };
    });
  }, [filteredItems, maxSizeSeed, mode, yMetric, yScale]);

  const activeEpisode = activeDatum
    ? episodesById.get(activeDatum.entryEpisodeId)
    : undefined;
  const activeSpecial = activeDatum?.specialId
    ? specialsById.get(activeDatum.specialId)
    : undefined;

  const activeOrderedArc = useMemo(() => {
    if (!activeSpecial) return [];
    const spEps = getEpisodesForSpecial(activeSpecial.special_id, dataset);
    return buildOrderedSpecialArc(activeSpecial, spEps, dataset);
  }, [activeSpecial, dataset]);

  const isMultiSpecialPlay = Boolean(
    activeDatum?.kind === 'special' && activeSpecial && activeOrderedArc.length >= 2
  );

  const activePlayPlan = useMemo(() => {
    if (isMultiSpecialPlay && activeSpecial) {
      const isReverseOrder = Boolean(
        activeSpecial.playlist_id &&
          getPlaylistById(activeSpecial.playlist_id, dataset)?.is_reverse_order
      );
      return buildSpecialLinkPlan(activeSpecial, activeOrderedArc, { urlMode, isReverseOrder });
    }
    if (activeEpisode) {
      return buildEpisodeLinkPlan(activeEpisode, { urlMode });
    }
    return null;
  }, [activeEpisode, activeOrderedArc, activeSpecial, dataset, isMultiSpecialPlay, urlMode]);

  const activeThumb = useMemo(
    () => (activeEpisode ? getEpisodeThumbnailUrls(activeEpisode) : null),
    [activeEpisode]
  );

  // All same-year bubbles sorted chronologically so mobile users can step cleanly
  const sameYearAll = useMemo(() => {
    if (!activeDatum) return [];
    return filteredItems.filter((d) => d.year === activeDatum.year);
  }, [activeDatum, filteredItems]);

  const sameYearActiveIdx = useMemo(() => {
    if (!activeDatum) return -1;
    return sameYearAll.findIndex((d) => d.id === activeDatum.id);
  }, [activeDatum, sameYearAll]);

  const prevSameYearPeer =
    sameYearActiveIdx > 0 ? sameYearAll[sameYearActiveIdx - 1] : undefined;
  const nextSameYearPeer =
    sameYearActiveIdx >= 0 && sameYearActiveIdx < sameYearAll.length - 1
      ? sameYearAll[sameYearActiveIdx + 1]
      : undefined;

  const sameYearPeers = useMemo(() => {
    if (!activeDatum) return [];
    return sameYearAll.filter((d) => d.id !== activeDatum.id).slice(0, 5);
  }, [activeDatum, sameYearAll]);

  const activePlottedBubble = useMemo(() => {
    if (!activeDatum) return undefined;
    return plottedBubbles.find((b) => b.datum.id === activeDatum.id);
  }, [activeDatum, plottedBubbles]);

  const outlierCallouts = useMemo(() => {
    if (mode !== 'specials' || formatFilter !== 'all' || yMetric === 'intensity_score') {
      return [];
    }
    const specs: Array<{
      id: string;
      label: string;
      dx: number;
      dy: number;
      anchor: 'start' | 'middle' | 'end';
    }> = [
      { id: 'sp-s01-reckless-challenge', label: '무모한 도전 27화', dx: 18, dy: 16, anchor: 'start' },
      { id: 'sp-wrestling-wm7', label: 'WM7 레슬링 9화', dx: -18, dy: -16, anchor: 'end' },
      { id: 'sp-rowing-2011', label: '조정 특집 6화', dx: 18, dy: 16, anchor: 'start' },
    ];
    return specs
      .map((s) => {
        const match = plottedBubbles.find((b) => b.datum.id === s.id);
        if (!match) return null;
        return {
          ...s,
          x: match.x,
          y: match.y,
          r: match.r,
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [formatFilter, mode, plottedBubbles, yMetric]);

  const yAxisLabel =
    yMetric === 'duration_min'
      ? '실제 분량(분 · 제곱근 척도)'
      : yMetric === 'episode_count'
        ? mode === 'episodes'
          ? '원본 파트 수(제곱근 척도)'
          : '특집 화수(제곱근 척도)'
        : '몰입 강도 지수';

  const activeMetricTag = activeDatum
    ? yMetric === 'duration_min'
      ? `${Math.round(activeDatum.durationMin)}분`
      : yMetric === 'episode_count'
        ? activeDatum.kind === 'episode'
          ? `${Math.max(1, activeDatum.partsCount)}파트`
          : `${activeDatum.episodeCount}화`
        : `${activeDatum.intensityScore}점`
    : '';

  return (
    <div data-testid="atlas-4d-explorer" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[740px]">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080] tabular-nums">
            03 · ARCHIVE DISTRIBUTION · {filteredItems.length}
            {mode === 'specials' ? '편' : '화'}
          </p>
          <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
            방영 시점 · 실제 러닝타임 · 스케일 · 완편 여부를 한 평면에 펼친 아카이브 분포
          </h3>
          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
            원의 위치는 연도와 분량·강도를, 크기와 색상은 파트 수와 장르를, 실선·점선 테두리는 YouTube 완편 여부를 뜻합니다.
          </p>
        </div>

        {/* Dataset Mode Switch */}
        <div
          role="group"
          aria-label="탐색 단위 전환"
          className="inline-flex items-center self-start lg:self-auto border border-[rgba(245,242,235,0.16)] rounded-[3px] p-0.5 shrink-0"
        >
          <button
            type="button"
            aria-pressed={mode === 'specials'}
            onClick={() => setMode('specials')}
            className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              mode === 'specials'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            특집 {specialsData.length}편
          </button>
          <button
            type="button"
            aria-pressed={mode === 'episodes'}
            onClick={() => setMode('episodes')}
            className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
              mode === 'episodes'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            전 회차 {episodesData.length}화
          </button>
        </div>
      </div>

      {/* Controls Row: Vertical Axis Selector + Format Filter */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] font-bold text-[#808080] mr-1">세로축:</span>
          {(
            [
              { id: 'duration_min', label: '실제 분량(분)' },
              {
                id: 'episode_count',
                label: mode === 'episodes' ? '원본 파트 수' : '특집 화수',
              },
              { id: 'intensity_score', label: '몰입 강도' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={yMetric === opt.id}
              onClick={() => setYMetric(opt.id)}
              className={`px-2.5 py-1 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                yMetric === opt.id
                  ? 'bg-[#E50914] text-white'
                  : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {FORMAT_FILTER_OPTIONS.map((opt) => {
            const isSelected = formatFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setFormatFilter(opt.id)}
                className={`shrink-0 px-2.5 py-1 rounded-[3px] text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#F5F2EB] text-[#141414] font-bold'
                    : 'border border-[rgba(245,242,235,0.10)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                }`}
              >
                {opt.color && (
                  <span
                    aria-hidden="true"
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: opt.color }}
                  />
                )}
                <span>{opt.labelKo}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Axis & Encoding Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#808080] tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>
            <strong className="text-[#B3B3B3]">가로축:</strong> 방영 연도 (2005–2018)
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#B3B3B3]">세로축:</strong> {yAxisLabel}
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#B3B3B3]">원 크기:</strong>{' '}
            {mode === 'specials' ? '원본 파트 수' : '러닝타임'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-[1.5px] border-[#F5F2EB]" />
            <span>실선: 완편·재생 가능</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border border-dashed border-[#808080]" />
            <span>점선: 부분·미등록</span>
          </span>
        </div>
      </div>

      {/* Interactive SVG Bubble Scatter Plot (hairline canvas, no box-in-box) */}
      <div className="border-t border-b border-[rgba(245,242,235,0.10)] py-2.5">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          role="img"
          aria-label="4차원 아카이브 버블 차트"
          className="w-full h-auto select-none block"
        >
          {(() => {
            const tagCenterY = activePlottedBubble
              ? Math.max(PAD_T + 8, Math.min(PAD_T + PLOT_H - 8, activePlottedBubble.y))
              : null;
            const tagCenterX = activePlottedBubble
              ? Math.max(PAD_L + 32, Math.min(SVG_W - PAD_R - 32, activePlottedBubble.x))
              : null;

            return (
              <>
                {/* Y-Axis Gridlines */}
                {yScale.ticks.map((tick) => {
                  const y = yScale.toY(tick.value);
                  const overlapsYTag = tagCenterY !== null && Math.abs(y - tagCenterY) < 15;
                  return (
                    <g key={`y-${tick.value}`}>
                      <line
                        x1={PAD_L}
                        y1={y}
                        x2={SVG_W - PAD_R}
                        y2={y}
                        stroke="rgba(245,242,235,0.08)"
                        strokeWidth={1}
                      />
                      <text
                        x={PAD_L - 8}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="#808080"
                        fontSize={10}
                        opacity={overlapsYTag ? 0 : 1}
                        className="tabular-nums"
                      >
                        {tick.label}
                      </text>
                    </g>
                  );
                })}

                {/* X-Axis Year Ticks */}
                {YEAR_TICKS.map((yr) => {
                  const pct = ((yr - 2005) / 14) * 100;
                  const x = PAD_L + (pct / 100) * PLOT_W;
                  const overlapsXTag = tagCenterX !== null && Math.abs(x - tagCenterX) < 46;
                  return (
                    <g key={`x-${yr}`}>
                      <line
                        x1={x}
                        y1={PAD_T}
                        x2={x}
                        y2={PAD_T + PLOT_H}
                        stroke="rgba(245,242,235,0.06)"
                        strokeWidth={1}
                      />
                      <text
                        x={x}
                        y={SVG_H - 12}
                        textAnchor="middle"
                        fill={yr === 2012 ? '#F5C518' : '#808080'}
                        fontSize={10}
                        opacity={overlapsXTag ? 0 : 1}
                        className="tabular-nums"
                      >
                        {yr}
                      </text>
                    </g>
                  );
                })}
              </>
            );
          })()}

          {/* Plot Baseline */}
          <line
            x1={PAD_L}
            y1={PAD_T + PLOT_H}
            x2={SVG_W - PAD_R}
            y2={PAD_T + PLOT_H}
            stroke="rgba(245,242,235,0.18)"
            strokeWidth={1}
          />

          {/* Selected Bubble Crosshair Dashed Guidelines + Inline Axis Tags */}
          {activePlottedBubble && activeDatum && (
            <g className="pointer-events-none">
              <line
                x1={PAD_L}
                y1={activePlottedBubble.y}
                x2={activePlottedBubble.x}
                y2={activePlottedBubble.y}
                stroke="#F5F2EB"
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="3 2"
              />
              <line
                x1={activePlottedBubble.x}
                y1={activePlottedBubble.y}
                x2={activePlottedBubble.x}
                y2={PAD_T + PLOT_H}
                stroke="#F5F2EB"
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="3 2"
              />
              {/* Y-axis inline tag */}
              <rect
                x={2}
                y={Math.max(PAD_T, Math.min(PAD_T + PLOT_H - 16, activePlottedBubble.y - 8))}
                width={PAD_L - 6}
                height={16}
                rx={2}
                fill="#F5F2EB"
              />
              <text
                x={(PAD_L - 4) / 2}
                y={Math.max(PAD_T + 11, Math.min(PAD_T + PLOT_H - 5, activePlottedBubble.y + 3))}
                textAnchor="middle"
                fill="#141414"
                fontSize={9}
                fontWeight={800}
                className="tabular-nums"
              >
                {activeMetricTag}
              </text>
              {/* X-axis inline tag */}
              <rect
                x={Math.max(PAD_L, Math.min(SVG_W - PAD_R - 64, activePlottedBubble.x - 32))}
                y={PAD_T + PLOT_H + 4}
                width={64}
                height={16}
                rx={2}
                fill="#F5F2EB"
              />
              <text
                x={Math.max(PAD_L + 32, Math.min(SVG_W - PAD_R - 32, activePlottedBubble.x))}
                y={PAD_T + PLOT_H + 15}
                textAnchor="middle"
                fill="#141414"
                fontSize={9}
                fontWeight={800}
                className="tabular-nums"
              >
                {activeDatum.dateStr}
              </text>
            </g>
          )}

          {/* Bubbles (muted background vs crisp focal selection) */}
          {plottedBubbles.map(({ datum, x, y, r }) => {
            const isSelected = activeDatum?.id === datum.id;
            const fmtMeta = getFormatMeta(datum.primaryFormat);
            const playable = isPlayableRing(datum.availabilityStatus);

            return (
              <circle
                key={datum.id}
                data-testid={`atlas-4d-bubble-${datum.id}`}
                cx={x}
                cy={y}
                r={isSelected ? r + 2.5 : r}
                fill={fmtMeta.color}
                fillOpacity={isSelected ? 0.96 : 0.36}
                stroke={isSelected ? '#FFFFFF' : playable ? '#F5F2EB' : '#808080'}
                strokeOpacity={isSelected ? 1 : 0.45}
                strokeWidth={isSelected ? 2.4 : 1}
                strokeDasharray={!isSelected && !playable ? '2.5 2' : undefined}
                role="button"
                tabIndex={0}
                aria-label={`${datum.titleKo} (${datum.dateStr}, ${Math.round(datum.durationMin)}분)`}
                onMouseEnter={() => setSelectedId(datum.id)}
                onFocus={() => setSelectedId(datum.id)}
                onClick={() => setSelectedId(datum.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(datum.id);
                  }
                }}
                className="cursor-pointer focus:outline-none transition-opacity"
              />
            );
          })}

          {/* Direct Editorial Outlier Annotations */}
          {outlierCallouts.map((c) => {
            const labelX = Math.max(PAD_L + 10, Math.min(SVG_W - PAD_R - 10, c.x + c.dx));
            const labelY = Math.max(PAD_T + 12, Math.min(PAD_T + PLOT_H - 8, c.y + c.dy));
            return (
              <g key={`outlier-${c.id}`} className="pointer-events-none">
                <line
                  x1={c.x}
                  y1={c.y}
                  x2={labelX}
                  y2={c.dy < 0 ? labelY + 3 : labelY - 9}
                  stroke="rgba(245, 242, 235, 0.45)"
                  strokeWidth={1}
                />
                <text
                  x={labelX}
                  y={labelY}
                  textAnchor={c.anchor}
                  fill="#F5F2EB"
                  stroke="#141414"
                  strokeWidth={2.5}
                  paintOrder="stroke"
                  fontSize={10}
                  fontWeight={700}
                >
                  {c.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Pinned 4D Inspector Strip (hairline-only, no #181818 box) */}
      {activeDatum && activeEpisode && (
        <div className="border-b border-[rgba(245,242,235,0.10)] py-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
              {activeThumb && (
                <button
                  type="button"
                  onClick={() => onOpenDetail(activeEpisode)}
                  aria-label={`${activeDatum.titleKo} 상세 보기`}
                  className="w-full sm:w-44 shrink-0 block focus:outline-none cursor-pointer"
                >
                  <ThumbnailImage
                    key={activeEpisode.episode_id}
                    thumbnailUrl={activeThumb.thumbnailUrl}
                    hqThumbnailUrl={activeThumb.hqThumbnailUrl}
                    alt={activeDatum.titleKo}
                    badge={
                      activeDatum.kind === 'special'
                        ? `${activeDatum.episodeCount}화`
                        : `${activeEpisode.global_number}화`
                    }
                    placeholderTitle={activeDatum.titleKo}
                    placeholderSubtitle={activeDatum.dateStr}
                    formatId={activeDatum.primaryFormat}
                    eraId={activeEpisode.era_id}
                  />
                </button>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#B3B3B3] tabular-nums">
                  <span
                    className="inline-flex items-center gap-1 font-bold"
                    style={{ color: getFormatMeta(activeDatum.primaryFormat).color }}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2 h-2 rounded-full"
                      style={{
                        backgroundColor: getFormatMeta(activeDatum.primaryFormat).color,
                      }}
                    />
                    {getFormatMeta(activeDatum.primaryFormat).labelKo}
                  </span>
                  <span className="text-[#808080]">·</span>
                  <span>{activeDatum.dateStr}</span>
                  <span className="text-[#808080]">·</span>
                  <span className="text-[#F5F2EB] font-bold">
                    {Math.round(activeDatum.durationMin)}분
                  </span>
                  <span className="text-[#808080]">·</span>
                  <span>
                    {activeDatum.kind === 'special'
                      ? `${activeDatum.episodeCount}화 · 파트 ${activeDatum.partsCount}개`
                      : `통산 ${activeEpisode.global_number}화 · 파트 ${activeDatum.partsCount}개`}
                  </span>
                  <span className="text-[#808080]">·</span>
                  <span>몰입 {activeDatum.intensityScore}점</span>
                  <AvailabilityBadge status={activeDatum.availabilityStatus} />
                </div>

                <h4 className="text-[16px] sm:text-[18px] font-black text-[#F5F2EB] leading-snug break-keep">
                  {activeDatum.titleKo}
                </h4>

                {activeSpecial?.summary_ko ? (
                  <p className="text-[12px] text-[#B3B3B3] line-clamp-2 break-keep">
                    {activeSpecial.summary_ko}
                  </p>
                ) : (
                  activeEpisode.synopsis_ko && (
                    <p className="text-[12px] text-[#B3B3B3] line-clamp-2 break-keep">
                      {activeEpisode.synopsis_ko}
                    </p>
                  )
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenDetail(activeEpisode)}
                className="min-h-[36px] px-3.5 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Info className="w-3.5 h-3.5" />
                <span>상세 보기</span>
              </button>

              {activePlayPlan && activePlayPlan.isAvailable && activePlayPlan.primaryUrl ? (
                activePlayPlan.batches.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => onOpenQueueSheet(activePlayPlan, activeDatum.titleKo)}
                    className="min-h-[36px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isMultiSpecialPlay ? '1화부터 바로 재생' : '재생'}</span>
                  </button>
                ) : (
                  <a
                    href={activePlayPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{isMultiSpecialPlay ? '1화부터 바로 재생' : '재생'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )
              ) : (
                <span className="min-h-[36px] px-3.5 rounded-[4px] bg-[#222222] text-[#808080] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Tv className="w-3.5 h-3.5" />
                  <span>원본 미등록</span>
                </span>
              )}
            </div>
          </div>

          {sameYearAll.length > 1 && (
            <div className="pt-2.5 border-t border-[rgba(245,242,235,0.08)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[#808080] font-semibold mr-1 tabular-nums">
                  {activeDatum.year}년 같은 연도 ({sameYearActiveIdx + 1}/{sameYearAll.length}):
                </span>
                {sameYearPeers.map((peer) => (
                  <button
                    key={`peer-${peer.id}`}
                    type="button"
                    onClick={() => setSelectedId(peer.id)}
                    className="px-2 py-0.5 rounded-[3px] border border-[rgba(245,242,235,0.12)] hover:border-[rgba(245,242,235,0.35)] text-[#D2D2D2] hover:text-white transition-colors cursor-pointer truncate max-w-[180px]"
                  >
                    {peer.titleKo}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="같은 연도 탐색"
                className="inline-flex items-center border border-[rgba(245,242,235,0.16)] rounded-[3px] shrink-0"
              >
                <button
                  type="button"
                  disabled={!prevSameYearPeer}
                  onClick={() => prevSameYearPeer && setSelectedId(prevSameYearPeer.id)}
                  className="px-2 py-1 font-bold text-[#D2D2D2] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>이전 같은 연도</span>
                </button>
                <span
                  aria-hidden="true"
                  className="w-px h-3.5 bg-[rgba(245,242,235,0.14)]"
                />
                <button
                  type="button"
                  disabled={!nextSameYearPeer}
                  onClick={() => nextSameYearPeer && setSelectedId(nextSameYearPeer.id)}
                  className="px-2 py-1 font-bold text-[#D2D2D2] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                >
                  <span>다음 같은 연도</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default MultidimExplorerViz;
