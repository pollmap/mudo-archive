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
import {
  buildBroadcastMatrix,
  buildSignatureLineages,
  scoreSearchMatch,
} from '../lib/atlasData';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';

const DATA_DIR = path.resolve(__dirname, '../../../data');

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

function makeSyntheticEp(
  num: number,
  opts: {
    specialId?: string | null;
    airDate: string;
    titleKo: string;
    format: string[];
    eraId?: string;
  }
): Episode {
  return {
    episode_id: `syn-ep-${num}`,
    global_number: num,
    era_id: opts.eraId ?? 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: num,
    air_date: opts.airDate,
    title_ko: opts.titleKo,
    title_en: `Syn Ep ${num}`,
    ko_source: 'curated_ko',
    special_id: opts.specialId ?? null,
    synopsis_ko: `${opts.titleKo} 줄거리`,
    synopsis_en: `Syn ${num}`,
    filming_locations: ['서울'],
    cast_members: ['유재석', '박명수'],
    guests: [],
    runtime_min_est: 75,
    ontology: {
      format: opts.format,
      themes: ['character_chemistry'],
      members_focus: ['group_all'],
      mood: ['comfort_laugh'],
      viewing_context: ['binge_arc'],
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
      parts: [],
      dedup_removed_count: 0,
    },
  };
}

function makeSyntheticSpecial(
  id: string,
  titleKo: string,
  ep: Episode,
  opts: { seriesGroupId?: string; endDate?: string; format?: string[] } = {}
): Special {
  return {
    special_id: id,
    title_ko: titleKo,
    summary_ko: `${titleKo} 요약`,
    era_id: ep.era_id,
    episode_ids: [ep.episode_id],
    episode_count: 1,
    start_date: ep.air_date,
    end_date: opts.endDate ?? ep.air_date,
    ontology: {
      ...ep.ontology,
      format: opts.format ?? ep.ontology.format,
    },
    playlist_id: null,
    availability_status: 'full_available',
    total_original_parts: 1,
    total_duration_sec: 1200,
    entry_episode_id: ep.episode_id,
    series_group_id: opts.seriesGroupId ?? null,
  };
}

