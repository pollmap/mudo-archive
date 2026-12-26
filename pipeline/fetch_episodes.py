from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup, Tag

from pipeline.models import RawEpisode

CACHE_DIR = Path(__file__).resolve().parent / ".cache"
TVMAZE_CACHE_FILE = CACHE_DIR / "tvmaze_infinite_challenge.json"
ENWIKI_CACHE_FILE = CACHE_DIR / "enwiki_infinite_challenge_episodes.json"

TVMAZE_URL = "https://api.tvmaze.com/singlesearch/shows?q=infinite+challenge&embed=episodes"
ENWIKI_URL = "https://en.wikipedia.org/w/api.php"
REQUEST_HEADERS = {
    "User-Agent": "mudo-archive/1.0 (https://github.com/local/mudo-archive; research)"
}

CITATION_RE = re.compile(r"\[\s*(?:\d+|ko|unreliable source\?|citation needed|note \d+)\s*\]", re.IGNORECASE)
KOREAN_TAG_RE = re.compile(r"\(\s*Korean\s*:\s*([^)]+)\)", re.IGNORECASE)
ISO_DATE_RE = re.compile(r"(\d{4}-\d{2}-\d{2})")
EN_DATE_RE = re.compile(r"([A-Za-z]+\s+\d{1,2},\s*\d{4})")


