from __future__ import annotations

import pytest

from pipeline.crawl_youtube import (
    CURATED_LUV_CHANNEL_ID,
    MBC_ENT_CHANNEL_ID,
    OBUNSUNSAK_CHANNEL_ID,
    OLLKEUL_CHANNEL_ID,
    run_yt_dlp_flat,
)
from pipeline.enrich_ontology import enrich_episodes
from pipeline.match_and_dedup import (
    classify_edited_tier,
    is_invalid_or_live_video,
    match_and_dedup,
    parse_air_date_from_title,
    parse_part_index,
)
from pipeline.models import (
    AvailabilityStatus,
    CanonicalTier,
    RawEpisode,
)


def _sample_episodes_and_specials():
    raw = [
        RawEpisode(
            episode_id="ic-s03-e123",
            global_number=176,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=123,
            air_date="2008-09-27",
            title_en="Be a PD for a day",
            synopsis_en="Members become PDs.",
        ),
        RawEpisode(
            episode_id="ic-s03-e124",
            global_number=177,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=124,
            air_date="2008-10-04",
            title_en="Viewing of the PD Segments",
            synopsis_en="Viewing of the PD Segments.",
        ),
        RawEpisode(
            episode_id="ic-s03-e223",
            global_number=276,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=223,
            air_date="2010-11-06",
            title_en="Seven Viewpoints",
            synopsis_en="Seven Viewpoints in Seoul.",
        ),
        RawEpisode(
            episode_id="ic-s03-e459",
            global_number=512,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=459,
            air_date="2015-12-19",
            title_en="Infinite Challenge Most Wanted #1",
            synopsis_en="Busan Most Wanted chase.",
        ),
    ]
    return enrich_episodes(raw)


def test_air_date_parsing_and_strict_bounds() -> None:
    assert parse_air_date_from_title("[무도] 'PD 특공대' 1편 MBC080927방송") == "2008-09-27"
    assert parse_air_date_from_title('[10月의 무도] "짝꿍" 2편 (MBC 20111022 방송)') == "2011-10-22"
    assert parse_air_date_from_title("[무도] '프로 레슬링' 9편 100731방송") == "2010-07-31"
    assert parse_air_date_from_title("[어디든GO] 자메이카 3편 MBC140301등방송") == "2014-03-01"

    # Reject out-of-range dates (e.g. 2023-04-26 upload leak, pre-2005-04-23, post-2018-04-30)
    assert parse_air_date_from_title("[#핫끌] 무도부터 전참시까지 MBC230426방송") is None
    assert parse_air_date_from_title("[무도] 20230426 하이라이트") is None
    assert parse_air_date_from_title("[무모] MBC050422방송") is None
    assert parse_air_date_from_title("[무도] MBC180501방송") is None
    assert parse_air_date_from_title("[무도] 20110230 방송") is None


def test_invalid_live_and_edited_exclusions() -> None:
    assert is_invalid_or_live_video(None, 900) == "missing_title"
    assert is_invalid_or_live_video("[Private video]", 900) == "private_or_deleted"
    assert is_invalid_or_live_video("[Deleted video]", 900) == "private_or_deleted"
    assert is_invalid_or_live_video("[🔴LIVE] 【올끌】 #무한도전 라이브스트리밍", None) == "live_stream"
    assert is_invalid_or_live_video("[무도] 정상 제목 MBC080927방송", None) == "missing_duration"
    assert is_invalid_or_live_video("[무도] 짧은 쇼츠 MBC080927방송", 89) == "short_under_90s"
    assert is_invalid_or_live_video("[무도] 정상 클립 MBC080927방송", 90) is None

    # Edited channels/keywords rejected even with broadcast date tags
    assert classify_edited_tier(OBUNSUNSAK_CHANNEL_ID, "[무도] 1편 MBC080927방송")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "짜장 VS 짬뽕 먹방 몰아보기 | 무도 MBC090418방송")[0] == CanonicalTier.EDITED_COMPILATION
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[#레빼미] 항도니 특집 MBC081004방송")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 가요제 모음.zip")[0] == CanonicalTier.EDITED_COMPILATION
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 레전드 120분 요약본")[0] == CanonicalTier.EDITED_COMPILATION
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 존버당 레전드")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 시끄러운 asmr")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 무도학개론")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(MBC_ENT_CHANNEL_ID, "[레전드 SONG] 무도가요제")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(MBC_ENT_CHANNEL_ID, "[HOT] 박명수 레전드")[0] == CanonicalTier.EDITED_HIGHLIGHT
    assert classify_edited_tier(OLLKEUL_CHANNEL_ID, "[무도] 'PD 특공대' 1편 MBC080927방송") is None


