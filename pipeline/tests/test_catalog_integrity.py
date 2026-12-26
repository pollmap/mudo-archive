from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

from pipeline.match_and_dedup import classify_edited_tier
from pipeline.models import (
    EDITED_OR_UNAVAILABLE_TIERS,
    OBUNSUNSAK_CHANNEL_ID,
    ORIGINAL_TIERS,
    AvailabilityStatus,
    CanonicalTier,
    CoverageReport,
    Episode,
    Era,
    OntologyConfig,
    PlaylistEntry,
    Special,
    SpecialType,
    YouTubeCatalogItem,
)

DATA_DIR = Path(__file__).resolve().parent.parent.parent / "data"

HANGUL_RE = re.compile(r"[가-힣]")
YOUTUBE_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
YOUTUBE_PLAYLIST_ID_RE = re.compile(r"^(?:PL|UU|OL|RD)[A-Za-z0-9_-]{10,}$")
BANNED_META_PHRASES = ("(예시)", "미확보")
EDITED_TITLE_RE = re.compile(
    r"오분순삭|5분순삭|몰아보기|모음(?:\s*\d+)?\.zip|요약본|존버당|asmr|무도학개론|\[레전드\s*SONG\]|\[Special\s*PL\]|\[HOT\]|#레빼미|옛능밥상|모아모아|\[무도\s*special\]",
    re.IGNORECASE,
)


def _load_json(filename: str):
    path = DATA_DIR / filename
    assert path.exists(), f"Missing generated data artifact: {path}"
    return json.loads(path.read_text(encoding="utf-8"))


def test_all_seven_data_files_exist_and_validate() -> None:
    eras = [Era.model_validate(x) for x in _load_json("eras.json")]
    ontology = OntologyConfig.model_validate(_load_json("ontology.json"))
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]
    playlists = [PlaylistEntry.model_validate(x) for x in _load_json("playlists.json")]
    report = CoverageReport.model_validate(_load_json("coverage_report.json"))

    assert len(eras) == 6
    assert sum(e.episode_count for e in eras) == 616
    assert len(ontology.taste_questions) == 5
    assert len(episodes) == 616
    assert len(specials) > 100
    assert len(catalog) > 1000
    assert len(playlists) > 50
    assert report.total_episodes == 616


def test_episodes_completeness_korean_and_chronology() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]

    assert len(episodes) == 616
    assert len({e.episode_id for e in episodes}) == 616
    assert [e.global_number for e in episodes] == list(range(1, 617))
    assert sum(1 for e in episodes if e.season_number == 1) == 27
    assert sum(1 for e in episodes if e.season_number == 2) == 26
    assert sum(1 for e in episodes if e.season_number == 3) == 563

    # Strict chronological air_date order
    air_dates = [e.air_date for e in episodes]
    assert air_dates == sorted(air_dates)
    assert air_dates[0] == "2005-04-23"

    # 100% Hangul in title_ko and synopsis_ko, no banned stub phrases
    for ep in episodes:
        assert HANGUL_RE.search(ep.title_ko), f"{ep.episode_id} missing Hangul in title_ko"
        assert HANGUL_RE.search(ep.synopsis_ko), f"{ep.episode_id} missing Hangul in synopsis_ko"
        for banned in BANNED_META_PHRASES:
            assert banned not in ep.title_ko
            assert banned not in ep.synopsis_ko

    for sp in specials:
        assert HANGUL_RE.search(sp.title_ko)
        assert HANGUL_RE.search(sp.summary_ko)


def test_youtube_integrity_no_edited_or_live_and_playlist_separation() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]
    playlists = [PlaylistEntry.model_validate(x) for x in _load_json("playlists.json")]

    special_by_id = {sp.special_id: sp for sp in specials}

    # Unique video_id in youtube_catalog.json
    assert len({c.video_id for c in catalog}) == len(catalog)

    for ep in episodes:
        yt = ep.youtube
        if yt.episode_playlist_id:
            assert YOUTUBE_PLAYLIST_ID_RE.match(yt.episode_playlist_id)
            assert yt.availability_status == AvailabilityStatus.SEGMENTED_ONLY
            assert yt.episode_playlist_id != yt.special_playlist_id
        if yt.special_playlist_id:
            assert YOUTUBE_PLAYLIST_ID_RE.match(yt.special_playlist_id)
            assert ep.special_id is not None
            assert special_by_id[ep.special_id].episode_count >= 2

        if yt.canonical_tier.value in ORIGINAL_TIERS:
            assert yt.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
            assert len(yt.parts) >= 1
            for part in yt.parts:
                assert YOUTUBE_VIDEO_ID_RE.match(part.video_id)
                assert part.tier.value not in EDITED_OR_UNAVAILABLE_TIERS
                assert part.channel_id != OBUNSUNSAK_CHANNEL_ID
                assert not EDITED_TITLE_RE.search(part.title), (
                    f"Edited title leaked into {ep.episode_id}: {part.title}"
                )
                assert classify_edited_tier(part.channel_id, part.title) is None, (
                    f"Edited classifier flagged part in {ep.episode_id}: {part.title}"
                )
                assert "🔴" not in part.title and "라이브스트리밍" not in part.title
        else:
            assert yt.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
            assert yt.parts == []

    # Verify all playlists in playlists.json have valid IDs and official-only verification
    for pl in playlists:
        assert YOUTUBE_PLAYLIST_ID_RE.match(pl.playlist_id)
        assert pl.verified_official_only is True
        assert pl.item_count == len(pl.video_ids)
        assert pl.item_count >= 2


