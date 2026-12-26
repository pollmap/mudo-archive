from __future__ import annotations

import re
from collections import Counter, defaultdict
from typing import Any

from pipeline.korean_catalog_data import (
    CURATED_S1_S2_SYNOPSES,
    CURATED_S3_SPECIALS,
    ERAS_DATA,
    ONTOLOGY_CONFIG_DATA,
    S1_S2_SUB_ARC_CHAPTERS,
    S3_EXACT_EPISODE_KO,
    SERIES_GROUP_LABELS,
    SUB_THEMES_DATA,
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
    GraphEdgeKind,
    GraphNodeKind,
    KoSource,
    OntologyConfig,
    OntologyGraphEdge,
    OntologyGraphNode,
    OntologyTags,
    RawEpisode,
    Special,
    SpecialType,
    SubArcChapter,
    SubThemeItem,
    YearSummary,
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

ENSEMBLE_KEYWORDS = (
    "가요제", "토토가", "어워즈", "무한상사", "달력", "올림픽", "조정", "에어로빅",
    "레슬링", "봅슬레이", "응원단", "총회", "큰잔치", "명절", "전원", "단체",
    "100회", "200회", "300회", "400회", "500회", "특공대", "무인도", "보고 싶다 친구야",
    "무한도전 1기", "무모한 도전", "퀴즈의 달인", "무한도전 24시", "선택 2014", "식스맨",
)

CHEMISTRY_KEYWORDS = (
    "케미", "콤비", "어색", "우정", "친해지길", "짝꿍", "하와수", "형용돈죵",
    "커플", "소개", "매니저", "타인의 삶", "사랑", "연애", "동거동락", "못친소",
    "쓸친소", "며느리", "아줌마", "친구", "청문회", "티키타카", "밀당", "사기꾼",
)

SIGNATURE_QUOTES_BY_SPECIAL: dict[str, list[str]] = {
    "sp-s01-reckless-challenge": ["인간 대 자연·사물의 무모한 도전", "황소와 줄다리기"],
    "sp-s02-master-of-quiz": ["원년 6인 체제 완성", "퀴즈의 달인"],
    "sp-desert-island-2007": ["여기는 무인도, 팔라우 엘니도!", "야자수 따기 몸개그"],
    "sp-gangbyeon-festival-2007": ["초대 무도가요제의 출발", "강변북로 한강 고수부지"],
    "sp-money-bag": ["돈 가방을 갖고 튀어라", "노홍철·전진의 추격전 교과서"],
    "sp-aerobics-2008": ["할마에 염정인 선생님의 지옥 훈련", "전국체전 일반부 완주"],
    "sp-bobsleigh-2009": ["시속 130km 얼음 트랙의 기적", "부상 투혼 끝의 완주"],
    "sp-pimple-break": ["끝날 때까지 끝난 게 아니다", "여드름 브레이크 추격전"],
    "sp-olympic-duet-2009": ["냉면·Let's Dance·영계백숙", "올림픽대로 듀엣가요제"],
    "sp-catch-tail-2009": ["정형돈의 전설 '족발 당수'", "먹이사슬 순환 추격전"],
    "sp-legal-eagles-2010": ["길 vs 무한도전, 세기의 법정 공방"],
    "sp-oh-my-tent-alaska-2010": ["알래스카에서 김상덕 씨를 찾습니다"],
    "sp-wrestling-wm7": ["장충체육관 4천 관중의 눈물", "저쪼아래의 탄생"],
    "sp-jeong-buys-2011": ["전자두뇌 정총무가 쏜다!"],
    "sp-okhotsk-2011": ["오호츠크해 연안 돌고래 떼!", "길의 전설적인 프리스타일 랩"],
    "sp-westcoast-festival-2011": ["바람났어·압구정 날라리·순정마초", "행담도 휴게소 수만 관중"],
    "sp-rowing-2011": ["꼴찌였지만 멈추지 않았던 2,000m 완주"],
    "sp-infinite-company-2011": ["유 부장의 회식과 야유회", "무한상사 세계관 개막"],
    "sp-infinite-company-gd-2012": ["권 사원이 사실 회장님 아들?!"],
    "sp-infinite-company-2013": ["그래, 우리 함께", "정 과장의 눈물의 치킨집 창업"],
    "sp-infinite-company-2016": ["김은희×장항준 블록버스터 스릴러 무한상사"],
    "sp-speed-2011": ["폭탄 버스와 독도 메시지"],
    "sp-myungsoo-12-2011": ["12살 골목길로 돌아간 그 시절 동심"],
    "sp-singer-own-right-2011": ["키 큰 노총각 이야기 · 더위 먹은 갈매기"],
    "sp-haha-vs-hongchul-2012": ["79년생 동갑내기 자존심 대결, 형이라 불러라!"],
    "sp-episode-300": ["무한도전은 왜 계속되는가 — 텐트 속 진심"],
    "sp-motchinso-1": ["기분 좋아지는 노래 & 제1대 F1"],
    "sp-freeway-festival-2013": ["형용돈죵·하우두유둘·거머리", "임진각 평화누리공원"],
    "sp-election-2014": ["차세대 리더를 뽑는 45만 국민 참여 선거"],
    "sp-totoga-1": ["90년대 가요 황금기 대소환", "잘못된 만남 떼창"],
    "sp-yeongdong-festival-2015": ["레옹·맙소사·$ponsor", "평창 스키점프대 10주년 가요제"],
    "sp-delivery-2015": ["고향 어머니의 집밥과 하시마섬의 진실"],
    "sp-wanted-2015": ["실제 부산 형사 4팀과의 리얼 도주극"],
    "sp-totoga-2-sechskies": ["노란 풍선의 기적 — 16년 만의 젝스키스 완전체"],
    "sp-hiphop-history-2016": ["역사×힙합 '당신의 밤'·'만세'"],
    "sp-totoga-3-hot": ["17년 만의 H.O.T. 하얀 풍선 기적"],
    "sp-miss-you-friend-2018": ["13년의 대장정, 보고 싶다 친구야"],
}


def build_eras() -> list[Era]:
    """Return the 6 canonical Infinite Challenge eras (total 616 episodes)."""
    return [Era(**item) for item in ERAS_DATA]


def _resolve_era_id(air_date: str) -> str:
    for era in ERAS_DATA:
        if era["start_date"] <= air_date <= era["end_date"]:
            return str(era["era_id"])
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
    is_ensemble = any(k in text for k in ENSEMBLE_KEYWORDS)
    has_chem_kw = any(k in text for k in CHEMISTRY_KEYWORDS)

    if base_ontology:
        fmt = list(base_ontology.get("format", []))
        themes = list(base_ontology.get("themes", []))
        members = list(base_ontology.get("members_focus", []))
        mood = list(base_ontology.get("mood", []))
        ctx = list(base_ontology.get("viewing_context", []))
        intensity = str(base_ontology.get("intensity", "medium_engage"))

        # De-skew curated ontology dumps:
        # 1. Remove lazy character_chemistry when other concrete themes exist & no chemistry keywords
        if "character_chemistry" in themes and len(themes) >= 2 and not has_chem_kw and not guests:
            themes = [t for t in themes if t != "character_chemistry"]
        # 2. Remove redundant group_all when spotlighted members are specified without ensemble signal
        specific_m = [m for m in members if m != "group_all"]
        if "group_all" in members and len(specific_m) >= 2 and not is_ensemble:
            members = specific_m
        # 3. Restrict binge_arc strictly to multi-episode Season 3 story arcs (not S1/S2 anthology eps)
        if season_number in (1, 2) or not is_multi_part_special:
            ctx = [c for c in ctx if c != "binge_arc"]
            if "meal_companion" not in ctx:
                ctx.insert(0, "meal_companion")
    else:
        fmt = []
        themes = []
        members = []
        mood = []
        ctx = []
        intensity = "medium_engage"

        if any(k in text for k in ["추격", "꼬리", "돈 가방", "공개수배", "숨바꼭질", "뱀파이어", "히든카드", "도둑", "왕게임", "야구", "술래잡기", "chase", "wanted", "vampire", "hide"]):
            fmt.append("chase")
        if any(k in text for k in ["가요제", "토토가", "가수", "콘서트", "노래", "동요제", "힙합", "싱어", "춤", "song", "singer", "concert", "music", "dance"]):
            fmt.append("music_festival")
        if any(k in text for k in ["무한상사", "패러디", "상황극", "콩트", "드라마", "칠공주", "아줌마", "며느리", "선생님", "회사", "parody", "company", "drama", "skit"]):
            fmt.append("sitcom_skit")
        if any(k in text for k in ["무한뉴스", "토론", "퀴즈", "면접", "청문회", "총회", "q&a", "어워즈", "레전드", "news", "quiz", "debate", "talk", "awards"]):
            fmt.append("talk_studio")
        if any(k in text for k in ["올림픽", "봅슬레이", "레슬링", "조정", "에어로빅", "레이서", "f1", "컬링", "복싱", "응원단", "슈퍼모델", "프로젝트", "olympic", "wrestling", "rowing"]):
            fmt.append("long_project")
        if any(k in text for k in ["여행", "투어", "바캉스", "소풍", "캠핑", "해외", "일본", "뉴욕", "하와이", "방콕", "인도", "자메이카", "뉴질랜드", "괌", "어디가", "tour", "vacation", "camp", "picnic"]):
            fmt.append("travel_variety")
        if season_number == 1 or any(k in text for k in ["대결", "알바", "무인도", "줄다리기", "훈련", "진짜 사나이", "김장", "모내기", "몸개그", "슬랩스틱", "challenge", "part time"]):
            fmt.append("physical_challenge")
        if any(k in text for k in ["달력", "연말", "신년", "설날", "설특집", "추석", "크리스마스", "어워즈", "수능", "calendar", "christmas", "new year", "chuseok"]):
            fmt.append("calendar_annual")
        if any(k in text for k in ["배달", "역사", "한국사", "한글", "태안", "다큐", "감동", "어린이", "북극곰", "녹도", "유산", "지구를 지켜라", "나비효과", "history", "hangul", "library", "polar bear"]):
            fmt.append("documentary_empathy")
        if not fmt:
            fmt.append("talk_studio" if season_number == 2 else "sitcom_skit")

        if any(k in text for k in ["배신", "심리", "거짓말", "밀고", "추격", "눈치", "마피아", "딜레마", "진실게임", "dilemma", "betray"]):
            themes.append("betrayal_mindgame")
        if any(k in text for k in ["협동", "도전", "훈련", "팀워크", "완주", "생존", "대결", "한계", "극한", "survival", "team"]):
            themes.append("teamwork_crisis")
        if any(k in text for k in ["토토가", "90년대", "7080", "복고", "추억", "12살", "레전드", "어린시절", "과거", "retro", "nostalgia"]):
            themes.append("nostalgia_retro")
        if any(k in text for k in ["패러디", "마션", "곡성", "아수라", "꽃보다", "프리즌", "악마는", "지구를 지켜라", "parody"]):
            themes.append("parody_movie")
        if any(k in text for k in ["요리", "먹방", "식객", "한식", "떡국", "국수", "자장면", "푸드", "김치", "김장", "맛집", "food", "cook", "noodle"]):
            themes.append("food_mukbang")
        if any(k in text for k in ["시청자", "시민", "국민", "팬", "투표", "선거", "게릴라", "콘서트", "의회", "어린이", "수험생", "수능"]):
            themes.append("audience_together")
        if any(k in text for k in ["역사", "한국사", "한글", "독도", "유산", "하시마", "우토로", "안창호", "충무공", "사극", "이산"]):
            themes.append("history_culture")
        if has_chem_kw or (guests and len(themes) == 0):
            themes.append("character_chemistry")

        # Smart fallback avoiding blanket character_chemistry dumping
        if not themes:
            if "physical_challenge" in fmt or "long_project" in fmt:
                themes.append("teamwork_crisis")
            elif "calendar_annual" in fmt:
                themes.append("nostalgia_retro")
            elif "sitcom_skit" in fmt:
                themes.append("parody_movie")
            elif "documentary_empathy" in fmt:
                themes.append("audience_together")
            else:
                themes.append("character_chemistry")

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
            if "hawasu" not in members:
                members.append("hawasu")
        if ("노홍철" in text and "하하" in text) or "사기꾼" in text:
            if "nomad_chul" not in members:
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

        # Viewing context: binge_arc strictly for multi-episode S3 arcs
        if is_multi_part_special and season_number == 3:
            ctx.append("binge_arc")
        else:
            ctx.append("meal_companion")
        if ("talk_studio" in fmt or "documentary_empathy" in fmt) and "high_tension" not in mood:
            ctx.append("late_night_chill")
        if season_number in (1, 2):
            ctx.append("deep_fan_cut")

        if "chase" in fmt or "betrayal_mindgame" in themes:
            intensity = "high_focus"
        elif "talk_studio" in fmt or "calendar_annual" in fmt:
            intensity = "background_easy"
        else:
            intensity = "medium_engage"

    def _uniq(seq: list[str], limit: int) -> list[str]:
        out: list[str] = []
        for x in seq:
            if x not in out:
                out.append(x)
        return out[:limit]

    return OntologyTags(
        format=_uniq(fmt, 3),
        themes=_uniq(themes, 4),
        members_focus=_uniq(members, 4),
        mood=_uniq(mood, 3),
        viewing_context=_uniq(ctx, 3),
        intensity=intensity,
    )


def _infer_sub_themes(
    ontology: OntologyTags,
    title_ko: str,
    synopsis_ko: str,
    guests: list[str] | None = None,
) -> list[str]:
    text = f"{title_ko} {synopsis_ko}".lower()
    out: list[str] = []

    def _add(st_id: str) -> None:
        if st_id not in out:
            out.append(st_id)

    if "chase" in ontology.format or any(k in text for k in ["추격", "꼬리", "숨바꼭질", "공개수배"]):
        _add("sub:psychological_chase")
    if "betrayal_mindgame" in ontology.themes and any(k in text for k in ["딜레마", "거짓말", "밀고", "연합", "게임", "히든카드"]):
        _add("sub:prisoner_dilemma")
    if any(k in text for k in ["무인도", "알바", "생존", "훈련", "혹한기", "진짜 사나이"]):
        _add("sub:extreme_survival")
    if "long_project" in ontology.format and any(k in text for k in ["봅슬레이", "레슬링", "조정", "에어로빅", "레이서", "올림픽", "복싱", "컬링", "스포츠"]):
        _add("sub:sports_blood_sweat")
    if "music_festival" in ontology.format or "토토가" in text or "가요제" in text:
        _add("sub:90s_revival")
    if any(k in text for k in ["12살", "어린시절", "추억", "첫사랑", "사랑을 싣고", "7080"]):
        _add("sub:childhood_memory")
    if "parody_movie" in ontology.themes and any(k in text for k in ["패러디", "드라마", "영화", "아수라", "마션", "곡성", "프리즌"]):
        _add("sub:cinema_drama_parody")
    if any(k in text for k in ["무한상사", "선거", "의회", "청문회", "불만제로", "홈쇼핑", "면접"]):
        _add("sub:office_satire")
    if "food_mukbang" in ontology.themes:
        if any(k in text for k in ["뉴욕", "한식", "배달", "식객", "집밥"]):
            _add("sub:korean_food_global")
        else:
            _add("sub:mukbang_bet")
    if "audience_together" in ontology.themes:
        if any(k in text for k in ["콘서트", "가요제", "팬", "캠핑"]):
            _add("sub:fan_concert")
        else:
            _add("sub:citizen_participation")
    if "hawasu" in ontology.members_focus or "nomad_chul" in ontology.members_focus or "친해지길" in text:
        _add("sub:duo_tiki_taka")
    if guests or "character_chemistry" in ontology.themes:
        if guests or any(k in text for k in ["게스트", "특집", "김연아", "이나영", "잭 블랙", "지드래곤"]):
            _add("sub:guest_synergy")
    if "history_culture" in ontology.themes:
        if any(k in text for k in ["동포", "배달", "우토로", "하시마", "한글"]):
            _add("sub:overseas_diaspora")
        else:
            _add("sub:korean_modern_history")

    # Fallback mapped cleanly from primary theme
    theme_fallback = {
        "betrayal_mindgame": "sub:psychological_chase",
        "teamwork_crisis": "sub:extreme_survival",
        "nostalgia_retro": "sub:childhood_memory",
        "parody_movie": "sub:cinema_drama_parody",
        "food_mukbang": "sub:mukbang_bet",
        "audience_together": "sub:citizen_participation",
        "character_chemistry": "sub:duo_tiki_taka",
        "history_culture": "sub:korean_modern_history",
    }
    if not out and ontology.themes:
        _add(theme_fallback.get(ontology.themes[0], "sub:duo_tiki_taka"))
    return out[:3]


def _resolve_series_group(special_id: str, title_ko: str, ont: OntologyTags) -> tuple[str, str]:
    if special_id in ("sp-s01-reckless-challenge", "sp-s02-unreasonable-challenge", "sp-s02-master-of-quiz"):
        gid = "group:season_origin"
        return gid, SERIES_GROUP_LABELS[gid]
    if "infinite-company" in special_id or "무한상사" in title_ko:
        gid = "group:company"
        return gid, SERIES_GROUP_LABELS[gid]
    if any(k in special_id for k in ("episode-100", "episode-200", "episode-300", "episode-400", "1st-anniv", "god-war", "legend", "miss-you-friend")):
        gid = "group:anniversary"
        return gid, SERIES_GROUP_LABELS[gid]
    if "calendar" in special_id or "express" in special_id or "christmas" in special_id or "big-feast" in special_id or "santa" in special_id or "calendar_annual" in ont.format:
        gid = "group:calendar"
        return gid, SERIES_GROUP_LABELS[gid]
    if "chase" in ont.format:
        gid = "group:chase"
        return gid, SERIES_GROUP_LABELS[gid]
    if "music_festival" in ont.format or "totoga" in special_id or "festival" in special_id or "hanamana" in special_id:
        gid = "group:music"
        return gid, SERIES_GROUP_LABELS[gid]
    if "long_project" in ont.format or "yuna-kim" in special_id:
        gid = "group:sports"
        return gid, SERIES_GROUP_LABELS[gid]
    if "travel_variety" in ont.format:
        gid = "group:travel"
        return gid, SERIES_GROUP_LABELS[gid]
    gid = "group:talk_society"
    return gid, SERIES_GROUP_LABELS[gid]


def _merge_special_ontology(episodes: list[Episode], is_season_era: bool) -> OntologyTags:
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

    ctxs = [k for k, _ in ctx_c.most_common(3)]
    if len(episodes) >= 2 and not is_season_era and "binge_arc" not in ctxs:
        ctxs = ["binge_arc", *ctxs][:3]

    return OntologyTags(
        format=[k for k, _ in fmt_c.most_common(3)],
        themes=[k for k, _ in thm_c.most_common(4)],
        members_focus=[k for k, _ in mem_c.most_common(4)],
        mood=[k for k, _ in mood_c.most_common(3)],
        viewing_context=ctxs,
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
                "format": list(cur.get("format") or ["physical_challenge"]),
                "themes": list(cur.get("themes") or ["teamwork_crisis"]),
                "members_focus": ["yoo_jaeseok", "jeong_hyungdon", "no_hongchul", "group_all"],
                "mood": ["chaotic_absurd", "comfort_laugh"],
                "viewing_context": ["meal_companion", "deep_fan_cut"],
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
                    "format": list(cur.get("format") or ["physical_challenge"]),
                    "themes": list(cur.get("themes") or ["teamwork_crisis"]),
                    "members_focus": ["yoo_jaeseok", "park_myungsoo", "group_all"],
                    "mood": ["chaotic_absurd", "comfort_laugh"],
                    "viewing_context": ["meal_companion", "deep_fan_cut"],
                    "intensity": "background_easy",
                }
            else:
                special_id = "sp-s02-master-of-quiz"
                special_title_ko = "퀴즈의 달인 (2기 후반 20부작)"
                special_summary_ko = "스튜디오 토크·퀴즈 포맷으로 전환하며 하하·정준하 합류와 6인 원년 체제를 완성한 20부작입니다."
                special_ontology = {
                    "format": list(cur.get("format") or ["talk_studio"]),
                    "themes": list(cur.get("themes") or ["nostalgia_retro"]),
                    "members_focus": ["yoo_jaeseok", "park_myungsoo", "haha", "group_all"],
                    "mood": ["comfort_laugh", "chaotic_absurd"],
                    "viewing_context": ["meal_companion", "deep_fan_cut"],
                    "intensity": "background_easy",
                }
            is_multi_part = True
        else:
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
        ep_sub_themes = _infer_sub_themes(ontology, title_ko, synopsis_ko, guests)

        prev_id = raw_episodes[idx - 1].episode_id if idx > 0 else None
        next_id = raw_episodes[idx + 1].episode_id if idx + 1 < len(raw_episodes) else None
        related_specials: list[str] = []
        if special_id and special_id in special_meta_by_id:
            related_specials.extend(special_meta_by_id[special_id].get("related_special_ids", []))
            related_specials.extend(special_meta_by_id[special_id].get("co_aired_special_ids", []))
        if raw.season_number == 3 and raw.episode_number in s3_ep_secondary_specials:
            for sec_id in s3_ep_secondary_specials[raw.episode_number]:
                if sec_id not in related_specials:
                    related_specials.append(sec_id)

        runtime_est = 40 if raw.season_number in (1, 2) else (80 if "music_festival" in ontology.format or is_multi_part else 72)

        sig_moment = None
        if has_curated:
            first_sentence = synopsis_ko.split(".")[0].strip()
            if first_sentence and HANGUL_RE.search(first_sentence):
                sig_moment = first_sentence[:80]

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
            sub_themes=ep_sub_themes,
            signature_moment_ko=sig_moment,
            relations=EpisodeRelations(
                prev_episode_id=prev_id,
                next_episode_id=next_id,
                sequel_ids=[],
                related_special_ids=list(dict.fromkeys(related_specials)),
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

    # Build symmetric related_special_ids and symmetric co_aired_special_ids across all Special IDs present
    present_special_ids = set(special_episodes_map.keys())
    symmetric_related: dict[str, list[str]] = defaultdict(list)
    symmetric_co_aired: dict[str, list[str]] = defaultdict(list)

    for sid, sp_meta in special_meta_by_id.items():
        if sid not in present_special_ids:
            continue
        for tgt in list(sp_meta.get("related_special_ids", [])) + list(sp_meta.get("sequel_special_ids", [])):
            if tgt != sid and tgt in present_special_ids:
                if tgt not in symmetric_related[sid]:
                    symmetric_related[sid].append(tgt)
                if sid not in symmetric_related[tgt]:
                    symmetric_related[tgt].append(sid)
        for co_tgt in sp_meta.get("co_aired_special_ids", []):
            if co_tgt != sid and co_tgt in present_special_ids:
                if co_tgt not in symmetric_co_aired[sid]:
                    symmetric_co_aired[sid].append(co_tgt)
                if sid not in symmetric_co_aired[co_tgt]:
                    symmetric_co_aired[co_tgt].append(sid)
                if co_tgt not in symmetric_related[sid]:
                    symmetric_related[sid].append(co_tgt)
                if sid not in symmetric_related[co_tgt]:
                    symmetric_related[co_tgt].append(sid)

    # Also bridge S1 & S2 seasonal specials chronologically
    for a, b in (
        ("sp-s01-reckless-challenge", "sp-s02-unreasonable-challenge"),
        ("sp-s02-unreasonable-challenge", "sp-s02-master-of-quiz"),
    ):
        if a in present_special_ids and b in present_special_ids:
            if b not in symmetric_related[a]:
                symmetric_related[a].append(b)
            if a not in symmetric_related[b]:
                symmetric_related[b].append(a)

    # Build Special[] sorted chronologically by first episode
    specials: list[Special] = []
    ordered_special_ids = sorted(
        special_episodes_map.keys(),
        key=lambda sid: special_episodes_map[sid][0].global_number,
    )
    ep_by_id_map = {e.episode_id: e for e in enriched}

    for sid in ordered_special_ids:
        sp_eps = special_episodes_map[sid]
        meta = special_info_map[sid]
        sp_curated = special_meta_by_id.get(sid, {})
        era_counts = Counter(e.era_id for e in sp_eps)
        era_id = era_counts.most_common(1)[0][0]
        is_season_era = sid in (
            "sp-s01-reckless-challenge",
            "sp-s02-unreasonable-challenge",
            "sp-s02-master-of-quiz",
        )
        sp_type = (
            SpecialType.SEASON_ERA
            if is_season_era
            else (SpecialType.MULTI_ARC if len(sp_eps) >= 2 else SpecialType.SINGLE_CLASSIC)
        )
        sp_ont = _merge_special_ontology(sp_eps, is_season_era=is_season_era)
        grp_id, grp_lbl = _resolve_series_group(sid, meta["title_ko"], sp_ont)
        sp_guests = [g for e in sp_eps for g in e.guests]
        sp_sub_themes = _infer_sub_themes(sp_ont, meta["title_ko"], meta["summary_ko"], sp_guests)

        entry_ep = sp_curated.get("entry_episode_id")
        if entry_ep and entry_ep not in ep_by_id_map:
            entry_ep = None
        if not entry_ep:
            entry_ep = sp_eps[0].episode_id

        sequel_ids = [
            sq for sq in sp_curated.get("sequel_special_ids", [])
            if sq in present_special_ids and sq != sid
        ]
        if sid == "sp-s01-reckless-challenge" and "sp-s02-unreasonable-challenge" in present_special_ids:
            sequel_ids = ["sp-s02-unreasonable-challenge"]
        elif sid == "sp-s02-unreasonable-challenge" and "sp-s02-master-of-quiz" in present_special_ids:
            sequel_ids = ["sp-s02-master-of-quiz"]

        chapters = [
            SubArcChapter(**ch)
            for ch in S1_S2_SUB_ARC_CHAPTERS.get(sid, [])
            if all(eid in ep_by_id_map for eid in ch["episode_ids"])
        ]

        quotes = list(SIGNATURE_QUOTES_BY_SPECIAL.get(sid, []))
        if not quotes and len(sp_eps) >= 2:
            quotes = [meta["title_ko"]]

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
                ontology=sp_ont,
                playlist_id=None,
                availability_status=AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE,
                total_original_parts=0,
                total_duration_sec=0,
                special_type=sp_type,
                entry_episode_id=entry_ep,
                co_aired_special_ids=list(symmetric_co_aired.get(sid, [])),
                series_group_id=grp_id,
                series_group_label=grp_lbl,
                sub_themes=sp_sub_themes,
                signature_quotes=quotes,
                related_special_ids=list(symmetric_related.get(sid, [])),
                sequel_special_ids=sequel_ids,
                sub_arc_chapters=chapters,
            )
        )

    # Auto-link remaining standalone specials to same series_group_id & same-era/format peers
    # so 70% empty relations drop drastically with real thematic neighbors
    by_group: dict[str, list[Special]] = defaultdict(list)
    by_era_fmt: dict[tuple[str, str], list[Special]] = defaultdict(list)
    for sp in specials:
        if sp.series_group_id:
            by_group[sp.series_group_id].append(sp)
        if sp.ontology.format:
            by_era_fmt[(sp.era_id, sp.ontology.format[0])].append(sp)

    sp_by_id = {sp.special_id: sp for sp in specials}
    for sp in specials:
        if not sp.related_special_ids:
            peers: list[Special] = []
            # Prefer multi-arc/flagship specials in same series_group or era+format
            for cand in by_era_fmt.get((sp.era_id, sp.ontology.format[0]), []):
                if cand.special_id != sp.special_id:
                    peers.append(cand)
            for cand in by_group.get(sp.series_group_id or "", []):
                if cand.special_id != sp.special_id and cand not in peers:
                    peers.append(cand)
            # Sort by multi_arc priority then proximity in start_date
            sp_g0 = ep_by_id_map[sp.episode_ids[0]].global_number
            peers.sort(
                key=lambda c: (
                    0 if c.episode_count >= 2 else 1,
                    abs(ep_by_id_map[c.episode_ids[0]].global_number - sp_g0),
                )
            )
            sp.related_special_ids = [c.special_id for c in peers[:3]]

    # Sync Episode.relations (sequel_ids & related_special_ids) from finalized Special links
    for ep in enriched:
        if ep.special_id and ep.special_id in sp_by_id:
            sp_obj = sp_by_id[ep.special_id]
            seq_ep_ids: list[str] = []
            for seq_sp_id in sp_obj.sequel_special_ids:
                seq_sp = sp_by_id.get(seq_sp_id)
                if seq_sp:
                    target_eid = seq_sp.entry_episode_id or seq_sp.episode_ids[0]
                    if target_eid not in seq_ep_ids:
                        seq_ep_ids.append(target_eid)
            ep.relations.sequel_ids = seq_ep_ids
            for rel_sid in sp_obj.related_special_ids:
                if rel_sid != ep.special_id and rel_sid not in ep.relations.related_special_ids:
                    ep.relations.related_special_ids.append(rel_sid)

    return enriched, specials


