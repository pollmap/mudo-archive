from __future__ import annotations

import json
from pathlib import Path

from pipeline.crawl_youtube import MBC_ENT_CHANNEL_ID, OLLKEUL_CHANNEL_ID, YETDEU_CHANNEL_ID
from pipeline.enrich_ontology import enrich_episodes
from pipeline.match_and_dedup import (
    _extract_quoted_segments,
    _split_monthly_quote_and_ep_hint,
    match_and_dedup,
)
from pipeline.models import AvailabilityStatus, CanonicalTier, RawEpisode

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent


def _base_crawl(oll_videos=None, yet_videos=None, playlists=None):
    return {
        "ollkeul_upload_entries": oll_videos or [],
        "ollkeul_playlists": [],
        "yetdeu_upload_entries": yet_videos or [],
        "yetdeu_playlists": [],
        "mbc_episode_playlists": playlists or [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }


def test_mbc_segmented_playlist_5seg_900s_and_guards() -> None:
    raw = [
        RawEpisode(
            episode_id="ic-s03-e493",
            global_number=546,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=493,
            air_date="2016-08-13",
            title_en="LA Special (1)",
            synopsis_en="LA coaster.",
        ),
        RawEpisode(
            episode_id="ic-s03-e440",
            global_number=493,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=440,
            air_date="2015-08-08",
            title_en="2015 Music Festival (6)",
            synopsis_en="Rehearsal.",
        ),
        RawEpisode(
            episode_id="ic-s03-e535",
            global_number=588,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=535,
            air_date="2017-06-24",
            title_en="Dance with Hyori (2)",
            synopsis_en="Dance with Hyori.",
        ),
        RawEpisode(
            episode_id="ic-s03-e536",
            global_number=589,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=536,
            air_date="2017-07-01",
            title_en="Kim Soo Hyun Bowling",
            synopsis_en="Kim Soo Hyun.",
        ),
    ]
    eps, specs = enrich_episodes(raw)

    # 9 short segments (~1000s total, >=5 & >=900s) for e493
    e493_segs = [
        {"id": f"e493_s{i}", "title": f"[Infinite Challenge] clip {i} 20160813", "duration": 115, "channel_id": MBC_ENT_CHANNEL_ID}
        for i in range(1, 10)
    ]
    # Shorter MBC playlist (1050s) vs longer 올끌 partial (1198s) -> Guard 1 preserves 올끌
    e440_segs = [
        {"id": f"e440_s{i}", "title": f"[Infinite Challenge] rehearsal {i} 20150808", "duration": 175, "channel_id": MBC_ENT_CHANNEL_ID}
        for i in range(1, 7)
    ]
    oll_e440 = {
        "id": "oll_e440_1",
        "title": "[8月의 무도] \"2015 무한도전 가요제\" 6편 infinite challenge (MBC 20150808 방송)",
        "duration": 1198,
        "channel_id": OLLKEUL_CHANNEL_ID,
    }
    # Multi-date 20170624&0701 where 0624 meets >=5 & >=900s and 0701 does NOT -> Guard 2 assigns 0624 only
    multi_segs = [
        {"id": f"m0624_{i}", "title": f"[Infinite Challenge] Hyori {i} 20170624", "duration": 190, "channel_id": MBC_ENT_CHANNEL_ID}
        for i in range(1, 6)
    ] + [
        {"id": f"m0701_{i}", "title": f"[Infinite Challenge] SooHyun {i} 20170701", "duration": 150, "channel_id": MBC_ENT_CHANNEL_ID}
        for i in range(1, 4)
    ]

    crawl = _base_crawl(
        oll_videos=[oll_e440],
        playlists=[
            {"id": "PL_E493", "title": "Infinite Challenge 무한도전 20160813", "parsed_air_date": "2016-08-13", "entries": e493_segs},
            {"id": "PL_E440", "title": "Infinite Challenge 무한도전 20150808", "parsed_air_date": "2015-08-08", "entries": e440_segs},
            {"id": "PL_MULTI", "title": "Infinite Challenge 무한도전 20170624&0701", "parsed_air_dates": ["2017-06-24", "2017-07-01"], "entries": multi_segs},
        ],
    )

    res_eps, _, _, _, _ = match_and_dedup(eps, specs, crawl)
    by_id = {e.episode_id: e for e in res_eps}

    assert by_id["ic-s03-e493"].youtube.availability_status == AvailabilityStatus.SEGMENTED_ONLY
    assert by_id["ic-s03-e440"].youtube.availability_status == AvailabilityStatus.PARTIAL_AVAILABLE
    assert [p.video_id for p in by_id["ic-s03-e440"].youtube.parts] == ["oll_e440_1"]
    assert by_id["ic-s03-e535"].youtube.availability_status == AvailabilityStatus.SEGMENTED_ONLY
    assert all("20170624" in p.title for p in by_id["ic-s03-e535"].youtube.parts)
    assert by_id["ic-s03-e536"].youtube.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE


def test_season1_and_2_duration_calibration_and_part1_guard() -> None:
    raw = [
        RawEpisode(
            episode_id="ic-s01-e003",
            global_number=3,
            season_number=1,
            season_label="무모한 도전 (1기)",
            episode_number=3,
            air_date="2005-05-07",
            title_en="Cruise Ship vs Duck Boat",
            synopsis_en="Race against a cruise ship.",
        ),
        RawEpisode(
            episode_id="ic-s02-e002",
            global_number=29,
            season_number=2,
            season_label="무리한 도전 / 퀴즈의 달인 (2기)",
            episode_number=2,
            air_date="2005-11-05",
            title_en="Humans vs Horse",
            synopsis_en="Run against a horse.",
        ),
        RawEpisode(
            episode_id="ic-s02-e010",
            global_number=37,
            season_number=2,
            season_label="무리한 도전 / 퀴즈의 달인 (2기)",
            episode_number=10,
            air_date="2006-01-07",
            title_en="Master of Quiz New Year",
            synopsis_en="Part 1 only missing part 2.",
        ),
        RawEpisode(
            episode_id="ic-s01-e026",
            global_number=26,
            season_number=1,
            season_label="무모한 도전 (1기)",
            episode_number=26,
            air_date="2005-10-15",
            title_en="Lipstick on Roller Coaster",
            synopsis_en="Unuploaded.",
        ),
    ]
    eps, specs = enrich_episodes(raw)
    crawl = _base_crawl(
        yet_videos=[
            {"id": "s1_e03_t11", "title": "무모한 도전 3회 ★무한도전 1기★", "duration": 910, "channel_id": YETDEU_CHANNEL_ID},
            {"id": "s2_e02_t11", "title": "무리한 도전 2회 ★무한도전 2기★", "duration": 641, "channel_id": YETDEU_CHANNEL_ID},
            {"id": "s2_e10_p1t", "title": "무리한 도전 10회 #1 ★무한도전 2기★", "duration": 950, "channel_id": YETDEU_CHANNEL_ID},
        ]
    )
    res_eps, _, _, _, _ = match_and_dedup(eps, specs, crawl)
    by_id = {e.episode_id: e for e in res_eps}

    assert by_id["ic-s01-e003"].youtube.availability_status == AvailabilityStatus.FULL_AVAILABLE
    assert by_id["ic-s02-e002"].youtube.availability_status == AvailabilityStatus.PARTIAL_AVAILABLE
    assert by_id["ic-s02-e010"].youtube.availability_status == AvailabilityStatus.PARTIAL_AVAILABLE
    assert by_id["ic-s01-e026"].youtube.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE


def test_monthly_quote_extraction_and_aliases() -> None:
    t_mixed1 = '[3月의 무도] 번지팀 “오마이텐트" 1편 infinite challenge'
    t_mixed2 = '[1月의 무도] 뉴스가 하고 싶어 "한 시간 전 1＂ infinite challenge'
    t_nested = '[2月의 무도] 길과 명수의 아련한 \'첫\'00..."무도는 \'첫\'사랑을 싣고" infinite challenge'
    assert _extract_quoted_segments(t_mixed1)[0][0] == "오마이텐트"
    assert _extract_quoted_segments(t_mixed2)[0][0] == "한 시간 전 1"
    assert _extract_quoted_segments(t_nested)[0][0] == "무도는 '첫'사랑을 싣고"

    assert _split_monthly_quote_and_ep_hint("if 만약에 특집-우결 노홍철 편 1") == ("만약에if", None)
    assert _split_monthly_quote_and_ep_hint("봄날은 온다: 시청률특공대") == ("시청률특공대", None)
    assert _split_monthly_quote_and_ep_hint("스피드레이서:결전의 서막", " 3편") == ("스피드레이서", None)
    assert _split_monthly_quote_and_ep_hint("식스맨", " 4") == ("식스맨", 4)
    assert _split_monthly_quote_and_ep_hint("생방송 시청률 대결") == ("tv전쟁", None)
    assert _split_monthly_quote_and_ep_hint("무도는 '첫'사랑을 싣고") == ("tv는사랑을싣고", None)
    assert _split_monthly_quote_and_ep_hint("2015 무한뉴스") == ("2015하반기무한뉴스", None)
    assert _split_monthly_quote_and_ep_hint("쩐의 전쟁 2 장사시작") == ("쩐의전쟁2", None)


def test_rebuilt_catalog_m1_recoveries_and_guards() -> None:
    eps = {e["episode_id"]: e for e in json.loads((PROJECT_ROOT / "data" / "episodes.json").read_text(encoding="utf-8"))}
    sps = {s["special_id"]: s for s in json.loads((PROJECT_ROOT / "data" / "specials.json").read_text(encoding="utf-8"))}
    cov = json.loads((PROJECT_ROOT / "data" / "coverage_report.json").read_text(encoding="utf-8"))

    assert cov["tier_counts"]["edited_highlight"] == 0
    assert cov["tier_counts"]["edited_compilation"] == 0
    assert cov["thumbnail_probe_stats"]["optimistic_fallback_count"] == 0

    # Recovered MBC segmented + preserved longer 올끌
    assert eps["ic-s03-e493"]["youtube"]["availability_status"] == "segmented_only"
    assert eps["ic-s03-e478"]["youtube"]["availability_status"] == "segmented_only"
    assert eps["ic-s03-e521"]["youtube"]["availability_status"] == "segmented_only"
    assert eps["ic-s03-e440"]["youtube"]["availability_status"] == "partial_available"
    assert eps["ic-s03-e511"]["youtube"]["availability_status"] == "partial_available"

    # Monthly recoveries
    for eid in ("ic-s03-e235", "ic-s03-e363", "ic-s03-e364", "ic-s03-e365", "ic-s03-e404", "ic-s03-e470", "ic-s03-e471"):
        assert eps[eid]["youtube"]["availability_status"] != "unavailable_on_youtube"
    for eid in ("ic-s03-e402", "ic-s03-e458", "ic-s03-e506", "ic-s03-e552", "ic-s03-e553"):
        assert eps[eid]["youtube"]["availability_status"] == "full_available"

    # Multi-corner ordering + single-corner e279 preserved + e549 ascending
    assert "히든카드" in eps["ic-s03-e530"]["youtube"]["parts"][0]["title"]
    assert [p["part_index"] for p in eps["ic-s03-e530"]["youtube"]["parts"]] == [1, 2, 3]
    assert "TV특강" in eps["ic-s03-e330"]["youtube"]["parts"][0]["title"]
    assert [p["part_index"] for p in eps["ic-s03-e279"]["youtube"]["parts"]] == [4, 5, 6]
    assert "2" not in eps["ic-s03-e549"]["youtube"]["parts"][0]["title"].split("하와 수")[1]

    # Newly linked multi-episode special playlists + preserved sp-get-close-2006 + skipped-Ep1 None
    assert sps["sp-get-close-2006"]["playlist_id"] == "PLmoHGB_WydFFFtrrga2KueFgE40-bo-3T"
    for sid in ("sp-money-bag-2", "sp-hanamana-2017", "sp-legal-eagles-2010", "sp-seven-special", "sp-mudo-dream-2015", "sp-sseulchinso-2013", "sp-ny-kfood-2009"):
        assert sps[sid]["playlist_id"] is not None
    assert sps["sp-new-recruit-2007"]["playlist_id"] is None
    assert sps["sp-delivery-2015"]["playlist_id"] is None
    assert sps["sp-csat-2018"]["playlist_id"] is None


def test_gate2_reviewer_regressions_noncontamination_and_mbc_4eps() -> None:
    eps = {e["episode_id"]: e for e in json.loads((PROJECT_ROOT / "data" / "episodes.json").read_text(encoding="utf-8"))}

    # 1. Cross-month Pass 2 non-contamination & backward 3편 guard
    assert all("식객" not in p["title"] for p in eps["ic-s03-e182"]["youtube"]["parts"])
    assert all("식객" not in p["title"] for p in eps["ic-s03-e183"]["youtube"]["parts"])
    assert all("3편" not in p["title"] for p in eps["ic-s03-e473"]["youtube"]["parts"])

    # 2. Additional multi-corner '/' episodes reordered chronologically
    assert "프로 레슬링" in eps["ic-s03-e208"]["youtube"]["parts"][0]["title"]
    assert "프로 레슬링" in eps["ic-s03-e210"]["youtube"]["parts"][0]["title"]
    assert "와이키키 브라더스" in eps["ic-s03-e324"]["youtube"]["parts"][0]["title"]
    assert "무한상사" in eps["ic-s03-e333"]["youtube"]["parts"][0]["title"]
    assert "스피드레이서" in eps["ic-s03-e388"]["youtube"]["parts"][0]["title"]
    assert "개그동아리 MT" in eps["ic-s03-e290"]["youtube"]["parts"][0]["title"]
    assert "정준하 속아주길 바래" in eps["ic-s03-e048"]["youtube"]["parts"][0]["title"]

    # 3. Official MBCentertainment single/multi-part recoveries
    assert eps["ic-s03-e118"]["youtube"]["availability_status"] == "full_available"
    assert [p["video_id"] for p in eps["ic-s03-e118"]["youtube"]["parts"]] == [
        "o3kLRDFXOo4",
        "ZnQCqHr73gI",
        "2iwZ156gedA",
        "NG2vyW1tMJk",
    ]
    assert eps["ic-s01-e026"]["youtube"]["availability_status"] == "full_available"
    assert [p["video_id"] for p in eps["ic-s01-e026"]["youtube"]["parts"]] == ["Mh-rDQKUkFM"]
    assert eps["ic-s01-e027"]["youtube"]["availability_status"] == "full_available"
    assert [p["video_id"] for p in eps["ic-s01-e027"]["youtube"]["parts"]] == ["LSzFs01U0FU"]
    assert eps["ic-s03-e106"]["youtube"]["availability_status"] == "partial_available"
    assert [p["video_id"] for p in eps["ic-s03-e106"]["youtube"]["parts"]] == [
        "CvqL4cIsTh4",
        "_whFPMK_7g4",
        "VbdOlwKXb0Q",
    ]
    assert eps["ic-s03-e447"]["youtube"]["availability_status"] == "partial_available"
    assert len(eps["ic-s03-e447"]["youtube"]["parts"]) == 5