def test_pd_special_force_curated_playlist_verified() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    playlists = [PlaylistEntry.model_validate(x) for x in _load_json("playlists.json")]

    ep_map = {e.episode_id: e for e in episodes}
    pd_sp = next(sp for sp in specials if sp.special_id == "sp-pd-special-force")
    assert pd_sp.playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"
    assert pd_sp.availability_status == AvailabilityStatus.FULL_AVAILABLE
    assert pd_sp.total_original_parts == 6

    pd_pl = next(pl for pl in playlists if pl.playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX")
    assert pd_pl.verified_official_only is True
    assert pd_pl.item_count == 6

    e123 = ep_map["ic-s03-e123"]
    e124 = ep_map["ic-s03-e124"]
    assert e123.youtube.special_playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"
    assert e124.youtube.special_playlist_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"
    assert [p.special_playlist_index for p in e123.youtube.parts] == [1, 2, 3]
    assert [p.special_playlist_index for p in e124.youtube.parts] == [4, 5, 6]


def test_coverage_report_honesty() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]
    report = CoverageReport.model_validate(_load_json("coverage_report.json"))

    actual_status = Counter(e.youtube.availability_status for e in episodes)
    actual_tier = Counter(e.youtube.canonical_tier for e in episodes)
    actual_ko = Counter(e.ko_source for e in episodes)
    actual_unmatched = [
        e.episode_id
        for e in episodes
        if e.youtube.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    ]

    for status, count in report.status_counts.items():
        assert actual_status[status] == count
    for tier, count in report.tier_counts.items():
        assert actual_tier[tier] == count
    for src, count in report.ko_source_counts.items():
        assert actual_ko[src] == count

    assert report.tier_counts[CanonicalTier.EDITED_HIGHLIGHT] == 0
    assert report.tier_counts[CanonicalTier.EDITED_COMPILATION] == 0
    assert report.unique_catalog_videos == len(catalog)
    assert report.unmatched_episode_ids == actual_unmatched
    assert report.excluded_edited_count > 0
    assert report.excluded_live_or_invalid_count > 0
    assert report.dedup_removed_total > 0

    # Milestone M1 ontology, special-type, co-aired symmetry, and probe stats checks
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    ontology = OntologyConfig.model_validate(_load_json("ontology.json"))
    assert len(ontology.sub_themes) >= 12
    assert [y.year for y in ontology.years] == list(range(2005, 2019))
    assert sum(y.episode_count for y in ontology.years) == 616
    assert len(ontology.graph_nodes) >= 100
    assert len(ontology.graph_edges) >= 100
    node_ids = {n.id for n in ontology.graph_nodes}
    for n in ontology.graph_nodes:
        assert 1 <= len(n.short_label_ko) <= 12
    for edge in ontology.graph_edges:
        assert edge.source != edge.target
        assert edge.source in node_ids and edge.target in node_ids

    sp_map = {sp.special_id: sp for sp in specials}
    ep_map = {ep.episode_id: ep for ep in episodes}
    for sp in specials:
        assert isinstance(sp.special_type, SpecialType)
        if sp.episode_ids:
            assert sp.entry_episode_id in ep_map
            assert sp.entry_episode_id in sp.episode_ids or any(
                sp.entry_episode_id in sp_map[co_id].episode_ids
                for co_id in sp.co_aired_special_ids
                if co_id in sp_map
            ), f"entry_episode_id {sp.entry_episode_id} on {sp.special_id} not in self or co-aired specials"
        for co_id in sp.co_aired_special_ids:
            assert co_id != sp.special_id
            assert co_id in sp_map
            assert sp.special_id in sp_map[co_id].co_aired_special_ids

    assert report.thumbnail_probe_stats is not None
    assert report.thumbnail_probe_stats.verified_live_count > 500
    total_probed = (
        report.thumbnail_probe_stats.verified_live_count
        + report.thumbnail_probe_stats.optimistic_fallback_count
    )
    matched_video_ids = {p.video_id for ep in episodes for p in ep.youtube.parts}
    assert total_probed == len(matched_video_ids)