def _short_graph_label(label_ko: str) -> str:
    """Shorten a Korean label cleanly to <= 12 characters for compact SVG rendering."""
    cleaned = re.sub(r"\([^)]*\)", "", label_ko).strip()
    without_special = re.sub(r"\s*특집$", "", cleaned).strip()
    if without_special and HANGUL_RE.search(without_special):
        cleaned = without_special
    cleaned = re.sub(r"\s+", " ", cleaned)
    if len(cleaned) <= 12:
        return cleaned
    if "·" in cleaned:
        head = cleaned.split("·", 1)[0].strip()
        if 2 <= len(head) <= 12 and HANGUL_RE.search(head):
            return head
    if " - " in cleaned:
        head = cleaned.split(" - ", 1)[0].strip()
        if 2 <= len(head) <= 12 and HANGUL_RE.search(head):
            return head
    return cleaned[:11].rstrip() + "…"


def _build_years_summary(episodes: list[Episode], specials: list[Special]) -> list[YearSummary]:
    eps_by_year: dict[int, list[Episode]] = defaultdict(list)
    for ep in episodes:
        eps_by_year[int(ep.air_date[:4])].append(ep)

    sp_by_id = {sp.special_id: sp for sp in specials}
    summaries: list[YearSummary] = []

    for yr in range(2005, 2019):
        yr_eps = eps_by_year.get(yr, [])
        avail_counts = {s: 0 for s in AvailabilityStatus}
        era_ids: list[str] = []
        cast_c: Counter[str] = Counter()
        sp_yr_ep_counts: Counter[str] = Counter()

        for ep in yr_eps:
            avail_counts[ep.youtube.availability_status] += 1
            if ep.era_id not in era_ids:
                era_ids.append(ep.era_id)
            cast_c.update(ep.cast_members)
            if ep.special_id:
                sp_yr_ep_counts[ep.special_id] += 1

        # Highlight top specials active in this year
        cand_sp_ids = sorted(
            sp_yr_ep_counts.keys(),
            key=lambda sid: (
                sp_by_id[sid].episode_count if sid in sp_by_id else 1,
                sp_yr_ep_counts[sid],
                1 if (sid in sp_by_id and sp_by_id[sid].availability_status != AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE) else 0,
            ),
            reverse=True,
        )
        summaries.append(
            YearSummary(
                year=yr,
                episode_count=len(yr_eps),
                era_ids=era_ids,
                key_cast=[name for name, _ in cast_c.most_common(7)],
                availability_counts=avail_counts,
                highlight_special_ids=cand_sp_ids[:4],
            )
        )
    return summaries


