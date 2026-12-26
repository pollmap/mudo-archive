import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, CircleDot, GitBranch, Layers } from 'lucide-react';
import type {
  ArchiveDataset,
  AvailabilityStatus,
  Episode,
  Special,
  WatchState,
} from '../types/archive';
import {
  getEntryEpisodeForSpecial,
  getEpisodesForSpecial,
  getSpecialById,
} from '../lib/dataLoader';
import { buildOrderedSpecialArc } from '../lib/seriesEntry';
import { getEpisodeWatchStatus } from '../lib/watchStore';

interface SpecialArcVisualizerProps {
  special: Special;
  dataset: ArchiveDataset;
  watchState: WatchState;
  activeEpisodeId?: string;
  onSelectEpisode: (episode: Episode) => void;
  onSelectSpecial?: (special: Special) => void;
  compact?: boolean;
}

const AVAILABILITY_DOT_COLOR: Record<AvailabilityStatus, string> = {
  full_available: '#147A4B',
  segmented_only: '#1D4ED8',
  partial_available: '#FFCB05',
  unavailable_on_youtube: '#9CA3AF',
};

const AVAILABILITY_SHORT_LABEL: Record<AvailabilityStatus, string> = {
  full_available: '완편',
  segmented_only: '분할',
  partial_available: '부분',
  unavailable_on_youtube: '미등록',
};

