"""Playwright mobile viewport (390x844 & 320x568) E2E verification for mudo-archive web app."""

from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import Browser, Page, Playwright, sync_playwright

ROOT_DIR = Path(__file__).resolve().parents[2]
WEB_DIR = ROOT_DIR / "web"
DATA_DIR = ROOT_DIR / "data"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_for_server(url: str, timeout_sec: float = 25.0) -> None:
    deadline = time.monotonic() + timeout_sec
    last_err: Exception | None = None
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2.0) as resp:
                if resp.status == 200:
                    return
        except (urllib.error.URLError, ConnectionError, TimeoutError) as exc:
            last_err = exc
        time.sleep(0.3)
    raise RuntimeError(f"Preview server did not become ready at {url}: {last_err}")


def assert_pwa_png_icons_valid() -> None:
    icons_dir = WEB_DIR / "public" / "icons"
    dist_icons_dir = WEB_DIR / "dist" / "icons"
    required_pngs = ["icon-192.png", "icon-512.png", "apple-touch-icon-180.png"]
    for name in required_pngs:
        for base in (icons_dir, dist_icons_dir):
            icon_path = base / name
            assert icon_path.exists(), f"Missing PWA PNG icon: {icon_path}"
            raw = icon_path.read_bytes()
            assert len(raw) > 100 and raw.startswith(PNG_MAGIC), (
                f"Invalid PNG header/size for {icon_path}"
            )

    manifest_path = WEB_DIR / "dist" / "manifest.webmanifest"
    assert manifest_path.exists(), f"Missing {manifest_path}"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    png_entries = [ic for ic in manifest.get("icons", []) if ic.get("type") == "image/png"]
    sizes = {ic.get("sizes") for ic in png_entries}
    assert "192x192" in sizes and "512x512" in sizes, (
        f"manifest.webmanifest missing 192x192/512x512 PNG icons: {manifest.get('icons')}"
    )

    index_html = (WEB_DIR / "dist" / "index.html").read_text(encoding="utf-8")
    assert "apple-touch-icon" in index_html, "dist/index.html missing apple-touch-icon link"

    for brand_rel in ("brand/mudo-emblem.svg", "brand/mudo-masthead.svg"):
        brand_path = WEB_DIR / "dist" / brand_rel
        assert brand_path.exists() and brand_path.stat().st_size > 100, (
            f"Missing or empty brand asset in dist: {brand_path}"
        )


def assert_no_horizontal_overflow(page: Page, context_label: str) -> None:
    metrics = page.evaluate(
        """() => {
            const vw = document.documentElement.clientWidth;
            const clipped = [];
            for (const el of document.querySelectorAll('button, a')) {
                const r = el.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                const style = window.getComputedStyle(el);
                if (style.visibility === 'hidden' || style.display === 'none') continue;
                if (r.right > vw + 0.5 || r.left < -0.5) {
                    clipped.push({
                        testid: el.getAttribute('data-testid') || '',
                        text: (el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 30),
                        left: Math.round(r.left),
                        right: Math.round(r.right),
                        vw,
                    });
                }
            }
            return {
                scrollWidth: document.documentElement.scrollWidth,
                clientWidth: vw,
                clipped,
            };
        }"""
    )
    assert metrics["scrollWidth"] <= metrics["clientWidth"], (
        f"[{context_label}] Horizontal overflow detected: "
        f"scrollWidth={metrics['scrollWidth']} > clientWidth={metrics['clientWidth']}"
    )
    assert not metrics["clipped"], (
        f"[{context_label}] Clipped interactive controls outside viewport: {metrics['clipped']}"
    )