def _build_ontology_graph(
    specials: list[Special],
) -> tuple[list[OntologyGraphNode], list[OntologyGraphEdge]]:
    """
    Build typed ontology knowledge graph connecting 100% of multi-episode specials
    and flagship single classics across bounded clusters (12-22 nodes per primary cluster).
    """
    nodes: dict[str, OntologyGraphNode] = {}
    edges: list[OntologyGraphEdge] = []
    seen_edge_keys: set[tuple[str, str, str]] = set()

    def _add_node(node: OntologyGraphNode) -> None:
        if node.id not in nodes:
            nodes[node.id] = node

    def _add_edge(src: str, tgt: str, kind: GraphEdgeKind, label_ko: str | None = None, weight: int = 1) -> None:
        if src == tgt or src not in nodes or tgt not in nodes:
            return
        key = (src, tgt, kind.value)
        if key in seen_edge_keys:
            return
        seen_edge_keys.add(key)
        edges.append(
            OntologyGraphEdge(
                id=f"edge:{len(edges) + 1}",
                source=src,
                target=tgt,
                kind=kind,
                label_ko=label_ko,
                weight=weight,
            )
        )

    # 1. Hub nodes (clusters: chase, music, company, sports, hub, travel)
    cluster_hubs = [
        ("group:chase", GraphNodeKind.SERIES_GROUP, "추격전 계보", "추격전 계보", "chase"),
        ("fmt:chase", GraphNodeKind.FORMAT, "추격전·심리전", "추격·심리", "chase"),
        ("thm:betrayal_mindgame", GraphNodeKind.THEME, "배신·두뇌싸움", "배신·두뇌", "chase"),
        ("group:music", GraphNodeKind.SERIES_GROUP, "가요제·토토가 계보", "가요제 계보", "music"),
        ("fmt:music_festival", GraphNodeKind.FORMAT, "가요제·음악·공연", "가요·공연", "music"),
        ("thm:nostalgia_retro", GraphNodeKind.THEME, "레트로·90년대·토토가", "레트로·90", "music"),
        ("group:company", GraphNodeKind.SERIES_GROUP, "무한상사 계보", "무한상사", "company"),
        ("fmt:sitcom_skit", GraphNodeKind.FORMAT, "무한상사·상황극·콩트", "상황극·콩트", "company"),
        ("group:sports", GraphNodeKind.SERIES_GROUP, "장기 스포츠 계보", "장기 스포츠", "sports"),
        ("fmt:long_project", GraphNodeKind.FORMAT, "장기 프로젝트·스포츠", "장기 도전자", "sports"),
        ("thm:teamwork_crisis", GraphNodeKind.THEME, "협동·위기탈출", "협동·위기", "sports"),
        ("group:travel", GraphNodeKind.SERIES_GROUP, "해외·생존 계보", "해외·생존", "travel"),
        ("fmt:travel_variety", GraphNodeKind.FORMAT, "여행·해외·바캉스", "여행·해외", "travel"),
        ("group:anniversary", GraphNodeKind.SERIES_GROUP, "기념·어워즈 계보", "기념·어워즈", "hub"),
        ("group:talk_society", GraphNodeKind.SERIES_GROUP, "토크·사회·배달 계보", "토크·배달", "hub"),
        ("group:calendar", GraphNodeKind.SERIES_GROUP, "달력·연말 계보", "달력·연말", "calendar"),
        ("group:season_origin", GraphNodeKind.SERIES_GROUP, "초창기 1·2기 원년", "1·2기 원년", "hub"),
    ]
    for nid, nkind, lbl, slbl, cid in cluster_hubs:
        _add_node(
            OntologyGraphNode(
                id=nid,
                kind=nkind,
                label_ko=lbl,
                short_label_ko=slbl[:12],
                cluster_id=cid,
            )
        )

    # 2. 6 Era nodes in 'hub' cluster
    for era in ERAS_DATA:
        eid = str(era["era_id"])
        _add_node(
            OntologyGraphNode(
                id=f"era:{eid}",
                kind=GraphNodeKind.ERA,
                label_ko=str(era["name_ko"]),
                short_label_ko=str(era["short_label"])[:12],
                cluster_id="hub",
                era_id=eid,
                year=int(str(era["start_date"])[:4]),
                episode_count=int(era["episode_count"]),
            )
        )

    # 3. Include 100% of multi-episode specials + flagship single classics
    flagship_singles = {
        "sp-jeong-buys-2011",
        "sp-haha-guerrilla-2008",
        "sp-war-of-money-1",
        "sp-yuna-kim-2007",
        "sp-yuna-kim-2009",
        "sp-hanamana-3",
        "sp-calendar-2012",
        "sp-do-as-you-say-2012",
        "sp-hide-and-seek-2013",
        "sp-where-are-we-going-2013",
        "sp-peoples-assembly-2017",
        "sp-future-lab-2017",
        "sp-s03-e465",
        "sp-s03-e498",
        "sp-s03-e541",
    }

    group_to_cluster = {
        "group:chase": "chase",
        "group:music": "music",
        "group:company": "company",
        "group:sports": "sports",
        "group:travel": "travel",
        "group:calendar": "calendar",
        "group:anniversary": "hub",
        "group:season_origin": "hub",
        "group:talk_society": "talk",
    }

    selected_specials = [
        sp for sp in specials
        if sp.episode_count >= 2 or sp.special_id in flagship_singles
    ]

    # Track primary cluster counts so each of the 5 UI clusters stays bounded (<= 21 nodes total)
    cluster_special_counts: Counter[str] = Counter()

    def _assign_cluster(sp: Special) -> str:
        base_cid = group_to_cluster.get(sp.series_group_id or "", "talk")
        if sp.special_id in (
            "sp-myungsoo-12-2011",
            "sp-good-brothers-2010",
            "sp-legal-eagles-2010",
            "sp-tv-channel-2009",
            "sp-pd-special-force",
            "sp-mudo-dream-2015",
            "sp-mudo-night-2017",
            "sp-drama-2007",
        ):
            return "company"
        # Keep 'hub' reserved for eras + season origin + key anniversary milestones (<= 21 total including 9 hubs/eras)
        if base_cid == "hub":
            if sp.special_id in (
                "sp-s01-reckless-challenge",
                "sp-s02-unreasonable-challenge",
                "sp-s02-master-of-quiz",
                "sp-episode-100",
                "sp-episode-200",
                "sp-episode-300",
                "sp-episode-400",
                "sp-god-war-2016",
                "sp-miss-you-friend-2018",
            ):
                return "hub"
            return "talk"
        # Cap primary clusters at 18 special nodes (+ ~3 hub nodes = <= 21)
        if base_cid in ("chase", "music", "company", "sports") and cluster_special_counts[base_cid] >= 18:
            return "archive_ext"
        return base_cid

    for sp in selected_specials:
        cid = _assign_cluster(sp)
        cluster_special_counts[cid] += 1
        _add_node(
            OntologyGraphNode(
                id=sp.special_id,
                kind=GraphNodeKind.SPECIAL,
                label_ko=sp.title_ko,
                short_label_ko=_short_graph_label(sp.title_ko),
                cluster_id=cid,
                special_id=sp.special_id,
                era_id=sp.era_id,
                year=int(sp.start_date[:4]),
                episode_count=sp.episode_count,
                availability_status=sp.availability_status,
            )
        )

    # Ensure key hub specials like sp-election-2014 & sp-delivery-2015 connect to hub too
    for sp in selected_specials:
        sid = sp.special_id
        # Sequel edges
        for seq_id in sp.sequel_special_ids:
            _add_edge(sid, seq_id, GraphEdgeKind.SEQUEL_OF, "후속 계보", weight=3)
        # Co-aired bridge edges
        for co_id in sp.co_aired_special_ids:
            a, b = sorted((sid, co_id))
            _add_edge(a, b, GraphEdgeKind.CO_AIRED_BRIDGE, "동일 회차 합본", weight=3)
        # Related / spin-off edges
        for rel_id in sp.related_special_ids:
            if rel_id not in sp.sequel_special_ids and rel_id not in sp.co_aired_special_ids:
                _add_edge(sid, rel_id, GraphEdgeKind.SPIN_OFF, "연관 특집", weight=2)
        # Group / Format / Theme / Era edges
        if sp.series_group_id and sp.series_group_id in nodes:
            _add_edge(sp.series_group_id, sid, GraphEdgeKind.SAME_FORMAT, sp.series_group_label, weight=2)
        if sp.ontology.format and f"fmt:{sp.ontology.format[0]}" in nodes:
            _add_edge(f"fmt:{sp.ontology.format[0]}", sid, GraphEdgeKind.SAME_FORMAT, None, weight=1)
        for thm in sp.ontology.themes:
            if f"thm:{thm}" in nodes:
                _add_edge(f"thm:{thm}", sid, GraphEdgeKind.SHARED_THEME, None, weight=1)
        era_node_id = f"era:{sp.era_id}"
        if era_node_id in nodes and (sp.episode_count >= 3 or sid in (
            "sp-s01-reckless-challenge", "sp-s02-master-of-quiz", "sp-desert-island-2007",
            "sp-money-bag", "sp-totoga-1", "sp-wanted-2015", "sp-totoga-3-hot", "sp-miss-you-friend-2018",
        )):
            _add_edge(era_node_id, sid, GraphEdgeKind.ERA_HIGHLIGHT, "시대 대표작", weight=2)

    return list(nodes.values()), edges


def build_ontology_config(
    episodes: list[Episode] | None = None,
    specials: list[Special] | None = None,
) -> OntologyConfig:
    """Return the 6-axis ontology taxonomy, 5-step TastePicker questions, sub-themes, 2005-2018 years, and graph."""
    sub_themes = [SubThemeItem(**item) for item in SUB_THEMES_DATA]
    years = _build_years_summary(episodes, specials) if (episodes and specials) else []
    graph_nodes, graph_edges = _build_ontology_graph(specials) if specials else ([], [])
    return OntologyConfig(
        axes=ONTOLOGY_CONFIG_DATA["axes"],
        taste_questions=ONTOLOGY_CONFIG_DATA["taste_questions"],
        sub_themes=sub_themes,
        years=years,
        graph_nodes=graph_nodes,
        graph_edges=graph_edges,
    )
