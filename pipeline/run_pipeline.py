from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from pipeline.build_catalog import (  # noqa: E402
    build_and_write_catalog,
    run_crawl_stage,
    validate_existing_catalog,
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Build the Infinite Challenge (616 episodes) archive & YouTube catalog."
    )
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument(
        "--skip-crawl",
        action="store_true",
        help="Reuse existing YouTube disk cache without running yt-dlp.",
    )
    mode_group.add_argument(
        "--crawl-only",
        action="store_true",
        help="Run YouTube crawl stage and populate pipeline/.cache/youtube only.",
    )
    mode_group.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate existing data/*.json artifacts without crawling or rebuilding.",
    )
    parser.add_argument(
        "--no-episode-cache",
        action="store_true",
        help="Force fresh fetch from TVMaze/Wikipedia instead of pipeline/.cache.",
    )
    args = parser.parse_args(argv)

    if args.validate_only:
        report = validate_existing_catalog()
        print(json.dumps(report.model_dump(mode="json"), ensure_ascii=False, indent=2))
        return 0

    if args.crawl_only:
        crawl_data = run_crawl_stage(
            skip_crawl=False,
            use_episode_cache=not args.no_episode_cache,
        )
        summary = {
            "ollkeul_total_scanned": crawl_data.get("ollkeul_total_scanned", 0),
            "ollkeul_mudo_entries": len(crawl_data.get("ollkeul_upload_entries") or []),
            "ollkeul_playlists": len(crawl_data.get("ollkeul_playlists") or []),
            "mbc_search_playlists": len(crawl_data.get("mbc_search_playlists") or []),
            "mbc_episode_playlists_fetched": len(crawl_data.get("mbc_episode_playlists") or []),
            "obunsunsak_videos": len(crawl_data.get("obunsunsak_videos") or []),
            "curated_playlists": len(crawl_data.get("curated_playlists") or []),
            "yetdeu_mudo_entries": len(crawl_data.get("yetdeu_upload_entries") or []),
            "yetdeu_playlists": len(crawl_data.get("yetdeu_playlists") or []),
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0

    report = build_and_write_catalog(
        skip_crawl=args.skip_crawl,
        use_episode_cache=not args.no_episode_cache,
    )
    print(json.dumps(report.model_dump(mode="json"), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
