import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Info, Play, Tv } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  YouTubeLinkPlan,
  YouTubeUrlMode,
} from '../../types/archive';
import {
  buildSignatureLineages,
  type LineageMilestone,
  type LineageTrack,
} from '../../lib/atlasData';
import { buildContactSheetItems } from '../../lib/atlasVizData';
import { getEpisodesForSpecial, getPlaylistById } from '../../lib/dataLoader';
import { AvailabilityBadge } from '../../lib/formatters';
import { buildOrderedSpecialArc } from '../../lib/seriesEntry';
import { buildEpisodeLinkPlan, buildSpecialLinkPlan } from '../../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from '../ThumbnailImage';

export interface LineageContactAtlasProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenDetail: (episode: Episode) => void;
  onOpenQueueSheet: (plan: YouTubeLinkPlan, title: string) => void;
}

const AXIS_TICKS = [
  { year: 2005, pct: 0 },
  { year: 2008, pct: 21.4 },
  { year: 2011, pct: 42.9 },
  { year: 2014, pct: 64.3 },
  { year: 2018, pct: 92.9 },
] as const;

const MIN_SAFE_LANE_GAP_PCT = 5.6;

function findDefaultMilestone(
  tracks: LineageTrack[]
): { track: LineageTrack; milestone: LineageMilestone } | null {
  for (const track of tracks) {
    const moneyBag = track.milestones.find((m) => m.special.special_id === 'sp-money-bag');
    if (moneyBag) {
      return { track, milestone: moneyBag };
    }
  }
  for (const track of tracks) {
    if (track.milestones.length > 0) {
      return { track, milestone: track.milestones[0] };
    }
  }
  return null;
}

function computeSafeTrackPositions(milestones: LineageMilestone[]): Map<string, number> {
  const result = new Map<string, number>();

  for (const lane of [0, 1] as const) {
    const laneItems = milestones
      .filter((m) => m.lane === lane)
      .map((m) => ({
        id: m.special.special_id,
        pos: Math.max(2.5, Math.min(97.5, m.positionPct)),
      }));

    for (let i = 1; i < laneItems.length; i += 1) {
      if (laneItems[i].pos - laneItems[i - 1].pos < MIN_SAFE_LANE_GAP_PCT) {
        laneItems[i].pos = laneItems[i - 1].pos + MIN_SAFE_LANE_GAP_PCT;
      }
    }

    if (laneItems.length > 0 && laneItems[laneItems.length - 1].pos > 97.5) {
      laneItems[laneItems.length - 1].pos = 97.5;
      for (let i = laneItems.length - 2; i >= 0; i -= 1) {
        if (laneItems[i + 1].pos - laneItems[i].pos < MIN_SAFE_LANE_GAP_PCT) {
          laneItems[i].pos = Math.max(2.5, laneItems[i + 1].pos - MIN_SAFE_LANE_GAP_PCT);
        }
      }
    }

    for (const item of laneItems) {
      result.set(item.id, Math.round(item.pos * 100) / 100);
    }
  }

  return result;
}

