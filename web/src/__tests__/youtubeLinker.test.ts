import { afterEach, describe, expect, it } from 'vitest';
import type { ArchiveDataset, Episode, OntologyConfig, PlaylistEntry, Special } from '../types/archive';
import { clearDatasetCache, setDatasetForTest } from '../lib/dataLoader';
import {
  applyYouTubeUrlMode,
  buildEpisodeLinkPlan,
  buildEpisodeQueuePlan,
  buildPartWatchUrl,
  buildSpecialLinkPlan,
  formatYouTubeExport,
  getPartOrdinalInfo,
  MAX_WATCH_VIDEOS_BATCH,
} from '../lib/youtubeLinker';

function makeEpisode(overrides: Partial<Episode> = {}): Episode {
  return {
    episode_id: 'ic-s03-e123',
    global_number: 176,
    era_id: 'era-4-golden-6',
    season_number: 3,
    season_label: '무한도전 본편',
    episode_number: 123,
    air_date: '2008-09-27',
    title_ko: 'PD 특공대 (1)',
    title_en: 'PD Special Force #1',
    ko_source: 'youtube_official',
    special_id: 'sp-pd-special-force',
    synopsis_ko: '멤버들이 직접 PD가 되어 아이템을 제작하는 특집.',
    synopsis_en: 'Members become PDs.',
    filming_locations: ['여의도 MBC'],
    cast_members: ['유재석', '박명수', '정준하', '정형돈', '노홍철', '전진'],
    guests: [],
    runtime_min_est: 70,
    ontology: {
      format: ['sitcom_skit'],
      themes: ['character_chemistry'],
      members_focus: ['no_hongchul', 'group_all'],
      mood: ['chaotic_absurd'],
      viewing_context: ['binge_arc'],
      intensity: 'medium_engage',
    },
    relations: {
      prev_episode_id: 'ic-s03-e122',
      next_episode_id: 'ic-s03-e124',
      sequel_ids: [],
      related_special_ids: [],
    },
    youtube: {
      availability_status: 'full_available',
      canonical_tier: 'original_full_part',
      episode_playlist_id: null,
      special_playlist_id: 'PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX',
      parts: [
        {
          video_id: 'vid_part2',
          part_index: 2,
          special_playlist_index: 2,
          title: "'PD 특공대' 2편",
          channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
          channel_name: '올끌',
          duration_sec: 950,
          tier: 'original_full_part',
          match_confidence: 0.99,
          match_reason: 'exact_air_date_and_part_index',
        },
        {
          video_id: 'vid_part1',
          part_index: 1,
          special_playlist_index: 1,
          title: "'PD 특공대' 1편",
          channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
          channel_name: '올끌',
          duration_sec: 948,
          tier: 'original_full_part',
          match_confidence: 0.99,
          match_reason: 'exact_air_date_and_part_index',
        },
      ],
      dedup_removed_count: 1,
    },
    ...overrides,
  };
}

