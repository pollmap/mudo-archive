from __future__ import annotations

import json
import re
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
DATA_DIR = ROOT_DIR / "data"


def _load_json(name: str):
    return json.loads((DATA_DIR / name).read_text(encoding="utf-8"))


def test_no_special_cold_starts_at_part2_including_sullaejapgi_and_christmas_2006() -> None:
    """
    Gate 2 regression:
    - ic-s03-e324 is '하와이 특집 (3) / 술래잡기 (1)' and ic-s03-e325 is '술래잡기 특집 (2) - 박명수의 은신술'.
      The special containing ic-s03-e325 must bridge entry_episode_id -> ic-s03-e324 (Part 1), never start at Part 2.
    - No special's effective entry episode title may indicate Part 2+ (e.g. '(2)', '(3)') without a Part 1 entry.
    """
    episodes = _load_json("episodes.json")
    specials = _load_json("specials.json")
    ep_by_id = {ep["episode_id"]: ep for ep in episodes}

    e325_special = next(s for s in specials if "ic-s03-e325" in s["episode_ids"])
    entry_id_325 = e325_special.get("entry_episode_id") or e325_special["episode_ids"][0]
    assert entry_id_325 == "ic-s03-e324", (
        f"술래잡기 special {e325_special['special_id']} must cold-start at Part 1 'ic-s03-e324', got {entry_id_325!r}"
    )

    # Check all specials for effective entry episode accidentally starting at Part 2+
    # (excluding multi-corner co-aired titles whose second half is '(1)', e.g. '강변북로 (2) / 무한도전 24시 (1)')
    bad_part2_entries = []
    for sp in specials:
        eff_id = sp.get("entry_episode_id") or sp["episode_ids"][0]
        eff_title = ep_by_id[eff_id]["title_ko"]
        if "/" not in eff_title and re.search(r"\([2-9]\)|[2-9]\s*[부편]\b|하편|후편", eff_title):
            bad_part2_entries.append((sp["special_id"], eff_id, eff_title))

    assert not bad_part2_entries, (
        f"Specials cold-starting at Part 2+ episode titles: {bad_part2_entries}"
    )


def test_chronological_special_playlists_do_not_skip_playable_part1() -> None:
    """
    Gate 2 regression:
    A non-reverse special.playlist_id must not start at a later episode (Part 2+) while skipping
    a playable Part 1 (e.g., sp-horror-2006 skipping e013, sp-infinite-company-2011 skipping e250,
    sp-delivery-2015 skipping e433, sp-new-recruit-2007 skipping e075, sp-alt-energy-2007 skipping e079,
    sp-csat-2018 skipping e547).
    """
    episodes = _load_json("episodes.json")
    specials = _load_json("specials.json")
    playlists = _load_json("playlists.json")
    catalog = _load_json("youtube_catalog.json")

    ep_by_id = {ep["episode_id"]: ep for ep in episodes}
    pl_by_id = {pl["playlist_id"]: pl for pl in playlists}
    cat_by_vid = {c["video_id"]: c for c in catalog}

    skipped_part1 = []
    for sp in specials:
        pid = sp.get("playlist_id")
        if not pid or pid not in pl_by_id:
            continue
        pl = pl_by_id[pid]
        if pl.get("is_reverse_order"):
            continue
        vids = pl.get("video_ids", [])
        if not vids:
            continue
        first_matched = cat_by_vid.get(vids[0], {}).get("matched_episode_id")
        ordered_ids = (
            [sp["entry_episode_id"]]
            if sp.get("entry_episode_id") and sp["entry_episode_id"] not in sp["episode_ids"]
            else []
        ) + list(sp["episode_ids"])
        if not first_matched or first_matched not in ordered_ids:
            continue
        first_ep = ep_by_id[ordered_ids[0]]
        pl_first_ep = ep_by_id[first_matched]
        if (
            pl_first_ep["global_number"] > first_ep["global_number"]
            and first_ep["youtube"]["availability_status"] in ("full_available", "segmented_only")
        ):
            skipped_part1.append(
                (
                    sp["special_id"],
                    ordered_ids[0],
                    first_matched,
                    pid,
                    pl.get("title"),
                )
            )

    assert not skipped_part1, (
        f"Chronological special playlists skip playable Part 1: {skipped_part1}"
    )
