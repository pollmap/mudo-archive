from __future__ import annotations

import json
from pathlib import Path

from pipeline.crawl_youtube import MBC_ENT_CHANNEL_ID, OLLKEUL_CHANNEL_ID
from pipeline.enrich_ontology import enrich_episodes
from pipeline.korean_catalog_data import parse_guests_to_ko
from pipeline.match_and_dedup import match_and_dedup
from pipeline.models import AvailabilityStatus, PlaylistEntry, RawEpisode, Special, YouTubeCatalogItem

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"


def test_curated_playlist_title_fallback_does_not_cross_match_wrong_year_special() -> None:
    """
    Repro: A playlist titled '무한도전 쩐의 전쟁' whose videos aired on 2011-04-09
    must NOT be matched via substring fallback to a 2014 sequel special '쩐의 전쟁 2'.
    """
    raw = [
        RawEpisode(
            episode_id="ic-s03-e244",
            global_number=297,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=244,
            air_date="2011-04-09",
            title_en="War of Money",
            synopsis_en="War of Money 2011.",
        ),
        RawEpisode(
            episode_id="ic-s03-e404",
            global_number=457,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=404,
            air_date="2014-11-15",
            title_en="War of Money 2 #1",
            synopsis_en="War of Money 2 part 1.",
        ),
        RawEpisode(
            episode_id="ic-s03-e405",
            global_number=458,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=405,
            air_date="2014-11-22",
            title_en="War of Money 2 #2",
            synopsis_en="War of Money 2 part 2.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "vid_2011_1",
                "title": "[무도] 쩐의 전쟁 1편 MBC110409방송",
                "duration": 950,
                "channel_id": "UChY4PXxJI0aJYsGT1X6INWA",
                "channel": "올끌",
            },
            {
                "id": "vid_2011_2",
                "title": "[무도] 쩐의 전쟁 2편 MBC110409방송",
                "duration": 950,
                "channel_id": "UChY4PXxJI0aJYsGT1X6INWA",
                "channel": "올끌",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [
            {
                "id": "PLmoHGB_WydFGFljq_ZwhJuUqwnnqj6G67",
                "title": "무한도전 쩐의 전쟁",
                "channel_id": "UC_curated",
                "channel": "curated",
                "entries": [
                    {
                        "id": "vid_2011_1",
                        "title": "[무도] 쩐의 전쟁 1편 MBC110409방송",
                        "duration": 950,
                        "channel_id": "UChY4PXxJI0aJYsGT1X6INWA",
                    },
                    {
                        "id": "vid_2011_2",
                        "title": "[무도] 쩐의 전쟁 2편 MBC110409방송",
                        "duration": 950,
                        "channel_id": "UChY4PXxJI0aJYsGT1X6INWA",
                    },
                ],
            }
        ],
    }

    _, out_specials, _, out_playlists, _ = match_and_dedup(episodes, specials, crawl_data)
    war2 = next(sp for sp in out_specials if sp.special_id == "sp-war-of-money-2")
    assert war2.playlist_id != "PLmoHGB_WydFGFljq_ZwhJuUqwnnqj6G67"
    pl = next(p for p in out_playlists if p.playlist_id == "PLmoHGB_WydFGFljq_ZwhJuUqwnnqj6G67")
    assert pl.special_id != "sp-war-of-money-2"


def test_live_special_playlists_overlap_their_assigned_special_episodes() -> None:
    """
    Every Special.playlist_id / PlaylistEntry.special_id in data/*.json must actually
    contain videos matched to episodes belonging to that Special (no cross-year mismatch).
    """
    specials = [Special.model_validate(x) for x in json.loads((DATA_DIR / "specials.json").read_text(encoding="utf-8"))]
    playlists = [PlaylistEntry.model_validate(x) for x in json.loads((DATA_DIR / "playlists.json").read_text(encoding="utf-8"))]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in json.loads((DATA_DIR / "youtube_catalog.json").read_text(encoding="utf-8"))]

    sp_by_id = {sp.special_id: sp for sp in specials}
    cat_by_vid = {c.video_id: c for c in catalog}

    mismatches: list[str] = []
    for pl in playlists:
        if not pl.special_id:
            continue
        sp = sp_by_id[pl.special_id]
        sp_eps = set(sp.episode_ids)
        pl_eps = {
            cat_by_vid[vid].matched_episode_id
            for vid in pl.video_ids
            if vid in cat_by_vid and cat_by_vid[vid].matched_episode_id
        }
        if pl_eps and not (pl_eps & sp_eps):
            mismatches.append(
                f"{pl.playlist_id} ('{pl.title}', eps={sorted(pl_eps)}) -> {sp.special_id} ('{sp.title_ko}', eps={sorted(sp_eps)})"
            )

    assert not mismatches, "Cross-year/wrong special playlist mappings found:\n" + "\n".join(mismatches)


