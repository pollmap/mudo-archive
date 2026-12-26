import { useCallback, useMemo, useState } from 'react';
import {
  CalendarRange,
  CheckCircle2,
  Clock,
  ExternalLink,
  Filter,
  Layers,
  Play,
  RotateCcw,
  Users,
  ZoomIn,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  Special,
  WatchState,
  YouTubeUrlMode,
} from '../types/archive';
import {
  getEntryEpisodeForSpecial,
  getEpisodesForSpecial,
  getEraById,
} from '../lib/dataLoader';
import {
  EARLY_GUEST_MEMBERS,
  ERA_BANDS,
  MEMBER_TENURES,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TIMELINE_YEARS,
  dateToDecimalYear,
  getDarkFormatColor,
  type MemberTenure,
} from '../lib/mudoTimeline';
import { getSpecialCastMembers } from '../lib/seriesEntry';
import { getEpisodeWatchStatus } from '../lib/watchStore';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { AvailabilityBadge } from './EpisodeCard';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

export interface XAxisArchiveTimelineProps {
  dataset: ArchiveDataset;
  watchState: WatchState;
  urlMode: YouTubeUrlMode;
  onOpenEpisode: (episode: Episode) => void;
  onFilterByEra?: (eraId: string) => void;
  onFilterByFormat?: (formatId: string) => void;
  onFilterByYear?: (year: number) => void;
  onFilterByMember?: (memberId: string) => void;
}

const CORE_FORMAT_IDS = [
  'chase',
  'music_festival',
  'sitcom_skit',
  'long_project',
  'travel_variety',
  'talk_studio',
  'physical_challenge',
  'calendar_annual',
  'documentary_empathy',
] as const;

type AvailabilityQuickFilter = 'all' | 'playable' | 'unwatched';

const ALL_TIMELINE_MEMBERS: Array<MemberTenure & { isEarlyGuest?: boolean }> = [
  ...MEMBER_TENURES,
  ...EARLY_GUEST_MEMBERS.map((m) => ({ ...m, isEarlyGuest: true })),
];

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function getSpecialWatchAggregate(
  special: Special,
  dataset: ArchiveDataset,
  watchState: WatchState
): 'watched' | 'in_progress' | 'unwatched' {
  const eps = getEpisodesForSpecial(special.special_id, dataset);
  if (eps.length === 0) return 'unwatched';
  let watchedCount = 0;
  let inProgressCount = 0;
  for (const ep of eps) {
    const st = getEpisodeWatchStatus(watchState, ep.episode_id);
    if (st === 'watched') watchedCount += 1;
    else if (st === 'in_progress') inProgressCount += 1;
  }
  if (watchedCount === eps.length) return 'watched';
  if (watchedCount > 0 || inProgressCount > 0) return 'in_progress';
  return 'unwatched';
}

