"""Playwright mobile (390x844, 320x568) & desktop (1440x900) E2E verification for MUDOFLIX web app."""

from __future__ import annotations

import functools
import http.server
import json
import os
import re
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import Browser, Page, Playwright, sync_playwright

ROOT_DIR = Path(__file__).resolve().parents[2]
WEB_DIR = ROOT_DIR / "web"
DATA_DIR = ROOT_DIR / "data"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
ICO_MAGIC = b"\x00\x00\x01\x00"
DEFAULT_SCREENSHOT_DIR = Path(
    r"C:\Users\lch68\.gemini\antigravity\scratch\teamwork_tmp\20f10a4d-843b-4b7f-b3fa-0f0bafe84f58\screenshots"
)


def get_screenshot_dir() -> Path:
    raw = os.environ.get("MUDO_SCREENSHOT_DIR", "").strip()
    target = Path(raw) if raw else DEFAULT_SCREENSHOT_DIR
    target.mkdir(parents=True, exist_ok=True)
    return target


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


def assert_brand_and_pwa_assets_valid() -> None:
    public_dir = WEB_DIR / "public"
    dist_dir = WEB_DIR / "dist"

    # Zero legacy .svg files anywhere in public or dist
    for base in (public_dir, dist_dir):
        svgs = [str(p) for p in base.rglob("*.svg")]
        assert not svgs, f"Legacy SVG files must not exist in {base}: {svgs}"

    required_pngs = [
        "og-image.png",
        "brand/mudo-logo.png",
        "icons/favicon-16x16.png",
        "icons/favicon-32x32.png",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "icons/apple-touch-icon-180.png",
    ]
    for rel in required_pngs:
        for base in (public_dir, dist_dir):
            p = base / rel
            assert p.exists(), f"Missing PNG asset: {p}"
            raw = p.read_bytes()
            assert len(raw) > 100 and raw.startswith(PNG_MAGIC), (
                f"Invalid PNG header/size for {p}"
            )

    for base in (public_dir, dist_dir):
        ico_path = base / "favicon.ico"
        assert ico_path.exists(), f"Missing favicon.ico: {ico_path}"
        ico_raw = ico_path.read_bytes()
        assert len(ico_raw) > 100 and ico_raw.startswith(ICO_MAGIC), (
            f"Invalid ICO header/size for {ico_path}"
        )

    manifest_path = dist_dir / "manifest.webmanifest"
    assert manifest_path.exists(), f"Missing {manifest_path}"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    assert manifest.get("background_color") == "#141414", (
        f"Unexpected manifest background_color: {manifest.get('background_color')}"
    )
    assert manifest.get("theme_color") == "#141414", (
        f"Unexpected manifest theme_color: {manifest.get('theme_color')}"
    )
    icons = [ic for ic in manifest.get("icons", []) if ic.get("type") == "image/png"]
    assert any(ic.get("sizes") == "192x192" and ic.get("purpose") == "any" for ic in icons), (
        f"manifest missing 192x192 any icon: {icons}"
    )
    assert any(ic.get("sizes") == "192x192" and ic.get("purpose") == "maskable" for ic in icons), (
        f"manifest missing 192x192 maskable icon: {icons}"
    )
    assert any(ic.get("sizes") == "512x512" and ic.get("purpose") == "any" for ic in icons), (
        f"manifest missing 512x512 any icon: {icons}"
    )
    assert any(ic.get("sizes") == "512x512" and ic.get("purpose") == "maskable" for ic in icons), (
        f"manifest missing 512x512 maskable icon: {icons}"
    )

    index_html = (dist_dir / "index.html").read_text(encoding="utf-8")
    for needle in (
        '<meta name="theme-color" content="#141414"',
        "./favicon.ico?v=20261226",
        "./icons/favicon-16x16.png?v=20261226",
        "./icons/favicon-32x32.png?v=20261226",
        "./icons/apple-touch-icon-180.png?v=20261226",
        "https://pollmap.github.io/mudo-archive/og-image.png?v=20261226",
        'name="twitter:card"',
    ):
        assert needle in index_html, f"dist/index.html missing expected metadata: {needle}"


