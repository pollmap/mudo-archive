import type {
  ArchiveDataset,
  AvailabilityStatus,
  MoodPreset,
  MoodRecommendation,
  SeriesEntryUnit,
} from '../types/archive';
import { createShuffleBag } from './randomPicker';
import {
  buildSeriesEntryUnits,
  getSpecialCastMembers,
  isAnyPlayableStatus,
  isOriginalFullPlayable,
} from './seriesEntry';

export const MOOD_PRESETS: MoodPreset[] = [
  {
    id: 'all',
    label_ko: '전체 랜덤',
  },
  {
    id: 'chase',
    label_ko: '추격전',
    formatIds: ['chase'],
  },
  {
    id: 'music_festival',
    label_ko: '가요제',
    formatIds: ['music_festival'],
  },
  {
    id: 'sitcom_skit',
    label_ko: '무한상사·콩트',
    formatIds: ['sitcom_skit'],
  },
  {
    id: 'long_travel',
    label_ko: '장기·해외',
    formatIds: ['long_project', 'travel_variety'],
  },
  {
    id: 'meal_companion',
    label_ko: '밥친구 1화',
    viewingContextIds: ['meal_companion'],
  },
  {
    id: 'talk_studio',
    label_ko: '토크',
    formatIds: ['talk_studio'],
  },
  {
    id: 'doc_empathy',
    label_ko: '감동·역사',
    formatIds: ['documentary_empathy'],
    themeIds: ['history_culture'],
  },
];

export function isOriginalFullStatus(status: AvailabilityStatus): boolean {
  return isOriginalFullPlayable(status);
}

function matchesMoodPreset(unit: SeriesEntryUnit, preset: MoodPreset): boolean {
  const hasFilters =
    Boolean(preset.formatIds?.length) ||
    Boolean(preset.moodIds?.length) ||
    Boolean(preset.viewingContextIds?.length) ||
    Boolean(preset.themeIds?.length);
  if (!hasFilters) {
    return true;
  }

  const ont =
    unit.kind === 'special' && unit.special
      ? unit.special.ontology
      : unit.entryEpisode.ontology;

  if (preset.formatIds?.some((id) => ont.format.includes(id))) {
    return true;
  }
  if (preset.moodIds?.some((id) => ont.mood.includes(id))) {
    return true;
  }
  if (
    preset.viewingContextIds?.some(
      (id) => ont.viewing_context.includes(id) || unit.viewingContexts.includes(id)
    )
  ) {
    return true;
  }
  if (preset.themeIds?.some((id) => ont.themes.includes(id))) {
    return true;
  }

  return false;
}

export function getCandidatesForMood(
  dataset: ArchiveDataset,
  presetId: string,
  options: { onlyOriginalFull?: boolean } = {}
): SeriesEntryUnit[] {
  const preset = MOOD_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return [];
  }

  const onlyOriginalFull = options.onlyOriginalFull ?? true;
  const allUnits = buildSeriesEntryUnits(dataset, {
    requireEntryOriginalFull: onlyOriginalFull,
  });

  return allUnits.filter((unit) => {
    if (!onlyOriginalFull && !isAnyPlayableStatus(unit.entryEpisode.youtube.availability_status)) {
      return false;
    }
    return matchesMoodPreset(unit, preset);
  });
}

export function toMoodRecommendation(
  unit: SeriesEntryUnit,
  dataset?: ArchiveDataset
): MoodRecommendation {
  const castMembers =
    unit.castMembers.length > 0
      ? unit.castMembers
      : unit.special && dataset
        ? getSpecialCastMembers(unit.special, dataset)
        : unit.entryEpisode.cast_members;

  return {
    kind: unit.kind,
    id: unit.id,
    title_ko: unit.title_ko,
    summary_ko: unit.summary_ko,
    availability_status: unit.availability_status,
    special: unit.special,
    orderedArc: unit.orderedArc,
    entryEpisode: unit.entryEpisode,
    yearLabel: unit.yearLabel,
    castMembers,
    unit,
  };
}

export function pickMoodRecommendations(
  dataset: ArchiveDataset,
  presetId: string,
  options: { limit?: number; onlyOriginalFull?: boolean; rng?: () => number } = {}
): MoodRecommendation[] {
  const limit = options.limit ?? 6;
  const candidates = getCandidatesForMood(dataset, presetId, {
    onlyOriginalFull: options.onlyOriginalFull,
  });
  if (candidates.length === 0 || !Number.isFinite(limit) || limit <= 0) {
    return [];
  }

  const bag = createShuffleBag(candidates, options.rng);
  return bag.drawMany(limit).map((unit) => toMoodRecommendation(unit, dataset));
}
