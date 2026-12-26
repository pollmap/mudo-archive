import type {
  ArchiveDataset,
  CoverageReport,
  Episode,
  Era,
  OntologyConfig,
  PlaylistEntry,
  Special,
  YouTubeCatalogItem,
} from '../types/archive';

interface DatasetIndex {
  episodesById: Map<string, Episode>;
  specialsById: Map<string, Special>;
  episodesBySpecialId: Map<string, Episode[]>;
  episodesByYear: Map<number, Episode[]>;
  playlistsById: Map<string, PlaylistEntry>;
  erasById: Map<string, Era>;
  catalogByVideoId: Map<string, YouTubeCatalogItem>;
}

let cachedDataset: ArchiveDataset | null = null;
let inFlightLoad: Promise<ArchiveDataset> | null = null;
const indexCache = new WeakMap<ArchiveDataset, DatasetIndex>();

function buildIndex(dataset: ArchiveDataset): DatasetIndex {
  const episodesById = new Map<string, Episode>();
  const specialsById = new Map<string, Special>();
  const episodesBySpecialId = new Map<string, Episode[]>();
  const episodesByYear = new Map<number, Episode[]>();
  const playlistsById = new Map<string, PlaylistEntry>();
  const erasById = new Map<string, Era>();
  const catalogByVideoId = new Map<string, YouTubeCatalogItem>();

  for (const era of dataset.eras) {
    erasById.set(era.era_id, era);
  }

  for (const ep of dataset.episodes) {
    episodesById.set(ep.episode_id, ep);
    const year = Number(ep.air_date.slice(0, 4));
    if (Number.isFinite(year) && year > 0) {
      const yearList = episodesByYear.get(year);
      if (yearList) {
        yearList.push(ep);
      } else {
        episodesByYear.set(year, [ep]);
      }
    }
    if (ep.special_id) {
      const list = episodesBySpecialId.get(ep.special_id);
      if (list) {
        list.push(ep);
      } else {
        episodesBySpecialId.set(ep.special_id, [ep]);
      }
    }
  }

  for (const special of dataset.specials) {
    specialsById.set(special.special_id, special);
    if (special.episode_ids.length > 0) {
      const ordered: Episode[] = [];
      for (const epId of special.episode_ids) {
        const ep = episodesById.get(epId);
        if (ep) ordered.push(ep);
      }
      if (ordered.length > 0) {
        episodesBySpecialId.set(special.special_id, ordered);
      }
    }
  }

  for (const list of episodesBySpecialId.values()) {
    list.sort((a, b) => a.global_number - b.global_number);
  }
  for (const list of episodesByYear.values()) {
    list.sort((a, b) => a.global_number - b.global_number);
  }

  for (const pl of dataset.playlists) {
    playlistsById.set(pl.playlist_id, pl);
  }

  for (const item of dataset.youtubeCatalog) {
    catalogByVideoId.set(item.video_id, item);
  }

  return {
    episodesById,
    specialsById,
    episodesBySpecialId,
    episodesByYear,
    playlistsById,
    erasById,
    catalogByVideoId,
  };
}

function getIndex(dataset?: ArchiveDataset): DatasetIndex | null {
  const target = dataset ?? cachedDataset;
  if (!target) return null;
  let idx = indexCache.get(target);
  if (!idx) {
    idx = buildIndex(target);
    indexCache.set(target, idx);
  }
  return idx;
}

function resolveBaseUrl(): string {
  const rawBase =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.BASE_URL === 'string'
      ? import.meta.env.BASE_URL
      : '/';
  return rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`데이터를 불러오지 못했습니다 (${response.status}): ${url}`);
  }
  return (await response.json()) as T;
}

export async function loadArchiveDataset(forceReload = false): Promise<ArchiveDataset> {
  if (!forceReload && cachedDataset) {
    return cachedDataset;
  }
  if (!forceReload && inFlightLoad) {
    return inFlightLoad;
  }

  const base = resolveBaseUrl();
  const dataPrefix = `${base}data`;

  inFlightLoad = (async () => {
    try {
      const [
        eras,
        ontology,
        specials,
        episodes,
        youtubeCatalog,
        playlists,
        coverageReport,
      ] = await Promise.all([
        fetchJson<Era[]>(`${dataPrefix}/eras.json`),
        fetchJson<OntologyConfig>(`${dataPrefix}/ontology.json`),
        fetchJson<Special[]>(`${dataPrefix}/specials.json`),
        fetchJson<Episode[]>(`${dataPrefix}/episodes.json`),
        fetchJson<YouTubeCatalogItem[]>(`${dataPrefix}/youtube_catalog.json`),
        fetchJson<PlaylistEntry[]>(`${dataPrefix}/playlists.json`),
        fetchJson<CoverageReport>(`${dataPrefix}/coverage_report.json`),
      ]);

      const dataset: ArchiveDataset = {
        eras,
        ontology,
        specials,
        episodes,
        youtubeCatalog,
        playlists,
        coverageReport,
      };
      cachedDataset = dataset;
      indexCache.set(dataset, buildIndex(dataset));
      return dataset;
    } finally {
      inFlightLoad = null;
    }
  })();

  return inFlightLoad;
}

export function setDatasetForTest(dataset: ArchiveDataset): void {
  cachedDataset = dataset;
  inFlightLoad = null;
  indexCache.set(dataset, buildIndex(dataset));
}

export function clearDatasetCache(): void {
  cachedDataset = null;
  inFlightLoad = null;
}

export function getDatasetSync(): ArchiveDataset | null {
  return cachedDataset;
}

export function getEpisodeById(episodeId: string, dataset?: ArchiveDataset): Episode | undefined {
  return getIndex(dataset)?.episodesById.get(episodeId);
}

export function getSpecialById(specialId: string, dataset?: ArchiveDataset): Special | undefined {
  return getIndex(dataset)?.specialsById.get(specialId);
}

export function getEpisodesForSpecial(
  specialId: string,
  dataset?: ArchiveDataset
): Episode[] {
  const found = getIndex(dataset)?.episodesBySpecialId.get(specialId);
  return found ? [...found] : [];
}

export function getPlaylistById(
  playlistId: string,
  dataset?: ArchiveDataset
): PlaylistEntry | undefined {
  return getIndex(dataset)?.playlistsById.get(playlistId);
}

export function getEraById(eraId: string, dataset?: ArchiveDataset): Era | undefined {
  return getIndex(dataset)?.erasById.get(eraId);
}

export function getYouTubeCatalogItem(
  videoId: string,
  dataset?: ArchiveDataset
): YouTubeCatalogItem | undefined {
  return getIndex(dataset)?.catalogByVideoId.get(videoId);
}

export function getEpisodesByYear(year: number, dataset?: ArchiveDataset): Episode[] {
  const found = getIndex(dataset)?.episodesByYear.get(year);
  return found ? [...found] : [];
}

export function getEntryEpisodeForSpecial(
  special: Special,
  dataset?: ArchiveDataset
): Episode | undefined {
  if (special.entry_episode_id) {
    const entry = getEpisodeById(special.entry_episode_id, dataset);
    if (entry) return entry;
  }
  const eps = getEpisodesForSpecial(special.special_id, dataset);
  return eps[0];
}