describe('youtubeLinker', () => {
  it('NEVER uses multi-episode special_playlist_id for single-episode playback', () => {
    const ep = makeEpisode();
    const plan = buildEpisodeLinkPlan(ep);

    expect(plan.isAvailable).toBe(true);
    expect(plan.level).toBe(2);
    expect(plan.playlistId).toBeNull();
    expect(plan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2');
    expect(plan.primaryUrl).not.toContain('PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX');
  });

  it('uses Level 1 episode_playlist_id when available and supports startPartIndex', () => {
    const ep = makeEpisode({
      youtube: {
        availability_status: 'segmented_only',
        canonical_tier: 'original_segmented_playlist',
        episode_playlist_id: 'PLF93B1A63B39DA186',
        special_playlist_id: 'PL_SPECIAL_IGNORE',
        parts: [
          {
            video_id: 'seg1',
            part_index: 1,
            title: '#01',
            channel_id: 'UCiBr0bK06imaMbLc8sAEz0A',
            channel_name: 'MBCentertainment',
            duration_sec: 360,
            tier: 'original_segmented_playlist',
            match_confidence: 0.98,
            match_reason: 'segmented_playlist',
          },
          {
            video_id: 'seg2',
            part_index: 2,
            title: '#02',
            channel_id: 'UCiBr0bK06imaMbLc8sAEz0A',
            channel_name: 'MBCentertainment',
            duration_sec: 380,
            tier: 'original_segmented_playlist',
            match_confidence: 0.98,
            match_reason: 'segmented_playlist',
          },
        ],
        dedup_removed_count: 0,
      },
    });

    const defaultPlan = buildEpisodeLinkPlan(ep);
    expect(defaultPlan.level).toBe(1);
    expect(defaultPlan.playlistId).toBe('PLF93B1A63B39DA186');
    expect(defaultPlan.primaryUrl).toBe('https://www.youtube.com/playlist?list=PLF93B1A63B39DA186');

    const startAtPart2 = buildEpisodeLinkPlan(ep, { startPartIndex: 2 });
    expect(startAtPart2.level).toBe(1);
    expect(startAtPart2.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=seg2&list=PLF93B1A63B39DA186&index=2'
    );
  });

  it('builds Level 1 special playlist link and jumps by special_playlist_index only when requested', () => {
    const ep1 = makeEpisode({
      episode_id: 'ic-s03-e123',
      global_number: 176,
    });
    const ep2 = makeEpisode({
      episode_id: 'ic-s03-e124',
      global_number: 177,
      title_ko: 'PD 특공대 (2)',
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX',
        parts: [
          {
            video_id: 'vid_ep2_p1',
            part_index: 1,
            special_playlist_index: 4,
            title: "'PD 특공대' 4편",
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 910,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact_air_date_and_part_index',
          },
        ],
        dedup_removed_count: 0,
      },
    });

    const special: Special = {
      special_id: 'sp-pd-special-force',
      title_ko: 'PD 특공대',
      summary_ko: '멤버들이 PD가 되어 직접 기획·연출하는 특집',
      era_id: 'era-4-golden-6',
      episode_ids: ['ic-s03-e123', 'ic-s03-e124'],
      episode_count: 2,
      start_date: '2008-09-27',
      end_date: '2008-10-04',
      ontology: ep1.ontology,
      playlist_id: 'PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX',
      availability_status: 'full_available',
      total_original_parts: 3,
      total_duration_sec: 2808,
    };

    const fullPlan = buildSpecialLinkPlan(special, [ep1, ep2]);
    expect(fullPlan.level).toBe(1);
    expect(fullPlan.primaryUrl).toBe(
      'https://www.youtube.com/playlist?list=PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX'
    );

    const jumpPlan = buildSpecialLinkPlan(special, [ep1, ep2], {
      startFromEpisodeId: 'ic-s03-e124',
    });
    expect(jumpPlan.level).toBe(1);
    expect(jumpPlan.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=vid_ep2_p1&list=PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX&index=4'
    );

    // When watched episodes are excluded, fallback to Level 2 unwatched watch_videos queue
    const unwatchedPlan = buildSpecialLinkPlan(special, [ep1, ep2], {
      excludeWatchedIds: new Set(['ic-s03-e123']),
    });
    expect(unwatchedPlan.level).toBe(2);
    expect(unwatchedPlan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=vid_ep2_p1');
  });

  it('strictly chunks watch_videos queues into 50-video batches with episode range labels', () => {
    const episodes: Episode[] = [];
    for (let i = 1; i <= 63; i += 1) {
      episodes.push(
        makeEpisode({
          episode_id: `ic-s03-e${String(i).padStart(3, '0')}`,
          global_number: i,
          episode_number: i,
          youtube: {
            availability_status: 'full_available',
            canonical_tier: 'original_full_part',
            episode_playlist_id: null,
            special_playlist_id: null,
            parts: [
              {
                video_id: `v_${i}_1`,
                part_index: 1,
                title: `${i}화 1편`,
                channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
                channel_name: '올끌',
                duration_sec: 900,
                tier: 'original_full_part',
                match_confidence: 0.99,
                match_reason: 'exact',
              },
              {
                video_id: `v_${i}_2`,
                part_index: 2,
                title: `${i}화 2편`,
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
        })
      );
    }

    // 63 episodes * 2 parts = 126 videos -> 3 batches (50, 50, 26)
    const plan = buildEpisodeQueuePlan(episodes, { labelPrefix: '큐' });
    expect(plan.isAvailable).toBe(true);
    expect(plan.level).toBe(2);
    expect(plan.totalVideos).toBe(126);
    expect(plan.batches).toHaveLength(3);
    expect(plan.batches[0].videoIds).toHaveLength(MAX_WATCH_VIDEOS_BATCH);
    expect(plan.batches[1].videoIds).toHaveLength(MAX_WATCH_VIDEOS_BATCH);
    expect(plan.batches[2].videoIds).toHaveLength(26);

    expect(plan.batches[0].label).toBe('큐 1 · 1~25화 (50편)');
    expect(plan.batches[1].label).toBe('큐 2 · 26~50화 (50편)');
    expect(plan.batches[2].label).toBe('큐 3 · 51~63화 (26편)');
    expect(plan.exportBundle.watchVideosUrls).toHaveLength(3);
  });

  it('converts watch/playlist URLs to Android Intent while keeping /watch_videos as HTTPS', () => {
    const httpsWatch = buildPartWatchUrl('kj_gXjQcOqg', 'https');
    expect(httpsWatch).toBe('https://www.youtube.com/watch?v=kj_gXjQcOqg');

    const intentWatch = buildPartWatchUrl('kj_gXjQcOqg', 'android_intent');
    expect(intentWatch).toBe(
      'intent://www.youtube.com/watch?v=kj_gXjQcOqg#Intent;package=com.google.android.youtube;scheme=https;end'
    );

    const intentPlaylist = applyYouTubeUrlMode(
      'https://www.youtube.com/playlist?list=PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX',
      'android_intent'
    );
    expect(intentPlaylist).toBe(
      'intent://www.youtube.com/playlist?list=PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX#Intent;package=com.google.android.youtube;scheme=https;end'
    );

    // /watch_videos?video_ids=... relies on HTTP 303 redirect (TLGG...) and MUST stay HTTPS
    const watchVideosUrl = 'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2';
    expect(applyYouTubeUrlMode(watchVideosUrl, 'android_intent')).toBe(watchVideosUrl);

    const ep = makeEpisode();
    const intentPlan = buildEpisodeLinkPlan(ep, { urlMode: 'android_intent' });
    expect(intentPlan.primaryUrl).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2'
    );
    expect(intentPlan.primaryHttpsUrl).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2'
    );
    expect(intentPlan.batches[0].url).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2'
    );
    expect(intentPlan.partLinks[0].url).toBe(
      'intent://www.youtube.com/watch?v=vid_part1#Intent;package=com.google.android.youtube;scheme=https;end'
    );

    const queuePlan = buildEpisodeQueuePlan([ep], { urlMode: 'android_intent' });
    expect(queuePlan.primaryUrl).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2'
    );
    expect(queuePlan.batches[0].url).toBe(
      'https://www.youtube.com/watch_videos?video_ids=vid_part1,vid_part2'
    );
  });

  it('filters out any edited tiers, deduplicates video IDs, and formats export bundles', () => {
    const ep = makeEpisode({
      youtube: {
        availability_status: 'partial_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [
          {
            video_id: 'bad_edited',
            part_index: 1,
            title: '오분순삭 요약본',
            channel_id: 'UC9idb-NIhZrI6wkPesc3MUg',
            channel_name: '오분순삭',
            duration_sec: 300,
            tier: 'edited_highlight',
            match_confidence: 0.9,
            match_reason: 'filtered',
          },
          {
            video_id: 'orig_1',
            part_index: 1,
            title: '원본 1편',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 900,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 1,
      },
    });

    const plan = buildEpisodeLinkPlan(ep);
    expect(plan.level).toBe(3);
    expect(plan.totalVideos).toBe(1);
    expect(plan.primaryUrl).toBe('https://www.youtube.com/watch?v=orig_1');

    const bundle = formatYouTubeExport(['idA', 'idB', 'idA']);
    expect(bundle.videoIds).toEqual(['idA', 'idB']);
    expect(bundle.idsNewline).toBe('idA\nidB');
    expect(bundle.idsComma).toBe('idA,idB');
    expect(bundle.urlsNewline).toBe(
      'https://www.youtube.com/watch?v=idA\nhttps://www.youtube.com/watch?v=idB'
    );
  });

  it('returns unavailable plan when episode has no original YouTube parts or playlist', () => {
    const unavailableEp = makeEpisode({
      youtube: {
        availability_status: 'unavailable_on_youtube',
        canonical_tier: 'unavailable',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [],
        dedup_removed_count: 0,
      },
    });

    const plan = buildEpisodeLinkPlan(unavailableEp);
    expect(plan.isAvailable).toBe(false);
    expect(plan.level).toBeNull();
    expect(plan.primaryUrl).toBeNull();
    expect(plan.totalVideos).toBe(0);
  });

  it('uses 1-based playlist position for episode_playlist_id when part_index values have gaps', () => {
    const ep = makeEpisode({
      youtube: {
        availability_status: 'segmented_only',
        canonical_tier: 'original_segmented_playlist',
        episode_playlist_id: 'PL72389288559F7206',
        special_playlist_id: null,
        parts: [2, 4, 5, 6, 7, 8].map((partIdx) => ({
          video_id: `seg_${partIdx}`,
          part_index: partIdx,
          title: `#0${partIdx}`,
          channel_id: 'UCiBr0bK06imaMbLc8sAEz0A',
          channel_name: 'MBCentertainment',
          duration_sec: 360,
          tier: 'original_segmented_playlist',
          match_confidence: 0.98,
          match_reason: 'segmented_playlist',
        })),
        dedup_removed_count: 0,
      },
    });

    const plan = buildEpisodeLinkPlan(ep, { startPartIndex: 6 });
    expect(plan.level).toBe(1);
    // part_index 6 is the 4th item in [2, 4, 5, 6, 7, 8]
    expect(plan.primaryUrl).toBe(
      'https://www.youtube.com/watch?v=seg_6&list=PL72389288559F7206&index=4'
    );
  });

  it('returns unavailable plan for unavailable_on_youtube specials even if playlist_id is set', () => {
    const ep = makeEpisode({
      youtube: {
        availability_status: 'unavailable_on_youtube',
        canonical_tier: 'unavailable',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [],
        dedup_removed_count: 0,
      },
    });
    const special: Special = {
      special_id: 'sp-unavail',
      title_ko: '미등록 특집',
      summary_ko: '유튜브 미등록',
      era_id: 'era-4-golden-6',
      episode_ids: [ep.episode_id],
      episode_count: 1,
      start_date: '2009-01-01',
      end_date: '2009-01-01',
      ontology: ep.ontology,
      playlist_id: 'PL_STALE_OR_EMPTY',
      availability_status: 'unavailable_on_youtube',
      total_original_parts: 0,
      total_duration_sec: 0,
    };

    const plan = buildSpecialLinkPlan(special, [ep]);
    expect(plan.isAvailable).toBe(false);
    expect(plan.level).toBeNull();
    expect(plan.primaryUrl).toBeNull();
    expect(plan.totalVideos).toBe(0);
  });

  afterEach(() => {
    clearDatasetCache();
  });

  it('auto-detects isReverseOrder playlists via getPlaylistById and builds chronological watch_videos queue', () => {
    const ep1 = makeEpisode({
      episode_id: 'ic-s01-e001',
      global_number: 1,
      title_ko: '무모한 도전 1화',
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_REV_AUTO',
        parts: [
          {
            video_id: 'rev_ep1',
            part_index: 1,
            special_playlist_index: 2,
            title: '1화',
            channel_id: 'UCG5bAssl2H0wjLG4BEv5ScQ',
            channel_name: '옛드',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    });
    const ep2 = makeEpisode({
      episode_id: 'ic-s01-e002',
      global_number: 2,
      title_ko: '무모한 도전 2화',
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_REV_AUTO',
        parts: [
          {
            video_id: 'rev_ep2',
            part_index: 1,
            special_playlist_index: 1,
            title: '2화',
            channel_id: 'UCG5bAssl2H0wjLG4BEv5ScQ',
            channel_name: '옛드',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    });

    const special: Special = {
      special_id: 'sp-rev-auto',
      title_ko: '무모한 도전',
      summary_ko: '역순 재생목록 테스트',
      era_id: 'era-1-reckless',
      episode_ids: ['ic-s01-e001', 'ic-s01-e002'],
      episode_count: 2,
      start_date: '2005-04-23',
      end_date: '2005-04-30',
      ontology: ep1.ontology,
      playlist_id: 'PL_REV_AUTO',
      availability_status: 'full_available',
      total_original_parts: 2,
      total_duration_sec: 2400,
    };

    const playlist: PlaylistEntry = {
      playlist_id: 'PL_REV_AUTO',
      title: '무모한 도전 역순 목록',
      channel_id: 'UCG5bAssl2H0wjLG4BEv5ScQ',
      channel_name: '옛드',
      kind: 'curated_official_special',
      verified_official_only: true,
      special_id: 'sp-rev-auto',
      episode_id: null,
      video_ids: ['rev_ep2', 'rev_ep1'],
      item_count: 2,
      total_duration_sec: 2400,
      is_reverse_order: true,
    };

    const ontology: OntologyConfig = {
      axes: {
        format: [{ id: 'sitcom_skit', label_ko: '상황극', description_ko: '상황극' }],
        themes: [{ id: 'character_chemistry', label_ko: '관계성', description_ko: '관계성' }],
        members_focus: [{ id: 'group_all', label_ko: '단체', description_ko: '단체' }],
        mood: [{ id: 'chaotic_absurd', label_ko: '병맛', description_ko: '병맛' }],
        viewing_context: [{ id: 'binge_arc', label_ko: '몰아보기', description_ko: '몰아보기' }],
        intensity: [{ id: 'medium_engage', label_ko: '보통', description_ko: '보통' }],
      },
      taste_questions: [
        {
          question_id: 'q1',
          step_order: 1,
          prompt_ko: '분위기',
          multi_select: false,
          options: [{ option_id: 'o1', label_ko: '상황극', hint_ko: '상황극', tag_weights: {} }],
        },
      ],
    };

    const dataset: ArchiveDataset = {
      eras: [
        {
          era_id: 'era-1-reckless',
          name_ko: '무모한 도전',
          short_label: '1기',
          start_date: '2005-04-23',
          end_date: '2005-10-22',
          episode_count: 2,
          summary_ko: '1기',
          core_cast: ['유재석'],
        },
      ],
      ontology,
      specials: [special],
      episodes: [ep1, ep2],
      youtubeCatalog: [],
      playlists: [playlist],
      coverageReport: {
        generated_at: '2026-12-26T00:00:00Z',
        total_episodes: 2,
        status_counts: {
          full_available: 2,
          partial_available: 0,
          segmented_only: 0,
          unavailable_on_youtube: 0,
        },
        tier_counts: {
          original_full_part: 2,
          original_single_full: 0,
          original_segmented_playlist: 0,
          edited_highlight: 0,
          edited_compilation: 0,
          unavailable: 0,
        },
        total_youtube_videos_scanned: 2,
        unique_catalog_videos: 2,
        dedup_removed_total: 0,
        excluded_edited_count: 0,
        excluded_live_or_invalid_count: 0,
        unmatched_episode_ids: [],
        ko_source_counts: { youtube_official: 0, kowiki: 0, curated_ko: 2, enwiki_localized: 0 },
      },
    };
    setDatasetForTest(dataset);

    // Even without options.isReverseOrder, auto-lookup avoids playlist?list=PL...
    const autoPlan = buildSpecialLinkPlan(special, [ep2, ep1]);
    expect(autoPlan.level).toBe(2);
    expect(autoPlan.playlistId).toBeNull();
    expect(autoPlan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=rev_ep1,rev_ep2');

    const startEp2Plan = buildSpecialLinkPlan(special, [ep1, ep2], {
      startFromEpisodeId: 'ic-s01-e002',
    });
    expect(startEp2Plan.level).toBe(2);
    expect(startEp2Plan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=rev_ep2');
  });

  it('falls back to watch_videos queue when startFromEpisodeId > Ep1 on overlap=0 playlist without special_playlist_index', () => {
    const ep1 = makeEpisode({
      episode_id: 'ic-s03-e169',
      global_number: 222,
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_OVERLAP_ZERO',
        parts: [
          {
            video_id: 'tail_1',
            part_index: 1,
            special_playlist_index: null,
            title: '꼬리잡기 1화',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    });
    const ep2 = makeEpisode({
      episode_id: 'ic-s03-e170',
      global_number: 223,
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_OVERLAP_ZERO',
        parts: [
          {
            video_id: 'tail_2',
            part_index: 1,
            special_playlist_index: null,
            title: '꼬리잡기 2화',
            channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
            channel_name: '올끌',
            duration_sec: 1200,
            tier: 'original_full_part',
            match_confidence: 0.99,
            match_reason: 'exact',
          },
        ],
        dedup_removed_count: 0,
      },
    });
    const special: Special = {
      special_id: 'sp-tail-overlap0',
      title_ko: '꼬리잡기 특집',
      summary_ko: 'overlap=0 curated playlist',
      era_id: 'era-4-golden-6',
      episode_ids: ['ic-s03-e169', 'ic-s03-e170'],
      episode_count: 2,
      start_date: '2009-09-05',
      end_date: '2009-09-12',
      ontology: ep1.ontology,
      playlist_id: 'PL_OVERLAP_ZERO',
      availability_status: 'full_available',
      total_original_parts: 2,
      total_duration_sec: 2400,
    };

    // Starting at Ep1 uses Level 1 playlist?list=PL...
    const fromEp1 = buildSpecialLinkPlan(special, [ep1, ep2], {
      startFromEpisodeId: 'ic-s03-e169',
    });
    expect(fromEp1.level).toBe(1);
    expect(fromEp1.primaryUrl).toBe('https://www.youtube.com/playlist?list=PL_OVERLAP_ZERO');

    // Starting at Ep2 (after Ep1) with no special_playlist_index MUST fall back to Level 2 watch_videos starting at ep2!
    const fromEp2 = buildSpecialLinkPlan(special, [ep1, ep2], {
      startFromEpisodeId: 'ic-s03-e170',
    });
    expect(fromEp2.level).toBe(2);
    expect(fromEp2.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=tail_2');
  });

  it('computes 1-based ordinal info for sparse/non-1-based part_index lists', () => {
    const ep = makeEpisode({
      youtube: {
        availability_status: 'partial_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: null,
        parts: [4, 5, 6].map((partIndex) => ({
          video_id: `v_p${partIndex}`,
          part_index: partIndex,
          title: `${partIndex}편`,
          channel_id: 'UChY4PXxJI0aJYsGT1X6INWA',
          channel_name: '올끌',
          duration_sec: 900,
          tier: 'original_full_part',
          match_confidence: 0.99,
          match_reason: 'exact',
        })),
        dedup_removed_count: 0,
      },
    });
    expect(getPartOrdinalInfo(ep, 4)).toEqual({ ordinal: 1, total: 3, rawPartIndex: 4 });
    expect(getPartOrdinalInfo(ep, 6)).toEqual({ ordinal: 3, total: 3, rawPartIndex: 6 });
  });

  it('falls back to buildEpisodeQueuePlan when PL playlist skips playable Part 1 while indexing later episodes', () => {
    const ep1 = makeEpisode({
      episode_id: 'ic-s03-e268',
      global_number: 321,
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_SKIPS_PART1',
        parts: [
          {
            video_id: 'part1_vid',
            part_index: 1,
            special_playlist_index: null,
            title: '1화 1편',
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
    });
    const ep2 = makeEpisode({
      episode_id: 'ic-s03-e269',
      global_number: 322,
      youtube: {
        availability_status: 'full_available',
        canonical_tier: 'original_full_part',
        episode_playlist_id: null,
        special_playlist_id: 'PL_SKIPS_PART1',
        parts: [
          {
            video_id: 'part2_vid',
            part_index: 1,
            special_playlist_index: 1,
            title: '2화 1편',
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
    });
    const special: Special = {
      special_id: 'sp-skip-p1',
      title_ko: '1화 누락 플레이리스트 특집',
      summary_ko: '방어선 테스트',
      era_id: 'era-4-golden-6',
      episode_ids: ['ic-s03-e268', 'ic-s03-e269'],
      episode_count: 2,
      start_date: '2011-09-24',
      end_date: '2011-10-01',
      ontology: ep1.ontology,
      playlist_id: 'PL_SKIPS_PART1',
      availability_status: 'full_available',
      total_original_parts: 2,
      total_duration_sec: 1800,
    };

    const plan = buildSpecialLinkPlan(special, [ep1, ep2]);
    expect(plan.level).toBe(2);
    expect(plan.playlistId).toBeNull();
    expect(plan.primaryUrl).toBe('https://www.youtube.com/watch_videos?video_ids=part1_vid,part2_vid');
  });
});