export default function SpecialArcVisualizer({
  special,
  dataset,
  watchState,
  activeEpisodeId,
  onSelectEpisode,
  onSelectSpecial,
  compact = false,
}: SpecialArcVisualizerProps) {
  const [selectedChapterId, setSelectedChapterId] = useState<string>('all');

  const orderedArc = useMemo(() => {
    const spEps = getEpisodesForSpecial(special.special_id, dataset);
    return buildOrderedSpecialArc(special, spEps, dataset);
  }, [special, dataset]);

  const chapters = special.sub_arc_chapters ?? [];

  const visibleArcItems = useMemo(() => {
    const withOrdinal = orderedArc.map((ep, idx) => ({
      ep,
      ordinal: idx + 1,
      isCoAiredEntry: ep.special_id !== special.special_id,
    }));

    if (selectedChapterId === 'all' || chapters.length === 0) {
      return withOrdinal;
    }
    const chapter = chapters.find((ch) => ch.chapter_id === selectedChapterId);
    if (!chapter) return withOrdinal;
    const epIdSet = new Set(chapter.episode_ids);
    return withOrdinal.filter((item) => epIdSet.has(item.ep.episode_id));
  }, [orderedArc, selectedChapterId, chapters, special.special_id]);

  const activeChapter = useMemo(
    () => chapters.find((ch) => ch.chapter_id === selectedChapterId) ?? null,
    [chapters, selectedChapterId]
  );

  // Build Series Lineage Chain: predecessors -> [current] -> co-aired / sequels / related
  const lineage = useMemo(() => {
    const prevList: Special[] = [];
    const seenIds = new Set<string>([special.special_id]);

    for (const candidate of dataset.specials) {
      if (candidate.special_id === special.special_id) continue;
      if (candidate.sequel_special_ids?.includes(special.special_id)) {
        if (!seenIds.has(candidate.special_id)) {
          seenIds.add(candidate.special_id);
          prevList.push(candidate);
        }
      }
    }

    const coAiredList: Special[] = [];
    for (const id of special.co_aired_special_ids ?? []) {
      if (seenIds.has(id)) continue;
      const sp = getSpecialById(id, dataset);
      if (sp) {
        seenIds.add(id);
        coAiredList.push(sp);
      }
    }

    const nextList: Special[] = [];
    for (const id of special.sequel_special_ids ?? []) {
      if (seenIds.has(id)) continue;
      const sp = getSpecialById(id, dataset);
      if (sp) {
        seenIds.add(id);
        nextList.push(sp);
      }
    }

    const relatedList: Special[] = [];
    for (const id of special.related_special_ids ?? []) {
      if (seenIds.has(id)) continue;
      const sp = getSpecialById(id, dataset);
      if (sp) {
        seenIds.add(id);
        if (sp.end_date < special.start_date && prevList.length === 0) {
          prevList.push(sp);
        } else {
          relatedList.push(sp);
        }
      }
    }

    return {
      prevList: prevList.slice(0, 3),
      coAiredList: coAiredList.slice(0, 2),
      nextList: [...nextList, ...relatedList].slice(0, 4),
    };
  }, [dataset, special]);

  const handleJumpToSpecial = (target: Special) => {
    if (onSelectSpecial) {
      onSelectSpecial(target);
      return;
    }
    const entryEp = getEntryEpisodeForSpecial(target, dataset);
    if (entryEp) {
      onSelectEpisode(entryEp);
    }
  };

  const watchedInArc = orderedArc.filter(
    (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched'
  ).length;

  const hasLineage =
    lineage.prevList.length > 0 ||
    lineage.coAiredList.length > 0 ||
    lineage.nextList.length > 0;

  return (
    <div
      data-testid={`special-arc-viz-${special.special_id}`}
      className={`rounded-xl border border-[#E4DFD3] bg-[#FAF8F2] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <GitBranch className="w-3.5 h-3.5 text-[#231F20] shrink-0" />
          <span className="text-[12px] font-bold text-[#231F20] truncate">
            특집 아크 · 1~{orderedArc.length}화 타임라인
          </span>
        </div>
        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-white border border-[#E4DFD3] text-[#231F20] tabular-nums shrink-0">
          {watchedInArc}/{orderedArc.length}화 완료
        </span>
      </div>

      {/* Optional Sub-Arc Chapters (for long seasonal specials like S1/S2) */}
      {chapters.length > 0 && (
        <div className="space-y-1.5" data-testid={`special-sub-chapters-${special.special_id}`}>
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#665E60]">
            <Layers className="w-3 h-3 text-[#231F20]" />
            <span>세부 챕터 ({chapters.length}개 구간)</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedChapterId('all')}
              className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                selectedChapterId === 'all'
                  ? 'bg-[#231F20] border-[#231F20] text-white'
                  : 'bg-white border-[#E4DFD3] text-[#665E60]'
              }`}
            >
              전체 ({orderedArc.length}화)
            </button>
            {chapters.map((ch) => {
              const active = selectedChapterId === ch.chapter_id;
              return (
                <button
                  key={ch.chapter_id}
                  type="button"
                  onClick={() => setSelectedChapterId(ch.chapter_id)}
                  data-testid={`sub-chapter-btn-${ch.chapter_id}`}
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors text-left ${
                    active
                      ? 'bg-[#231F20] border-[#231F20] text-white'
                      : 'bg-white border-[#E4DFD3] text-[#231F20]'
                  }`}
                >
                  {ch.title_ko}
                </button>
              );
            })}
          </div>
          {activeChapter && (
            <p className="text-[11px] text-[#665E60] bg-white rounded-lg border border-[#E4DFD3] px-2.5 py-1.5 leading-relaxed">
              {activeChapter.summary_ko}
            </p>
          )}
        </div>
      )}

      {/* Responsive Part-by-Part Timeline Grid (320px overflow-safe) */}
      <div className="grid grid-cols-2 min-[360px]:grid-cols-3 gap-1.5">
        {visibleArcItems.map(({ ep, ordinal, isCoAiredEntry }) => {
          const watchStatus = getEpisodeWatchStatus(watchState, ep.episode_id);
          const isActive = activeEpisodeId === ep.episode_id;
          const dotColor = AVAILABILITY_DOT_COLOR[ep.youtube.availability_status];
          const shortAvail = AVAILABILITY_SHORT_LABEL[ep.youtube.availability_status];

          return (
            <button
              key={ep.episode_id}
              type="button"
              onClick={() => onSelectEpisode(ep)}
              data-testid={`arc-node-${ep.episode_id}`}
              aria-current={isActive ? 'step' : undefined}
              aria-label={`${ordinal}화 ${ep.title_ko} (${ep.air_date})`}
              className={`min-h-[52px] min-w-0 w-full px-2 py-1.5 rounded-lg border text-left transition-colors flex flex-col justify-between ${
                isActive
                  ? 'bg-[#231F20] border-[#231F20] text-white'
                  : watchStatus === 'watched'
                    ? 'bg-[#ECFDF3] border-[#ABEFC6] text-[#231F20]'
                    : watchStatus === 'in_progress'
                      ? 'bg-[#E8ECDA] border-[#231F20]/50 text-[#231F20]'
                      : 'bg-white border-[#E4DFD3] text-[#231F20] hover:border-[#231F20]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span
                  className={`text-[11px] font-extrabold tabular-nums ${
                    isActive ? 'text-[#FFCB05]' : 'text-[#231F20]'
                  }`}
                >
                  {ordinal}화
                </span>

                <div className="flex items-center gap-1">
                  {watchStatus === 'watched' ? (
                    <CheckCircle2
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-[#FFCB05]' : 'text-[#147A4B]'
                      }`}
                    />
                  ) : watchStatus === 'in_progress' ? (
                    <CircleDot
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-[#FFCB05]' : 'text-[#231F20]'
                      }`}
                    />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: dotColor }}
                      title={shortAvail}
                    />
                  )}
                </div>
              </div>

              <p
                className={`text-[10px] font-semibold truncate w-full ${
                  isActive ? 'text-white/95' : 'text-[#231F20]'
                }`}
              >
                {isCoAiredEntry ? '동시방영 1화' : `통산 ${ep.global_number}화`}
              </p>

              <span
                className={`text-[9px] tabular-nums truncate w-full ${
                  isActive ? 'text-white/75' : 'text-[#665E60]'
                }`}
              >
                {ep.air_date.slice(2)} · {shortAvail}
              </span>
            </button>
          );
        })}
      </div>

      {/* Series Lineage Chain */}
      {hasLineage && (
        <div
          data-testid={`special-lineage-${special.special_id}`}
          className="pt-2 border-t border-[#E4DFD3] space-y-1.5"
        >
          <p className="text-[11px] font-bold text-[#665E60]">계보 · 연관 특집 (누르면 1화로 이동)</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {lineage.prevList.map((prevSp) => (
              <button
                key={`prev-${prevSp.special_id}`}
                type="button"
                onClick={() => handleJumpToSpecial(prevSp)}
                data-testid={`lineage-link-${prevSp.special_id}`}
                className="min-h-[44px] px-2.5 py-1 rounded-lg bg-white border border-[#E4DFD3] hover:border-[#231F20] text-[11px] font-semibold text-[#665E60] flex items-center gap-1 max-w-full"
              >
                <span className="text-[10px] font-bold text-[#231F20] shrink-0">이전</span>
                <span className="truncate">{prevSp.title_ko}</span>
              </button>
            ))}

            {lineage.prevList.length > 0 && (
              <ArrowRight className="w-3.5 h-3.5 text-[#665E60] shrink-0" aria-hidden="true" />
            )}

            <span className="min-h-[36px] px-2.5 py-1 rounded-lg bg-[#231F20] text-white text-[11px] font-bold inline-flex items-center max-w-full">
              <span className="truncate">[현재] {special.title_ko}</span>
            </span>

            {lineage.coAiredList.map((coSp) => (
              <button
                key={`co-${coSp.special_id}`}
                type="button"
                onClick={() => handleJumpToSpecial(coSp)}
                data-testid={`lineage-link-${coSp.special_id}`}
                className="min-h-[44px] px-2.5 py-1 rounded-lg bg-[#FFF7D6] border border-[#FFCB05] text-[11px] font-semibold text-[#231F20] flex items-center gap-1 max-w-full"
              >
                <span className="text-[10px] font-extrabold text-[#B45309] shrink-0">동시방영</span>
                <span className="truncate">{coSp.title_ko}</span>
              </button>
            ))}

            {lineage.nextList.length > 0 && (
              <ArrowRight className="w-3.5 h-3.5 text-[#665E60] shrink-0" aria-hidden="true" />
            )}

            {lineage.nextList.map((nextSp) => (
              <button
                key={`next-${nextSp.special_id}`}
                type="button"
                onClick={() => handleJumpToSpecial(nextSp)}
                data-testid={`lineage-link-${nextSp.special_id}`}
                className="min-h-[44px] px-2.5 py-1 rounded-lg bg-[#E8ECDA] border border-[#231F20]/25 hover:border-[#231F20] text-[11px] font-semibold text-[#231F20] flex items-center gap-1 max-w-full"
              >
                <span className="text-[10px] font-bold text-[#231F20] shrink-0">연관</span>
                <span className="truncate">{nextSp.title_ko}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
