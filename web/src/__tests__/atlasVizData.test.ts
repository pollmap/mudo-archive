import fs from 'node:fs';
import path from 'node:path';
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
import { resolveSpecialEntry } from '../lib/seriesEntry';
import {
  DEFAULT_FLAGSHIP_RADAR_SPECIAL_IDS,
  RADAR_AXES_META,
  buildArchiveAverageDna,
  buildContactSheetItems,
  buildEraRadarSeries,
  buildExplorerData,
  buildSpecialRadarSeries,
  buildYearlyStreamData,
} from '../lib/atlasVizData';

const DATA_DIR = path.resolve(__dirname, '../../../data');

const FORBIDDEN_TERMS = [
  '온톨로지',
  'X축',
  '내 기록',
  '봤어요',
  '시청 완료',
  '시청 완료 체크',
  '찜한 화',
  '안 본 화',
  '취향 추천',
  '1 / 5단계',
];

function loadRealDataset(): ArchiveDataset {
  return {
    eras: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'eras.json'), 'utf8')) as Era[],
    ontology: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'ontology.json'), 'utf8')) as OntologyConfig,
    specials: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'specials.json'), 'utf8')) as Special[],
    episodes: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'episodes.json'), 'utf8')) as Episode[],
    youtubeCatalog: JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'youtube_catalog.json'), 'utf8')
    ) as YouTubeCatalogItem[],
    playlists: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'playlists.json'), 'utf8')) as PlaylistEntry[],
    coverageReport: JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'coverage_report.json'), 'utf8')
    ) as CoverageReport,
  };
}