def assert_visible_thumbnails_healthy(
    page: Page,
    context_label: str,
    *,
    scope_selector: str | None = None,
    require_min_imgs: int = 1,
) -> None:
    """
    Verify visible <img> thumbnails and archival placeholders in the current view:
    - Wait briefly for lazy-loaded images to finish loading or fall back cleanly.
    - Assert ZERO broken visible <img> elements (complete && naturalWidth === 0).
    - Verify .aspect-video containers keep 16:9 geometry and collage split tiles (grid-cols-2) keep 0.75..2.2 ratio without clipping.
    - Require at least `require_min_imgs` visible loaded <img> or [role="img"] archival placeholders.
    """
    deadline = time.monotonic() + 6.0
    last_state: dict = {}
    while time.monotonic() < deadline:
        last_state = page.evaluate(
            """(scopeSel) => {
                const root = scopeSel ? document.querySelector(scopeSel) : document;
                if (!root) return { foundRoot: false, total: 0, loading: 0, loaded: 0, placeholders: 0, broken: [], badGeometry: [] };
                const vw = document.documentElement.clientWidth;
                const imgs = Array.from(root.querySelectorAll('img'));
                const roleImgs = Array.from(root.querySelectorAll('[role="img"]'));
                const aspectBoxes = Array.from(root.querySelectorAll('.aspect-video'));
                let loading = 0;
                let loaded = 0;
                let placeholders = 0;
                const broken = [];
                const stubThumbnails = [];
                const badGeometry = [];

                for (const box of aspectBoxes) {
                    const r = box.getBoundingClientRect();
                    const style = window.getComputedStyle(box);
                    if (style.display === 'none' || style.visibility === 'hidden' || r.width === 0 || r.height === 0) {
                        continue;
                    }
                    if (r.top < window.innerHeight + 120 && r.bottom > -120) {
                        if (r.right > vw + 1 || r.left < -1) {
                            badGeometry.push({ kind: 'aspect-video', left: r.left, right: r.right, vw });
                        }
                        const ratio = r.width / Math.max(1, r.height);
                        if (ratio < 1.35 || ratio > 2.2) {
                            badGeometry.push({ kind: 'aspect-video', width: r.width, height: r.height, ratio });
                        }
                    }
                }

                for (const ph of roleImgs) {
                    const r = ph.getBoundingClientRect();
                    const style = window.getComputedStyle(ph);
                    if (style.display === 'none' || style.visibility === 'hidden' || r.width === 0 || r.height === 0) {
                        continue;
                    }
                    if (r.top < window.innerHeight + 120 && r.bottom > -120) {
                        placeholders += 1;
                    }
                }

                for (const img of imgs) {
                    const r = img.getBoundingClientRect();
                    const style = window.getComputedStyle(img);
                    if (style.display === 'none' || style.visibility === 'hidden' || r.width === 0 || r.height === 0) {
                        continue;
                    }
                    if (r.top < window.innerHeight + 120 && r.bottom > -120) {
                        if (r.right > vw + 1 || r.left < -1) {
                            badGeometry.push({ kind: 'img', src: img.src, left: r.left, right: r.right, vw });
                        }
                        const inSplitCollage = Boolean(img.closest('.grid-cols-2'));
                        const minRatio = inSplitCollage ? 0.75 : 1.35;
                        const ratio = r.width / Math.max(1, r.height);
                        if (ratio < minRatio || ratio > 2.2) {
                            badGeometry.push({ kind: 'img', src: img.src, inSplitCollage, width: r.width, height: r.height, ratio });
                        }
                        if (!img.complete) {
                            loading += 1;
                        } else if (img.naturalWidth === 0) {
                            broken.push(img.src);
                        } else if (img.naturalWidth > 0 && img.naturalWidth <= 120 && img.naturalHeight <= 90) {
                            stubThumbnails.push({ src: img.src, w: img.naturalWidth, h: img.naturalHeight });
                        } else {
                            loaded += 1;
                        }
                    }
                }
                return { foundRoot: true, total: imgs.length, loading, loaded, placeholders, broken, stubThumbnails, badGeometry };
            }""",
            scope_selector,
        )
        if last_state.get("foundRoot") and last_state.get("loading", 0) == 0:
            break
        time.sleep(0.25)

    assert last_state.get("foundRoot", False), f"[{context_label}] Scope not found: {scope_selector}"
    assert not last_state["broken"], (
        f"[{context_label}] Broken visible <img> elements (naturalWidth === 0): {last_state['broken']}"
    )
    assert not last_state.get("stubThumbnails"), (
        f"[{context_label}] YouTube 120x90 stub thumbnails leaked into DOM: {last_state['stubThumbnails']}"
    )
    assert not last_state["badGeometry"], (
        f"[{context_label}] Thumbnail aspect-video/clipping violation: {last_state['badGeometry']}"
    )
    if require_min_imgs > 0:
        visible_media = last_state["loaded"] + last_state["placeholders"]
        assert visible_media >= require_min_imgs, (
            f"[{context_label}] Expected at least {require_min_imgs} visible loaded <img> or [role='img'] placeholders, got {last_state}"
        )


