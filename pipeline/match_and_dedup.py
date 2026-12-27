from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, datetime, timezone
from typing import Any

from pipeline.crawl_youtube import (
    MBC_ENT_CHANNEL_ID,
    OBUNSUNSAK_CHANNEL_ID,
    OFFICIAL_CHANNEL_IDS,
    OLLKEUL_CHANNEL_ID,
    YETDEU_CHANNEL_ID,
)
from pipeline.models import (
    ORIGINAL_TIERS,
    AvailabilityStatus,
    CanonicalTier,
    CoverageReport,
    Episode,
    EpisodeYouTubeInfo,
    KoSource,
    PlaylistEntry,
    PlaylistKind,
    RawEpisode,
    Special,
    ThumbnailProbeStats,
    YouTubeCatalogItem,
    YouTubePart,
)
from pipeline.probe_thumbnails import resolve_thumbnails_for_ids

MIN_AIR_DATE = date(2005, 4, 23)
MAX_AIR_DATE = date(2018, 4, 30)

INVALID_TITLE_RE = re.compile(
    r"^\[(?:Private|Deleted|Unavailable)\s+video\]$",
    re.IGNORECASE,
)
LIVE_TITLE_RE = re.compile(
    r"🔴|라이브\s*스트리밍|스트리밍|\[LIVE\]|\bLIVE\b",
)
LIVE_LOWER_RE = re.compile(r"live\s*stream|streaming\s*live", re.IGNORECASE)

STRICT_EDITED_ALWAYS_RE = re.compile(
    r"오분순삭|5분순삭|존버당|asmr|무도학개론|\[레전드\s*SONG\]|\[Special\s*PL\]|\[HOT\]|#레빼미|레빼미|#핫끌|옛능밥상|\[무도\s*special\]",
    re.IGNORECASE,
)
STRICT_COMPILATION_ALWAYS_RE = re.compile(
    r"몰아보기|모음(?:\s*\d+)?\.zip|요약본|모아모아",
    re.IGNORECASE,
)
EDITED_HIGHLIGHT_RE = re.compile(
    r"오분순삭|5분순삭|존버당|asmr|무도학개론|\[레전드\s*SONG\]|\[Special\s*PL\]|\[HOT\]|하이라이트|#레빼미|레빼미|#핫끌|옛능밥상|\[무도\s*special\]",
    re.IGNORECASE,
)
EDITED_COMPILATION_RE = re.compile(
    r"몰아보기|모음(?:\s*\d+)?\.zip|모음집|모음(?:\s*$|\s*\||\s*\])|요약본|모아모아",
    re.IGNORECASE,
)
ORIGINAL_SPLIT_WITH_DATE_RE = re.compile(
    r"(?:\d+\s*편[^\n]*?(?:MBC\s*\d{6,7}\s*등?\s*방송|\(\s*MBC\s*20\d{6}\s*방송\s*\)))"
    r"|(?:(?:MBC\s*\d{6,7}\s*등?\s*방송|\(\s*MBC\s*20\d{6}\s*방송\s*\))[^\n]*?\d+\s*편)",
    re.IGNORECASE,
)
OTHER_TV_SHOW_RE = re.compile(
    r"^\[(?:#?라디오스타|#?라스\+?|\s*거침킥|아빠어디가\d*|마이리틀텔레비전\d*|놀면\s*뭐하니\??|뜨형|#?YouQuizOnTheBlock|TASTY)\]"
    r"|#라디오스타|#라스\+|#놀러와|거침없이하이킥|생방송\s*오늘\s*저녁|!\s*Exclamation\s*Mark|느낌표",
    re.IGNORECASE,
)

DATE_MBC_FULL_RE = re.compile(r"\(\s*MBC\s*(20\d{2})\s*(\d{2})\s*(\d{2})\s*방송\s*\)", re.IGNORECASE)
DATE_MBC_SHORT_RE = re.compile(
    r"(?:MBC)?\s*(0[5-9]|1[0-8])(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?!\d)\s*등?\s*방송",
    re.IGNORECASE,
)
DATE_MBC_TYPO7_RE = re.compile(
    r"MBC\s*(\d{7})\s*방송",
    re.IGNORECASE,
)
DATE_COMPACT_8_RE = re.compile(r"(?<!\d)(20\d{2})[-.]?(0[1-9]|1[0-2])[-.]?(0[1-9]|[12]\d|3[01])(?!\d)")
MONTHLY_MUDO_RE = re.compile(r"\[(\d{1,2})月의\s*무도\]")

PART_PYEON_RE = re.compile(r"(\d+)\s*편")
PART_BU_RE = re.compile(r"(\d+)\s*부")
PART_HASH_RE = re.compile(r"#\s*(\d+)(?![0-9년월일회])")
PART_SANG_RE = re.compile(r"\(상\)|\[상\]")
PART_HA_RE = re.compile(r"\(하\)|\[하\]")
PART_JEON_RE = re.compile(r"\(전편\)|전편")
PART_HU_RE = re.compile(r"\(후편\)|후편")

QUOTED_SEGMENT_RE = re.compile(r"['\"“‘”’＂＇]([^'\"“‘”’＂＇]{2,60})['\"“‘”’＂＇]")
_DOUBLE_QUOTES_RE = re.compile(r'["“”＂]([^"“”＂\n]{2,60})["“”＂]')
_SINGLE_QUOTES_RE = re.compile(
    r"‘([^’\n]{2,60})’"
    r"|＇([^＇\n]{2,60})＇"
    r"|(?<![●○•◡])'([^'\n]{2,60})'"
)
_PAIRED_QUOTES_RE = re.compile(
    r'["“”＂]([^"“”＂\n]{2,60})["“”＂]'
    r"|‘([^’\n]{2,60})’"
    r"|＇([^＇\n]{2,60})＇"
    r"|(?<![●○•◡])'([^'\n]{2,60})'"
)


def _extract_quoted_segments(title: str) -> list[tuple[str, int, int]]:
    """Extract (quoted_text, start, end) pairs, prioritizing double-quote spans over nested single quotes."""
    out: list[tuple[str, int, int]] = []
    double_spans: list[tuple[int, int]] = []
    for m in _DOUBLE_QUOTES_RE.finditer(title):
        out.append((m.group(1), m.start(), m.end()))
        double_spans.append((m.start(), m.end()))
    for m in _SINGLE_QUOTES_RE.finditer(title):
        ms, me = m.start(), m.end()
        if any(not (me <= ds or ms >= de) for ds, de in double_spans):
            continue
        for g in m.groups():
            if g is not None:
                out.append((g, ms, me))
                break
    out.sort(key=lambda item: item[1])
    return out
HANGUL_TOKEN_RE = re.compile(r"[가-힣A-Za-z0-9]{2,}")

# Verified legitimate co-aired corners on specific episodes (must not be blocked by title mismatch)
CO_BROADCAST_CORNERS_BY_EP: dict[str, tuple[str, ...]] = {
    "ic-s03-e002": ("캔디",),
    "ic-s03-e020": ("초등학교에 가다",),
    "ic-s03-e021": ("초등학교에 가다",),
    "ic-s03-e027": ("수능",),
    "ic-s03-e049": ("거성체조", "하나마나", "뚱보 이사"),
    "ic-s03-e078": ("지구특공대", "지구 특공대"),
    "ic-s03-e083": ("댄스 스포츠", "댄스스포츠"),
    "ic-s03-e087": ("용궁", "용궁 특집", "반장 선거", "반장선거"),
    "ic-s03-e298": ("행쇼",),
    "ic-s03-e301": ("해님달님", "해님 달님"),
    "ic-s03-e397": ("라디오스타",),
    "ic-s03-e398": ("라디오스타",),
    "ic-s03-e491": ("분쟁조정위원회",),
}

FUZZY_STOPWORDS = {
    "무도",
    "무한도전",
    "무모한도전",
    "무리한도전",
    "특집",
    "옛능",
    "방송",
    "레전드",
    "다시보기",
    "mbc",
    "1편",
    "2편",
    "3편",
    "4편",
    "유재석",
    "박명수",
    "정준하",
    "정형돈",
    "노홍철",
    "하하",
}


def _to_valid_air_date(year: int, month: int, day: int) -> str | None:
    try:
        d = date(year, month, day)
    except ValueError:
        return None
    if d < MIN_AIR_DATE or d > MAX_AIR_DATE:
        return None
    return d.isoformat()


def parse_air_date_from_title(title: str) -> str | None:
    """Extract broadcast air date strictly bounded to [2005-04-23 .. 2018-04-30]."""
    if not title:
        return None

    for m in DATE_MBC_FULL_RE.finditer(title):
        iso = _to_valid_air_date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if iso:
            return iso

    for m in DATE_MBC_SHORT_RE.finditer(title):
        yy, mm, dd = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if 5 <= yy <= 18:
            iso = _to_valid_air_date(2000 + yy, mm, dd)
            if iso:
                return iso

    for m in DATE_COMPACT_8_RE.finditer(title):
        iso = _to_valid_air_date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
        if iso:
            return iso

    return None


def _parse_typo7_date_candidates(title: str) -> list[str]:
    """Generate candidate 20YY-MM-DD air dates from 7-digit MBC typos (e.g. 1607303 -> 160730, 1504011 -> 150411)."""
    out: list[str] = []
    for m in DATE_MBC_TYPO7_RE.finditer(title):
        raw7 = m.group(1)
        # Prefer dropping trailing extra digit first, then inner extra digit (like 0 in 1504011)
        for drop_idx in (6, 4, 5, 3, 2, 1, 0):
            s6 = raw7[:drop_idx] + raw7[drop_idx + 1 :]
            yy, mm, dd = int(s6[:2]), int(s6[2:4]), int(s6[4:6])
            if 5 <= yy <= 18:
                iso = _to_valid_air_date(2000 + yy, mm, dd)
                if iso and iso not in out:
                    out.append(iso)
    return out


def _parse_typo7_date_candidate(title: str) -> str | None:
    cands = _parse_typo7_date_candidates(title)
    return cands[0] if cands else None


def parse_part_index(title: str) -> int | None:
    """
    Extract part number (1편, 2부, #03, (상)/(하), (전편)/(후편)).
    Prioritize markers OUTSIDE paired quotes (e.g. '무한도전 1회 #2 "미셸위 특집 1편"' -> 2)
    before falling back to text inside quotes.
    """
    if not title:
        return None
    outside_quotes = _PAIRED_QUOTES_RE.sub(" ", title)
    for text_view in (outside_quotes, title):
        for regex in (PART_HASH_RE, PART_PYEON_RE, PART_BU_RE):
            m = regex.search(text_view)
            if m:
                val = int(m.group(1))
                if 1 <= val <= 50:
                    return val
        if PART_SANG_RE.search(text_view) or PART_JEON_RE.search(text_view):
            return 1
        if PART_HA_RE.search(text_view) or PART_HU_RE.search(text_view):
            return 2
    return None


def _normalize_match_text(text: str) -> str:
    cleaned = re.sub(
        r"무한도전|무모한\s*도전|무리한\s*도전|특집|편(?:\s|$)|infinite\s*challenge",
        "",
        text,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"시즌\s*(\d+)", r"\1", cleaned)
    cleaned = re.sub(r"qna", "qa", cleaned, flags=re.IGNORECASE)
    return re.sub(r"[^가-힣a-z0-9]", "", cleaned.lower())


def _split_monthly_quote_and_ep_hint(
    raw_quote: str,
    trailing_text: str = "",
) -> tuple[str, int | None]:
    """
    Extract normalized base special/episode title and optional episode index hint
    from a monthly quote like '산타 아카데미 2', '불만제로 특집1', '스피드레이서:결전의 서막' + ' 3편',
    or '식스맨' + ' 4편'.
    """
    q = raw_quote.strip()
    raw_compact = re.sub(r"[^가-힣a-z0-9]", "", q.lower())
    # Pre-normalization special cases before _normalize_match_text strips '무한도전'/'특집'/'편'
    if raw_compact.startswith("if만약에") or raw_compact.startswith("만약에if"):
        return "만약에if", None
    pre_alias_map = {
        "무한도전tv": "하루종일tv",
        "무한도전10주년": "무인도2015",
    }
    if raw_compact in pre_alias_map:
        return pre_alias_map[raw_compact], None

    ep_hint: int | None = None
    # Strip subtitle after ':' unless the full string or tail carries a direct alias
    colon_tail_norm = ""
    if ":" in q:
        head, tail = q.split(":", 1)
        head = head.strip()
        tail = tail.strip()
        full_norm_check = _normalize_match_text(q)
        colon_tail_norm = _normalize_match_text(tail)
        if full_norm_check in {"봄날은온다시청률특공대"}:
            q = tail
        elif colon_tail_norm in {"시청률특공대"}:
            q = tail
        elif len(_normalize_match_text(head)) >= 3 and not re.fullmatch(r"20\d{2}|무한도전", head):
            q = head

    m_trail = re.search(r"(?<!\d)([1-9]|1[0-2])\s*$", q)
    if m_trail and not re.search(r"(?:20\d{2}|7080|12살|\d+회|\d+분|7공주)\s*$", q):
        ep_hint = int(m_trail.group(1))
        q = q[: m_trail.start()].strip()

    if ep_hint is None and trailing_text:
        m_ext = re.match(r"^\s*(?:편|특집)?\s*([1-9]|1[0-2])\s*(?:편|부)?\b", trailing_text)
        if m_ext and not re.match(r"^\s*\d+\s*편", trailing_text):
            ep_hint = int(m_ext.group(1))

    base_norm = _normalize_match_text(q)
    # Canonicalize common MBC YouTube naming variants
    alias_map = {
        "무한도전환영식": "광희신고식",
        "환영식": "광희신고식",
        "2015가요제": "영동고속도로가요제",
        "2015무한도전가요제": "영동고속도로가요제",
        "바보전쟁순수의시대": "바보전쟁",
        "자유로가요제": "자유로가요제",
        "자유로가요제파이널": "자유로가요제",
        "도전달력모델": "2011달력모델",
        "매니저돼봐라": "하루매니저",
        "토토가공연당일": "토요일토요일은가수다",
        "토토가비하인드": "토요일토요일은가수다",
        "인도": "헬로인디아",
        "2008달력": "2008달력만들기",
        "2009달력": "2009달력만들기",
        "2010달력": "2010달력만들기",
        "2010년달력": "2010달력만들기",
        "2012달력": "2012달력만들기",
        "2013달력배송to뉴욕": "무한택배뉴욕",
        "달력배송to부산": "무한택배전국",
        "무한익스프레스": "무한익스프레스",
        "해외극한알바": "극한알바해외",
        "10주년무인도": "무인도2015",
        "no스트레th": "노스트레스",
        "nostressth": "노스트레스",
        "춘향뎐": "춘향전",
        "소문난7공주": "소문난칠공주",
        "개그동아리mt": "개그학개론",
        "7세븐": "세븐7",
        "오마이텐트": "오마이텐트",
        "최코디를찾아서": "매니저집으로",
        "하찮은형의결혼식": "하찮은형의결혼식",
        "신년계획다이어트": "새해다이어트선언",
        "무한미스코리아선발대회": "미스코리아",
        "그들만의리그": "2011동계올림픽",
        "눈꽃축제": "2011동계올림픽",
        "다같이빨래해윷": "다같이던자윷놀이",
        "맞짱1": "공동경비구역",
        "맞짱2": "공동경비구역",
        "스키점프대등반": "2012무한상사",
        "일자리미래다명수재석": "새로운직업",
        "일자리가미래다명수재석": "새직업을찾아서",
        "무도드림경매현장": "무도드림",
        "무도드림경매": "무도드림",
        "무도드림경매2": "무도드림",
        "무도드림현장": "무도드림",
        "무도드림번외": "무도드림",
        "무도특별기획전": "특별기획전",
        "미드나잇서바이벌": "서울한밤의생존기",
        "생방송시청률대결": "tv전쟁",
        "봄날은온다시청률특공대": "시청률특공대",
        "시청률특공대": "시청률특공대",
        "무한홈쇼핑": "품절남홈쇼핑",
        "무한도전tv": "하루종일tv",
        "나는자연인이다": "자연인",
        "한글날": "한글",
        "레게오디션": "자메이카",
        "밀라노진출yesorno": "밀라노패션위크",
        "밀라노": "밀라노패션위크",
        "쉘위댄스": "댄스스포츠",
        "tv": "한국사tv특강",
        "tv특강": "한국사tv특강",
        "50회": "1주년",
        "50회진심게임": "1주년",
        "yesorno인생극장": "인생극장yesorno",
        "하하vs홍철": "하하vs홍철",
        "나vs나": "나2012vs나2013",
        "한시간전": "1시간전",
        "볼링치자수현아": "수현아볼링치자",
        "해양구조대도전": "수상인명구조원",
        "제1회이색올림픽": "여름방학",
        "두근두근다방구": "심장박동숨바꼭질",
        "배달의무도장학퀴즈": "배달의무도세계장학퀴즈",
        "예능학교스쿨오브락": "예능학교스쿨오브락",
        "기분나쁜날": "나쁜기억지우개",
        "무도공개수배": "무도공개수배",
        "공개수배": "무도공개수배",
        "무한뉴스잠깐만": "2017무한뉴스",
        "2015무한뉴스": "2015하반기무한뉴스",
        "무도는첫사랑을싣고": "tv는사랑을싣고",
        "연말뒤끝공제": "연말정산뒤끝공제",
        "나홀로집에": "나혼자산다패러디",
        "무한도전": "사진전",
        "무한도전qna": "qa",
        "그래우리함께": "무한상사8주년뮤지컬",
        "뉴욕상륙작전": "굿바이뉴욕",
        "제1회무한동계올림픽": "2011동계올림픽",
        "미남이시네요": "미남이시네요",
        "美男이시네요": "미남이시네요",
        "쩌바타": "나비효과",
        "용궁": "동해1가스전용궁",
        "전설의고향": "2006납량폐교흉가공포체험",
        "남고괴담": "2006납량폐교흉가공포체험",
        "수학능력시험": "2018수능",
        "수능서바이벌퀴즈대결": "수능특집",
        "에너지자립의날": "대체에너지",
        "맞짱": "대결페이스오프멋진하루",
        "궁밀리어네어": "퀴즈의제왕백만장자가되고싶다면",
        "아이스원정대": "뉴질랜드퀸스타운얼음원정대쌩얼의귀환",
        "썩소앤더시티": "네멋대로해라diy",
        "방송국에서의하룻밤": "무한도전24시대장금요리대결",
        "빙고": "빙고버스",
        "bingo2010": "빙고버스",
        "서해안고속도로가요제곡작업": "서해안고속도로가요제작업실",
        "서해안고속도로가요제음악mt": "서해안고속도로가요제중간점검",
        "우리어디가여섯이네고향": "우리어디가",
        "우리어디가": "우리어디가",
        "한의원": "무한닥터스",
        "자리분양": "자리재배치",
        "유재석vs박명수": "유재석으로살기vs박명수로살기",
        "마포구보안관": "무한뉴스",
        "행쇼2": "행쇼",
        "방콕": "방콕투어",
        "real방콕": "진짜방콕투어",
        "머드": "코미디실미도",
        "무도어린이집재석반": "무도어린이집",
        "tv전쟁mbc대첩": "tv전쟁",
        "tv전쟁가로수길대첩": "tv전쟁",
        "공동경비구역jsa": "공동경비구역",
        "관상추격전": "관상",
        "위대한유산오프닝": "역사힙합위대한유산",
        "정준하대상만들기프로젝트": "정준하대상프로젝트",
        "쩐의전쟁돈을벌어라": "쩐의전쟁1",
        "쩐의전쟁2장사시작": "쩐의전쟁2",
        "악마는구리다를입는다": "악마는구리다를입는다",
        "파퀴아오주먹이온다": "파퀴아오주먹이온다",
        "신들의전쟁": "신들의전쟁",
        "그래비티": "그래비티",
    }
    base_norm = alias_map.get(base_norm, base_norm)
    return base_norm, ep_hint


