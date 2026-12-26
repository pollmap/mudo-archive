from __future__ import annotations

import re
from collections import Counter
from typing import Any

from pipeline.korean_catalog_data import (
    CURATED_S1_S2_SYNOPSES,
    CURATED_S3_SPECIALS,
    ERAS_DATA,
    ONTOLOGY_CONFIG_DATA,
    S3_EXACT_EPISODE_KO,
    build_localized_synopsis_ko,
    get_cast_by_air_date,
    localize_en_title_fallback,
    parse_guests_to_ko,
)
from pipeline.models import (
    AvailabilityStatus,
    Episode,
    EpisodeRelations,
    EpisodeYouTubeInfo,
    Era,
    KoSource,
    OntologyConfig,
    OntologyTags,
    RawEpisode,
    Special,
)

HANGUL_RE = re.compile(r"[가-힣]")
QUOTED_KO_TITLE_RE = re.compile(r"['\"“‘]([^'\"”’]{2,40})['\"”’]")
MBC_EN_KO_TITLE_RE = re.compile(
    r"Infinite Challenge,\s*[^,]+,\s*([가-힣0-9A-Za-z\s!?·\-]+?)\s*\d{8}",
    re.IGNORECASE,
)
GIL_PERSON_RE = re.compile(
    r"(?:^|[\s·,(/])길(?:[\s·,)/]|이|과|와|의|은|는|도|을|를|인턴|특집|합류|메오|$)"
)


def build_eras() -> list[Era]:
    """Return the 6 canonical Infinite Challenge eras (total 616 episodes)."""
    return [Era(**item) for item in ERAS_DATA]


def build_ontology_config() -> OntologyConfig:
    """Return the 6-axis ontology taxonomy and 5-step TastePicker question weights."""
    return OntologyConfig(**ONTOLOGY_CONFIG_DATA)


def _resolve_era_id(air_date: str) -> str:
    for era in ERAS_DATA:
        if era["start_date"] <= air_date <= era["end_date"]:
            return str(era["era_id"])
    # Fallback by boundary
    if air_date < "2005-10-23":
        return "era-1-reckless"
    if air_date < "2006-05-01":
        return "era-2-unreasonable"
    if air_date < "2008-06-01":
        return "era-3-early-classic"
    if air_date < "2012-07-22":
        return "era-4-golden-6"
    if air_date < "2016-01-01":
        return "era-5-10th-anniv"
    return "era-6-late-finale"


def _extract_youtube_korean_title(raw_titles: list[str]) -> str | None:
    """Extract a clean Korean episode/special title from official MBC YouTube video titles."""
    for yt_title in raw_titles:
        if not yt_title or not HANGUL_RE.search(yt_title):
            continue
        m_bilingual = MBC_EN_KO_TITLE_RE.search(yt_title)
        if m_bilingual:
            cand = m_bilingual.group(1).strip()
            if HANGUL_RE.search(cand) and len(cand) >= 2:
                return cand
        m_quoted = QUOTED_KO_TITLE_RE.search(yt_title)
        if m_quoted:
            cand = m_quoted.group(1).strip()
            if HANGUL_RE.search(cand) and len(cand) >= 2:
                # Attach part number if present right after quote
                m_part = re.search(r"(\d+)\s*편", yt_title)
                if m_part:
                    return f"{cand} ({m_part.group(1)})"
                return cand
    return None


