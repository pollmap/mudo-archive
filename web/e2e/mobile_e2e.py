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
import tempfile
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
DEFAULT_SCREENSHOT_DIR = Path(tempfile.gettempdir()) / "mudo-e2e-shots"

FORBIDDEN_TERMS = (
    "온톨로지",
    "X축",
    "내 기록",
    "봤어요",
    "시청 완료",
    "찜한 화",
    "안 본 화",
    "취향 추천",
    "1 / 5단계",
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


def assert_css_and_brand_contracts() -> None:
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
    manifest_raw = manifest_path.read_text(encoding="utf-8")
    for term in FORBIDDEN_TERMS:
        assert term not in manifest_raw, f"Forbidden term '{term}' found in manifest.webmanifest"
    manifest = json.loads(manifest_raw)
    assert manifest.get("background_color") == "#141414"
    assert manifest.get("theme_color") == "#141414"
    icons = [ic for ic in manifest.get("icons", []) if ic.get("type") == "image/png"]
    assert any(ic.get("sizes") == "192x192" and ic.get("purpose") == "any" for ic in icons)
    assert any(ic.get("sizes") == "192x192" and ic.get("purpose") == "maskable" for ic in icons)
    assert any(ic.get("sizes") == "512x512" and ic.get("purpose") == "any" for ic in icons)
    assert any(ic.get("sizes") == "512x512" and ic.get("purpose") == "maskable" for ic in icons)

    index_html = (dist_dir / "index.html").read_text(encoding="utf-8")
    for term in FORBIDDEN_TERMS:
        assert term not in index_html, f"Forbidden term '{term}' found in dist/index.html"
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

    index_css = (WEB_DIR / "src" / "index.css").read_text(encoding="utf-8")
    for token in (
        "#141414",
        "#181818",
        "#E50914",
        "nf-hero-enter",
        "nf-modal-in",
        "prefers-reduced-motion",
        "@media (hover: hover)",
    ):
        assert token in index_css, f"web/src/index.css missing required Netflix token/rule: {token}"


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


def assert_no_forbidden_terms(page: Page, context_label: str) -> None:
    body_text = page.evaluate("() => document.body.innerText || ''")
    for term in FORBIDDEN_TERMS:
        assert term not in body_text, f"[{context_label}] Forbidden legacy term '{term}' found in DOM text"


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
                let scrollAncestor = el.parentElement;
                let insideContainedHScroll = false;
                while (scrollAncestor && scrollAncestor !== document.body && scrollAncestor !== document.documentElement) {
                    const pStyle = window.getComputedStyle(scrollAncestor);
                    if (pStyle.overflowX === 'auto' || pStyle.overflowX === 'scroll') {
                        const sr = scrollAncestor.getBoundingClientRect();
                        if (sr.right <= vw + 0.5 && sr.left >= -0.5) {
                            insideContainedHScroll = true;
                        }
                        break;
                    }
                    scrollAncestor = scrollAncestor.parentElement;
                }
                if (insideContainedHScroll) continue;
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
    deadline = time.monotonic() + 6.0
    last_state: dict = {}
    while time.monotonic() < deadline:
        last_state = page.evaluate(
            """(scopeSel) => {
                const root = scopeSel ? document.querySelector(scopeSel) : document;
                if (!root) return { foundRoot: false, total: 0, loading: 0, loaded: 0, placeholders: 0, broken: [], stubThumbnails: [], badGeometry: [] };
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


def assert_compact_thumb_healthy(page: Page, context_label: str, thumb_selector: str) -> None:
    metrics = page.evaluate(
        """(selector) => {
            const thumbs = Array.from(document.querySelectorAll(selector));
            const violations = [];
            for (const thumb of thumbs) {
                const r = thumb.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                if (r.width > 112.5) {
                    violations.push({ kind: 'thumb_too_wide', width: r.width });
                }
            }
            return { count: thumbs.length, violations };
        }""",
        thumb_selector,
    )
    if metrics["count"] > 0:
        assert not metrics["violations"], (
            f"[{context_label}] Compact thumb width violation on {thumb_selector}: {metrics['violations']}"
        )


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


def assert_detail_modal_quality(page: Page, context_label: str) -> None:
    metrics = page.evaluate(
        """() => {
            const modal = document.querySelector('[data-testid="detail-modal"]');
            if (!modal) return { found: false };
            const h2 = modal.querySelector('h2');
            const h2Text = (h2?.innerText || '').trim();
            const redBadges = Array.from(modal.querySelectorAll('span'))
                .filter((el) => (el.className || '').includes('bg-[#E50914]'))
                .map((el) => (el.innerText || '').trim());
            const duplicateBadge = h2Text ? redBadges.includes(h2Text) : false;

            const parsePeople = (sel) => {
                const el = modal.querySelector(sel);
                if (!el) return [];
                const p = el.querySelector('p');
                return (p?.innerText || '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
            };
            const cast = parsePeople('[data-testid="detail-cast-members"]');
            const guests = parsePeople('[data-testid="detail-guest-members"]');
            const castSet = new Set(cast);
            const overlappingPeople = guests.filter((g) => castSet.has(g));

            const arcStills = Array.from(modal.querySelectorAll('[data-testid^="detail-arc-still-"]'));
            const badArcStills = arcStills
                .filter((el) => {
                    const tid = el.getAttribute('data-testid') || '';
                    return tid.startsWith('detail-part-thumb-') || Boolean(el.querySelector('[data-testid^="detail-part-thumb-"]'));
                })
                .map((el) => el.getAttribute('data-testid'));

            return {
                found: true,
                duplicateBadge,
                h2Text,
                redBadges,
                overlappingPeople,
                badArcStills,
            };
        }"""
    )
    assert metrics.get("found"), f"[{context_label}] DetailModal not found"
    assert not metrics.get("duplicateBadge"), (
        f"[{context_label}] Duplicate special badge matching h2 '{metrics.get('h2Text')}': {metrics.get('redBadges')}"
    )
    assert not metrics.get("overlappingPeople"), (
        f"[{context_label}] Regular cast duplicated in guests: {metrics.get('overlappingPeople')}"
    )
    assert not metrics.get("badArcStills"), (
        f"[{context_label}] Arc still reused detail-part-thumb-*: {metrics.get('badArcStills')}"
    )


def assert_no_svg_text_overflow(page: Page, scope_selector: str, context_label: str) -> None:
    issues = page.evaluate(
        """(scopeSel) => {
            const root = document.querySelector(scopeSel);
            if (!root) return [{ kind: 'missing_scope', scopeSel }];
            const vw = document.documentElement.clientWidth;
            const problems = [];
            for (const svg of root.querySelectorAll('svg')) {
                const sr = svg.getBoundingClientRect();
                if (sr.width === 0 || sr.height === 0) continue;
                if (sr.left < -1 || sr.right > vw + 1) {
                    problems.push({
                        kind: 'svg_viewport_overflow',
                        left: Math.round(sr.left),
                        right: Math.round(sr.right),
                        vw,
                    });
                }
                for (const txt of svg.querySelectorAll('text')) {
                    const tr = txt.getBoundingClientRect();
                    if (tr.width === 0 || tr.height === 0) continue;
                    const style = window.getComputedStyle(txt);
                    if (style.display === 'none' || style.visibility === 'hidden') continue;
                    if (tr.left < sr.left - 6 || tr.right > sr.right + 6 || tr.left < -1 || tr.right > vw + 1) {
                        problems.push({
                            kind: 'svg_text_overflow',
                            text: (txt.textContent || '').trim(),
                            txtLeft: Math.round(tr.left),
                            txtRight: Math.round(tr.right),
                            svgLeft: Math.round(sr.left),
                            svgRight: Math.round(sr.right),
                            vw,
                        });
                    }
                }
            }
            return problems;
        }""",
        scope_selector,
    )
    assert not issues, f"[{context_label}] SVG bounding/text overflow detected: {issues}"


def assert_no_lineage_node_overlaps(page: Page, context_label: str) -> None:
    overlaps = page.evaluate(
        """() => {
            const found = [];
            const tracks = document.querySelectorAll('[data-testid^="atlas-lineage-track-"]');
            for (const track of tracks) {
                const trackId = track.getAttribute('data-testid') || '';
                const nodes = Array.from(track.querySelectorAll('[data-testid^="atlas-lineage-node-"]'));
                const rects = nodes
                    .map((node) => ({
                        id: node.getAttribute('data-testid') || '',
                        r: node.getBoundingClientRect(),
                    }))
                    .filter((item) => item.r.width > 0 && item.r.height > 0);
                for (let i = 0; i < rects.length; i += 1) {
                    for (let j = i + 1; j < rects.length; j += 1) {
                        const a = rects[i];
                        const b = rects[j];
                        const overlapX = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
                        const overlapY = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
                        if (overlapX > 0.5 && overlapY > 0.5) {
                            found.push({
                                trackId,
                                a: a.id,
                                b: b.id,
                                overlapX: Math.round(overlapX * 10) / 10,
                                overlapY: Math.round(overlapY * 10) / 10,
                            });
                        }
                    }
                }
            }
            return found;
        }"""
    )
    assert not overlaps, (
        f"[{context_label}] Lineage node bounding-box overlaps detected: {overlaps}"
    )


def scroll_center_and_click(locator) -> None:
    locator.evaluate("node => node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })")
    locator.click()


def verify_archive_atlas(
    page: Page,
    context_label: str,
    screenshot_dir: Path,
    prefix: str,
    saved_screenshots: list[Path],
) -> None:
    atlas = page.get_by_test_id("archive-atlas-section")
    atlas.scroll_into_view_if_needed()
    atlas.wait_for(state="visible", timeout=10000)
    page.wait_for_timeout(120)

    assert_no_forbidden_terms(page, context_label)
    assert_no_horizontal_overflow(page, context_label)

    # Confirm GeoFilmingAtlas is completely removed & 01-04 chapters are active
    assert page.locator("#atlas-sec-geo").count() == 0, f"[{context_label}] #atlas-sec-geo must be removed"
    assert page.get_by_test_id("atlas-geo-map").count() == 0, f"[{context_label}] atlas-geo-map must be removed"
    atlas_nav_buttons = atlas.get_by_role("navigation", name="아틀라스 장 이동").get_by_role("button")
    assert atlas_nav_buttons.count() == 4, f"[{context_label}] Expected 4 atlas chapters, got {atlas_nav_buttons.count()}"
    atlas_txt = atlas.inner_text()
    assert "촬영지 지도" not in atlas_txt, f"[{context_label}] Legacy '촬영지 지도' text found"

    # Viz 1 (01): TemporalStreamMatrix (Interactive genre legend + coverage toggle + 616 matrix cells + stepper)
    streamgraph = page.get_by_test_id("atlas-streamgraph")
    streamgraph.evaluate("node => node.scrollIntoView({ block: 'center', behavior: 'instant' })")
    page.wait_for_timeout(100)
    assert "01 · TEMPORAL STREAM" in streamgraph.inner_text()

    chase_legend = streamgraph.get_by_role("button", name="추격전", exact=True)
    scroll_center_and_click(chase_legend)
    assert chase_legend.get_attribute("aria-pressed") == "true"
    scroll_center_and_click(streamgraph.get_by_role("button", name="전체 해제", exact=True))
    assert chase_legend.get_attribute("aria-pressed") == "false"

    coverage_btn = streamgraph.get_by_role("button", name="방영·완편 추이")
    genre_btn = streamgraph.get_by_role("button", name="장르 흐름")
    scroll_center_and_click(coverage_btn)
    assert coverage_btn.get_attribute("aria-pressed") == "true"
    scroll_center_and_click(streamgraph.get_by_role("button", name=re.compile(r"2012년 방영 28화")))
    page.wait_for_timeout(80)
    stream_txt = streamgraph.inner_text()
    assert "2012년" in stream_txt and "총 28화" in stream_txt, (
        f"[{context_label}] Expected streamgraph readout to update to 2012 (28화), got: {stream_txt}"
    )
    scroll_center_and_click(genre_btn)
    assert genre_btn.get_attribute("aria-pressed") == "true"
    assert_no_svg_text_overflow(page, "[data-testid='atlas-streamgraph']", f"{context_label}-stream")

    assert page.locator("[data-testid^='atlas-cell-']").count() == 616
    assert page.locator("[data-testid^='atlas-year-header-']").count() == 14

    inspector = page.get_by_test_id("atlas-episode-inspector")
    inspector.wait_for(state="visible")

    target_cell = page.get_by_test_id("atlas-cell-ic-s03-e300")
    scroll_center_and_click(target_cell)
    page.wait_for_timeout(80)
    inspector_txt = inspector.inner_text()
    assert "통산 353화" in inspector_txt and "300회 특집" in inspector_txt, (
        f"[{context_label}] Expected inspector to update to 통산 353화 (300회 특집), got: {inspector_txt}"
    )

    scroll_center_and_click(inspector.get_by_role("button", name=re.compile(r"다음 화")))
    page.wait_for_timeout(60)
    assert "통산 354화" in inspector.inner_text()
    scroll_center_and_click(inspector.get_by_role("button", name=re.compile(r"이전 화")))
    page.wait_for_timeout(60)
    assert "통산 353화" in inspector.inner_text()

    status_btn = page.get_by_test_id("atlas-matrix-mode-status")
    format_btn = page.get_by_test_id("atlas-matrix-mode-format")
    scroll_center_and_click(status_btn)
    assert status_btn.get_attribute("aria-pressed") == "true"
    assert "미업로드" in page.get_by_test_id("atlas-broadcast-matrix").inner_text()
    scroll_center_and_click(format_btn)
    assert format_btn.get_attribute("aria-pressed") == "true"

    page.locator("#atlas-sec-stream").evaluate("node => node.scrollIntoView({ block: 'start', behavior: 'instant' })")
    page.wait_for_timeout(120)
    saved_screenshots.append(save_screenshot(page, screenshot_dir, f"{prefix}_atlas_stream.png"))

    # Viz 2 (02): DnaRadarViz (Era + Specials toggle, delta vs archive average, series pill selection)
    radar = page.get_by_test_id("atlas-dna-radar")
    radar.evaluate("node => node.scrollIntoView({ block: 'center', behavior: 'instant' })")
    page.wait_for_timeout(80)
    radar_init_txt = radar.inner_text()
    assert "02 · CONTENT DNA RADAR" in radar_init_txt
    assert "전체 평균 대비" in radar_init_txt
    eras_btn = radar.get_by_test_id("atlas-radar-mode-eras")
    specials_btn = radar.get_by_test_id("atlas-radar-mode-specials")
    assert eras_btn.get_attribute("aria-pressed") == "true"
    assert_no_svg_text_overflow(page, "[data-testid='atlas-dna-radar']", f"{context_label}-radar-eras")

    scroll_center_and_click(specials_btn)
    assert specials_btn.get_attribute("aria-pressed") == "true"
    scroll_center_and_click(radar.get_by_role("button", name=re.compile(r"토요일! 토요일은 가수다")))
    page.wait_for_timeout(80)
    assert "토요일! 토요일은 가수다" in radar.inner_text()
    assert "1화부터 바로 재생" in radar.inner_text()
    assert_no_svg_text_overflow(page, "[data-testid='atlas-dna-radar']", f"{context_label}-radar-specials")
    page.locator("#atlas-sec-radar").evaluate("node => node.scrollIntoView({ block: 'start', behavior: 'instant' })")
    page.wait_for_timeout(120)
    assert_visible_thumbnails_healthy(page, f"{context_label}-radar", scope_selector="[data-testid='atlas-dna-radar']")
    saved_screenshots.append(save_screenshot(page, screenshot_dir, f"{prefix}_atlas_radar.png"))
    scroll_center_and_click(eras_btn)

    # Viz 3 (03): MultidimExplorerViz (axis switch + bubble click + zero X축)
    explorer = page.get_by_test_id("atlas-4d-explorer")
    explorer.evaluate("node => node.scrollIntoView({ block: 'center', behavior: 'instant' })")
    page.wait_for_timeout(100)
    explorer_txt = explorer.inner_text()
    assert "03 · ARCHIVE DISTRIBUTION" in explorer_txt
    assert "가로축:" in explorer_txt and "세로축:" in explorer_txt
    assert "X축" not in explorer_txt

    scroll_center_and_click(explorer.get_by_role("button", name="특집 화수"))
    page.wait_for_timeout(80)
    assert "특집 화수(제곱근 척도)" in explorer.inner_text()
    scroll_center_and_click(explorer.get_by_role("button", name="실제 분량(분)"))
    page.wait_for_timeout(80)
    scroll_center_and_click(explorer.get_by_role("button", name="가요제", exact=True))
    page.wait_for_timeout(60)
    scroll_center_and_click(explorer.get_by_test_id("atlas-4d-bubble-sp-totoga-1"))
    page.wait_for_timeout(80)
    assert "토요일! 토요일은 가수다" in explorer.inner_text()
    scroll_center_and_click(explorer.get_by_role("button", name="전체", exact=True))
    page.wait_for_timeout(60)
    scroll_center_and_click(explorer.get_by_test_id("atlas-4d-bubble-sp-wrestling-wm7"))
    page.wait_for_timeout(80)
    assert "WM7 프로레슬링 특집" in explorer.inner_text()
    assert_no_svg_text_overflow(page, "[data-testid='atlas-4d-explorer']", f"{context_label}-4d")
    page.locator("#atlas-sec-explorer").evaluate("node => node.scrollIntoView({ block: 'start', behavior: 'instant' })")
    page.wait_for_timeout(120)
    saved_screenshots.append(save_screenshot(page, screenshot_dir, f"{prefix}_atlas_4d.png"))

    # Viz 4 (04): LineageContactAtlas (lineage node click + sibling callout + 35mm contact sheet)
    lineage_tracks = page.get_by_test_id("atlas-lineage-tracks")
    assert "04 · SIGNATURE LINEAGES" in lineage_tracks.inner_text()
    lineage_node = page.get_by_test_id("atlas-lineage-node-sp-totoga-1")
    scroll_center_and_click(lineage_node)
    page.wait_for_timeout(80)
    lineage_detail_txt = page.get_by_test_id("atlas-lineage-detail").inner_text()
    assert "토요일" in lineage_detail_txt, (
        f"[{context_label}] Expected lineage detail to update on click, got: {lineage_detail_txt}"
    )
    if prefix == "desktop":
        callout = page.get_by_test_id("atlas-lineage-callout-sp-totoga-1")
        callout.wait_for(state="visible")
        assert "토요일" in callout.inner_text()

    contact_sheet = page.get_by_test_id("atlas-contact-sheet")
    era4_btn = contact_sheet.get_by_role("button", name="4기 황금기")
    scroll_center_and_click(era4_btn)
    page.wait_for_timeout(100)
    assert era4_btn.get_attribute("aria-pressed") == "true"
    assert contact_sheet.locator("article").count() >= 4
    assert "#01" in contact_sheet.inner_text(), f"[{context_label}] Expected 35mm frame #01 marker in contact sheet"
    assert_visible_thumbnails_healthy(page, f"{context_label}-contact-sheet", scope_selector="[data-testid='atlas-contact-sheet']")
    scroll_center_and_click(contact_sheet.get_by_role("button", name="전체"))
    page.wait_for_timeout(80)

    assert_no_forbidden_terms(page, f"{context_label}-after-interaction")
    assert_no_horizontal_overflow(page, f"{context_label}-after-interaction")
    assert_no_lineage_node_overlaps(page, f"{context_label}-lineage")
    page.locator("#atlas-sec-lineage").evaluate(
        "node => node.scrollIntoView({ block: 'start', behavior: 'instant' })"
    )
    page.wait_for_timeout(120)
    saved_screenshots.append(save_screenshot(page, screenshot_dir, f"{prefix}_atlas_lineage.png"))


def run_e2e() -> None:
    dist_dir = WEB_DIR / "dist"
    if not dist_dir.exists():
        raise RuntimeError(f"Production build not found at {dist_dir}. Run 'npm run build' first.")

    assert_css_and_brand_contracts()
    screenshot_dir = get_screenshot_dir()
    saved_screenshots: list[Path] = []

    episodes_data = json.loads((DATA_DIR / "episodes.json").read_text(encoding="utf-8"))
    specials_data = json.loads((DATA_DIR / "specials.json").read_text(encoding="utf-8"))
    ep_by_global = {int(e["global_number"]): e for e in episodes_data}
    sp_by_title = {s["title_ko"]: s for s in specials_data}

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
            page_errors: list[str] = []
            console_errors: list[str] = []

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
            attach_error_listeners(page, page_errors, console_errors)

            # 1. Home Hero Billboard + TOP 10 + ContentRails
            page.goto(base_url, wait_until="networkidle")
            page.get_by_test_id("hero-billboard").wait_for(state="visible", timeout=15000)
            page.get_by_test_id("top10-rail").wait_for(state="visible", timeout=10000)
            assert page.locator("[data-testid^='top10-item-']").count() == 10
            page.get_by_test_id("rail-chase").wait_for(state="visible", timeout=10000)
            page.get_by_test_id("rail-meal").wait_for(state="visible", timeout=10000)

            assert_no_forbidden_terms(page, "mobile-home")
            assert_no_horizontal_overflow(page, "mobile-home")
            assert page.locator(".mudo-logo-sticker").count() == 0, "[mobile-home] Legacy .mudo-logo-sticker halo found"
            assert page.locator("[data-testid='top10-rail'] .grid-cols-2").count() == 0, "[mobile-home] Portrait split collage found in Top10Rail"
            assert_visible_thumbnails_healthy(page, "mobile-home-hero", scope_selector="[data-testid='hero-billboard']")
            assert_visible_thumbnails_healthy(page, "mobile-home-top10", scope_selector="[data-testid='top10-rail']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_home.png"))

            # Scroll down to ArchiveAtlasSection on mobile and test interactive inspection across all 4 modules
            verify_archive_atlas(page, "mobile-atlas", screenshot_dir, "mobile", saved_screenshots)
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)

            # Header scroll state transition
            assert page.get_by_test_id("netflix-header").get_attribute("data-scrolled") == "false"
            page.evaluate("window.scrollTo(0, 120)")
            page.wait_for_timeout(150)
            assert page.get_by_test_id("netflix-header").get_attribute("data-scrolled") == "true"
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(150)

            # 2. Hero Shuffle 6 clicks: diverse titles, Part 1 cold-start, valid YouTube URL
            hero_sequence_1: list[str] = []
            for step in range(6):
                title = page.get_by_test_id("hero-title").inner_text().strip()
                hero_sequence_1.append(title)
                launch_el = page.get_by_test_id("hero-launch-link")
                if launch_el.evaluate("el => el.tagName === 'A'"):
                    assert_valid_youtube_url(launch_el.get_attribute("href"), f"hero-launch-{step}")

                # Verify Part 1 resolution via DetailModal on step 0 and step 1
                if step < 2:
                    page.get_by_test_id("hero-detail-btn").click()
                    page.get_by_test_id("detail-modal").wait_for(state="visible")
                    modal_txt = page.get_by_test_id("detail-modal").inner_text()
                    m_g = re.search(r"통산\s*(\d+)화", modal_txt)
                    assert m_g, f"Missing 통산 N화 in DetailModal: {modal_txt[:200]}"
                    gnum = int(m_g.group(1))
                    ep = ep_by_global[gnum]
                    assert ep["youtube"]["availability_status"] in ("full_available", "segmented_only")
                    hero_sp = sp_by_title.get(title)
                    if hero_sp and hero_sp["episode_count"] >= 2:
                        expected_entry = hero_sp.get("entry_episode_id") or hero_sp["episode_ids"][0]
                        assert ep["episode_id"] == expected_entry, (
                            f"Hero multi-part special '{title}' opened at {ep['episode_id']} instead of Part 1 {expected_entry}"
                        )
                    if step == 0:
                        assert_no_forbidden_terms(page, "mobile-detail-modal")
                        assert_no_horizontal_overflow(page, "mobile-detail-modal")
                        assert_detail_modal_quality(page, "mobile-detail-modal")
                        assert_visible_thumbnails_healthy(page, "mobile-detail-modal", scope_selector="[data-testid='detail-modal']")
                        assert_compact_thumb_healthy(page, "mobile-detail-parts", "[data-testid^='detail-part-thumb-']")
                        saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_detail.png"))
                    # Close via Escape key
                    page.keyboard.press("Escape")
                    page.get_by_test_id("detail-modal").wait_for(state="hidden")

                page.get_by_test_id("hero-shuffle-btn").click()
                page.wait_for_timeout(60)

            assert len(set(hero_sequence_1)) >= 5, (
                f"Hero shuffle must produce diverse titles without repeats, got {hero_sequence_1}"
            )

            # Verify reload does NOT lock onto a date-fixed seed sequence
            page.reload(wait_until="networkidle")
            page.get_by_test_id("hero-billboard").wait_for(state="visible", timeout=15000)
            hero_sequence_2: list[str] = []
            for _ in range(5):
                hero_sequence_2.append(page.get_by_test_id("hero-title").inner_text().strip())
                page.get_by_test_id("hero-shuffle-btn").click()
                page.wait_for_timeout(60)
            assert hero_sequence_1[:5] != hero_sequence_2, (
                f"Hero sequence repeated identically across reload (date-locked seed?): {hero_sequence_2}"
            )

            # 3. DetailModal Tag Filter Navigation (format tag -> specials grid)
            page.get_by_test_id("hero-detail-btn").click()
            page.get_by_test_id("detail-modal").wait_for(state="visible")
            page.locator("[data-testid^='detail-tag-format-']").first.click()
            page.get_by_test_id("detail-modal").wait_for(state="hidden")
            page.get_by_test_id("browse-grid-view").wait_for(state="visible")
            page.get_by_test_id("browse-specials-list").wait_for(state="visible")
            page.get_by_test_id("reset-filters-btn").click()

            # 4. BrowseGridView (Differentiated Specials vs Episodes) + Search Expand + Screenshots
            assert page.get_by_test_id("special-scope-multi").get_attribute("aria-pressed") == "true"
            assert page.get_by_test_id("browse-timeline-strip").count() == 0, (
                "[mobile-browse-specials] browse-timeline-strip must be exclusive to episodes tab"
            )
            page.get_by_test_id("special-lineage-chase").click()
            page.wait_for_timeout(80)
            specials_txt = page.get_by_test_id("browse-specials-list").inner_text()
            assert "1화부터 정주행" in specials_txt, "[mobile-browse-specials] Expected '1화부터 정주행' CTA"
            assert "1화" in specials_txt and "2화" in specials_txt, "[mobile-browse-specials] Expected arc step chips"
            page.get_by_test_id("special-lineage-all").click()
            page.wait_for_timeout(80)
            page.get_by_test_id("toggle-only-full").click()
            assert_no_forbidden_terms(page, "mobile-browse-specials")
            assert_no_horizontal_overflow(page, "mobile-browse-specials")
            assert_visible_thumbnails_healthy(page, "mobile-browse-specials", scope_selector="[data-testid='browse-specials-list']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_browse_specials.png"))

            page.get_by_test_id("reset-filters-btn").click()
            assert page.get_by_test_id("special-scope-multi").get_attribute("aria-pressed") == "true"

            page.get_by_test_id("mobile-nav-tab-episodes").click()
            page.get_by_test_id("browse-episodes-list").wait_for(state="visible")
            page.get_by_test_id("browse-timeline-strip").wait_for(state="visible")
            page.get_by_test_id("episode-era-pill-era-4-golden-6").click()
            page.wait_for_timeout(80)
            page.get_by_test_id("episode-era-pill-all").click()
            page.wait_for_timeout(80)
            page.get_by_test_id("browse-year-bar-2012").click()
            page.wait_for_timeout(80)
            assert page.get_by_test_id("browse-timeline-clear").is_visible()
            page.get_by_test_id("browse-timeline-clear").click()
            page.wait_for_timeout(80)
            assert page.locator("[data-testid^='episode-cast-']").count() >= 1
            assert page.locator("[data-testid^='episode-play-']").count() >= 1
            assert_no_forbidden_terms(page, "mobile-browse-episodes")
            assert_no_horizontal_overflow(page, "mobile-browse-episodes")
            assert_visible_thumbnails_healthy(page, "mobile-browse-episodes", scope_selector="[data-testid='browse-episodes-list']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_browse_episodes.png"))

            # Expand header search & real-time filter
            page.get_by_test_id("mobile-nav-tab-home").click()
            page.get_by_test_id("hero-billboard").wait_for(state="visible")
            page.get_by_test_id("header-search-toggle").click()
            page.get_by_test_id("header-search-input").fill("무한상사")
            page.get_by_test_id("browse-specials-list").wait_for(state="visible")
            assert "무한상사" in page.get_by_test_id("browse-specials-list").inner_text()
            page.get_by_test_id("header-search-clear").click()
            page.get_by_test_id("browse-specials-list").wait_for(state="visible")
            # Second click closes the expanded mobile search overlay
            page.get_by_test_id("header-search-clear").click()

            # 5. InstantRandomView (1-Click Mood Chips & Non-repeating ShuffleBag)
            page.get_by_test_id("mobile-nav-tab-random").click()
            page.get_by_test_id("instant-random-view").wait_for(state="visible")
            assert page.locator("[data-testid^='mood-preset-']").count() == 8
            assert_no_forbidden_terms(page, "mobile-random")
            assert_no_horizontal_overflow(page, "mobile-random")
            assert_visible_thumbnails_healthy(page, "mobile-random", scope_selector="[data-testid='instant-random-view']")

            def read_random_titles() -> list[str]:
                return [
                    page.get_by_test_id(f"random-rec-card-{i}").locator("h2").inner_text().strip()
                    for i in range(1, 7)
                ]

            batch_1 = read_random_titles()
            assert len(set(batch_1)) == 6
            page.get_by_test_id("reshuffle-mood-btn").click()
            page.wait_for_timeout(120)
            batch_2 = read_random_titles()
            assert len(set(batch_2)) == 6
            assert set(batch_1).isdisjoint(set(batch_2)), (
                f"ShuffleBag reshuffle repeated items from previous batch: {batch_1} vs {batch_2}"
            )

            page.get_by_test_id("mood-preset-meal_companion").click()
            page.wait_for_timeout(150)
            assert_no_horizontal_overflow(page, "mobile-random-meal")
            assert_visible_thumbnails_healthy(page, "mobile-random-meal", scope_selector="[data-testid='instant-random-view']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_random.png"))

            # 6. YouTubeGuideModal (Intent mode toggle)
            page.get_by_test_id("open-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="visible")
            assert_no_forbidden_terms(page, "mobile-youtube-guide")
            assert_no_horizontal_overflow(page, "mobile-youtube-guide")
            page.get_by_test_id("url-mode-intent-btn").click()
            assert page.get_by_test_id("open-youtube-guide-btn").inner_text().strip() == "Intent"
            page.get_by_test_id("url-mode-https-btn").click()
            assert page.get_by_test_id("open-youtube-guide-btn").inner_text().strip() == "HTTPS"
            page.get_by_test_id("close-youtube-guide-btn").click()
            page.get_by_test_id("youtube-guide-modal").wait_for(state="hidden")

            # =====================================================================
            # B. SMALL MOBILE VIEWPORT (320x568)
            # =====================================================================
            page.set_viewport_size({"width": 320, "height": 568})
            page.get_by_test_id("mobile-nav-tab-home").click()
            page.get_by_test_id("hero-billboard").wait_for(state="visible")
            page.wait_for_timeout(150)
            assert_no_forbidden_terms(page, "320x568-home")
            assert_no_horizontal_overflow(page, "320x568-home")
            assert_visible_thumbnails_healthy(page, "320x568-home", scope_selector="[data-testid='hero-billboard']")
            saved_screenshots.append(save_screenshot(page, screenshot_dir, "mobile_320.png"))

            page.get_by_test_id("archive-atlas-section").scroll_into_view_if_needed()
            page.wait_for_timeout(100)
            assert_no_horizontal_overflow(page, "320x568-atlas")
            page.evaluate("window.scrollTo(0, 0)")

            for tab_id, view_id in (
                ("mobile-nav-tab-specials", "browse-specials-list"),
                ("mobile-nav-tab-episodes", "browse-episodes-list"),
                ("mobile-nav-tab-random", "instant-random-view"),
            ):
                page.get_by_test_id(tab_id).click()
                page.get_by_test_id(view_id).wait_for(state="visible")
                if tab_id == "mobile-nav-tab-specials":
                    assert page.get_by_test_id("browse-timeline-strip").count() == 0
                elif tab_id == "mobile-nav-tab-episodes":
                    page.get_by_test_id("browse-timeline-strip").wait_for(state="visible")
                assert_no_horizontal_overflow(page, f"320x568-{tab_id}")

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
            desk_page.get_by_test_id("hero-billboard").wait_for(state="visible", timeout=15000)
            desk_page.get_by_test_id("top10-rail").wait_for(state="visible", timeout=10000)
            desk_page.get_by_test_id("rail-chase").wait_for(state="visible", timeout=10000)
            assert_no_forbidden_terms(desk_page, "desktop-home")
            assert_no_horizontal_overflow(desk_page, "desktop-home")
            assert desk_page.locator(".mudo-logo-sticker").count() == 0, "[desktop-home] Legacy .mudo-logo-sticker halo found"
            assert desk_page.locator("[data-testid='top10-rail'] .grid-cols-2").count() == 0, "[desktop-home] Portrait split collage found in Top10Rail"
            assert_visible_thumbnails_healthy(desk_page, "desktop-home", scope_selector="[data-testid='hero-billboard']")
            assert_visible_thumbnails_healthy(desk_page, "desktop-top10", scope_selector="[data-testid='top10-rail']")
            saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_home.png"))

            # Desktop ArchiveAtlasSection verification + screenshots across all 4 modules
            verify_archive_atlas(desk_page, "desktop-atlas", screenshot_dir, "desktop", saved_screenshots)

            # Verify zero lineage node overlaps across sm/tablet/compact desktop widths (640x800, 768x900, 1024x768)
            for width, height in ((640, 800), (768, 900), (1024, 768)):
                desk_page.set_viewport_size({"width": width, "height": height})
                desk_page.wait_for_timeout(100)
                assert_no_horizontal_overflow(desk_page, f"atlas-{width}x{height}")
                assert_no_lineage_node_overlaps(desk_page, f"atlas-{width}x{height}")

            desk_page.set_viewport_size({"width": 1440, "height": 900})
            desk_page.evaluate("window.scrollTo(0, 0)")
            desk_page.wait_for_timeout(150)

            # Desktop scroll state transition
            assert desk_page.get_by_test_id("netflix-header").get_attribute("data-scrolled") == "false"
            desk_page.evaluate("window.scrollTo(0, 140)")
            desk_page.wait_for_timeout(150)
            assert desk_page.get_by_test_id("netflix-header").get_attribute("data-scrolled") == "true"
            desk_page.evaluate("window.scrollTo(0, 0)")
            desk_page.wait_for_timeout(150)

            # Desktop DetailModal screenshot + Escape close
            desk_page.get_by_test_id("hero-detail-btn").click()
            desk_page.get_by_test_id("detail-modal").wait_for(state="visible")
            assert_no_forbidden_terms(desk_page, "desktop-detail-modal")
            assert_no_horizontal_overflow(desk_page, "desktop-detail-modal")
            assert_detail_modal_quality(desk_page, "desktop-detail-modal")
            assert_visible_thumbnails_healthy(desk_page, "desktop-detail-modal", scope_selector="[data-testid='detail-modal']")
            assert_compact_thumb_healthy(desk_page, "desktop-detail-parts", "[data-testid^='detail-part-thumb-']")
            saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_detail.png"))
            desk_page.keyboard.press("Escape")
            desk_page.get_by_test_id("detail-modal").wait_for(state="hidden")

            # Desktop Nav tabs (verify clear differentiation between Specials & Episodes)
            for nav_id, view_id in (
                ("nav-tab-specials", "browse-specials-list"),
                ("nav-tab-episodes", "browse-episodes-list"),
                ("nav-tab-random", "instant-random-view"),
            ):
                desk_page.get_by_test_id(nav_id).click()
                desk_page.get_by_test_id(view_id).wait_for(state="visible")
                if nav_id == "nav-tab-specials":
                    assert desk_page.get_by_test_id("special-scope-multi").get_attribute("aria-pressed") == "true"
                    assert desk_page.get_by_test_id("browse-timeline-strip").count() == 0
                    assert "1화부터 정주행" in desk_page.get_by_test_id("browse-specials-list").inner_text()
                    saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_browse_specials.png"))
                elif nav_id == "nav-tab-episodes":
                    desk_page.get_by_test_id("browse-timeline-strip").wait_for(state="visible")
                    assert desk_page.get_by_test_id("episode-era-pill-all").is_visible()
                    assert_visible_thumbnails_healthy(desk_page, "desktop-browse-episodes", scope_selector="[data-testid='browse-episodes-list']")
                    saved_screenshots.append(save_screenshot(desk_page, screenshot_dir, "desktop_browse_episodes.png"))
                assert_no_forbidden_terms(desk_page, f"desktop-{nav_id}")
                assert_no_horizontal_overflow(desk_page, f"desktop-{nav_id}")

            desk_ctx.close()

            # =====================================================================
            # D. GITHUB PAGES SUBPATH (/mudo-archive/) VERIFICATION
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
            sub_page.get_by_test_id("hero-billboard").wait_for(state="visible", timeout=15000)
            sub_page.get_by_test_id("top10-rail").wait_for(state="visible", timeout=10000)
            assert_no_forbidden_terms(sub_page, "subpath-mudo-archive")
            assert_no_horizontal_overflow(sub_page, "subpath-mudo-archive")
            assert_visible_thumbnails_healthy(sub_page, "subpath-mudo-archive", scope_selector="[data-testid='hero-billboard']")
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
