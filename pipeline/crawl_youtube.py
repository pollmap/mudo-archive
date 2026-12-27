from __future__ import annotations

import json
import os
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

CACHE_DIR = Path(__file__).resolve().parent / ".cache" / "youtube"

OLLKEUL_CHANNEL_ID = "UChY4PXxJI0aJYsGT1X6INWA"
OLLKEUL_UPLOADS_PLAYLIST_ID = "UUhY4PXxJI0aJYsGT1X6INWA"
OLLKEUL_PLAYLISTS_URL = "https://www.youtube.com/@MBCentertainment_classic/playlists"

MBC_ENT_CHANNEL_ID = "UCiBr0bK06imaMbLc8sAEz0A"
YETDEU_CHANNEL_ID = "UCG5bAssl2H0wjLG4BEv5ScQ"
OBUNSUNSAK_CHANNEL_ID = "UC9idb-NIhZrI6wkPesc3MUg"
OBUNSUNSAK_SEARCH_URL = "https://www.youtube.com/@5minstealer/search?query=%EB%AC%B4%ED%95%9C%EB%8F%84%EC%A0%84"

YETDEU_PLAYLIST_IDS = [
    "PLOBbhydezQbd-ekSNWlX5mvVArvXfrLWe",  # 무모한 도전, 무리한 도전 (무도 1,2기)
    "PLOBbhydezQbcZ_XJahmfTgQi9GIRDeM2o",  # 무한도전 다시보기 (무도 3기)
]
YETDEU_SEARCH_QUERIES = [
    ("yetdeu_search_mudo", "무한도전"),
    ("yetdeu_search_mumohan", "무모한 도전"),
    ("yetdeu_search_murihan", "무리한 도전"),
    ("yetdeu_search_quiz", "퀴즈의 달인"),
]

CURATED_LUV_CHANNEL_ID = "UCdYbqAreJ43iZsfoR-GDcZw"
CURATED_LUV_PLAYLISTS_URL = "https://www.youtube.com/@moohandojyun_luv/playlists"
REQUIRED_CURATED_PLAYLIST_IDS = ["PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX"]

OFFICIAL_CHANNEL_IDS = {OLLKEUL_CHANNEL_ID, MBC_ENT_CHANNEL_ID, YETDEU_CHANNEL_ID}

MUDO_TITLE_FILTER_RE = re.compile(
    r"무도|무한도전|무모한\s*도전|무리한\s*도전|퀴즈의\s*달인|infinite\s*challenge",
    re.IGNORECASE,
)
CURATED_EXCLUDE_RE = re.compile(
    r"5분순삭|오분순삭|몰아보기|모음\.zip|모음\s*$|레전드\s*모음|요약본|존버당|asmr|무도학개론|\[레전드\s*SONG\]|\[Special\s*PL\]|\[HOT\]|하이라이트|쇼츠|shorts",
    re.IGNORECASE,
)
MBC_SEGMENTED_PL_RE = re.compile(
    r"Infinite\s*Challenge\b[^\n]*?(20(?:0[5-9]|1[0-8]))(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:&(\d{2})(\d{2}))?",
    re.IGNORECASE,
)
MBC_SEASON_EP_PL_RE = re.compile(
    r"무한도전\s*:\s*Season\s*(\d+)",
    re.IGNORECASE,
)


def parse_mbc_segmented_playlist_dates(title: str) -> list[str]:
    """Extract primary (and optional secondary &MMDD) YYYY-MM-DD dates from MBCentertainment playlist titles."""
    from datetime import date

    if not title:
        return []
    m = MBC_SEGMENTED_PL_RE.search(title)
    if not m:
        return []
    dates: list[str] = []
    year, month, day = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        dates.append(date(year, month, day).isoformat())
    except ValueError:
        return []
    if m.group(4) and m.group(5):
        m2, d2 = int(m.group(4)), int(m.group(5))
        y2 = year + 1 if m2 < month else year
        try:
            iso2 = date(y2, m2, d2).isoformat()
            if iso2 not in dates:
                dates.append(iso2)
        except ValueError:
            pass
    return dates


