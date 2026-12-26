import type { ArchiveDataset, AvailabilityStatus, Episode, Era, Special, WatchState } from '../types/archive';
import { getEpisodeById, getEpisodesForSpecial, getSpecialById } from './dataLoader';
import { getEpisodeWatchStatus } from './watchStore';
import { getPartOrdinalInfo, getSortedOriginalParts, type PartOrdinalInfo } from './youtubeLinker';

export { getPartOrdinalInfo, type PartOrdinalInfo };

export interface SeriesEntryResolution {
  special: Special;
  orderedArc: Episode[];
  firstEpisode: Episode | undefined;
  entryEpisode: Episode | undefined;
  entryPartIndex: number | undefined;
  watchedCount: number;
  totalCount: number;
  inProgressEpisode: Episode | undefined;
  resumeEpisode: Episode | undefined;
  resumeOrdinal: number | null;
  hasStarted: boolean;
  isColdStart: boolean;
  activeEpisode: Episode | undefined;
  isMultiPart: boolean;
  isEntryPlayable: boolean;
  isEntryOriginalFull: boolean;
}

export interface SeriesEntryUnit {
  kind: 'special' | 'episode';
  id: string;
  special?: Special;
  orderedArc: Episode[];
  entryEpisode: Episode;
  resolution?: SeriesEntryResolution;
}

export function isOriginalFullPlayable(status: AvailabilityStatus): boolean {
  return status === 'full_available' || status === 'segmented_only';
}

export function isAnyPlayableStatus(status: AvailabilityStatus): boolean {
  return status !== 'unavailable_on_youtube';
}

export function buildOrderedSpecialArc(
  special: Special,
  specialEpisodes: Episode[],
  dataset?: ArchiveDataset
): Episode[] {
  const seen = new Set<string>();
  const sorted: Episode[] = [];

  for (const ep of [...specialEpisodes].sort((a, b) => a.global_number - b.global_number)) {
    if (!seen.has(ep.episode_id)) {
      seen.add(ep.episode_id);
      sorted.push(ep);
    }
  }

  if (special.entry_episode_id) {
    const entryEp =
      sorted.find((ep) => ep.episode_id === special.entry_episode_id) ??
      getEpisodeById(special.entry_episode_id, dataset);
    if (entryEp) {
      return [entryEp, ...sorted.filter((ep) => ep.episode_id !== entryEp.episode_id)];
    }
  }

  return sorted;
}

export function resolveSpecialEntry(
  special: Special,
  specialEpisodes: Episode[],
  watchState: WatchState,
  dataset?: ArchiveDataset
): SeriesEntryResolution {
  const orderedArc = buildOrderedSpecialArc(special, specialEpisodes, dataset);
  const firstEpisode = orderedArc[0];
  const entryParts = firstEpisode ? getSortedOriginalParts(firstEpisode) : [];
  const entryPartIndex = entryParts[0]?.part_index;

  let watchedCount = 0;
  let inProgressEpisode: Episode | undefined;
  let firstUnwatchedOrInProgress: Episode | undefined;
  let firstUnwatchedOrInProgressIdx = -1;

  for (let idx = 0; idx < orderedArc.length; idx += 1) {
    const ep = orderedArc[idx];
    const status = getEpisodeWatchStatus(watchState, ep.episode_id);
    if (status === 'watched') {
      watchedCount += 1;
    } else {
      if (!inProgressEpisode && status === 'in_progress') {
        inProgressEpisode = ep;
      }
      if (!firstUnwatchedOrInProgress) {
        firstUnwatchedOrInProgress = ep;
        firstUnwatchedOrInProgressIdx = idx;
      }
    }
  }

  const hasStarted = watchedCount > 0 || Boolean(inProgressEpisode);
  const isColdStart = !hasStarted;
  const resumeEpisode = hasStarted ? firstUnwatchedOrInProgress : undefined;
  const resumeOrdinal =
    resumeEpisode && firstUnwatchedOrInProgressIdx >= 0
      ? firstUnwatchedOrInProgressIdx + 1
      : null;
  const activeEpisode = isColdStart ? firstEpisode : (resumeEpisode ?? firstEpisode);

  const isEntryOriginalFull = Boolean(
    firstEpisode && isOriginalFullPlayable(firstEpisode.youtube.availability_status)
  );
  const isEntryPlayable = Boolean(
    firstEpisode &&
      isAnyPlayableStatus(firstEpisode.youtube.availability_status) &&
      (entryParts.length > 0 || Boolean(firstEpisode.youtube.episode_playlist_id))
  );

  return {
    special,
    orderedArc,
    firstEpisode,
    entryEpisode: firstEpisode,
    entryPartIndex,
    watchedCount,
    totalCount: orderedArc.length,
    inProgressEpisode,
    resumeEpisode,
    resumeOrdinal,
    hasStarted,
    isColdStart,
    activeEpisode,
    isMultiPart: orderedArc.length >= 2 || special.episode_count >= 2,
    isEntryPlayable,
    isEntryOriginalFull,
  };
}