export function LineageContactAtlas({
  dataset,
  urlMode,
  onOpenDetail,
  onOpenQueueSheet,
}: LineageContactAtlasProps) {
  const lineageTracks = useMemo(() => buildSignatureLineages(dataset), [dataset]);

  const defaultMilestoneRef = useMemo(
    () => findDefaultMilestone(lineageTracks),
    [lineageTracks]
  );

  const [selectedLineageSpecialId, setSelectedLineageSpecialId] = useState<string | null>(
    () => defaultMilestoneRef?.milestone.special.special_id ?? null
  );
  const [selectedEraId, setSelectedEraId] = useState<string>('all');

  useEffect(() => {
    const exists = lineageTracks.some((track) =>
      track.milestones.some((m) => m.special.special_id === selectedLineageSpecialId)
    );
    if (!exists) {
      setSelectedLineageSpecialId(defaultMilestoneRef?.milestone.special.special_id ?? null);
    }
  }, [defaultMilestoneRef, lineageTracks, selectedLineageSpecialId]);

  const selectedLineage = useMemo(() => {
    if (selectedLineageSpecialId) {
      for (const track of lineageTracks) {
        const match = track.milestones.find(
          (m) => m.special.special_id === selectedLineageSpecialId
        );
        if (match) return { track, milestone: match };
      }
    }
    return defaultMilestoneRef;
  }, [defaultMilestoneRef, lineageTracks, selectedLineageSpecialId]);

  const selectedOrderedArc = useMemo(() => {
    if (!selectedLineage) return [];
    const { special } = selectedLineage.milestone;
    const spEpisodes = getEpisodesForSpecial(special.special_id, dataset);
    return buildOrderedSpecialArc(special, spEpisodes, dataset);
  }, [dataset, selectedLineage]);

  const selectedLineagePlan = useMemo(() => {
    if (!selectedLineage) return null;
    const { special, entryEpisode } = selectedLineage.milestone;
    if (selectedOrderedArc.length >= 2) {
      const isReverseOrder = Boolean(
        special.playlist_id &&
          getPlaylistById(special.playlist_id, dataset)?.is_reverse_order
      );
      return buildSpecialLinkPlan(special, selectedOrderedArc, { urlMode, isReverseOrder });
    }
    return buildEpisodeLinkPlan(entryEpisode, { urlMode });
  }, [dataset, selectedLineage, selectedOrderedArc, urlMode]);

  const selectedThumb = useMemo(() => {
    if (!selectedLineage) return null;
    return getEpisodeThumbnailUrls(selectedLineage.milestone.entryEpisode);
  }, [selectedLineage]);

  const arcPreviewFrames = useMemo(() => {
    if (selectedOrderedArc.length < 2) return [];
    return selectedOrderedArc.slice(0, 4).map((ep) => ({
      episode: ep,
      thumb: getEpisodeThumbnailUrls(ep),
    }));
  }, [selectedOrderedArc]);

  const safePositionsByTrack = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const track of lineageTracks) {
      map.set(track.id, computeSafeTrackPositions(track.milestones));
    }
    return map;
  }, [lineageTracks]);

  const contactItems = useMemo(
    () => buildContactSheetItems(dataset, selectedEraId === 'all' ? undefined : selectedEraId, 12),
    [dataset, selectedEraId]
  );

  return (
    <div className="space-y-10">
      {/* Part A: 4 Signature Lineages */}
      <div data-testid="atlas-lineage-tracks" className="space-y-4">
        <div className="space-y-1.5 max-w-[740px]">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-[#808080]">
            04 · SIGNATURE LINEAGES & CONTACT SHEET
          </p>
          <h3 className="text-[18px] sm:text-[22px] font-black text-[#F5F2EB] tracking-tight leading-snug break-keep">
            가요제 · 추격전 · 무한상사 · 장기 프로젝트, 13년을 관통한 4대 연작 계보
          </h3>
          <p className="text-[13px] text-[#B3B3B3] leading-relaxed break-keep">
            각 계보의 타임라인 점을 누르면 대표 장면과 연속 회차 스틸을 미리 보고 1화부터 바로 재생할 수 있습니다.
          </p>
        </div>

        {/* Unified 2005–2018 Desktop Axis Header */}
        <div className="hidden sm:flex items-center gap-4 text-[10.5px] text-[#808080] tabular-nums pt-1">
          <div className="w-[155px] lg:w-[190px] shrink-0 font-semibold text-[#B3B3B3]">
            연작 계보
          </div>
          <div className="flex-1 px-4">
            <div className="relative h-5 border-b border-[rgba(245,242,235,0.14)]">
              {AXIS_TICKS.map((tick) => (
                <span
                  key={tick.year}
                  className="absolute bottom-1 -translate-x-1/2 whitespace-nowrap"
                  style={{ left: `${Math.max(4, Math.min(96, tick.pct))}%` }}
                >
                  {tick.year}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* 4 Hairline Tracks (no card-in-card borders) */}
        <div className="divide-y divide-[rgba(245,242,235,0.08)] border-t border-b border-[rgba(245,242,235,0.10)]">
          {lineageTracks.map((track) => {
            const safePosMap = safePositionsByTrack.get(track.id);
            return (
              <div
                key={track.id}
                data-testid={`atlas-lineage-track-${track.id}`}
                className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 py-3.5 px-1 sm:px-2 hover:bg-[#181818]/45 transition-colors"
              >
                <div className="sm:w-[155px] lg:w-[190px] shrink-0 space-y-0.5">
                  <div className="flex items-baseline justify-between sm:justify-start gap-2">
                    <span className="text-[13px] font-extrabold text-[#F5F2EB]">
                      {track.labelKo}
                    </span>
                    <span className="text-[11px] font-semibold text-[#808080] tabular-nums">
                      {track.milestones.length}편
                    </span>
                  </div>
                  <p className="text-[11px] text-[#808080] leading-snug line-clamp-2 break-keep">
                    {track.descriptionKo}
                  </p>
                </div>

                {/* Mobile horizontal snap-scroll timeline rail (<640px) vs Desktop proportional axis (>=640px) */}
                <div className="flex-1 min-w-0 sm:px-4">
                  <div className="relative flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory py-1.5 sm:py-0 sm:overflow-visible sm:block sm:h-[84px]">
                    {/* Mobile 1px hairline track */}
                    <div
                      aria-hidden="true"
                      className="sm:hidden absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-[rgba(245,242,235,0.14)] pointer-events-none"
                    />
                    {/* Desktop 1px Hairline Axis Track */}
                    <div
                      aria-hidden="true"
                      className="hidden sm:block absolute inset-x-0 top-1/2 -translate-y-1/2 h-px bg-[rgba(245,242,235,0.18)]"
                    />

                    {track.milestones.map((m, idx) => {
                      const isSelected =
                        selectedLineage?.milestone.special.special_id === m.special.special_id;
                      const isUnavailable =
                        m.special.availability_status === 'unavailable_on_youtube';
                      const clampedPct =
                        safePosMap?.get(m.special.special_id) ??
                        Math.max(2.5, Math.min(97.5, m.positionPct));
                      const shortYear = `'${String(m.year).slice(2)}`;
                      const calloutHorizontalClass =
                        clampedPct < 16
                          ? 'translate-x-0'
                          : clampedPct > 84
                            ? '-translate-x-full'
                            : '-translate-x-1/2';

                      let minSameLaneGap = 100;
                      for (let j = 0; j < track.milestones.length; j += 1) {
                        if (j === idx) continue;
                        const other = track.milestones[j];
                        if (other.lane === m.lane) {
                          const otherPos =
                            safePosMap?.get(other.special.special_id) ?? other.positionPct;
                          minSameLaneGap = Math.min(
                            minSameLaneGap,
                            Math.abs(otherPos - clampedPct)
                          );
                        }
                      }
                      const selectedIdInTrack =
                        track.milestones.find(
                          (item) =>
                            item.special.special_id ===
                            selectedLineage?.milestone.special.special_id
                        );
                      const selectedPctInTrack = selectedIdInTrack
                        ? (safePosMap?.get(selectedIdInTrack.special.special_id) ??
                          Math.max(2.5, Math.min(97.5, selectedIdInTrack.positionPct)))
                        : null;
                      const nearSelectedCallout =
                        selectedIdInTrack !== undefined &&
                        selectedPctInTrack !== null &&
                        selectedIdInTrack.lane === m.lane &&
                        Math.abs(selectedPctInTrack - clampedPct) < 14;

                      const showDesktopYearLabel =
                        minSameLaneGap >= 6.5 && !isSelected && !nearSelectedCallout;

                      return (
                        <div key={m.special.special_id} className="contents">
                          {showDesktopYearLabel && (
                            <span
                              aria-hidden="true"
                              style={{ left: `${clampedPct}%` }}
                              className={`hidden xl:block pointer-events-none absolute -translate-x-1/2 whitespace-nowrap text-[9.5px] leading-none tabular-nums select-none ${
                                m.lane === 0 ? 'top-0.5' : 'bottom-0.5'
                              } text-[#808080]`}
                            >
                              {shortYear}
                            </span>
                          )}

                          {/* Desktop Sibling Clamped Callout Badge (strictly outside <button>) */}
                          {isSelected && (
                            <span
                              aria-hidden="true"
                              data-testid={`atlas-lineage-callout-${m.special.special_id}`}
                              style={{ left: `${clampedPct}%` }}
                              className={`hidden sm:inline-flex items-center gap-1 pointer-events-none absolute z-30 ${calloutHorizontalClass} ${
                                m.lane === 0 ? '-top-1' : '-bottom-1'
                              } px-1.5 py-0.5 rounded-[2px] bg-[#F5F2EB] text-[#141414] text-[10px] font-extrabold whitespace-nowrap shadow-sm tabular-nums`}
                            >
                              <span className="text-[#E50914]">{shortYear}</span>
                              <span className="max-w-[140px] truncate">{m.special.title_ko}</span>
                            </span>
                          )}

                          <button
                            type="button"
                            data-testid={`atlas-lineage-node-${m.special.special_id}`}
                            aria-pressed={isSelected}
                            aria-label={`${track.labelKo} · ${m.year}년 ${m.special.title_ko}`}
                            title={`${m.year} · ${m.special.title_ko} (${m.special.episode_count}화)`}
                            onClick={() => setSelectedLineageSpecialId(m.special.special_id)}
                            style={{ left: `${clampedPct}%` }}
                            className={`group relative z-10 snap-start shrink-0 inline-flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-[11px] transition-colors cursor-pointer focus:outline-none sm:absolute sm:-translate-x-1/2 sm:w-3 sm:h-3 sm:p-0 sm:rounded-full sm:justify-center ${
                              m.lane === 0 ? 'sm:top-[16px]' : 'sm:bottom-[16px]'
                            } ${
                              isSelected
                                ? 'bg-[#F5F2EB] text-[#141414] font-extrabold sm:bg-[#E50914] sm:ring-2 sm:ring-[#F5F2EB] sm:scale-110 sm:z-20'
                                : 'bg-[#141414] text-[#D2D2D2] border border-[rgba(245,242,235,0.20)] sm:border-[rgba(245,242,235,0.34)] hover:border-[#F5F2EB] hover:text-white'
                            }`}
                          >
                            {/* Desktop 1px stem connecting circular marker to center hairline */}
                            <span
                              aria-hidden="true"
                              className={`hidden sm:block absolute left-1/2 -translate-x-1/2 w-px h-[10px] pointer-events-none ${
                                m.lane === 0 ? 'top-full' : 'bottom-full'
                              } ${
                                isSelected ? 'bg-[#F5F2EB]' : 'bg-[rgba(245,242,235,0.26)]'
                              }`}
                            />
                            <span
                              aria-hidden="true"
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isSelected
                                  ? 'bg-[#E50914] sm:bg-[#F5F2EB]'
                                  : isUnavailable
                                    ? 'bg-[#666666]'
                                    : 'bg-[#F5C518]'
                              }`}
                            />
                            <span className="sm:hidden tabular-nums text-[10px] font-bold shrink-0">
                              {shortYear}
                            </span>
                            <span className="sm:hidden whitespace-nowrap">
                              {m.special.title_ko}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Inline Lineage Detail Strip (hairline framing, no #181818 card box) */}
        {selectedLineage && (
          <div
            data-testid="atlas-lineage-detail"
            className="border-b border-[rgba(245,242,235,0.10)] py-4 space-y-4"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
                {selectedThumb && (
                  <button
                    type="button"
                    onClick={() => onOpenDetail(selectedLineage.milestone.entryEpisode)}
                    aria-label={`${selectedLineage.milestone.special.title_ko} 상세 보기`}
                    className="w-full sm:w-44 shrink-0 block focus:outline-none cursor-pointer"
                  >
                    <ThumbnailImage
                      key={selectedLineage.milestone.entryEpisode.episode_id}
                      thumbnailUrl={selectedThumb.thumbnailUrl}
                      hqThumbnailUrl={selectedThumb.hqThumbnailUrl}
                      alt={selectedLineage.milestone.special.title_ko}
                      badge={`${selectedLineage.milestone.special.episode_count}화`}
                      placeholderTitle={selectedLineage.milestone.special.title_ko}
                      placeholderSubtitle={selectedLineage.milestone.special.start_date}
                      formatId={selectedLineage.milestone.special.ontology.format[0]}
                      eraId={selectedLineage.milestone.special.era_id}
                    />
                  </button>
                )}

                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#B3B3B3] tabular-nums">
                    <span className="px-1.5 py-0.5 rounded-[2px] bg-[#242424] text-[#F5F2EB] font-bold text-[10.5px]">
                      {selectedLineage.track.labelKo}
                    </span>
                    <span>
                      {selectedLineage.milestone.special.start_date}
                      {selectedLineage.milestone.special.end_date !==
                      selectedLineage.milestone.special.start_date
                        ? ` ~ ${selectedLineage.milestone.special.end_date}`
                        : ''}
                    </span>
                    <span aria-hidden="true" className="text-[#808080]">
                      ·
                    </span>
                    <span>{selectedLineage.milestone.special.episode_count}화</span>
                    <AvailabilityBadge
                      status={selectedLineage.milestone.special.availability_status}
                    />
                  </div>

                  <p className="text-[16px] sm:text-[18px] font-black text-[#F5F2EB] break-keep">
                    {selectedLineage.milestone.special.title_ko}
                  </p>

                  {selectedLineage.milestone.special.summary_ko && (
                    <p className="text-[12px] text-[#B3B3B3] line-clamp-2 break-keep">
                      {selectedLineage.milestone.special.summary_ko}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="atlas-lineage-detail-btn"
                  onClick={() => onOpenDetail(selectedLineage.milestone.entryEpisode)}
                  className="min-h-[38px] px-3.5 rounded-[4px] bg-[#242424] hover:bg-[#323232] text-[#F5F2EB] text-[12px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span>상세 보기</span>
                </button>

                {selectedLineagePlan &&
                selectedLineagePlan.isAvailable &&
                selectedLineagePlan.primaryUrl ? (
                  selectedLineagePlan.batches.length > 1 ? (
                    <button
                      type="button"
                      data-testid="atlas-lineage-play-btn"
                      onClick={() =>
                        onOpenQueueSheet(
                          selectedLineagePlan,
                          selectedLineage.milestone.special.title_ko
                        )
                      }
                      className="min-h-[38px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>1화부터 바로 재생</span>
                    </button>
                  ) : (
                    <a
                      href={selectedLineagePlan.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="atlas-lineage-play-btn"
                      className="min-h-[38px] px-4 rounded-[4px] bg-[#E50914] hover:bg-[#F6121D] text-white text-[12px] font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>1화부터 바로 재생</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  )
                ) : (
                  <span className="min-h-[38px] px-3.5 rounded-[4px] bg-[#222222] text-[#808080] text-[12px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Tv className="w-3.5 h-3.5" />
                    <span>원본 미등록</span>
                  </span>
                )}
              </div>
            </div>

            {/* Multi-Episode Arc Preview Frames */}
            {arcPreviewFrames.length >= 2 && (
              <div className="pt-3 border-t border-[rgba(245,242,235,0.08)] space-y-2">
                <p className="text-[11px] font-bold text-[#808080] tabular-nums">
                  연작 회차 미리보기 ({selectedOrderedArc.length}부작 중 앞 {arcPreviewFrames.length}화)
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {arcPreviewFrames.map(({ episode: arcEp, thumb }, idx) => (
                    <button
                      key={arcEp.episode_id}
                      type="button"
                      onClick={() => onOpenDetail(arcEp)}
                      className="group text-left focus:outline-none cursor-pointer space-y-1"
                    >
                      <ThumbnailImage
                        thumbnailUrl={thumb.thumbnailUrl}
                        hqThumbnailUrl={thumb.hqThumbnailUrl}
                        alt={arcEp.title_ko}
                        badge={`${idx + 1}부`}
                        placeholderTitle={arcEp.title_ko}
                        formatId={arcEp.ontology.format[0]}
                        eraId={arcEp.era_id}
                      />
                      <p className="text-[11px] text-[#B3B3B3] group-hover:text-[#F5F2EB] truncate tabular-nums transition-colors">
                        {idx + 1}부 · {arcEp.title_ko}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Part B: Visual Film Contact Sheet */}
      <div data-testid="atlas-contact-sheet" className="space-y-4 pt-2">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-[16px] sm:text-[18px] font-extrabold text-[#F5F2EB] tracking-tight">
              시대별 장면 컨택트 시트
            </h4>
            <p className="text-[12px] text-[#808080] break-keep">
              시대를 고르면 즉시 재생 가능한 대표 장면 12컷을 시간순 필름 시트로 펼쳐 봅니다.
            </p>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              aria-pressed={selectedEraId === 'all'}
              onClick={() => setSelectedEraId('all')}
              className={`shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                selectedEraId === 'all'
                  ? 'bg-[#F5F2EB] text-[#141414]'
                  : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
              }`}
            >
              전체
            </button>
            {dataset.eras.map((era) => {
              const isSelected = selectedEraId === era.era_id;
              return (
                <button
                  key={era.era_id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedEraId(era.era_id)}
                  className={`shrink-0 px-2.5 py-1.5 rounded-[3px] text-[11.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#E50914] text-white'
                      : 'border border-[rgba(245,242,235,0.12)] text-[#B3B3B3] hover:text-[#F5F2EB]'
                  }`}
                >
                  {era.short_label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 35mm Darkroom Negative Film Contact Sheet (max 12 frames) */}
        <div className="bg-[#0D0D0D] border-t border-b border-[rgba(245,242,235,0.14)] p-2.5 sm:p-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {contactItems.map((ep, idx) => {
              const thumb = getEpisodeThumbnailUrls(ep);
              const plan = buildEpisodeLinkPlan(ep, { urlMode });
              const year = ep.air_date.slice(0, 4);
              const frameNo = `#${String(idx + 1).padStart(2, '0')}`;

              return (
                <article
                  key={ep.episode_id}
                  className="group bg-[#141414] border border-[rgba(245,242,235,0.08)] hover:border-[rgba(245,242,235,0.28)] transition-colors flex flex-col justify-between"
                >
                  <div>
                    {/* Top 35mm Film Edge Sprocket Bar */}
                    <div className="flex items-center justify-between px-2 py-1 border-b border-[rgba(245,242,235,0.08)] bg-[#0A0A0A] text-[10px] text-[#808080] font-mono tabular-nums">
                      <span className="font-bold text-[#F5C518]">{frameNo}</span>
                      <div aria-hidden="true" className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1 rounded-[0.5px] bg-[rgba(245,242,235,0.18)]" />
                        <span className="w-1.5 h-1 rounded-[0.5px] bg-[rgba(245,242,235,0.18)]" />
                        <span className="w-1.5 h-1 rounded-[0.5px] bg-[rgba(245,242,235,0.18)]" />
                      </div>
                      <span>{year}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenDetail(ep)}
                      aria-label={`${ep.title_ko} 상세 보기`}
                      className="w-full block text-left focus:outline-none cursor-pointer relative"
                    >
                      <ThumbnailImage
                        thumbnailUrl={thumb.thumbnailUrl}
                        hqThumbnailUrl={thumb.hqThumbnailUrl}
                        alt={ep.title_ko}
                        badge={`${ep.global_number}화`}
                        placeholderTitle={ep.title_ko}
                        placeholderSubtitle={ep.air_date}
                        formatId={ep.ontology.format[0]}
                        eraId={ep.era_id}
                      />
                    </button>

                    <div className="px-2.5 pt-2 pb-1 space-y-0.5 min-w-0">
                      <p className="text-[10.5px] text-[#808080] tabular-nums truncate">
                        통산 {ep.global_number}화 · {ep.air_date}
                      </p>
                      <h5 className="text-[12.5px] font-bold text-[#F5F2EB] leading-snug line-clamp-1 break-keep">
                        {ep.title_ko}
                      </h5>
                    </div>
                  </div>

                  {/* Bottom Action + Film Sprocket Strip */}
                  <div className="px-2.5 pb-2 pt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(ep)}
                      className="min-h-[30px] px-2 rounded-[2px] border border-[rgba(245,242,235,0.14)] hover:border-[rgba(245,242,235,0.35)] text-[#F5F2EB] text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Info className="w-3 h-3" />
                      <span>상세</span>
                    </button>

                    {plan.isAvailable && plan.primaryUrl && (
                      plan.batches.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => onOpenQueueSheet(plan, ep.title_ko)}
                          className="flex-1 min-w-0 min-h-[30px] px-2 rounded-[2px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current shrink-0" />
                          <span>재생</span>
                        </button>
                      ) : (
                        <a
                          href={plan.primaryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-w-0 min-h-[30px] px-2 rounded-[2px] bg-[#F5F2EB] hover:bg-white text-[#141414] text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current shrink-0" />
                          <span>재생</span>
                        </a>
                      )
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default LineageContactAtlas;