def _safe_cache_key(raw: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.\-]", "_", raw)


def _guard_forbidden_url(url: str) -> None:
    lowered = url.lower()
    if "@mbcentertainment/playlists" in lowered:
        raise ValueError(
            "Direct crawling of @mbcentertainment/playlists is forbidden (hangs >60s); "
            "use year-scoped YouTube playlist search instead."
        )


def run_yt_dlp_flat(
    url: str,
    cache_key: str,
    *,
    skip_crawl: bool = False,
    playlist_end: int | None = None,
    timeout_sec: int = 45,
    max_retries: int = 2,
) -> dict[str, Any] | None:
    """Run `yt-dlp --flat-playlist -J` with disk caching, timeout guard, and exponential backoff."""
    _guard_forbidden_url(url)

    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / f"{_safe_cache_key(cache_key)}.json"

    if cache_path.exists():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            # Corrupted cache file: re-fetch unless skip_crawl is active
            if skip_crawl:
                return None

    if skip_crawl:
        return None

    cmd = ["yt-dlp", "--flat-playlist", "-J", "--no-warnings"]
    if playlist_end is not None:
        cmd.extend(["--playlist-end", str(playlist_end)])
    cmd.append(url)

    last_error: str = ""
    for attempt in range(max_retries + 1):
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_sec,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                payload = json.loads(proc.stdout)
                tmp_path = cache_path.with_suffix(".json.tmp")
                tmp_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
                os.replace(tmp_path, cache_path)
                return payload
            last_error = proc.stderr.strip() or f"returncode={proc.returncode}"
        except subprocess.TimeoutExpired:
            last_error = f"timeout after {timeout_sec}s"
        except json.JSONDecodeError as exc:
            last_error = f"invalid json: {exc}"

        if attempt < max_retries:
            time.sleep(2 ** (attempt + 1))

    print(f"[crawl_youtube] WARN failed {cache_key} ({url}): {last_error[:180]}")
    return None


def _normalize_ko_tokens(text: str) -> set[str]:
    cleaned = re.sub(r"무한도전|무모한\s*도전|무리한\s*도전|특집|편|회|기", " ", text)
    tokens = re.findall(r"[가-힣A-Za-z0-9]{2,}", cleaned.lower())
    stopwords = {"다시보기", "레전드", "공식", "전편", "모음", "special", "challenge"}
    return {t for t in tokens if t not in stopwords}


def _should_fetch_curated_playlist(
    pl_id: str,
    pl_title: str,
    canonical_token_sets: list[set[str]],
    canonical_compact_titles: list[str],
) -> bool:
    if pl_id in REQUIRED_CURATED_PLAYLIST_IDS:
        return True
    if not pl_title or CURATED_EXCLUDE_RE.search(pl_title):
        return False

    compact_pl = re.sub(r"[^가-힣a-z0-9]", "", pl_title.lower().replace("무한도전", "").replace("특집", ""))
    if len(compact_pl) >= 2:
        for ct in canonical_compact_titles:
            if compact_pl in ct or (len(ct) >= 3 and ct in compact_pl):
                return True

    pl_tokens = _normalize_ko_tokens(pl_title)
    if not pl_tokens:
        return False
    for tok_set in canonical_token_sets:
        if pl_tokens & tok_set:
            return True
    return False


