import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
import { clearDatasetCache, getEpisodesForSpecial, setDatasetForTest } from '../lib/dataLoader';
import { buildSeriesEntryUnits, resolveSpecialEntry } from '../lib/seriesEntry';
import { recommendByTaste } from '../lib/tasteEngine';
import { createEmptyWatchState, toggleEpisodeWatched } from '../lib/watchStore';
import {
  buildSpecialLinkPlan,
  getPartOrdinalInfo,
  getSortedOriginalParts,
} from '../lib/youtubeLinker';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const ROOT_DATA_DIR = path.join(REPO_ROOT, 'data');
const PUBLIC_DATA_DIR = path.join(REPO_ROOT, 'web', 'public', 'data');

const CANONICAL_JSON_FILES = [
  'coverage_report.json',
  'episodes.json',
  'eras.json',
  'ontology.json',
  'playlists.json',
  'specials.json',
  'youtube_catalog.json',
] as const;

function readPublicJson<T>(filename: string): T {
  return JSON.parse(fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename), 'utf8')) as T;
}

describe('Black-box M1+M2 Acceptance Suite (real production JSON)', () => {
  let dataset: ArchiveDataset;
  let epById: Map<string, Episode>;
  let spById: Map<string, Special>;
  let plById: Map<string, PlaylistEntry>;

  beforeAll(() => {
    dataset = {
      eras: readPublicJson<Era[]>('eras.json'),
      ontology: readPublicJson<OntologyConfig>('ontology.json'),
      specials: readPublicJson<Special[]>('specials.json'),
      episodes: readPublicJson<Episode[]>('episodes.json'),
      youtubeCatalog: readPublicJson<YouTubeCatalogItem[]>('youtube_catalog.json'),
      playlists: readPublicJson<PlaylistEntry[]>('playlists.json'),
      coverageReport: readPublicJson<CoverageReport>('coverage_report.json'),
    };
    setDatasetForTest(dataset);

    epById = new Map(dataset.episodes.map((e) => [e.episode_id, e]));
    spById = new Map(dataset.specials.map((s) => [s.special_id, s]));
    plById = new Map(dataset.playlists.map((p) => [p.playlist_id, p]));
  });

  afterAll(() => {
    clearDatasetCache();
  });

  it('1. keeps all 7 JSON files in data/ and web/public/data/ byte-identical', () => {
    const rootFiles = fs
      .readdirSync(ROOT_DATA_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort();
    const publicFiles = fs
      .readdirSync(PUBLIC_DATA_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort();

    expect(rootFiles).toEqual([...CANONICAL_JSON_FILES].sort());
    expect(publicFiles).toEqual([...CANONICAL_JSON_FILES].sort());

    for (const filename of CANONICAL_JSON_FILES) {
      const rootBuf = fs.readFileSync(path.join(ROOT_DATA_DIR, filename));
      const publicBuf = fs.readFileSync(path.join(PUBLIC_DATA_DIR, filename));
      expect(Buffer.compare(rootBuf, publicBuf), `${filename} differs between data/ and web/public/data/`).toBe(0);
    }
  });

  it('2. verifies 616 episodes, 0 edited/live items, thumbnail probe > 500 & >= 90% maxres, and crisp i.ytimg.com URLs', () => {
    expect(dataset.episodes).toHaveLength(616);
    expect(dataset.coverageReport.total_episodes).toBe(616);
    expect(dataset.coverageReport.tier_counts.edited_highlight).toBe(0);
    expect(dataset.coverageReport.tier_counts.edited_compilation).toBe(0);

    const playableTiers = new Set([
      'original_full_part',
      'original_single_full',
      'original_segmented_playlist',
    ]);
    const crispThumbRegex =
      /^https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/(maxresdefault|hq720|sddefault|hqdefault|mqdefault)\.jpg$/;

    let playablePartCount = 0;
    for (const ep of dataset.episodes) {
      expect(ep.youtube.canonical_tier).not.toBe('edited_highlight');
      expect(ep.youtube.canonical_tier).not.toBe('edited_compilation');

      for (const part of ep.youtube.parts) {
        const tierStr = String(part.tier).toUpperCase();
        expect(tierStr).not.toBe('EDITED_HIGHLIGHT');
        expect(tierStr).not.toBe('EDITED_COMPILATION');
        expect(part.tier).not.toBe('edited_highlight');
        expect(part.tier).not.toBe('edited_compilation');

        if (playableTiers.has(part.tier)) {
          playablePartCount += 1;
          expect(part.thumbnail_url, `${ep.episode_id}:${part.video_id} missing thumbnail_url`).toMatch(
            crispThumbRegex
          );
          if (part.hq_thumbnail_url) {
            expect(part.hq_thumbnail_url).toMatch(crispThumbRegex);
          }
        }
      }
    }

    const probeStats = dataset.coverageReport.thumbnail_probe_stats;
    expect(probeStats).toBeDefined();
    expect(probeStats!.verified_live_count).toBeGreaterThan(500);
    expect(playablePartCount).toBeGreaterThan(0);
    expect(probeStats!.maxres_count / playablePartCount).toBeGreaterThanOrEqual(0.9);
  });

  it('3. verifies fixed 7 playlists, ic-s03-e076 order, ic-s03-e087 & ic-s03-e310 restorations, and valid ontology graph', () => {
    const forbiddenMismappings: Record<string, string> = {
      'sp-express-2012': 'PLmoHGB_WydFHKqDkTZq2vaz8WqRIi4Guy',
      'sp-minority-report-2013': 'PLmoHGB_WydFExqOQBk_VbMIWD5fbpoYj3',
      'sp-please-mudo-2013': 'PLmoHGB_WydFGjljpQq4te9Skvzo2arF5Z',
      'sp-relay-toon-2016': 'PLmoHGB_WydFEjN28y2pqg4bhLiTfgAlDn',
      'sp-lalaland-2017': 'PLmoHGB_WydFFWwoQaWtdQ8tmilrIKsfJw',
      'sp-totoga-3-hot': 'PL7PyOd1LVFFMQ29xaWtiqswX7Xh6L-3ub',
    };

    for (const [specialId, badPlaylistId] of Object.entries(forbiddenMismappings)) {
      const sp = spById.get(specialId);
      expect(sp, `Missing special ${specialId}`).toBeDefined();
      expect(sp!.playlist_id).not.toBe(badPlaylistId);
    }

    // sp-donghae-gas-2008 now pairs cleanly with 용궁 특집 after e087 restoration
    const spDonghae = spById.get('sp-donghae-gas-2008');
    expect(spDonghae).toBeDefined();
    expect(spDonghae!.playlist_id).toBe('PLmoHGB_WydFEoO9F0hrrDrP3l4_awfVhd');
    expect(plById.get('PLmoHGB_WydFEoO9F0hrrDrP3l4_awfVhd')?.special_id).toBe('sp-donghae-gas-2008');

    // ic-s03-e076: 신입사원 면접 1편 (-aX-i2rsda4) -> 2편 (ivbhMc8Z9NU)
    const e076 = epById.get('ic-s03-e076')!;
    const e076Parts = getSortedOriginalParts(e076);
    const idxPart1 = e076Parts.findIndex((p) => p.video_id === '-aX-i2rsda4');
    const idxPart2 = e076Parts.findIndex((p) => p.video_id === 'ivbhMc8Z9NU');
    expect(idxPart1).toBeGreaterThanOrEqual(0);
    expect(idxPart2).toBeGreaterThan(idxPart1);
    expect(e076Parts[idxPart1].title).toContain('1편');
    expect(e076Parts[idxPart2].title).toContain('2편');

    // ic-s03-e087: restored 용궁 특집 1·2편
    const e087 = epById.get('ic-s03-e087')!;
    expect(e087.youtube.availability_status).toBe('full_available');
    expect(getSortedOriginalParts(e087).map((p) => p.video_id)).toEqual([
      'UHW8n2Dkji4',
      '123nN9NxFoQ',
    ]);

    // ic-s03-e310: restored 어떤 가요 1->2->3->4편
    const e310 = epById.get('ic-s03-e310')!;
    expect(e310.youtube.availability_status).toBe('full_available');
    expect(getSortedOriginalParts(e310).map((p) => p.video_id)).toEqual([
      'cs1qOjUVq50',
      'K5Rz5EkMakM',
      'bxGebtof9bA',
      'kfjmLUcx-OQ',
    ]);

    // ontology.json: sub_themes, years (2005..2018), graph_nodes & graph_edges integrity
    const { sub_themes, years, graph_nodes, graph_edges } = dataset.ontology;
    expect(sub_themes && sub_themes.length).toBeGreaterThan(0);
    expect(years).toBeDefined();
    expect(years!.map((y) => y.year)).toEqual([
      2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018,
    ]);
    expect(years!.reduce((sum, y) => sum + y.episode_count, 0)).toBe(616);

    expect(graph_nodes && graph_nodes.length).toBeGreaterThan(0);
    expect(graph_edges && graph_edges.length).toBeGreaterThan(0);

    const nodeIds = new Set(graph_nodes!.map((n) => n.id));
    expect(nodeIds.size).toBe(graph_nodes!.length);
    for (const edge of graph_edges!) {
      expect(nodeIds.has(edge.source), `Invalid edge source ${edge.source}`).toBe(true);
      expect(nodeIds.has(edge.target), `Invalid edge target ${edge.target}`).toBe(true);
      expect(edge.source).not.toBe(edge.target);
    }
  });

  it('4a. resolves EVERY multi-part special cold-start strictly to Part 1 (never Part 4/5)', () => {
    const emptyWatch = createEmptyWatchState();
    const multiSpecials = dataset.specials.filter((sp) => {
      const spEps = getEpisodesForSpecial(sp.special_id, dataset);
      return sp.episode_count >= 2 || spEps.length >= 2 || Boolean(sp.entry_episode_id && sp.entry_episode_id !== spEps[0]?.episode_id);
    });

    expect(multiSpecials.length).toBeGreaterThan(40);

    for (const sp of multiSpecials) {
      const spEps = getEpisodesForSpecial(sp.special_id, dataset);
      const res = resolveSpecialEntry(sp, spEps, emptyWatch, dataset);
      const expectedFirstId = sp.entry_episode_id ?? spEps[0]?.episode_id;

      expect(res.isColdStart).toBe(true);
      expect(res.resumeEpisode).toBeUndefined();
      expect(res.entryEpisode?.episode_id).toBe(expectedFirstId);
      expect(res.activeEpisode?.episode_id).toBe(expectedFirstId);
      expect(res.orderedArc[0]?.episode_id).toBe(expectedFirstId);
    }

    const units = buildSeriesEntryUnits(dataset, emptyWatch, {
      requireEntryOriginalFull: true,
      excludeCompleted: true,
    });
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) {
      if (unit.kind === 'special' && unit.special) {
        expect(['full_available', 'segmented_only']).toContain(
          unit.entryEpisode.youtube.availability_status
        );
        const expectedFirstId =
          unit.special.entry_episode_id ??
          getEpisodesForSpecial(unit.special.special_id, dataset)[0]?.episode_id;
        expect(unit.entryEpisode.episode_id).toBe(expectedFirstId);
      }
    }
  });

  it('4b. tasteEngine recommends multi-part specials starting from Part 1 on cold-start and unlocks resume only after watching', () => {
    const emptyWatch = createEmptyWatchState();
    const tasteSelection = {
      answers: {
        q1_mood: ['dopamine_chase'],
        q2_pace: ['weekend_binge'],
        q4_era: ['any_era'],
      },
      excludeWatched: true,
      onlyOriginalFull: true,
    };
    const recs = recommendByTaste(dataset, tasteSelection, emptyWatch, { limit: 10 });

    expect(recs.length).toBeGreaterThan(0);
    const specialRecs = recs.filter((r) => r.kind === 'special');
    expect(specialRecs.length).toBeGreaterThan(0);

    for (const rec of specialRecs) {
      expect(rec.entryEpisode).toBeDefined();
      expect(rec.specialEpisodes && rec.specialEpisodes.length).toBeGreaterThanOrEqual(2);
      expect(rec.entryEpisode!.episode_id).toBe(rec.specialEpisodes![0].episode_id);
      expect(rec.episodes[0].episode_id).toBe(rec.entryEpisode!.episode_id);
      expect(rec.resumeEpisode).toBeUndefined();
      expect(['full_available', 'segmented_only']).toContain(
        rec.entryEpisode!.youtube.availability_status
      );
    }

    // Mark Part 1 of the first recommended multi-part special as watched -> resumeEpisode advances to Part 2, entryEpisode remains Part 1
    const targetRec = specialRecs[0];
    const watchedPart1State = toggleEpisodeWatched(emptyWatch, targetRec.entryEpisode!, true);
    const afterWatchRecs = recommendByTaste(dataset, tasteSelection, watchedPart1State, {
      limit: 20,
    });
    const updated = afterWatchRecs.find((r) => r.id === targetRec.id);
    if (updated) {
      expect(updated.entryEpisode?.episode_id).toBe(targetRec.entryEpisode!.episode_id);
      expect(updated.resumeEpisode?.episode_id).toBe(targetRec.specialEpisodes![1].episode_id);
    }
  });

  it('4c. reverse-order specials always produce chronological watch_videos queues from Ep 1 Part 1, never playlist?list=...', () => {
    // 1) sp-s01-reckless-challenge (has is_reverse_order === true playlist PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ)
    const reckless = spById.get('sp-s01-reckless-challenge')!;
    const recklessEps = getEpisodesForSpecial(reckless.special_id, dataset);
    const recklessPlan = buildSpecialLinkPlan(reckless, recklessEps);

    expect(recklessPlan.isAvailable).toBe(true);
    expect(recklessPlan.level).toBe(2);
    expect(recklessPlan.playlistId).toBeNull();
    expect(recklessPlan.primaryHttpsUrl).toContain('https://www.youtube.com/watch_videos?video_ids=');
    expect(recklessPlan.primaryHttpsUrl).not.toContain('playlist?list=');
    expect(recklessPlan.partLinks[0].episodeId).toBe('ic-s01-e001');
    expect(recklessPlan.partLinks[0].videoId).toBe(
      getSortedOriginalParts(epById.get('ic-s01-e001')!)[0].video_id
    );

    // 2) sp-myungsoo-12-2011 (both production state and even if reverse playlist PLmoHGB_WydFGitnvrpVSVjm3vfoA8IuJd is attached)
    const myungsoo = spById.get('sp-myungsoo-12-2011')!;
    const myungsooEps = getEpisodesForSpecial(myungsoo.special_id, dataset);
    const myungsooPlan = buildSpecialLinkPlan(myungsoo, myungsooEps);
    const myungsooWithRevPl = buildSpecialLinkPlan(
      { ...myungsoo, playlist_id: 'PLmoHGB_WydFGitnvrpVSVjm3vfoA8IuJd' },
      myungsooEps
    );

    for (const plan of [myungsooPlan, myungsooWithRevPl]) {
      expect(plan.isAvailable).toBe(true);
      expect(plan.level).toBe(2);
      expect(plan.playlistId).toBeNull();
      expect(plan.primaryHttpsUrl).toContain('https://www.youtube.com/watch_videos?video_ids=');
      expect(plan.primaryHttpsUrl).not.toContain('playlist?list=');
      expect(plan.partLinks[0].episodeId).toBe('ic-s03-e278');
      expect(plan.partLinks[0].videoId).toBe(
        getSortedOriginalParts(epById.get('ic-s03-e278')!)[0].video_id
      );
    }

    // 3) overlap=0 intermediate start fallback: must not silently restart Ep 1 via playlist?list=...
    const overlap0Sp = spById.get('sp-get-close-2006')!;
    const overlap0Eps = getEpisodesForSpecial(overlap0Sp.special_id, dataset);
    const secondEp = overlap0Eps[1];
    expect(getSortedOriginalParts(secondEp)[0]?.special_playlist_index ?? null).toBeNull();
    const jumpPlan = buildSpecialLinkPlan(overlap0Sp, overlap0Eps, {
      startFromEpisodeId: secondEp.episode_id,
    });
    expect(jumpPlan.isAvailable).toBe(true);
    expect(jumpPlan.primaryHttpsUrl).toContain('https://www.youtube.com/watch_videos?video_ids=');
    expect(jumpPlan.primaryHttpsUrl).not.toContain('playlist?list=');
    expect(jumpPlan.partLinks[0].episodeId).toBe(secondEp.episode_id);
  });

  it('4d. getPartOrdinalInfo returns ordinal <= total (never 4/3) for all episodes whose raw part_index > 1', () => {
    const offsetEpisodes = dataset.episodes.filter((ep) => {
      const parts = getSortedOriginalParts(ep);
      return parts.length > 0 && parts[0].part_index > 1;
    });

    expect(offsetEpisodes.length).toBeGreaterThan(100);

    for (const ep of offsetEpisodes) {
      const parts = getSortedOriginalParts(ep);
      parts.forEach((part, idx) => {
        const info = getPartOrdinalInfo(ep, part.part_index);
        expect(info.total).toBe(parts.length);
        expect(info.ordinal).toBe(idx + 1);
        expect(info.ordinal).toBeLessThanOrEqual(info.total);
        expect(info.rawPartIndex).toBe(part.part_index);
      });
    }

    // Concrete check on ic-s03-e279 (raw part_index [4, 5, 6] -> 1/3, 2/3, 3/3)
    const e279 = epById.get('ic-s03-e279')!;
    expect(getPartOrdinalInfo(e279, 4)).toEqual({ ordinal: 1, total: 3, rawPartIndex: 4 });
  });
});