def assert_compact_thumb_and_text_healthy(
    page: Page,
    context_label: str,
    thumb_selector: str,
    *,
    max_thumb_width: float = 112.0,
    min_sibling_text_width: float = 80.0,
) -> None:
    metrics = page.evaluate(
        """({ selector, maxThumbW, minTextW }) => {
            const thumbs = Array.from(document.querySelectorAll(selector));
            const violations = [];
            for (const thumb of thumbs) {
                const r = thumb.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                if (r.width > maxThumbW + 0.5) {
                    violations.push({ kind: 'thumb_too_wide', width: r.width, maxThumbW });
                }
                const sibling = thumb.nextElementSibling;
                if (sibling) {
                    const sr = sibling.getBoundingClientRect();
                    if (sr.width < minTextW - 0.5) {
                        violations.push({ kind: 'adjacent_text_crushed', textWidth: sr.width, minTextW });
                    }
                }
            }
            return { count: thumbs.length, violations };
        }""",
        {
            "selector": thumb_selector,
            "maxThumbW": max_thumb_width,
            "minTextW": min_sibling_text_width,
        },
    )
    assert metrics["count"] > 0, f"[{context_label}] No thumbnails matched {thumb_selector}"
    assert not metrics["violations"], (
        f"[{context_label}] Compact thumb/text layout violation on {thumb_selector}: {metrics['violations']}"
    )


def assert_no_legend_truncation(page: Page, context_label: str) -> None:
    issues = page.evaluate(
        """() => {
            const labels = Array.from(document.querySelectorAll("[data-testid^='structure-legend-label-']"));
            const out = [];
            for (const el of labels) {
                const r = el.getBoundingClientRect();
                if (r.width === 0) {
                    out.push({ testid: el.getAttribute('data-testid'), reason: 'zero_width' });
                    continue;
                }
                if (el.scrollWidth > el.clientWidth + 1) {
                    out.push({
                        testid: el.getAttribute('data-testid'),
                        text: el.textContent,
                        scrollWidth: el.scrollWidth,
                        clientWidth: el.clientWidth,
                    });
                }
            }
            return { count: labels.length, out };
        }"""
    )
    assert issues["count"] == 4, f"[{context_label}] Expected 4 legend labels, got {issues['count']}"
    assert not issues["out"], f"[{context_label}] Truncated structure legend labels: {issues['out']}"


def assert_valid_youtube_url(url: str | None, label: str) -> None:
    assert url is not None and len(url) > 0, f"[{label}] Missing YouTube URL"
    valid_prefixes = (
        "https://www.youtube.com/watch?v=",
        "https://www.youtube.com/watch_videos?video_ids=",
        "https://www.youtube.com/playlist?list=",
        "intent://www.youtube.com/",
    )
    assert url.startswith(valid_prefixes), f"[{label}] Unexpected YouTube URL format: {url}"


def launch_chromium_browser(pw: Playwright) -> Browser:
    try:
        return pw.chromium.launch(headless=True)
    except Exception:
        ms_pw_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "ms-playwright"
        if ms_pw_dir.exists():
            for exe in sorted(
                ms_pw_dir.glob("chromium_headless_shell-*/chrome-headless-shell-win64/chrome-headless-shell.exe"),
                reverse=True,
            ):
                if exe.exists():
                    return pw.chromium.launch(headless=True, executable_path=str(exe))
        for channel in ("chrome", "msedge"):
            try:
                return pw.chromium.launch(headless=True, channel=channel)
            except Exception:
                continue
        raise