def test_part_index_parsing() -> None:
    assert parse_part_index("'PD 특공대' 1편 MBC080927방송") == 1
    assert parse_part_index("무한도전 2부 MBC080927방송") == 2
    assert parse_part_index("Infinite Challenge #07 20101106") == 7
    assert parse_part_index("무한도전 (상) MBC070101방송") == 1
    assert parse_part_index("무한도전 (하) MBC070101방송") == 2
    assert parse_part_index("무한도전 (전편) MBC070101방송") == 1
    assert parse_part_index("무한도전 (후편) MBC070101방송") == 2


def test_out_of_order_sorting_dedup_fuzzy_and_playlist_separation() -> None:
    episodes, specials = _sample_episodes_and_specials()

    crawl_data = {
        "ollkeul_upload_entries": [
            # Out-of-order 2편 before 1편 for ic-s03-e123
            {
                "id": "R3yfcOoXF8I",
                "title": "[무도] 'PD 특공대' 2편 MBC080927방송",
                "duration": 958,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            {
                "id": "kj_gXjQcOqg",
                "title": "[무도] 'PD 특공대' 1편 MBC080927방송",
                "duration": 948,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            # Duplicate 1편 (shorter -> loses deterministic tie-break)
            {
                "id": "dup_part1_short",
                "title": "[무도] 'PD 특공대' 1편 MBC080927방송",
                "duration": 900,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            # Edited video WITH exact broadcast date must NEVER enter original slot
            {
                "id": "d0D5cwm_4KA",
                "title": "[#레빼미] 도니특집 MBC080927방송",
                "duration": 1500,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            # Single 1600s clip on ic-s03-e124 (1500..1799s single clip -> partial_available)
            {
                "id": "single_1600_e124",
                "title": "[무도] 'PD 특공대' 4편 MBC081004방송",
                "duration": 1600,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            # Single <300s clip on ic-s03-e223 -> must be downgraded below segmented playlist
            {
                "id": "short_200_e223",
                "title": "[무도] 세븐 뷰 포인트 MBC101106방송",
                "duration": 200,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            # Fuzzy ±3 day date (MBC151216방송 -> 2015-12-19 무도 공개수배)
            {
                "id": "zDXR2sbV99w",
                "title": "[무도] 무도 공개수배 1편 MBC151216방송",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
            {
                "id": "fuzzy_p2_e459",
                "title": "[무도] 무도 공개수배 2편 MBC151216방송",
                "duration": 650,  # 950 + 650 = 1600 (>= 1500 with >=2 parts -> full_available)
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [
            # Cross-channel segmented playlist on ic-s03-e123 (must lose to 올끌 full_available)
            {
                "id": "PL_COMPETING_E123",
                "title": "무한도전 Infinite Challenge 20080927",
                "channel_id": MBC_ENT_CHANNEL_ID,
                "parsed_air_date": "2008-09-27",
                "entries": [
                    {"id": f"mbc_e123_{i}", "title": f"Infinite Challenge #{i:02d} 20080927", "duration": 500, "channel_id": MBC_ENT_CHANNEL_ID}
                    for i in range(1, 5)
                ],
            },
            # Segmented playlist on ic-s03-e223 (must beat <300s single clip)
            {
                "id": "PLF93B1A63B39DA186",
                "title": "무한도전 Infinite Challenge 20101106",
                "channel_id": MBC_ENT_CHANNEL_ID,
                "parsed_air_date": "2010-11-06",
                "entries": [
                    {"id": f"mbc_e223_{i}", "title": f"Infinite Challenge #{i:02d} 20101106", "duration": 500, "channel_id": MBC_ENT_CHANNEL_ID}
                    for i in range(1, 5)
                ],
            },
        ],
        "obunsunsak_videos": [
            {
                "id": "obun_1",
                "title": "[#무한도전] PD 특공대 오분순삭 MBC080927방송",
                "duration": 1000,
                "channel_id": OBUNSUNSAK_CHANNEL_ID,
                "channel": "오분순삭",
            }
        ],
        "curated_playlists": [
            {
                "id": "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX",
                "title": "무한도전 PD 특공대",
                "channel_id": CURATED_LUV_CHANNEL_ID,
                "channel": "A 무한도전 추억속에 허우적 되는중..",
                "entries": [
                    {
                        "id": "kj_gXjQcOqg",
                        "title": "[무도] 'PD 특공대' 1편 MBC080927방송",
                        "duration": 948,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                    {
                        "id": "R3yfcOoXF8I",
                        "title": "[무도] 'PD 특공대' 2편 MBC080927방송",
                        "duration": 958,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                    {
                        "id": "single_1600_e124",
                        "title": "[무도] 'PD 특공대' 4편 MBC081004방송",
                        "duration": 1600,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                ],
            }
        ],
    }

    eps, sps, catalog, playlists, report = match_and_dedup(episodes, specials, crawl_data)
    ep_map = {e.episode_id: e for e in eps}

    # 1. ic-s03-e123: out-of-order fixed to [1, 2], duplicate + cross-channel dedup counted
    e123 = ep_map["ic-s03-e123"]
    assert e123.youtube.availability_status == AvailabilityStatus.FULL_AVAILABLE
    assert [p.part_index for p in e123.youtube.parts] == [1, 2]
    assert [p.video_id for p in e123.youtube.parts] == ["kj_gXjQcOqg", "R3yfcOoXF8I"]
    assert [p.special_playlist_index for p in e123.youtube.parts] == [1, 2]
    assert e123.youtube.special_playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"
    assert e123.youtube.episode_playlist_id is None
    assert e123.youtube.dedup_removed_count == 5  # 1 duplicate part1 + 4 superseded MBC segments

    # 2. ic-s03-e124: 1600s single part -> partial_available (needs >=1800s for 1 part)
    e124 = ep_map["ic-s03-e124"]
    assert e124.youtube.availability_status == AvailabilityStatus.PARTIAL_AVAILABLE
    assert e124.youtube.parts[0].special_playlist_index == 3
    assert e124.youtube.special_playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"

    # 3. ic-s03-e223: <300s single clip loses to MBCentertainment segmented playlist
    e223 = ep_map["ic-s03-e223"]
    assert e223.youtube.availability_status == AvailabilityStatus.SEGMENTED_ONLY
    assert e223.youtube.canonical_tier == CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST
    assert e223.youtube.episode_playlist_id == "PLF93B1A63B39DA186"
    assert e223.youtube.special_playlist_id is None
    assert len(e223.youtube.parts) == 4

    # 4. ic-s03-e459: fuzzy ±3 day + 2 parts totaling 1600s (>=1500s) -> full_available
    e459 = ep_map["ic-s03-e459"]
    assert e459.youtube.availability_status == AvailabilityStatus.FULL_AVAILABLE
    assert e459.youtube.parts[0].match_confidence == 0.85
    assert e459.youtube.parts[0].match_reason == "fuzzy_date_plus_title"

    # 5. Catalog deduplicated by video_id & playlist_ids merged
    cat_by_id = {c.video_id: c for c in catalog}
    assert len(cat_by_id) == len(catalog)
    assert "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX" in cat_by_id["kj_gXjQcOqg"].playlist_ids
    assert report.excluded_edited_count == 2  # d0D5cwm_4KA + obun_1


def test_single_sub_300s_clip_not_promoted() -> None:
    episodes, specials = _sample_episodes_and_specials()
    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "clip_250s",
                "title": "[무도] 짧은 클립 MBC101106방송",
                "duration": 250,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌 (All of MBClassic)",
            }
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }
    eps, _, _, _, _ = match_and_dedup(episodes, specials, crawl_data)
    e223 = next(e for e in eps if e.episode_id == "ic-s03-e223")
    assert e223.youtube.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    assert e223.youtube.parts == []


def test_forbidden_mbcentertainment_playlists_tab_guard() -> None:
    with pytest.raises(ValueError, match="forbidden"):
        run_yt_dlp_flat("https://www.youtube.com/@mbcentertainment/playlists", "forbidden_test")
