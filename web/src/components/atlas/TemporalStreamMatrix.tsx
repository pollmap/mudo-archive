import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  Special,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../../types/archive';
import { buildBroadcastMatrix } from '../../lib/atlasData';
import { buildYearlyStreamData, type YearlyStreamPoint } from '../../lib/atlasVizData';
import { AvailabilityBadge } from '../../lib/formatters';
import { buildEpisodeLinkPlan } from '../../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from '../ThumbnailImage';

export interface TemporalStreamMatrixProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
  onSelectYearFilter: (year: number) => void;
}

type StreamViewMode = 'genre' | 'coverage';
type MatrixColorMode = 'format' | 'status';

interface StreamFormatLayer {
  id: string;
  labelKo: string;
  color: string;
  matchKeys: readonly string[];
}

const STREAM_LAYERS: readonly StreamFormatLayer[] = [
  { id: 'talk_studio', labelKo: '토크', color: '#60A5FA', matchKeys: ['talk_studio'] },
  { id: 'sitcom_skit', labelKo: '상황극', color: '#FB923C', matchKeys: ['sitcom_skit'] },
  { id: 'long_project', labelKo: '장기·스포츠', color: '#46D369', matchKeys: ['long_project'] },
  { id: 'travel_variety', labelKo: '여행', color: '#2DD4BF', matchKeys: ['travel_variety'] },
  { id: 'chase', labelKo: '추격전', color: '#E50914', matchKeys: ['chase'] },
  { id: 'music_festival', labelKo: '가요제', color: '#F5C518', matchKeys: ['music_festival'] },
  {
    id: 'physical_calendar',
    labelKo: '도전·역사',
    color: '#A78BFA',
    matchKeys: ['physical_challenge', 'calendar_annual', 'documentary_empathy'],
  },
];

