from __future__ import annotations

import json
import re
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from pipeline.crawl_youtube import MBC_SEGMENTED_PL_RE, OFFICIAL_CHANNEL_IDS
from pipeline.match_and_dedup import classify_edited_tier
from pipeline.models import (
    AvailabilityStatus,
    CanonicalTier,
    CoverageReport,
    Episode,
    KoSource,
    OntologyConfig,
    PlaylistEntry,
    Special,
    YouTubeCatalogItem,
)

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = ROOT_DIR / "data"
PUBLIC_DATA_DIR = ROOT_DIR / "web" / "public" / "data"

DATA_FILES = [
    "eras.json",
    "ontology.json",
    "specials.json",
    "episodes.json",
    "youtube_catalog.json",
    "playlists.json",
    "coverage_report.json",
]

MQ_THUMB_RE = re.compile(
    r"^https://i\.ytimg\.com/vi/([A-Za-z0-9_-]{11})/(maxresdefault|hq720|sddefault|hqdefault|mqdefault)\.jpg$"
)
HQ_THUMB_RE = re.compile(
    r"^https://i\.ytimg\.com/vi/([A-Za-z0-9_-]{11})/(maxresdefault|hq720|sddefault|hqdefault|mqdefault)\.jpg$"
)

# Multi-word English Wikipedia narrative fragments & non-person/truncated tokens that must NEVER leak into guests
ENGLISH_NARRATIVE_PATTERNS = re.compile(
    r"\b(?:both the|market share|went down|respectfully|unaired incident|managers of|"
    r"in an |was broadcast|aired on|episode was|replaced by|members of|"
    r"My Daughter|Gangwon|Korean Soldiers|MBC PDs|Justice Party)\b",
    re.IGNORECASE,
)


def _load_json(filename: str):
    return json.loads((DATA_DIR / filename).read_text(encoding="utf-8"))


def test_data_and_public_data_are_byte_identical() -> None:
    assert PUBLIC_DATA_DIR.exists(), f"Missing {PUBLIC_DATA_DIR}"
    for fname in DATA_FILES:
        src = DATA_DIR / fname
        dst = PUBLIC_DATA_DIR / fname
        assert src.exists(), f"Missing {src}"
        assert dst.exists(), f"Missing {dst}"
        assert src.read_bytes() == dst.read_bytes(), f"{fname} out of sync between data/ and web/public/data/"


def test_catalog_and_episodes_zero_orphan_one_to_one_invariant() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]

    ep_part_vids: dict[str, set[str]] = {
        ep.episode_id: {p.video_id for p in ep.youtube.parts}
        for ep in episodes
    }
    cat_by_vid = {item.video_id: item for item in catalog}

    orphan_catalog_items: list[str] = []
    missing_excluded_reasons: list[str] = []
    for item in catalog:
        if item.matched_episode_id is not None:
            if item.excluded_reason is not None:
                orphan_catalog_items.append(
                    f"{item.video_id}: matched_episode_id={item.matched_episode_id} but excluded_reason={item.excluded_reason}"
                )
            elif item.matched_episode_id not in ep_part_vids:
                orphan_catalog_items.append(
                    f"{item.video_id}: unknown matched_episode_id={item.matched_episode_id}"
                )
            elif item.video_id not in ep_part_vids[item.matched_episode_id]:
                orphan_catalog_items.append(
                    f"{item.video_id}: matched_episode_id={item.matched_episode_id} but missing from episode.youtube.parts"
                )
        else:
            if not item.excluded_reason:
                missing_excluded_reasons.append(item.video_id)

    reverse_missing: list[str] = []
    for ep in episodes:
        for part in ep.youtube.parts:
            cat_item = cat_by_vid.get(part.video_id)
            if cat_item is None:
                reverse_missing.append(f"{ep.episode_id}:{part.video_id} missing from youtube_catalog.json")
            elif cat_item.matched_episode_id != ep.episode_id or cat_item.excluded_reason is not None:
                reverse_missing.append(
                    f"{ep.episode_id}:{part.video_id} catalog mismatch (matched={cat_item.matched_episode_id}, excluded={cat_item.excluded_reason})"
                )

    assert not orphan_catalog_items, "Orphaned/inconsistent catalog items:\n" + "\n".join(orphan_catalog_items[:20])
    assert not missing_excluded_reasons, f"Unmatched catalog items without excluded_reason: {missing_excluded_reasons[:20]}"
    assert not reverse_missing, "Episode parts missing from catalog:\n" + "\n".join(reverse_missing[:20])


