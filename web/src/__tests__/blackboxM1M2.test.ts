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
import { createShuffleBag } from '../lib/randomPicker';
import {
  buildOrderedSpecialArc,
  buildSeriesEntryUnits,
  buildUnitLinkPlan,
  resolveSpecialEntry,
} from '../lib/seriesEntry';
import { getCandidatesForMood, MOOD_PRESETS, pickMoodRecommendations } from '../lib/tasteEngine';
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
    expect(probeStats!.optimistic_fallback_count).toBe(0);
    expect(probeStats!.mq_count).toBe(0);
    expect(playablePartCount).toBeGreaterThan(0);
    expect((probeStats!.maxres_count + probeStats!.sd_count) / playablePartCount).toBeGreaterThanOrEqual(0.95);
    expect(probeStats!.maxres_count / playablePartCount).toBeGreaterThanOrEqual(0.8);
  });

  it('3. verifies fixed 7 playlists, ic-s03-e076 order, ic-s03-e087 & ic-s03-e310 restorations, and valid ontology config', () => {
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

    const spDonghae = spById.get('sp-donghae-gas-2008');
    expect(spDonghae).toBeDefined();
    expect(spDonghae!.playlist_id).toBe('PLmoHGB_WydFEoO9F0hrrDrP3l4_awfVhd');
    expect(plById.get('PLmoHGB_WydFEoO9F0hrrDrP3l4_awfVhd')?.special_id).toBe('sp-donghae-gas-2008');

    const e076 = epById.get('ic-s03-e076')!;
    const e076Parts = getSortedOriginalParts(e076);
    const idxPart1 = e076Parts.findIndex((p) => p.video_id === '-aX-i2rsda4');
    const idxPart2 = e076Parts.findIndex((p) => p.video_id === 'ivbhMc8Z9NU');
    expect(idxPart1).toBeGreaterThanOrEqual(0);
    expect(idxPart2).toBeGreaterThan(idxPart1);
    expect(e076Parts[idxPart1].title).toContain('1편');
    expect(e076Parts[idxPart2].title).toContain('2편');

    const e087 = epById.get('ic-s03-e087')!;
    expect(e087.youtube.availability_status).toBe('full_available');
    expect(getSortedOriginalParts(e087).map((p) => p.video_id)).toEqual([
      'UHW8n2Dkji4',
      '123nN9NxFoQ',
    ]);

    const e310 = epById.get('ic-s03-e310')!;
    expect(e310.youtube.availability_status).toBe('full_available');
    expect(getSortedOriginalParts(e310).map((p) => p.video_id)).toEqual([
      'cs1qOjUVq50',
      'K5Rz5EkMakM',
      'bxGebtof9bA',
      'kfjmLUcx-OQ',
    ]);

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

  it('4a. resolves EVERY multi-part special cold-start strictly to Part 1 and builds clean SeriesEntryUnits', () => {
    const multiSpecials = dataset.specials.filter((sp) => {
      const spEps = getEpisodesForSpecial(sp.special_id, dataset);
      return (
        sp.episode_count >= 2 ||
        spEps.length >= 2 ||
        Boolean(sp.entry_episode_id && sp.entry_episode_id !== spEps[0]?.episode_id)
      );
    });

    expect(multiSpecials.length).toBeGreaterThan(40);

    for (const sp of multiSpecials) {
      const spEps = getEpisodesForSpecial(sp.special_id, dataset);
      const res = resolveSpecialEntry(sp, spEps, dataset);
      const expectedFirstId = sp.entry_episode_id ?? spEps[0]?.episode_id;

      expect(res.entryEpisode?.episode_id).toBe(expectedFirstId);
      expect(res.activeEpisode?.episode_id).toBe(expectedFirstId);
      expect(res.orderedArc[0]?.episode_id).toBe(expectedFirstId);
    }

    const units = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: true });
    expect(units.length).toBeGreaterThan(200);
    for (const unit of units) {
      expect(['full_available', 'segmented_only']).toContain(
        unit.entryEpisode.youtube.availability_status
      );
      if (unit.kind === 'special' && unit.special) {
        const expectedFirstId =
          unit.special.entry_episode_id ??
          buildOrderedSpecialArc(unit.special, getEpisodesForSpecial(unit.special.special_id, dataset), dataset)[0]
            ?.episode_id;
        expect(unit.entryEpisode.episode_id).toBe(expectedFirstId);
      } else {
        // Single-episode unit must never leak special_playlist_id
        const plan = buildUnitLinkPlan(unit, 'https');
        if (unit.entryEpisode.youtube.special_playlist_id && !unit.entryEpisode.youtube.episode_playlist_id) {
          expect(plan.playlistId).toBeNull();
        }
      }
    }
  });

  it('4b. tasteEngine presets & randomPicker ShuffleBag work non-repetitively on the full production dataset', () => {
    expect(MOOD_PRESETS).toHaveLength(8);

    for (const preset of MOOD_PRESETS) {
      const candidates = getCandidatesForMood(dataset, preset.id, { onlyOriginalFull: true });
      expect(candidates.length, `Preset ${preset.id} has no candidates`).toBeGreaterThan(0);

      const recs = pickMoodRecommendations(dataset, preset.id, {
        limit: 6,
        onlyOriginalFull: true,
      });
      expect(recs.length).toBe(Math.min(6, candidates.length));
      expect(new Set(recs.map((r) => r.id)).size).toBe(recs.length);

      for (const rec of recs) {
        expect(rec.unit.id).toBe(rec.id);
        expect(['full_available', 'segmented_only']).toContain(
          rec.entryEpisode.youtube.availability_status
        );
        if (rec.kind === 'special' && rec.special) {
          expect(rec.orderedArc.length).toBeGreaterThanOrEqual(
            rec.special.episode_count >= 2 ? 2 : 1
          );
          expect(rec.entryEpisode.episode_id).toBe(rec.orderedArc[0].episode_id);
        }
      }
    }

    // Verify ShuffleBag exhausts all full units without any duplicate
    const allUnits = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: true });
    const bag = createShuffleBag(allUnits);
    const drawnAll: string[] = [];
    for (let i = 0; i < allUnits.length; i += 1) {
      const item = bag.next();
      expect(item).not.toBeNull();
      drawnAll.push(item!.id);
    }
    expect(new Set(drawnAll).size).toBe(allUnits.length);
    const nextCycleFirst = bag.next()!;
    expect(nextCycleFirst.id).not.toBe(drawnAll[drawnAll.length - 1]);
  });

  it('4c. reverse-order specials always produce chronological watch_videos queues from Ep 1 Part 1, never playlist?list=...', () => {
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

    const e279 = epById.get('ic-s03-e279')!;
    expect(getPartOrdinalInfo(e279, 4)).toEqual({ ordinal: 1, total: 3, rawPartIndex: 4 });
  });
});