describe('atlasData', () => {
  let realDataset: ArchiveDataset;

  beforeAll(() => {
    realDataset = loadRealDataset();
    setDatasetForTest(realDataset);
  });

  afterAll(() => {
    clearDatasetCache();
  });

  it('buildBroadcastMatrix constructs exact 2005-2018 chronological columns totaling 616 episodes', () => {
    const matrix = buildBroadcastMatrix(realDataset);
    expect(matrix).toHaveLength(14);
    expect(matrix.map((y) => y.year)).toEqual([
      2005, 2006, 2007, 2008, 2009, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018,
    ]);
    expect(matrix.map((y) => y.count)).toEqual([
      36, 51, 51, 51, 49, 44, 53, 28, 52, 48, 50, 53, 38, 12,
    ]);
    expect(matrix.reduce((sum, y) => sum + y.count, 0)).toBe(616);

    const year2012 = matrix.find((y) => y.year === 2012)!;
    expect(year2012.count).toBe(28);

    for (const col of matrix) {
      expect(col.episodes).toHaveLength(col.count);
      expect(col.eraIds.length).toBeGreaterThan(0);
      for (let i = 1; i < col.episodes.length; i += 1) {
        expect(col.episodes[i].global_number).toBeGreaterThan(col.episodes[i - 1].global_number);
      }
    }
  });

  it('buildSignatureLineages resolves all 41 canonical specials with 0 missing IDs, excludes misclassifications, and staggers close nodes', () => {
    const tracks = buildSignatureLineages(realDataset);
    expect(tracks.map((t) => t.id)).toEqual(['music', 'chase', 'company', 'sports']);

    const trackById = new Map(tracks.map((t) => [t.id, t]));
    expect(trackById.get('music')!.milestones).toHaveLength(10);
    expect(trackById.get('chase')!.milestones).toHaveLength(14);
    expect(trackById.get('company')!.milestones).toHaveLength(5);
    expect(trackById.get('sports')!.milestones).toHaveLength(12);

    // sp-totoga-1 belongs in music lineage even though its raw series_group_id is group:calendar
    expect(
      trackById.get('music')!.milestones.some((m) => m.special.special_id === 'sp-totoga-1')
    ).toBe(true);

    // Misclassified specials in raw data/*.json must NEVER leak into signature lineages
    const allLineageIds = new Set(
      tracks.flatMap((t) => t.milestones.map((m) => m.special.special_id))
    );
    const allLineageTitles = tracks.flatMap((t) =>
      t.milestones.map((m) => m.special.title_ko)
    );
    for (const badId of ['sp-100min-debate-2009', 'sp-jamaica-2014', 'sp-election-2014', 'sp-sixman-2015']) {
      expect(allLineageIds.has(badId)).toBe(false);
    }
    for (const badTitle of ['100분 토론', '자메이카', '선택 2014', '식스맨']) {
      expect(allLineageTitles.some((title) => title.includes(badTitle))).toBe(false);
    }

    // Verify positions, entryEpisode links, and < 5% lane staggering on every track
    for (const track of tracks) {
      for (let i = 0; i < track.milestones.length; i += 1) {
        const m = track.milestones[i];
        expect(m.positionPct).toBeGreaterThanOrEqual(0);
        expect(m.positionPct).toBeLessThanOrEqual(100);
        expect(m.spanPct).toBeGreaterThanOrEqual(0);
        expect([0, 1]).toContain(m.lane);
        if (m.special.entry_episode_id) {
          expect(m.entryEpisode.episode_id).toBe(m.special.entry_episode_id);
        }

        if (i > 0) {
          const prev = track.milestones[i - 1];
          expect(m.positionPct).toBeGreaterThanOrEqual(prev.positionPct);
          if (m.positionPct - prev.positionPct < 5) {
            expect(m.lane).not.toBe(prev.lane);
          }
        }
      }

      // Same-lane adjacent milestones must also keep >= 5% separation
      for (const lane of [0, 1] as const) {
        const laneNodes = track.milestones.filter((m) => m.lane === lane);
        for (let i = 1; i < laneNodes.length; i += 1) {
          expect(laneNodes[i].positionPct - laneNodes[i - 1].positionPct).toBeGreaterThanOrEqual(5);
        }
      }
    }

    // Explicitly verify known close pairs in sports lineage
    const sportsMilestones = trackById.get('sports')!.milestones;
    const speedRacer = sportsMilestones.find((m) => m.special.special_id === 'sp-speed-racer-2014')!;
    const brazilCheer = sportsMilestones.find((m) => m.special.special_id === 'sp-brazil-cheer-2014')!;
    expect(Math.abs(brazilCheer.positionPct - speedRacer.positionPct)).toBeLessThan(5);
    expect(speedRacer.lane).not.toBe(brazilCheer.lane);

    const rice = sportsMilestones.find((m) => m.special.special_id === 'sp-rice-2009')!;
    const nyKfood = sportsMilestones.find((m) => m.special.special_id === 'sp-ny-kfood-2009')!;
    expect(Math.abs(nyKfood.positionPct - rice.positionPct)).toBeLessThan(5);
    expect(rice.lane).not.toBe(nyKfood.lane);
  });

  it('buildSignatureLineages falls back deterministically for small synthetic datasets', () => {
    const epMusic = makeSyntheticEp(10, {
      specialId: 'syn-music-1',
      airDate: '2011-05-07',
      titleKo: '합성 가요제',
      format: ['music_festival'],
    });
    const epChase = makeSyntheticEp(20, {
      specialId: 'syn-chase-1',
      airDate: '2012-09-15',
      titleKo: '합성 추격전',
      format: ['chase'],
    });
    const epCompany = makeSyntheticEp(30, {
      specialId: 'syn-comp-1',
      airDate: '2013-04-20',
      titleKo: '합성 무한상사',
      format: ['sitcom_skit'],
    });
    const epSports1 = makeSyntheticEp(40, {
      specialId: 'syn-sports-1',
      airDate: '2014-03-01',
      titleKo: '합성 장기 도전 1',
      format: ['long_project'],
    });
    const epSports2 = makeSyntheticEp(41, {
      specialId: 'syn-sports-2',
      airDate: '2014-03-15',
      titleKo: '합성 장기 도전 2',
      format: ['long_project'],
    });

    const synthetic: ArchiveDataset = {
      eras: [],
      ontology: realDataset.ontology,
      episodes: [epMusic, epChase, epCompany, epSports1, epSports2],
      specials: [
        makeSyntheticSpecial('syn-music-1', '합성 가요제', epMusic, { seriesGroupId: 'group:music' }),
        makeSyntheticSpecial('syn-chase-1', '합성 추격전', epChase, { seriesGroupId: 'group:chase' }),
        makeSyntheticSpecial('syn-comp-1', '합성 무한상사', epCompany, { seriesGroupId: 'group:company' }),
        makeSyntheticSpecial('syn-sports-1', '합성 장기 도전 1', epSports1, { seriesGroupId: 'group:sports' }),
        makeSyntheticSpecial('syn-sports-2', '합성 장기 도전 2', epSports2, { seriesGroupId: 'group:sports' }),
      ],
      youtubeCatalog: [],
      playlists: [],
      coverageReport: realDataset.coverageReport,
    };

    const tracks = buildSignatureLineages(synthetic);
    const byId = new Map(tracks.map((t) => [t.id, t]));
    expect(byId.get('music')!.milestones.map((m) => m.special.special_id)).toEqual(['syn-music-1']);
    expect(byId.get('chase')!.milestones.map((m) => m.special.special_id)).toEqual(['syn-chase-1']);
    expect(byId.get('company')!.milestones.map((m) => m.special.special_id)).toEqual(['syn-comp-1']);
    expect(byId.get('sports')!.milestones.map((m) => m.special.special_id)).toEqual([
      'syn-sports-1',
      'syn-sports-2',
    ]);
    expect(byId.get('sports')!.milestones[0].lane).toBe(0);
    expect(byId.get('sports')!.milestones[1].lane).toBe(1);
  });

  it('scoreSearchMatch ranks exact/prefix/substring titles above secondary fields and returns 0 on non-match', () => {
    expect(scoreSearchMatch('', { title: '무한상사' })).toBe(0);
    expect(scoreSearchMatch('   ', { title: '무한상사' })).toBe(0);
    expect(scoreSearchMatch('존재하지않는검색어', { title: '무한상사', synopsis: '야유회' })).toBe(0);
    expect(
      scoreSearchMatch('무한상사 없는단어', {
        title: '무한상사 야유회',
        cast: ['유재석'],
      })
    ).toBe(0);

    const exactScore = scoreSearchMatch('무한상사', { title: '무한상사' });
    const prefixScore = scoreSearchMatch('무한상사', { title: '무한상사 야유회' });
    const substringScore = scoreSearchMatch('무한상사', { title: '2016 무한상사 위기의 회사원' });
    const specialScore = scoreSearchMatch('무한상사', {
      title: '1부 오피스 특집',
      specialTitle: '무한상사 야유회',
    });
    const castScore = scoreSearchMatch('유재석', {
      title: '별개 제목',
      cast: ['유재석', '박명수'],
    });
    const guestScore = scoreSearchMatch('지드래곤', {
      title: '별개 제목',
      guests: ['지드래곤'],
    });
    const synopsisScore = scoreSearchMatch('무한상사', {
      title: '별개 제목',
      synopsis: '무한상사 부서 야유회 이야기',
    });

    expect(exactScore).toBeGreaterThan(prefixScore);
    expect(prefixScore).toBeGreaterThan(substringScore);
    expect(substringScore).toBeGreaterThan(specialScore);
    expect(specialScore).toBeGreaterThan(castScore);
    expect(castScore).toBeGreaterThan(guestScore);
    expect(guestScore).toBeGreaterThan(synopsisScore);
    expect(synopsisScore).toBeGreaterThan(0);

    // Episode numbers, globalNumber, titleEn, locations, airDate, and space-insensitive Korean queries
    expect(scoreSearchMatch('410화', { title: '토토가', globalNumber: 410 })).toBeGreaterThan(0);
    expect(scoreSearchMatch('410', { title: '토토가', episodeNumbers: [410] })).toBeGreaterThan(0);
    expect(
      scoreSearchMatch('돈가방', { title: '돈 가방을 갖고 튀어라' })
    ).toBeGreaterThan(0);
    expect(
      scoreSearchMatch('Money Bag', { title: '돈 가방', titleEn: 'Money Bag Special' })
    ).toBeGreaterThan(0);
    expect(
      scoreSearchMatch('여의도', { title: '특집', locations: ['여의도 MBC'] })
    ).toBeGreaterThan(0);
    expect(
      scoreSearchMatch('2012-01-28', { title: '특집', airDate: '2012-01-28' })
    ).toBeGreaterThan(0);
    expect(
      scoreSearchMatch('유재석 무한상사', {
        title: '무한상사 야유회',
        cast: ['유재석', '박명수'],
      })
    ).toBeGreaterThan(0);
  });
});