def test_wrong_date_title_collisions_fixed_and_cobroadcast_protected() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    ep_map = {ep.episode_id: ep for ep in episodes}

    # 1. ic-s03-e301 (300회 특집 - 쉼표 (2), 2012-10-27) must NOT contain '어떤 가요' 2013-01-05 typo
    e301 = ep_map["ic-s03-e301"]
    e301_titles = [p.title for p in e301.youtube.parts]
    e301_vids = [p.video_id for p in e301.youtube.parts]
    assert not any("어떤 가요" in t or "어떤가요" in t for t in e301_titles), (
        f"Wrong-date collision leaked into ic-s03-e301: {e301_titles}"
    )
    assert "cs1qOjUVq50" not in e301_vids
    assert "K5Rz5EkMakM" not in e301_vids
    assert any("쉼표" in t for t in e301_titles), f"Expected '쉼표' parts on ic-s03-e301, got {e301_titles}"

    # 2. ic-s03-e133 (2009 달력 만들기 (1)) must be matched/available, NOT orphaned
    e133 = ep_map["ic-s03-e133"]
    assert e133.youtube.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    assert len(e133.youtube.parts) >= 1

    # 3. Legitimate same-day co-broadcasts must remain protected & playable
    for cobroadcast_id in ("ic-s03-e002", "ic-s03-e020", "ic-s03-e021", "ic-s03-e298"):
        ep = ep_map[cobroadcast_id]
        assert ep.youtube.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE, (
            f"Same-day co-broadcast {cobroadcast_id} was wrongly dropped"
        )
        assert len(ep.youtube.parts) >= 1

    # 4. No '#라디오스타' / '#라스+' leaked into any episode (note: Mudo's own Radio Day uses “라디오스타” in 올끌 titles)
    for ep in episodes:
        for p in ep.youtube.parts:
            assert "#라디오스타" not in p.title and "#라스" not in p.title and not re.search(r"^\[#?라디오스타\]", p.title), (
                f"Other TV show leaked into {ep.episode_id}: {p.title}"
            )


def test_official_channels_segmented_regex_monthly_rescue_and_reverse_playlist() -> None:
    # Official channels include 옛드
    assert "UCG5bAssl2H0wjLG4BEv5ScQ" in OFFICIAL_CHANNEL_IDS

    # MBC_SEGMENTED_PL_RE captures Korean/subtitle mixed titles
    sample_titles = [
        "Infinite Challenge 무한도전 20160813",
        "Infinite Challenge 무한도전 20160430",
        "Infinite Challenge W/ Kim Soo Hyun 무한도전 20170624&0701, EP.535~6",
        "[무한도전]Infinite Challenge, 2013 무한도전 가요제(1) 20130907",
    ]
    for title in sample_titles:
        assert MBC_SEGMENTED_PL_RE.search(title), f"MBC_SEGMENTED_PL_RE failed to match: {title}"

    # Edited compilation/highlight videos remain strictly excluded while genuine split parts are allowed
    assert classify_edited_tier("UC9idb-NIhZrI6wkPesc3MUg", "[무도] 1편 MBC080927방송") is not None
    assert classify_edited_tier("UChY4PXxJI0aJYsGT1X6INWA", "[무도] 가요제 모음.zip") is not None
    assert classify_edited_tier("UChY4PXxJI0aJYsGT1X6INWA", "[무도] 레전드 몰아보기") is not None
    assert classify_edited_tier("UChY4PXxJI0aJYsGT1X6INWA", "[무도] '여드름 브레이크' 1편 MBC090620방송") is None

    # Cross-month [N月의 무도] specials rescued in live episodes.json
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    playlists = [PlaylistEntry.model_validate(x) for x in _load_json("playlists.json")]
    ep_map = {ep.episode_id: ep for ep in episodes}

    # Check representative episodes of rescued cross-month specials
    rescued_keywords = [
        "여드름 브레이크",
        "돈 가방을 갖고 튀어라",
        "인도",
        "스피드 레이서",
        "공개수배",
        "식스맨",
    ]
    for kw in rescued_keywords:
        matching_eps = [ep for ep in episodes if kw in ep.title_ko]
        assert matching_eps, f"No episodes found for keyword {kw}"
        playable_eps = [
            ep for ep in matching_eps if ep.youtube.availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
        ]
        assert playable_eps, f"Rescued special '{kw}' has 0 playable episodes"

    # Reverse-order playlist detection on 무모한 도전
    reckless_pl = next(
        (pl for pl in playlists if pl.playlist_id == "PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ"),
        None,
    )
    assert reckless_pl is not None, "Missing PL7PyOd1LVFFMe4h_NrJAhYIU7P8gb6qGZ in playlists.json"
    assert reckless_pl.is_reverse_order is True

    # Ensure un-ignored curated playlists exist beyond baseline 123
    assert len(playlists) >= 130
    assert any(sp.special_id == "sp-pd-special-force" for sp in specials)
    assert len(ep_map) == 616