def _infer_locations(
    title_ko: str,
    synopsis_ko: str,
    air_date: str,
    special_locations: list[str] | None,
) -> list[str]:
    if special_locations:
        return list(special_locations)

    combined = f"{title_ko} {synopsis_ko}"
    location_keywords = [
        ("뉴질랜드", "뉴질랜드 퀸스타운"),
        ("하와이", "미국 하와이"),
        ("알래스카", "미국 알래스카"),
        ("뉴욕", "미국 뉴욕"),
        ("L.A.", "미국 로스앤젤레스"),
        ("LA", "미국 로스앤젤레스"),
        ("자메이카", "자메이카"),
        ("인도", "인도"),
        ("러시아", "러시아"),
        ("일본", "일본"),
        ("오호츠크", "일본 홋카이도"),
        ("태국", "태국 방콕"),
        ("브라질", "브라질"),
        ("독일", "독일"),
        ("베이징", "중국 베이징"),
        ("케냐", "케냐"),
        ("칠레", "칠레"),
        ("괌", "미국 괌"),
        ("부산", "부산광역시"),
        ("제주", "제주도"),
        ("마라도", "제주 마라도"),
        ("경주", "경주시"),
        ("태안", "충남 태안"),
        ("평창", "강원도 평창"),
        ("강화", "인천 강화도"),
        ("파주", "경기도 파주"),
        ("일산", "일산 MBC 드림센터"),
        ("여의도", "여의도 MBC"),
        ("상암", "상암 MBC"),
        ("한강", "서울 한강"),
        ("잠실", "서울 잠실"),
        ("홍대", "서울 홍대"),
        ("명동", "서울 명동"),
        ("노량진", "서울 노량진"),
        ("남산", "서울 남산"),
        ("이태원", "서울 이태원"),
        ("동묘", "서울 동묘"),
        ("대학로", "서울 대학로"),
        ("광화문", "서울 광화문"),
        ("63빌딩", "여의도 63빌딩"),
        ("서울랜드", "과천 서울랜드"),
        ("국회의사당", "여의도 국회의사당"),
        ("서대문형무소", "서울 서대문형무소"),
        ("올림픽공원", "서울 올림픽공원"),
        ("장충체육관", "서울 장충체육관"),
        ("고려대", "서울 고려대·연세대"),
        ("목동", "서울 목동"),
        ("미사리", "하남 미사리 조정경기장"),
        ("인천", "인천광역시"),
        ("송도", "인천 송도"),
        ("군산", "전북 군산"),
        ("여수", "전남 여수"),
        ("무안", "전남 무안"),
        ("강촌", "강원도 강촌"),
        ("가평", "경기도 가평"),
        ("청평", "경기도 청평"),
        ("대성리", "경기도 대성리"),
        ("고양", "경기도 고양"),
        ("화성", "경기도 화성"),
        ("민속촌", "경기도 용인 한국민속촌"),
        ("수원", "경기도 수원"),
        ("태백", "강원도 태백"),
        ("당진", "충남 당진 행담도"),
        ("영월", "강원도 영월"),
        ("녹도", "충남 보령 녹도"),
        ("중국", "중국"),
        ("미국", "미국"),
        ("캐나다", "캐나다"),
        ("필리핀", "필리핀"),
        ("가봉", "가봉"),
        ("베트남", "베트남"),
        ("스위스", "독일·스위스"),
        ("수영장", "수영장 세트"),
        ("폐교", "폐교 로케이션"),
        ("빙상장", "빙상장"),
    ]
    found: list[str] = []
    for kw, label in location_keywords:
        if kw in combined and label not in found:
            found.append(label)
    if not found:
        found.append("상암 MBC" if air_date >= "2014-09-01" else "여의도 MBC")
    return found[:4]