export default function XAxisArchiveTimeline({
  dataset,
  watchState,
  urlMode,
  onOpenEpisode,
  onFilterByEra,
  onFilterByFormat,
  onFilterByYear,
  onFilterByMember,
}: XAxisArchiveTimelineProps) {
  const [zoomEraId, setZoomEraId] = useState<string>('all');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedFormatId, setSelectedFormatId] = useState<string | null>(null);
  const [availFilter, setAvailFilter] = useState<AvailabilityQuickFilter>('all');
  const [selectedSpecialId, setSelectedSpecialId] = useState<string | null>(null);
  const [previewEpisodeId, setPreviewEpisodeId] = useState<string | null>(null);

  const selectedMember = useMemo(
    () => ALL_TIMELINE_MEMBERS.find((m) => m.id === selectedMemberId) ?? null,
    [selectedMemberId]
  );

  // Domain bounds (safe against narrow/empty mock data)
  const { domainStart, domainEnd, domainSpan } = useMemo(() => {
    if (zoomEraId !== 'all') {
      const band = ERA_BANDS.find((b) => b.eraId === zoomEraId);
      if (band) {
        const pad = Math.max(0.08, (band.endYear - band.startYear) * 0.06);
        const start = Math.max(TIMELINE_START_YEAR, band.startYear - pad);
        const end = Math.min(TIMELINE_END_YEAR, band.endYear + pad);
        return {
          domainStart: start,
          domainEnd: end,
          domainSpan: Math.max(0.25, end - start),
        };
      }
    }
    return {
      domainStart: TIMELINE_START_YEAR,
      domainEnd: TIMELINE_END_YEAR,
      domainSpan: Math.max(1, TIMELINE_END_YEAR - TIMELINE_START_YEAR),
    };
  }, [zoomEraId]);

  const toPct = useCallback(
    (decimalYear: number): number => {
      if (!Number.isFinite(decimalYear)) return 0;
      return clampPct(((decimalYear - domainStart) / domainSpan) * 100);
    },
    [domainStart, domainSpan]
  );

  // Precompute special -> cast set & member matching
  const specialCastCache = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const sp of dataset.specials) {
      map.set(sp.special_id, getSpecialCastMembers(sp, dataset));
    }
    return map;
  }, [dataset]);

  const isSpecialInDomain = useCallback(
    (sp: Special): boolean => {
      if (zoomEraId === 'all') return true;
      const decStart = dateToDecimalYear(sp.start_date);
      const decEnd = Math.max(decStart, dateToDecimalYear(sp.end_date || sp.start_date));
      return decEnd >= domainStart && decStart <= domainEnd;
    },
    [zoomEraId, domainStart, domainEnd]
  );

  const matchesSpecialFilter = useCallback(
    (sp: Special): boolean => {
      if (zoomEraId !== 'all') {
        if (!isSpecialInDomain(sp)) return false;
      }
      if (selectedFormatId) {
        const primFmt = sp.ontology.format[0] ?? 'talk_studio';
        if (primFmt !== selectedFormatId && !sp.ontology.format.includes(selectedFormatId)) {
          return false;
        }
      }
      if (selectedMember) {
        const castList = specialCastCache.get(sp.special_id) ?? [];
        const inCast = castList.includes(selectedMember.nameKo);
        const inFocus = sp.ontology.members_focus.includes(selectedMember.id);
        if (!inCast && !inFocus) return false;
      }
      if (availFilter === 'playable' && sp.availability_status === 'unavailable_on_youtube') {
        return false;
      }
      if (availFilter === 'unwatched') {
        const agg = getSpecialWatchAggregate(sp, dataset, watchState);
        if (agg === 'watched') return false;
      }
      return true;
    },
    [
      zoomEraId,
      isSpecialInDomain,
      selectedFormatId,
      selectedMember,
      specialCastCache,
      availFilter,
      dataset,
      watchState,
    ]
  );

  const matchesEpisodeFilter = useCallback(
    (ep: Episode): boolean => {
      if (zoomEraId !== 'all') {
        const dec = dateToDecimalYear(ep.air_date);
        if (dec < domainStart || dec > domainEnd) {
          return false;
        }
      }
      if (selectedFormatId && !ep.ontology.format.includes(selectedFormatId)) {
        return false;
      }
      if (selectedMember) {
        const inCast = ep.cast_members.includes(selectedMember.nameKo);
        const inFocus = ep.ontology.members_focus.includes(selectedMember.id);
        if (!inCast && !inFocus) return false;
      }
      if (availFilter === 'playable' && ep.youtube.availability_status === 'unavailable_on_youtube') {
        return false;
      }
      if (availFilter === 'unwatched' && getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched') {
        return false;
      }
      return true;
    },
    [zoomEraId, domainStart, domainEnd, selectedFormatId, selectedMember, availFilter, watchState]
  );

  // Group ALL specials into 9 format swimlanes with deterministic vertical stagger
  const swimlanes = useMemo(() => {
    const byLane = new Map<string, Special[]>();
    for (const fmtId of CORE_FORMAT_IDS) {
      byLane.set(fmtId, []);
    }

    const sortedSpecials = [...dataset.specials].sort((a, b) => {
      if (a.start_date !== b.start_date) return a.start_date.localeCompare(b.start_date);
      return a.special_id.localeCompare(b.special_id);
    });

    for (const sp of sortedSpecials) {
      if (zoomEraId !== 'all' && !isSpecialInDomain(sp)) continue;
      const rawFmt = sp.ontology.format[0] ?? 'talk_studio';
      const targetLane = CORE_FORMAT_IDS.includes(rawFmt as (typeof CORE_FORMAT_IDS)[number])
        ? rawFmt
        : 'talk_studio';
      byLane.get(targetLane)!.push(sp);
    }

    return CORE_FORMAT_IDS.map((fmtId) => {
      const token = getDarkFormatColor(fmtId);
      const allInLane = byLane.get(fmtId) ?? [];
      const points = allInLane.map((sp, idx) => {
        const decStart = dateToDecimalYear(sp.start_date);
        const decEnd = Math.max(decStart, dateToDecimalYear(sp.end_date || sp.start_date));
        const clippedStart = zoomEraId === 'all' ? decStart : Math.max(decStart, domainStart);
        const clippedEnd = zoomEraId === 'all' ? decEnd : Math.min(decEnd, domainEnd);
        const xPct = toPct(clippedStart);
        const endPct = toPct(Math.max(clippedStart, clippedEnd));
        const widthPct = Math.max(0.55, endPct - xPct);
        const subRow = idx % 3;
        const yPct = subRow === 0 ? 24 : subRow === 1 ? 52 : 78;
        const isMatch = matchesSpecialFilter(sp);
        const watchAgg = getSpecialWatchAggregate(sp, dataset, watchState);

        let fillColor = token.accent;
        if (watchAgg === 'watched') fillColor = '#46D369';
        else if (watchAgg === 'in_progress') fillColor = '#E50914';
        else if (sp.availability_status === 'unavailable_on_youtube') fillColor = '#525252';

        return {
          special: sp,
          xPct,
          widthPct,
          yPct,
          isMatch,
          watchAgg,
          fillColor,
        };
      });

      const matchCount = points.filter((p) => p.isMatch).length;
      return {
        formatId: fmtId,
        token,
        totalCount: allInLane.length,
        matchCount,
        points,
      };
    });
  }, [
    dataset,
    watchState,
    zoomEraId,
    domainStart,
    domainEnd,
    isSpecialInDomain,
    toPct,
    matchesSpecialFilter,
  ]);

  // Sorted episodes for 616-episode micro barcode strip
  const barcodeEpisodes = useMemo(() => {
    const sorted = [...dataset.episodes].sort((a, b) => a.global_number - b.global_number);
    const total = Math.max(1, sorted.length);
    const items: Array<{
      episode: Episode;
      xPct: number;
      status: ReturnType<typeof getEpisodeWatchStatus>;
      isMatch: boolean;
      color: string;
    }> = [];

    for (let idx = 0; idx < sorted.length; idx += 1) {
      const ep = sorted[idx];
      const hasValidDate = /^\d{4}-\d{2}-\d{2}/.test(ep.air_date);
      const decYear = hasValidDate
        ? dateToDecimalYear(ep.air_date)
        : TIMELINE_START_YEAR + ((idx + 0.5) / total) * (TIMELINE_END_YEAR - TIMELINE_START_YEAR);
      if (zoomEraId !== 'all' && (decYear < domainStart || decYear > domainEnd)) {
        continue;
      }
      const xPct = toPct(decYear);
      const st = getEpisodeWatchStatus(watchState, ep.episode_id);
      const isMatch = matchesEpisodeFilter(ep);

      let color = '#F5C518';
      if (st === 'watched') color = '#46D369';
      else if (st === 'in_progress') color = '#E50914';
      else if (ep.youtube.availability_status === 'unavailable_on_youtube') color = '#525252';
      else if (ep.youtube.availability_status === 'partial_available') color = '#60A5FA';

      items.push({
        episode: ep,
        xPct,
        status: st,
        isMatch,
        color,
      });
    }
    return items;
  }, [dataset.episodes, watchState, zoomEraId, domainStart, domainEnd, toPct, matchesEpisodeFilter]);

  const matchingSpecialCount = useMemo(
    () => swimlanes.reduce((sum, lane) => sum + lane.matchCount, 0),
    [swimlanes]
  );

  const matchingEpisodeCount = useMemo(
    () => barcodeEpisodes.filter((item) => item.isMatch).length,
    [barcodeEpisodes]
  );

  // Active Special Preview (defaults to first matching special in current domain)
  const activeSpecial = useMemo(() => {
    if (selectedSpecialId) {
      const found = dataset.specials.find((s) => s.special_id === selectedSpecialId);
      if (found && (zoomEraId === 'all' || isSpecialInDomain(found))) return found;
    }
    const firstMatched = dataset.specials.find((sp) => matchesSpecialFilter(sp));
    return firstMatched ?? dataset.specials.find((sp) => isSpecialInDomain(sp)) ?? dataset.specials[0] ?? null;
  }, [selectedSpecialId, dataset.specials, zoomEraId, isSpecialInDomain, matchesSpecialFilter]);

  const activeSpecialEntry = useMemo(
    () => (activeSpecial ? getEntryEpisodeForSpecial(activeSpecial, dataset) : undefined),
    [activeSpecial, dataset]
  );

  const activeSpecialCast = useMemo(
    () => (activeSpecial ? specialCastCache.get(activeSpecial.special_id) ?? [] : []),
    [activeSpecial, specialCastCache]
  );

  const activeSpecialThumb = activeSpecialEntry
    ? getEpisodeThumbnailUrls(activeSpecialEntry)
    : null;

  const activeSpecialPlan = useMemo(
    () => (activeSpecialEntry ? buildEpisodeLinkPlan(activeSpecialEntry, { urlMode }) : null),
    [activeSpecialEntry, urlMode]
  );

  // Active Episode Preview for the 616-episode barcode strip
  const activeBarcodeEpisode = useMemo(() => {
    if (previewEpisodeId) {
      const foundInDomain = barcodeEpisodes.find((b) => b.episode.episode_id === previewEpisodeId)?.episode;
      if (foundInDomain) return foundInDomain;
    }
    const firstMatched = barcodeEpisodes.find((b) => b.isMatch)?.episode;
    return firstMatched ?? barcodeEpisodes[0]?.episode ?? dataset.episodes[0] ?? null;
  }, [previewEpisodeId, dataset.episodes, barcodeEpisodes]);

  const activeBarcodePlan = useMemo(
    () => (activeBarcodeEpisode ? buildEpisodeLinkPlan(activeBarcodeEpisode, { urlMode }) : null),
    [activeBarcodeEpisode, urlMode]
  );

  const visibleYears = useMemo(() => {
    return TIMELINE_YEARS.filter((yr) => yr >= domainStart && yr <= domainEnd);
  }, [domainStart, domainEnd]);

  const axisTicks = useMemo(() => {
    if (visibleYears.length >= 2) {
      return visibleYears.map((yr) => ({
        key: String(yr),
        label: String(yr),
        yearValue: yr,
        pct: toPct(yr),
      }));
    }
    const steps = 4;
    const out: Array<{ key: string; label: string; yearValue: number; pct: number }> = [];
    for (let i = 0; i < steps; i += 1) {
      const dec = domainStart + ((i + 0.5) / steps) * domainSpan;
      const yr = Math.floor(dec);
      const mon = Math.min(12, Math.max(1, Math.floor((dec - yr) * 12) + 1));
      out.push({
        key: `sub-${i}`,
        label: `${yr}.${String(mon).padStart(2, '0')}`,
        yearValue: yr,
        pct: toPct(dec),
      });
    }
    return out;
  }, [visibleYears, domainStart, domainSpan, toPct]);

  const tenureRangeLabel = useMemo(() => {
    if (zoomEraId === 'all') return '2005.04 ~ 2018.03';
    const era = getEraById(zoomEraId, dataset);
    if (era) {
      return `${era.start_date.slice(0, 7).replace('-', '.')} ~ ${era.end_date.slice(0, 7).replace('-', '.')}`;
    }
    const band = ERA_BANDS.find((b) => b.eraId === zoomEraId);
    if (!band) return '2005.04 ~ 2018.03';
    const fmt = (d: number) => {
      const y = Math.floor(d);
      const m = Math.min(12, Math.max(1, Math.round((d - y) * 12) + 1));
      return `${y}.${String(m).padStart(2, '0')}`;
    };
    return `${fmt(band.startYear)} ~ ${fmt(band.endYear)}`;
  }, [zoomEraId, dataset]);

  const strikeLeftPct = toPct(2012.08);
  const strikeRightPct = toPct(2012.56);
  const strikeWidthPct = Math.max(0, strikeRightPct - strikeLeftPct);
  const showStrikeBand = strikeRightPct > 0 && strikeLeftPct < 100 && strikeWidthPct > 0.2;

  const hasActiveFilters =
    zoomEraId !== 'all' ||
    selectedMemberId !== null ||
    selectedFormatId !== null ||
    availFilter !== 'all';

  const resetFilters = () => {
    setZoomEraId('all');
    setSelectedMemberId(null);
    setSelectedFormatId(null);
    setAvailFilter('all');
  };

  return (
    <section
      data-testid="xaxis-archive-timeline"
      aria-label="2005–2018 전편 X축 시간 온톨로지 타임라인"
      className="rounded-2xl bg-[#181818] border border-white/10 p-3.5 sm:p-5 space-y-4 text-white shadow-[0_12px_36px_rgba(0,0,0,0.45)]"
    >
      {/* Top Title & Summary Counters */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#F5C518]">
            <CalendarRange className="w-3.5 h-3.5 text-[#E50914] shrink-0" />
            <span>FULL ARCHIVE X-AXIS MATRIX · 2005.04 – 2018.03</span>
          </div>
          <h2 className="text-[19px] sm:text-[22px] font-black text-white tracking-tight mt-0.5 break-keep">
            전체 {dataset.specials.length}특집 × {dataset.episodes.length}화 X축 시간 온톨로지
          </h2>
          <p className="text-[12px] text-[#B3B3B3] mt-0.5 leading-relaxed break-keep">
            가로축은 방영 연도(2005–2018), 세로 레인은 9대 포맷입니다. 특집 점이나 하단 회차 바코드를 누르면 1화부터 바로 재생할 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-[#232323] border border-white/10 text-[11px] font-bold text-[#B3B3B3] tabular-nums">
            특집 <strong className="text-white">{matchingSpecialCount}</strong>/{dataset.specials.length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#232323] border border-white/10 text-[11px] font-bold text-[#B3B3B3] tabular-nums">
            회차 <strong className="text-[#F5C518]">{matchingEpisodeCount}</strong>/{dataset.episodes.length}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              data-testid="xaxis-reset-filters-btn"
              className="min-h-[34px] px-3 rounded-lg bg-[#2E2E2E] hover:bg-[#3A3A3A] text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>필터 초기화</span>
            </button>
          )}
        </div>
      </div>

      {/* Controls Bar: Era Zoom + Availability Filter + Color Legend */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 1-Click Era Zoom Buttons */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="시대 구간 줌">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8E8E8E] mr-1">
              <ZoomIn className="w-3.5 h-3.5 text-[#F5C518]" />
              <span>구간 줌</span>
            </span>
            <button
              type="button"
              onClick={() => setZoomEraId('all')}
              data-testid="xaxis-zoom-all"
              aria-pressed={zoomEraId === 'all'}
              className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-extrabold transition-colors ${
                zoomEraId === 'all'
                  ? 'bg-[#E50914] text-white'
                  : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E] hover:text-white'
              }`}
            >
              전체 13년 (2005–2018)
            </button>
            {ERA_BANDS.map((band) => {
              const active = zoomEraId === band.eraId;
              return (
                <button
                  key={band.eraId}
                  type="button"
                  onClick={() => setZoomEraId(active ? 'all' : band.eraId)}
                  data-testid={`xaxis-zoom-${band.eraId}`}
                  aria-pressed={active}
                  className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-[#F5C518] text-[#141414] font-black'
                      : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E] hover:text-white'
                  }`}
                >
                  {band.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Availability / Watch State Toggle */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="시청 가능 필터">
            {(
              [
                { id: 'all', label: '전체' },
                { id: 'playable', label: '재생 가능만' },
                { id: 'unwatched', label: '안 본 화만' },
              ] as const
            ).map((opt) => {
              const active = availFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvailFilter(opt.id)}
                  data-testid={`xaxis-avail-${opt.id}`}
                  aria-pressed={active}
                  className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-white text-[#141414] font-black'
                      : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Cast Member Filter Chips (All 11 Core + 4 Early 2005 Members) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8E8E8E] mr-1">
            <Users className="w-3.5 h-3.5 text-[#F5C518]" />
            <span>출연진</span>
          </span>
          <button
            type="button"
            onClick={() => setSelectedMemberId(null)}
            data-testid="xaxis-member-chip-all"
            aria-pressed={selectedMemberId === null}
            className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-bold transition-colors ${
              selectedMemberId === null
                ? 'bg-[#F5C518] text-[#141414] font-black'
                : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E]'
            }`}
          >
            전원
          </button>
          {ALL_TIMELINE_MEMBERS.map((member) => {
            const active = selectedMemberId === member.id;
            return (
              <button
                key={member.id}
                type="button"
                onClick={() => setSelectedMemberId(active ? null : member.id)}
                data-testid={`xaxis-member-chip-${member.id}`}
                aria-pressed={active}
                className={`min-h-[30px] px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  active
                    ? 'bg-white text-[#141414] font-black'
                    : 'bg-[#232323] text-[#B3B3B3] hover:bg-[#2E2E2E] hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: member.color }}
                  aria-hidden="true"
                />
                <span>{member.nameKo}</span>
                {member.isEarlyGuest && (
                  <span className="text-[9px] opacity-70">05</span>
                )}
              </button>
            );
          })}
          {selectedMember &&
            onFilterByMember &&
            MEMBER_TENURES.some((m) => m.id === selectedMember.id) && (
              <button
                type="button"
                onClick={() => onFilterByMember(selectedMember.id)}
                data-testid="xaxis-filter-member-episodes-btn"
                className="min-h-[30px] px-2.5 rounded-full bg-[#E50914] hover:bg-[#F6121D] text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
              >
                <span>{selectedMember.nameKo} 회차 모아보기 →</span>
              </button>
            )}
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#B3B3B3]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#46D369]" />
            시청 완료
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E50914]" />
            시청 중
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F5C518]" />
            미시청 (포맷별 색상)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#525252]" />
            YouTube 미등록
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#F87171]">
            <span className="w-3 h-2.5 rounded-sm bg-[#E50914]/25 border border-[#E50914]/50" />
            2012 파업 공백 (24주 결방)
          </span>
        </div>
      </div>

      {/* Panoramic Horizontal Scroll Rail (prevents page horizontal overflow on 320px/390px) */}
      <div
        data-scroll-rail="true"
        className="w-full overflow-x-auto timeline-scroll rounded-xl bg-[#141414] border border-white/10"
      >
        <div className="min-w-[880px] p-3 space-y-2.5">
          {/* 1. Era Bands Header + Year Ticks */}
          <div className="flex items-stretch gap-2">
            <div className="w-[126px] shrink-0 flex items-end pb-1 text-[10px] font-extrabold text-[#8E8E8E] uppercase tracking-wider">
              9대 포맷 · X축
            </div>
            <div className="flex-1 relative h-12">
              {/* 6 Era Color Bands */}
              {ERA_BANDS.map((band) => {
                if (band.endYear <= domainStart || band.startYear >= domainEnd) return null;
                const left = toPct(Math.max(band.startYear, domainStart));
                const right = toPct(Math.min(band.endYear, domainEnd));
                const width = right - left;
                if (width <= 0.4) return null;
                return (
                  <button
                    key={band.eraId}
                    type="button"
                    onClick={() => setZoomEraId(zoomEraId === band.eraId ? 'all' : band.eraId)}
                    style={{
                      left: `${left}%`,
                      width: `${width}%`,
                      backgroundColor: band.tint,
                      borderTop: `2px solid ${band.accent}`,
                    }}
                    title={`${band.fullLabel} 줌인`}
                    className="absolute top-0 h-6 px-1 text-left overflow-hidden hover:brightness-125 transition"
                  >
                    <span
                      className="text-[9.5px] font-extrabold whitespace-nowrap block truncate"
                      style={{ color: band.accent }}
                    >
                      {band.shortLabel}
                    </span>
                  </button>
                );
              })}

              {/* Year / Month Ticks strictly inside [domainStart, domainEnd] */}
              <div className="absolute inset-x-0 bottom-0 h-5 border-b border-white/10">
                {axisTicks.map((tick) => (
                  <button
                    key={tick.key}
                    type="button"
                    onClick={() => onFilterByYear?.(tick.yearValue)}
                    disabled={!onFilterByYear}
                    style={{ left: `${Math.min(98.5, Math.max(1.5, tick.pct))}%` }}
                    className="absolute bottom-0.5 -translate-x-1/2 text-[10px] font-extrabold text-[#B3B3B3] hover:text-[#F5C518] tabular-nums whitespace-nowrap"
                  >
                    {tick.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 2. 9 Core Format Swimlanes plotting ALL 292 Specials */}
          <div className="relative space-y-1">
            {swimlanes.map((lane) => {
              const isFormatSelected = selectedFormatId === lane.formatId;
              const isFormatDimmed = selectedFormatId !== null && !isFormatSelected;
              return (
                <div
                  key={lane.formatId}
                  data-testid={`xaxis-lane-${lane.formatId}`}
                  className={`flex items-stretch gap-2 transition-opacity ${
                    isFormatDimmed ? 'opacity-40' : 'opacity-100'
                  }`}
                >
                  {/* Y-Axis Format Label Button */}
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedFormatId(isFormatSelected ? null : lane.formatId)
                    }
                    data-testid={`xaxis-format-toggle-${lane.formatId}`}
                    aria-pressed={isFormatSelected}
                    className={`w-[126px] shrink-0 px-2 py-1.5 rounded-lg text-left flex items-center justify-between gap-1 border transition-colors ${
                      isFormatSelected
                        ? 'bg-[#2E2E2E] border-white/30 text-white'
                        : 'bg-[#1D1D1D] border-white/5 text-[#B3B3B3] hover:bg-[#252525] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: lane.token.accent }}
                      />
                      <span className="text-[11px] font-bold truncate">
                        {lane.token.shortLabelKo}
                      </span>
                    </span>
                    <span className="text-[10px] font-extrabold tabular-nums text-[#8E8E8E] shrink-0">
                      {lane.matchCount}
                    </span>
                  </button>

                  {/* Swimlane Plot Track */}
                  <div className="flex-1 relative h-9 rounded-lg bg-[#1A1A1A] border border-white/[0.06] overflow-hidden">
                    {/* Year / Sub-tick Gridlines */}
                    {axisTicks.map((tick) => (
                      <span
                        key={tick.key}
                        style={{ left: `${tick.pct}%` }}
                        className="absolute top-0 bottom-0 w-px bg-white/[0.06] pointer-events-none"
                      />
                    ))}

                    {/* 2012 Strike Gap Band */}
                    {showStrikeBand && (
                      <span
                        style={{
                          left: `${strikeLeftPct}%`,
                          width: `${strikeWidthPct}%`,
                        }}
                        title="2012 MBC 파업 결방 (24주)"
                        className="absolute top-0 bottom-0 bg-[#E50914]/15 border-x border-dashed border-[#E50914]/40 pointer-events-none"
                      />
                    )}

                    {/* All Specials in this Format Lane */}
                    {lane.points.map(({ special, xPct, widthPct, yPct, isMatch, fillColor }) => {
                      const isSelected = activeSpecial?.special_id === special.special_id;
                      const isMulti = special.episode_count >= 2;
                      return (
                        <button
                          key={special.special_id}
                          type="button"
                          onClick={() => {
                            setSelectedSpecialId(special.special_id);
                            const entry = getEntryEpisodeForSpecial(special, dataset);
                            if (entry) setPreviewEpisodeId(entry.episode_id);
                          }}
                          data-testid={`xaxis-special-node-${special.special_id}`}
                          title={`${special.title_ko} (${special.start_date} · ${special.episode_count}화)`}
                          aria-label={`${special.title_ko} (${special.start_date}, ${special.episode_count}화)`}
                          style={{
                            left: `${xPct}%`,
                            top: `${yPct}%`,
                            width: isMulti ? `max(9px, ${widthPct}%)` : '8px',
                            height: isMulti ? '9px' : '8px',
                            backgroundColor: fillColor,
                            opacity: isMatch ? 0.96 : 0.18,
                          }}
                          className={`absolute -translate-y-1/2 rounded-full transition-transform focus:outline-none ${
                            isSelected
                              ? 'ring-2 ring-white scale-125 z-20'
                              : 'hover:scale-125 hover:z-10'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 3. 616-Episode Micro Barcode Strip */}
          <div
            data-testid="xaxis-episode-barcode"
            className="flex items-stretch gap-2 pt-2 border-t border-white/10"
          >
            <div className="w-[126px] shrink-0 px-2 py-1.5 rounded-lg bg-[#232323] flex flex-col justify-center">
              <span className="text-[11px] font-extrabold text-[#F5C518]">
                전 회차 바코드
              </span>
              <span className="text-[10px] text-[#8E8E8E] tabular-nums">
                {dataset.episodes.length}화 연속 X축
              </span>
            </div>

            <div className="flex-1 relative h-11 rounded-lg bg-[#1A1A1A] border border-white/10 overflow-hidden">
              {showStrikeBand && (
                <div
                  style={{
                    left: `${strikeLeftPct}%`,
                    width: `${strikeWidthPct}%`,
                  }}
                  className="absolute top-0 bottom-0 bg-[#E50914]/18 border-x border-dashed border-[#E50914]/50 flex items-center justify-center pointer-events-none z-0"
                >
                  <span className="text-[8.5px] font-extrabold text-[#F87171] whitespace-nowrap">
                    파업 결방
                  </span>
                </div>
              )}

              {barcodeEpisodes.map(({ episode, xPct, isMatch, color }) => {
                const isActive = activeBarcodeEpisode?.episode_id === episode.episode_id;
                return (
                  <button
                    key={episode.episode_id}
                    type="button"
                    onMouseEnter={() => setPreviewEpisodeId(episode.episode_id)}
                    onFocus={() => setPreviewEpisodeId(episode.episode_id)}
                    onClick={() => {
                      setPreviewEpisodeId(episode.episode_id);
                      if (episode.special_id) setSelectedSpecialId(episode.special_id);
                    }}
                    data-testid={`xaxis-barcode-ep-${episode.episode_id}`}
                    title={`통산 ${episode.global_number}화 · ${episode.title_ko} (${episode.air_date})`}
                    aria-label={`통산 ${episode.global_number}화 ${episode.title_ko}`}
                    style={{
                      left: `${xPct}%`,
                      backgroundColor: color,
                      opacity: isMatch ? 0.92 : 0.16,
                    }}
                    className={`absolute top-1.5 bottom-1.5 w-[3px] min-w-[2px] -translate-x-1/2 rounded-full transition-all focus:outline-none ${
                      isActive ? 'top-0.5 bottom-0.5 w-[5px] ring-1 ring-white z-20' : 'hover:z-10'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          {/* 4. Synchronized Cast Tenure Ribbon (11 Core + 4 Early 2005 Members) */}
          <div
            data-testid="xaxis-tenure-ribbon"
            className="pt-2 border-t border-white/10 space-y-1"
          >
            <div className="flex items-center justify-between text-[10px] text-[#8E8E8E] px-1">
              <span className="font-bold text-[#B3B3B3]">
                동기화 출연진 활동 기간 (고정 11인 + 2005 초창기 4인 · 클릭 시 필터)
              </span>
              <span data-testid="xaxis-tenure-range-label" className="tabular-nums">
                {tenureRangeLabel}
              </span>
            </div>

            <div className="space-y-0.5">
              {ALL_TIMELINE_MEMBERS.map((member) => {
                const clippedSpans = member.spans
                  .map(([sY, eY]) => [Math.max(sY, domainStart), Math.min(eY, domainEnd)] as const)
                  .filter(([cs, ce]) => ce > cs);
                if (zoomEraId !== 'all' && clippedSpans.length === 0) {
                  return null;
                }
                const isActive = selectedMemberId === member.id;
                const isDimmed = selectedMemberId !== null && !isActive;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setSelectedMemberId(isActive ? null : member.id)}
                    data-testid={`xaxis-tenure-row-${member.id}`}
                    className={`w-full flex items-center gap-2 py-0.5 px-1 rounded transition-opacity text-left ${
                      isActive ? 'bg-white/10' : 'hover:bg-white/5'
                    } ${isDimmed ? 'opacity-35' : 'opacity-100'}`}
                  >
                    <span className="w-[120px] shrink-0 text-[10.5px] font-bold text-[#E5E5E5] flex items-center justify-between gap-1 pr-1">
                      <span className="truncate">{member.nameKo}</span>
                      <span className="text-[9px] text-[#8E8E8E] font-medium truncate">
                        {member.isEarlyGuest ? '05 초창기' : member.roleHint.split(' ')[0]}
                      </span>
                    </span>

                    <div className="flex-1 relative h-2.5 rounded-full bg-[#232323] overflow-hidden">
                      {clippedSpans.map(([cs, ce], idx) => {
                        const sx = toPct(cs);
                        const ex = toPct(ce);
                        const w = ex - sx;
                        return (
                          <span
                            key={idx}
                            style={{
                              left: `${sx}%`,
                              width: `${Math.max(1.2, w)}%`,
                              backgroundColor: member.color,
                            }}
                            className="absolute top-0.5 bottom-0.5 rounded-full"
                          />
                        );
                      })}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Dual Interactive Inspector Strip: Selected Special + Hovered/Tapped Episode */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {/* Selected Special Inspector */}
        {activeSpecial && (
          <div
            data-testid="xaxis-special-preview"
            className="rounded-xl bg-[#232323] border border-white/10 p-3.5 flex flex-col sm:flex-row gap-3"
          >
            {activeSpecialEntry && (
              <div className="w-full sm:w-[172px] shrink-0">
                <ThumbnailImage
                  thumbnailUrl={activeSpecialThumb?.thumbnailUrl}
                  hqThumbnailUrl={activeSpecialThumb?.hqThumbnailUrl}
                  alt={`${activeSpecial.title_ko} 썸네일`}
                  badge={`${activeSpecial.episode_count}화`}
                  placeholderTitle={activeSpecial.title_ko}
                  placeholderSubtitle={activeSpecial.start_date}
                  formatId={activeSpecial.ontology.format[0]}
                  eraId={activeSpecial.era_id}
                  className="rounded-lg"
                />
              </div>
            )}

            <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="text-[10px] font-extrabold px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: getDarkFormatColor(activeSpecial.ontology.format[0] ?? '').bg,
                      color: getDarkFormatColor(activeSpecial.ontology.format[0] ?? '').accent,
                      border: `1px solid ${getDarkFormatColor(activeSpecial.ontology.format[0] ?? '').border}`,
                    }}
                  >
                    {getDarkFormatColor(activeSpecial.ontology.format[0] ?? '').shortLabelKo}
                  </span>
                  <span className="text-[11px] font-bold text-[#B3B3B3] tabular-nums">
                    {activeSpecial.start_date}
                    {activeSpecial.end_date !== activeSpecial.start_date
                      ? ` ~ ${activeSpecial.end_date}`
                      : ''}
                  </span>
                  <AvailabilityBadge status={activeSpecial.availability_status} />
                </div>

                <h3 className="text-[15px] font-black text-white leading-snug break-keep">
                  {activeSpecial.title_ko}
                </h3>

                <p className="text-[12px] text-[#B3B3B3] line-clamp-2 leading-relaxed">
                  {activeSpecial.summary_ko}
                </p>

                {activeSpecialCast.length > 0 && (
                  <p
                    data-testid="xaxis-special-preview-cast"
                    className="text-[11px] text-[#E5E5E5] leading-relaxed break-keep"
                  >
                    <span className="font-extrabold text-[#F5C518]">출연 · </span>
                    {activeSpecialCast.join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/10">
                {activeSpecialPlan?.isAvailable && activeSpecialPlan.primaryUrl && (
                  <a
                    href={activeSpecialPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 rounded-lg bg-white text-[#141414] hover:bg-[#F5C518] text-[12px] font-black inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span>1화부터 보기</span>
                    <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                  </a>
                )}
                {activeSpecialEntry && (
                  <button
                    type="button"
                    onClick={() => onOpenEpisode(activeSpecialEntry)}
                    data-testid="xaxis-special-detail-btn"
                    className="min-h-[36px] px-3 rounded-lg bg-[#2E2E2E] hover:bg-[#3B3B3B] text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
                    <span>상세 · 아크 보기</span>
                  </button>
                )}
                {onFilterByEra && activeSpecial.era_id && (
                  <button
                    type="button"
                    onClick={() => onFilterByEra(activeSpecial.era_id)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-transparent border border-white/15 hover:border-white/40 text-[#B3B3B3] hover:text-white text-[11px] font-bold transition-colors"
                  >
                    {getEraById(activeSpecial.era_id, dataset)?.short_label ?? activeSpecial.era_id} 목록
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Barcode Episode Quick Preview */}
        {activeBarcodeEpisode && (
          <div
            data-testid="xaxis-episode-preview"
            className="rounded-xl bg-[#232323] border border-white/10 p-3.5 flex flex-col justify-between gap-2.5"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-[#E50914] text-white text-[10px] font-black tabular-nums">
                    통산 {activeBarcodeEpisode.global_number}화
                  </span>
                  <span className="text-[11px] font-bold text-[#B3B3B3] tabular-nums inline-flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#8E8E8E]" />
                    {activeBarcodeEpisode.air_date}
                  </span>
                  <AvailabilityBadge status={activeBarcodeEpisode.youtube.availability_status} />
                </div>

                {getEpisodeWatchStatus(watchState, activeBarcodeEpisode.episode_id) === 'watched' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#46D369]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    시청 완료
                  </span>
                )}
              </div>

              <h3 className="text-[15px] font-black text-white leading-snug break-keep">
                {activeBarcodeEpisode.title_ko}
              </h3>

              <p className="text-[12px] text-[#B3B3B3] line-clamp-2 leading-relaxed">
                {activeBarcodeEpisode.synopsis_ko}
              </p>

              {activeBarcodeEpisode.cast_members.length > 0 && (
                <p
                  data-testid="xaxis-episode-preview-cast"
                  className="text-[11px] text-[#E5E5E5] leading-relaxed break-keep"
                >
                  <span className="font-extrabold text-[#F5C518]">출연 · </span>
                  {activeBarcodeEpisode.cast_members.join(' · ')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-white/10">
              {activeBarcodePlan?.isAvailable && activeBarcodePlan.primaryUrl && (
                <a
                  href={activeBarcodePlan.primaryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 rounded-lg bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-black inline-flex items-center gap-1.5 transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                  <span>YouTube 바로 보기</span>
                  <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
                </a>
              )}
              <button
                type="button"
                onClick={() => onOpenEpisode(activeBarcodeEpisode)}
                data-testid="xaxis-episode-detail-btn"
                className="min-h-[36px] px-3 rounded-lg bg-[#2E2E2E] hover:bg-[#3B3B3B] text-white text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Filter className="w-3.5 h-3.5 text-[#F5C518] shrink-0" />
                <span>상세 · 파트 체크</span>
              </button>
              {onFilterByFormat && activeBarcodeEpisode.ontology.format[0] && (
                <button
                  type="button"
                  onClick={() => onFilterByFormat(activeBarcodeEpisode.ontology.format[0])}
                  className="min-h-[36px] px-2.5 rounded-lg bg-transparent border border-white/15 hover:border-white/40 text-[#B3B3B3] hover:text-white text-[11px] font-bold transition-colors"
                >
                  {getDarkFormatColor(activeBarcodeEpisode.ontology.format[0]).shortLabelKo} 전체 보기
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