def _title_similarity(title_a: str, title_b: str) -> float:
    norm_a = _normalize_match_text(title_a)
    norm_b = _normalize_match_text(title_b)
    if not norm_a or not norm_b:
        return 0.0
    if norm_a == norm_b:
        return 1.0
    if norm_a in norm_b or norm_b in norm_a:
        return min(len(norm_a), len(norm_b)) / max(len(norm_a), len(norm_b))
    toks_a = {t for t in HANGUL_TOKEN_RE.findall(title_a.lower()) if t not in FUZZY_STOPWORDS}
    toks_b = {t for t in HANGUL_TOKEN_RE.findall(title_b.lower()) if t not in FUZZY_STOPWORDS}
    if not toks_a or not toks_b:
        return 0.0
    inter = len(toks_a & toks_b)
    return inter / max(len(toks_a), len(toks_b))


def is_invalid_or_live_video(title: str | None, duration: Any) -> str | None:
    """Return exclusion reason if video is invalid, private/deleted, live stream, or <90s short."""
    if not title or not str(title).strip():
        return "missing_title"
    t = str(title).strip()
    if INVALID_TITLE_RE.match(t) or "[unavailable video]" in t.lower():
        return "private_or_deleted"
    if LIVE_TITLE_RE.search(t) or LIVE_LOWER_RE.search(t):
        return "live_stream"
    if duration is None:
        return "missing_duration"
    try:
        dur_sec = int(round(float(duration)))
    except (TypeError, ValueError):
        return "invalid_duration"
    if dur_sec < 90:
        return "short_under_90s"
    return None


def classify_edited_tier(channel_id: str, title: str) -> tuple[CanonicalTier, str] | None:
    """Strictly classify edited highlights or compilations so they never enter original slots."""
    if channel_id == OBUNSUNSAK_CHANNEL_ID:
        return CanonicalTier.EDITED_HIGHLIGHT, "obunsunsak_channel"
    if STRICT_EDITED_ALWAYS_RE.search(title):
        if "[무도 special]" in title.lower() or "모음" in title:
            return CanonicalTier.EDITED_COMPILATION, "edited_compilation_keyword"
        return CanonicalTier.EDITED_HIGHLIGHT, "edited_highlight_keyword"
    if STRICT_COMPILATION_ALWAYS_RE.search(title):
        return CanonicalTier.EDITED_COMPILATION, "edited_compilation_keyword"
    # Genuine original split parts ('N편' + 'MBCYYMMDD방송' / '(MBC YYYYMMDD 방송)') may use clickbait copy
    if ORIGINAL_SPLIT_WITH_DATE_RE.search(title):
        return None
    if EDITED_HIGHLIGHT_RE.search(title):
        return CanonicalTier.EDITED_HIGHLIGHT, "edited_highlight_keyword"
    if EDITED_COMPILATION_RE.search(title):
        return CanonicalTier.EDITED_COMPILATION, "edited_compilation_keyword"
    return None


def _extract_title_keywords(title: str) -> list[str]:
    keywords: list[str] = []
    for q, _, _ in _extract_quoted_segments(title):
        for tok in HANGUL_TOKEN_RE.findall(q):
            low = tok.lower()
            if low not in FUZZY_STOPWORDS and tok not in keywords:
                keywords.append(tok)
    for tok in HANGUL_TOKEN_RE.findall(title):
        low = tok.lower()
        if low in FUZZY_STOPWORDS:
            continue
        if re.fullmatch(r"(?:mbc)?\d{6,8}(?:방송)?", low):
            continue
        if re.fullmatch(r"\d+(?:편|부)", low):
            continue
        if tok not in keywords:
            keywords.append(tok)
    return keywords


def _corner_aware_similarity(
    quoted_title: str,
    ep: Episode | RawEpisode,
    special_title: str = "",
) -> float:
    """Compute max title similarity between a quoted video segment and an episode's title/corners/special."""
    q_alias, _ = _split_monthly_quote_and_ep_hint(quoted_title)
    candidates: list[str] = []
    for raw_t in (
        getattr(ep, "title_ko", "") or "",
        getattr(ep, "title_ko_wiki", "") or "",
        special_title or "",
    ):
        if not raw_t:
            continue
        candidates.append(raw_t)
        for seg in re.split(r"[/\-·,&]", raw_t):
            s = seg.strip()
            if len(s) >= 2:
                candidates.append(s)

    best = 0.0
    for cand in candidates:
        best = max(best, _title_similarity(quoted_title, cand))
        c_norm = _normalize_match_text(cand)
        if q_alias and c_norm:
            if q_alias == c_norm:
                best = max(best, 1.0)
            elif len(q_alias) >= 3 and (q_alias in c_norm or c_norm in q_alias):
                # e.g. '어떤가요' inside '박명수의어떤가요' -> strong corner match
                ratio = min(len(q_alias), len(c_norm)) / max(len(q_alias), len(c_norm))
                if ratio >= 0.45:
                    best = max(best, 0.72)
    return best


def _matches_co_broadcast_corner(
    quoted_title: str,
    ep_id: str,
) -> bool:
    corners = CO_BROADCAST_CORNERS_BY_EP.get(ep_id)
    if not corners:
        return False
    q_norm = _normalize_match_text(quoted_title)
    for c in corners:
        c_norm = _normalize_match_text(c)
        if c_norm and (c_norm in q_norm or q_norm in c_norm):
            return True
    return False


def match_episode_by_date_or_fuzzy(
    parsed_air_date: str | None,
    yt_title: str,
    episodes_by_date: dict[str, Episode | RawEpisode],
    all_episodes: list[Episode | RawEpisode],
    special_titles_by_id: dict[str, str] | None = None,
) -> tuple[str | None, float, str]:
    """Match a video to a canonical episode via title-verified air_date or ±3/±7 day fuzzy date + title keywords."""
    if not parsed_air_date:
        return None, 0.0, "no_valid_air_date"

    if parsed_air_date in episodes_by_date:
        ep = episodes_by_date[parsed_air_date]
        quotes = [q for q, _, _ in _extract_quoted_segments(yt_title)]
        # Also extract an unclosed trailing quote (e.g. "‘타인의 삶 : 정준하 2편 MBC110402방송")
        m_unclosed = re.search(
            r"[‘“\"']([^’”\"'\n]{2,50}?)(?=\s+(?:\d+\s*편\s+)?(?:MBC\s*\d{6,7}|infinite\s*challenge)|$)",
            yt_title,
            re.IGNORECASE,
        )
        if m_unclosed:
            uq = m_unclosed.group(1).strip()
            if uq and uq not in quotes:
                quotes.append(uq)
        if quotes:
            sp_t = (special_titles_by_id or {}).get(getattr(ep, "special_id", "") or "", "")
            sim_cur = max(_corner_aware_similarity(q_item, ep, sp_t) for q_item in quotes)
            co_match = any(_matches_co_broadcast_corner(q_item, ep.episode_id) for q_item in quotes)
            if sim_cur < 0.2 and not co_match:
                q = quotes[-1]
                # Check if the quoted title strongly belongs to a DIFFERENT date's episode
                strong_others: list[tuple[float, Episode | RawEpisode]] = []
                for oe in all_episodes:
                    if oe.episode_id == ep.episode_id:
                        continue
                    osp_t = (special_titles_by_id or {}).get(getattr(oe, "special_id", "") or "", "")
                    osim = _corner_aware_similarity(q, oe, osp_t)
                    if osim >= 0.65:
                        strong_others.append((osim, oe))
                if strong_others:
                    # Re-route ONLY if unambiguous single episode AND matches [N月의 무도] month
                    m_mo = MONTHLY_MUDO_RE.search(yt_title)
                    if len(strong_others) == 1 and m_mo:
                        tgt_ep = strong_others[0][1]
                        if int(tgt_ep.air_date.split("-")[1]) == int(m_mo.group(1)):
                            return (
                                tgt_ep.episode_id,
                                0.85,
                                "rerouted_date_typo_by_title_month",
                            )
                    return None, 0.0, "date_title_mismatch"

        has_part = parse_part_index(yt_title) is not None
        return (
            ep.episode_id,
            0.99 if has_part else 0.96,
            "exact_air_date_and_part_index" if has_part else "exact_air_date",
        )

    # Fuzzy ±3 day window first, then ±7 day fallback (e.g., MBC140927방송 -> 라디오 데이)
    target_d = date.fromisoformat(parsed_air_date)
    yt_keywords = _extract_title_keywords(yt_title)
    if not yt_keywords:
        return None, 0.0, "date_not_in_schedule"

    part_num = parse_part_index(yt_title)

    def _search_window(min_d: int, max_d: int) -> list[tuple[int, int, int, str]]:
        cands: list[tuple[int, int, int, str]] = []
        for ep in all_episodes:
            ep_d = date.fromisoformat(ep.air_date)
            diff = abs((ep_d - target_d).days)
            if min_d <= diff <= max_d:
                haystack_parts = []
                if hasattr(ep, "title_ko"):
                    haystack_parts.append(str(getattr(ep, "title_ko", "")))
                if hasattr(ep, "synopsis_ko"):
                    haystack_parts.append(str(getattr(ep, "synopsis_ko", "")))
                if hasattr(ep, "title_ko_wiki") and getattr(ep, "title_ko_wiki"):
                    haystack_parts.append(str(getattr(ep, "title_ko_wiki")))
                sp_id = getattr(ep, "special_id", None)
                if sp_id and special_titles_by_id and sp_id in special_titles_by_id:
                    haystack_parts.append(special_titles_by_id[sp_id])
                haystack = " ".join(haystack_parts).lower()
                compact_haystack = re.sub(r"\s+", "", haystack)

                hits = 0
                for kw in yt_keywords:
                    kw_low = kw.lower()
                    if kw_low in haystack or kw_low in compact_haystack:
                        hits += 1
                if hits > 0:
                    # Slight tie-break nudge for late part_index (>=7) toward later episode in same arc
                    part_bias = ep.global_number if (part_num is not None and part_num >= 7) else 0
                    cands.append((hits, -diff, part_bias, ep.episode_id))
        return cands

    for min_d, max_d, base_conf in ((1, 3, 0.85), (4, 7, 0.82)):
        scored_candidates = _search_window(min_d, max_d)
        if not scored_candidates:
            continue
        scored_candidates.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
        top_hits, top_neg_diff, top_bias, top_ep_id = scored_candidates[0]
        if len(scored_candidates) == 1 or (top_hits, top_neg_diff, top_bias) > (
            scored_candidates[1][0],
            scored_candidates[1][1],
            scored_candidates[1][2],
        ):
            return top_ep_id, base_conf, "fuzzy_date_plus_title"
        return None, 0.0, "ambiguous_fuzzy_date"

    return None, 0.0, "date_not_in_schedule"


YETDEU_EP_RE = re.compile(
    r"(무모한\s*도전|무리한\s*도전|퀴즈의\s*달인|무한도전)\s*(\d+)\s*회",
    re.IGNORECASE,
)
YETDEU_EP_EN_RE = re.compile(r"ep\.?\s*(\d+)", re.IGNORECASE)


def match_yetdeu_episode(
    title: str,
    episodes_by_season_ep: dict[tuple[int, int], Episode],
    special_titles_by_id: dict[str, str] | None = None,
) -> tuple[str | None, float, str]:
    """Match official 옛드 (UCG5bAssl2H0wjLG4BEv5ScQ) `N회` video title to canonical Episode."""
    m = YETDEU_EP_RE.search(title)
    ep_num: int | None = None
    label = ""
    if m:
        label = re.sub(r"\s+", "", m.group(1))
        ep_num = int(m.group(2))
    else:
        m_en = YETDEU_EP_EN_RE.search(title)
        if m_en:
            ep_num = int(m_en.group(1))
    if ep_num is None:
        return None, 0.0, "no_valid_air_date"

    if label == "무모한도전" or "무한도전 1기" in title:
        season_num = 1
    elif label in ("무리한도전", "퀴즈의달인") or "무한도전 2기" in title:
        season_num = 2
    else:
        season_num = 3

    ep = episodes_by_season_ep.get((season_num, ep_num))
    if ep is None and season_num == 2 and label == "퀴즈의달인" and 1 <= ep_num <= 20:
        ep = episodes_by_season_ep.get((2, ep_num + 6))
    if ep is None:
        return None, 0.0, "yetdeu_ep_not_found"

    # Cross-check quoted title if present (guard against season numbering drift)
    quotes = [q for q, _, _ in _extract_quoted_segments(title)]
    if quotes:
        sp_t = (special_titles_by_id or {}).get(ep.special_id or "", "")
        sim = _corner_aware_similarity(quotes[-1], ep, sp_t)
        # Allow sub-corner or episode title matches; reject only if 0 overlap with S3 and matches S1/S2 cleanly
        if season_num == 3 and sim == 0.0 and ep_num <= 27:
            alt_s1 = episodes_by_season_ep.get((1, ep_num))
            alt_s2 = episodes_by_season_ep.get((2, ep_num))
            if alt_s1 and _corner_aware_similarity(quotes[-1], alt_s1, "") >= 0.4:
                ep = alt_s1
            elif alt_s2 and _corner_aware_similarity(quotes[-1], alt_s2, "") >= 0.4:
                ep = alt_s2

    return ep.episode_id, 0.94, "yetdeu_canonical_episode_number"