def _infer_ontology(
    title_ko: str,
    synopsis_ko: str,
    title_en: str,
    season_number: int,
    cast_members: list[str],
    guests: list[str],
    is_multi_part_special: bool,
    base_ontology: dict[str, Any] | None,
) -> OntologyTags:
    text = f"{title_ko} {synopsis_ko} {title_en}".lower()

    if base_ontology:
        fmt = list(base_ontology.get("format", []))
        themes = list(base_ontology.get("themes", []))
        members = list(base_ontology.get("members_focus", []))
        mood = list(base_ontology.get("mood", []))
        ctx = list(base_ontology.get("viewing_context", []))
        intensity = str(base_ontology.get("intensity", "medium_engage"))
    else:
        fmt = []
        themes = []
        members = []
        mood = []
        ctx = []
        intensity = "medium_engage"

        if any(k in text for k in ["추격", "꼬리", "돈 가방", "공개수배", "숨바꼭질", "뱀파이어", "히든카드", "도둑", "왕게임", "야구", "chase", "wanted", "vampire", "hide"]):
            fmt.append("chase")
        if any(k in text for k in ["가요제", "토토가", "가수", "콘서트", "노래", "동요제", "힙합", "싱어", "춤", "song", "singer", "concert", "music", "dance"]):
            fmt.append("music_festival")
        if any(k in text for k in ["무한상사", "패러디", "상황극", "콩트", "드라마", "칠공주", "아줌마", "며느리", "선생님", "회사", "parody", "company", "drama", "skit"]):
            fmt.append("sitcom_skit")
        if any(k in text for k in ["무한뉴스", "토론", "퀴즈", "면접", "청문회", "총회", "q&a", "어워즈", "레전드", "news", "quiz", "debate", "talk", "awards"]):
            fmt.append("talk_studio")
        if any(k in text for k in ["올림픽", "봅슬레이", "레슬링", "조정", "에어로빅", "레이서", "f1", "컬링", "복싱", "응원단", "슈퍼모델", "프로젝트", "olympic", "wrestling", "rowing"]):
            fmt.append("long_project")
        if any(k in text for k in ["여행", "투어", "바캉스", "소풍", "캠핑", "해외", "일본", "뉴욕", "하와이", "방콕", "인도", "자메이카", "뉴질랜드", "괌", "tour", "vacation", "special"]):
            if any(k in text for k in ["여행", "투어", "바캉스", "소풍", "캠핑", "해외", "일본", "뉴욕", "하와이", "방콕", "인도", "자메이카", "뉴질랜드", "괌", "tour", "vacation", "camp", "picnic"]):
                fmt.append("travel_variety")
        if season_number == 1 or any(k in text for k in ["대결", "알바", "무인도", "줄다리기", "훈련", "진짜 사나이", "김장", "모내기", "몸개그", "슬랩스틱", "challenge", "part time"]):
            fmt.append("physical_challenge")
        if any(k in text for k in ["달력", "연말", "신년", "설날", "설특집", "추석", "크리스마스", "어워즈", "수능", "calendar", "christmas", "new year", "chuseok"]):
            fmt.append("calendar_annual")
        if any(k in text for k in ["배달", "역사", "한국사", "한글", "태안", "다큐", "감동", "어린이", "북극곰", "녹도", "유산", "history", "hangul", "library", "polar bear"]):
            fmt.append("documentary_empathy")
        if not fmt:
            fmt.append("talk_studio" if season_number == 2 else "sitcom_skit")

        if any(k in text for k in ["배신", "심리", "거짓말", "밀고", "추격", "눈치", "마피아", "딜레마", "dilemma", "betray"]):
            themes.append("betrayal_mindgame")
        if any(k in text for k in ["협동", "도전", "훈련", "팀워크", "완주", "생존", "대결", "survival", "team"]):
            themes.append("teamwork_crisis")
        if any(k in text for k in ["토토가", "90년대", "7080", "복고", "추억", "12살", "레전드", "어린시절", "retro", "nostalgia"]):
            themes.append("nostalgia_retro")
        if any(k in text for k in ["패러디", "마션", "곡성", "아수라", "꽃보다", "프리즌", "악마는", "parody"]):
            themes.append("parody_movie")
        if any(k in text for k in ["요리", "먹방", "식객", "한식", "떡국", "국수", "자장면", "푸드", "김치", "food", "cook", "noodle"]):
            themes.append("food_mukbang")
        if any(k in text for k in ["시청자", "시민", "국민", "팬", "투표", "선거", "게릴라", "콘서트", "의회"]):
            themes.append("audience_together")
        if any(k in text for k in ["역사", "한국사", "한글", "독도", "유산", "하시마", "우토로", "안창호", "충무공"]):
            themes.append("history_culture")
        if not themes:
            themes.append("character_chemistry")

        # Members focus detection (note: '길' must NOT match substrings like '친해지길'/'길거리')
        member_patterns = [
            ("유재석", "yoo_jaeseok"),
            ("박명수", "park_myungsoo"),
            ("정준하", "jeong_junha"),
            ("정형돈", "jeong_hyungdon"),
            ("노홍철", "no_hongchul"),
            ("하하", "haha"),
            ("전진", "junjin"),
            ("황광희", "hwang_kwanghee"),
            ("광희", "hwang_kwanghee"),
            ("양세형", "yang_sehyung"),
            ("조세호", "jo_seho"),
        ]
        for ko_name, tag_id in member_patterns:
            if ko_name in title_ko or ko_name in synopsis_ko:
                if tag_id not in members:
                    members.append(tag_id)
        if ("길" in cast_members or "길" in guests) and (
            GIL_PERSON_RE.search(title_ko)
            or GIL_PERSON_RE.search(synopsis_ko)
            or "길메오" in text
            or "죄와 길" in text
        ):
            if "gil" not in members:
                members.append("gil")
        if ("하와수" in text) or ("박명수" in text and "정준하" in text):
            members.append("hawasu")
        if ("노홍철" in text and "하하" in text) or "사기꾼" in text:
            members.append("nomad_chul")
        if not members:
            members.append("group_all")

        # Mood detection
        if "chase" in fmt or "betrayal_mindgame" in themes or "긴장" in text or "스릴" in text:
            mood.append("high_tension")
        if "documentary_empathy" in fmt or "감동" in text or "눈물" in text or "울림" in text:
            mood.append("touching_warm")
        if "nostalgia_retro" in themes or "music_festival" in fmt:
            mood.append("nostalgic")
        if "physical_challenge" in fmt or "sitcom_skit" in fmt or "대환장" in text or "몸개그" in text or "폭소" in text:
            mood.append("chaotic_absurd")
        if not mood or "talk_studio" in fmt:
            mood.append("comfort_laugh")

        # Viewing context
        if is_multi_part_special:
            ctx.append("binge_arc")
        else:
            ctx.append("meal_companion")
        if "talk_studio" in fmt and "high_tension" not in mood:
            ctx.append("late_night_chill")
        if season_number in (1, 2):
            ctx.append("deep_fan_cut")

        if "chase" in fmt or "betrayal_mindgame" in themes:
            intensity = "high_focus"
        elif "talk_studio" in fmt or "calendar_annual" in fmt:
            intensity = "background_easy"
        else:
            intensity = "medium_engage"

    # Deduplicate while preserving order
    def _uniq(seq: list[str], limit: int) -> list[str]:
        out: list[str] = []
        for x in seq:
            if x not in out:
                out.append(x)
        return out[:limit]

    # Ensure cast compatibility if hawasu/etc wasn't added
    if "group_all" not in members and len(members) >= 3:
        members.append("group_all")

    return OntologyTags(
        format=_uniq(fmt, 3),
        themes=_uniq(themes, 4),
        members_focus=_uniq(members, 4),
        mood=_uniq(mood, 3),
        viewing_context=_uniq(ctx, 3),
        intensity=intensity,
    )


