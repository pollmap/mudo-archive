import { createElement } from 'react';
import type { AvailabilityStatus, Episode, OntologyConfig } from '../types/archive';

export const AVAILABILITY_META: Record<
  AvailabilityStatus,
  { label: string; color: string; bg: string; border: string }
> = {
  full_available: {
    label: '원본 완편',
    color: '#46D369',
    bg: 'rgba(70, 211, 105, 0.14)',
    border: 'rgba(70, 211, 105, 0.32)',
  },
  segmented_only: {
    label: '분할 재생목록',
    color: '#60A5FA',
    bg: 'rgba(96, 165, 250, 0.14)',
    border: 'rgba(96, 165, 250, 0.32)',
  },
  partial_available: {
    label: '부분 업로드',
    color: '#F5C518',
    bg: 'rgba(245, 197, 24, 0.14)',
    border: 'rgba(245, 197, 24, 0.32)',
  },
  unavailable_on_youtube: {
    label: 'YouTube 미업로드',
    color: '#9CA3AF',
    bg: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.16)',
  },
};

export function formatDurationKo(totalSec: number): string {
  if (!totalSec || totalSec <= 0) return '';
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${mins}분`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs}시간 ${rem}분` : `${hrs}시간`;
}

export function formatEpisodeNumberLabel(episode: Episode): string {
  if (episode.season_number === 1) {
    return `1기 ${episode.episode_number}화 · 통산 ${episode.global_number}화`;
  }
  if (episode.season_number === 2) {
    return `2기 ${episode.episode_number}화 · 통산 ${episode.global_number}화`;
  }
  return `본편 ${episode.episode_number}회 · 통산 ${episode.global_number}화`;
}

export function buildOntologyLabelMap(ontology: OntologyConfig): Map<string, string> {
  const map = new Map<string, string>();
  const groups = [
    ontology.axes.format,
    ontology.axes.themes,
    ontology.axes.members_focus,
    ontology.axes.mood,
    ontology.axes.viewing_context,
    ontology.axes.intensity,
  ];
  for (const group of groups) {
    for (const item of group) {
      map.set(item.id, item.label_ko);
    }
  }
  return map;
}

export function AvailabilityBadge({ status }: { status: AvailabilityStatus }) {
  const meta = AVAILABILITY_META[status];
  return createElement(
    'span',
    {
      className:
        'inline-flex items-center px-2 py-0.5 rounded-[4px] text-[11px] font-bold border whitespace-nowrap',
      style: {
        color: meta.color,
        backgroundColor: meta.bg,
        borderColor: meta.border,
      },
    },
    meta.label
  );
}