def get_ollkeul_full_dates(
    ollkeul_videos: list[dict[str, Any]],
    raw_episodes: list[RawEpisode],
) -> set[str]:
    """Quick pre-pass to determine which broadcast dates are already `full_available` in 올끌."""
    by_date = {ep.air_date: ep for ep in raw_episodes}
    by_ep_id = {ep.episode_id: ep for ep in raw_episodes}

    # ep_id -> part_index -> best duration
    ep_parts: dict[str, dict[int, tuple[float, int, str]]] = defaultdict(dict)
    seen_ids: set[str] = set()

    for v in ollkeul_videos:
        vid = str(v.get("id") or "").strip()
        if not vid or vid in seen_ids:
            continue
        seen_ids.add(vid)
        title = str(v.get("title") or "")
        ch_id = str(v.get("channel_id") or OLLKEUL_CHANNEL_ID)
        if ch_id != OLLKEUL_CHANNEL_ID:
            continue
        if is_invalid_or_live_video(title, v.get("duration")) is not None:
            continue
        if OTHER_TV_SHOW_RE.search(title):
            continue
        if classify_edited_tier(ch_id, title) is not None:
            continue
        air_date = parse_air_date_from_title(title)
        ep_id, conf, _ = match_episode_by_date_or_fuzzy(
            air_date, title, by_date, raw_episodes
        )
        if not ep_id:
            continue
        dur = int(round(float(v["duration"])))
        p_idx = parse_part_index(title) or 1
        cand = (conf, dur, vid)
        prev = ep_parts[ep_id].get(p_idx)
        if prev is None or (cand[0], cand[1], "") > (prev[0], prev[1], ""):
            ep_parts[ep_id][p_idx] = cand

    full_dates: set[str] = set()
    for ep_id, parts_map in ep_parts.items():
        durs = [item[1] for item in parts_map.values()]
        total_dur = sum(durs)
        if total_dur >= 1800 or (len(durs) >= 2 and total_dur >= 1500):
            full_dates.add(by_ep_id[ep_id].air_date)
    return full_dates


def collect_youtube_titles_by_date(
    crawl_data: dict[str, Any],
    raw_episodes: list[RawEpisode],
) -> dict[str, list[str]]:
    """Collect verified non-edited official YouTube titles indexed by canonical air_date."""
    by_date = {ep.air_date: ep for ep in raw_episodes}
    by_id = {ep.episode_id: ep for ep in raw_episodes}
    titles_by_date: dict[str, list[str]] = defaultdict(list)

    ollkeul_entries: list[dict[str, Any]] = list(crawl_data.get("ollkeul_upload_entries") or [])
    for pl in crawl_data.get("ollkeul_playlists") or []:
        for entry in pl.get("entries") or []:
            ollkeul_entries.append(entry)

    seen_ids: set[str] = set()
    for entry in ollkeul_entries:
        vid = str(entry.get("id") or "").strip()
        if not vid or vid in seen_ids:
            continue
        seen_ids.add(vid)
        title = str(entry.get("title") or "")
        ch_id = str(entry.get("channel_id") or OLLKEUL_CHANNEL_ID)
        if ch_id != OLLKEUL_CHANNEL_ID:
            continue
        if is_invalid_or_live_video(title, entry.get("duration")) is not None:
            continue
        if OTHER_TV_SHOW_RE.search(title):
            continue
        if classify_edited_tier(ch_id, title) is not None:
            continue
        air_date = parse_air_date_from_title(title)
        ep_id, _, _ = match_episode_by_date_or_fuzzy(
            air_date, title, by_date, raw_episodes
        )
        if ep_id:
            canonical_date = by_id[ep_id].air_date
            if title not in titles_by_date[canonical_date]:
                titles_by_date[canonical_date].append(title)

    # Also add MBCentertainment segmented playlist video titles (bilingual EN/KO)
    for pl in crawl_data.get("mbc_episode_playlists") or []:
        pl_date = pl.get("parsed_air_date") or parse_air_date_from_title(str(pl.get("title") or ""))
        if not pl_date or pl_date not in by_date:
            continue
        for entry in pl.get("entries") or []:
            title = str(entry.get("title") or "")
            if is_invalid_or_live_video(title, entry.get("duration")) is not None:
                continue
            if classify_edited_tier(str(entry.get("channel_id") or MBC_ENT_CHANNEL_ID), title) is not None:
                continue
            if title not in titles_by_date[pl_date]:
                titles_by_date[pl_date].append(title)

    return dict(titles_by_date)


def _merge_video_records(crawl_data: dict[str, Any]) -> tuple[dict[str, dict[str, Any]], int]:
    """
    Deduplicate raw YouTube video dicts across all crawled playlists & uploads by video_id,
    merging playlist_ids[] and counting total scanned items.
    """
    records: dict[str, dict[str, Any]] = {}
    total_scanned = 0

    def _ingest(entry: dict[str, Any], default_channel_id: str, default_channel_name: str, playlist_id: str | None = None) -> None:
        nonlocal total_scanned
        total_scanned += 1
        vid = str(entry.get("id") or "").strip()
        if not vid or len(vid) < 5:
            return
        ch_id = str(entry.get("channel_id") or default_channel_id or "").strip()
        ch_name = str(entry.get("channel") or entry.get("uploader") or default_channel_name or "").strip()
        title = entry.get("title")
        duration = entry.get("duration")

        rec = records.get(vid)
        if rec is None:
            rec = {
                "video_id": vid,
                "title": title,
                "channel_id": ch_id,
                "channel_name": ch_name,
                "duration": duration,
                "playlist_ids": [],
            }
            records[vid] = rec
        else:
            # Prefer populated fields
            if (not rec["title"] or INVALID_TITLE_RE.match(str(rec["title"]))) and title:
                rec["title"] = title
            if rec["duration"] is None and duration is not None:
                rec["duration"] = duration
            if not rec["channel_id"] and ch_id:
                rec["channel_id"] = ch_id
            if not rec["channel_name"] and ch_name:
                rec["channel_name"] = ch_name

        if playlist_id and playlist_id not in rec["playlist_ids"]:
            rec["playlist_ids"].append(playlist_id)

    for entry in crawl_data.get("ollkeul_upload_entries") or []:
        _ingest(entry, OLLKEUL_CHANNEL_ID, "올끌 (All of MBClassic)")

    for pl in crawl_data.get("ollkeul_playlists") or []:
        pl_id = str(pl.get("id") or "").strip() or None
        for entry in pl.get("entries") or []:
            _ingest(entry, OLLKEUL_CHANNEL_ID, "올끌 (All of MBClassic)", playlist_id=pl_id)

    for pl in crawl_data.get("mbc_episode_playlists") or []:
        pl_id = str(pl.get("id") or "").strip() or None
        for entry in pl.get("entries") or []:
            _ingest(entry, MBC_ENT_CHANNEL_ID, "MBCentertainment", playlist_id=pl_id)

    for entry in crawl_data.get("obunsunsak_videos") or []:
        _ingest(entry, OBUNSUNSAK_CHANNEL_ID, "오분순삭")

    for pl in crawl_data.get("curated_playlists") or []:
        pl_id = str(pl.get("id") or "").strip() or None
        for entry in pl.get("entries") or []:
            _ingest(
                entry,
                str(entry.get("channel_id") or ""),
                str(entry.get("channel") or ""),
                playlist_id=pl_id,
            )

    for entry in crawl_data.get("yetdeu_upload_entries") or []:
        _ingest(entry, YETDEU_CHANNEL_ID, "옛드")

    for pl in crawl_data.get("yetdeu_playlists") or []:
        pl_id = str(pl.get("id") or "").strip() or None
        for entry in pl.get("entries") or []:
            _ingest(entry, YETDEU_CHANNEL_ID, "옛드", playlist_id=pl_id)

    for entry in crawl_data.get("mbc_targeted_videos") or []:
        _ingest(entry, MBC_ENT_CHANNEL_ID, "MBCentertainment")

    return records, total_scanned


def _is_official_non_edited_playlist(entries: list[dict[str, Any]], video_records: dict[str, dict[str, Any]]) -> tuple[bool, list[str], int]:
    """
    Sanitize a playlist per-item: retain verified official non-edited items (>=90s, non-LIVE)
    and return True if >=2 valid official items remain.
    """
    if not entries:
        return False, [], 0
    valid_vids: list[str] = []
    total_dur = 0
    for entry in entries:
        vid = str(entry.get("id") or "").strip()
        if not vid:
            continue
        rec = video_records.get(vid)
        title = str((rec["title"] if rec else entry.get("title")) or "")
        dur = rec["duration"] if rec else entry.get("duration")
        ch_id = str((rec["channel_id"] if rec else entry.get("channel_id")) or "")

        if is_invalid_or_live_video(title, dur) is not None:
            continue
        if ch_id not in OFFICIAL_CHANNEL_IDS:
            continue
        if OTHER_TV_SHOW_RE.search(title):
            continue
        if classify_edited_tier(ch_id, title) is not None:
            continue

        dur_sec = int(round(float(dur)))
        if vid not in valid_vids:
            valid_vids.append(vid)
            total_dur += dur_sec

    return len(valid_vids) >= 2, valid_vids, total_dur