def assert_http_assets_ok(base_url: str) -> None:
    paths = [
        "",
        "favicon.ico?v=20261226",
        "og-image.png?v=20261226",
        "brand/mudo-logo.png",
        "icons/favicon-16x16.png?v=20261226",
        "icons/favicon-32x32.png?v=20261226",
        "icons/icon-192.png?v=20261226",
        "icons/icon-512.png?v=20261226",
        "icons/apple-touch-icon-180.png?v=20261226",
        "manifest.webmanifest",
        "data/episodes.json",
    ]
    for rel in paths:
        url = f"{base_url}{rel}"
        with urllib.request.urlopen(url, timeout=5.0) as resp:
            assert resp.status == 200, f"Expected HTTP 200 for {url}, got {resp.status}"
            body = resp.read()
            assert len(body) > 50, f"Empty HTTP response for {url}"


def assert_no_horizontal_overflow(page: Page, context_label: str) -> None:
    metrics = page.evaluate(
        """() => {
            const vw = document.documentElement.clientWidth;
            const clipped = [];
            const railOverflow = [];

            for (const rail of document.querySelectorAll('[data-scroll-rail="true"]')) {
                const rr = rail.getBoundingClientRect();
                if (rr.width === 0 || rr.height === 0) continue;
                const style = window.getComputedStyle(rail);
                if (style.visibility === 'hidden' || style.display === 'none') continue;
                if (rr.right > vw + 0.5 || rr.left < -0.5) {
                    railOverflow.push({
                        left: Math.round(rr.left),
                        right: Math.round(rr.right),
                        vw,
                    });
                }
            }

            for (const el of document.querySelectorAll('button, a')) {
                if (el.closest('[data-scroll-rail="true"]')) continue;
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
                railOverflow,
                clipped,
            };
        }"""
    )
    assert metrics["scrollWidth"] <= metrics["clientWidth"], (
        f"[{context_label}] Horizontal overflow detected: "
        f"scrollWidth={metrics['scrollWidth']} > clientWidth={metrics['clientWidth']}"
    )
    assert not metrics["railOverflow"], (
        f"[{context_label}] Scroll-rail container itself exceeded viewport: {metrics['railOverflow']}"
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
    - Verify .aspect-video containers and non-rail imgs keep valid geometry without clipping.
    - Exclude horizontal-overflow checks for cards intentionally placed inside [data-scroll-rail="true"].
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
                        if (!box.closest('[data-scroll-rail="true"]') && (r.right > vw + 1 || r.left < -1)) {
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
                        const insideRail = Boolean(img.closest('[data-scroll-rail="true"]'));
                        const parentStyle = img.parentElement ? window.getComputedStyle(img.parentElement) : null;
                        const clippedByParent = parentStyle && (parentStyle.overflow === 'hidden' || parentStyle.overflowX === 'hidden' || parentStyle.overflow === 'clip');
                        const boundRect = clippedByParent ? img.parentElement.getBoundingClientRect() : r;
                        if (!insideRail && (boundRect.right > vw + 1 || boundRect.left < -1)) {
                            badGeometry.push({ kind: 'img', src: img.src, left: boundRect.left, right: boundRect.right, vw });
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


def start_subpath_server(dist_dir: Path) -> tuple[socketserver.ThreadingTCPServer, int]:
    """Serve web/dist under /mudo-archive/ to simulate GitHub Pages subpath deployment."""

    class SubpathHandler(http.server.SimpleHTTPRequestHandler):
        def translate_path(self, path: str) -> str:
            clean = path.split("?", 1)[0].split("#", 1)[0]
            if clean == "/mudo-archive":
                clean = "/"
            elif clean.startswith("/mudo-archive/"):
                clean = "/" + clean[len("/mudo-archive/") :]
            else:
                return str(dist_dir / "__nonexistent_outside_subpath__")
            return super().translate_path(clean)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            return

    handler = functools.partial(SubpathHandler, directory=str(dist_dir))
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    port = int(httpd.server_address[1])
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def attach_error_listeners(page: Page, page_errors: list[str], console_errors: list[str]) -> None:
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.on(
        "console",
        lambda msg: console_errors.append(msg.text)
        if msg.type == "error" and "i.ytimg.com" not in msg.text
        else None,
    )


def save_screenshot(page: Page, screenshot_dir: Path, filename: str, *, full_page: bool = False) -> Path:
    dest = screenshot_dir / filename
    page.screenshot(path=str(dest), full_page=full_page)
    return dest


def run_e2e() -> None:
    dist_dir = WEB_DIR / "dist"
    if not dist_dir.exists():
        raise RuntimeError(f"Production build not found at {dist_dir}. Run 'npm run build' first.")

    assert_brand_and_pwa_assets_valid()
    screenshot_dir = get_screenshot_dir()
    saved_screenshots: list[Path] = []

    coverage_report = json.loads((DATA_DIR / "coverage_report.json").read_text(encoding="utf-8"))
    expected_full = int(coverage_report["status_counts"]["full_available"])
    expected_segmented = int(coverage_report["status_counts"]["segmented_only"])
    episodes_data = json.loads((DATA_DIR / "episodes.json").read_text(encoding="utf-8"))
    specials_data = json.loads((DATA_DIR / "specials.json").read_text(encoding="utf-8"))
    ep_by_global = {int(e["global_number"]): e for e in episodes_data}
    sp_by_id = {s["special_id"]: s for s in specials_data}
    era4_sample_ep_id = next(
        e["episode_id"]
        for e in episodes_data
        if e["era_id"] == "era-4-golden-6" and e["air_date"].startswith("2011-")
    )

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
    subpath_httpd, subpath_port = start_subpath_server(dist_dir)
    subpath_url = f"http://127.0.0.1:{subpath_port}/mudo-archive/"

    try:
        wait_for_server(base_url, timeout_sec=30.0)
        assert_http_assets_ok(base_url)
        assert_http_assets_ok(subpath_url)

        with sync_playwright() as pw:
            browser = launch_chromium_browser(pw)

            # =====================================================================
            # A. MOBILE VIEWPORT (390x844)
            # =====================================================================
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                is_mobile=True,
                has_touch=True,
                device_scale_factor=2,
            )
            page = context.new_page()
            page_errors: list[str] = []
            console_errors: list[str] = []
            attach_error_listeners(page, page_errors, console_errors)

            # 1. Load Home Tab & verify OTT Hero Billboard + Horizontal Rails + Part 1 cold-start
            page.goto(base_url, wait_until="networkidle")
            page.get_by_test_id("home-tab-view").wait_for(state="visible", timeout=15000)
            page.get_by_test_id("today-mudo-card").wait_for(state="visible", timeout=10000)
            page.get_by_test_id("home-rail-chase").wait_for(state="visible", timeout=10000)
            assert_no_horizontal_overflow(page, "mobile-home-initial")
            assert_visible_thumbnails_healthy(page, "mobile-home-today-card", scope_selector="[data-testid='today-mudo-card']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_home.png"))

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

            # Open Detail modal from Home Hero & capture mobile_detail.png
            page.get_by_test_id("today-mudo-detail-btn").click()
            page.get_by_test_id("detail-drawer").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-home-detail-drawer")
            assert_visible_thumbnails_healthy(page, "mobile-home-detail-drawer", scope_selector="[data-testid='detail-drawer']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_detail.png"))
            page.get_by_test_id("close-detail-drawer-btn").click()
            page.get_by_test_id("detail-drawer").wait_for(state="hidden")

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
            assert_no_horizontal_overflow(page, "mobile-batch-queue-modal")
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")

            # Re-open "안 본 화 큐" -> batch 1 must remain checked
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

            # 4. Explore Tab: Specials -> Structure (1기 전원) -> Episodes -> X-Axis Ontology
            page.get_by_test_id("nav-tab-explore").click()
            page.get_by_test_id("explore-tab-view").wait_for(state="visible")
            page.get_by_test_id("explore-specials-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-specials")
            assert_visible_thumbnails_healthy(page, "mobile-explore-specials", scope_selector="[data-testid='explore-specials-list']")

            specials_header_all = page.get_by_test_id("explore-specials-list").inner_text()
            m_all = re.search(r"특집\s*(\d+)건", specials_header_all)
            assert m_all, "Expected Specials count label"
            all_specials_count = int(m_all.group(1))

            page.get_by_test_id("special-scope-multi").click()
            specials_header_series = page.get_by_test_id("explore-specials-list").inner_text()
            m_series = re.search(r"특집\s*(\d+)건", specials_header_series)
            assert m_series and int(m_series.group(1)) < all_specials_count
            assert_no_horizontal_overflow(page, "mobile-explore-specials-series")

            first_special_card = page.locator("[data-testid^='special-card-']").first
            first_sp_id = (first_special_card.get_attribute("data-testid") or "").replace("special-card-", "")
            first_special_card.get_by_role("button", name="회차").click()
            page.get_by_test_id(f"special-arc-viz-{first_sp_id}").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-special-arc-viz")
            first_special_card.get_by_role("button", name="회차").click()
            page.get_by_test_id("special-scope-all").click()

            # ArchiveStructureViz: Era 1 full cast + 14 years
            page.get_by_test_id("explore-mode-structure").click()
            page.get_by_test_id("archive-structure-viz").wait_for(state="visible")
            era1_cast_text = page.get_by_test_id("structure-era-cast-era-1-reckless").inner_text()
            for m in ("표영호", "이켠", "유재석", "박명수", "정형돈", "노홍철"):
                assert m in era1_cast_text, f"Missing {m} in Era 1 cast: {era1_cast_text}"
            page.get_by_test_id("year-matrix-row-2005").wait_for(state="visible")
            page.get_by_test_id("year-matrix-row-2018").scroll_into_view_if_needed()
            page.get_by_test_id("year-matrix-row-2018").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-structure-viz")

            page.get_by_test_id("year-matrix-filter-2011").scroll_into_view_if_needed()
            page.get_by_test_id("year-matrix-filter-2011").click()
            page.get_by_test_id("explore-specials-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-year-2011")
            page.get_by_test_id("reset-filters-btn").click()

            # Episodes segmented_only + queue isolation
            page.get_by_test_id("explore-mode-episodes").click()
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")
            assert_visible_thumbnails_healthy(page, "mobile-explore-episodes", scope_selector="[data-testid='explore-episodes-list']")

            page.get_by_test_id("toggle-only-full").click()
            assert page.get_by_test_id("toggle-only-full").get_attribute("aria-pressed") == "true"
            ep_list_text = page.get_by_test_id("explore-episodes-list").inner_text()
            m_full = re.search(r"에피소드\s*(\d+)화", ep_list_text)
            assert m_full and int(m_full.group(1)) == expected_full + expected_segmented

            page.get_by_test_id("explore-open-filtered-queue-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            assert page.get_by_test_id("batch-check-btn-1").get_attribute("aria-pressed") == "false"
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")
            page.get_by_test_id("reset-filters-btn").click()

            # X-Axis Ontology Timeline + Graph + Directory
            page.get_by_test_id("nav-tab-ontology").click()
            page.get_by_test_id("xaxis-archive-timeline").wait_for(state="visible")
            page.get_by_test_id("xaxis-archive-timeline").scroll_into_view_if_needed()
            page.get_by_test_id("ontology-graph-view").wait_for(state="visible")
            page.get_by_test_id("ontology-graph-svg").wait_for(state="visible")
            page.get_by_test_id("explore-ontology-directory").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-ontology")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_ontology_xaxis.png"))

            # X-Axis Timeline interactions: Era zoom + cast filter + barcode tap + reset
            page.get_by_test_id("xaxis-zoom-era-1-reckless").click()
            assert page.get_by_test_id("xaxis-zoom-era-1-reckless").get_attribute("aria-pressed") == "true"
            page.get_by_test_id("xaxis-member-chip-pyo_youngho").click()
            assert "표영호" in page.get_by_test_id("xaxis-special-preview-cast").inner_text()
            page.get_by_test_id("xaxis-reset-filters-btn").click()
            assert page.get_by_test_id("xaxis-zoom-all").get_attribute("aria-pressed") == "true"

            barcode_first = page.locator("[data-testid^='xaxis-barcode-ep-']").first
            barcode_first.evaluate("el => el.scrollIntoView({block: 'center'})")
            barcode_first.click()
            page.get_by_test_id("xaxis-episode-preview").wait_for(state="visible")

            # Graph cluster switch + node tap inspector
            page.get_by_test_id("graph-cluster-btn-talk").click()
            talk_node_count = page.locator("[data-graph-node='true']").count()
            assert 1 <= talk_node_count <= 22
            page.get_by_test_id("graph-cluster-btn-chase").click()
            page.locator("[data-graph-node='true'][data-testid^='graph-node-sp-']").first.click()
            page.get_by_test_id("graph-node-inspector").wait_for(state="visible")
            page.get_by_test_id("graph-node-inspector").scroll_into_view_if_needed()
            assert_no_horizontal_overflow(page, "mobile-explore-ontology-inspector")
            assert_visible_thumbnails_healthy(
                page,
                "mobile-ontology-inspector",
                scope_selector="[data-testid='graph-node-inspector']",
                require_min_imgs=1,
            )

            page.get_by_test_id("ontology-dir-tag-format-chase").click()
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-explore-episodes-filtered")

            page.get_by_test_id("toggle-only-full").click()
            first_card = page.locator("[data-testid^='episode-card-']").first
            first_card.wait_for(state="visible")
            ep_id = (first_card.get_attribute("data-testid") or "").replace("episode-card-", "")
            assert ep_id
            page.get_by_test_id(f"bookmark-btn-{ep_id}").click()
            assert page.get_by_test_id(f"bookmark-btn-{ep_id}").get_attribute("aria-pressed") == "true"

            page.get_by_test_id("toggle-only-bookmarked").click()
            page.get_by_test_id(f"episode-card-{ep_id}").wait_for(state="visible")

            # 5. DetailDrawer part rollup -> Home Continue Watching compact thumb -> 완료
            page.get_by_test_id(f"detail-btn-{ep_id}").click()
            page.get_by_test_id("detail-drawer").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-detail-drawer")
            assert_visible_thumbnails_healthy(page, "mobile-detail-drawer", scope_selector="[data-testid='detail-drawer']")
            assert_compact_thumb_and_text_healthy(page, "mobile-detail-part-thumbs", "[data-testid^='detail-part-thumb-']")

            yt_launch = page.get_by_test_id("detail-youtube-launch-link")
            if yt_launch.count() > 0:
                assert_valid_youtube_url(yt_launch.get_attribute("href"), "detail-youtube-launch")

            part_checkboxes = page.locator("[data-testid^='part-checkbox-']")
            part_count = part_checkboxes.count()
            assert part_count >= 1
            assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "안 본 화"

            for idx in range(part_count):
                part_checkboxes.nth(idx).click()
                if part_count > 1 and idx == 0:
                    assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "시청 중"
                    page.get_by_test_id("close-detail-drawer-btn").click()
                    page.get_by_test_id("nav-tab-home").click()
                    page.get_by_test_id(f"continue-item-{ep_id}").wait_for(state="visible")
                    assert_compact_thumb_and_text_healthy(
                        page,
                        "mobile-home-continue-watching-thumb",
                        f"[data-testid='continue-item-{ep_id}'] .w-20",
                    )
                    page.get_by_test_id("nav-tab-explore").click()
                    page.get_by_test_id(f"detail-btn-{ep_id}").click()
                    page.get_by_test_id("detail-drawer").wait_for(state="visible")

            assert page.get_by_test_id("detail-watch-status").inner_text().strip() == "시청 완료"
            page.locator("[data-testid^='detail-ontology-tag-']").first.click()
            page.get_by_test_id("detail-drawer").wait_for(state="hidden")
            page.get_by_test_id("explore-episodes-list").wait_for(state="visible")

            # 6. Home Bookmark 1-Tap Queue
            page.get_by_test_id("nav-tab-home").click()
            page.get_by_test_id("favorites-quick-card").wait_for(state="visible")
            fav_link = page.get_by_test_id("home-play-bookmarks-link")
            assert fav_link.count() > 0
            assert_valid_youtube_url(fav_link.get_attribute("href"), "home-bookmarks-queue")

            # 7. Taste Tab: 5-step flow
            page.get_by_test_id("nav-tab-taste").click()
            page.get_by_test_id("taste-picker-view").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-taste-step-1")
            for _ in range(4):
                page.locator("[data-testid^='taste-option-']").first.click()
            page.get_by_test_id("taste-submit-btn").click()
            page.get_by_test_id("taste-results-view").wait_for(state="visible")
            page.get_by_test_id("taste-rec-card-1").wait_for(state="visible")
            assert "왜 오늘 이 화인가" in page.get_by_test_id("taste-rec-card-1").inner_text()
            assert_no_horizontal_overflow(page, "mobile-taste-results")
            assert_visible_thumbnails_healthy(page, "mobile-taste-results", scope_selector="[data-testid='taste-results-view']")

            # 8. Progress Tab + reload persistence + reset modal
            page.get_by_test_id("nav-tab-progress").click()
            page.get_by_test_id("progress-tab-view").wait_for(state="visible")
            assert "완료 1 / 616화" in page.get_by_test_id("progress-overall-count").inner_text()
            page.get_by_test_id(f"progress-bookmark-item-{ep_id}").scroll_into_view_if_needed()
            assert_no_horizontal_overflow(page, "mobile-progress-tab")
            assert_visible_thumbnails_healthy(page, "mobile-progress-tab", scope_selector="[data-testid='progress-tab-view']")

            page.reload(wait_until="networkidle")
            page.get_by_test_id("nav-tab-progress").click()
            assert "완료 1 / 616화" in page.get_by_test_id("progress-overall-count").inner_text()
            page.get_by_test_id("open-reset-modal-btn").click()
            page.get_by_test_id("reset-confirm-modal").wait_for(state="visible")
            assert_no_horizontal_overflow(page, "mobile-reset-confirm-modal")
            page.get_by_test_id("reset-cancel-btn").click()
            page.get_by_test_id("reset-confirm-modal").wait_for(state="hidden")

            # =====================================================================
            # B. SMALL MOBILE VIEWPORT (320x568)
            # =====================================================================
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

            page.get_by_test_id("nav-tab-ontology").click()
            page.get_by_test_id("xaxis-archive-timeline").wait_for(state="visible")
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

            context.close()

            # =====================================================================
            # C. DESKTOP VIEWPORT (1440x900)
            # =====================================================================
            desk_ctx = browser.new_context(
                viewport={"width": 1440, "height": 900},
                is_mobile=False,
                has_touch=False,
                device_scale_factor=1,
            )
            desk_page = desk_ctx.new_page()
            attach_error_listeners(desk_page, page_errors, console_errors)

            desk_page.goto(base_url, wait_until="networkidle")
            desk_page.get_by_test_id("home-tab-view").wait_for(state="visible", timeout=15000)
            desk_page.get_by_test_id("today-mudo-card").wait_for(state="visible")
            desk_page.get_by_test_id("home-rail-chase").wait_for(state="visible")
            assert_no_horizontal_overflow(desk_page, "desktop-home")
            assert_visible_thumbnails_healthy(desk_page, "desktop-home-today", scope_selector="[data-testid='today-mudo-card']")
            saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_home.png"))

            # Desktop Nav -> X축 맵 (XAxisArchiveTimeline + OntologyGraphView)
            desk_page.locator("header nav").get_by_role("button", name="X축 맵").click()
            desk_page.get_by_test_id("xaxis-archive-timeline").wait_for(state="visible")
            desk_page.get_by_test_id("ontology-graph-view").wait_for(state="visible")
            assert_no_horizontal_overflow(desk_page, "desktop-ontology-xaxis")

            desk_page.get_by_test_id("xaxis-zoom-era-4-golden-6").click()
            desk_page.get_by_test_id("xaxis-member-chip-yoo_jaeseok").click()
            era4_barcode_ep = desk_page.get_by_test_id(f"xaxis-barcode-ep-{era4_sample_ep_id}")
            era4_barcode_ep.evaluate("el => el.scrollIntoView({block: 'center'})")
            era4_barcode_ep.click()
            desk_page.get_by_test_id("xaxis-episode-preview").wait_for(state="visible")
            desk_page.get_by_test_id("xaxis-archive-timeline").evaluate("el => el.scrollIntoView({block: 'start'})")
            saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_ontology_xaxis.png"))

            # Switch to 연대·구조 -> verify Era 1 full cast (6 members incl. 표영호, 이켠)
            desk_page.get_by_test_id("explore-mode-structure").click()
            desk_page.get_by_test_id("archive-structure-viz").wait_for(state="visible")
            desk_era1_text = desk_page.get_by_test_id("structure-era-cast-era-1-reckless").inner_text()
            for m in ("표영호", "이켠", "유재석", "박명수", "정형돈", "노홍철"):
                assert m in desk_era1_text, f"Desktop Era 1 missing {m}: {desk_era1_text}"
            assert_no_horizontal_overflow(desk_page, "desktop-era-structure")
            desk_page.get_by_test_id("structure-era-bar-era-1-reckless").scroll_into_view_if_needed()
            saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_era_structure.png"))

            # Desktop Nav -> 취향 추천 & 내 기록
            desk_page.locator("header nav").get_by_role("button", name="취향 추천").click()
            desk_page.get_by_test_id("taste-picker-view").wait_for(state="visible")
            assert_no_horizontal_overflow(desk_page, "desktop-taste")

            desk_page.locator("header nav").get_by_role("button", name="내 기록").click()
            desk_page.get_by_test_id("progress-tab-view").wait_for(state="visible")
            assert_no_horizontal_overflow(desk_page, "desktop-progress")

            desk_ctx.close()

            # =====================================================================
            # D. GITHUB PAGES SUBPATH (/mudo-archive/) SMOKE VERIFICATION
            # =====================================================================
            sub_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            sub_page = sub_ctx.new_page()
            attach_error_listeners(sub_page, page_errors, console_errors)
            failed_responses: list[str] = []
            sub_page.on(
                "response",
                lambda res: failed_responses.append(f"{res.status} {res.url}")
                if res.status >= 400 and "127.0.0.1" in res.url
                else None,
            )
            sub_page.goto(subpath_url, wait_until="networkidle")
            sub_page.get_by_test_id("today-mudo-card").wait_for(state="visible", timeout=15000)
            assert_no_horizontal_overflow(sub_page, "subpath-mudo-archive")
            assert_visible_thumbnails_healthy(sub_page, "subpath-mudo-archive", scope_selector="[data-testid='today-mudo-card']")
            assert not failed_responses, f"Subpath /mudo-archive/ HTTP errors: {failed_responses}"
            sub_ctx.close()

            assert not page_errors, f"Uncaught page errors: {page_errors}"
            assert not console_errors, f"Console errors: {console_errors}"

            print("MUDOFLIX E2E PASSED: 390x844, 320x568, 1440x900 + /mudo-archive/ subpath, 0 errors, 0 overflow.")
            for shot in saved_screenshots:
                print(f"SCREENSHOT_SAVED: {shot}")
            browser.close()
    finally:
        subpath_httpd.shutdown()
        subpath_httpd.server_close()
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


if __name__ == "__main__":
    run_e2e()