def test_special_grouping_metadata_hygiene_ontology_and_ko_source() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    report = CoverageReport.model_validate(_load_json("coverage_report.json"))
    ep_map = {ep.episode_id: ep for ep in episodes}

    # 1. Consecutive multi-part specials merged (must not leave unmerged single-ep '(1)'/'(2)' fragments)
    merged_targets = [
        "여름방학",
        "신화",
        "납량특집",
        "효도르",
        "앙리",
        "DIY",
        "퀴즈의 제왕",
        "연애조작단",
        "무도를 부탁해",
        "무도 투어",
        "무도리 GO",
        "너의 이름은",
        "LA",
        "무도의 밤",
        "1시간 전",
    ]
    for target in merged_targets:
        multi = [sp for sp in specials if target in sp.title_ko and sp.episode_count >= 2]
        assert multi, f"Expected merged multi-part special for '{target}' (episode_count >= 2)"

    # 2. 무한상사 split cleanly by era (no 1,000+ day mega-bundle) with sequel/related links
    infinite_company_specials = [sp for sp in specials if "무한상사" in sp.title_ko]
    assert len(infinite_company_specials) >= 2
    for sp in infinite_company_specials:
        sp_eps = [ep_map[eid] for eid in sp.episode_ids]
        years = {ep.air_date[:4] for ep in sp_eps}
        assert len(years) <= 2, f"{sp.special_id} still spans too many years: {sorted(years)}"
    assert any(
        ep.relations.sequel_ids or ep.relations.related_special_ids
        for sp in infinite_company_specials
        for ep in [ep_map[eid] for eid in sp.episode_ids]
    )

    # 3. 0 English narrative sentences in guests
    bad_guests: list[str] = []
    for ep in episodes:
        for guest in ep.guests:
            if ENGLISH_NARRATIVE_PATTERNS.search(guest) or len(re.findall(r"[A-Za-z]{2,}", guest)) >= 4:
                bad_guests.append(f"{ep.episode_id}: {guest!r}")
    assert not bad_guests, "English Wikipedia narrative leaked into guests:\n" + "\n".join(bad_guests[:20])

    # 4. Specific fact & typo fixes
    e321 = ep_map["ic-s03-e321"]
    assert "No StressTH" not in e321.title_ko and "No StressTH" not in e321.synopsis_ko
    e475 = ep_map["ic-s03-e475"]
    e475_blob = f"{e475.title_ko} {e475.synopsis_ko} {' '.join(e475.guests)}"
    assert "엑소 지코" not in e475_blob
    assert "블락비" in e475_blob or "지코" in e475_blob

    # 5. 0 false 'gil' ontology tags on non-Gil episodes
    for ep_id in ("ic-s03-e020", "ic-s03-e021", "ic-s03-e116", "ic-s03-e149", "ic-s03-e150", "ic-s03-e471", "ic-s03-e545"):
        assert "gil" not in ep_map[ep_id].ontology.members_focus, (
            f"False 'gil' substring ontology tag still present on {ep_id}"
        )

    # 6. Honest ko_source (must not inflate youtube_official across all curated episodes)
    assert report.ko_source_counts[KoSource.CURATED_KO] > report.ko_source_counts[KoSource.YOUTUBE_OFFICIAL]