describe('atlasVizData', () => {
  let realDataset: ArchiveDataset;
  let episodesById: Map<string, Episode>;

  beforeAll(() => {
    realDataset = loadRealDataset();
    setDatasetForTest(realDataset);
    episodesById = new Map(realDataset.episodes.map((ep) => [ep.episode_id, ep]));
  });

  afterAll(() => {
    clearDatasetCache();
  });

  describe('atlasVizData core builders', () => {
    it('buildYearlyStreamData spans 2005-2018 and sums accurately to 616 episodes', () => {
      const stream = buildYearlyStreamData(realDataset);
      expect(stream).toHaveLength(14);
      expect(stream.map((p) => p.year)).toEqual([
        2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018,
      ]);
      expect(stream.reduce((sum, p) => sum + p.totalEpisodes, 0)).toBe(616);

      const year2012 = stream.find((p) => p.year === 2012)!;
      expect(year2012.totalEpisodes).toBe(28);

      for (const pt of stream) {
        expect(pt.playableEpisodes).toBeGreaterThanOrEqual(0);
        expect(pt.playableEpisodes).toBeLessThanOrEqual(pt.totalEpisodes);
        const fmtSum = Object.values(pt.formatCounts).reduce((a, b) => a + b, 0);
        expect(fmtSum).toBe(pt.totalEpisodes);
      }
    });

    it('buildEraRadarSeries & buildSpecialRadarSeries produce continuous 0..100 non-degenerate profiles', () => {
      const eraSeries = buildEraRadarSeries(realDataset);
      expect(eraSeries).toHaveLength(6);

      for (const s of eraSeries) {
        expect(s.axes).toHaveLength(6);
        expect(episodesById.has(s.representativeEpisodeId)).toBe(true);
        expect(s.axes.some((a) => a.labelKo.includes('완편률'))).toBe(false);
        const values = s.axes.map((a) => a.value);
        for (const v of values) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
        }
        // Non-degenerate spread (not flat or binary)
        expect(Math.max(...values) - Math.min(...values)).toBeGreaterThanOrEqual(15);
      }

      const specialSeries = buildSpecialRadarSeries(realDataset);
      expect(DEFAULT_FLAGSHIP_RADAR_SPECIAL_IDS).toHaveLength(12);
      expect(specialSeries).toHaveLength(12);

      const archiveAvg = buildArchiveAverageDna(realDataset);
      expect(archiveAvg).toHaveLength(6);
      for (const ax of archiveAvg) {
        expect(ax.value).toBeGreaterThan(0);
        expect(ax.value).toBeLessThan(100);
      }

      const signatures = new Set<string>();
      for (const s of specialSeries) {
        expect(s.axes).toHaveLength(6);
        expect(s.specialId).toBeDefined();
        const sp = realDataset.specials.find((item) => item.special_id === s.specialId)!;
        const resolution = resolveSpecialEntry(
          sp,
          getEpisodesForSpecial(sp.special_id, realDataset),
          realDataset
        );
        expect(s.representativeEpisodeId).toBe(resolution.entryEpisode!.episode_id);

        const values = s.axes.map((a) => a.value);
        for (const v of values) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(100);
        }
        // Ensure smooth non-binary polygons (multiple distinct intermediate values)
        const nonExtremeCount = values.filter((v) => v > 0 && v < 100).length;
        expect(nonExtremeCount).toBeGreaterThanOrEqual(5);
        signatures.add(values.join(','));
      }
      expect(signatures.size).toBe(specialSeries.length);
    });

    it('buildExplorerData resolves 292 specials & 616 episodes with continuous durations, Part-1 entry, and deterministic jitter', () => {
      const specialsA = buildExplorerData(realDataset, 'specials');
      const specialsB = buildExplorerData(realDataset, 'specials');
      expect(specialsA).toHaveLength(292);
      expect(specialsA).toEqual(specialsB);

      const spById = new Map(realDataset.specials.map((sp) => [sp.special_id, sp]));
      for (const item of specialsA) {
        expect(item.kind).toBe('special');
        expect(item.durationMin).toBeGreaterThan(0);
        expect(Number.isFinite(item.xPct)).toBe(true);
        expect(item.xPct).toBeGreaterThanOrEqual(0);
        expect(item.xPct).toBeLessThanOrEqual(100);
        expect(item.intensityScore).toBeGreaterThanOrEqual(0);
        expect(item.intensityScore).toBeLessThanOrEqual(100);
        expect(Number.isFinite(item.jitterX)).toBe(true);
        expect(Number.isFinite(item.jitterY)).toBe(true);

        const sp = spById.get(item.id)!;
        const resolution = resolveSpecialEntry(
          sp,
          getEpisodesForSpecial(sp.special_id, realDataset),
          realDataset
        );
        expect(item.entryEpisodeId).toBe(resolution.entryEpisode!.episode_id);
      }

      const episodesA = buildExplorerData(realDataset, 'episodes');
      const episodesB = buildExplorerData(realDataset, 'episodes');
      expect(episodesA).toHaveLength(616);
      expect(episodesA).toEqual(episodesB);

      const uniqueDurations = new Set(episodesA.map((e) => e.durationMin));
      expect(uniqueDurations.size).toBeGreaterThan(100);
      for (const item of episodesA) {
        expect(item.kind).toBe('episode');
        expect(item.durationMin).toBeGreaterThan(0);
        expect(item.entryEpisodeId).toBe(item.id);
        expect(Number.isFinite(item.jitterX)).toBe(true);
        expect(Number.isFinite(item.jitterY)).toBe(true);
      }
    });

    it('buildContactSheetItems selects playable episodes with verified thumbnails across all eras', () => {
      const allItems = buildContactSheetItems(realDataset, undefined, 12);
      expect(allItems).toHaveLength(12);
      const ids = new Set(allItems.map((e) => e.episode_id));
      expect(ids.size).toBe(12);

      for (const ep of allItems) {
        expect(
          ep.youtube.availability_status === 'full_available' ||
            ep.youtube.availability_status === 'segmented_only'
        ).toBe(true);
        expect(Boolean(ep.thumbnail_url)).toBe(true);
      }

      for (const era of realDataset.eras) {
        const eraItems = buildContactSheetItems(realDataset, era.era_id, 10);
        expect(eraItems.length).toBeGreaterThan(0);
        expect(eraItems.length).toBeLessThanOrEqual(10);
        for (const ep of eraItems) {
          expect(ep.era_id).toBe(era.era_id);
          expect(
            ep.youtube.availability_status === 'full_available' ||
              ep.youtube.availability_status === 'segmented_only'
          ).toBe(true);
          expect(Boolean(ep.thumbnail_url)).toBe(true);
        }
      }
    });

    it('contains zero forbidden terms in all exported visualization labels', () => {
      const texts: string[] = [
        ...RADAR_AXES_META.map((a) => a.labelKo),
        ...buildArchiveAverageDna(realDataset).flatMap((a) => [a.labelKo, a.rawLabel]),
        ...buildEraRadarSeries(realDataset).flatMap((s) => [
          s.labelKo,
          s.subtitleKo,
          ...s.axes.flatMap((a) => [a.labelKo, a.rawLabel]),
        ]),
        ...buildSpecialRadarSeries(realDataset).flatMap((s) => [
          s.labelKo,
          s.subtitleKo,
          ...s.axes.flatMap((a) => [a.labelKo, a.rawLabel]),
        ]),
      ];

      for (const text of texts) {
        for (const term of FORBIDDEN_TERMS) {
          expect(text).not.toContain(term);
        }
      }
    });
  });
});
