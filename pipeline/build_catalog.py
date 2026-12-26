from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from pipeline.crawl_youtube import (
    crawl_mbc_segmented_playlists,
    crawl_primary_sources,
)
from pipeline.enrich_ontology import (
    build_eras,
    build_ontology_config,
    enrich_episodes,
)
from pipeline.fetch_episodes import fetch_canonical_episodes
from pipeline.match_and_dedup import (
    collect_youtube_titles_by_date,
    match_and_dedup,
)
from pipeline.models import (
    CoverageReport,
    Episode,
    Era,
    OntologyConfig,
    PlaylistEntry,
    Special,
    YouTubeCatalogItem,
)

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent / "data"
WEB_PUBLIC_DATA_DIR = Path(__file__).resolve().parent.parent / "web" / "public" / "data"


def _write_json_atomic(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def run_crawl_stage(
    *,
    skip_crawl: bool = False,
    use_episode_cache: bool = True,
    raw_episodes: list[Any] | None = None,
) -> dict[str, Any]:
    """Execute full YouTube crawl stage (with incremental disk cache & full MBC segmented playlist coverage)."""
    episodes_raw = (
        raw_episodes
        if raw_episodes is not None
        else fetch_canonical_episodes(use_cache=use_episode_cache)
    )
    base_episodes, base_specials = enrich_episodes(episodes_raw)
    canonical_titles = list(
        {*(ep.title_ko for ep in base_episodes), *(sp.title_ko for sp in base_specials)}
    )
    s3_air_date_by_ep = {
        ep.episode_number: ep.air_date
        for ep in episodes_raw
        if ep.season_number == 3
    }

    crawl_data = crawl_primary_sources(
        canonical_titles=canonical_titles,
        skip_crawl=skip_crawl,
        s3_air_date_by_ep=s3_air_date_by_ep,
    )

    all_episode_dates = {ep.air_date for ep in episodes_raw}
    crawl_data["mbc_episode_playlists"] = crawl_mbc_segmented_playlists(
        all_episode_dates,
        crawl_data.get("mbc_search_playlists") or [],
        skip_crawl=skip_crawl,
    )
    return crawl_data


def build_and_write_catalog(
    *,
    skip_crawl: bool = False,
    use_episode_cache: bool = True,
    data_dir: Path | None = None,
) -> CoverageReport:
    """Build all 7 canonical data/*.json artifacts, validate every record with Pydantic, and write them."""
    out_dir = data_dir or DEFAULT_DATA_DIR

    raw_episodes = fetch_canonical_episodes(use_cache=use_episode_cache)
    crawl_data = run_crawl_stage(
        skip_crawl=skip_crawl,
        use_episode_cache=use_episode_cache,
        raw_episodes=raw_episodes,
    )

    yt_titles_by_date = collect_youtube_titles_by_date(crawl_data, raw_episodes)
    episodes, specials = enrich_episodes(
        raw_episodes,
        youtube_titles_by_date=yt_titles_by_date,
    )

    episodes, specials, catalog_items, playlists, coverage_report = match_and_dedup(
        episodes,
        specials,
        crawl_data,
        probe_thumbnails_live=not skip_crawl,
        use_thumbnail_cache=True,
    )
    eras = build_eras()
    ontology = build_ontology_config(episodes=episodes, specials=specials)

    # Validate every single record with Pydantic before writing
    validated_eras = [Era.model_validate(e.model_dump()) for e in eras]
    validated_ontology = OntologyConfig.model_validate(ontology.model_dump())
    validated_specials = [Special.model_validate(s.model_dump()) for s in specials]
    validated_episodes = [Episode.model_validate(e.model_dump()) for e in episodes]
    validated_catalog = [YouTubeCatalogItem.model_validate(c.model_dump()) for c in catalog_items]
    validated_playlists = [PlaylistEntry.model_validate(p.model_dump()) for p in playlists]
    validated_report = CoverageReport.model_validate(coverage_report.model_dump())

    _write_json_atomic(out_dir / "eras.json", [e.model_dump(mode="json") for e in validated_eras])
    _write_json_atomic(out_dir / "ontology.json", validated_ontology.model_dump(mode="json"))
    _write_json_atomic(
        out_dir / "specials.json",
        [s.model_dump(mode="json") for s in validated_specials],
    )
    _write_json_atomic(
        out_dir / "episodes.json",
        [e.model_dump(mode="json") for e in validated_episodes],
    )
    _write_json_atomic(
        out_dir / "youtube_catalog.json",
        [c.model_dump(mode="json") for c in validated_catalog],
    )
    _write_json_atomic(out_dir / "playlists.json", [p.model_dump(mode="json") for p in validated_playlists])
    _write_json_atomic(out_dir / "coverage_report.json", validated_report.model_dump(mode="json"))

    if data_dir is None and WEB_PUBLIC_DATA_DIR.exists():
        for fname in (
            "eras.json",
            "ontology.json",
            "specials.json",
            "episodes.json",
            "youtube_catalog.json",
            "playlists.json",
            "coverage_report.json",
        ):
            (WEB_PUBLIC_DATA_DIR / fname).write_bytes((out_dir / fname).read_bytes())

    return validated_report


def validate_existing_catalog(data_dir: Path | None = None) -> CoverageReport:
    """Load and Pydantic-validate all 7 JSON files in data/."""
    out_dir = data_dir or DEFAULT_DATA_DIR
    eras = [Era.model_validate(x) for x in json.loads((out_dir / "eras.json").read_text(encoding="utf-8"))]
    ontology = OntologyConfig.model_validate(
        json.loads((out_dir / "ontology.json").read_text(encoding="utf-8"))
    )
    specials = [
        Special.model_validate(x)
        for x in json.loads((out_dir / "specials.json").read_text(encoding="utf-8"))
    ]
    episodes = [
        Episode.model_validate(x)
        for x in json.loads((out_dir / "episodes.json").read_text(encoding="utf-8"))
    ]
    catalog = [
        YouTubeCatalogItem.model_validate(x)
        for x in json.loads((out_dir / "youtube_catalog.json").read_text(encoding="utf-8"))
    ]
    playlists = [
        PlaylistEntry.model_validate(x)
        for x in json.loads((out_dir / "playlists.json").read_text(encoding="utf-8"))
    ]
    report = CoverageReport.model_validate(
        json.loads((out_dir / "coverage_report.json").read_text(encoding="utf-8"))
    )

    if len(episodes) != 616:
        raise ValueError(f"Expected 616 episodes, got {len(episodes)}")
    if len(eras) != 6:
        raise ValueError(f"Expected 6 eras, got {len(eras)}")
    if not specials or not ontology.taste_questions or not catalog or not playlists:
        raise ValueError("One or more catalog collections are unexpectedly empty")

    return report
