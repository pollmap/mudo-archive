from __future__ import annotations

import argparse
import json
import logging
import os
import re
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pipeline.models import ThumbnailProbeStats

logger = logging.getLogger(__name__)

DEFAULT_PROBE_CACHE_PATH = (
    Path(__file__).resolve().parent / ".cache" / "thumbnail_probe_cache.json"
)
YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")

PROBE_LADDER: tuple[tuple[str, str], ...] = (
    ("maxres", "maxresdefault.jpg"),
    ("sd", "sddefault.jpg"),
    ("hq", "hqdefault.jpg"),
    ("mq", "mqdefault.jpg"),
)
MIN_VALID_CONTENT_LENGTH = 4000
HEAD_TIMEOUT_SEC = 5.0


def thumb_url(video_id: str, filename: str) -> str:
    return f"https://i.ytimg.com/vi/{video_id}/{filename}"


def _secondary_filename(primary_tier: str) -> str:
    if primary_tier == "maxres":
        return "sddefault.jpg"
    if primary_tier == "sd":
        return "hqdefault.jpg"
    if primary_tier == "hq":
        return "hqdefault.jpg"
    return "mqdefault.jpg"


def _probe_head_url(url: str, timeout: float = HEAD_TIMEOUT_SEC) -> tuple[bool, int]:
    req = urllib.request.Request(
        url,
        method="HEAD",
        headers={"User-Agent": "Mozilla/5.0 (compatible; MudoArchiveProbe/1.0)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return False, 0
            cl_raw = resp.headers.get("Content-Length")
            try:
                cl = int(cl_raw) if cl_raw is not None else 0
            except ValueError:
                cl = 0
            return cl >= MIN_VALID_CONTENT_LENGTH, cl
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, OSError):
        return False, 0


def probe_single_video(video_id: str, timeout: float = HEAD_TIMEOUT_SEC) -> dict[str, Any] | None:
    """Probe YouTube thumbnail ladder for one 11-char video_id via HEAD."""
    if not YOUTUBE_ID_RE.match(video_id):
        return None

    for tier_name, filename in PROBE_LADDER:
        url = thumb_url(video_id, filename)
        ok, content_length = _probe_head_url(url, timeout=timeout)
        if ok:
            sec_filename = _secondary_filename(tier_name)
            return {
                "video_id": video_id,
                "tier": tier_name,
                "thumbnail_url": url,
                "hq_thumbnail_url": thumb_url(video_id, sec_filename),
                "content_length": content_length,
                "verified_live": True,
                "probed_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
    return None


def load_probe_cache(cache_path: Path = DEFAULT_PROBE_CACHE_PATH) -> dict[str, dict[str, Any]]:
    if not cache_path.exists():
        return {}
    try:
        raw = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            return {
                str(k): dict(v)
                for k, v in raw.items()
                if isinstance(v, dict) and v.get("thumbnail_url")
            }
    except (OSError, json.JSONDecodeError) as exc:
        logger.warning("Failed to read thumbnail probe cache %s: %s", cache_path, exc)
    return {}


def save_probe_cache(
    cache: dict[str, dict[str, Any]],
    cache_path: Path = DEFAULT_PROBE_CACHE_PATH,
) -> None:
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    tmp = cache_path.with_suffix(".json.tmp")
    tmp.write_text(
        json.dumps(cache, ensure_ascii=False, indent=2, sort_keys=True),
        encoding="utf-8",
    )
    os.replace(tmp, cache_path)


def resolve_thumbnails_for_ids(
    video_ids: list[str] | set[str],
    *,
    allow_network: bool = False,
    cache_path: Path = DEFAULT_PROBE_CACHE_PATH,
    max_workers: int = 16,
    force_reprobe: bool = False,
) -> tuple[dict[str, dict[str, Any]], ThumbnailProbeStats]:
    """
    Resolve thumbnail_url & hq_thumbnail_url for given video IDs using disk cache
    and optional concurrent live HEAD probing. Falls back optimistically to
    maxresdefault.jpg / sddefault.jpg when offline or uncached.
    """
    unique_ids = sorted({vid for vid in video_ids if vid})
    cache = {} if force_reprobe else load_probe_cache(cache_path)

    if allow_network:
        to_probe = [
            vid
            for vid in unique_ids
            if YOUTUBE_ID_RE.match(vid)
            and (vid not in cache or not cache[vid].get("verified_live"))
        ]
        if to_probe:
            logger.info("Live-probing %d YouTube thumbnails (workers=%d)...", len(to_probe), max_workers)
            newly_probed = 0
            with ThreadPoolExecutor(max_workers=max_workers) as pool:
                future_map = {pool.submit(probe_single_video, vid): vid for vid in to_probe}
                for fut in as_completed(future_map):
                    vid = future_map[fut]
                    try:
                        res = fut.result()
                    except Exception:
                        res = None
                    if res is not None:
                        cache[vid] = res
                        newly_probed += 1
            if newly_probed > 0 or not cache_path.exists():
                save_probe_cache(cache, cache_path)
            logger.info(
                "Thumbnail live probe complete: %d/%d verified.",
                newly_probed,
                len(to_probe),
            )

    resolved: dict[str, dict[str, Any]] = {}
    verified_live_count = 0
    optimistic_fallback_count = 0
    tier_counts = {"maxres": 0, "sd": 0, "hq": 0, "mq": 0}

    for vid in unique_ids:
        cached = cache.get(vid)
        if cached and cached.get("verified_live") and cached.get("tier") in tier_counts:
            tier = str(cached["tier"])
            resolved[vid] = {
                "thumbnail_url": str(cached["thumbnail_url"]),
                "hq_thumbnail_url": str(cached.get("hq_thumbnail_url") or thumb_url(vid, _secondary_filename(tier))),
                "tier": tier,
                "verified_live": True,
            }
            verified_live_count += 1
            tier_counts[tier] += 1
        else:
            resolved[vid] = {
                "thumbnail_url": thumb_url(vid, "maxresdefault.jpg"),
                "hq_thumbnail_url": thumb_url(vid, "sddefault.jpg"),
                "tier": "maxres",
                "verified_live": False,
            }
            optimistic_fallback_count += 1
            tier_counts["maxres"] += 1

    if optimistic_fallback_count > 0:
        logger.warning(
            "Thumbnail probe using optimistic maxresdefault/sddefault fallback for %d uncached/offline video IDs (verified_live=%d).",
            optimistic_fallback_count,
            verified_live_count,
        )

    stats = ThumbnailProbeStats(
        verified_live_count=verified_live_count,
        optimistic_fallback_count=optimistic_fallback_count,
        maxres_count=tier_counts["maxres"],
        sd_count=tier_counts["sd"],
        hq_count=tier_counts["hq"],
        mq_count=tier_counts["mq"],
    )
    return resolved, stats


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(description="Live-probe YouTube thumbnail resolutions and update disk cache.")
    parser.add_argument(
        "--episodes-json",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "data" / "episodes.json",
    )
    parser.add_argument("--force", action="store_true", help="Re-probe even if cached.")
    parser.add_argument("--workers", type=int, default=16)
    args = parser.parse_args(argv)

    episodes_raw = json.loads(args.episodes_json.read_text(encoding="utf-8"))
    playable_vids = {
        part["video_id"]
        for ep in episodes_raw
        for part in (ep.get("youtube") or {}).get("parts") or []
        if part.get("video_id")
    }
    _, stats = resolve_thumbnails_for_ids(
        playable_vids,
        allow_network=True,
        max_workers=args.workers,
        force_reprobe=args.force,
    )
    print(json.dumps(stats.model_dump(mode="json"), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