def _clean_wiki_text(text: str) -> str:
    cleaned = CITATION_RE.sub("", text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    cleaned = re.sub(r"\s+([,.;:?!])", r"\1", cleaned)
    return cleaned


def _parse_wiki_date(raw: str) -> str | None:
    if not raw:
        return None
    m_iso = ISO_DATE_RE.search(raw)
    if m_iso:
        return m_iso.group(1)
    cleaned = _clean_wiki_text(raw)
    m_en = EN_DATE_RE.search(cleaned)
    if m_en:
        try:
            return datetime.strptime(m_en.group(1), "%B %d, %Y").strftime("%Y-%m-%d")
        except ValueError:
            return None
    return None


def _expand_html_table(table: Tag) -> list[list[str]]:
    """Expand rowspan and colspan cells in an HTML table into a dense 2D grid."""
    rows = table.find_all("tr")
    grid: list[list[str]] = []
    occupied: dict[tuple[int, int], str] = {}

    for r_idx, tr in enumerate(rows):
        row_cells: list[str] = []
        c_idx = 0
        for cell in tr.find_all(["th", "td"]):
            while (r_idx, c_idx) in occupied:
                row_cells.append(occupied.pop((r_idx, c_idx)))
                c_idx += 1

            try:
                rs = max(1, int(cell.get("rowspan") or 1))
            except (TypeError, ValueError):
                rs = 1
            try:
                cs = max(1, int(cell.get("colspan") or 1))
            except (TypeError, ValueError):
                cs = 1

            text = _clean_wiki_text(cell.get_text(" ", strip=True))
            for dr in range(rs):
                for dc in range(cs):
                    if dr == 0 and dc == 0:
                        row_cells.append(text)
                    else:
                        occupied[(r_idx + dr, c_idx + dc)] = text
            c_idx += cs

        while (r_idx, c_idx) in occupied:
            row_cells.append(occupied.pop((r_idx, c_idx)))
            c_idx += 1

        grid.append(row_cells)

    return grid


def _fetch_json_with_cache(
    url: str,
    cache_path: Path,
    use_cache: bool,
    params: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if use_cache and cache_path.exists():
        return json.loads(cache_path.read_text(encoding="utf-8"))

    resp = requests.get(url, params=params, headers=REQUEST_HEADERS, timeout=30)
    resp.raise_for_status()
    payload = resp.json()

    if use_cache:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")

    return payload


def _extract_s1_s2_title_and_ko(raw_title: str) -> tuple[str, str | None]:
    ko_title: str | None = None
    m_ko = KOREAN_TAG_RE.search(raw_title)
    if m_ko:
        ko_title = re.sub(r"\s+", " ", m_ko.group(1)).strip()
    en_title = KOREAN_TAG_RE.sub("", raw_title).strip()
    if en_title.startswith('"') and en_title.endswith('"') and len(en_title) >= 2:
        en_title = en_title[1:-1].strip()
    en_title = en_title.strip('" ').strip()
    return en_title, ko_title


def parse_enwiki_episodes(enwiki_payload: dict[str, Any]) -> dict[int, dict[str, Any]]:
    """Parse all 15 episode tables from en.wikipedia List_of_Infinite_Challenge_episodes."""
    html = enwiki_payload["parse"]["text"]["*"]
    soup = BeautifulSoup(html, "lxml")

    episode_tables: list[Tag] = []
    for table in soup.find_all("table"):
        first_tr = table.find("tr")
        if not first_tr:
            continue
        header_text = _clean_wiki_text(first_tr.get_text(" ", strip=True))
        if "No. overall" in header_text or "Season 3 (" in header_text:
            episode_tables.append(table)

    grouped: dict[int, dict[str, Any]] = {}
    for table in episode_tables:
        grid = _expand_html_table(table)
        if not grid:
            continue
        first_header = grid[0][0] if grid[0] else ""
        is_s1_s2 = "No. overall" in first_header

        for row in grid:
            if len(row) < 5:
                continue
            if not re.fullmatch(r"\d+", row[0]):
                continue
            global_num = int(row[0])
            ep_in_season = int(row[1]) if re.fullmatch(r"\d+", row[1]) else None

            if is_s1_s2:
                title_en, title_ko_wiki = _extract_s1_s2_title_and_ko(row[2])
                wiki_date = _parse_wiki_date(row[3])
                guests_raw = "" if row[4] in ("", "N/A", "-") else row[4]
                synopsis_text = title_en
            else:
                wiki_date = _parse_wiki_date(row[2])
                synopsis_text = row[3]
                title_en = synopsis_text
                title_ko_wiki = None
                guests_raw = "" if row[4] in ("", "N/A", "-") else row[4]

            entry = grouped.setdefault(
                global_num,
                {
                    "global_number": global_num,
                    "ep_in_season": ep_in_season,
                    "wiki_date": wiki_date,
                    "titles": [],
                    "title_ko_wiki": title_ko_wiki,
                    "synopses": [],
                    "guests": [],
                },
            )
            if wiki_date and not entry["wiki_date"]:
                entry["wiki_date"] = wiki_date
            if title_ko_wiki and not entry["title_ko_wiki"]:
                entry["title_ko_wiki"] = title_ko_wiki
            if title_en and title_en not in entry["titles"]:
                entry["titles"].append(title_en)
            if synopsis_text and synopsis_text not in entry["synopses"]:
                entry["synopses"].append(synopsis_text)
            if guests_raw and guests_raw not in entry["guests"]:
                entry["guests"].append(guests_raw)

    return grouped


def fetch_canonical_episodes(use_cache: bool = True) -> list[RawEpisode]:
    """Fetch and merge TVMaze (616) and English Wikipedia (15 tables) into 616 canonical RawEpisodes."""
    tvmaze_payload = _fetch_json_with_cache(TVMAZE_URL, TVMAZE_CACHE_FILE, use_cache=use_cache)
    enwiki_payload = _fetch_json_with_cache(
        ENWIKI_URL,
        ENWIKI_CACHE_FILE,
        use_cache=use_cache,
        params={
            "action": "parse",
            "page": "List_of_Infinite_Challenge_episodes",
            "prop": "sections|text",
            "format": "json",
        },
    )

    tvmaze_episodes: list[dict[str, Any]] = tvmaze_payload["_embedded"]["episodes"]
    wiki_by_global = parse_enwiki_episodes(enwiki_payload)

    if len(tvmaze_episodes) != 616:
        raise RuntimeError(f"Expected 616 TVMaze episodes, got {len(tvmaze_episodes)}")
    if len(wiki_by_global) != 616:
        raise RuntimeError(f"Expected 616 Wikipedia episodes, got {len(wiki_by_global)}")

    canonical: list[RawEpisode] = []
    for idx, tm in enumerate(tvmaze_episodes, start=1):
        wiki = wiki_by_global[idx]

        # Canonical season mapping:
        # S1: global 1..27 -> season 1, ep 1..27
        # S2: global 28..53 (TVMaze S2[6] + S3[20]) -> season 2, ep 1..26
        # S3: global 54..616 (TVMaze S4[563]) -> season 3, ep 1..563
        if idx <= 27:
            season_number = 1
            season_label = "무모한 도전 (1기)"
            episode_number = idx
        elif idx <= 53:
            season_number = 2
            season_label = "무리한 도전 & 퀴즈의 달인 (2기)"
            episode_number = idx - 27
        else:
            season_number = 3
            season_label = "무한도전 본편"
            episode_number = idx - 53

        # TVMaze airdate reflects actual MBC Saturday broadcast dates (including 2009-05 cancellation shift & 2012 strike special)
        air_date = str(tm.get("airdate") or wiki.get("wiki_date") or "").strip()
        if not air_date:
            raise RuntimeError(f"Missing air_date for global_number={idx}")

        wiki_titles = wiki["titles"]
        title_en = " / ".join(wiki_titles) if wiki_titles else str(tm.get("name") or f"Episode {episode_number}")
        synopsis_en = " / ".join(wiki["synopses"]) if wiki["synopses"] else title_en
        guests_raw = ", ".join(wiki["guests"])

        notes_parts: list[str] = []
        if wiki.get("wiki_date") and wiki["wiki_date"] != air_date:
            notes_parts.append(f"enwiki_date={wiki['wiki_date']}")
        if tm.get("name") and tm["name"] != title_en:
            notes_parts.append(f"tvmaze_title={tm['name']}")

        canonical.append(
            RawEpisode(
                episode_id=f"ic-s{season_number:02d}-e{episode_number:03d}",
                global_number=idx,
                season_number=season_number,
                season_label=season_label,
                episode_number=episode_number,
                air_date=air_date,
                title_en=title_en,
                title_ko_wiki=wiki.get("title_ko_wiki"),
                synopsis_en=synopsis_en,
                guests_raw=guests_raw,
                notes_raw="; ".join(notes_parts),
                tvmaze_id=tm.get("id"),
            )
        )

    return canonical