def _fetch_playlists_parallel(
    playlist_metas: list[dict[str, Any]],
    cache_prefix: str,
    *,
    skip_crawl: bool,
    max_workers: int = 4,
    timeout_sec: int = 45,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    if not playlist_metas:
        return results

    def _fetch_one(meta: dict[str, Any]) -> dict[str, Any] | None:
        pl_id = str(meta.get("id") or "").strip()
        if not pl_id:
            return None
        url = f"https://www.youtube.com/playlist?list={pl_id}"
        payload = run_yt_dlp_flat(
            url,
            f"{cache_prefix}_{pl_id}",
            skip_crawl=skip_crawl,
            timeout_sec=timeout_sec,
        )
        if not payload:
            return None
        if not payload.get("id"):
            payload["id"] = pl_id
        if not payload.get("title") and meta.get("title"):
            payload["title"] = meta["title"]
        if not payload.get("channel_id") and meta.get("channel_id"):
            payload["channel_id"] = meta["channel_id"]
        if not payload.get("channel") and meta.get("channel"):
            payload["channel"] = meta["channel"]
        return payload

    with ThreadPoolExecutor(max_workers=max(1, max_workers)) as pool:
        future_map = {pool.submit(_fetch_one, m): m for m in playlist_metas}
        for fut in as_completed(future_map):
            res = fut.result()
            if res is not None:
                results.append(res)

    # Sort deterministically by playlist id
    results.sort(key=lambda item: str(item.get("id") or ""))
    return results


def crawl_primary_sources(
    *,
    canonical_titles: list[str],
    skip_crawl: bool = False,
    max_workers: int = 4,
    s3_air_date_by_ep: dict[int, str] | None = None,
) -> dict[str, Any]:
    """
    Crawl primary sources:
      1) 올끌 uploads (UUhY4PXxJI0aJYsGT1X6INWA) filtered for 무한도전 titles
      2) 올끌 playlists (@MBCentertainment_classic/playlists) filtered to mudo playlists
      3) MBCentertainment year-scoped playlist search (2006..2018, --playlist-end 80) index ONLY
      4) 오분순삭 (@5minstealer) 무한도전 search sample (--playlist-end 150)
      5) Curated playlists (@moohandojyun_luv/playlists + PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX)
      6) 옛드 (UCG5bAssl2H0wjLG4BEv5ScQ) 무한도전/무모한도전/무리한도전/퀴즈의 달인 search + playlists
    """
    # 1. 올끌 uploads
    ollkeul_uploads_url = f"https://www.youtube.com/playlist?list={OLLKEUL_UPLOADS_PLAYLIST_ID}"
    ollkeul_uploads_raw = run_yt_dlp_flat(
        ollkeul_uploads_url,
        "ollkeul_uploads",
        skip_crawl=skip_crawl,
    )
    ollkeul_upload_entries: list[dict[str, Any]] = []
    ollkeul_total_scanned = 0
    if ollkeul_uploads_raw:
        all_entries = ollkeul_uploads_raw.get("entries") or []
        ollkeul_total_scanned = len(all_entries)
        for entry in all_entries:
            title = str(entry.get("title") or "")
            if MUDO_TITLE_FILTER_RE.search(title):
                e_copy = dict(entry)
                if not e_copy.get("channel_id"):
                    e_copy["channel_id"] = OLLKEUL_CHANNEL_ID
                if not e_copy.get("channel"):
                    e_copy["channel"] = "올끌 (All of MBClassic)"
                ollkeul_upload_entries.append(e_copy)

    # 2. 올끌 playlists
    ollkeul_pl_index_raw = run_yt_dlp_flat(
        OLLKEUL_PLAYLISTS_URL,
        "ollkeul_playlists_index",
        skip_crawl=skip_crawl,
    )
    ollkeul_mudo_pl_metas: list[dict[str, Any]] = []
    if ollkeul_pl_index_raw:
        for entry in ollkeul_pl_index_raw.get("entries") or []:
            title = str(entry.get("title") or "")
            if MUDO_TITLE_FILTER_RE.search(title):
                ollkeul_mudo_pl_metas.append(entry)

    ollkeul_playlists = _fetch_playlists_parallel(
        ollkeul_mudo_pl_metas,
        "ollkeul_pl",
        skip_crawl=skip_crawl,
        max_workers=max_workers,
    )

    # 3. MBCentertainment year-scoped playlist search (2006..2018)
    mbc_search_playlists: list[dict[str, Any]] = []
    seen_mbc_pl_ids: set[str] = set()
    for year in range(2006, 2019):
        q = quote_plus(f"MBCentertainment 무한도전 Infinite Challenge {year}")
        search_url = f"https://www.youtube.com/results?search_query={q}&sp=EgIQAw%3D%3D"
        payload = run_yt_dlp_flat(
            search_url,
            f"mbc_playlist_search_{year}",
            skip_crawl=skip_crawl,
            playlist_end=80,
        )
        if not payload:
            continue
        for entry in payload.get("entries") or []:
            pl_id = str(entry.get("id") or "").strip()
            title = str(entry.get("title") or "")
            ch_id = str(entry.get("channel_id") or "")
            if not pl_id or pl_id in seen_mbc_pl_ids:
                continue
            # Verify channel_id strictly for MBCentertainment playlists
            if ch_id and ch_id != MBC_ENT_CHANNEL_ID:
                continue
            parsed_dates = parse_mbc_segmented_playlist_dates(title)
            season_ep_num: int | None = None
            if not parsed_dates:
                m_sep = MBC_SEASON_EP_PL_RE.search(title)
                if m_sep and ch_id == MBC_ENT_CHANNEL_ID:
                    season_ep_num = int(m_sep.group(1))
                    if s3_air_date_by_ep and season_ep_num in s3_air_date_by_ep:
                        parsed_dates = [s3_air_date_by_ep[season_ep_num]]
            if not parsed_dates and season_ep_num is None:
                continue
            seen_mbc_pl_ids.add(pl_id)
            item = dict(entry)
            if parsed_dates:
                item["parsed_air_date"] = parsed_dates[0]
                item["parsed_air_dates"] = parsed_dates
            if season_ep_num is not None:
                item["season_ep_number"] = season_ep_num
            mbc_search_playlists.append(item)

    # Merge cached/discovered targeted MBCentertainment date playlists missed by year-scoped top-80 search
    targeted_cache = CACHE_DIR / "mbc_targeted_playlists.json"
    if targeted_cache.exists():
        try:
            targeted_payload = json.loads(targeted_cache.read_text(encoding="utf-8"))
            for entry in targeted_payload.get("entries") or []:
                pl_id = str(entry.get("id") or "").strip()
                if not pl_id or pl_id in seen_mbc_pl_ids:
                    continue
                if str(entry.get("channel_id") or "") not in ("", MBC_ENT_CHANNEL_ID):
                    continue
                seen_mbc_pl_ids.add(pl_id)
                mbc_search_playlists.append(dict(entry))
        except (OSError, json.JSONDecodeError):
            pass

    # 4. 오분순삭 blacklist sample
    obunsunsak_raw = run_yt_dlp_flat(
        OBUNSUNSAK_SEARCH_URL,
        "obunsunsak_search",
        skip_crawl=skip_crawl,
        playlist_end=150,
    )
    obunsunsak_videos: list[dict[str, Any]] = []
    if obunsunsak_raw:
        for entry in obunsunsak_raw.get("entries") or []:
            e_copy = dict(entry)
            if not e_copy.get("channel_id"):
                e_copy["channel_id"] = OBUNSUNSAK_CHANNEL_ID
            if not e_copy.get("channel"):
                e_copy["channel"] = "오분순삭"
            obunsunsak_videos.append(e_copy)

    # 5. Curated official playlists (@moohandojyun_luv)
    curated_index_raw = run_yt_dlp_flat(
        CURATED_LUV_PLAYLISTS_URL,
        "curated_luv_playlists_index",
        skip_crawl=skip_crawl,
    )
    canonical_token_sets = [_normalize_ko_tokens(t) for t in canonical_titles if t]
    canonical_compact_titles = [
        re.sub(r"[^가-힣a-z0-9]", "", t.lower().replace("무한도전", "").replace("특집", ""))
        for t in canonical_titles
        if t
    ]
    canonical_compact_titles = [c for c in canonical_compact_titles if len(c) >= 2]

    curated_metas: list[dict[str, Any]] = []
    seen_curated_ids: set[str] = set()
    if curated_index_raw:
        for entry in curated_index_raw.get("entries") or []:
            pl_id = str(entry.get("id") or "").strip()
            pl_title = str(entry.get("title") or "")
            if not pl_id or pl_id in seen_curated_ids:
                continue
            if pl_id in REQUIRED_CURATED_PLAYLIST_IDS or (
                MUDO_TITLE_FILTER_RE.search(pl_title) and not CURATED_EXCLUDE_RE.search(pl_title)
            ) or _should_fetch_curated_playlist(
                pl_id, pl_title, canonical_token_sets, canonical_compact_titles
            ):
                seen_curated_ids.add(pl_id)
                curated_metas.append(entry)

    # Always ensure required curated playlists (e.g. PD 특공대) are fetched
    for req_id in REQUIRED_CURATED_PLAYLIST_IDS:
        if req_id not in seen_curated_ids:
            seen_curated_ids.add(req_id)
            curated_metas.append({"id": req_id, "title": ""})

    curated_playlists = _fetch_playlists_parallel(
        curated_metas,
        "curated_pl",
        skip_crawl=skip_crawl,
        max_workers=max_workers,
    )

    # 6. 옛드 (UCG5bAssl2H0wjLG4BEv5ScQ) channel search & official playlists
    yetdeu_upload_entries: list[dict[str, Any]] = []
    seen_yetdeu_vids: set[str] = set()
    yetdeu_pl_metas: list[dict[str, Any]] = [
        {"id": pid, "title": "", "channel_id": YETDEU_CHANNEL_ID, "channel": "옛드"}
        for pid in YETDEU_PLAYLIST_IDS
    ]
    seen_yetdeu_pl_ids: set[str] = set(YETDEU_PLAYLIST_IDS)

    for cache_key, q_text in YETDEU_SEARCH_QUERIES:
        search_url = f"https://www.youtube.com/channel/{YETDEU_CHANNEL_ID}/search?query={quote_plus(q_text)}"
        payload = run_yt_dlp_flat(
            search_url,
            cache_key,
            skip_crawl=skip_crawl,
            playlist_end=250,
        )
        if not payload:
            continue
        for entry in payload.get("entries") or []:
            eid = str(entry.get("id") or "").strip()
            etitle = str(entry.get("title") or "")
            if not eid or not MUDO_TITLE_FILTER_RE.search(etitle):
                continue
            if eid.startswith("PL"):
                if eid not in seen_yetdeu_pl_ids:
                    seen_yetdeu_pl_ids.add(eid)
                    yetdeu_pl_metas.append(
                        {"id": eid, "title": etitle, "channel_id": YETDEU_CHANNEL_ID, "channel": "옛드"}
                    )
            elif len(eid) == 11 and eid not in seen_yetdeu_vids:
                seen_yetdeu_vids.add(eid)
                e_copy = dict(entry)
                if not e_copy.get("channel_id"):
                    e_copy["channel_id"] = YETDEU_CHANNEL_ID
                if not e_copy.get("channel"):
                    e_copy["channel"] = "옛드"
                yetdeu_upload_entries.append(e_copy)

    yetdeu_playlists = _fetch_playlists_parallel(
        yetdeu_pl_metas,
        "yetdeu_pl",
        skip_crawl=skip_crawl,
        max_workers=max_workers,
    )
    for pl in yetdeu_playlists:
        for entry in pl.get("entries") or []:
            if not entry.get("channel_id"):
                entry["channel_id"] = YETDEU_CHANNEL_ID
            if not entry.get("channel"):
                entry["channel"] = "옛드"

    # Load cached/targeted MBCentertainment individual video uploads (covers unplaylisted air dates)
    mbc_targeted_videos: list[dict[str, Any]] = []
    seen_mbc_target_vids: set[str] = set()
    targeted_vid_cache = CACHE_DIR / "mbc_targeted_videos.json"
    if targeted_vid_cache.exists():
        try:
            targeted_vid_payload = json.loads(targeted_vid_cache.read_text(encoding="utf-8"))
            for entry in targeted_vid_payload.get("entries") or []:
                vid = str(entry.get("id") or "").strip()
                if not vid or vid in seen_mbc_target_vids:
                    continue
                if str(entry.get("channel_id") or "") not in ("", MBC_ENT_CHANNEL_ID):
                    continue
                seen_mbc_target_vids.add(vid)
                e_copy = dict(entry)
                if not e_copy.get("channel_id"):
                    e_copy["channel_id"] = MBC_ENT_CHANNEL_ID
                if not e_copy.get("channel"):
                    e_copy["channel"] = "MBCentertainment"
                mbc_targeted_videos.append(e_copy)
        except (OSError, json.JSONDecodeError):
            pass

    return {
        "ollkeul_total_scanned": ollkeul_total_scanned,
        "ollkeul_upload_entries": ollkeul_upload_entries,
        "ollkeul_playlists": ollkeul_playlists,
        "mbc_search_playlists": mbc_search_playlists,
        "mbc_targeted_videos": mbc_targeted_videos,
        "obunsunsak_videos": obunsunsak_videos,
        "curated_playlists": curated_playlists,
        "yetdeu_upload_entries": yetdeu_upload_entries,
        "yetdeu_playlists": yetdeu_playlists,
    }


def crawl_mbc_segmented_playlists(
    uncovered_dates: set[str],
    mbc_search_playlists: list[dict[str, Any]],
    *,
    skip_crawl: bool = False,
    max_workers: int = 4,
) -> list[dict[str, Any]]:
    """Fetch MBCentertainment `Infinite Challenge YYYYMMDD` playlists matching target dates."""
    target_metas: list[dict[str, Any]] = []
    covered_dates: set[str] = set()
    seen_pl_ids: set[str] = set()
    for pl in mbc_search_playlists:
        pl_id = str(pl.get("id") or "").strip()
        pl_dates = set(pl.get("parsed_air_dates") or [])
        if pl.get("parsed_air_date"):
            pl_dates.add(str(pl["parsed_air_date"]))
        if pl_dates & uncovered_dates:
            if pl_id and pl_id not in seen_pl_ids:
                seen_pl_ids.add(pl_id)
                target_metas.append(pl)
            covered_dates.update(pl_dates)

    # When crawling live, search specific `Infinite Challenge YYYYMMDD` playlists for any missing dates
    missing_dates = sorted(d for d in uncovered_dates if d not in covered_dates and d >= "2006-05-06")
    if not skip_crawl and missing_dates:
        for air_date in missing_dates:
            d8 = air_date.replace("-", "")
            q = quote_plus(f"Infinite Challenge {d8}")
            search_url = f"https://www.youtube.com/results?search_query={q}&sp=EgIQAw%3D%3D"
            payload = run_yt_dlp_flat(
                search_url,
                f"mbc_date_search_{d8}",
                skip_crawl=False,
                playlist_end=8,
                timeout_sec=25,
            )
            if not payload:
                continue
            for entry in payload.get("entries") or []:
                pl_id = str(entry.get("id") or "").strip()
                title = str(entry.get("title") or "")
                ch_id = str(entry.get("channel_id") or "")
                if not pl_id or pl_id in seen_pl_ids or ch_id != MBC_ENT_CHANNEL_ID:
                    continue
                parsed_dates = parse_mbc_segmented_playlist_dates(title)
                if air_date in parsed_dates:
                    seen_pl_ids.add(pl_id)
                    item = dict(entry)
                    item["parsed_air_date"] = parsed_dates[0]
                    item["parsed_air_dates"] = parsed_dates
                    target_metas.append(item)

    fetched = _fetch_playlists_parallel(
        target_metas,
        "mbc_ep_pl",
        skip_crawl=skip_crawl,
        max_workers=max_workers,
    )
    meta_by_id = {str(m["id"]): m for m in target_metas if m.get("id")}
    for pl in fetched:
        pl_id = str(pl.get("id") or "")
        meta = meta_by_id.get(pl_id)
        if meta:
            if meta.get("parsed_air_date"):
                pl["parsed_air_date"] = meta["parsed_air_date"]
            if meta.get("parsed_air_dates"):
                pl["parsed_air_dates"] = meta["parsed_air_dates"]
            if meta.get("season_ep_number") is not None:
                pl["season_ep_number"] = meta["season_ep_number"]
    return fetched
