from __future__ import annotations

import re

import pytest
from bs4 import BeautifulSoup
from pydantic import ValidationError

from pipeline.enrich_ontology import build_eras, build_ontology_config, enrich_episodes
from pipeline.fetch_episodes import _expand_html_table, _parse_wiki_date
from pipeline.models import (
    AvailabilityStatus,
    CanonicalTier,
    CoverageReport,
    Episode,
    EpisodeRelations,
    EpisodeYouTubeInfo,
    GraphEdgeKind,
    GraphNodeKind,
    KoSource,
    OntologyConfig,
    OntologyGraphEdge,
    OntologyGraphNode,
    OntologyTags,
    PlaylistEntry,
    PlaylistKind,
    RawEpisode,
    Special,
    SpecialType,
    SubArcChapter,
    SubThemeItem,
    ThumbnailProbeStats,
    YearSummary,
    YouTubeCatalogItem,
    YouTubePart,
)


def _valid_ontology() -> OntologyTags:
    return OntologyTags(
        format=["chase"],
        themes=["betrayal_mindgame"],
        members_focus=["no_hongchul", "group_all"],
        mood=["high_tension"],
        viewing_context=["binge_arc"],
        intensity="high_focus",
    )


def _valid_part(part_index: int = 1, video_id: str = "kj_gXjQcOqg", tier: CanonicalTier = CanonicalTier.ORIGINAL_FULL_PART) -> YouTubePart:
    return YouTubePart(
        video_id=video_id,
        part_index=part_index,
        title=f"[무도] 'PD 특공대' {part_index}편 MBC080927방송",
        channel_id="UChY4PXxJI0aJYsGT1X6INWA",
        channel_name="올끌 (All of MBClassic)",
        duration_sec=948,
        tier=tier,
        match_confidence=0.99,
        match_reason="exact_air_date_and_part_index",
    )


def test_raw_episode_valid_and_invalid_invariants() -> None:
    raw = RawEpisode(
        episode_id="ic-s03-e123",
        global_number=176,
        season_number=3,
        season_label="무한도전 본편",
        episode_number=123,
        air_date="2008-09-27",
        title_en="Be a PD for a day",
        synopsis_en="Members become PDs.",
    )
    assert raw.episode_id == "ic-s03-e123"

    # Bad episode_id format
    with pytest.raises(ValidationError):
        RawEpisode(
            episode_id="ic-s04-e001",
            global_number=1,
            season_number=1,
            season_label="무모한 도전",
            episode_number=1,
            air_date="2005-04-23",
            title_en="Bad Season",
        )

    # Out of range air_date (e.g. YouTube upload date 2023-04-26 leak)
    with pytest.raises(ValidationError):
        RawEpisode(
            episode_id="ic-s01-e001",
            global_number=1,
            season_number=1,
            season_label="무모한 도전",
            episode_number=1,
            air_date="2023-04-26",
            title_en="Future Upload Date",
        )

    # Too early air_date
    with pytest.raises(ValidationError):
        RawEpisode(
            episode_id="ic-s01-e001",
            global_number=1,
            season_number=1,
            season_label="무모한 도전",
            episode_number=1,
            air_date="2005-04-22",
            title_en="Too Early",
        )


def test_episode_hangul_and_intensity_validators() -> None:
    # Missing Hangul in title_ko
    with pytest.raises(ValidationError):
        Episode(
            episode_id="ic-s03-e123",
            global_number=176,
            era_id="era-4-golden-6",
            season_number=3,
            season_label="무한도전 본편",
            episode_number=123,
            air_date="2008-09-27",
            title_ko="PD Special Force",
            title_en="PD Special Force",
            ko_source=KoSource.CURATED_KO,
            synopsis_ko="유효한 한글 줄거리입니다.",
            runtime_min_est=70,
            ontology=_valid_ontology(),
            relations=EpisodeRelations(),
        )

    # Missing Hangul in synopsis_ko
    with pytest.raises(ValidationError):
        Episode(
            episode_id="ic-s03-e123",
            global_number=176,
            era_id="era-4-golden-6",
            season_number=3,
            season_label="무한도전 본편",
            episode_number=123,
            air_date="2008-09-27",
            title_ko="PD 특공대",
            title_en="PD Special Force",
            ko_source=KoSource.CURATED_KO,
            synopsis_ko="Only English synopsis.",
            runtime_min_est=70,
            ontology=_valid_ontology(),
            relations=EpisodeRelations(),
        )

    # Invalid intensity
    with pytest.raises(ValidationError):
        OntologyTags(
            format=["chase"],
            themes=["betrayal_mindgame"],
            members_focus=["group_all"],
            mood=["high_tension"],
            viewing_context=["binge_arc"],
            intensity="extreme_impossible",
        )


