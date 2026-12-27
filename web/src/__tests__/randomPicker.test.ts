import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ArchiveDataset, Episode, SeriesEntryUnit, Special } from '../types/archive';
import { buildSeriesEntryUnits } from '../lib/seriesEntry';
import {
  applyDiversitySpacing,
  createShuffleBag,
  fisherYatesShuffle,
} from '../lib/randomPicker';

function makeUnit(
  index: number,
  opts: {
    id?: string;
    kind?: 'special' | 'episode';
    specialId?: string | null;
    airDate?: string;
    format?: string;
  } = {}
): SeriesEntryUnit {
  const epId = `ic-s03-e${String(index).padStart(3, '0')}`;
  const airDate = opts.airDate ?? `2010-01-${String((index % 28) + 1).padStart(2, '0')}`;
  const format = opts.format ?? 'chase';
  const kind = opts.kind ?? 'episode';
  const specialId = opts.specialId === undefined ? (kind === 'special' ? `sp-${index}` : null) : opts.specialId;

  const entryEpisode: Episode = {
    episode_id: epId,
    global_number: index,
    era_id: 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: index,
    air_date: airDate,
    title_ko: `테스트 화 ${index}`,
    title_en: `Test Ep ${index}`,
    ko_source: 'curated_ko',
    special_id: specialId,
    synopsis_ko: `요약 ${index}`,
    synopsis_en: `Summary ${index}`,
    filming_locations: ['서울'],
    cast_members: ['유재석', '박명수'],
    guests: [],
    runtime_min_est: 70,
    ontology: {
      format: [format],
      themes: ['character_chemistry'],
      members_focus: ['group_all'],
      mood: ['comfort_laugh'],
      viewing_context: ['meal_companion'],
      intensity: 'medium_engage',
    },
    relations: {
      prev_episode_id: null,
      next_episode_id: null,
      sequel_ids: [],
      related_special_ids: [],
    },
    youtube: {
      availability_status: 'full_available',
      canonical_tier: 'original_full_part',
      episode_playlist_id: null,
      special_playlist_id: null,
      parts: [
        {
          video_id: `vid_${index}`,
          part_index: 1,
          title: `테스트 ${index}`,
          channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
          channel_name: '올끌',
          duration_sec: 900,
          tier: 'original_full_part',
          match_confidence: 0.99,
          match_reason: 'exact',
        },
      ],
      dedup_removed_count: 0,
    },
  };

  const special: Special | undefined =
    kind === 'special' && specialId
      ? {
          special_id: specialId,
          title_ko: `특집 ${index}`,
          summary_ko: `특집 요약 ${index}`,
          era_id: 'era-4-golden-6',
          episode_ids: [epId],
          episode_count: 2,
          start_date: airDate,
          end_date: airDate,
          ontology: entryEpisode.ontology,
          playlist_id: null,
          availability_status: 'full_available',
          total_original_parts: 1,
          total_duration_sec: 900,
        }
      : undefined;

  return {
    kind,
    id: opts.id ?? (special ? special.special_id : epId),
    title_ko: special ? special.title_ko : entryEpisode.title_ko,
    summary_ko: special ? special.summary_ko : entryEpisode.synopsis_ko,
    availability_status: 'full_available',
    yearLabel: airDate.slice(0, 4),
    castMembers: entryEpisode.cast_members,
    primaryFormat: format,
    viewingContexts: entryEpisode.ontology.viewing_context,
    eraId: entryEpisode.era_id,
    special,
    orderedArc: [entryEpisode],
    entryEpisode,
  };
}