def test_wrong_date_title_collision_blocked_and_slot_prefers_title_similarity() -> None:
    """
    Repro: ic-s03-e301 (2012-10-27, 300회 특집 - 쉼표 (2)) must block uploader date-typo
    '어떤 가요' (actually 2013-01-05 ic-s03-e311) AND resolve part_index=4 collision in favor
    of '쉼표 4편' over '해님달님 4편' even if 해님달님 has longer duration.
    """
    raw = [
        RawEpisode(
            episode_id="ic-s03-e301",
            global_number=354,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=301,
            air_date="2012-10-27",
            title_en="Comma Special #2",
            synopsis_en="300th Episode Comma Special.",
        ),
        RawEpisode(
            episode_id="ic-s03-e311",
            global_number=364,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=311,
            air_date="2013-01-05",
            title_en="Park Myung-soo's How About This Song?",
            synopsis_en="How About This Song music festival.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "cs1qOjUVq50",
                "title": '[무도] “어떤 가요” 1편 (MBC 20121027 방송)',
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "w3-SA8Twljg",
                "title": "[무도] '무한도전 해님달님' 4편 MBC121027방송",
                "duration": 1266,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "BaLPFByPBcA",
                "title": '[무도] “쉼표” 4편 (MBC 20121027 방송)',
                "duration": 952,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }
    eps, _, catalog, _, _ = match_and_dedup(episodes, specials, crawl_data)
    ep_map = {e.episode_id: e for e in eps}
    e301_vids = [p.video_id for p in ep_map["ic-s03-e301"].youtube.parts]
    assert "cs1qOjUVq50" not in e301_vids
    assert "BaLPFByPBcA" in e301_vids

    cat_by_vid = {c.video_id: c for c in catalog}
    assert cat_by_vid["BaLPFByPBcA"].matched_episode_id == "ic-s03-e301"
    assert cat_by_vid["cs1qOjUVq50"].matched_episode_id != "ic-s03-e301"


def test_same_day_cobroadcast_corner_protected_and_gil_substring_fixed() -> None:
    """
    Repro: ic-s03-e020 (2006-09-23, 친해지길 바라) aired before Gil joined and has
    '친해지길' which must NOT trigger members_focus='gil', while co-broadcast corner
    '초등학교에 가다' on 2006-09-23 must remain protected.
    """
    raw = [
        RawEpisode(
            episode_id="ic-s03-e020",
            global_number=73,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=20,
            air_date="2006-09-23",
            title_en="Please Be Intimate Note #1",
            synopsis_en="Haha and Park Myung-soo try to become friends.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    assert "gil" not in episodes[0].ontology.members_focus

    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "e20_school1",
                "title": "[무도] '초등학교에 가다' 1편 MBC060923방송",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            }
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }
    eps, _, _, _, _ = match_and_dedup(episodes, specials, crawl_data)
    assert eps[0].youtube.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    assert [p.video_id for p in eps[0].youtube.parts] == ["e20_school1"]


def test_curated_mbc_segmented_does_not_orphan_and_playlist_sanitizes_per_item() -> None:
    """
    Repro: MBCentertainment segmented videos inside curated_playlists must enter
    episode.youtube.parts (0 orphans), and curated playlists with 1 short/private item
    must strip bad items and retain the clean official items.
    """
    raw = [
        RawEpisode(
            episode_id="ic-s03-e133",
            global_number=186,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=133,
            air_date="2008-12-06",
            title_en="2009 Calendar Special #1",
            synopsis_en="Making the 2009 calendar.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [
            {
                "id": "PL_CURATED_CALENDAR",
                "title": "무한도전 2009 달력특집",
                "channel_id": "UC_curated",
                "channel": "curated",
                "entries": [
                    {
                        "id": "bad_short_1",
                        "title": "짧은 쇼츠",
                        "duration": 45,
                        "channel_id": MBC_ENT_CHANNEL_ID,
                    },
                    {
                        "id": "6OmYxQ4SOUo",
                        "title": "Infinite Challenge #01 20081206",
                        "duration": 520,
                        "channel_id": MBC_ENT_CHANNEL_ID,
                    },
                    {
                        "id": "DIdxdHDeB5g",
                        "title": "Infinite Challenge #02 20081206",
                        "duration": 510,
                        "channel_id": MBC_ENT_CHANNEL_ID,
                    },
                ],
            }
        ],
    }
    eps, _, catalog, playlists, _ = match_and_dedup(episodes, specials, crawl_data)
    e133 = eps[0]
    assert e133.youtube.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    part_vids = {p.video_id for p in e133.youtube.parts}
    assert {"6OmYxQ4SOUo", "DIdxdHDeB5g"}.issubset(part_vids)

    cat_by_vid = {c.video_id: c for c in catalog}
    for vid in ("6OmYxQ4SOUo", "DIdxdHDeB5g"):
        assert cat_by_vid[vid].matched_episode_id == "ic-s03-e133"
        assert vid in part_vids

    pl = next((p for p in playlists if p.playlist_id == "PL_CURATED_CALENDAR"), None)
    assert pl is not None
    assert pl.verified_official_only is True
    assert "bad_short_1" not in pl.video_ids
    assert pl.video_ids == ["6OmYxQ4SOUo", "DIdxdHDeB5g"]


def test_cross_month_monthly_mudo_rescue_and_guest_narrative_cleanup() -> None:
    """
    Repro: [6月의 무도] "여드름 브레이크" 1편 across June-July boundary must rescue
    monthly videos without dropping as no_valid_air_date, and parse_guests_to_ko must
    reject Wikipedia English narrative fragments.
    """
    cleaned_guests = parse_guests_to_ko(
        "Kim Tae-hee, both the popularity of Infinite Challenge, SS501 In an unaired incident, "
        "My Daughter, Gangwon, Korean Soldiers, MBC PDs, Justice Party"
    )
    assert "김태희" in cleaned_guests
    assert not any("both the" in g or "unaired" in g for g in cleaned_guests)
    for bad in ("My Daughter", "Gangwon", "Korean Soldiers", "MBC PDs", "Justice Party"):
        assert not any(bad.lower() in g.lower() for g in cleaned_guests), f"Bad guest token leaked: {bad}"

    raw = [
        RawEpisode(
            episode_id="ic-s03-e158",
            global_number=211,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=158,
            air_date="2009-06-20",
            title_en="Acne Break #1",
            synopsis_en="Acne Break chase part 1.",
        ),
        RawEpisode(
            episode_id="ic-s03-e159",
            global_number=212,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=159,
            air_date="2009-06-27",
            title_en="Acne Break #2",
            synopsis_en="Acne Break chase part 2.",
        ),
        RawEpisode(
            episode_id="ic-s03-e160",
            global_number=213,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=160,
            air_date="2009-07-04",
            title_en="Acne Break #3",
            synopsis_en="Acne Break chase part 3.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "acne_m_1",
                "title": '[6月의 무도] "여드름 브레이크" 1편',
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "acne_m_2",
                "title": '[6月의 무도] "여드름 브레이크" 2편',
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "acne_m_3",
                "title": '[6月의 무도] "여드름 브레이크" 3편',
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }
    eps, _, catalog, _, _ = match_and_dedup(episodes, specials, crawl_data)
    matched_count = sum(1 for e in eps if e.youtube.parts)
    assert matched_count >= 2, f"Expected cross-month 여드름 브레이크 rescue, got {matched_count} matched eps"
    assert any(c.matched_episode_id is not None for c in catalog)


def test_probe_thumbnails_rejects_placeholder_and_offline_fallback(tmp_path) -> None:
    from unittest.mock import patch
    from pipeline.probe_thumbnails import probe_single_video, resolve_thumbnails_for_ids

    class _Resp:
        def __init__(self, status: int, content_length: int) -> None:
            self.status = status
            self.headers = {"Content-Length": str(content_length)}

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def _fake_urlopen(req, timeout: float = 5.0):
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if "maxresdefault.jpg" in url:
            return _Resp(404, 0)
        if "sddefault.jpg" in url:
            # Tiny YouTube gray placeholder (< 4000 bytes) must be rejected
            return _Resp(200, 1097)
        if "hqdefault.jpg" in url:
            return _Resp(200, 18500)
        return _Resp(200, 9000)

    with patch("pipeline.probe_thumbnails.urllib.request.urlopen", side_effect=_fake_urlopen):
        res = probe_single_video("test1234567")
        assert res is not None
        assert res["tier"] == "hq"
        assert res["thumbnail_url"].endswith("/hqdefault.jpg")
        assert res["hq_thumbnail_url"].endswith("/hqdefault.jpg")

    cache_file = tmp_path / "probe_cache.json"
    out, stats = resolve_thumbnails_for_ids(
        ["vid_offline_1", "vid_offline_2"],
        allow_network=False,
        cache_path=cache_file,
    )
    assert stats.verified_live_count == 0
    assert stats.optimistic_fallback_count == 2
    assert out["vid_offline_1"]["thumbnail_url"].endswith("/maxresdefault.jpg")
    assert out["vid_offline_1"]["hq_thumbnail_url"].endswith("/sddefault.jpg")


def test_playlist_eval_rejects_compilation_and_co_broadcast_mismatch() -> None:
    raw = [
        RawEpisode(
            episode_id="ic-s03-e308",
            global_number=361,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=308,
            air_date="2012-12-15",
            title_en="Infinite Express 1",
            synopsis_en="Express delivery 1.",
        ),
        RawEpisode(
            episode_id="ic-s03-e309",
            global_number=362,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=309,
            air_date="2012-12-22",
            title_en="Infinite Express 2",
            synopsis_en="Express delivery 2.",
        ),
        RawEpisode(
            episode_id="ic-s03-e310",
            global_number=363,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=310,
            air_date="2012-12-29",
            title_en="How About This 1",
            synopsis_en="Park Myung-soo song festival 1.",
        ),
        RawEpisode(
            episode_id="ic-s03-e311",
            global_number=364,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=311,
            air_date="2013-01-05",
            title_en="How About This 2",
            synopsis_en="Park Myung-soo song festival 2.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [
            {
                "id": "v_310_part1",
                "title": "[무도] 박명수의 어떤가요 1편 MBC121229방송",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "v_311_part1",
                "title": "[무도] 박명수의 어떤가요 2편 MBC130105방송",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "v_2007_other",
                "title": "[무도] 거성 박명수 레전드 MBC070106방송",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [
            {
                "id": "PL_COMP_TEST",
                "title": "박명수 특집 모음",
                "channel_id": "UC_curated",
                "channel": "curated",
                "entries": [
                    {
                        "id": "v_2007_other",
                        "title": "[무도] 거성 박명수 레전드 MBC070106방송",
                        "duration": 950,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                    {
                        "id": "v_310_part1",
                        "title": "[무도] 박명수의 어떤가요 1편 MBC121229방송",
                        "duration": 950,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                    {
                        "id": "v_311_part1",
                        "title": "[무도] 박명수의 어떤가요 2편 MBC130105방송",
                        "duration": 950,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                ],
            },
            {
                "id": "PL_HOW_TEST",
                "title": "[무한도전] 박명수의 어떤가요",
                "channel_id": "UC_curated",
                "channel": "curated",
                "entries": [
                    {
                        "id": "v_310_part1",
                        "title": "[무도] 박명수의 어떤가요 1편 MBC121229방송",
                        "duration": 950,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                    {
                        "id": "v_311_part1",
                        "title": "[무도] 박명수의 어떤가요 2편 MBC130105방송",
                        "duration": 950,
                        "channel_id": OLLKEUL_CHANNEL_ID,
                    },
                ],
            },
        ],
    }

    _, out_specials, _, out_playlists, _ = match_and_dedup(episodes, specials, crawl_data)
    sp_map = {sp.special_id: sp for sp in out_specials}
    pl_map = {pl.playlist_id: pl for pl in out_playlists}
    assert pl_map["PL_COMP_TEST"].special_id is None
    assert sp_map["sp-how-about-this-2013"].playlist_id == "PL_HOW_TEST"
    assert sp_map["sp-express-2012"].playlist_id is None


def test_select_channel_parts_and_date_typo_rescue() -> None:
    raw = [
        RawEpisode(
            episode_id="ic-s03-e076",
            global_number=129,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=76,
            air_date="2007-10-20",
            title_en="New Recruit Special",
            synopsis_en="New recruit special.",
        ),
        RawEpisode(
            episode_id="ic-s03-e301",
            global_number=354,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=301,
            air_date="2012-10-27",
            title_en="Comma Special",
            synopsis_en="Comma special.",
        ),
        RawEpisode(
            episode_id="ic-s03-e310",
            global_number=363,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=310,
            air_date="2012-12-29",
            title_en="How About This 1",
            synopsis_en="Park Myung-soo song festival 1.",
        ),
    ]
    episodes, specials = enrich_episodes(raw)
    crawl_data = {
        "ollkeul_upload_entries": [
            # Unnumbered clip + 2편 + 1편 for ic-s03-e076: 1편 MUST precede 2편 and unnumbered must NOT jump to slot 1
            {
                "id": "ovj0R8xY7Pg",
                "title": "[무한도전] 유반장 VS 박반장 [76회 20071020]",
                "duration": 900,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "ivbhMc8Z9NU",
                "title": "[무한도전] 신입사원 특집 2편 [76회 20071020]",
                "duration": 900,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "-aX-i2rsda4",
                "title": "[무한도전] 신입사원 특집 1편 [76회 20071020]",
                "duration": 900,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            # Date-typo video for e310 (title says MBC 20121027 instead of 20121229) paired with Part 3 on 20121229:
            # must rescue Part 1 onto e310 and remain excluded from e301
            {
                "id": "cs1qOjUVq50",
                "title": "[10月의 무도] “어떤 가요” 1편 (MBC 20121027 방송)",
                "duration": 953,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
            {
                "id": "bxGebtof9bA",
                "title": "[12月의 무도] “어떤 가요” 3편 (MBC 20121229 방송)",
                "duration": 950,
                "channel_id": OLLKEUL_CHANNEL_ID,
                "channel": "올끌",
            },
        ],
        "ollkeul_playlists": [],
        "mbc_episode_playlists": [],
        "obunsunsak_videos": [],
        "curated_playlists": [],
    }
    eps_out, _, _, _, _ = match_and_dedup(episodes, specials, crawl_data)
    by_id = {e.episode_id: e for e in eps_out}
    e076_vids = [p.video_id for p in by_id["ic-s03-e076"].youtube.parts]
    assert e076_vids[:2] == ["-aX-i2rsda4", "ivbhMc8Z9NU"], f"e076 ordering regression: {e076_vids}"
    assert [p.video_id for p in by_id["ic-s03-e310"].youtube.parts] == ["cs1qOjUVq50", "bxGebtof9bA"]
    assert by_id["ic-s03-e301"].youtube.parts == []