export function resolveEpisodeSeriesEntry(
  episode: Episode,
  dataset: ArchiveDataset,
  watchState: WatchState
): SeriesEntryResolution | null {
  if (!episode.special_id) return null;
  const special = getSpecialById(episode.special_id, dataset);
  if (!special) return null;
  const spEpisodes = getEpisodesForSpecial(special.special_id, dataset);
  return resolveSpecialEntry(special, spEpisodes, watchState, dataset);
}

export function buildSeriesEntryUnits(
  dataset: ArchiveDataset,
  watchState: WatchState,
  options: { requireEntryOriginalFull?: boolean; excludeCompleted?: boolean } = {}
): SeriesEntryUnit[] {
  const requireEntryOriginalFull = options.requireEntryOriginalFull ?? true;
  const excludeCompleted = options.excludeCompleted ?? true;

  const units: SeriesEntryUnit[] = [];
  const coveredEpisodeIds = new Set<string>();

  for (const special of dataset.specials) {
    const spEpisodes = getEpisodesForSpecial(special.special_id, dataset);
    if (spEpisodes.length === 0) continue;

    // Single-episode specials go through the standalone unit path to preserve 1:1 ordering without duplicates
    if (special.episode_count <= 1 && spEpisodes.length <= 1 && !special.entry_episode_id) {
      continue;
    }

    const resolution = resolveSpecialEntry(special, spEpisodes, watchState, dataset);
    const entryEp = resolution.entryEpisode;
    if (!entryEp) continue;

    for (const ep of spEpisodes) {
      coveredEpisodeIds.add(ep.episode_id);
    }

    if (requireEntryOriginalFull && !resolution.isEntryOriginalFull) {
      continue;
    }

    const allWatched = resolution.orderedArc.every(
      (ep) => getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched'
    );
    if (excludeCompleted && allWatched) {
      continue;
    }

    units.push({
      kind: 'special',
      id: special.special_id,
      special,
      orderedArc: resolution.orderedArc,
      entryEpisode: entryEp,
      resolution,
    });
  }

  for (const ep of dataset.episodes) {
    if (coveredEpisodeIds.has(ep.episode_id)) continue;
    if (requireEntryOriginalFull && !isOriginalFullPlayable(ep.youtube.availability_status)) {
      continue;
    }
    if (excludeCompleted && getEpisodeWatchStatus(watchState, ep.episode_id) === 'watched') {
      continue;
    }

    const special = ep.special_id ? getSpecialById(ep.special_id, dataset) : undefined;
    units.push({
      kind: 'episode',
      id: ep.episode_id,
      special,
      orderedArc: [ep],
      entryEpisode: ep,
    });
  }

  units.sort((a, b) => a.entryEpisode.global_number - b.entryEpisode.global_number);
  return units;
}

export function getSpecialCastMembers(
  special: Special,
  datasetOrEpisodes: ArchiveDataset | Episode[]
): string[] {
  let orderedArc: Episode[];
  if (Array.isArray(datasetOrEpisodes)) {
    const idSet = new Set(special.episode_ids);
    if (special.entry_episode_id) {
      idSet.add(special.entry_episode_id);
    }
    const matching = datasetOrEpisodes.filter(
      (ep) => ep.special_id === special.special_id || idSet.has(ep.episode_id)
    );
    orderedArc = buildOrderedSpecialArc(special, matching);
  } else {
    const spEpisodes = getEpisodesForSpecial(special.special_id, datasetOrEpisodes);
    orderedArc = buildOrderedSpecialArc(special, spEpisodes, datasetOrEpisodes);
  }

  const seen = new Set<string>();
  const members: string[] = [];
  for (const ep of orderedArc) {
    for (const rawName of ep.cast_members ?? []) {
      const name = rawName.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        members.push(name);
      }
    }
  }
  return members;
}

export function getEraCastMembers(era: Era, episodes: Episode[]): string[] {
  const seen = new Set<string>();
  const members: string[] = [];

  for (const rawName of era.core_cast ?? []) {
    const name = rawName.trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      members.push(name);
    }
  }

  const eraEpisodes = episodes
    .filter((ep) => ep.era_id === era.era_id)
    .sort((a, b) => a.global_number - b.global_number);

  for (const ep of eraEpisodes) {
    for (const rawName of ep.cast_members ?? []) {
      const name = rawName.trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        members.push(name);
      }
    }
  }

  return members;
}
