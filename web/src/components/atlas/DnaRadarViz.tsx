import { useMemo, useState } from 'react';
import { ArrowUpRight, Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../../types/archive';
import {
  buildArchiveAverageDna,
  buildEraRadarSeries,
  buildSpecialRadarSeries,
  type RadarSeries,
} from '../../lib/atlasVizData';
import { getEpisodesForSpecial, getPlaylistById } from '../../lib/dataLoader';
import { AvailabilityBadge } from '../../lib/formatters';
import { buildOrderedSpecialArc } from '../../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildSpecialLinkPlan } from '../../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from '../ThumbnailImage';

export interface DnaRadarVizProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

type RadarMode = 'eras' | 'specials';

const DEFAULT_ERA_IDS = ['era-1-reckless', 'era-4-golden-6', 'era-6-late-finale'];
const DEFAULT_SPECIAL_IDS = [
  'sp-money-bag',
  'sp-freeway-festival-2013',
  'sp-infinite-company-2016',
];

const RADAR_W = 500;
const RADAR_H = 390;
const CX = 250;
const CY = 195;
const MAX_R = 104;
const RINGS = [25, 50, 75, 100] as const;

function polarPoint(angleRad: number, value: number): { x: number; y: number } {
  const r = (Math.max(0, Math.min(100, value)) / 100) * MAX_R;
  return {
    x: Math.round((CX + Math.cos(angleRad) * r) * 100) / 100,
    y: Math.round((CY + Math.sin(angleRad) * r) * 100) / 100,
  };
}

function polarVertexLabelPoint(angleRad: number, value: number): { x: number; y: number } {
  const r = (Math.max(0, Math.min(100, value)) / 100) * MAX_R;
  const labelR = r < 18 ? r + 10 : r - 12;
  return {
    x: Math.round((CX + Math.cos(angleRad) * labelR) * 100) / 100,
    y: Math.round((CY + Math.sin(angleRad) * labelR) * 100) / 100,
  };
}

function getLabelPlacement(idx: number, angleRad: number): {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  dy: number;
} {
  const r = MAX_R + 18;
  const x = Math.round((CX + Math.cos(angleRad) * r) * 100) / 100;
  const y = Math.round((CY + Math.sin(angleRad) * r) * 100) / 100;
  if (idx === 0) return { x, y: y - 5, anchor: 'middle', dy: 0 };
  if (idx === 3) return { x, y: y + 11, anchor: 'middle', dy: 0 };
  if (idx === 1 || idx === 2) return { x: x + 6, y: y + 3, anchor: 'start', dy: 0 };
  return { x: x - 6, y: y + 3, anchor: 'end', dy: 0 };
}

export function DnaRadarViz({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: DnaRadarVizProps) {
  const [mode, setMode] = useState<RadarMode>('eras');
  const [selectedEraIds, setSelectedEraIds] = useState<string[]>(DEFAULT_ERA_IDS);
  const [focusedEraId, setFocusedEraId] = useState<string>('era-4-golden-6');
  const [selectedSpecialIds, setSelectedSpecialIds] = useState<string[]>(DEFAULT_SPECIAL_IDS);
  const [focusedSpecialId, setFocusedSpecialId] = useState<string>('sp-money-bag');

  const eraSeries = useMemo(() => buildEraRadarSeries(dataset), [dataset]);
  const specialSeries = useMemo(() => buildSpecialRadarSeries(dataset), [dataset]);
  const archiveAvgByAxis = useMemo(() => {
    const avg = buildArchiveAverageDna(dataset);
    return new Map<string, number>(avg.map((ax) => [ax.key, ax.value]));
  }, [dataset]);

  const episodesById = useMemo(
    () => new Map<string, Episode>(dataset.episodes.map((ep) => [ep.episode_id, ep])),
    [dataset.episodes]
  );
  const specialsById = useMemo(
    () => new Map<string, Special>(dataset.specials.map((sp) => [sp.special_id, sp])),
    [dataset.specials]
  );

  const allSeries = mode === 'eras' ? eraSeries : specialSeries;
  const activeIds = mode === 'eras' ? selectedEraIds : selectedSpecialIds;
  const focusedId = mode === 'eras' ? focusedEraId : focusedSpecialId;

  const activeSeriesList = useMemo(() => {
    const valid = allSeries.filter((s) => activeIds.includes(s.id));
    return valid.length > 0 ? valid : allSeries.slice(0, 1);
  }, [activeIds, allSeries]);

  const focusedSeries: RadarSeries | undefined = useMemo(() => {
    return (
      activeSeriesList.find((s) => s.id === focusedId) ??
      allSeries.find((s) => s.id === focusedId) ??
      activeSeriesList[0]
    );
  }, [activeSeriesList, allSeries, focusedId]);

  const toggleSeries = (seriesId: string) => {
    const setIds = mode === 'eras' ? setSelectedEraIds : setSelectedSpecialIds;
    const setFocus = mode === 'eras' ? setFocusedEraId : setFocusedSpecialId;
    const isSelected = activeIds.includes(seriesId);

    if (isSelected) {
      if (focusedSeries?.id === seriesId && activeIds.length > 1) {
        const nextList = activeIds.filter((id) => id !== seriesId);
        setIds(nextList);
        setFocus(nextList[nextList.length - 1]);
      } else {
        setFocus(seriesId);
      }
      return;
    }

    if (activeIds.length >= 3) {
      const candidateReplace = activeIds.find((id) => id !== focusedSeries?.id) ?? activeIds[0];
      const nextList = [...activeIds.filter((id) => id !== candidateReplace), seriesId];
      setIds(nextList);
    } else {
      setIds([...activeIds, seriesId]);
    }
    setFocus(seriesId);
  };

  const repEpisode = focusedSeries
    ? episodesById.get(focusedSeries.representativeEpisodeId)
    : undefined;
  const focusedSpecial = focusedSeries?.specialId
    ? specialsById.get(focusedSeries.specialId)
    : undefined;

  const orderedArc = useMemo(() => {
    if (!focusedSpecial) return [];
    const spEps = getEpisodesForSpecial(focusedSpecial.special_id, dataset);
    return buildOrderedSpecialArc(focusedSpecial, spEps, dataset);
  }, [dataset, focusedSpecial]);

  const isMultiSpecial = Boolean(focusedSpecial && orderedArc.length >= 2);

  const playPlan = useMemo(() => {
    if (isMultiSpecial && focusedSpecial) {
      const isReverseOrder = Boolean(
        focusedSpecial.playlist_id &&
          getPlaylistById(focusedSpecial.playlist_id, dataset)?.is_reverse_order
      );
      return buildSpecialLinkPlan(focusedSpecial, orderedArc, { urlMode, isReverseOrder });
    }
    if (repEpisode) {
      return buildEpisodeLinkPlan(repEpisode, { urlMode });
    }
    return null;
  }, [dataset, focusedSpecial, isMultiSpecial, orderedArc, repEpisode, urlMode]);

  const repThumb = useMemo(
    () => (repEpisode ? getEpisodeThumbnailUrls(repEpisode) : null),
    [repEpisode]
  );

  const axesMeta = focusedSeries?.axes ?? allSeries[0]?.axes ?? [];
  const axisAngles = axesMeta.map((_, idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / 6);

  // Order polygons so focused series draws on top
  const orderedActiveSeries = useMemo(() => {
    if (!focusedSeries) return activeSeriesList;
    return [
      ...activeSeriesList.filter((s) => s.id !== focusedSeries.id),
      focusedSeries,
    ];
  }, [activeSeriesList, focusedSeries]);

  return (
    <div data-testid="atlas-dna-radar" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[740px]">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080]">
            02 · CONTENT DNA RADAR · 6 AXES
          </p>
          <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
            스튜디오 몸개그 1기에서 추격·가요제·오피스로 확장된 6축 콘텐츠 DNA
          </h3>
          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
            최대 3개의 시대 또는 대표 12편 특집을 겹쳐 성격을 비교하고, 전체 평균 대비 편차를 바로 읽습니다.
          </p>
        </div>

        <div
          role="group"
          aria-label="레이더 비교 대상 전환"
          className="inline-flex items-center self-start md:self-auto border border-[rgba(245,242,235,0.16)] rounded-[3px] p-0.5 shrink-0"
        >
          <button
            type="button"
            data-testid="atlas-radar-mode-eras"
            aria-pressed={mode === 'eras'}
            onClick={() => setMode('eras')}
            className={`px-3.5 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'eras'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            6개 시대 비교
          </button>
          <button
            type="button"
            data-testid="atlas-radar-mode-specials"
            aria-pressed={mode === 'specials'}
            onClick={() => setMode('specials')}
            className={`px-3.5 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
              mode === 'specials'
                ? 'bg-[#F5F2EB] text-[#141414]'
                : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
            }`}
          >
            대표 특집 DNA
          </button>
        </div>
      </div>

      {/* Multi-Select Overlay Pills (max 3 active) */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold text-[#808080] mr-1 tabular-nums">
          중첩 비교 ({activeSeriesList.length}/3):
        </span>
        {allSeries.map((s) => {
          const isSelected = activeSeriesList.some((a) => a.id === s.id);
          const isFocused = focusedSeries?.id === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => toggleSeries(s.id)}
              className={`px-2.5 py-1 rounded-[3px] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                isFocused
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : isSelected
                    ? 'text-[#F5F2EB] border border-[rgba(245,242,235,0.22)] border-b-2'
                    : 'text-[#808080] border border-[rgba(245,242,235,0.08)] hover:text-[#F5F2EB] hover:border-[rgba(245,242,235,0.22)]'
              }`}
              style={
                isSelected && !isFocused
                  ? { borderBottomColor: s.color }
                  : undefined
              }
            >
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: s.color }}
              />
              <span>{s.labelKo}</span>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Stage: Polar Radar SVG + Hairline Editorial Readout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center border-t border-b border-[rgba(245,242,235,0.10)] py-4">
        {/* SVG 6-Axis Polar Radar */}
        <div className="lg:col-span-6 py-1 px-1">
          <svg
            viewBox={`0 0 ${RADAR_W} ${RADAR_H}`}
            role="img"
            aria-label="무한도전 6축 콘텐츠 DNA 레이더 차트"
            className="w-full h-auto max-h-[380px] mx-auto select-none block"
          >
            {/* Thin Dashed Concentric Hexagonal Rings */}
            {RINGS.map((ringVal) => {
              const pts = axisAngles.map((ang) => polarPoint(ang, ringVal));
              const d =
                pts
                  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
                  .join(' ') + ' Z';
              return (
                <path
                  key={`ring-${ringVal}`}
                  d={d}
                  fill="none"
                  stroke={
                    ringVal === 100
                      ? 'rgba(245,242,235,0.22)'
                      : 'rgba(245,242,235,0.12)'
                  }
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
              );
            })}

            {/* Radial Spokes */}
            {axisAngles.map((ang, idx) => {
              const end = polarPoint(ang, 100);
              return (
                <line
                  key={`spoke-${idx}`}
                  x1={CX}
                  y1={CY}
                  x2={end.x}
                  y2={end.y}
                  stroke="rgba(245,242,235,0.10)"
                  strokeWidth={1}
                />
              );
            })}

            {/* Ring Tick Values along vertical top axis (hidden if colliding with focused top vertex label) */}
            {RINGS.map((ringVal) => {
              const pt = polarPoint(-Math.PI / 2, ringVal);
              const topVertexPos =
                focusedSeries && focusedSeries.axes[0]
                  ? polarVertexLabelPoint(axisAngles[0], focusedSeries.axes[0].value)
                  : null;
              const collidesWithTopLabel =
                topVertexPos !== null && Math.abs(pt.y - topVertexPos.y) < 14;
              return (
                <text
                  key={`tick-${ringVal}`}
                  x={pt.x + 5}
                  y={pt.y + 3}
                  fill="#808080"
                  fontSize={9}
                  opacity={collidesWithTopLabel ? 0 : 1}
                  className="tabular-nums pointer-events-none"
                >
                  {ringVal}
                </text>
              );
            })}

            {/* Layered Polygons (Focused filled 0.22 + inward vertex value labels, comparisons thin outline 0.04) */}
            {orderedActiveSeries.map((series) => {
              const isFocused = series.id === focusedSeries?.id;
              const pts = series.axes.map((ax, i) => polarPoint(axisAngles[i], ax.value));
              const pathD =
                pts
                  .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`)
                  .join(' ') + ' Z';

              return (
                <g
                  key={`poly-${series.id}`}
                  onClick={() =>
                    mode === 'eras'
                      ? setFocusedEraId(series.id)
                      : setFocusedSpecialId(series.id)
                  }
                  className="cursor-pointer"
                >
                  <path
                    d={pathD}
                    fill={series.color}
                    fillOpacity={isFocused ? 0.22 : 0.04}
                    stroke={series.color}
                    strokeWidth={isFocused ? 2.2 : 1.5}
                    strokeOpacity={isFocused ? 1 : 0.65}
                    strokeLinejoin="round"
                  />
                  {pts.map((p, i) => (
                    <circle
                      key={`dot-${series.id}-${i}`}
                      cx={p.x}
                      cy={p.y}
                      r={isFocused ? 3.5 : 2.2}
                      fill={series.color}
                      stroke="#141414"
                      strokeWidth={1}
                    />
                  ))}
                  {isFocused &&
                    series.axes.map((ax, i) => {
                      const labelPos = polarVertexLabelPoint(axisAngles[i], ax.value);
                      return (
                        <text
                          key={`vlabel-${series.id}-${ax.key}`}
                          x={labelPos.x}
                          y={labelPos.y + 3}
                          textAnchor="middle"
                          fill="#F5F2EB"
                          stroke="#141414"
                          strokeWidth={3}
                          paintOrder="stroke"
                          fontSize={10}
                          fontWeight={800}
                          className="tabular-nums pointer-events-none"
                        >
                          {ax.value}
                        </text>
                      );
                    })}
                </g>
              );
            })}

            {/* Axis Labels */}
            {axesMeta.map((ax, idx) => {
              const pos = getLabelPlacement(idx, axisAngles[idx]);
              return (
                <text
                  key={`label-${ax.key}`}
                  x={pos.x}
                  y={pos.y}
                  textAnchor={pos.anchor}
                  fill="#E5E2DA"
                  fontSize={11.5}
                  fontWeight={700}
                  className="pointer-events-none"
                >
                  {ax.labelKo}
                </text>
              );
            })}
          </svg>
        </div>

        {/* Adjacent Hairline Editorial Readout Panel */}
        {focusedSeries && (
          <div className="lg:col-span-6 space-y-4 lg:border-l border-[rgba(245,242,235,0.10)] lg:pl-6">
            {/* Active Overlay Selector Tabs */}
            {activeSeriesList.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[rgba(245,242,235,0.08)]">
                {activeSeriesList.map((s) => {
                  const isFoc = s.id === focusedSeries.id;
                  return (
                    <button
                      key={`legend-${s.id}`}
                      type="button"
                      onClick={() =>
                        mode === 'eras'
                          ? setFocusedEraId(s.id)
                          : setFocusedSpecialId(s.id)
                      }
                      className={`inline-flex items-center gap-1.5 text-[11.5px] px-2 py-0.5 rounded-[3px] transition-colors cursor-pointer ${
                        isFoc
                          ? 'bg-[#262626] text-[#F5F2EB] font-extrabold'
                          : 'text-[#808080] hover:text-[#D2D2D2]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      <span>{s.labelKo}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Selected Series Header + Representative 16:9 Frame */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
              {repEpisode && repThumb && (
                <button
                  type="button"
                  onClick={() => onOpenDetail(repEpisode)}
                  aria-label={`${focusedSeries.labelKo} 대표 회차 상세`}
                  className="w-full sm:w-44 shrink-0 block focus:outline-none cursor-pointer"
                >
                  <ThumbnailImage
                    key={repEpisode.episode_id}
                    thumbnailUrl={repThumb.thumbnailUrl}
                    hqThumbnailUrl={repThumb.hqThumbnailUrl}
                    alt={focusedSeries.labelKo}
                    badge={isMultiSpecial ? `${orderedArc.length}화` : `${repEpisode.global_number}화`}
                    placeholderTitle={focusedSeries.labelKo}
                    placeholderSubtitle={focusedSeries.subtitleKo}
                    formatId={repEpisode.ontology.format[0]}
                    eraId={repEpisode.era_id}
                  />
                </button>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: focusedSeries.color }}
                  />
                  <h4 className="text-[16px] sm:text-[18px] font-black text-[#F5F2EB] break-keep">
                    {focusedSeries.labelKo}
                  </h4>
                  <AvailabilityBadge status={focusedSeries.availabilityStatus} />
                </div>
                <p className="text-[12px] text-[#B3B3B3] tabular-nums">
                  {focusedSeries.subtitleKo}
                </p>
                {repEpisode && (
                  <p className="text-[11.5px] text-[#808080] truncate">
                    대표 진입 회차: 통산 {repEpisode.global_number}화 · {repEpisode.title_ko}
                  </p>
                )}
              </div>
            </div>

            {/* 6-Axis Score + Delta vs Archive Average + Thin Baseline Tick */}
            <div className="divide-y divide-[rgba(245,242,235,0.06)] border-t border-b border-[rgba(245,242,235,0.10)]">
              <div className="flex items-center justify-between py-1.5 text-[10.5px] text-[#808080] tabular-nums">
                <span>6축 지표</span>
                <span>점수 · 전체 평균 대비(세로선 = 616화 평균)</span>
              </div>
              {focusedSeries.axes.map((ax) => {
                const avgVal = archiveAvgByAxis.get(ax.key) ?? 0;
                const delta = ax.value - avgVal;
                const deltaStr = delta > 0 ? `+${delta}` : `${delta}`;
                const deltaColor =
                  delta >= 8
                    ? 'text-[#46D369]'
                    : delta <= -8
                      ? 'text-[#E50914]'
                      : 'text-[#B3B3B3]';

                return (
                  <div key={`bar-${ax.key}`} className="py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="font-semibold text-[#D2D2D2]">{ax.labelKo}</span>
                      <span className="inline-flex items-center gap-2 tabular-nums">
                        <span className="text-[10.5px] text-[#808080]">({ax.rawLabel})</span>
                        <strong className="text-[#F5F2EB] font-extrabold">{ax.value}</strong>
                        <span className={`font-extrabold text-[11px] min-w-[30px] text-right ${deltaColor}`}>
                          {deltaStr}
                        </span>
                      </span>
                    </div>
                    <div className="relative h-2.5 flex items-center">
                      <div className="w-full h-px bg-[rgba(245,242,235,0.16)]" />
                      {/* Archive average baseline tick */}
                      <span
                        aria-hidden="true"
                        title={`아카이브 평균 ${avgVal}점`}
                        className="absolute top-0 bottom-0 w-px bg-[#808080]"
                        style={{ left: `${avgVal}%` }}
                      />
                      {/* Delta span between average and focused value */}
                      <span
                        aria-hidden="true"
                        className="absolute h-[3px] rounded-full opacity-75"
                        style={{
                          left: `${Math.min(avgVal, ax.value)}%`,
                          width: `${Math.abs(ax.value - avgVal)}%`,
                          backgroundColor: focusedSeries.color,
                        }}
                      />
                      {/* Focused value marker dot */}
                      <span
                        aria-hidden="true"
                        className="absolute w-2 h-2 rounded-full -translate-x-1/2 border border-[#141414]"
                        style={{
                          left: `${ax.value}%`,
                          backgroundColor: focusedSeries.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Watch-Centric CTAs */}
            {repEpisode && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenDetail(repEpisode)}
                  className="min-h-[36px] px-3.5 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>상세 보기</span>
                </button>

                {playPlan && playPlan.isAvailable && playPlan.primaryUrl ? (
                  playPlan.batches.length > 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenQueueSheet(
                          playPlan,
                          focusedSpecial?.title_ko ?? repEpisode.title_ko
                        )
                      }
                      className="min-h-[36px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{isMultiSpecial ? '1화부터 바로 재생' : '재생'}</span>
                    </button>
                  ) : (
                    <a
                      href={playPlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>{isMultiSpecial ? '1화부터 바로 재생' : '재생'}</span>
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
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default DnaRadarViz;