def run_e2e() -> None:
    dist_dir = WEB_DIR / "dist"
    if not dist_dir.exists():
        raise RuntimeError(f"Production build not found at {dist_dir}. Run 'npm run build' first.")

    assert_pwa_png_icons_valid()
    coverage_report = json.loads((DATA_DIR / "coverage_report.json").read_text(encoding="utf-8"))
    expected_full = int(coverage_report["status_counts"]["full_available"])
    expected_segmented = int(coverage_report["status_counts"]["segmented_only"])
    episodes_data = json.loads((DATA_DIR / "episodes.json").read_text(encoding="utf-8"))
    specials_data = json.loads((DATA_DIR / "specials.json").read_text(encoding="utf-8"))
    ep_by_global = {int(e["global_number"]): e for e in episodes_data}
    sp_by_id = {s["special_id"]: s for s in specials_data}

    port = find_free_port()
    base_url = f"http://127.0.0.1:{port}/"

    npm_cmd = "npm.cmd" if sys.platform.startswith("win") else "npm"
    proc = subprocess.Popen(
        [npm_cmd, "run", "preview", "--", "--host", "127.0.0.1", "--port", str(port), "--strictPort"],
        cwd=str(WEB_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )

    try:
        wait_for_server(base_url, timeout_sec=30.0)

        with sync_playwright() as pw:
            browser = launch_chromium_browser(pw)
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                is_mobile=True,
                has_touch=True,
                device_scale_factor=2,
            )
            page = context.new_page()

            page_errors: list[str] = []
            console_errors: list[str] = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error" and "i.ytimg.com" not in msg.text
                else None,
            )

            # 1. Load Home Tab & verify thumbnails + Part 1 cold-start + non-adjacent "다른 화"
            page.goto(base_url, wait_until="networkidle")
            page.get_by_test_id("home-tab-view").wait_for(state="visible", timeout=15000)
            page.get_by_test_id("today-mudo-card").wait_for(state="visible", timeout=10000)
            assert_no_horizontal_overflow(page, "home-initial")
            assert_visible_thumbnails_healthy(page, "home-today-card", scope_selector="[data-testid='today-mudo-card']")

            def verify_today_pick_part1(label: str) -> str:
                txt = page.get_by_test_id("today-mudo-card").inner_text()
                m_g = re.search(r"통산\s*(\d+)화", txt)
                assert m_g, f"[{label}] Missing 통산 N화 in Today's Pick: {txt}"
                gnum = int(m_g.group(1))
                ep = ep_by_global[gnum]
                assert ep["youtube"]["availability_status"] in ("full_available", "segmented_only"), (
                    f"[{label}] Today's Pick entry episode {ep['episode_id']} is not full/segmented: {ep['youtube']['availability_status']}"
                )
                if ep.get("special_id"):
                    sp = sp_by_id[ep["special_id"]]
                    if sp["episode_count"] >= 2:
                        expected_entry = sp.get("entry_episode_id") or sp["episode_ids"][0]
                        assert ep["episode_id"] == expected_entry, (
                            f"[{label}] Multi-part special cold-start must open Part 1 ({expected_entry}), got {ep['episode_id']}"
                        )
                        assert "특집 1화부터" in txt, f"[{label}] Expected '특집 1화부터' badge on multi-part Today's Pick"
                return txt

            today_text_1 = verify_today_pick_part1("today-pick-1")
            page.get_by_test_id("refresh-today-pick-btn").click()
            today_text_2 = verify_today_pick_part1("today-pick-2")
            assert today_text_1 != today_text_2, "Expected '다른 화' to cycle to another episode"
            page.get_by_test_id("refresh-today-pick-btn").click()
            verify_today_pick_part1("today-pick-3")

            today_link = page.get_by_test_id("today-mudo-launch-link")
            if today_link.count() > 0:
                assert_valid_youtube_url(today_link.get_attribute("href"), "today-mudo-launch")

            # 2. >50-Video Batch Queue Sheet via "안 본 화 큐" + queue-scoped persistence
            page.get_by_test_id("quick-action-unwatched-queue").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            page.get_by_test_id("queue-batch-card-1").wait_for(state="visible")
            page.get_by_test_id("queue-batch-card-2").wait_for(state="visible")

            batch1_href = page.get_by_test_id("batch-launch-link-1").get_attribute("href")
            assert_valid_youtube_url(batch1_href, "batch-1-watch-videos")
            assert "watch_videos?video_ids=" in (batch1_href or "")

            page.get_by_test_id("batch-check-btn-1").click()
            assert page.get_by_test_id("batch-check-btn-1").get_attribute("aria-pressed") == "true"
            page.get_by_test_id("copy-video-ids-btn").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "batch-queue-modal")
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")

            # Re-open "안 본 화 큐" -> batch 1 must remain checked (persisted by queue signature)
            page.get_by_test_id("quick-action-unwatched-queue").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            assert page.get_by_test_id("batch-check-btn-1").get_attribute("aria-pressed") == "true"
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")

            # 3. YouTube Guide & OS URL Mode Switch: android_intent MUST keep /watch_videos as https
            page.get_by_test_id("open-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            page.get_by_test_id("url-mode-intent-btn").click()
            assert page.get_by_test_id("open-youtube-guide-btn").inner_text().strip() == "Intent"
            page.get_by_test_id("close-youtube-guide-btn").click()

            page.get_by_test_id("quick-action-unwatched-queue").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            intent_batch_href = page.get_by_test_id("batch-launch-link-1").get_attribute("href") or ""
            assert intent_batch_href.startswith("https://www.youtube.com/watch_videos?video_ids="), (
                f"/watch_videos must stay HTTPS in android_intent mode, got {intent_batch_href}"
            )
            page.get_by_test_id("close-youtube-guide-btn").click()

            page.get_by_test_id("open-youtube-guide-btn").click()
            page.get_by_test_id("url-mode-https-btn").click()
            page.get_by_test_id("close-youtube-guide-btn").click()

            # 4. Explore Tab: Specials filter/sort/search/collage -> Ontology Directory -> Episodes segmented_only check
            page.get_by_test_id("nav-tab-explore").click()
            page.get_by_test_id("explore-tab-view").wait_for(state="visible")
            page.get_by_test_id("explore-specials-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-specials")
            assert_visible_thumbnails_healthy(page, "explore-specials", scope_selector="[data-testid='explore-specials-list']")

            # Test Specials "연작 특집" filter reduces count
            specials_header_all = page.get_by_test_id("explore-specials-list").inner_text()
            m_all = re.search(r"특집\s*(\d+)건", specials_header_all)
            assert m_all, "Expected Specials count label"
            all_specials_count = int(m_all.group(1))

            series_filter_btn = page.get_by_test_id("special-scope-multi")
            series_filter_btn.click()
            specials_header_series = page.get_by_test_id("explore-specials-list").inner_text()
            m_series = re.search(r"특집\s*(\d+)건", specials_header_series)
            assert m_series and int(m_series.group(1)) < all_specials_count, (
                "Expected 연작 특집 filter to narrow specials list"
            )
            assert_no_horizontal_overflow(page, "explore-specials-series")

            # Expand first multi-part special card -> verify SpecialArcVisualizer
            first_special_card = page.locator("[data-testid^='special-card-']").first
            first_sp_testid = first_special_card.get_attribute("data-testid") or ""
            first_sp_id = first_sp_testid.replace("special-card-", "")
            first_special_card.get_by_role("button", name="회차").click()
            page.get_by_test_id(f"special-arc-viz-{first_sp_id}").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-special-arc-viz")
            first_special_card.get_by_role("button", name="회차").click()

            page.get_by_test_id("special-scope-all").click()

            # Verify ArchiveStructureViz (616 breakdown + 2005-2018 yearly matrix)
            page.get_by_test_id("explore-mode-structure").click()
            page.get_by_test_id("archive-structure-viz").wait_for(state="visible")
            page.get_by_test_id("yearly-matrix-section").wait_for(state="visible")
            page.get_by_test_id("year-matrix-row-2005").wait_for(state="visible")
            page.get_by_test_id("year-matrix-row-2018").scroll_into_view_if_needed()
            page.get_by_test_id("year-matrix-row-2018").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-structure-viz")

            # Filter by clicking year 2011 -> lands cleanly in specials filtered to 2011
            page.get_by_test_id("year-matrix-filter-2011").scroll_into_view_if_needed()
            page.get_by_test_id("year-matrix-filter-2011").click()
            page.get_by_test_id("explore-specials-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-year-2011-filtered")
            page.get_by_test_id("reset-filters-btn").click()

            # Verify "원본 완편만" on Episodes includes BOTH full_available + segmented_only
            page.get_by_test_id("explore-mode-episodes").click()
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")
            assert_visible_thumbnails_healthy(page, "explore-episodes", scope_selector="[data-testid='explore-episodes-list']")

            page.get_by_test_id("toggle-only-full").click()
            assert page.get_by_test_id("toggle-only-full").get_attribute("aria-pressed") == "true"
            ep_list_text = page.get_by_test_id("explore-episodes-list").inner_text()
            m_full = re.search(r"에피소드\s*(\d+)화", ep_list_text)
            assert m_full, "Expected episode count in explore-episodes-list"
            filtered_full_count = int(m_full.group(1))
            assert filtered_full_count == expected_full + expected_segmented, (
                f"원본 완편만 must equal full_available ({expected_full}) + segmented_only ({expected_segmented}), got {filtered_full_count}"
            )

            # Open filtered queue sheet -> verify Queue B batch 1 is NOT checked (queue-scoped!)
            page.get_by_test_id("explore-open-filtered-queue-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            assert page.get_by_test_id("batch-check-btn-1").get_attribute("aria-pressed") == "false", (
                "Batch 1 check leaked from unwatched queue into filtered explore queue!"
            )
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")

            # Reset and go through Ontology Graph + Directory -> Tag Jump -> Bookmark
            page.get_by_test_id("reset-filters-btn").click()
            page.get_by_test_id("explore-mode-ontology").click()
            page.get_by_test_id("ontology-graph-view").wait_for(state="visible")
            page.get_by_test_id("ontology-graph-svg").wait_for(state="visible")
            page.get_by_test_id("explore-ontology-directory").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-ontology")

            # Cluster switch on OntologyGraphView + node cap <= 22 + node tap inspector
            page.get_by_test_id("graph-cluster-btn-talk").click()
            talk_node_count = page.locator("[data-graph-node='true']").count()
            assert 1 <= talk_node_count <= 22, f"Expected <= 22 SVG nodes in talk cluster, got {talk_node_count}"
            page.get_by_test_id("graph-cluster-btn-chase").click()
            page.locator("[data-graph-node='true'][data-testid^='graph-node-sp-']").first.click()
            page.get_by_test_id("graph-node-inspector").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-ontology-inspector")
            assert_visible_thumbnails_healthy(page, "ontology-inspector", scope_selector="[data-testid='graph-node-inspector']", require_min_imgs=0)
            assert_compact_thumb_and_text_healthy(
                page,
                "ontology-inspector-thumb",
                "[data-testid='graph-node-inspector'] .w-24",
            )

            page.get_by_test_id("ontology-dir-tag-format-chase").click()
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "explore-episodes-filtered")

            page.get_by_test_id("toggle-only-full").click()
            assert page.get_by_test_id("toggle-only-full").get_attribute("aria-pressed") == "true"

            first_card = page.locator("[data-testid^='episode-card-']").first
            first_card.wait_for(state="visible")
            first_testid = first_card.get_attribute("data-testid") or ""
            ep_id = first_testid.replace("episode-card-", "")
            assert ep_id, "Expected episode_id on first card"

            page.get_by_test_id(f"bookmark-btn-{ep_id}").click()
            assert page.get_by_test_id(f"bookmark-btn-{ep_id}").get_attribute("aria-pressed") == "true"

            page.get_by_test_id("toggle-only-bookmarked").click()
            page.get_by_test_id(f"episode-card-{ep_id}").wait_for(state="visible")

            # 5. Open DetailDrawer -> check thumbnails + parts -> rollup to '시청 완료'
            page.get_by_test_id(f"detail-btn-{ep_id}").click()
            page.get_by_test_id("detail-drawer").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "detail-drawer")
            assert_visible_thumbnails_healthy(page, "detail-drawer", scope_selector="[data-testid='detail-drawer']")
            assert_compact_thumb_and_text_healthy(
                page,
                "detail-part-thumbs",
                "[data-testid^='detail-part-thumb-']",
            )

            yt_launch = page.get_by_test_id("detail-youtube-launch-link")
            if yt_launch.count() > 0:
                assert_valid_youtube_url(yt_launch.get_attribute("href"), "detail-youtube-launch")

            part_checkboxes = page.locator("[data-testid^='part-checkbox-']")
            part_count = part_checkboxes.count()
            assert part_count >= 1, f"Expected at least 1 playable part for {ep_id}"
            assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "안 본 화"

            for idx in range(part_count):
                part_checkboxes.nth(idx).click()
                if part_count > 1 and idx == 0:
                    assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "시청 중"
                    # Temporarily check Home Continue Watching compact thumbnail layout while ep_id is in_progress
                    page.get_by_test_id("close-detail-drawer-btn").click()
                    page.get_by_test_id("nav-tab-home").click()
                    page.get_by_test_id(f"continue-item-{ep_id}").wait_for(state="visible")
                    assert_compact_thumb_and_text_healthy(
                        page,
                        "home-continue-watching-thumb",
                        f"[data-testid='continue-item-{ep_id}'] .w-20",
                    )
                    page.get_by_test_id("nav-tab-explore").click()
                    page.get_by_test_id(f"detail-btn-{ep_id}").click()
                    page.get_by_test_id("detail-drawer").wait_for(state="visible")

            assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "시청 완료"

            drawer_tag = page.locator("[data-testid^='detail-ontology-tag-']").first
            drawer_tag.click()
            page.get_by_test_id("detail-drawer").wait_for(state="hidden")
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")

            # 6. Return to Home and verify Bookmark 1-Tap Queue
            page.get_by_test_id("nav-tab-home").click()
            page.get_by_test_id("favorites-quick-card").wait_for(state="visible")
            fav_link = page.get_by_test_id("home-play-bookmarks-link")
            assert fav_link.count() > 0, "Expected 1-tap bookmark queue link on Home"
            assert_valid_youtube_url(fav_link.get_attribute("href"), "home-bookmarks-queue")

            # 7. Taste Tab: Complete 5-Step Flow & Verify Ranked Recommendations + Thumbnails
            page.get_by_test_id("nav-tab-taste").click()
            page.get_by_test_id("taste-picker-view").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "taste-step-1")

            for _ in range(4):
                page.locator("[data-testid^='taste-option-']").first.click()
            page.get_by_test_id("taste-submit-btn").wait_for(state="visible")
            page.get_by_test_id("taste-submit-btn").click()

            page.get_by_test_id("taste-results-view").wait_for(state="visible")
            page.get_by_test_id("taste-rec-card-1").wait_for(state="visible")
            assert "왜 오늘 이 화인가" in page.get_by_test_id("taste-rec-card-1").inner_text()
            assert_no_horizontal_overflow(page, "taste-results")
            assert_visible_thumbnails_healthy(page, "taste-results", scope_selector="[data-testid='taste-results-view']")

            taste_queue_link = page.get_by_test_id("taste-queue-launch-link")
            if taste_queue_link.count() > 0:
                assert_valid_youtube_url(
                    taste_queue_link.get_attribute("href"), "taste-queue-launch"
                )

            # 8. Progress Tab: Completion Count, Bookmarks, Thumbnails, Reload Persistence, Reset Modal
            page.get_by_test_id("nav-tab-progress").click()
            page.get_by_test_id("progress-tab-view").wait_for(state="visible")
            overall_text = page.get_by_test_id("progress-overall-count").inner_text()
            assert "완료 1 / 616화" in overall_text, f"Unexpected progress text: {overall_text}"
            page.get_by_test_id(f"progress-bookmark-item-{ep_id}").wait_for(state="visible")
            page.get_by_test_id(f"progress-bookmark-item-{ep_id}").scroll_into_view_if_needed()
            assert_no_horizontal_overflow(page, "progress-tab")
            assert_visible_thumbnails_healthy(page, "progress-tab", scope_selector="[data-testid='progress-tab-view']")

            # Reload page and verify localStorage persistence of watched/bookmarked state
            page.reload(wait_until="networkidle")
            page.get_by_test_id("nav-tab-progress").click()
            page.get_by_test_id("progress-tab-view").wait_for(state="visible")
            assert "완료 1 / 616화" in page.get_by_test_id("progress-overall-count").inner_text()
            page.get_by_test_id(f"progress-bookmark-item-{ep_id}").wait_for(state="visible")

            page.get_by_test_id("open-reset-modal-btn").click()
            page.get_by_test_id("reset-confirm-modal").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "reset-confirm-modal")
            page.get_by_test_id("reset-cancel-btn").click()
            page.get_by_test_id("reset-confirm-modal").wait_for(state="hidden")

            # 9. Small Mobile Viewport (320x568) Clipping & Thumbnail Regression Check
            page.set_viewport_size({"width": 320, "height": 568})
            page.get_by_test_id("nav-tab-home").click()
            page.get_by_test_id("today-mudo-card").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-home")
            assert_visible_thumbnails_healthy(page, "320x568-home", scope_selector="[data-testid='today-mudo-card']")

            page.get_by_test_id("nav-tab-explore").click()
            page.get_by_test_id("explore-specials-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-explore-specials")
            assert_visible_thumbnails_healthy(page, "320x568-explore-specials", scope_selector="[data-testid='explore-specials-list']")

            page.get_by_test_id("explore-mode-episodes").click()
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-explore-episodes")
            assert_visible_thumbnails_healthy(page, "320x568-explore-episodes", scope_selector="[data-testid='explore-episodes-list']")

            page.get_by_test_id("explore-mode-structure").click()
            page.get_by_test_id("archive-structure-viz").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-explore-structure")
            assert_no_legend_truncation(page, "320x568-explore-structure")

            page.get_by_test_id("explore-mode-ontology").click()
            page.get_by_test_id("ontology-graph-view").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-explore-ontology")

            page.get_by_test_id("nav-tab-taste").click()
            page.get_by_test_id("taste-picker-view").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-taste-step1")
            for _ in range(4):
                page.locator("[data-testid^='taste-option-']").first.click()
            page.get_by_test_id("taste-submit-btn").click()
            page.get_by_test_id("taste-results-view").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "320x568-taste-results")
            assert_visible_thumbnails_healthy(page, "320x568-taste-results", scope_selector="[data-testid='taste-results-view']")

            page.get_by_test_id("nav-tab-progress").click()
            page.get_by_test_id("progress-tab-view").wait_for(state="visible")
            page.get_by_test_id(f"progress-bookmark-item-{ep_id}").scroll_into_view_if_needed()
            assert_no_horizontal_overflow(page, "320x568-progress")
            assert_visible_thumbnails_healthy(page, "320x568-progress", scope_selector="[data-testid='progress-tab-view']")

            assert not page_errors, f"Uncaught page errors: {page_errors}"
            assert not console_errors, f"Console errors: {console_errors}"

            print("MOBILE E2E PASSED: 390x844 & 320x568 all 4 tabs, thumbnails, segmented_only filter, queue-scoped batches, PWA PNG icons, 0 overflow/clipping.")
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_e2e()