def _merge_special_ontology(episodes: list[Episode]) -> OntologyTags:
    fmt_c: Counter[str] = Counter()
    thm_c: Counter[str] = Counter()
    mem_c: Counter[str] = Counter()
    mood_c: Counter[str] = Counter()
    ctx_c: Counter[str] = Counter()
    int_c: Counter[str] = Counter()

    for ep in episodes:
        fmt_c.update(ep.ontology.format)
        thm_c.update(ep.ontology.themes)
        mem_c.update(ep.ontology.members_focus)
        mood_c.update(ep.ontology.mood)
        ctx_c.update(ep.ontology.viewing_context)
        int_c[ep.ontology.intensity] += 1

    return OntologyTags(
        format=[k for k, _ in fmt_c.most_common(3)],
        themes=[k for k, _ in thm_c.most_common(4)],
        members_focus=[k for k, _ in mem_c.most_common(4)],
        mood=[k for k, _ in mood_c.most_common(3)],
        viewing_context=[k for k, _ in ctx_c.most_common(3)],
        intensity=int_c.most_common(1)[0][0],
    )


def enrich_episodes(
    raw_episodes: list[RawEpisode],
    youtube_titles_by_date: dict[str, list[str]] | None = None,
    kowiki_summaries: dict[str, str] | None = None,
) -> tuple[list[Episode], list[Special]]:
    """Enrich 616 RawEpisodes with Korean metadata, 6-axis ontology, relations, and Special groupings."""
    yt_by_date = youtube_titles_by_date or {}
    kw_summaries = kowiki_summaries or {}

    # Build S3 episode_number -> primary special lookup (strict 1:1 to preserve invariant)
    s3_ep_to_special: dict[int, dict[str, Any]] = {}
    s3_ep_secondary_specials: dict[int, list[str]] = {}
    for sp in CURATED_S3_SPECIALS:
        for ep_num in sp["episodes"]:
            if ep_num not in s3_ep_to_special:
                s3_ep_to_special[ep_num] = sp
            else:
                s3_ep_secondary_specials.setdefault(ep_num, []).append(str(sp["special_id"]))

    # Pre-index episodes by special_id for sequel/relation linking
    special_meta_by_id: dict[str, dict[str, Any]] = {
        str(sp["special_id"]): sp for sp in CURATED_S3_SPECIALS
    }

    enriched: list[Episode] = []
    special_episodes_map: dict[str, list[Episode]] = {}
    special_info_map: dict[str, dict[str, Any]] = {}

    for idx, raw in enumerate(raw_episodes):
        era_id = _resolve_era_id(raw.air_date)
        cast_members = get_cast_by_air_date(raw.air_date)
        guests = parse_guests_to_ko(raw.guests_raw)

        # Determine base Korean title, synopsis, special_id, locations, ontology
        base_title_ko = ""
        base_synopsis_ko = ""
        has_curated = False
        special_id: str | None = None
        special_title_ko: str | None = None
        special_summary_ko: str | None = None
        special_locations: list[str] | None = None
        special_ontology: dict[str, Any] | None = None
        is_multi_part = False

        if raw.season_number == 1:
            has_curated = True
            cur = CURATED_S1_S2_SYNOPSES.get(raw.global_number, {})
            base_title_ko = str(cur.get("title_ko") or raw.title_ko_wiki or f"무모한 도전 {raw.episode_number}화")
            base_synopsis_ko = str(
                cur.get("synopsis_ko")
                or build_localized_synopsis_ko(base_title_ko, raw.synopsis_en, guests, raw.air_date, 1, raw.episode_number)
            )
            special_id = "sp-s01-reckless-challenge"
            special_title_ko = "무모한 도전 (1기 전편)"
            special_summary_ko = "2005년 토요일 코너로 출발해 황소 줄다리기, 전철 달리기, 샤라포바 대결 등 인간과 사물의 대결을 펼친 1기 27부작입니다."
            special_ontology = {
                "format": ["physical_challenge"],
                "themes": ["teamwork_crisis", "character_chemistry"],
                "members_focus": ["yoo_jaeseok", "jeong_hyungdon", "no_hongchul", "group_all"],
                "mood": ["chaotic_absurd", "comfort_laugh"],
                "viewing_context": ["binge_arc", "deep_fan_cut"],
                "intensity": "background_easy",
            }
            is_multi_part = True
        elif raw.season_number == 2:
            has_curated = True
            cur = CURATED_S1_S2_SYNOPSES.get(raw.global_number, {})
            base_title_ko = str(cur.get("title_ko") or raw.title_ko_wiki or f"무한도전 2기 {raw.episode_number}화")
            base_synopsis_ko = str(
                cur.get("synopsis_ko")
                or build_localized_synopsis_ko(base_title_ko, raw.synopsis_en, guests, raw.air_date, 2, raw.episode_number)
            )
            if raw.episode_number <= 6:
                special_id = "sp-s02-unreasonable-challenge"
                special_title_ko = "무리한 도전 (2기 전반 6부작)"
                special_summary_ko = "그네야구, 말과 달리기, 소방차 불끄기 등 한층 스케일이 커진 2기 초기 야외 대결 6부작입니다."
                special_ontology = {
                    "format": ["physical_challenge"],
                    "themes": ["teamwork_crisis"],
                    "members_focus": ["yoo_jaeseok", "park_myungsoo", "group_all"],
                    "mood": ["chaotic_absurd", "comfort_laugh"],
                    "viewing_context": ["binge_arc", "deep_fan_cut"],
                    "intensity": "background_easy",
                }
            else:
                special_id = "sp-s02-master-of-quiz"
                special_title_ko = "퀴즈의 달인 (2기 후반 20부작)"
                special_summary_ko = "스튜디오 토크·퀴즈 포맷으로 전환하며 하하·정준하 합류와 6인 원년 체제를 완성한 20부작입니다."
                special_ontology = {
                    "format": ["talk_studio"],
                    "themes": ["character_chemistry", "nostalgia_retro"],
                    "members_focus": ["yoo_jaeseok", "park_myungsoo", "haha", "group_all"],
                    "mood": ["comfort_laugh", "chaotic_absurd"],
                    "viewing_context": ["binge_arc", "deep_fan_cut"],
                    "intensity": "background_easy",
                }
            is_multi_part = True
        else:
            # Season 3 (본편 1..563)
            sp = s3_ep_to_special.get(raw.episode_number)
            if sp:
                has_curated = True
                ep_pair = sp["episodes"][raw.episode_number]
                base_title_ko = str(ep_pair[0])
                base_synopsis_ko = str(ep_pair[1])
                special_id = str(sp["special_id"])
                special_title_ko = str(sp["title_ko"])
                special_summary_ko = str(sp["summary_ko"])
                special_locations = list(sp.get("locations", []))
                special_ontology = dict(sp["ontology"])
                is_multi_part = len(sp["episodes"]) >= 2
            elif raw.episode_number in S3_EXACT_EPISODE_KO:
                has_curated = True
                ep_title_ko, ep_syn_ko = S3_EXACT_EPISODE_KO[raw.episode_number]
                base_title_ko = ep_title_ko
                base_synopsis_ko = ep_syn_ko
                special_id = f"sp-s03-e{raw.episode_number:03d}"
                special_title_ko = ep_title_ko
                special_summary_ko = ep_syn_ko
                is_multi_part = False
            else:
                has_curated = False
                base_title_ko = localize_en_title_fallback(raw.title_en, raw.episode_number)
                base_synopsis_ko = build_localized_synopsis_ko(
                    base_title_ko,
                    raw.synopsis_en,
                    guests,
                    raw.air_date,
                    3,
                    raw.episode_number,
                )
                special_id = f"sp-s03-e{raw.episode_number:03d}"
                special_title_ko = base_title_ko
                special_summary_ko = base_synopsis_ko
                is_multi_part = False

        # Apply 4-tier ko_source truthfulness (SPEC §3.2.6)
        title_ko = base_title_ko
        synopsis_ko = base_synopsis_ko
        ko_source = KoSource.CURATED_KO if has_curated else KoSource.ENWIKI_LOCALIZED

        yt_candidates = yt_by_date.get(raw.air_date) or []
        extracted_yt_title = _extract_youtube_korean_title(yt_candidates)
        kw_summary = kw_summaries.get(raw.episode_id) or kw_summaries.get(raw.air_date)

        if not has_curated:
            if extracted_yt_title and HANGUL_RE.search(extracted_yt_title):
                ko_source = KoSource.YOUTUBE_OFFICIAL
                title_ko = extracted_yt_title
                synopsis_ko = build_localized_synopsis_ko(
                    title_ko, raw.synopsis_en, guests, raw.air_date, raw.season_number, raw.episode_number
                )
            elif kw_summary and HANGUL_RE.search(kw_summary):
                ko_source = KoSource.KOWIKI
                synopsis_ko = kw_summary.strip()

        filming_locations = _infer_locations(title_ko, synopsis_ko, raw.air_date, special_locations)
        ontology = _infer_ontology(
            title_ko=title_ko,
            synopsis_ko=synopsis_ko,
            title_en=raw.title_en,
            season_number=raw.season_number,
            cast_members=cast_members,
            guests=guests,
            is_multi_part_special=is_multi_part,
            base_ontology=special_ontology,
        )

        prev_id = raw_episodes[idx - 1].episode_id if idx > 0 else None
        next_id = raw_episodes[idx + 1].episode_id if idx + 1 < len(raw_episodes) else None
        related_specials: list[str] = []
        if special_id and special_id in special_meta_by_id:
            related_specials.extend(special_meta_by_id[special_id].get("related_special_ids", []))
        if raw.season_number == 3 and raw.episode_number in s3_ep_secondary_specials:
            for sec_id in s3_ep_secondary_specials[raw.episode_number]:
                if sec_id not in related_specials:
                    related_specials.append(sec_id)

        runtime_est = 40 if raw.season_number in (1, 2) else (80 if "music_festival" in ontology.format or is_multi_part else 72)

        ep = Episode(
            episode_id=raw.episode_id,
            global_number=raw.global_number,
            era_id=era_id,
            season_number=raw.season_number,
            season_label=raw.season_label,
            episode_number=raw.episode_number,
            air_date=raw.air_date,
            title_ko=title_ko,
            title_en=raw.title_en,
            ko_source=ko_source,
            special_id=special_id,
            synopsis_ko=synopsis_ko,
            synopsis_en=raw.synopsis_en,
            filming_locations=filming_locations,
            cast_members=cast_members,
            guests=guests,
            runtime_min_est=runtime_est,
            ontology=ontology,
            relations=EpisodeRelations(
                prev_episode_id=prev_id,
                next_episode_id=next_id,
                sequel_ids=[],
                related_special_ids=related_specials,
            ),
            youtube=EpisodeYouTubeInfo(),
        )
        enriched.append(ep)

        if special_id:
            special_episodes_map.setdefault(special_id, []).append(ep)
            if special_id not in special_info_map:
                special_info_map[special_id] = {
                    "special_id": special_id,
                    "title_ko": special_title_ko or title_ko,
                    "summary_ko": special_summary_ko or synopsis_ko,
                }

    # Build symmetric related_special_ids map across sequel/related links
    symmetric_related: dict[str, list[str]] = {}
    for sid, sp_meta in special_meta_by_id.items():
        targets = list(sp_meta.get("related_special_ids", [])) + list(sp_meta.get("sequel_special_ids", []))
        for tgt in targets:
            if tgt != sid and tgt in special_meta_by_id:
                symmetric_related.setdefault(sid, [])
                if tgt not in symmetric_related[sid]:
                    symmetric_related[sid].append(tgt)
                symmetric_related.setdefault(tgt, [])
                if sid not in symmetric_related[tgt]:
                    symmetric_related[tgt].append(sid)

    # Populate sequel_ids & symmetric related_special_ids on episodes
    for ep in enriched:
        if ep.special_id and ep.special_id in special_meta_by_id:
            seq_sp_ids = special_meta_by_id[ep.special_id].get("sequel_special_ids", [])
            seq_ep_ids: list[str] = []
            for seq_sp_id in seq_sp_ids:
                seq_eps = special_episodes_map.get(seq_sp_id, [])
                if seq_eps:
                    seq_ep_ids.append(seq_eps[0].episode_id)
            ep.relations.sequel_ids = seq_ep_ids
            for rel_sid in symmetric_related.get(ep.special_id, []):
                if rel_sid != ep.special_id and rel_sid not in ep.relations.related_special_ids:
                    ep.relations.related_special_ids.append(rel_sid)

    # Build Special[] sorted chronologically by first episode
    specials: list[Special] = []
    ordered_special_ids = sorted(
        special_episodes_map.keys(),
        key=lambda sid: special_episodes_map[sid][0].global_number,
    )
    for sid in ordered_special_ids:
        sp_eps = special_episodes_map[sid]
        meta = special_info_map[sid]
        # Dominant era among member episodes
        era_counts = Counter(e.era_id for e in sp_eps)
        era_id = era_counts.most_common(1)[0][0]
        specials.append(
            Special(
                special_id=sid,
                title_ko=meta["title_ko"],
                summary_ko=meta["summary_ko"],
                era_id=era_id,
                episode_ids=[e.episode_id for e in sp_eps],
                episode_count=len(sp_eps),
                start_date=sp_eps[0].air_date,
                end_date=sp_eps[-1].air_date,
                ontology=_merge_special_ontology(sp_eps),
                playlist_id=None,
                availability_status=AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE,
                total_original_parts=0,
                total_duration_sec=0,
            )
        )

    return enriched, specials