def match_and_dedup(
    episodes: list[Episode],
    specials: list[Special],
    crawl_data: dict[str, Any],
    *,
    probe_thumbnails_live: bool = False,
    use_thumbnail_cache: bool = True,
) -> tuple[
    list[Episode],
    list[Special],
    list[YouTubeCatalogItem],
    list[PlaylistEntry],
    CoverageReport,
]:
    """
    Match crawled YouTube videos & playlists against 616 canonical episodes and specials,
    filter LIVE/shorts/edited/compilations, deduplicate deterministically, and compute coverage.
    """
    episodes_by_date: dict[str, Episode] = {ep.air_date: ep for ep in episodes}
    episodes_by_id: dict[str, Episode] = {ep.episode_id: ep for ep in episodes}
    episodes_by_season_ep: dict[tuple[int, int], Episode] = {
        (ep.season_number, ep.episode_number): ep for ep in episodes
    }
    specials_by_id: dict[str, Special] = {sp.special_id: sp for sp in specials}
    special_titles_by_id: dict[str, str] = {sp.special_id: sp.title_ko for sp in specials}

    video_records, total_scanned_items = _merge_video_records(crawl_data)

    # Track classification per unique video_id
    excluded_live_or_invalid_count = 0
    excluded_edited_count = 0

    # Store matched candidate info per video_id
    video_meta: dict[str, dict[str, Any]] = {}
    ollkeul_candidates_by_ep: dict[str, list[dict[str, Any]]] = defaultdict(list)
    yetdeu_candidates_by_ep: dict[str, list[dict[str, Any]]] = defaultdict(list)
    mbc_individual_candidates_by_ep: dict[str, list[dict[str, Any]]] = defaultdict(list)

    for vid, rec in video_records.items():
        title = rec["title"]
        ch_id = rec["channel_id"] or "unknown"
        ch_name = rec["channel_name"] or "Unknown"
        dur_raw = rec["duration"]

        invalid_reason = is_invalid_or_live_video(title, dur_raw)
        parsed_date = parse_air_date_from_title(str(title or ""))
        part_idx = parse_part_index(str(title or ""))

        if invalid_reason is not None:
            excluded_live_or_invalid_count += 1
            video_meta[vid] = {
                "video_id": vid,
                "title": str(title or "[Unavailable video]"),
                "channel_id": ch_id,
                "channel_name": ch_name,
                "duration_sec": 0,
                "tier": CanonicalTier.UNAVAILABLE,
                "parsed_air_date": parsed_date,
                "part_index": part_idx,
                "matched_episode_id": None,
                "playlist_ids": list(rec["playlist_ids"]),
                "match_confidence": 0.0,
                "excluded_reason": invalid_reason,
                "match_reason": invalid_reason,
            }
            continue

        dur_sec = int(round(float(dur_raw)))
        title_str = str(title).strip()

        if OTHER_TV_SHOW_RE.search(title_str):
            excluded_live_or_invalid_count += 1
            video_meta[vid] = {
                "video_id": vid,
                "title": title_str,
                "channel_id": ch_id,
                "channel_name": ch_name,
                "duration_sec": dur_sec,
                "tier": CanonicalTier.UNAVAILABLE,
                "parsed_air_date": parsed_date,
                "part_index": part_idx,
                "matched_episode_id": None,
                "playlist_ids": list(rec["playlist_ids"]),
                "match_confidence": 0.0,
                "excluded_reason": "other_tv_show",
                "match_reason": "other_tv_show",
            }
            continue

        edited = classify_edited_tier(ch_id, title_str)
        if edited is not None:
            ed_tier, ed_reason = edited
            excluded_edited_count += 1
            video_meta[vid] = {
                "video_id": vid,
                "title": title_str,
                "channel_id": ch_id,
                "channel_name": ch_name,
                "duration_sec": dur_sec,
                "tier": ed_tier,
                "parsed_air_date": parsed_date,
                "part_index": part_idx,
                "matched_episode_id": None,
                "playlist_ids": list(rec["playlist_ids"]),
                "match_confidence": 0.0,
                "excluded_reason": ed_reason,
                "match_reason": ed_reason,
            }
            continue

        # Valid, non-edited video: attempt episode match
        ep_id, conf, match_reason = match_episode_by_date_or_fuzzy(
            parsed_date,
            title_str,
            episodes_by_date,
            episodes,
            special_titles_by_id=special_titles_by_id,
        )
        if ep_id is None and parsed_date is None:
            typo7_cands = _parse_typo7_date_candidates(title_str)
            if typo7_cands:
                # Prefer a candidate date that exists in canonical episodes_by_date
                chosen_t7 = next((d for d in typo7_cands if d in episodes_by_date), typo7_cands[0])
                ep_id, conf, match_reason = match_episode_by_date_or_fuzzy(
                    chosen_t7,
                    title_str,
                    episodes_by_date,
                    episodes,
                    special_titles_by_id=special_titles_by_id,
                )
                if ep_id:
                    parsed_date = chosen_t7
                    conf = min(conf, 0.85)
                    match_reason = "fuzzy_date_plus_title"

        if ep_id is None and ch_id == YETDEU_CHANNEL_ID:
            ep_id, conf, match_reason = match_yetdeu_episode(
                title_str,
                episodes_by_season_ep,
                special_titles_by_id=special_titles_by_id,
            )

        # Default initial tier (refined once assigned to episode slots)
        init_tier = (
            CanonicalTier.ORIGINAL_FULL_PART
            if ch_id in (OLLKEUL_CHANNEL_ID, YETDEU_CHANNEL_ID)
            else (
                CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST
                if ch_id == MBC_ENT_CHANNEL_ID
                else CanonicalTier.UNAVAILABLE
            )
        )

        meta = {
            "video_id": vid,
            "title": title_str,
            "channel_id": ch_id,
            "channel_name": ch_name,
            "duration_sec": dur_sec,
            "tier": init_tier,
            "parsed_air_date": parsed_date,
            "part_index": part_idx,
            "matched_episode_id": ep_id,
            "playlist_ids": list(rec["playlist_ids"]),
            "match_confidence": conf,
            "excluded_reason": None if ep_id else match_reason,
            "match_reason": match_reason,
        }
        video_meta[vid] = meta

        if ep_id:
            if ch_id == OLLKEUL_CHANNEL_ID:
                ollkeul_candidates_by_ep[ep_id].append(meta)
            elif ch_id == YETDEU_CHANNEL_ID:
                yetdeu_candidates_by_ep[ep_id].append(meta)
            elif ch_id == MBC_ENT_CHANNEL_ID:
                mbc_individual_candidates_by_ep[ep_id].append(meta)

    # Rescue part-sequence uploader date typos (e.g., "어떤 가요" 1편/2편 mistyped MBC 20121027
    # when "어떤 가요" 3편/4편 are already matched cleanly to ic-s03-e310 on 2012-12-29)
    for vid, vm in video_meta.items():
        if vm["channel_id"] != OLLKEUL_CHANNEL_ID or vm["matched_episode_id"] is not None:
            continue
        if vm["excluded_reason"] != "date_title_mismatch":
            continue
        p_idx = vm["part_index"]
        if p_idx is None or not vm["parsed_air_date"]:
            continue
        quotes = [q for q, _, _ in _extract_quoted_segments(vm["title"])]
        if not quotes:
            continue
        q_norm = _normalize_match_text(quotes[-1])
        if len(q_norm) < 2:
            continue
        orig_d = date.fromisoformat(vm["parsed_air_date"])
        vm_pls = set(vm["playlist_ids"])

        matching_target_eps: list[Episode] = []
        for cand_ep in episodes:
            if cand_ep.air_date == vm["parsed_air_date"]:
                continue
            if abs((date.fromisoformat(cand_ep.air_date) - orig_d).days) > 120:
                continue
            existing_cands = ollkeul_candidates_by_ep.get(cand_ep.episode_id, [])
            same_corner_parts: list[int] = []
            shared_pl = False
            for ec in existing_cands:
                ec_quotes = [q for q, _, _ in _extract_quoted_segments(ec["title"])]
                if not ec_quotes:
                    continue
                if _normalize_match_text(ec_quotes[-1]) == q_norm:
                    if ec["part_index"] is not None:
                        same_corner_parts.append(ec["part_index"])
                    if vm_pls & set(ec["playlist_ids"]):
                        shared_pl = True
            if same_corner_parts and p_idx not in same_corner_parts and (
                shared_pl or any(ep_p > p_idx for ep_p in same_corner_parts)
            ):
                matching_target_eps.append(cand_ep)

        if len(matching_target_eps) == 1:
            tgt_ep = matching_target_eps[0]
            vm["matched_episode_id"] = tgt_ep.episode_id
            vm["match_confidence"] = 0.88
            vm["match_reason"] = "date_typo_part_sequence_rescue"
            vm["excluded_reason"] = None
            ollkeul_candidates_by_ep[tgt_ep.episode_id].append(vm)

    def _is_season_aware_full(
        ep: Episode,
        chosen_or_cands: list[Any],
        total_dur: int,
    ) -> bool:
        if not chosen_or_cands:
            return False
        if ep.season_number in (1, 2):
            # Guard: keep incomplete single Part 1 missing Part 2 as partial_available
            if len(chosen_or_cands) == 1:
                first_item = chosen_or_cands[0]
                c = first_item[1] if isinstance(first_item, tuple) else first_item
                if c.get("part_index") == 1 or re.search(
                    r"(?:^|\s|\(|\[|#)1\s*(?:편|부)(?:\s|$|\)|\])|#\s*1\b",
                    str(c.get("title") or ""),
                ):
                    return False
            return total_dur >= 900
        return total_dur >= 1800 or (len(chosen_or_cands) >= 2 and total_dur >= 1500)

    # Index valid MBCentertainment `Infinite Challenge YYYYMMDD` & `Season N` segmented playlists by air_date
    mbc_playlists_by_date: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for pl in crawl_data.get("mbc_episode_playlists") or []:
        pl_id = str(pl.get("id") or "").strip()
        pl_title = str(pl.get("title") or "")
        pl_dates: list[str] = []
        if pl.get("parsed_air_dates"):
            pl_dates.extend(str(d) for d in pl["parsed_air_dates"] if str(d) in episodes_by_date)
        elif pl.get("parsed_air_date") and str(pl["parsed_air_date"]) in episodes_by_date:
            pl_dates.append(str(pl["parsed_air_date"]))
        elif pl.get("season_ep_number") is not None:
            sep = episodes_by_season_ep.get((3, int(pl["season_ep_number"])))
            if sep:
                pl_dates.append(sep.air_date)
        else:
            d_fallback = parse_air_date_from_title(pl_title)
            if d_fallback and d_fallback in episodes_by_date:
                pl_dates.append(d_fallback)

        if not pl_id or not pl_dates:
            continue

        valid_segs: list[dict[str, Any]] = []
        seen_seg_vids: set[str] = set()
        for idx, entry in enumerate(pl.get("entries") or [], start=1):
            vid = str(entry.get("id") or "").strip()
            if not vid or vid in seen_seg_vids or vid not in video_meta:
                continue
            vm = video_meta[vid]
            if vm["tier"] in (CanonicalTier.EDITED_HIGHLIGHT, CanonicalTier.EDITED_COMPILATION, CanonicalTier.UNAVAILABLE):
                continue
            if vm["channel_id"] != MBC_ENT_CHANNEL_ID:
                continue
            seen_seg_vids.add(vid)
            seg_copy = dict(vm)
            seg_copy["_fallback_idx"] = idx
            valid_segs.append(seg_copy)

        # Fix MBC playlist title date typos (e.g. EP.537 labeled 20170701 when >=80% segments are 2017-07-08)
        if len(pl_dates) == 1 and len(valid_segs) >= 5:
            dated_seg_dates = [s["parsed_air_date"] for s in valid_segs if s.get("parsed_air_date")]
            if len(dated_seg_dates) >= 5:
                top_seg_date, top_seg_cnt = Counter(dated_seg_dates).most_common(1)[0]
                if (
                    top_seg_date != pl_dates[0]
                    and top_seg_date in episodes_by_date
                    and top_seg_cnt >= 5
                    and top_seg_cnt / len(dated_seg_dates) >= 0.80
                ):
                    pl_dates = [top_seg_date]

        total_seg_dur = sum(s["duration_sec"] for s in valid_segs)
        if (len(valid_segs) >= 3 and total_seg_dur >= 1800) or (len(valid_segs) >= 5 and total_seg_dur >= 900):
            for pl_date in pl_dates:
                # Guard 2: Multi-date playlists (e.g. 20170624&0701) must ONLY use segments matching that date; never mix valid_segs
                if len(pl_dates) > 1:
                    dated_sub = [s for s in valid_segs if s["parsed_air_date"] == pl_date]
                    if not (
                        (len(dated_sub) >= 3 and sum(s["duration_sec"] for s in dated_sub) >= 1500)
                        or (len(dated_sub) >= 5 and sum(s["duration_sec"] for s in dated_sub) >= 900)
                    ):
                        continue
                    segs_for_date = dated_sub
                else:
                    segs_for_date = valid_segs
                mbc_playlists_by_date[pl_date].append(
                    {
                        "playlist_id": pl_id,
                        "title": pl_title,
                        "channel_id": MBC_ENT_CHANNEL_ID,
                        "channel_name": "MBCentertainment",
                        "segments": segs_for_date,
                        "total_duration_sec": sum(s["duration_sec"] for s in segs_for_date),
                    }
                )

    # Sort MBC playlists per date deterministically (most duration, most segments, playlist_id)
    for d_key in mbc_playlists_by_date:
        mbc_playlists_by_date[d_key].sort(
            key=lambda p: (-p["total_duration_sec"], -len(p["segments"]), p["playlist_id"])
        )

    # Monthly [N月의 무도] fallback for episodes without dated 올끌 full coverage
    all_eps_by_month: dict[int, list[Episode]] = defaultdict(list)
    dated_oll_full_ep_ids: set[str] = set()
    for ep in episodes:
        m_num = int(ep.air_date.split("-")[1])
        all_eps_by_month[m_num].append(ep)
        cands = ollkeul_candidates_by_ep.get(ep.episode_id, [])
        if cands:
            by_s: dict[int, dict[str, Any]] = {}
            for c in cands:
                s_idx = c["part_index"] or 1
                prev = by_s.get(s_idx)
                if prev is None or c["duration_sec"] > prev["duration_sec"]:
                    by_s[s_idx] = c
            unique_cands = list(by_s.values())
            tdur = sum(c["duration_sec"] for c in unique_cands)
            if _is_season_aware_full(ep, unique_cands, tdur):
                dated_oll_full_ep_ids.add(ep.episode_id)

    uncovered_ep_ids: set[str] = {
        ep.episode_id for ep in episodes if ep.episode_id not in dated_oll_full_ep_ids
    }

    monthly_groups: dict[tuple[int, str], list[tuple[dict[str, Any], int | None]]] = defaultdict(list)
    for vid, vm in video_meta.items():
        if vm["channel_id"] != OLLKEUL_CHANNEL_ID or vm["matched_episode_id"] is not None:
            continue
        if vm["excluded_reason"] != "no_valid_air_date":
            continue
        m_mo = MONTHLY_MUDO_RE.search(vm["title"])
        if not m_mo:
            continue
        q_matches = _extract_quoted_segments(vm["title"])
        if not q_matches:
            continue
        last_q_text, _, last_q_end = q_matches[-1]
        trailing_text = vm["title"][last_q_end : last_q_end + 18]
        base_norm, ep_hint = _split_monthly_quote_and_ep_hint(last_q_text, trailing_text)
        if len(base_norm) < 2:
            continue
        monthly_groups[(int(m_mo.group(1)), base_norm)].append((vm, ep_hint))

    def _assign_monthly_part(vm: dict[str, Any], ep: Episode, part_idx: int, conf: float, reason: str) -> None:
        used_slots = {c["part_index"] or 1 for c in ollkeul_candidates_by_ep.get(ep.episode_id, [])}
        final_idx = part_idx
        while final_idx in used_slots:
            final_idx += 1
        vm["matched_episode_id"] = ep.episode_id
        vm["part_index"] = final_idx
        vm["match_confidence"] = conf
        vm["match_reason"] = reason
        vm["excluded_reason"] = None
        ollkeul_candidates_by_ep[ep.episode_id].append(vm)

    def _commit_or_supersede_monthly(
        vm: dict[str, Any],
        ep: Episode,
        part_idx: int,
        conf: float,
        reason: str,
    ) -> None:
        if ep.episode_id in uncovered_ep_ids:
            # Never append a duplicate monthly upload when the exact (corner, part_index) is already covered
            if vm["part_index"] is not None:
                vm_qs = [q for q, _, _ in _extract_quoted_segments(vm["title"])]
                vm_q = vm_qs[-1] if vm_qs else ""
                if vm_q:
                    for existing in ollkeul_candidates_by_ep.get(ep.episode_id, []):
                        if existing.get("part_index") != vm["part_index"]:
                            continue
                        ex_qs = [q for q, _, _ in _extract_quoted_segments(existing["title"])]
                        ex_q = ex_qs[-1] if ex_qs else ""
                        if ex_q and (
                            _title_similarity(vm_q, ex_q) >= 0.65
                            or _normalize_match_text(vm_q) == _normalize_match_text(ex_q)
                        ):
                            vm["matched_episode_id"] = None
                            vm["excluded_reason"] = "dedup_superseded_by_ollkeul"
                            return
            _assign_monthly_part(vm, ep, part_idx, conf, reason)
        else:
            vm["matched_episode_id"] = None
            vm["excluded_reason"] = "dedup_superseded_by_ollkeul"

    def _is_monthly_final_part(item: dict[str, Any]) -> bool:
        if item["part_index"] is not None:
            return False
        return bool(re.search(r"최종\s*(?:편|회)", item["title"]))

    def _monthly_vm_order_key(
        pair: tuple[dict[str, Any], int | None],
        has_numbered_hint: bool = False,
    ) -> tuple[int, int, int, str]:
        item, hint = pair
        if _is_monthly_final_part(item):
            return (99, 99, -item["duration_sec"], item["video_id"])
        p_idx = item["part_index"] if item["part_index"] is not None else 50
        eff_hint = 1 if (hint is None and has_numbered_hint) else (hint if hint is not None else 50)
        return (eff_hint, p_idx, -item["duration_sec"], item["video_id"])

    def _find_matching_eps(
        ep_pool: list[Episode],
        base_norm: str,
        allow_special_fallback: bool = True,
    ) -> list[Episode]:
        if base_norm == "무한택배뉴욕":
            ny_eps = [ep for ep in ep_pool if "무한택배" in ep.title_ko and "뉴욕" in ep.title_ko]
            if ny_eps:
                return ny_eps
            base_norm = "무한택배"
        elif base_norm == "무한택배전국":
            dom_eps = [ep for ep in ep_pool if "무한택배" in ep.title_ko and "전국" in ep.title_ko]
            if dom_eps:
                return dom_eps
            base_norm = "무한택배"
        elif base_norm == "무한익스프레스":
            base_norm = "무한택배"

        # Pass 1: Direct episode title match (prevents sub-arc bleeding across same special)
        ep_title_matches: list[Episode] = []
        for ep in ep_pool:
            ep_norm = _normalize_match_text(ep.title_ko)
            if base_norm in ep_norm or (len(ep_norm) >= 3 and ep_norm in base_norm):
                ep_title_matches.append(ep)
        if ep_title_matches or not allow_special_fallback:
            return ep_title_matches
        # Pass 2: Special title fallback
        sp_matches: list[Episode] = []
        for ep in ep_pool:
            sp_norm = _normalize_match_text(special_titles_by_id.get(ep.special_id or "", ""))
            if sp_norm and (base_norm in sp_norm or (len(sp_norm) >= 3 and sp_norm in base_norm)):
                sp_matches.append(ep)
        return sp_matches

    for (m_num, base_norm), vm_pairs in monthly_groups.items():
        month_eps = all_eps_by_month.get(m_num, [])
        all_matching_eps = _find_matching_eps(month_eps, base_norm)

        # Cross-month special expansion when month M has zero direct matches OR all month-M matches are already covered
        # and an adjacent month shares the same multi-episode Special with uncovered episodes (e.g. Dec '파퀴아오 4편' -> Jan e552).
        prev_m = 12 if m_num == 1 else m_num - 1
        next_m = 1 if m_num == 12 else m_num + 1
        adj_pool = all_eps_by_month.get(prev_m, []) + all_eps_by_month.get(next_m, [])
        expanded_from_covered = False
        if not all_matching_eps:
            adj_matches = _find_matching_eps(adj_pool, base_norm)
            adj_sp_ids = {ep.special_id for ep in adj_matches if ep.special_id}
            if len(adj_sp_ids) == 1 or len({ep.air_date[:4] for ep in adj_matches}) == 1:
                all_matching_eps = adj_matches
        elif not any(ep.episode_id in uncovered_ep_ids for ep in all_matching_eps):
            base_sp_ids = {ep.special_id for ep in all_matching_eps if ep.special_id}
            if base_sp_ids:
                # Require direct episode title match (Pass 1) on adjacent-month spillover so co-special arcs
                # (e.g. 11월 식객특집 -> 12월 악마는 구리다 / 굿바이 뉴욕) never cross-contaminate.
                adj_matches = [
                    ep
                    for ep in _find_matching_eps(adj_pool, base_norm, allow_special_fallback=False)
                    if ep.special_id in base_sp_ids
                    and ep.episode_id in uncovered_ep_ids
                    and any(
                        abs((date.fromisoformat(ep.air_date) - date.fromisoformat(b_ep.air_date)).days) <= 35
                        for b_ep in all_matching_eps
                    )
                ]
                if adj_matches:
                    all_matching_eps = sorted(all_matching_eps + adj_matches, key=lambda e: e.global_number)
                    expanded_from_covered = True

        if not all_matching_eps:
            continue

        all_matching_eps.sort(key=lambda e: e.global_number)
        # Disambiguate if multiple different years matched in same month (e.g. 수능특집 2006 vs 2011, 무한택배 2011 vs 2012, 무한뉴스)
        if len({ep.air_date[:4] for ep in all_matching_eps}) > 1:
            by_yr: dict[str, list[Episode]] = defaultdict(list)
            for ep in all_matching_eps:
                by_yr[ep.air_date[:4]].append(ep)
            sample_title = vm_pairs[0][0]["title"]
            yr_mentions = re.findall(r"(20(?:0[5-9]|1[0-8]))", sample_title)
            yr_scores = []
            for yr, yr_eps in by_yr.items():
                unc_cnt = sum(1 for e in yr_eps if e.episode_id in uncovered_ep_ids)
                sim_best = max(_corner_aware_similarity(base_norm, e, special_titles_by_id.get(e.special_id or "", "")) for e in yr_eps)
                kw_hits = sum(1 for g in yr_eps[0].guests if g in sample_title)
                yr_bonus = 0
                if base_norm == "무한익스프레스":
                    yr_bonus = 2 if yr == "2011" else 0
                elif yr_mentions:
                    if yr in yr_mentions:
                        yr_bonus = 3
                    elif any(k in sample_title for k in ("달력", "수능")) and str(int(yr) + 1) in yr_mentions:
                        yr_bonus = 2
                syn_hits = sum(
                    1
                    for e in yr_eps
                    for tok in HANGUL_TOKEN_RE.findall(e.synopsis_ko)
                    if tok not in FUZZY_STOPWORDS and len(tok) >= 2 and tok in sample_title
                )
                yr_scores.append((yr_bonus, kw_hits, syn_hits, round(sim_best, 3), unc_cnt, -int(yr), yr_eps))
            yr_scores.sort(reverse=True)
            all_matching_eps = yr_scores[0][-1]

        if not any(ep.episode_id in uncovered_ep_ids for ep in all_matching_eps):
            for vm, _ in vm_pairs:
                vm["matched_episode_id"] = None
                vm["excluded_reason"] = "dedup_superseded_by_ollkeul"
            continue

        if len(all_matching_eps) == 1:
            ep = all_matching_eps[0]
            has_num_hint = any(h is not None and h >= 2 for _, h in vm_pairs)
            sorted_pairs = sorted(vm_pairs, key=lambda p: _monthly_vm_order_key(p, has_num_hint))
            used_p: set[int] = set()
            next_p = 1
            for vm, _ in sorted_pairs:
                p_idx = vm["part_index"] if vm["part_index"] is not None else next_p
                while p_idx in used_p or p_idx < next_p:
                    p_idx = next_p
                used_p.add(p_idx)
                next_p = p_idx + 1
                _commit_or_supersede_monthly(vm, ep, p_idx, 0.88, "monthly_prefix_plus_title")
            continue

        # Multi-episode special: match against ALL episodes in all_matching_eps first (never spill covered-episode cuts!)
        distinct_hints = {h for _, h in vm_pairs if h is not None}
        if len(distinct_hints) == 1 and len(vm_pairs) >= 2 and all(h is not None for _, h in vm_pairs):
            vm_pairs = [(vm, None) for vm, _ in vm_pairs]

        # Snapshot existing non-monthly dated 올끌 candidates for part/corner anchoring
        dated_cands_by_ep: dict[str, list[dict[str, Any]]] = {}
        for ep in all_matching_eps:
            dated_cands_by_ep[ep.episode_id] = [
                c
                for c in ollkeul_candidates_by_ep.get(ep.episode_id, [])
                if not str(c.get("match_reason") or "").startswith("monthly_")
            ]

        remaining_pairs: list[tuple[dict[str, Any], int | None]] = []
        anchored_ep_ids: set[str] = set()
        per_ep_part_counter: dict[str, int] = defaultdict(int)
        has_any_hint = any(h is not None for _, h in vm_pairs)

        # 1) Explicit episode-index hints (e.g. '산타 아카데미 2')
        if has_any_hint:
            valid_hints = [h for _, h in vm_pairs if h is not None and 1 <= h <= len(all_matching_eps)]
            if len(valid_hints) == sum(1 for _, h in vm_pairs if h is not None):
                for vm, hint in sorted(vm_pairs, key=_monthly_vm_order_key):
                    if hint is None:
                        if 1 not in valid_hints and any(h == 2 for h in valid_hints):
                            hint = 1
                        else:
                            remaining_pairs.append((vm, hint))
                            continue
                    target_ep = all_matching_eps[hint - 1]
                    per_ep_part_counter[target_ep.episode_id] += 1
                    p_idx = vm["part_index"] if vm["part_index"] is not None else per_ep_part_counter[target_ep.episode_id]
                    _commit_or_supersede_monthly(vm, target_ep, p_idx, 0.85, "monthly_prefix_plus_title")
                    anchored_ep_ids.add(target_ep.episode_id)
            else:
                remaining_pairs = list(vm_pairs)
        else:
            remaining_pairs = list(vm_pairs)

        # 2) Anchor monthly cuts to matching dated 올끌 episodes (same quote + same/contiguous part_index)
        #    and anchor covered '(N)' episodes by part_index (e.g. 퍼펙트센스 1·2편, 식스맨 4편, 곡 작업 2편, 100회 1편)
        still_remaining: list[tuple[dict[str, Any], int | None]] = []
        for vm, hint in sorted(remaining_pairs, key=_monthly_vm_order_key):
            vm_qs = [q for q, _, _ in _extract_quoted_segments(vm["title"])]
            vm_q = vm_qs[-1] if vm_qs else vm["title"]
            p_idx = vm["part_index"]
            matched_dated_ep: Episode | None = None

            if p_idx is not None:
                exact_dated_eps: list[Episode] = []
                adj_dated_eps: list[Episode] = []
                for ep in all_matching_eps:
                    dcands = dated_cands_by_ep[ep.episode_id]
                    if not dcands:
                        continue
                    same_corner_parts: list[int] = []
                    for dc in dcands:
                        d_qs = [q for q, _, _ in _extract_quoted_segments(dc["title"])]
                        d_q = d_qs[-1] if d_qs else dc["title"]
                        if _title_similarity(vm_q, d_q) >= 0.70 or _normalize_match_text(vm_q) == _normalize_match_text(d_q):
                            if dc["part_index"] is not None:
                                same_corner_parts.append(dc["part_index"])
                    if p_idx in same_corner_parts:
                        exact_dated_eps.append(ep)
                    elif same_corner_parts and (min(same_corner_parts) - 1 <= p_idx <= max(same_corner_parts) + 1):
                        adj_dated_eps.append(ep)

                if len(exact_dated_eps) == 1:
                    matched_dated_ep = exact_dated_eps[0]
                elif len(adj_dated_eps) == 1:
                    matched_dated_ep = adj_dated_eps[0]
                elif not exact_dated_eps and not adj_dated_eps:
                    num_eps = [ep for ep in all_matching_eps if f"({p_idx})" in ep.title_ko]
                    if len(num_eps) == 1 and num_eps[0].episode_id not in uncovered_ep_ids:
                        matched_dated_ep = num_eps[0]

            if matched_dated_ep is not None:
                # If the dated candidate(s) on matched_dated_ep already cover this exact (corner, part_index),
                # mark the undated [N月의 무도] re-upload as superseded instead of bumping part_index.
                existing_same_slot = False
                if p_idx is not None:
                    for dc in dated_cands_by_ep.get(matched_dated_ep.episode_id, []):
                        if dc.get("part_index") != p_idx:
                            continue
                        d_qs = [q for q, _, _ in _extract_quoted_segments(dc["title"])]
                        d_q = d_qs[-1] if d_qs else ""
                        if d_q and (
                            _title_similarity(vm_q, d_q) >= 0.70
                            or _normalize_match_text(vm_q) == _normalize_match_text(d_q)
                        ):
                            existing_same_slot = True
                            break
                if existing_same_slot:
                    vm["matched_episode_id"] = None
                    vm["excluded_reason"] = "dedup_superseded_by_ollkeul"
                else:
                    per_ep_part_counter[matched_dated_ep.episode_id] += 1
                    _commit_or_supersede_monthly(
                        vm,
                        matched_dated_ep,
                        p_idx if p_idx is not None else per_ep_part_counter[matched_dated_ep.episode_id],
                        0.84,
                        "monthly_dated_part_anchor",
                    )
                anchored_ep_ids.add(matched_dated_ep.episode_id)
            else:
                still_remaining.append((vm, hint))

        # Target episodes that remain open (not covered by dated 올끌 and not just anchored with a duplicate)
        rem_open_eps = [
            ep for ep in all_matching_eps
            if ep.episode_id in uncovered_ep_ids and ep.episode_id not in anchored_ep_ids
        ]
        # Allow adding parts onto an uncovered episode that has dated partial coverage (e.g. e423, e101, e255)
        if not rem_open_eps:
            rem_open_eps = [ep for ep in all_matching_eps if ep.episode_id in uncovered_ep_ids]
        if not still_remaining or not rem_open_eps:
            for vm, _ in still_remaining:
                vm["matched_episode_id"] = None
                vm["excluded_reason"] = "dedup_superseded_by_ollkeul"
            continue

        # Guard against high part_index (>= 3) from covered month M spilling backward onto an earlier M-1 episode (e.g. 4월 웨딩싱어즈 3편 -> 3월 e473)
        if expanded_from_covered:
            covered_m_eps = [
                ep
                for ep in all_matching_eps
                if ep.episode_id not in uncovered_ep_ids and int(ep.air_date.split("-")[1]) == m_num
            ]
            if covered_m_eps and all(
                ep.global_number < min(ce.global_number for ce in covered_m_eps)
                for ep in rem_open_eps
            ):
                kept_rem: list[tuple[dict[str, Any], int | None]] = []
                for vm, hint in still_remaining:
                    if vm.get("part_index") is not None and vm["part_index"] >= 3:
                        vm["matched_episode_id"] = None
                        vm["excluded_reason"] = "dedup_superseded_by_ollkeul"
                    else:
                        kept_rem.append((vm, hint))
                still_remaining = kept_rem
                if not still_remaining:
                    continue

        sorted_rem = sorted(still_remaining, key=_monthly_vm_order_key)

        # 3) Handle trailing '최종편' + monotonic split when n_vids > k_eps (e.g. 스피드 레이서 4·5·6·최종편 -> e386, e387, e388)
        if len(sorted_rem) > len(rem_open_eps) and len(rem_open_eps) >= 2 and _is_monthly_final_part(sorted_rem[-1][0]):
            final_vm, _ = sorted_rem.pop()
            final_ep = rem_open_eps.pop()
            _commit_or_supersede_monthly(final_vm, final_ep, 1, 0.84, "monthly_special_sequential_part")
            anchored_ep_ids.add(final_ep.episode_id)

        n_vids = len(sorted_rem)
        k_eps = len(rem_open_eps)
        if n_vids == k_eps:
            for (vm, _), ep in zip(sorted_rem, rem_open_eps):
                p_idx = vm["part_index"] if vm["part_index"] is not None else 1
                _commit_or_supersede_monthly(vm, ep, p_idx, 0.82, "monthly_special_sequential_part")
        elif n_vids > k_eps:
            best_assignment: list[tuple[dict[str, Any], Episode]] | None = None
            if k_eps == 2:
                best_score = (-1.0, -1)
                for split_i in range(1, n_vids):
                    grp0 = sorted_rem[:split_i]
                    grp1 = sorted_rem[split_i:]
                    s0 = sum(
                        _title_similarity(vm["title"], rem_open_eps[0].title_ko)
                        + (0.5 if vm["part_index"] is not None and f"({vm['part_index']})" in rem_open_eps[0].title_ko else 0.0)
                        for vm, _ in grp0
                    )
                    s1 = sum(
                        _title_similarity(vm["title"], rem_open_eps[1].title_ko)
                        + (0.5 if vm["part_index"] is not None and f"({vm['part_index']})" in rem_open_eps[1].title_ko else 0.0)
                        for vm, _ in grp1
                    )
                    for kw_tok in HANGUL_TOKEN_RE.findall(rem_open_eps[0].title_ko):
                        if kw_tok not in FUZZY_STOPWORDS and any(kw_tok in vm["title"] for vm, _ in grp0):
                            s0 += 0.35
                    for kw_tok in HANGUL_TOKEN_RE.findall(rem_open_eps[1].title_ko):
                        if kw_tok not in FUZZY_STOPWORDS and any(kw_tok in vm["title"] for vm, _ in grp1):
                            s1 += 0.35
                    cand_score = (round(s0 + s1, 4), -abs(len(grp0) - len(grp1)))
                    if cand_score > best_score:
                        best_score = cand_score
                        best_assignment = [(vm, rem_open_eps[0]) for vm, _ in grp0] + [(vm, rem_open_eps[1]) for vm, _ in grp1]
            if best_assignment is not None:
                ep_offsets: dict[str, int] = defaultdict(int)
                for vm, ep in best_assignment:
                    ep_offsets[ep.episode_id] += 1
                    _commit_or_supersede_monthly(vm, ep, ep_offsets[ep.episode_id], 0.82, "monthly_special_sequential_part")
            elif base_norm == "만약에if" and k_eps >= 2:
                # Score each video against episode synopsis (e.g. 노홍철 편1 -> ep1, 길/박명수 -> ep2, 노홍철 편2 -> ep3)
                whatif_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
                for vm, _ in sorted_rem:
                    v_title = vm["title"]
                    best_whatif_ep: Episode | None = None
                    best_whatif_score = (-1, -1, 0)
                    for e_idx, ep in enumerate(rem_open_eps):
                        syn_hits = sum(
                            1
                            for tok in HANGUL_TOKEN_RE.findall(ep.synopsis_ko)
                            if len(tok) >= 2 and tok not in FUZZY_STOPWORDS and tok in v_title
                        )
                        m_sub = re.search(r"편\s*(\d+)", v_title)
                        sub_num = int(m_sub.group(1)) if m_sub else 1
                        arc_bonus = 0
                        if "노홍철" in v_title and "노홍철" in ep.synopsis_ko:
                            if sub_num == 1 and "시작됩니다" in ep.synopsis_ko:
                                arc_bonus = 5
                            elif sub_num >= 2 and "피날레" in ep.synopsis_ko:
                                arc_bonus = 5
                        elif ("박명수" in v_title and "박명수" in ep.synopsis_ko) or (
                            "우결 길" in v_title and "가상 커플 데이트" in ep.synopsis_ko
                        ):
                            arc_bonus = 5
                        cand_sc = (arc_bonus, syn_hits, -e_idx)
                        if cand_sc > best_whatif_score:
                            best_whatif_score = cand_sc
                            best_whatif_ep = ep
                    if best_whatif_ep is not None:
                        whatif_buckets[best_whatif_ep.episode_id].append(vm)
                for ep in rem_open_eps:
                    bucket = whatif_buckets.get(ep.episode_id, [])
                    bucket.sort(key=lambda c: (int(re.search(r"편\s*(\d+)", c["title"]).group(1)) if re.search(r"편\s*(\d+)", c["title"]) else 1, c["title"]))
                    for p_off, vm in enumerate(bucket, start=1):
                        _commit_or_supersede_monthly(vm, ep, p_off, 0.82, "monthly_special_sequential_part")
            else:
                q_cnt, r_cnt = divmod(n_vids, k_eps)
                cursor = 0
                for ep_i, ep in enumerate(rem_open_eps):
                    take = q_cnt + (1 if ep_i < r_cnt else 0)
                    chunk = sorted_rem[cursor : cursor + take]
                    cursor += take
                    for part_offset, (vm, _) in enumerate(chunk, start=1):
                        _commit_or_supersede_monthly(vm, ep, part_offset, 0.80, "monthly_special_sequential_part")
        elif k_eps == 1:
            ep = rem_open_eps[0]
            for part_offset, (vm, _) in enumerate(sorted_rem, start=1):
                p_idx = vm["part_index"] if vm["part_index"] is not None else part_offset
                _commit_or_supersede_monthly(vm, ep, p_idx, 0.82, "monthly_special_sequential_part")
        elif n_vids < k_eps:
            for vm, _ in sorted_rem:
                p_idx = vm["part_index"]
                if p_idx is not None:
                    matched_ep_by_num = [ep for ep in rem_open_eps if f"({p_idx})" in ep.title_ko]
                    if len(matched_ep_by_num) == 1:
                        _commit_or_supersede_monthly(vm, matched_ep_by_num[0], 1, 0.80, "monthly_special_sequential_part")
                elif n_vids == 1 and rem_open_eps:
                    # Single unnumbered monthly video matching multi-ep opening (e.g. 장사시작, 오프닝, 무도 특별 기획전)
                    ep0 = rem_open_eps[0]
                    v_low = vm["title"].lower()
                    is_open_kw = any(k in v_low for k in ("장사시작", "오프닝", "기획전"))
                    has_zero_ep0 = not ollkeul_candidates_by_ep.get(ep0.episode_id) and all(
                        bool(ollkeul_candidates_by_ep.get(other.episode_id)) for other in rem_open_eps[1:]
                    )
                    if is_open_kw or has_zero_ep0:
                        _commit_or_supersede_monthly(vm, ep0, 1, 0.80, "monthly_special_sequential_part")

    # Rescue undated MBCentertainment videos inside verified curated playlists (e.g., 정총무가 쏜다, 오호츠크 해, 손연재, 못친소)
    curated_pl_titles = {
        str(pl.get("id") or ""): str(pl.get("title") or "")
        for pl in (crawl_data.get("curated_playlists") or [])
        if pl.get("id")
    }
    for vid, vm in video_meta.items():
        if vm["channel_id"] != MBC_ENT_CHANNEL_ID or vm["matched_episode_id"] is not None:
            continue
        if vm["excluded_reason"] != "no_valid_air_date" or not vm["playlist_ids"]:
            continue
        # Try matching via curated playlist title or video title
        best_ep: Episode | None = None
        best_sim = 0.0
        search_texts = [vm["title"]] + [curated_pl_titles.get(pid, "") for pid in vm["playlist_ids"]]
        for ep in episodes:
            sp_t = special_titles_by_id.get(ep.special_id or "", "")
            for st in search_texts:
                if not st:
                    continue
                sim = _corner_aware_similarity(st, ep, sp_t)
                if sim > best_sim:
                    best_sim = sim
                    best_ep = ep
        if best_ep is not None and best_sim >= 0.55:
            vm["matched_episode_id"] = best_ep.episode_id
            vm["match_confidence"] = 0.82
            vm["match_reason"] = "curated_playlist_title_fallback"
            vm["excluded_reason"] = None
            mbc_individual_candidates_by_ep[best_ep.episode_id].append(vm)

    def _extract_corner_quote(title: str) -> str:
        """Extract short corner-name quote, ignoring conversational dialogue quotes with ellipses/sentences."""
        cands = [
            q.strip()
            for q, _, _ in _extract_quoted_segments(title)
            if "…" not in q and "..." not in q and len(q.strip()) <= 20
        ]
        return cands[-1] if cands else ""

    def _is_genuine_cobroadcast_corner(
        w_q: str,
        l_q: str,
        ep: Episode,
        sp_title: str,
    ) -> bool:
        if not w_q or not l_q:
            return False
        w_norm = _normalize_match_text(w_q)
        l_norm = _normalize_match_text(l_q)
        if not w_norm or not l_norm or w_norm == l_norm:
            return False
        if _title_similarity(w_q, l_q) >= 0.3:
            return False
        # Single-corner episodes (e.g. '우리 어디가? (여섯이 네 고향 군산)') can be uploaded under two
        # synonymous corner titles for the SAME arc; suppress duplicate part-slot uploads unless multi-corner.
        is_multi_corner_ep = (
            "/" in ep.title_ko
            or "&" in ep.title_ko
            or ep.episode_id in CO_BROADCAST_CORNERS_BY_EP
        )
        if not is_multi_corner_ep:
            if (
                _corner_aware_similarity(w_q, ep, sp_title) >= 0.45
                and _corner_aware_similarity(l_q, ep, sp_title) >= 0.45
            ):
                return False
        return True

    def _select_channel_parts(
        raw_cands: list[dict[str, Any]],
        ep: Episode,
        sp_title: str,
    ) -> tuple[list[tuple[int, dict[str, Any]]], int]:
        """
        Deduplicate candidates per part_index slot prioritizing episode/special title similarity FIRST
        (above duration_sec), while preserving legitimate distinct-corner co-broadcast segments
        in auxiliary non-colliding part slots sorted cleanly within each corner (1편 -> 2편 -> 3편).
        """
        if not raw_cands:
            return [], 0

        # Preserve distinct-title unnumbered (<300s) standalone MBCentertainment clips sequentially
        mbc_unnum_short = [
            cand
            for cand in raw_cands
            if cand["channel_id"] == MBC_ENT_CHANNEL_ID
            and cand["part_index"] is None
            and cand["duration_sec"] < 300
            and not cand.get("playlist_ids")
        ]
        by_part_slot: dict[int, list[dict[str, Any]]] = defaultdict(list)
        if len(mbc_unnum_short) == len(raw_cands) and len(mbc_unnum_short) >= 2:
            for seq_i, cand in enumerate(sorted(raw_cands, key=lambda c: c["video_id"]), start=1):
                by_part_slot[seq_i].append(cand)
        else:
            for cand in raw_cands:
                slot = cand["part_index"] if cand["part_index"] is not None else 1
                by_part_slot[slot].append(cand)

        def _cand_sort_key(c: dict[str, Any]) -> tuple[int, float, float, int, str]:
            q_str = _extract_corner_quote(c["title"]) or c["title"]
            sim = _corner_aware_similarity(q_str, ep, sp_title)
            has_numbered_seq = (
                1
                if (
                    c["part_index"] is not None
                    and ((c["part_index"] + 1) in by_part_slot or (c["part_index"] - 1) in by_part_slot)
                )
                else 0
            )
            return (-has_numbered_seq, -round(sim, 3), -c["match_confidence"], -c["duration_sec"], c["video_id"])

        chosen_parts: list[tuple[int, dict[str, Any]]] = []
        deferred_corners: list[dict[str, Any]] = []
        removed = 0
        seen_kept_corner_slot: set[tuple[str, int]] = set()

        for slot in sorted(by_part_slot.keys()):
            bucket = by_part_slot[slot]
            bucket.sort(key=_cand_sort_key)
            winner = bucket[0]
            w_q = _extract_corner_quote(winner["title"])
            w_norm = _normalize_match_text(w_q) if w_q else ""
            chosen_parts.append((slot, winner))
            if w_norm:
                seen_kept_corner_slot.add((w_norm, winner["part_index"] or slot))

            if len(bucket) > 1:
                for loser in bucket[1:]:
                    l_q = _extract_corner_quote(loser["title"])
                    l_norm = _normalize_match_text(l_q) if l_q else ""
                    l_slot = loser["part_index"] or slot
                    if (
                        _is_genuine_cobroadcast_corner(w_q, l_q, ep, sp_title)
                        and (l_norm, l_slot) not in seen_kept_corner_slot
                    ):
                        seen_kept_corner_slot.add((l_norm, l_slot))
                        deferred_corners.append(loser)
                    else:
                        removed += 1
                        loser["excluded_reason"] = "dedup_superseded_in_part_slot"

        def _reorder_multicorner_parts(
            parts_list: list[tuple[int, dict[str, Any]]],
            target_ep: Episode,
        ) -> list[tuple[int, dict[str, Any]]]:
            if len(parts_list) < 2 or "/" not in target_ep.title_ko:
                return parts_list
            corners = [seg.strip() for seg in target_ep.title_ko.split("/") if seg.strip()]
            if len(corners) < 2:
                return parts_list
            corner_aliases = {
                "뚱보이사가는날": "형돈아이사하자",
                "정준하속아주길바래": "정준하생일몰래카메라",
                "우린자연인이다": "자연인",
                "히트다히트": "분쟁조정위원회",
                "tv특강": "한국사tv특강",
                "프로레슬링": "wm7",
                "와이키키브라더스": "하와이",
                "위기안전대책본부": "위기대응본부",
                "개그동아리mt": "개그학개론",
            }

            def _corner_idx_for_part(c: dict[str, Any]) -> int | None:
                quotes = [q for q, _, _ in _extract_quoted_segments(c["title"])]
                for m_unc in re.finditer(r"[‘“\"']([^’”\"'\n]{2,50}?)[’”\"']", c["title"]):
                    txt = m_unc.group(1).strip()
                    if txt and txt not in quotes:
                        quotes.append(txt)
                if not quotes:
                    quotes = [c["title"]]
                best_idx: int | None = None
                best_sc = 0.0
                second_sc = 0.0
                for raw_q in quotes:
                    q_variants = [raw_q]
                    if ":" in raw_q:
                        q_variants.append(raw_q.split(":", 1)[0].strip())
                    for q in q_variants:
                        q_norm = _normalize_match_text(q)
                        q_norm = corner_aliases.get(q_norm, q_norm)
                        cur_scores: list[tuple[int, float]] = []
                        for idx, corner_raw in enumerate(corners):
                            c_base = re.sub(r"\([^)]*\)", "", corner_raw).strip()
                            c_norm = _normalize_match_text(c_base)
                            sc = _title_similarity(q, c_base)
                            if q_norm and c_norm and (q_norm in c_norm or c_norm in q_norm):
                                sc = max(sc, 0.90)
                            cur_scores.append((idx, sc))
                        cur_scores.sort(key=lambda x: x[1], reverse=True)
                        if cur_scores and cur_scores[0][1] > best_sc:
                            best_sc = cur_scores[0][1]
                            best_idx = cur_scores[0][0]
                            second_sc = cur_scores[1][1] if len(cur_scores) > 1 else 0.0
                if best_idx is not None and best_sc >= 0.45 and (best_sc - second_sc) >= 0.15:
                    return best_idx
                return None

            tagged = [
                (orig_pos, slot, cand, _corner_idx_for_part(cand))
                for orig_pos, (slot, cand) in enumerate(parts_list)
            ]
            matched_corners = {t[3] for t in tagged if t[3] is not None}
            if len(matched_corners) < 2:
                return parts_list
            ordered = sorted(
                tagged,
                key=lambda t: (t[3] if t[3] is not None else len(corners), t[1], t[0]),
            )
            if [t[0] for t in ordered] == [t[0] for t in tagged]:
                return parts_list
            return [(new_idx, t[2]) for new_idx, t in enumerate(ordered, start=1)]

        if not deferred_corners:
            chosen_parts.sort(key=lambda pair: (pair[0], -pair[1]["duration_sec"], pair[1]["video_id"]))
            return _reorder_multicorner_parts(chosen_parts, ep), removed

        # Group any corner appearing in deferred_corners together with its winning parts in chosen_parts
        # so multi-part co-broadcast corners never invert (e.g. 2편/3편 before 1편).
        deferred_corner_norms: list[str] = []
        for dc in deferred_corners:
            dn = _normalize_match_text(_extract_corner_quote(dc["title"]))
            if dn and dn not in deferred_corner_norms:
                deferred_corner_norms.append(dn)
        deferred_norm_set = set(deferred_corner_norms)

        primary_parts: list[tuple[int, dict[str, Any]]] = []
        grouped_deferred: dict[str, list[dict[str, Any]]] = {k: [] for k in deferred_corner_norms}
        for slot, c in chosen_parts:
            cn = _normalize_match_text(_extract_corner_quote(c["title"]))
            if cn in deferred_norm_set:
                grouped_deferred[cn].append(c)
            else:
                primary_parts.append((slot, c))
        for dc in deferred_corners:
            dn = _normalize_match_text(_extract_corner_quote(dc["title"]))
            if dn in grouped_deferred:
                grouped_deferred[dn].append(dc)

        primary_parts.sort(key=lambda pair: (pair[0], -pair[1]["duration_sec"], pair[1]["video_id"]))
        # Re-pack primary_parts into contiguous 1..k slots only when parts were pulled out, keeping original order
        used_slots: set[int] = set()
        rebuilt: list[tuple[int, dict[str, Any]]] = []
        next_slot = 1
        for orig_slot, c in primary_parts:
            if len(primary_parts) == len(chosen_parts):
                s_idx = orig_slot
            else:
                s_idx = orig_slot if orig_slot not in used_slots else next_slot
            used_slots.add(s_idx)
            rebuilt.append((s_idx, c))
            next_slot = max(used_slots) + 1

        next_aux = (max(used_slots) + 1) if used_slots else 1
        for corner_key in deferred_corner_norms:
            corner_list = grouped_deferred.get(corner_key, [])
            corner_list.sort(
                key=lambda c: (
                    c["part_index"] if c["part_index"] is not None else 999,
                    -c["duration_sec"],
                    c["video_id"],
                )
            )
            for aux_cand in corner_list:
                while next_aux in used_slots:
                    next_aux += 1
                used_slots.add(next_aux)
                rebuilt.append((next_aux, aux_cand))
                next_aux += 1

        rebuilt.sort(key=lambda pair: (pair[0], -pair[1]["duration_sec"], pair[1]["video_id"]))
        return _reorder_multicorner_parts(rebuilt, ep), removed

    # Match each canonical episode deterministically
    dedup_removed_total = 0
    adopted_mbc_playlists: list[PlaylistEntry] = []

    for ep in episodes:
        sp_title = special_titles_by_id.get(ep.special_id or "", "")
        mbc_pl_cands = mbc_playlists_by_date.get(ep.air_date, [])
        best_mbc_pl = mbc_pl_cands[0] if mbc_pl_cands else None
        mbc_pl_seg_vids = {seg["video_id"] for pl in mbc_pl_cands for seg in pl["segments"]}

        raw_mbc_ind_cands = [
            c
            for c in mbc_individual_candidates_by_ep.get(ep.episode_id, [])
            if c["video_id"] not in mbc_pl_seg_vids
        ]

        chosen_oll_parts, oll_dup_removed = _select_channel_parts(
            ollkeul_candidates_by_ep.get(ep.episode_id, []), ep, sp_title
        )
        chosen_yet_parts, yet_dup_removed = _select_channel_parts(
            yetdeu_candidates_by_ep.get(ep.episode_id, []), ep, sp_title
        )
        chosen_mbc_ind_parts, mbc_ind_dup_removed = _select_channel_parts(
            raw_mbc_ind_cands, ep, sp_title
        )
        ep_dedup_removed = oll_dup_removed + yet_dup_removed + mbc_ind_dup_removed

        oll_total_dur = sum(c["duration_sec"] for _, c in chosen_oll_parts)
        yet_total_dur = sum(c["duration_sec"] for _, c in chosen_yet_parts)
        mbc_ind_total_dur = sum(c["duration_sec"] for _, c in chosen_mbc_ind_parts)

        # Availability ranking (SPEC §3.2.3):
        # 1. 올끌 full -> 2. MBCentertainment segmented -> 3. 옛드 full -> 4. 올끌 partial -> 5. 옛드 partial -> 6. MBC curated partial/full
        is_oll_full = _is_season_aware_full(ep, chosen_oll_parts, oll_total_dur)
        is_yet_full = _is_season_aware_full(ep, chosen_yet_parts, yet_total_dur)
        is_oll_partial = bool(
            chosen_oll_parts
            and not is_oll_full
            and (oll_total_dur >= 300 or len(chosen_oll_parts) >= 2)
        )
        is_yet_partial = bool(
            chosen_yet_parts
            and not is_yet_full
            and (yet_total_dur >= 300 or len(chosen_yet_parts) >= 2)
        )
        is_mbc_ind_valid = bool(
            chosen_mbc_ind_parts
            and (mbc_ind_total_dur >= 300 or len(chosen_mbc_ind_parts) >= 2)
        )

        def _supersede_unused(chosen: list[tuple[int, dict[str, Any]]], reason: str) -> None:
            nonlocal ep_dedup_removed
            if chosen:
                ep_dedup_removed += len(chosen)
                for _, c in chosen:
                    video_meta[c["video_id"]]["excluded_reason"] = reason

        def _build_parts_and_assign(
            chosen: list[tuple[int, dict[str, Any]]],
            ep_tier: CanonicalTier,
        ) -> list[YouTubePart]:
            parts_out: list[YouTubePart] = []
            for slot, c in chosen:
                vid = c["video_id"]
                video_meta[vid]["tier"] = ep_tier
                video_meta[vid]["matched_episode_id"] = ep.episode_id
                video_meta[vid]["excluded_reason"] = None
                parts_out.append(
                    YouTubePart(
                        video_id=vid,
                        part_index=slot,
                        title=c["title"],
                        channel_id=c["channel_id"],
                        channel_name=c["channel_name"],
                        duration_sec=c["duration_sec"],
                        tier=ep_tier,
                        match_confidence=c["match_confidence"],
                        match_reason=c["match_reason"],
                    )
                )
            return parts_out

        if is_oll_full:
            is_single_full = len(chosen_oll_parts) == 1 and chosen_oll_parts[0][1]["part_index"] is None
            ep_tier = (
                CanonicalTier.ORIGINAL_SINGLE_FULL
                if is_single_full
                else CanonicalTier.ORIGINAL_FULL_PART
            )
            yt_parts = _build_parts_and_assign(chosen_oll_parts, ep_tier)
            if best_mbc_pl is not None:
                ep_dedup_removed += len(best_mbc_pl["segments"])
                for seg in best_mbc_pl["segments"]:
                    video_meta[seg["video_id"]]["excluded_reason"] = "dedup_superseded_by_ollkeul"
            _supersede_unused(chosen_yet_parts, "dedup_superseded_by_ollkeul")
            _supersede_unused(chosen_mbc_ind_parts, "dedup_superseded_by_ollkeul")

            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.FULL_AVAILABLE,
                canonical_tier=ep_tier,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        elif best_mbc_pl is not None and (
            not chosen_oll_parts or best_mbc_pl["total_duration_sec"] > oll_total_dur
        ):
            _supersede_unused(chosen_oll_parts, "dedup_superseded_by_segmented_playlist")
            _supersede_unused(chosen_yet_parts, "dedup_superseded_by_segmented_playlist")
            if len(mbc_pl_cands) > 1:
                ep_dedup_removed += sum(len(p["segments"]) for p in mbc_pl_cands[1:])

            segs = list(best_mbc_pl["segments"])
            segs.sort(
                key=lambda s: (
                    s["part_index"] if s["part_index"] is not None else s["_fallback_idx"],
                    -s["duration_sec"],
                    s["video_id"],
                )
            )
            seg_parts: list[YouTubePart] = []
            used_indices: set[int] = set()
            next_seq = 1
            seg_vids_set: set[str] = set()
            for s in segs:
                cand_idx = s["part_index"] if s["part_index"] is not None else s["_fallback_idx"]
                while cand_idx in used_indices or cand_idx < next_seq:
                    cand_idx = next_seq
                used_indices.add(cand_idx)
                next_seq = cand_idx + 1
                seg_vids_set.add(s["video_id"])

                vm = video_meta[s["video_id"]]
                vm["tier"] = CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST
                vm["matched_episode_id"] = ep.episode_id
                vm["part_index"] = cand_idx
                vm["match_confidence"] = 0.95
                vm["excluded_reason"] = None

                seg_parts.append(
                    YouTubePart(
                        video_id=s["video_id"],
                        part_index=cand_idx,
                        title=s["title"],
                        channel_id=s["channel_id"],
                        channel_name=s["channel_name"],
                        duration_sec=s["duration_sec"],
                        tier=CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST,
                        match_confidence=0.95,
                        match_reason="mbc_segmented_episode_playlist",
                    )
                )

            for _, c in chosen_mbc_ind_parts:
                if c["video_id"] not in seg_vids_set:
                    ep_dedup_removed += 1
                    video_meta[c["video_id"]]["excluded_reason"] = "dedup_superseded_by_segmented_playlist"

            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.SEGMENTED_ONLY,
                canonical_tier=CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST,
                episode_playlist_id=best_mbc_pl["playlist_id"],
                special_playlist_id=None,
                parts=seg_parts,
                dedup_removed_count=ep_dedup_removed,
            )

            adopted_mbc_playlists.append(
                PlaylistEntry(
                    playlist_id=best_mbc_pl["playlist_id"],
                    title=best_mbc_pl["title"],
                    channel_id=MBC_ENT_CHANNEL_ID,
                    channel_name="MBCentertainment",
                    kind=PlaylistKind.OFFICIAL_EPISODE_SEGMENTED,
                    verified_official_only=True,
                    special_id=None,
                    episode_id=ep.episode_id,
                    video_ids=[p.video_id for p in seg_parts],
                    item_count=len(seg_parts),
                    total_duration_sec=sum(p.duration_sec for p in seg_parts),
                )
            )

        elif is_yet_full:
            is_single_full = len(chosen_yet_parts) == 1 and chosen_yet_parts[0][1]["part_index"] is None
            ep_tier = (
                CanonicalTier.ORIGINAL_SINGLE_FULL
                if is_single_full
                else CanonicalTier.ORIGINAL_FULL_PART
            )
            yt_parts = _build_parts_and_assign(chosen_yet_parts, ep_tier)
            _supersede_unused(chosen_oll_parts, "dedup_superseded_by_yetdeu")
            _supersede_unused(chosen_mbc_ind_parts, "dedup_superseded_by_yetdeu")

            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.FULL_AVAILABLE,
                canonical_tier=ep_tier,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        elif (
            is_mbc_ind_valid
            and not all(c["duration_sec"] < 300 for _, c in chosen_mbc_ind_parts)
            and _is_season_aware_full(ep, chosen_mbc_ind_parts, mbc_ind_total_dur)
            and mbc_ind_total_dur > max(oll_total_dur, yet_total_dur)
        ):
            yt_parts = _build_parts_and_assign(chosen_mbc_ind_parts, CanonicalTier.ORIGINAL_FULL_PART)
            _supersede_unused(chosen_oll_parts, "dedup_superseded_cross_source")
            _supersede_unused(chosen_yet_parts, "dedup_superseded_cross_source")
            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.FULL_AVAILABLE,
                canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        elif is_oll_partial:
            yt_parts = _build_parts_and_assign(chosen_oll_parts, CanonicalTier.ORIGINAL_FULL_PART)
            _supersede_unused(chosen_yet_parts, "dedup_superseded_by_ollkeul")
            _supersede_unused(chosen_mbc_ind_parts, "dedup_superseded_by_ollkeul")
            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.PARTIAL_AVAILABLE,
                canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        elif is_yet_partial:
            yt_parts = _build_parts_and_assign(chosen_yet_parts, CanonicalTier.ORIGINAL_FULL_PART)
            _supersede_unused(chosen_oll_parts, "dedup_superseded_by_yetdeu")
            _supersede_unused(chosen_mbc_ind_parts, "dedup_superseded_by_yetdeu")
            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.PARTIAL_AVAILABLE,
                canonical_tier=CanonicalTier.ORIGINAL_FULL_PART,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        elif is_mbc_ind_valid:
            is_mbc_short_clips = all(c["duration_sec"] < 300 for _, c in chosen_mbc_ind_parts)
            is_mbc_full = (
                not is_mbc_short_clips
                and (mbc_ind_total_dur >= 1800 or (len(chosen_mbc_ind_parts) >= 2 and mbc_ind_total_dur >= 1500))
            )
            mbc_ind_tier = (
                CanonicalTier.ORIGINAL_SEGMENTED_PLAYLIST
                if is_mbc_short_clips
                else CanonicalTier.ORIGINAL_FULL_PART
            )
            ep_status = (
                AvailabilityStatus.SEGMENTED_ONLY
                if (is_mbc_short_clips and mbc_ind_total_dur >= 1500)
                else (AvailabilityStatus.FULL_AVAILABLE if is_mbc_full else AvailabilityStatus.PARTIAL_AVAILABLE)
            )
            yt_parts = _build_parts_and_assign(chosen_mbc_ind_parts, mbc_ind_tier)
            _supersede_unused(chosen_oll_parts, "dedup_superseded_cross_source")
            _supersede_unused(chosen_yet_parts, "dedup_superseded_cross_source")
            ep.youtube = EpisodeYouTubeInfo(
                availability_status=ep_status,
                canonical_tier=mbc_ind_tier,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=yt_parts,
                dedup_removed_count=ep_dedup_removed,
            )

        else:
            # Any single <300s clip is downgraded to unavailable (excluded_reason set)
            for chosen_grp in (chosen_oll_parts, chosen_yet_parts, chosen_mbc_ind_parts):
                for _, c in chosen_grp:
                    video_meta[c["video_id"]]["excluded_reason"] = "short_clip_under_300s"
                    video_meta[c["video_id"]]["matched_episode_id"] = None
                    video_meta[c["video_id"]]["tier"] = CanonicalTier.UNAVAILABLE

            ep.youtube = EpisodeYouTubeInfo(
                availability_status=AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE,
                canonical_tier=CanonicalTier.UNAVAILABLE,
                episode_playlist_id=None,
                special_playlist_id=None,
                parts=[],
                dedup_removed_count=ep_dedup_removed,
            )

        dedup_removed_total += ep_dedup_removed

    # HARD 1:1 CONSISTENCY INVARIANT:
    # youtube_catalog.json matched_episode_id != None IFF video_id is in episodes[matched_episode_id].youtube.parts
    canonical_ep_by_vid: dict[str, str] = {}
    canonical_part_idx_by_vid: dict[str, int] = {}
    for ep in episodes:
        if ep.youtube.parts:
            ep.thumbnail_url = ep.youtube.parts[0].thumbnail_url
            ep.hq_thumbnail_url = ep.youtube.parts[0].hq_thumbnail_url
        else:
            ep.thumbnail_url = None
            ep.hq_thumbnail_url = None
        for p in ep.youtube.parts:
            canonical_ep_by_vid[p.video_id] = ep.episode_id
            canonical_part_idx_by_vid[p.video_id] = p.part_index

    for vid, vm in video_meta.items():
        if vid in canonical_ep_by_vid:
            vm["matched_episode_id"] = canonical_ep_by_vid[vid]
            vm["excluded_reason"] = None
        else:
            if vm["matched_episode_id"] is not None:
                vm["matched_episode_id"] = None
                if vm["excluded_reason"] is None:
                    vm["excluded_reason"] = "dedup_superseded_cross_source"

    # Verify and index curated & official special playlists -> link to Special.playlist_id
    all_playlists: list[PlaylistEntry] = list(adopted_mbc_playlists)
    seen_pl_ids: set[str] = {pl.playlist_id for pl in all_playlists}

    # Helper to match a verified playlist to a multi-episode Special
    multi_specials = [sp for sp in specials if sp.episode_count >= 2]
    sp_ep_id_sets = {sp.special_id: set(sp.episode_ids) for sp in multi_specials}
    sp_allowed_lead_sets = {
        sp.special_id: (
            set(sp.episode_ids)
            | ({sp.entry_episode_id} if sp.entry_episode_id else set())
        )
        for sp in multi_specials
    }
    sp_years_map = {
        sp.special_id: {
            episodes_by_id[eid].air_date[:4]
            for eid in sp.episode_ids
            if eid in episodes_by_id
        }
        for sp in multi_specials
    }
    sp_months = {
        sp.special_id: {
            int(episodes_by_id[eid].air_date.split("-")[1])
            for eid in sp.episode_ids
            if eid in episodes_by_id
        }
        for sp in multi_specials
    }

    def _compute_pl_sp_title_sim(pl_title: str, sp: Special) -> float:
        sp_base = re.sub(r"\([^)]*\)", "", sp.title_ko).strip()
        pl_norm, _ = _split_monthly_quote_and_ep_hint(pl_title)
        sp_norm, _ = _split_monthly_quote_and_ep_hint(sp_base)
        raw_sp_norm = _normalize_match_text(sp.title_ko)
        alias_sim = 0.0
        if pl_norm and sp_norm:
            if pl_norm == sp_norm or pl_norm == raw_sp_norm:
                alias_sim = 1.0
            elif len(pl_norm) >= 2 and (
                pl_norm in sp_norm or sp_norm in pl_norm or pl_norm in raw_sp_norm or raw_sp_norm in pl_norm
            ):
                denom = max(len(pl_norm), min(len(sp_norm), len(raw_sp_norm)) or len(sp_norm))
                alias_sim = max(0.75, min(len(pl_norm), len(sp_norm)) / max(1, denom))
        dice_sim = 0.0
        pl_c = _normalize_match_text(pl_title)
        sp_c = _normalize_match_text(sp_base)
        if len(pl_c) >= 4 and len(sp_c) >= 4:
            bg_a = {pl_c[i : i + 2] for i in range(len(pl_c) - 1)}
            bg_b = {sp_c[i : i + 2] for i in range(len(sp_c) - 1)}
            if bg_a and bg_b:
                dice_sim = 0.85 * (2 * len(bg_a & bg_b)) / (len(bg_a) + len(bg_b))
        return max(
            _title_similarity(pl_title, sp.title_ko),
            _title_similarity(pl_title, sp_base),
            alias_sim,
            dice_sim,
        )

    def _evaluate_playlist_for_specials(
        pl_id: str,
        pl_title: str,
        video_ids: list[str],
    ) -> tuple[str | None, float]:
        if pl_id == "PLmoHGB_WydFE2lzdXaJnflrxODXeF6KYX" and "sp-pd-special-force" in specials_by_id:
            return "sp-pd-special-force", 1000.0

        # Reject obvious multi-topic compilation playlists (e.g., Mudoplaylist)
        if "mudoplaylist" in pl_title.lower():
            return None, -1.0

        pl_ep_ids: list[str] = []
        pl_video_months: set[int] = set()
        for vid in video_ids:
            ep_id = canonical_ep_by_vid.get(vid)
            vm = video_meta.get(vid)
            if not ep_id and vm:
                ep_id = vm["matched_episode_id"]
            if not ep_id and vm and vm["parsed_air_date"] and vm["parsed_air_date"] in episodes_by_date:
                ep_id = episodes_by_date[vm["parsed_air_date"]].episode_id
            if ep_id:
                pl_ep_ids.append(ep_id)
            elif vm:
                m_mo = MONTHLY_MUDO_RE.search(vm["title"])
                if m_mo:
                    pl_video_months.add(int(m_mo.group(1)))

        pl_ep_set = set(pl_ep_ids)
        total_matched_vids = len(pl_ep_ids)
        lead_eps = pl_ep_ids[:2]
        pl_years = {
            episodes_by_id[eid].air_date[:4]
            for eid in pl_ep_set
            if eid in episodes_by_id
        }

        # Reject multi-year compilation playlists labeled "모음"
        if "모음" in pl_title and len(pl_years) > 1:
            return None, -1.0

        best_sp_id: str | None = None
        best_score = -1.0

        for sp in multi_specials:
            sp_eps = sp_ep_id_sets[sp.special_id]
            overlap_eps = pl_ep_set & sp_eps
            overlap_vid_count = sum(1 for eid in pl_ep_ids if eid in sp_eps)
            title_sim = _compute_pl_sp_title_sim(pl_title, sp)

            if pl_ep_set:
                if not overlap_eps:
                    continue
                # Contamination / title-similarity guard: blocks co-broadcast hijacking
                if title_sim < 0.25:
                    continue
                # Lead-episode alignment guard: if first 2 matched episodes are outside the Special (+ entry_episode_id), reject
                allowed_leads = sp_allowed_lead_sets[sp.special_id]
                if len(lead_eps) >= 2 and not any(eid in allowed_leads for eid in lead_eps):
                    continue
                overlap_ratio = overlap_vid_count / max(1, total_matched_vids)
                if overlap_ratio < 0.5:
                    continue
                # Span guard: cross-year drift requires strong overlap
                if (pl_years - sp_years_map[sp.special_id]) and overlap_ratio < 0.70:
                    continue
                if overlap_vid_count < 2 and title_sim < 0.4:
                    continue
                score = (
                    len(overlap_eps) * 12.0
                    + overlap_ratio * 10.0
                    + title_sim * 18.0
                    + min(len(video_ids), 20) * 0.1
                )
            else:
                norm_pl = _normalize_match_text(pl_title)
                norm_sp = _normalize_match_text(sp.title_ko)
                if len(norm_pl) < 2 or (
                    not (norm_pl in norm_sp or norm_sp in norm_pl) and title_sim < 0.45
                ) or title_sim < 0.45:
                    continue
                if pl_video_months and not (pl_video_months & sp_months[sp.special_id]):
                    continue
                score = title_sim * 15.0 + min(len(video_ids), 20) * 0.1

            if score > best_score:
                best_score = score
                best_sp_id = sp.special_id

        return best_sp_id, best_score

    def _compute_is_reverse_order(
        video_ids: list[str],
        kind: PlaylistKind | None = None,
    ) -> bool:
        if kind == PlaylistKind.OFFICIAL_MONTHLY:
            # [이달의무도] playlists are multi-year curated monthly compilations, not reverse-ordered
            return False
        ep_globals: list[int] = []
        part_keys: list[tuple[int, int]] = []
        for vid in video_ids:
            ep_id = canonical_ep_by_vid.get(vid)
            vm = video_meta.get(vid)
            if not ep_id and vm:
                ep_id = vm["matched_episode_id"]
            if not ep_id or ep_id not in episodes_by_id:
                continue
            ep_obj = episodes_by_id[ep_id]
            if not ep_globals or ep_globals[-1] != ep_obj.global_number:
                ep_globals.append(ep_obj.global_number)
            raw_p_idx = parse_part_index(vm["title"]) if vm else None
            p_idx = raw_p_idx if raw_p_idx is not None else canonical_part_idx_by_vid.get(vid)
            part_keys.append((ep_obj.global_number, p_idx if p_idx is not None else 1))

        # For multi-episode playlists, evaluate episode-level chronology (collapse consecutive parts of same ep)
        if len(ep_globals) >= 2:
            ep_desc = sum(1 for a, b in zip(ep_globals, ep_globals[1:]) if b < a)
            ep_asc = sum(1 for a, b in zip(ep_globals, ep_globals[1:]) if b > a)
            total = ep_desc + ep_asc
            if total == 0:
                return False
            return ep_desc > ep_asc and (ep_desc / total) >= 0.65

        # Single-episode playlist: evaluate part-level order
        if len(part_keys) < 2:
            return False
        desc = sum(1 for a, b in zip(part_keys, part_keys[1:]) if b < a)
        asc = sum(1 for a, b in zip(part_keys, part_keys[1:]) if b > a)
        total = desc + asc
        if total == 0:
            return False
        return desc > asc and (desc / total) >= 0.65

    # 1) Curated playlists (@moohandojyun_luv), 2) 올끌 playlists, 3) 옛드 playlists
    special_pl_candidates: dict[str, list[tuple[float, PlaylistEntry]]] = defaultdict(list)

    for pl in crawl_data.get("curated_playlists") or []:
        pl_id = str(pl.get("id") or "").strip()
        if not pl_id or pl_id in seen_pl_ids:
            continue
        entries = pl.get("entries") or []
        is_valid, valid_vids, total_dur = _is_official_non_edited_playlist(entries, video_records)
        if not is_valid:
            continue
        seen_pl_ids.add(pl_id)
        pl_title = str(pl.get("title") or pl_id)
        matched_sp_id, sp_score = _evaluate_playlist_for_specials(pl_id, pl_title, valid_vids)
        entry = PlaylistEntry(
            playlist_id=pl_id,
            title=pl_title,
            channel_id=str(pl.get("channel_id") or ""),
            channel_name=str(pl.get("channel") or pl.get("uploader") or "moohandojyun_luv"),
            kind=PlaylistKind.CURATED_OFFICIAL_SPECIAL,
            verified_official_only=True,
            special_id=matched_sp_id,
            episode_id=None,
            video_ids=valid_vids,
            item_count=len(valid_vids),
            total_duration_sec=total_dur,
            is_reverse_order=_compute_is_reverse_order(valid_vids, PlaylistKind.CURATED_OFFICIAL_SPECIAL),
        )
        all_playlists.append(entry)
        if matched_sp_id:
            special_pl_candidates[matched_sp_id].append((sp_score, entry))

    for pl in crawl_data.get("ollkeul_playlists") or []:
        pl_id = str(pl.get("id") or "").strip()
        pl_title = str(pl.get("title") or "")
        if not pl_id or pl_id in seen_pl_ids:
            continue
        entries = pl.get("entries") or []
        is_valid, valid_vids, total_dur = _is_official_non_edited_playlist(entries, video_records)
        if not is_valid:
            continue
        seen_pl_ids.add(pl_id)
        is_monthly = "이달의무도" in pl_title or "月" in pl_title
        kind = PlaylistKind.OFFICIAL_MONTHLY if is_monthly else PlaylistKind.OFFICIAL_SPECIAL
        if is_monthly:
            matched_sp_id, sp_score = None, -1.0
        else:
            matched_sp_id, sp_score = _evaluate_playlist_for_specials(pl_id, pl_title, valid_vids)
        entry = PlaylistEntry(
            playlist_id=pl_id,
            title=pl_title,
            channel_id=OLLKEUL_CHANNEL_ID,
            channel_name="올끌 (All of MBClassic)",
            kind=kind,
            verified_official_only=True,
            special_id=matched_sp_id,
            episode_id=None,
            video_ids=valid_vids,
            item_count=len(valid_vids),
            total_duration_sec=total_dur,
            is_reverse_order=_compute_is_reverse_order(valid_vids, kind),
        )
        all_playlists.append(entry)
        if matched_sp_id:
            special_pl_candidates[matched_sp_id].append((sp_score, entry))

    for pl in crawl_data.get("yetdeu_playlists") or []:
        pl_id = str(pl.get("id") or "").strip()
        pl_title = str(pl.get("title") or "")
        if not pl_id or pl_id in seen_pl_ids:
            continue
        entries = pl.get("entries") or []
        is_valid, valid_vids, total_dur = _is_official_non_edited_playlist(entries, video_records)
        if not is_valid:
            continue
        seen_pl_ids.add(pl_id)
        matched_sp_id, sp_score = _evaluate_playlist_for_specials(pl_id, pl_title, valid_vids)
        entry = PlaylistEntry(
            playlist_id=pl_id,
            title=pl_title,
            channel_id=YETDEU_CHANNEL_ID,
            channel_name="옛드",
            kind=PlaylistKind.OFFICIAL_SPECIAL,
            verified_official_only=True,
            special_id=matched_sp_id,
            episode_id=None,
            video_ids=valid_vids,
            item_count=len(valid_vids),
            total_duration_sec=total_dur,
            is_reverse_order=_compute_is_reverse_order(valid_vids, PlaylistKind.OFFICIAL_SPECIAL),
        )
        all_playlists.append(entry)
        if matched_sp_id:
            special_pl_candidates[matched_sp_id].append((sp_score, entry))

    def _playlist_skips_playable_part1(sp: Special, pl: PlaylistEntry) -> bool:
        if pl.is_reverse_order or not pl.video_ids:
            return False
        ordered_ids = (
            [sp.entry_episode_id]
            if sp.entry_episode_id and sp.entry_episode_id not in sp.episode_ids
            else []
        ) + list(sp.episode_ids)
        if not ordered_ids:
            return False
        first_ep = episodes_by_id.get(ordered_ids[0])
        if first_ep is None or first_ep.youtube.availability_status not in (
            AvailabilityStatus.FULL_AVAILABLE,
            AvailabilityStatus.SEGMENTED_ONLY,
        ):
            return False
        ordered_set = set(ordered_ids)
        first_ep_month = int(first_ep.air_date.split("-")[1])
        first_ep_norm = _normalize_match_text(first_ep.title_ko)
        sp_norm = _normalize_match_text(sp.title_ko)
        first_matched_ep_id: str | None = None
        for vid in pl.video_ids:
            vm = video_meta.get(vid) or {}
            ep_id = canonical_ep_by_vid.get(vid) or vm.get("matched_episode_id")
            if (
                not ep_id
                and vm.get("parsed_air_date")
                and vm.get("excluded_reason") != "date_title_mismatch"
                and vm["parsed_air_date"] in episodes_by_date
            ):
                ep_id = episodes_by_date[vm["parsed_air_date"]].episode_id
            if not ep_id and vm.get("title"):
                m_mo = MONTHLY_MUDO_RE.search(str(vm["title"]))
                if m_mo and int(m_mo.group(1)) == first_ep_month:
                    qs = _extract_quoted_segments(str(vm["title"]))
                    if qs:
                        q_txt, _, q_end = qs[-1]
                        q_base, q_hint = _split_monthly_quote_and_ep_hint(q_txt, str(vm["title"])[q_end : q_end + 18])
                        p_idx = vm.get("part_index")
                        if q_base and (q_base in first_ep_norm or q_base in sp_norm or any(k in first_ep.title_ko for k in ("경매",) if k in q_txt)):
                            if q_hint == 1 or p_idx == 1 or (q_hint is None and "경매" in q_txt and "경매" in first_ep.title_ko):
                                ep_id = first_ep.episode_id
            if ep_id in ordered_set:
                first_matched_ep_id = ep_id
                break
        if not first_matched_ep_id:
            return False
        pl_first_ep = episodes_by_id.get(first_matched_ep_id)
        return pl_first_ep is not None and pl_first_ep.global_number > first_ep.global_number

    # Pick the single highest-scoring playlist per Special (deterministic tie-break: score DESC, playlist_id ASC)
    curated_special_pl_map: dict[str, PlaylistEntry] = {}
    for sp_id, cand_list in special_pl_candidates.items():
        sp_obj = specials_by_id.get(sp_id)
        filtered = (
            [item for item in cand_list if not _playlist_skips_playable_part1(sp_obj, item[1])]
            if sp_obj is not None
            else list(cand_list)
        )
        for item in cand_list:
            if item not in filtered:
                item[1].special_id = None
        if filtered:
            filtered.sort(key=lambda item: (-item[0], item[1].playlist_id))
            curated_special_pl_map[sp_id] = filtered[0][1]

    # Probe & apply verified high-resolution thumbnail URLs across all playable parts, episodes, specials, and catalog
    playable_vids = {
        p.video_id
        for ep in episodes
        for p in ep.youtube.parts
    }
    if use_thumbnail_cache or probe_thumbnails_live:
        resolved_thumbs, thumb_probe_stats = resolve_thumbnails_for_ids(
            playable_vids,
            allow_network=probe_thumbnails_live,
        )
    else:
        resolved_thumbs = {}
        thumb_probe_stats = ThumbnailProbeStats(
            optimistic_fallback_count=len(playable_vids),
            maxres_count=len(playable_vids),
        )

    for ep in episodes:
        for part in ep.youtube.parts:
            tinfo = resolved_thumbs.get(part.video_id)
            if tinfo:
                part.thumbnail_url = tinfo["thumbnail_url"]
                part.hq_thumbnail_url = tinfo["hq_thumbnail_url"]
        if ep.youtube.parts:
            ep.thumbnail_url = ep.youtube.parts[0].thumbnail_url
            ep.hq_thumbnail_url = ep.youtube.parts[0].hq_thumbnail_url
        else:
            ep.thumbnail_url = None
            ep.hq_thumbnail_url = None

    # Assign special_playlist_id, special_playlist_index, & thumbnails onto Special / episodes / parts
    for sp in specials:
        sp_eps = [episodes_by_id[eid] for eid in sp.episode_ids if eid in episodes_by_id]
        sp_pl = curated_special_pl_map.get(sp.special_id)
        if sp_pl is not None and sp.episode_count >= 2:
            sp.playlist_id = sp_pl.playlist_id
            pl_index_map = {vid: idx for idx, vid in enumerate(sp_pl.video_ids, start=1)}
            for ep in sp_eps:
                if ep.youtube.episode_playlist_id != sp_pl.playlist_id:
                    ep.youtube.special_playlist_id = sp_pl.playlist_id
                for part in ep.youtube.parts:
                    if part.video_id in pl_index_map:
                        part.special_playlist_index = pl_index_map[part.video_id]
        else:
            sp.playlist_id = None

        # Populate representative thumbnail & up to 4 preview collage thumbnails
        preview_mq: list[str] = []
        preview_hq: list[str] = []
        seen_thumb_vids: set[str] = set()
        for ep in sp_eps:
            if ep.youtube.parts:
                p0 = ep.youtube.parts[0]
                if p0.video_id not in seen_thumb_vids:
                    seen_thumb_vids.add(p0.video_id)
                    preview_mq.append(p0.thumbnail_url)
                    preview_hq.append(p0.hq_thumbnail_url)
                    if len(preview_mq) >= 4:
                        break
        if len(preview_mq) < 4:
            for ep in sp_eps:
                for p in ep.youtube.parts:
                    if p.video_id not in seen_thumb_vids:
                        seen_thumb_vids.add(p.video_id)
                        preview_mq.append(p.thumbnail_url)
                        preview_hq.append(p.hq_thumbnail_url)
                        if len(preview_mq) >= 4:
                            break
                if len(preview_mq) >= 4:
                    break

        sp.thumbnail_url = preview_mq[0] if preview_mq else None
        sp.preview_thumbnails = preview_mq
        sp.preview_hq_thumbnails = preview_hq

        # Aggregate Special availability & part/duration totals
        statuses = {ep.youtube.availability_status for ep in sp_eps}
        if statuses == {AvailabilityStatus.FULL_AVAILABLE}:
            sp.availability_status = AvailabilityStatus.FULL_AVAILABLE
        elif statuses.issubset({AvailabilityStatus.FULL_AVAILABLE, AvailabilityStatus.SEGMENTED_ONLY}):
            sp.availability_status = AvailabilityStatus.SEGMENTED_ONLY
        elif statuses & {
            AvailabilityStatus.FULL_AVAILABLE,
            AvailabilityStatus.SEGMENTED_ONLY,
            AvailabilityStatus.PARTIAL_AVAILABLE,
        }:
            sp.availability_status = AvailabilityStatus.PARTIAL_AVAILABLE
        else:
            sp.availability_status = AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE

        sp.total_original_parts = sum(
            len(ep.youtube.parts)
            for ep in sp_eps
            if ep.youtube.canonical_tier.value in ORIGINAL_TIERS
        )
        sp.total_duration_sec = sum(
            part.duration_sec
            for ep in sp_eps
            if ep.youtube.canonical_tier.value in ORIGINAL_TIERS
            for part in ep.youtube.parts
        )

    # Build deduplicated YouTubeCatalogItem[] sorted deterministically
    catalog_items: list[YouTubeCatalogItem] = []
    for vid in sorted(video_meta.keys()):
        m = video_meta[vid]
        tinfo = resolved_thumbs.get(vid)
        catalog_items.append(
            YouTubeCatalogItem(
                video_id=m["video_id"],
                title=m["title"],
                channel_id=m["channel_id"],
                channel_name=m["channel_name"],
                duration_sec=m["duration_sec"],
                tier=m["tier"],
                parsed_air_date=m["parsed_air_date"],
                part_index=m["part_index"],
                matched_episode_id=m["matched_episode_id"],
                playlist_ids=m["playlist_ids"],
                match_confidence=m["match_confidence"],
                excluded_reason=m["excluded_reason"],
                thumbnail_url=tinfo["thumbnail_url"] if tinfo else "",
            )
        )

    all_playlists.sort(key=lambda p: (p.kind.value, p.playlist_id))

    # Build CoverageReport
    status_counts = {s: 0 for s in AvailabilityStatus}
    tier_counts = {t: 0 for t in CanonicalTier}
    ko_source_counts = {k: 0 for k in KoSource}
    unmatched_ids: list[str] = []

    for ep in episodes:
        status_counts[ep.youtube.availability_status] += 1
        tier_counts[ep.youtube.canonical_tier] += 1
        ko_source_counts[ep.ko_source] += 1
        if ep.youtube.availability_status == AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE:
            unmatched_ids.append(ep.episode_id)

    coverage_report = CoverageReport(
        generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        total_episodes=len(episodes),
        status_counts=status_counts,
        tier_counts=tier_counts,
        total_youtube_videos_scanned=total_scanned_items,
        unique_catalog_videos=len(catalog_items),
        dedup_removed_total=dedup_removed_total,
        excluded_edited_count=excluded_edited_count,
        excluded_live_or_invalid_count=excluded_live_or_invalid_count,
        unmatched_episode_ids=unmatched_ids,
        ko_source_counts=ko_source_counts,
        thumbnail_probe_stats=thumb_probe_stats,
    )

    return episodes, specials, catalog_items, all_playlists, coverage_report