def test_youtube_info_rejects_edited_in_original_slot_and_unsorted_parts() -> None:
    # Valid multi-part original
    valid = EpisodeYouTubeInfo(
        availability_status=AvailabilityStatus.FULL_AVAILABLE,
        canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
        episode_playlist_id=None,
        special_playlist_id="PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX",
        parts=[
            _valid_part(1, "vid_part_001"),
            _valid_part(2, "vid_part_002"),
        ],
        dedup_removed_count=1,
    )
    assert len(valid.parts) == 2

    # Edited tier inside original slot must fail
    with pytest.raises(ValidationError):
        EpisodeYouTubeInfo(
            availability_status=AvailabilityStatus.FULL_AVAILABLE,
            canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
            parts=[_valid_part(1, "vid_edit_001", tier=CanonicalTier.EDITED_HIGHLIGHT)],
        )

    # 오분순삭 channel inside original slot must fail
    with pytest.raises(ValidationError):
        EpisodeYouTubeInfo(
            availability_status=AvailabilityStatus.FULL_AVAILABLE,
            canonical_tier=CanonicalTier.ORIGINAL_SINGLE_FULL,
            parts=[
                YouTubePart(
                    video_id="vid_5min_001",
                    part_index=1,
                    title="무도 오분순삭",
                    channel_id="UC9idb-NIhZrI6wkPesc3MUg",
                    channel_name="오분순삭",
                    duration_sec=600,
                    tier=CanonicalTier.ORIGINAL_SINGLE_FULL,
                    match_confidence=0.9,
                    match_reason="test",
                )
            ],
        )

    # Unsorted parts must fail
    with pytest.raises(ValidationError):
        EpisodeYouTubeInfo(
            availability_status=AvailabilityStatus.FULL_AVAILABLE,
            canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
            parts=[
                _valid_part(2, "vid_part_002"),
                _valid_part(1, "vid_part_001"),
            ],
        )

    # Duplicate video_id must fail
    with pytest.raises(ValidationError):
        EpisodeYouTubeInfo(
            availability_status=AvailabilityStatus.FULL_AVAILABLE,
            canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
            parts=[
                _valid_part(1, "same_video_id"),
                _valid_part(2, "same_video_id"),
            ],
        )

    # Colliding episode_playlist_id and special_playlist_id must fail
    with pytest.raises(ValidationError):
        EpisodeYouTubeInfo(
            availability_status=AvailabilityStatus.SEGMENTED_ONLY,
            canonical_tier=CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST,
            episode_playlist_id="PLSAME123456",
            special_playlist_id="PLSAME123456",
        )