function makeDiversePool(count: number): SeriesEntryUnit[] {
  const formats = ['chase', 'music_festival', 'sitcom_skit', 'travel_variety', 'talk_studio'];
  const years = ['2006', '2008', '2010', '2012', '2014', '2016', '2017'];
  return Array.from({ length: count }, (_, idx) => {
    const i = idx + 1;
    const year = years[idx % years.length];
    const format = formats[idx % formats.length];
    return makeUnit(i, {
      kind: idx % 2 === 0 ? 'special' : 'episode',
      specialId: idx % 2 === 0 ? `sp-${i}` : null,
      airDate: `${year}-05-${String((idx % 28) + 1).padStart(2, '0')}`,
      format,
    });
  });
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('randomPicker', () => {
  it('fisherYatesShuffle preserves exact multiset and does not mutate input', () => {
    const input = [1, 2, 2, 3, 4, 5, 5, 6];
    const snapshot = [...input];
    const shuffled = fisherYatesShuffle(input, createSeededRng(42));

    expect(input).toEqual(snapshot);
    expect(shuffled).not.toBe(input);
    expect(shuffled).toHaveLength(input.length);
    expect([...shuffled].sort((a, b) => a - b)).toEqual([...input].sort((a, b) => a - b));

    expect(fisherYatesShuffle([])).toEqual([]);
    expect(fisherYatesShuffle(['only'])).toEqual(['only']);

    // Handles out-of-range RNG outputs safely via clamping
    const edgeValues = [0, -0.5, 1, 1.5, 0.25];
    let cursor = 0;
    const edgeShuffled = fisherYatesShuffle(['a', 'b', 'c', 'd'], () => {
      const v = edgeValues[cursor % edgeValues.length];
      cursor += 1;
      return v;
    });
    expect([...edgeShuffled].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('createShuffleBag exhausts all N unique candidates without duplicates before refilling and avoids boundary repeats', () => {
    const pool = makeDiversePool(12);
    const bag = createShuffleBag(pool, createSeededRng(101));

    expect(bag.remaining()).toBe(12);

    let prevLastPickedId: string | null = null;
    for (let cycle = 0; cycle < 5; cycle += 1) {
      const seenInCycle = new Set<string>();
      const cycleIds: string[] = [];

      for (let step = 0; step < pool.length; step += 1) {
        const picked = bag.next();
        expect(picked).not.toBeNull();
        expect(seenInCycle.has(picked!.id)).toBe(false);
        seenInCycle.add(picked!.id);
        cycleIds.push(picked!.id);
        expect(bag.remaining()).toBe(pool.length - step - 1);
      }

      expect(seenInCycle.size).toBe(pool.length);
      if (prevLastPickedId !== null) {
        expect(cycleIds[0]).not.toBe(prevLastPickedId);
      }
      prevLastPickedId = cycleIds[cycleIds.length - 1];
    }

    // Minimal N = 2 pool also never repeats across refill boundary
    const twoPool = makeDiversePool(2);
    const twoBag = createShuffleBag(twoPool, createSeededRng(7));
    let lastId = twoBag.next()!.id;
    for (let i = 0; i < 20; i += 1) {
      const current = twoBag.next()!;
      expect(current.id).not.toBe(lastId);
      lastId = current.id;
    }

    // Deduplicates duplicate unit IDs and handles empty / 1-item pools
    const dupPool = [pool[0], pool[0], pool[1]];
    const dedupBag = createShuffleBag(dupPool, createSeededRng(3));
    expect(dedupBag.remaining()).toBe(2);
    expect(dedupBag.drawMany(5).map((u) => u.id).sort()).toEqual([pool[0].id, pool[1].id].sort());

    const emptyBag = createShuffleBag([]);
    expect(emptyBag.remaining()).toBe(0);
    expect(emptyBag.next()).toBeNull();
    expect(emptyBag.drawMany(3)).toEqual([]);
  });

  it('drawMany advances cursor sequentially and never duplicates within a single batch across a refill boundary', () => {
    const pool = makeDiversePool(7);
    const bag = createShuffleBag(pool, createSeededRng(2026));

    const batch1 = bag.drawMany(3);
    expect(batch1).toHaveLength(3);
    expect(new Set(batch1.map((u) => u.id)).size).toBe(3);
    expect(bag.remaining()).toBe(4);

    const batch2 = bag.drawMany(3);
    expect(batch2).toHaveLength(3);
    expect(new Set(batch2.map((u) => u.id)).size).toBe(3);
    expect(bag.remaining()).toBe(1);

    // First 6 drawn across batch1 + batch2 must all be distinct
    const combinedFirst6 = [...batch1, ...batch2].map((u) => u.id);
    expect(new Set(combinedFirst6).size).toBe(6);

    // Next drawMany(4) crosses the refill boundary (1 remaining + 3 from refilled bag)
    const boundaryBatch = bag.drawMany(4);
    expect(boundaryBatch).toHaveLength(4);
    expect(new Set(boundaryBatch.map((u) => u.id)).size).toBe(4);
    // The 1st item of boundaryBatch completes the initial 7-unit cycle
    const fullFirstCycle = [...combinedFirst6, boundaryBatch[0].id];
    expect(new Set(fullFirstCycle).size).toBe(7);

    // Non-positive or oversized counts behave safely
    expect(bag.drawMany(0)).toEqual([]);
    expect(bag.drawMany(-2)).toEqual([]);
    expect(bag.drawMany(Number.NaN)).toEqual([]);
    const capped = bag.drawMany(50);
    expect(capped).toHaveLength(7);
    expect(new Set(capped.map((u) => u.id)).size).toBe(7);

    bag.reset();
    expect(bag.remaining()).toBe(7);
  });

  it('applyDiversitySpacing reduces consecutive same special_id, same year, and same format[0] runs', () => {
    // Clustered input: 3 identical-key items followed by 3 distinct-key items
    const clustered: SeriesEntryUnit[] = [
      makeUnit(1, { id: 'alpha-1', kind: 'special', specialId: 'sp-alpha', airDate: '2009-01-01', format: 'chase' }),
      makeUnit(2, { id: 'alpha-2', kind: 'special', specialId: 'sp-alpha', airDate: '2009-02-01', format: 'chase' }),
      makeUnit(3, { id: 'alpha-3', kind: 'special', specialId: 'sp-alpha', airDate: '2009-03-01', format: 'chase' }),
      makeUnit(4, { kind: 'special', specialId: 'sp-beta', airDate: '2011-04-01', format: 'music_festival' }),
      makeUnit(5, { kind: 'special', specialId: 'sp-gamma', airDate: '2013-05-01', format: 'sitcom_skit' }),
      makeUnit(6, { kind: 'special', specialId: 'sp-delta', airDate: '2015-06-01', format: 'talk_studio' }),
    ];

    const lastPicked = makeUnit(99, {
      kind: 'special',
      specialId: 'sp-alpha',
      airDate: '2009-07-01',
      format: 'chase',
    });

    const spaced = applyDiversitySpacing(clustered, lastPicked);
    expect(spaced).toHaveLength(clustered.length);
    expect(new Set(spaced.map((u) => u.id)).size).toBe(clustered.length);

    // First item avoids colliding with lastPicked when diverse options exist
    expect(spaced[0].special?.special_id).not.toBe('sp-alpha');
    expect(spaced[0].entryEpisode.air_date.slice(0, 4)).not.toBe('2009');
    expect(spaced[0].primaryFormat).not.toBe('chase');

    // Count consecutive collisions on special_id, year, and primaryFormat
    let sameSpecialRuns = 0;
    let sameYearRuns = 0;
    let sameFormatRuns = 0;
    for (let i = 1; i < spaced.length; i += 1) {
      if (spaced[i].special?.special_id === spaced[i - 1].special?.special_id) {
        sameSpecialRuns += 1;
      }
      if (spaced[i].entryEpisode.air_date.slice(0, 4) === spaced[i - 1].entryEpisode.air_date.slice(0, 4)) {
        sameYearRuns += 1;
      }
      if (spaced[i].primaryFormat === spaced[i - 1].primaryFormat) {
        sameFormatRuns += 1;
      }
    }

    expect(sameSpecialRuns).toBe(0);
    expect(sameYearRuns).toBe(0);
    expect(sameFormatRuns).toBe(0);
  });

  it('produces non-identical sequences across independent default-RNG instances (no date-locked seed)', () => {
    const pool = makeDiversePool(36);
    const bagA = createShuffleBag(pool);
    const bagB = createShuffleBag(pool);

    const prefixA = bagA.drawMany(10).map((u) => u.id);
    const prefixB = bagB.drawMany(10).map((u) => u.id);

    expect(prefixA).toHaveLength(10);
    expect(prefixB).toHaveLength(10);
    expect(prefixA).not.toEqual(prefixB);
  });

  it('pushes recentHistory items past position 6 and keeps consecutive drawMany(6) disjoint for N >= 12', () => {
    // 1. applyDiversitySpacing with recentHistory pushes all 6 recent items after index 5 when N >= 12
    const pool14 = makeDiversePool(14);
    const recent6 = pool14.slice(0, 6);
    const spaced = applyDiversitySpacing(pool14, recent6);

    const first6Ids = new Set(spaced.slice(0, 6).map((u) => u.id));
    for (const recent of recent6) {
      expect(first6Ids.has(recent.id)).toBe(false);
    }
    expect(new Set(spaced.map((u) => u.id)).size).toBe(14);

    // 2. Consecutive drawMany(6) across N = 12, N = 13, and N = 20 stay disjoint across refills
    for (const poolSize of [12, 13, 20]) {
      const pool = makeDiversePool(poolSize);
      const bag = createShuffleBag(pool, createSeededRng(poolSize * 37));
      // Also test after an uneven offset draw on N=13
      if (poolSize === 13) {
        bag.drawMany(1);
      }

      let prevBatch = new Set(bag.drawMany(6).map((u) => u.id));
      expect(prevBatch.size).toBe(6);

      for (let step = 0; step < 12; step += 1) {
        const nextBatchList = bag.drawMany(6);
        expect(nextBatchList).toHaveLength(6);
        const nextBatch = new Set(nextBatchList.map((u) => u.id));
        expect(nextBatch.size).toBe(6);
        for (const id of nextBatch) {
          expect(prevBatch.has(id)).toBe(false);
        }
        prevBatch = nextBatch;
      }
    }
  });

  it('prevents sitcom_skit & era-4/5 clustering and ping-pong inside 6-card chunks on real production data', () => {
    const dataDir = path.resolve(__dirname, '../../../data');
    const dataset: ArchiveDataset = {
      eras: JSON.parse(fs.readFileSync(path.join(dataDir, 'eras.json'), 'utf8')),
      ontology: JSON.parse(fs.readFileSync(path.join(dataDir, 'ontology.json'), 'utf8')),
      specials: JSON.parse(fs.readFileSync(path.join(dataDir, 'specials.json'), 'utf8')),
      episodes: JSON.parse(fs.readFileSync(path.join(dataDir, 'episodes.json'), 'utf8')),
      youtubeCatalog: JSON.parse(fs.readFileSync(path.join(dataDir, 'youtube_catalog.json'), 'utf8')),
      playlists: JSON.parse(fs.readFileSync(path.join(dataDir, 'playlists.json'), 'utf8')),
      coverageReport: JSON.parse(fs.readFileSync(path.join(dataDir, 'coverage_report.json'), 'utf8')),
    };

    const allUnits = buildSeriesEntryUnits(dataset, { requireEntryOriginalFull: true });
    const bag = createShuffleBag(allUnits, createSeededRng(2027));

    // Draw 10 consecutive 6-card batches and verify diversity inside each 6-card chunk
    let prevIds = new Set<string>();
    for (let drawIdx = 0; drawIdx < 10; drawIdx += 1) {
      const batch = bag.drawMany(6);
      expect(batch).toHaveLength(6);

      const batchIds = new Set(batch.map((u) => u.id));
      expect(batchIds.size).toBe(6);
      for (const id of batchIds) {
        expect(prevIds.has(id)).toBe(false);
      }
      prevIds = batchIds;

      const distinctFormats = new Set(batch.map((u) => u.primaryFormat).filter(Boolean));
      const distinctEras = new Set(batch.map((u) => u.eraId).filter(Boolean));
      const sitcomCount = batch.filter((u) => u.primaryFormat === 'sitcom_skit').length;

      // In a 6-card draw from the full archive, expect broad format & era spread (no sitcom clustering)
      expect(distinctFormats.size).toBeGreaterThanOrEqual(4);
      expect(distinctEras.size).toBeGreaterThanOrEqual(3);
      expect(sitcomCount).toBeLessThanOrEqual(2);

      // No adjacent duplicates on special_id or year within the 6-card batch
      for (let i = 1; i < batch.length; i += 1) {
        const spA = batch[i - 1].special?.special_id ?? batch[i - 1].entryEpisode.special_id;
        const spB = batch[i].special?.special_id ?? batch[i].entryEpisode.special_id;
        if (spA && spB) {
          expect(spA).not.toBe(spB);
        }
        expect(batch[i].entryEpisode.air_date.slice(0, 4)).not.toBe(
          batch[i - 1].entryEpisode.air_date.slice(0, 4)
        );
      }
    }

    // Verify full 235-item cycle tail stability across 5 independent RNG seeds
    for (const seed of [1, 101, 777, 2027, 42069]) {
      const seededBag = createShuffleBag(allUnits, createSeededRng(seed));
      for (let drawIdx = 0; drawIdx < 39; drawIdx += 1) {
        const batch = seededBag.drawMany(6);
        const sitcomCount = batch.filter((u) => u.primaryFormat === 'sitcom_skit').length;
        expect(
          sitcomCount,
          `seed ${seed} draw ${drawIdx} had ${sitcomCount}/6 sitcom_skit items`
        ).toBeLessThanOrEqual(4);
      }
    }
  });
});