const FORMAT_ATLAS_PALETTE: Record<string, { labelKo: string; color: string }> = {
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

const FORMAT_LEGEND_ITEMS: ReadonlyArray<{ id: string; labelKo: string; color: string }> = [
  { id: 'chase', labelKo: '추격전', color: '#E50914' },
  { id: 'music_festival', labelKo: '가요제', color: '#F5C518' },
  { id: 'sitcom_skit', labelKo: '상황극', color: '#FB923C' },
  { id: 'long_project', labelKo: '장기·스포츠', color: '#46D369' },
  { id: 'travel_variety', labelKo: '여행', color: '#2DD4BF' },
  { id: 'talk_studio', labelKo: '토크', color: '#60A5FA' },
  { id: 'physical_challenge', labelKo: '도전', color: '#A78BFA' },
  { id: 'calendar_annual', labelKo: '달력·감동', color: '#94A3B8' },
];

const STATUS_ATLAS_PALETTE: Record<
  AvailabilityStatus,
  { labelKo: string; color: string; border?: string }
> = {
  full_available: { labelKo: '원본 완편', color: '#46D369' },
  segmented_only: { labelKo: '분할 재생목록', color: '#60A5FA' },
  partial_available: { labelKo: '부분 업로드', color: '#F5C518' },
  unavailable_on_youtube: {
    labelKo: '미업로드',
    color: '#333333',
    border: 'rgba(245, 242, 235, 0.22)',
  },
};

const YEAR_ANNOTATIONS: Record<number, { label: string; accent: string }> = {
  2011: { label: '53화 최다', accent: '#F5F2EB' },
  2012: { label: '파업 28화', accent: '#F5C518' },
  2016: { label: '53화 최다', accent: '#F5F2EB' },
  2018: { label: '종영 12화', accent: '#B3B3B3' },
};

const SVG_W = 880;
const SVG_H = 282;
const PAD_L = 38;
const PAD_R = 24;
const PAD_T = 56;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function getFormatCellMeta(formatId: string | undefined): { labelKo: string; color: string } {
  if (formatId && FORMAT_ATLAS_PALETTE[formatId]) {
    return FORMAT_ATLAS_PALETTE[formatId];
  }
  return { labelKo: '기타', color: '#64748B' };
}

function findDefaultInspectedEpisode(
  dataset: ArchiveDataset,
  specialsById: Map<string, Special>
): Episode | null {
  const moneyBag = specialsById.get('sp-money-bag');
  if (moneyBag) {
    const entryId = moneyBag.entry_episode_id ?? moneyBag.episode_ids[0];
    const match = dataset.episodes.find((ep) => ep.episode_id === entryId);
    if (match) return match;
  }
  const firstFull = dataset.episodes.find(
    (ep) => ep.youtube.availability_status === 'full_available'
  );
  return firstFull ?? dataset.episodes[0] ?? null;
}

interface Pt {
  x: number;
  y: number;
}

// Monotone horizontal cubic Bezier spline so stacked curves stay bounded and never overshoot
function buildSmoothCurveSegments(pts: Pt[]): string[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) return [`M${pts[0].x} ${pts[0].y}`];
  const n = pts.length;
  const dx: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const d = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dx.push(d);
    slopes.push((pts[i + 1].y - pts[i].y) / d);
  }
  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i += 1) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  const segs: string[] = [`M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const step = dx[i] / 3;
    const c1x = pts[i].x + step;
    const c1y = pts[i].y + tangents[i] * step;
    const c2x = pts[i + 1].x - step;
    const c2y = pts[i + 1].y - tangents[i + 1] * step;
    segs.push(
      `C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`
    );
  }
  return segs;
}

function buildSmoothAreaPath(topPts: Pt[], bottomPts: Pt[]): string {
  if (topPts.length === 0 || bottomPts.length === 0) return '';
  const topCmds = buildSmoothCurveSegments(topPts);
  const revBottom = [...bottomPts].reverse();
  const bottomCmds = buildSmoothCurveSegments(revBottom);
  const bottomTail = bottomCmds.slice(1).join(' ');
  return `${topCmds.join(' ')} L${revBottom[0].x.toFixed(1)} ${revBottom[0].y.toFixed(1)} ${bottomTail} Z`;
}

function getLayerCount(pt: YearlyStreamPoint, layer: StreamFormatLayer): number {
  let sum = 0;
  for (const key of layer.matchKeys) {
    sum += pt.formatCounts[key] ?? 0;
  }
  return sum;
}

export function TemporalStreamMatrix({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
  onSelectYearFilter,
}: TemporalStreamMatrixProps) {
  const [streamMode, setStreamMode] = useState<StreamViewMode>('genre');
  const [matrixMode, setMatrixMode] = useState<MatrixColorMode>('format');
  const [focusedYear, setFocusedYear] = useState<number>(2011);
  const [focusedLayerId, setFocusedLayerId] = useState<string | null>(null);

  const specialsById = useMemo(() => {
    const map = new Map<string, Special>();
    for (const sp of dataset.specials) {
      map.set(sp.special_id, sp);
    }
    return map;
  }, [dataset.specials]);

  const orderedEpisodes = useMemo(
    () => [...dataset.episodes].sort((a, b) => a.global_number - b.global_number),
    [dataset.episodes]
  );

  const episodesById = useMemo(() => {
    const map = new Map<string, Episode>();
    for (const ep of dataset.episodes) {
      map.set(ep.episode_id, ep);
    }
    return map;
  }, [dataset.episodes]);

  const streamData = useMemo(() => buildYearlyStreamData(dataset), [dataset]);
  const matrixYears = useMemo(() => buildBroadcastMatrix(dataset), [dataset]);

  const totalMatrixEpisodes = useMemo(
    () => matrixYears.reduce((sum, y) => sum + y.count, 0),
    [matrixYears]
  );

  const defaultInspectedEp = useMemo(
    () => findDefaultInspectedEpisode(dataset, specialsById),
    [dataset, specialsById]
  );

  const [selectedEpisodeId, setSelectedEpisodeId] = useState<string | null>(
    () => defaultInspectedEp?.episode_id ?? null
  );
  const [hoveredEpisodeId, setHoveredEpisodeId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedEpisodeId && episodesById.has(selectedEpisodeId)) return;
    setSelectedEpisodeId(defaultInspectedEp?.episode_id ?? null);
  }, [defaultInspectedEp, episodesById, selectedEpisodeId]);

  const activeEpisode = useMemo(() => {
    if (hoveredEpisodeId) {
      const hovered = episodesById.get(hoveredEpisodeId);
      if (hovered) return hovered;
    }
    if (selectedEpisodeId) {
      const selected = episodesById.get(selectedEpisodeId);
      if (selected) return selected;
    }
    return defaultInspectedEp;
  }, [defaultInspectedEp, episodesById, hoveredEpisodeId, selectedEpisodeId]);

  const activeEpisodeIndex = useMemo(() => {
    if (!activeEpisode) return -1;
    return orderedEpisodes.findIndex((ep) => ep.episode_id === activeEpisode.episode_id);
  }, [activeEpisode, orderedEpisodes]);

  const prevEpisode =
    activeEpisodeIndex > 0 ? orderedEpisodes[activeEpisodeIndex - 1] : undefined;
  const nextEpisode =
    activeEpisodeIndex >= 0 && activeEpisodeIndex < orderedEpisodes.length - 1
      ? orderedEpisodes[activeEpisodeIndex + 1]
      : undefined;

  const stepToEpisode = (target: Episode | undefined) => {
    if (!target) return;
    setHoveredEpisodeId(null);
    setSelectedEpisodeId(target.episode_id);
    const yr = Number(target.air_date.slice(0, 4));
    if (Number.isFinite(yr)) {
      setFocusedYear(yr);
    }
  };

  const activeEpisodeSpecial = activeEpisode?.special_id
    ? specialsById.get(activeEpisode.special_id)
    : undefined;

  const activeEpisodePlan = useMemo(
    () => (activeEpisode ? buildEpisodeLinkPlan(activeEpisode, { urlMode }) : null),
    [activeEpisode, urlMode]
  );

  const activeEpThumb = useMemo(
    () => (activeEpisode ? getEpisodeThumbnailUrls(activeEpisode) : null),
    [activeEpisode]
  );

  // Streamgraph geometry
  const maxYearTotal = useMemo(
    () => Math.max(55, ...streamData.map((d) => d.totalEpisodes)),
    [streamData]
  );
  const yMax = Math.ceil(maxYearTotal / 10) * 10;

  const xForIdx = (idx: number) =>
    PAD_L + (idx / Math.max(1, streamData.length - 1)) * PLOT_W;
  const yForVal = (val: number) => PAD_T + PLOT_H - (val / yMax) * PLOT_H;

  const stackedPaths = useMemo(() => {
    const running = new Array(streamData.length).fill(0);
    return STREAM_LAYERS.map((layer) => {
      const bottomPts: Pt[] = [];
      const topPts: Pt[] = [];
      streamData.forEach((pt, idx) => {
        const val = getLayerCount(pt, layer);
        const y0 = running[idx];
        const y1 = y0 + val;
        running[idx] = y1;
        const x = xForIdx(idx);
        bottomPts.push({ x, y: yForVal(y0) });
        topPts.push({ x, y: yForVal(y1) });
      });
      return {
        layer,
        areaPath: buildSmoothAreaPath(topPts, bottomPts),
        topPts,
      };
    });
  }, [streamData, yMax]);

  const coveragePaths = useMemo(() => {
    const baselinePts: Pt[] = streamData.map((_, idx) => ({
      x: xForIdx(idx),
      y: yForVal(0),
    }));
    const totalPts: Pt[] = streamData.map((pt, idx) => ({
      x: xForIdx(idx),
      y: yForVal(pt.totalEpisodes),
    }));
    const playablePts: Pt[] = streamData.map((pt, idx) => ({
      x: xForIdx(idx),
      y: yForVal(pt.playableEpisodes),
    }));
    return {
      totalLine: buildSmoothCurveSegments(totalPts).join(' '),
      totalArea: buildSmoothAreaPath(totalPts, baselinePts),
      playableLine: buildSmoothCurveSegments(playablePts).join(' '),
      playableArea: buildSmoothAreaPath(playablePts, baselinePts),
      totalPts,
      playablePts,
    };
  }, [streamData, yMax]);

  const focusedStreamPoint = useMemo(
    () => streamData.find((p) => p.year === focusedYear) ?? streamData[0],
    [focusedYear, streamData]
  );

  const focusedYearSummary = useMemo(() => {
    const yearData = matrixYears.find((y) => y.year === focusedYear);
    const eps = yearData?.episodes ?? [];
    const repEp =
      eps.find(
        (e) =>
          e.youtube.availability_status === 'full_available' && Boolean(e.thumbnail_url)
      ) ??
      eps.find((e) => e.youtube.availability_status !== 'unavailable_on_youtube') ??
      eps[0];

    const layerBreakdown = focusedStreamPoint
      ? STREAM_LAYERS.map((layer) => ({
          id: layer.id,
          labelKo: layer.labelKo,
          color: layer.color,
          count: getLayerCount(focusedStreamPoint, layer),
        }))
          .filter((item) => item.count > 0)
          .sort((a, b) => b.count - a.count)
      : [];

    return { repEp, layerBreakdown };
  }, [focusedStreamPoint, focusedYear, matrixYears]);

  const focusedLayerMeta = useMemo(
    () => (focusedLayerId ? STREAM_LAYERS.find((l) => l.id === focusedLayerId) : undefined),
    [focusedLayerId]
  );

  const focusedLayerYearStat = useMemo(() => {
    if (!focusedLayerMeta || !focusedStreamPoint) return null;
    const count = getLayerCount(focusedStreamPoint, focusedLayerMeta);
    const pct = Math.round((count / Math.max(1, focusedStreamPoint.totalEpisodes)) * 100);
    return {
      labelKo: focusedLayerMeta.labelKo,
      color: focusedLayerMeta.color,
      count,
      pct,
    };
  }, [focusedLayerMeta, focusedStreamPoint]);

  const focusedRepPlan = useMemo(
    () =>
      focusedYearSummary.repEp
        ? buildEpisodeLinkPlan(focusedYearSummary.repEp, { urlMode })
        : null,
    [focusedYearSummary.repEp, urlMode]
  );

  const focusedRepThumb = useMemo(
    () =>
      focusedYearSummary.repEp
        ? getEpisodeThumbnailUrls(focusedYearSummary.repEp)
        : null,
    [focusedYearSummary.repEp]
  );

  const callouts = useMemo(() => {
    const targets: Array<{
      year: number;
      label: string;
      color: string;
      labelY: number;
      anchor: 'start' | 'middle' | 'end';
      dx?: number;
    }> = [
      { year: 2011, label: '2011 53화 정점', color: '#F5F2EB', labelY: 16, anchor: 'end', dx: -4 },
      { year: 2012, label: '2012 파업 28화', color: '#F5C518', labelY: 32, anchor: 'start', dx: 4 },
      { year: 2016, label: '2016 53화 정점', color: '#F5F2EB', labelY: 16, anchor: 'middle' },
      { year: 2018, label: '2018 종영 12화', color: '#B3B3B3', labelY: 32, anchor: 'end' },
    ];
    return targets
      .map((t) => {
        const idx = streamData.findIndex((p) => p.year === t.year);
        if (idx < 0) return null;
        const pt = streamData[idx];
        return {
          ...t,
          idx,
          x: xForIdx(idx),
          y: yForVal(pt.totalEpisodes),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [streamData, yMax]);

  const focusedIdx = Math.max(
    0,
    streamData.findIndex((p) => p.year === focusedYear)
  );
  const focusedX = xForIdx(focusedIdx);

  return (
    <div className="space-y-10">
      {/* Top: 13-Year Smooth Streamgraph / Trajectory */}
      <div data-testid="atlas-streamgraph" className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-[740px]">
            <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080] tabular-nums">
              01 · TEMPORAL STREAM · 2005–2018
            </p>
            <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
              2011·2016년 53화의 최다 방영과 2012년 파업 28화의 계곡을 관통한 13년의 궤적
            </h3>
            <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
              장르 범례를 눌러 특정 포맷의 비중만 분리하거나 연도를 선택해 아래 616화 편성 매트릭스와 함께 살펴보세요.
            </p>
          </div>

          <div
            role="group"
            aria-label="시계열 그래프 보기 방식"
            className="inline-flex items-center self-start md:self-auto border border-[rgba(245,242,235,0.16)] rounded-[3px] p-0.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={streamMode === 'genre'}
              onClick={() => setStreamMode('genre')}
              className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                streamMode === 'genre'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              장르 흐름
            </button>
            <button
              type="button"
              aria-pressed={streamMode === 'coverage'}
              onClick={() => setStreamMode('coverage')}
              className={`px-3 py-1.5 rounded-[2px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                streamMode === 'coverage'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              방영·완편 추이
            </button>
          </div>
        </div>

        {/* Interactive Stream Legend */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#B3B3B3]">
          {streamMode === 'genre' ? (
            <>
              {STREAM_LAYERS.map((layer) => {
                const isActive = focusedLayerId === layer.id;
                const isDimmed = Boolean(focusedLayerId && !isActive);
                return (
                  <button
                    key={layer.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() =>
                      setFocusedLayerId((prev) => (prev === layer.id ? null : layer.id))
                    }
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-[3px] transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#F5F2EB] text-[#141414] font-extrabold'
                        : isDimmed
                          ? 'opacity-45 hover:opacity-85 text-[#B3B3B3]'
                          : 'hover:bg-[rgba(245,242,235,0.06)] text-[#D2D2D2]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-2.5 h-2.5 rounded-[1.5px] shrink-0"
                      style={{ backgroundColor: layer.color }}
                    />
                    <span>{layer.labelKo}</span>
                  </button>
                );
              })}
              {focusedLayerId && (
                <button
                  type="button"
                  onClick={() => setFocusedLayerId(null)}
                  className="px-2 py-1 text-[10.5px] font-bold text-[#808080] hover:text-[#F5F2EB] cursor-pointer whitespace-nowrap"
                >
                  전체 해제
                </button>
              )}
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className="w-3 h-0.5 bg-[#F5F2EB]" />
                <span>연간 총 방영 회차</span>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span aria-hidden="true" className="w-2.5 h-2.5 rounded-[1.5px] bg-[#46D369]" />
                <span>YouTube 원본 완편·재생 가능 회차</span>
              </span>
            </>
          )}
        </div>

        {/* Smooth SVG Chart (borderless canvas with 1px hairlines) */}
        <div className="border-t border-b border-[rgba(245,242,235,0.10)] py-2.5">
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            role="img"
            aria-label="2005년부터 2018년까지 무한도전 연도별 방영 및 장르 흐름"
            className="w-full h-auto select-none block"
          >
            {/* Horizontal grid lines */}
            {[20, 40, 60].map((val) => {
              if (val > yMax) return null;
              const y = yForVal(val);
              return (
                <g key={`ygrid-${val}`}>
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
                    className="tabular-nums"
                  >
                    {val}화
                  </text>
                </g>
              );
            })}

            {/* Baseline */}
            <line
              x1={PAD_L}
              y1={PAD_T + PLOT_H}
              x2={SVG_W - PAD_R}
              y2={PAD_T + PLOT_H}
              stroke="rgba(245,242,235,0.18)"
              strokeWidth={1}
            />

            {/* Curves */}
            {streamMode === 'genre' ? (
              <g>
                {stackedPaths.map(({ layer, areaPath }) => {
                  const isFocused = focusedLayerId === layer.id;
                  const fillOpacity = focusedLayerId ? (isFocused ? 0.92 : 0.18) : 0.78;
                  return (
                    <path
                      key={layer.id}
                      d={areaPath}
                      fill={layer.color}
                      fillOpacity={fillOpacity}
                      stroke={isFocused ? 'rgba(245,242,235,0.65)' : '#141414'}
                      strokeWidth={isFocused ? 1.1 : 0.8}
                      onClick={() =>
                        setFocusedLayerId((prev) => (prev === layer.id ? null : layer.id))
                      }
                      className="cursor-pointer transition-opacity"
                    />
                  );
                })}
              </g>
            ) : (
              <g>
                <path d={coveragePaths.totalArea} fill="#F5F2EB" fillOpacity={0.08} />
                <path d={coveragePaths.playableArea} fill="#46D369" fillOpacity={0.24} />
                <path
                  d={coveragePaths.totalLine}
                  fill="none"
                  stroke="#F5F2EB"
                  strokeWidth={2}
                />
                <path
                  d={coveragePaths.playableLine}
                  fill="none"
                  stroke="#46D369"
                  strokeWidth={2}
                />
              </g>
            )}

            {/* 2-Tier Editorial Callouts with leader lines so 2011 and 2012 never collide */}
            {callouts.map((c) => {
              const labelX = Math.max(
                PAD_L + 10,
                Math.min(SVG_W - PAD_R, c.x + (c.dx ?? 0))
              );
              const labelY = c.labelY;
              return (
                <g key={`callout-${c.year}`} className="pointer-events-none">
                  <line
                    x1={c.x}
                    y1={c.y}
                    x2={c.x}
                    y2={labelY + 5}
                    stroke={c.color}
                    strokeOpacity={0.55}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={c.x}
                    cy={c.y}
                    r={3.2}
                    fill={c.color}
                    stroke="#141414"
                    strokeWidth={1}
                  />
                  <text
                    x={labelX}
                    y={labelY}
                    textAnchor={c.anchor}
                    fill={c.color}
                    fontSize={10.5}
                    fontWeight={700}
                    className="tabular-nums"
                  >
                    {c.label}
                  </text>
                </g>
              );
            })}

            {/* Active Year Crosshair */}
            <line
              x1={focusedX}
              y1={PAD_T - 4}
              x2={focusedX}
              y2={PAD_T + PLOT_H}
              stroke="#F5F2EB"
              strokeWidth={1.2}
              strokeDasharray="3 2"
              strokeOpacity={0.7}
              className="pointer-events-none"
            />

            {/* X-axis Year Labels & Interactive Columns */}
            {streamData.map((pt, idx) => {
              const x = xForIdx(idx);
              const stepW = PLOT_W / Math.max(1, streamData.length - 1);
              const isFocused = pt.year === focusedYear;
              const shortYr = `'${String(pt.year).slice(2)}`;
              const showLabel = idx % 2 === 0 || pt.year === 2012 || pt.year === 2018 || isFocused;

              return (
                <g key={`stream-col-${pt.year}`}>
                  {showLabel && (
                    <text
                      x={x}
                      y={SVG_H - 10}
                      textAnchor="middle"
                      fill={isFocused ? '#F5F2EB' : pt.year === 2012 ? '#F5C518' : '#808080'}
                      fontSize={isFocused ? 11 : 10}
                      fontWeight={isFocused ? 800 : 500}
                      className="tabular-nums pointer-events-none"
                    >
                      {shortYr}
                    </text>
                  )}
                  <circle
                    cx={x}
                    cy={yForVal(pt.totalEpisodes)}
                    r={isFocused ? 4.5 : 2.5}
                    fill={isFocused ? '#E50914' : '#F5F2EB'}
                    stroke="#141414"
                    strokeWidth={1}
                    className="pointer-events-none"
                  />
                  <rect
                    x={x - stepW / 2}
                    y={PAD_T - 8}
                    width={stepW}
                    height={PLOT_H + 34}
                    fill="transparent"
                    role="button"
                    tabIndex={0}
                    aria-label={`${pt.year}년 방영 ${pt.totalEpisodes}화 (완편·재생 가능 ${pt.playableEpisodes}화)`}
                    onMouseEnter={() => setFocusedYear(pt.year)}
                    onFocus={() => setFocusedYear(pt.year)}
                    onClick={() => setFocusedYear(pt.year)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setFocusedYear(pt.year);
                      }
                    }}
                    className="cursor-pointer focus:outline-none"
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Pinned Year Summary Readout */}
        {focusedStreamPoint && (
          <div className="border-b border-[rgba(245,242,235,0.10)] py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 min-w-0">
              {focusedYearSummary.repEp && focusedRepThumb && (
                <button
                  type="button"
                  onClick={() => onOpenDetail(focusedYearSummary.repEp!)}
                  aria-label={`${focusedYear}년 대표 화 ${focusedYearSummary.repEp.title_ko} 상세`}
                  className="w-full sm:w-36 shrink-0 block focus:outline-none cursor-pointer"
                >
                  <ThumbnailImage
                    key={focusedYearSummary.repEp.episode_id}
                    thumbnailUrl={focusedRepThumb.thumbnailUrl}
                    hqThumbnailUrl={focusedRepThumb.hqThumbnailUrl}
                    alt={focusedYearSummary.repEp.title_ko}
                    badge={`${focusedYear}`}
                    placeholderTitle={focusedYearSummary.repEp.title_ko}
                    formatId={focusedYearSummary.repEp.ontology.format[0]}
                    eraId={focusedYearSummary.repEp.era_id}
                  />
                </button>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] tabular-nums">
                  <span className="text-[15px] font-black text-[#F5F2EB]">
                    {focusedStreamPoint.year}년
                  </span>
                  <span className="text-[#B3B3B3] font-bold">
                    총 {focusedStreamPoint.totalEpisodes}화
                  </span>
                  <span className="text-[#46D369] font-semibold">
                    재생 가능 {focusedStreamPoint.playableEpisodes}화 (
                    {Math.round(
                      (focusedStreamPoint.playableEpisodes /
                        Math.max(1, focusedStreamPoint.totalEpisodes)) *
                        100
                    )}
                    %)
                  </span>
                  {focusedLayerYearStat && streamMode === 'genre' && (
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border border-[rgba(245,242,235,0.14)] text-[#F5F2EB] font-bold text-[11px]"
                    >
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full"
                        style={{ backgroundColor: focusedLayerYearStat.color }}
                      />
                      <span>
                        {focusedLayerYearStat.labelKo} {focusedLayerYearStat.count}화 ({focusedLayerYearStat.pct}%)
                      </span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
                  {focusedYearSummary.layerBreakdown.slice(0, 5).map((item) => {
                    const isDimmed = Boolean(focusedLayerId && focusedLayerId !== item.id);
                    return (
                      <span
                        key={item.id}
                        className={`inline-flex items-center gap-1 whitespace-nowrap transition-opacity ${
                          isDimmed ? 'opacity-40' : ''
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>
                          {item.labelKo} {item.count}
                        </span>
                      </span>
                    );
                  })}
                </div>

                {focusedYearSummary.repEp && (
                  <p className="text-[12px] text-[#808080] truncate">
                    대표 회차: 통산 {focusedYearSummary.repEp.global_number}화 ·{' '}
                    <span className="text-[#D2D2D2] font-semibold">
                      {focusedYearSummary.repEp.title_ko}
                    </span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {focusedYearSummary.repEp && (
                <button
                  type="button"
                  onClick={() => onOpenDetail(focusedYearSummary.repEp!)}
                  className="min-h-[34px] px-3 rounded-[3px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>대표 화 상세</span>
                </button>
              )}

              {focusedYearSummary.repEp &&
                focusedRepPlan &&
                focusedRepPlan.isAvailable &&
                focusedRepPlan.primaryUrl &&
                (focusedRepPlan.batches.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQueueSheet(focusedRepPlan, focusedYearSummary.repEp!.title_ko)
                    }
                    className="min-h-[34px] px-3.5 rounded-[3px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>재생</span>
                  </button>
                ) : (
                  <a
                    href={focusedRepPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-3.5 rounded-[3px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>재생</span>
                  </a>
                ))}

              <button
                type="button"
                onClick={() => onSelectYearFilter(focusedStreamPoint.year)}
                className="min-h-[34px] px-3 rounded-[3px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
              >
                <span>{focusedStreamPoint.year}년 전체 보기</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom: Refined 616-Episode Broadcast Matrix */}
      <div data-testid="atlas-broadcast-matrix" className="scroll-mt-20 md:scroll-mt-32 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-[16px] sm:text-[18px] font-extrabold text-[#F5F2EB] tracking-tight tabular-nums">
              {totalMatrixEpisodes}화 전체 편성 매트릭스
            </h4>
            <p className="text-[12px] text-[#808080] break-keep">
              작은 사각형 하나가 한 회차입니다. 칸을 누르면 아래 탐색 바에서 바로 확인·재생하고, 연도를 누르면 해당 연도 회차 목록으로 이동합니다.
            </p>
          </div>

          <div
            role="group"
            aria-label="매트릭스 색상 기준"
            className="inline-flex items-center self-start sm:self-auto rounded-[3px] border border-[rgba(245,242,235,0.16)] p-0.5 shrink-0"
          >
            <button
              type="button"
              data-testid="atlas-matrix-mode-format"
              aria-pressed={matrixMode === 'format'}
              onClick={() => setMatrixMode('format')}
              className={`px-3 py-1.5 rounded-[3px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                matrixMode === 'format'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              장르 · 포맷
            </button>
            <button
              type="button"
              data-testid="atlas-matrix-mode-status"
              aria-pressed={matrixMode === 'status'}
              onClick={() => setMatrixMode('status')}
              className={`px-3 py-1.5 rounded-[3px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                matrixMode === 'status'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              원본 상태
            </button>
          </div>
        </div>

        {/* Restrained Editorial Legend */}
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-[#B3B3B3]">
          {matrixMode === 'format'
            ? FORMAT_LEGEND_ITEMS.map((item) => (
                <span key={item.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-[1.5px] shrink-0"
                    style={{ backgroundColor: item.color }}
                  />
                  <span>{item.labelKo}</span>
                </span>
              ))
            : (
                Object.entries(STATUS_ATLAS_PALETTE) as Array<
                  [AvailabilityStatus, { labelKo: string; color: string; border?: string }]
                >
              ).map(([statusKey, meta]) => (
                <span key={statusKey} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    aria-hidden="true"
                    className="w-2.5 h-2.5 rounded-[1.5px] shrink-0"
                    style={{
                      backgroundColor: meta.color,
                      boxShadow: meta.border ? `inset 0 0 0 1px ${meta.border}` : undefined,
                    }}
                  />
                  <span>{meta.labelKo}</span>
                </span>
              ))}
        </div>

        {/* Pinned Episode Inspector Bar (with 16:9 ThumbnailImage, hairline-only framing & touch steppers) */}
        <div
          data-testid="atlas-episode-inspector"
          className="scroll-mt-20 md:scroll-mt-32 border-t border-b border-[rgba(245,242,235,0.12)] py-4"
        >
          {activeEpisode ? (
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3.5 min-w-0">
                {activeEpThumb && (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(activeEpisode)}
                    aria-label={`${activeEpisode.title_ko} 상세 정보`}
                    className="w-full sm:w-40 shrink-0 block focus:outline-none cursor-pointer"
                  >
                    <ThumbnailImage
                      key={activeEpisode.episode_id}
                      thumbnailUrl={activeEpThumb.thumbnailUrl}
                      hqThumbnailUrl={activeEpThumb.hqThumbnailUrl}
                      alt={activeEpisode.title_ko}
                      badge={`${activeEpisode.global_number}화`}
                      placeholderTitle={activeEpisode.title_ko}
                      placeholderSubtitle={activeEpisode.air_date}
                      formatId={activeEpisode.ontology.format[0]}
                      eraId={activeEpisode.era_id}
                    />
                  </button>
                )}

                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
                    <span className="font-bold text-[#F5F2EB]">
                      통산 {activeEpisode.global_number}화
                    </span>
                    <span aria-hidden="true" className="text-[#808080]">
                      ·
                    </span>
                    <span>{activeEpisode.air_date}</span>
                    <span aria-hidden="true" className="text-[#808080]">
                      ·
                    </span>
                    <span>
                      {activeEpisode.youtube.parts.length > 0
                        ? `원본 파트 ${activeEpisode.youtube.parts.length}개`
                        : '미등록'}
                    </span>
                    {activeEpisodeSpecial && (
                      <>
                        <span aria-hidden="true" className="text-[#808080]">
                          ·
                        </span>
                        <span className="font-semibold text-[#F5C518]">
                          [{activeEpisodeSpecial.title_ko}]
                        </span>
                      </>
                    )}
                    <AvailabilityBadge status={activeEpisode.youtube.availability_status} />
                  </div>

                  <p className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#F5F2EB] leading-snug break-keep">
                    {activeEpisode.title_ko}
                  </p>

                  {activeEpisode.synopsis_ko && (
                    <p className="text-[12px] text-[#B3B3B3] leading-snug line-clamp-2 break-keep">
                      {activeEpisode.synopsis_ko}
                    </p>
                  )}

                  {activeEpisode.cast_members.length > 0 && (
                    <p className="text-[11px] text-[#808080] leading-snug break-keep">
                      출연: {activeEpisode.cast_members.join(', ')}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="인접 회차 이동"
                  className="inline-flex items-center border border-[rgba(245,242,235,0.16)] rounded-[3px]"
                >
                  <button
                    type="button"
                    disabled={!prevEpisode}
                    onClick={() => stepToEpisode(prevEpisode)}
                    className="min-h-[34px] px-2.5 text-[11.5px] font-bold text-[#D2D2D2] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>이전 화</span>
                  </button>
                  <span
                    aria-hidden="true"
                    className="w-px h-4 bg-[rgba(245,242,235,0.14)]"
                  />
                  <button
                    type="button"
                    disabled={!nextEpisode}
                    onClick={() => stepToEpisode(nextEpisode)}
                    className="min-h-[34px] px-2.5 text-[11.5px] font-bold text-[#D2D2D2] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>다음 화</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="atlas-inspector-detail-btn"
                  onClick={() => onOpenDetail(activeEpisode)}
                  className="min-h-[36px] px-3 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>상세 보기</span>
                </button>

                {activeEpisodePlan && activeEpisodePlan.isAvailable && activeEpisodePlan.primaryUrl ? (
                  activeEpisodePlan.batches.length > 1 ? (
                    <button
                      type="button"
                      data-testid="atlas-inspector-play-btn"
                      onClick={() => onOpenQueueSheet(activeEpisodePlan, activeEpisode.title_ko)}
                      className="min-h-[36px] px-3.5 rounded-[4px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>재생</span>
                    </button>
                  ) : (
                    <a
                      href={activeEpisodePlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="atlas-inspector-play-btn"
                      className="min-h-[36px] px-3.5 rounded-[4px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>재생</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  )
                ) : (
                  <span className="min-h-[36px] px-3 rounded-[4px] bg-[#222222] text-[#808080] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Tv className="w-3.5 h-3.5" />
                    <span>미등록</span>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[12px] text-[#808080]">회차 칸을 선택해 상세 정보를 확인하세요.</p>
          )}
        </div>

        {/* 14-Year Matrix: Row-per-Year on Mobile (<640px), 14 Chronological Columns on Desktop (>=640px) */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[repeat(14,minmax(0,1fr))] sm:gap-1.5 sm:items-end pt-1">
          {matrixYears.map((yearCol) => {
            const annotation = YEAR_ANNOTATIONS[yearCol.year];
            const isHighlightedYear = yearCol.year === focusedYear;

            return (
              <div
                key={yearCol.year}
                className={`flex flex-row items-start gap-2 sm:flex-col sm:items-stretch sm:gap-1.5 pb-2 border-b border-[rgba(245,242,235,0.06)] last:border-b-0 last:pb-0 sm:pb-1 sm:px-0.5 sm:border-b-0 transition-colors ${
                  isHighlightedYear ? 'bg-[rgba(245,242,235,0.05)] rounded-[2px]' : ''
                }`}
              >
                {/* Desktop Direct Editorial Annotation above column */}
                {annotation && (
                  <div className="hidden sm:flex sm:order-1 flex-col items-center text-center pb-0.5">
                    <span
                      className="text-[9.5px] font-bold leading-tight break-keep"
                      style={{ color: annotation.accent }}
                    >
                      {annotation.label}
                    </span>
                    <span
                      aria-hidden="true"
                      className="w-px h-2 mt-0.5 bg-[rgba(245,242,235,0.28)]"
                    />
                  </div>
                )}

                {/* Episode Cells */}
                <div
                  onMouseLeave={() => setHoveredEpisodeId(null)}
                  className="order-2 flex-1 min-w-0 flex flex-wrap sm:flex-wrap-reverse sm:content-start gap-[2px]"
                >
                  {yearCol.episodes.map((ep) => {
                    const isInspected = activeEpisode?.episode_id === ep.episode_id;
                    const fmtMeta = getFormatCellMeta(ep.ontology.format[0]);
                    const statusMeta = STATUS_ATLAS_PALETTE[ep.youtube.availability_status];
                    const cellColor = matrixMode === 'format' ? fmtMeta.color : statusMeta.color;
                    const needsSubtleBorder =
                      matrixMode === 'status' &&
                      ep.youtube.availability_status === 'unavailable_on_youtube';
                    const isLayerDimmed = Boolean(
                      streamMode === 'genre' &&
                        matrixMode === 'format' &&
                        focusedLayerMeta &&
                        !focusedLayerMeta.matchKeys.includes(ep.ontology.format[0] ?? 'talk_studio')
                    );

                    return (
                      <button
                        key={ep.episode_id}
                        type="button"
                        data-testid={`atlas-cell-${ep.episode_id}`}
                        aria-label={`통산 ${ep.global_number}화 ${ep.title_ko} (${ep.air_date})`}
                        title={`통산 ${ep.global_number}화 · ${ep.title_ko} (${ep.air_date})`}
                        onMouseEnter={() => {
                          setHoveredEpisodeId(ep.episode_id);
                          setFocusedYear(yearCol.year);
                        }}
                        onFocus={() => setSelectedEpisodeId(ep.episode_id)}
                        onClick={() => {
                          setHoveredEpisodeId(null);
                          setSelectedEpisodeId(ep.episode_id);
                          setFocusedYear(yearCol.year);
                        }}
                        className={`w-[9px] h-[9px] sm:w-[10px] sm:h-[10px] rounded-[1.5px] shrink-0 transition-all focus:outline-none cursor-pointer ${
                          isInspected
                            ? 'ring-2 ring-[#F5F2EB] ring-offset-1 ring-offset-[#141414] scale-110 z-10'
                            : isLayerDimmed
                              ? 'opacity-20 hover:opacity-80'
                              : 'hover:scale-125'
                        }`}
                        style={{
                          backgroundColor: cellColor,
                          boxShadow: needsSubtleBorder
                            ? 'inset 0 0 0 1px rgba(245, 242, 235, 0.22)'
                            : undefined,
                        }}
                      />
                    );
                  })}
                </div>

                {/* Year Header Button */}
                <button
                  type="button"
                  data-testid={`atlas-year-header-${yearCol.year}`}
                  onClick={() => onSelectYearFilter(yearCol.year)}
                  title={`${yearCol.year}년 전체 회차 보기 (${yearCol.count}화)`}
                  className="order-1 sm:order-3 w-[64px] sm:w-full shrink-0 text-left sm:text-center sm:pt-1.5 sm:border-t sm:border-[rgba(245,242,235,0.14)] group cursor-pointer focus:outline-none"
                >
                  <div className="flex sm:flex-col items-baseline sm:items-center gap-1 sm:gap-0">
                    <span
                      className={`text-[11.5px] sm:text-[11px] font-extrabold tabular-nums transition-colors ${
                        isHighlightedYear
                          ? 'text-[#E50914]'
                          : 'text-[#F5F2EB] group-hover:text-[#E50914]'
                      }`}
                    >
                      {yearCol.year}
                    </span>
                    <span className="text-[10px] text-[#808080] group-hover:text-[#D2D2D2] tabular-nums transition-colors">
                      {yearCol.count}화
                    </span>
                  </div>
                  {annotation && (
                    <span
                      className="block sm:hidden text-[9.5px] font-semibold leading-tight mt-0.5"
                      style={{ color: annotation.accent }}
                    >
                      {annotation.label}
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default TemporalStreamMatrix;