def test_special_and_catalog_models() -> None:
    sp = Special(
        special_id="sp-pd-special-force",
        title_ko="PD 특공대",
        summary_ko="멤버들이 직접 PD가 되는 특집입니다.",
        era_id="era-4-golden-6",
        episode_ids=["ic-s03-e123", "ic-s03-e124"],
        episode_count=2,
        start_date="2008-09-27",
        end_date="2008-10-04",
        ontology=_valid_ontology(),
        availability_status=AvailabilityStatus.FULL_AVAILABLE,
    )
    assert sp.episode_count == 2

    # episode_count mismatch must fail
    with pytest.raises(ValidationError):
        Special(
            special_id="sp-pd-special-force",
            title_ko="PD 특공대",
            summary_ko="멤버들이 직접 PD가 되는 특집입니다.",
            era_id="era-4-golden-6",
            episode_ids=["ic-s03-e123"],
            episode_count=2,
            start_date="2008-09-27",
            end_date="2008-10-04",
            ontology=_valid_ontology(),
        )

    cat = YouTubeCatalogItem(
        video_id="kj_gXjQcOqg",
        title="[무도] 'PD 특공대' 1편 MBC080927방송",
        channel_id="UChY4PXxJI0aJYsGT1X6INWA",
        channel_name="올끌 (All of MBClassic)",
        duration_sec=948,
        tier=CanonicalTier.ORIGINAL_FULL_PART,
        parsed_air_date="2008-09-27",
        part_index=1,
        matched_episode_id="ic-s03-e123",
        playlist_ids=["PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"],
        match_confidence=0.99,
    )
    assert cat.parsed_air_date == "2008-09-27"

    pl = PlaylistEntry(
        playlist_id="PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX",
        title="무한도전 PD 특공대",
        channel_id="UCuser12345",
        channel_name="무도사랑",
        kind=PlaylistKind.CURATED_OFFICIAL_SPECIAL,
        verified_official_only=True,
        special_id="sp-pd-special-force",
        video_ids=["kj_gXjQcOqg"],
        item_count=1,
        total_duration_sec=948,
    )
    assert pl.verified_official_only is True

    rep = CoverageReport(
        generated_at="2026-12-26T09:00:00Z",
        total_episodes=616,
        status_counts={s: 0 for s in AvailabilityStatus},
        tier_counts={t: 0 for t in CanonicalTier},
        total_youtube_videos_scanned=100,
        unique_catalog_videos=50,
        dedup_removed_total=10,
        excluded_edited_count=30,
        excluded_live_or_invalid_count=5,
        unmatched_episode_ids=[],
        ko_source_counts={k: 0 for k in KoSource},
    )
    assert rep.total_episodes == 616


def test_wikipedia_rowspan_expansion_and_date_formats() -> None:
    html = """
    <table class="wikitable">
      <tr><th colspan="5">Season 3 (2012)</th></tr>
      <tr><th>#</th><th>Episodes #</th><th>Air Date</th><th>Synopsis</th><th>Guest/Notes</th></tr>
      <tr>
        <td rowspan="2">341</td>
        <td rowspan="2">288</td>
        <td rowspan="2">July 28, 2012 [6]</td>
        <td>Haha VS Hong-chul #4</td>
        <td></td>
      </tr>
      <tr>
        <td>Lee Na-young Special #1</td>
        <td>Lee Na-young</td>
      </tr>
    </table>
    """
    soup = BeautifulSoup(html, "lxml")
    grid = _expand_html_table(soup.find("table"))
    assert grid[2] == ["341", "288", "July 28, 2012", "Haha VS Hong-chul #4", ""]
    assert grid[3] == ["341", "288", "July 28, 2012", "Lee Na-young Special #1", "Lee Na-young"]

    assert _parse_wiki_date("April 23, 2005 (2005-04-23)") == "2005-04-23"
    assert _parse_wiki_date("July 28, 2012 [6]") == "2012-07-28"