def test_thumbnail_schema_completeness_and_spot_check() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    specials = [Special.model_validate(x) for x in _load_json("specials.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]

    sampled_urls: list[str] = []

    for item in catalog:
        assert item.thumbnail_url, f"Catalog item {item.video_id} missing thumbnail_url"
        m = MQ_THUMB_RE.match(item.thumbnail_url)
        assert m and m.group(1) == item.video_id, (
            f"Invalid catalog thumbnail_url for {item.video_id}: {item.thumbnail_url}"
        )

    for ep in episodes:
        if ep.youtube.parts:
            for part in ep.youtube.parts:
                m_mq = MQ_THUMB_RE.match(part.thumbnail_url)
                m_hq = HQ_THUMB_RE.match(part.hq_thumbnail_url)
                assert m_mq and m_mq.group(1) == part.video_id, (
                    f"Invalid part thumbnail_url on {ep.episode_id}:{part.video_id}: {part.thumbnail_url}"
                )
                assert m_hq and m_hq.group(1) == part.video_id, (
                    f"Invalid part hq_thumbnail_url on {ep.episode_id}:{part.video_id}: {part.hq_thumbnail_url}"
                )
            assert ep.thumbnail_url == ep.youtube.parts[0].thumbnail_url
            assert ep.hq_thumbnail_url == ep.youtube.parts[0].hq_thumbnail_url
            if len(sampled_urls) < 3:
                sampled_urls.append(ep.thumbnail_url)
        else:
            assert ep.thumbnail_url is None
            assert ep.hq_thumbnail_url is None

    for sp in specials:
        assert len(sp.preview_thumbnails) <= 4
        if sp.total_original_parts > 0:
            assert sp.thumbnail_url is not None and MQ_THUMB_RE.match(sp.thumbnail_url), (
                f"Playable special {sp.special_id} missing valid thumbnail_url: {sp.thumbnail_url}"
            )
            assert len(sp.preview_thumbnails) >= 1
            for thumb in sp.preview_thumbnails:
                assert MQ_THUMB_RE.match(thumb), f"Invalid preview_thumbnail on {sp.special_id}: {thumb}"
            if sp.preview_hq_thumbnails:
                assert len(sp.preview_hq_thumbnails) == len(sp.preview_thumbnails)
                for mq, hq in zip(sp.preview_thumbnails, sp.preview_hq_thumbnails):
                    m_mq = MQ_THUMB_RE.match(mq)
                    m_hq = HQ_THUMB_RE.match(hq)
                    assert m_mq and m_hq and m_mq.group(1) == m_hq.group(1)
        else:
            assert sp.thumbnail_url is None
            assert sp.preview_thumbnails == []

    # Validate canonical thumbnail format across all items
    assert len(sampled_urls) == 3

    report = CoverageReport.model_validate(_load_json("coverage_report.json"))
    assert report.thumbnail_probe_stats is not None
    stats = report.thumbnail_probe_stats
    assert stats.verified_live_count > 500
    assert stats.optimistic_fallback_count == 0
    assert stats.mq_count == 0
    assert (stats.maxres_count + stats.sd_count) / max(1, stats.verified_live_count) >= 0.95
    assert stats.maxres_count / max(1, stats.verified_live_count) >= 0.80


def test_thumbnail_urls_live_http_spot_check() -> None:
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    sampled_urls = [ep.thumbnail_url for ep in episodes if ep.thumbnail_url][:3]
    assert sampled_urls, "Expected at least 1 episode thumbnail_url to spot-check"

    for url in sampled_urls:
        try:
            req = urllib.request.Request(url, method="HEAD")
            with urllib.request.urlopen(req, timeout=4.0) as resp:
                assert resp.status == 200
        except urllib.error.URLError:
            pytest.skip("Network unavailable for live i.ytimg.com thumbnail spot-check")


def test_gate2_challenger_pipeline_regressions() -> None:
    """
    Gate 2 challenger regression invariants:
    1. ic-s03-e001 part order: rdYFFshbhMs (#1) -> part_index=1, P9wJ7c-EvPk (#2) -> part_index=2.
    2. [N月의 무도] cross-episode overflow & ordering guards.
    3. date_title_mismatch false-positive recovery (e243, e078, e491).
    4. ic-s03-e478 segmented tier & PLmoHGB_WydFF_5lHalCRqEYmEK3ljjOHs is_reverse_order=True.
    5. Non-person / truncated English tokens banned from guests.
    """
    episodes = [Episode.model_validate(x) for x in _load_json("episodes.json")]
    playlists = [PlaylistEntry.model_validate(x) for x in _load_json("playlists.json")]
    catalog = [YouTubeCatalogItem.model_validate(x) for x in _load_json("youtube_catalog.json")]
    ep_map = {ep.episode_id: ep for ep in episodes}
    cat_by_vid = {c.video_id: c for c in catalog}

    # 1. ic-s03-e001 part order
    e001_parts = {p.video_id: p.part_index for p in ep_map["ic-s03-e001"].youtube.parts}
    assert e001_parts.get("rdYFFshbhMs") == 1, f"Expected rdYFFshbhMs at part_index=1, got {e001_parts}"
    assert e001_parts.get("P9wJ7c-EvPk") == 2, f"Expected P9wJ7c-EvPk at part_index=2, got {e001_parts}"

    # 2. [N月의 무도] overflow prevention
    forbidden_assignments = [
        ("ic-s03-e101", "bXcC25HsHpU"),
        ("ic-s03-e476", "ygJtYhIFRV8"),
        ("ic-s03-e476", "_ujXXCFc_so"),
        ("ic-s03-e255", "LDEiO-kUbOc"),
        ("ic-s03-e050", "LcSeaugdysA"),
        ("ic-s03-e095", "AM6wT1WcskI"),
    ]
    for ep_id, bad_vid in forbidden_assignments:
        ep_vids = {p.video_id for p in ep_map[ep_id].youtube.parts}
        assert bad_vid not in ep_vids, f"Overflow video {bad_vid} wrongly assigned to {ep_id}"

    # 스피드 레이서 4편(8MfIDpLH6Jk), 5편(UzcDUHZjb2o), 6편(preUJuTpMao) must not invert between e386 & e387
    speed_vids = ["8MfIDpLH6Jk", "UzcDUHZjb2o", "preUJuTpMao"]
    speed_ep_nums = [
        ep_map[cat_by_vid[v].matched_episode_id].global_number
        for v in speed_vids
        if v in cat_by_vid and cat_by_vid[v].matched_episode_id
    ]
    if len(speed_ep_nums) >= 2:
        assert speed_ep_nums == sorted(speed_ep_nums), (
            f"Speed Racer parts 4/5/6 inverted across episodes: "
            f"{[(v, cat_by_vid[v].matched_episode_id) for v in speed_vids]}"
        )
    assert "8MfIDpLH6Jk" not in {p.video_id for p in ep_map["ic-s03-e387"].youtube.parts} or (
        "UzcDUHZjb2o" not in {p.video_id for p in ep_map["ic-s03-e386"].youtube.parts}
    )

    # e182 (악마는 구리다를 입는다) / e183 (굿바이 뉴욕) must not swap IqoUwFBrQN8 / Afdslh5lfqA
    e182_vids = {p.video_id for p in ep_map["ic-s03-e182"].youtube.parts}
    e183_vids = {p.video_id for p in ep_map["ic-s03-e183"].youtube.parts}
    assert "IqoUwFBrQN8" not in e182_vids, "New York segment IqoUwFBrQN8 leaked into e182"
    assert "Afdslh5lfqA" not in e183_vids, "Devil Wears Gurida segment Afdslh5lfqA leaked into e183"

    # 3. date_title_mismatch false-positive recovery
    assert "40gh7llCODU" in {p.video_id for p in ep_map["ic-s03-e243"].youtube.parts}
    e078_vids = {p.video_id for p in ep_map["ic-s03-e078"].youtube.parts}
    assert {"_NkSV22GJc8", "EXNUBs4wkiU", "S7NtZo-HRz4"}.issubset(e078_vids), (
        f"ic-s03-e078 missing 지구특공대 1~3편: {sorted(e078_vids)}"
    )
    assert "0UrNpAHk_is" in {p.video_id for p in ep_map["ic-s03-e491"].youtube.parts}

    # 4. ic-s03-e478 segmented tier & PLmoHGB_WydFF_5lHalCRqEYmEK3ljjOHs reverse-order flag
    e478 = ep_map["ic-s03-e478"]
    assert len(e478.youtube.parts) >= 1
    assert all(p.tier == CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST for p in e478.youtube.parts)
    rev_pl = next(
        (pl for pl in playlists if pl.playlist_id == "PLmoHGB_WydFF_5lHalCRqEYmEK3ljjOHs"),
        None,
    )
    assert rev_pl is not None, "Missing PLmoHGB_WydFF_5lHalCRqEYmEK3ljjOHs in playlists.json"
    assert rev_pl.is_reverse_order is True

    # 5. Non-person / truncated English tokens must be 0 in guests
    banned_guest_tokens = ("My Daughter", "Gangwon", "Korean Soldiers", "MBC PDs", "Justice Party")
    bad_hits: list[str] = []
    for ep in episodes:
        for guest in ep.guests:
            for tok in banned_guest_tokens:
                if tok.lower() in guest.lower():
                    bad_hits.append(f"{ep.episode_id}: {guest!r}")
    assert not bad_hits, f"Non-person/truncated English guest tokens found: {bad_hits}"


def test_m1_special_playlist_part_order_and_ontology_acceptance() -> None:
    specials = {sp.special_id: sp for sp in (Special.model_validate(x) for x in _load_json("specials.json"))}
    episodes = {ep.episode_id: ep for ep in (Episode.model_validate(x) for x in _load_json("episodes.json"))}
    ontology = OntologyConfig.model_validate(_load_json("ontology.json"))

    # 1. All 7 playlist mis-mappings fixed
    assert specials["sp-donghae-gas-2008"].playlist_id == "PLmoHGB_WydFEoO9F0hrrDrP3l4_awfVhd"
    assert specials["sp-express-2012"].playlist_id is None
    assert specials["sp-how-about-this-2013"].playlist_id == "PLmoHGB_WydFHKqDkTZq2vaz8WqRIi4Guy"
    assert specials["sp-minority-report-2013"].playlist_id == "PLmoHGB_WydFEFqU3n3g8CFdaCWatCVZ8a"
    assert specials["sp-please-mudo-2013"].playlist_id is None
    assert specials["sp-relay-toon-2016"].playlist_id is None
    assert specials["sp-lalaland-2017"].playlist_id is None
    assert specials["sp-totoga-3-hot"].playlist_id is None

    # 2. Part-order & episode video restorations
    e076_ids = [p.video_id for p in episodes["ic-s03-e076"].youtube.parts]
    assert e076_ids[:2] == ["-aX-i2rsda4", "ivbhMc8Z9NU"], f"e076 part order wrong: {e076_ids}"
    assert len(episodes["ic-s03-e087"].youtube.parts) >= 2
    assert episodes["ic-s03-e087"].youtube.availability_status == AvailabilityStatus.FULL_AVAILABLE
    assert len(episodes["ic-s03-e049"].youtube.parts) >= 2
    e310_ids = [p.video_id for p in episodes["ic-s03-e310"].youtube.parts]
    assert e310_ids[:4] == ["cs1qOjUVq50", "K5Rz5EkMakM", "bxGebtof9bA", "kfjmLUcx-OQ"]
    assert episodes["ic-s03-e310"].special_id == "sp-how-about-this-2013"

    # 3. Collisions resolved, 4 mixed specials split, S1/S2 chapters populated
    assert "ic-s03-e211" in specials["sp-seven-special"].episode_ids
    assert "ic-s03-e285" in specials["sp-infinite-company-2012"].episode_ids
    assert "sp-kwanghee-welcome-2015" in specials
    assert "sp-oh-my-tent-alaska-2010" in specials
    assert "sp-alaska-2007" in specials
    assert "sp-moving-hyungdon-2007" in specials
    assert "sp-midnight-seoul-2010" not in specials
    assert episodes["ic-s03-e217"].special_id == "sp-s03-e217"
    assert episodes["ic-s03-e222"].special_id == "sp-s03-e222"
    assert episodes["ic-s03-e223"].special_id == "sp-s03-e223"
    assert len(specials["sp-s01-reckless-challenge"].sub_arc_chapters) >= 4
    assert len(specials["sp-s02-master-of-quiz"].sub_arc_chapters) >= 4

    # 4. Ontology tag de-skew & graph completeness
    total_eps = len(episodes)
    chem_count = sum(1 for ep in episodes.values() if "character_chemistry" in ep.ontology.themes)
    group_count = sum(1 for ep in episodes.values() if "group_all" in ep.ontology.members_focus)
    assert chem_count / total_eps <= 0.65
    assert group_count / total_eps <= 0.70
    for ep in episodes.values():
        assert ep.relations.related_special_ids or ep.relations.sequel_ids, f"Empty relations on {ep.episode_id}"

    node_special_ids = {n.special_id for n in ontology.graph_nodes if n.special_id}
    for sp in specials.values():
        if sp.episode_count >= 2:
            assert sp.special_id in node_special_ids, f"Multi-ep special missing from graph: {sp.special_id}"
    company_nodes = [n for n in ontology.graph_nodes if n.cluster_id == "company"]
    assert len(company_nodes) >= 12