def test_eras_ontology_config_and_enrichment_sources(monkeypatch: pytest.MonkeyPatch) -> None:
    eras = build_eras()
    assert len(eras) == 6
    assert sum(e.episode_count for e in eras) == 616

    ont = build_ontology_config()
    assert set(ont.axes.keys()) == {"format", "themes", "members_focus", "mood", "viewing_context", "intensity"}
    assert len(ont.taste_questions) == 5
    valid_tags = {item.id for items in ont.axes.values() for item in items}
    for q in ont.taste_questions:
        for opt in q.options:
            assert set(opt.tag_weights.keys()).issubset(valid_tags)

    # Test ko_source truthfulness (SPEC §3.2.6): curated stays CURATED_KO; non-curated uses YOUTUBE_OFFICIAL / KOWIKI
    monkeypatch.setattr("pipeline.enrich_ontology.S3_EXACT_EPISODE_KO", {})
    sample_raw = [
        RawEpisode(
            episode_id="ic-s01-e001",
            global_number=1,
            season_number=1,
            season_label="무모한 도전 (1기)",
            episode_number=1,
            air_date="2005-04-23",
            title_en="Tug of War with a Bull",
            title_ko_wiki="황소와 줄다리기",
            synopsis_en="Tug of War with a Bull",
            guests_raw="Lee Jung",
        ),
        RawEpisode(
            episode_id="ic-s03-e123",
            global_number=176,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=123,
            air_date="2008-09-27",
            title_en="Be a PD for a day",
            synopsis_en="Be a PD for a day",
            guests_raw="",
        ),
        RawEpisode(
            episode_id="ic-s03-e003",
            global_number=56,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=3,
            air_date="2006-05-20",
            title_en="Non-curated YT Ep",
            synopsis_en="Non-curated YT Ep",
            guests_raw="",
        ),
        RawEpisode(
            episode_id="ic-s03-e004",
            global_number=57,
            season_number=3,
            season_label="무한도전 본편",
            episode_number=4,
            air_date="2006-05-27",
            title_en="Non-curated Kowiki Ep",
            synopsis_en="Non-curated Kowiki Ep",
            guests_raw="",
        ),
    ]
    episodes, specials = enrich_episodes(
        sample_raw,
        youtube_titles_by_date={
            "2008-09-27": ["[무도] 'PD 특공대' 1편 MBC080927방송"],
            "2006-05-20": ["[무도] '우주 특집' 1편 MBC060520방송"],
        },
        kowiki_summaries={"ic-s03-e004": "멤버들이 퀴즈를 풀며 대결을 펼치는 회차입니다."},
    )
    assert len(episodes) == 4
    assert episodes[0].ko_source == KoSource.CURATED_KO
    assert "표영호" in episodes[0].cast_members
    assert episodes[1].ko_source == KoSource.CURATED_KO
    assert "전진" in episodes[1].cast_members
    assert episodes[2].ko_source == KoSource.YOUTUBE_OFFICIAL
    assert episodes[3].ko_source == KoSource.KOWIKI
    assert all(re.search(r"[가-힣]", ep.title_ko) and re.search(r"[가-힣]", ep.synopsis_ko) for ep in episodes)
    assert len(specials) == 4


def test_ontology_graph_and_m1_schema_contracts() -> None:
    # Self-loop edge must fail
    with pytest.raises(ValidationError):
        OntologyGraphEdge(
            id="e-self",
            source="sp-money-bag",
            target="sp-money-bag",
            kind=GraphEdgeKind.SEQUEL_OF,
            weight=3,
        )

    # short_label_ko > 12 chars must fail
    with pytest.raises(ValidationError):
        OntologyGraphNode(
            id="sp-long",
            kind=GraphNodeKind.SPECIAL,
            label_ko="아주 긴 특집 제목입니다",
            short_label_ko="열두글자를넘기는아주긴라벨입니다",
            cluster_id="hub",
        )

    # Dangling edge target in OntologyConfig must fail
    base_ont = build_ontology_config()
    with pytest.raises(ValidationError):
        OntologyConfig(
            axes=base_ont.axes,
            taste_questions=base_ont.taste_questions,
            graph_nodes=[
                OntologyGraphNode(
                    id="sp-a",
                    kind=GraphNodeKind.SPECIAL,
                    label_ko="특집 에이",
                    short_label_ko="특집 에이",
                    cluster_id="hub",
                )
            ],
            graph_edges=[
                OntologyGraphEdge(
                    id="edge-bad",
                    source="sp-a",
                    target="sp-missing",
                    kind=GraphEdgeKind.SEQUEL_OF,
                    weight=2,
                )
            ],
        )

    # Valid SubArcChapter, SubThemeItem, YearSummary, ThumbnailProbeStats, SpecialType
    ch = SubArcChapter(
        chapter_id="ch-1",
        title_ko="1부 챕터",
        episode_ids=["ic-s01-e001"],
        summary_ko="요약입니다.",
    )
    assert ch.chapter_id == "ch-1"
    st = SubThemeItem(
        id="sub:test",
        parent_theme_id="betrayal_mindgame",
        label_ko="심리전",
        description_ko="설명입니다.",
    )
    assert st.id == "sub:test"
    ys = YearSummary(
        year=2005,
        episode_count=10,
        era_ids=["era-1-reckless"],
        key_cast=["유재석"],
        availability_counts={s: 0 for s in AvailabilityStatus},
        highlight_special_ids=["sp-s01-reckless-challenge"],
    )
    assert ys.year == 2005
    stats = ThumbnailProbeStats(
        verified_live_count=550,
        optimistic_fallback_count=10,
        maxres_count=540,
        sd_count=15,
        hq_count=5,
        mq_count=0,
    )
    assert stats.verified_live_count == 550
    assert SpecialType.MULTI_ARC.value == "multi_arc"
