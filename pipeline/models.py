from __future__ import annotations

import re
from datetime import date
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, field_validator, model_validator

EPISODE_ID_RE = re.compile(r"^ic-s(?:01|02|03)-e\d{3}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HANGUL_RE = re.compile(r"[가-힣]")

MIN_AIR_DATE = date(2005, 4, 23)
MAX_AIR_DATE = date(2018, 4, 30)

OBUNSUNSAK_CHANNEL_ID = "UC9idb-NIhZrI6wkPesc3MUg"
EDITED_OR_UNAVAILABLE_TIERS = {
    "edited_highlight",
    "edited_compilation",
    "unavailable",
}
ORIGINAL_TIERS = {
    "original_full_part",
    "original_single_full",
    "original_segmented_playlist",
}
VALID_INTENSITIES = {"background_easy", "medium_engage", "high_focus"}


class AvailabilityStatus(str, Enum):
    FULL_AVAILABLE = "full_available"
    PARTIAL_AVAILABLE = "partial_available"
    SEGMENTED_ONLY = "segmented_only"
    UNAVAILABLE_ON_YOUTUBE = "unavailable_on_youtube"


class CanonicalTier(str, Enum):
    ORIGINAL_FULL_PART = "original_full_part"
    ORIGINAL_SINGLE_FULL = "original_single_full"
    ORIGINAL_SEGMENTED_PLAYLIST = "original_segmented_playlist"
    EDITED_HIGHLIGHT = "edited_highlight"
    EDITED_COMPILATION = "edited_compilation"
    UNAVAILABLE = "unavailable"


class KoSource(str, Enum):
    YOUTUBE_OFFICIAL = "youtube_official"
    KOWIKI = "kowiki"
    CURATED_KO = "curated_ko"
    ENWIKI_LOCALIZED = "enwiki_localized"


class PlaylistKind(str, Enum):
    OFFICIAL_SPECIAL = "official_special"
    OFFICIAL_MONTHLY = "official_monthly"
    OFFICIAL_EPISODE_SEGMENTED = "official_episode_segmented"
    CURATED_OFFICIAL_SPECIAL = "curated_official_special"


class SpecialType(str, Enum):
    MULTI_ARC = "multi_arc"
    SEASON_ERA = "season_era"
    SINGLE_CLASSIC = "single_classic"


class GraphNodeKind(str, Enum):
    SPECIAL = "special"
    SERIES_GROUP = "series_group"
    FORMAT = "format"
    THEME = "theme"
    ERA = "era"


class GraphEdgeKind(str, Enum):
    SEQUEL_OF = "sequel_of"
    SPIN_OFF = "spin_off"
    CO_AIRED_BRIDGE = "co_aired_bridge"
    SAME_FORMAT = "same_format"
    SHARED_THEME = "shared_theme"
    ERA_HIGHLIGHT = "era_highlight"


def _validate_air_date(value: str) -> str:
    if not DATE_RE.match(value):
        raise ValueError(f"air_date must be YYYY-MM-DD, got {value!r}")
    parsed = date.fromisoformat(value)
    if parsed < MIN_AIR_DATE or parsed > MAX_AIR_DATE:
        raise ValueError(
            f"air_date {value} out of allowed Infinite Challenge range "
            f"[{MIN_AIR_DATE.isoformat()}..{MAX_AIR_DATE.isoformat()}]"
        )
    return value


def _validate_hangul_nonempty(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} must not be empty")
    if not HANGUL_RE.search(cleaned):
        raise ValueError(f"{field_name} must contain at least one Hangul character: {cleaned!r}")
    return cleaned


class RawEpisode(BaseModel):
    episode_id: str
    global_number: int = Field(ge=1, le=616)
    season_number: int = Field(ge=1, le=3)
    season_label: str
    episode_number: int = Field(ge=1, le=563)
    air_date: str
    title_en: str
    title_ko_wiki: Optional[str] = None
    synopsis_en: str = ""
    guests_raw: str = ""
    notes_raw: str = ""
    tvmaze_id: Optional[int] = None

    @field_validator("episode_id")
    @classmethod
    def check_episode_id(cls, v: str) -> str:
        if not EPISODE_ID_RE.match(v):
            raise ValueError(f"Invalid episode_id format: {v!r}")
        return v

    @field_validator("air_date")
    @classmethod
    def check_air_date(cls, v: str) -> str:
        return _validate_air_date(v)


class Era(BaseModel):
    era_id: str
    name_ko: str
    short_label: str
    start_date: str
    end_date: str
    episode_count: int = Field(ge=1)
    summary_ko: str
    core_cast: list[str]

    @field_validator("start_date", "end_date")
    @classmethod
    def check_dates(cls, v: str) -> str:
        return _validate_air_date(v)

    @field_validator("name_ko", "short_label", "summary_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class OntologyAxisItem(BaseModel):
    id: str
    label_ko: str
    description_ko: str

    @field_validator("label_ko", "description_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class TasteOption(BaseModel):
    option_id: str
    label_ko: str
    hint_ko: str
    tag_weights: dict[str, float] = Field(default_factory=dict)
    era_ids: Optional[list[str]] = None

    @field_validator("label_ko", "hint_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class TasteQuestion(BaseModel):
    question_id: str
    step_order: int = Field(ge=1)
    prompt_ko: str
    multi_select: bool = False
    options: list[TasteOption] = Field(min_length=1)

    @field_validator("prompt_ko")
    @classmethod
    def check_prompt(cls, v: str) -> str:
        return _validate_hangul_nonempty(v, "prompt_ko")


class SubArcChapter(BaseModel):
    chapter_id: str
    title_ko: str
    episode_ids: list[str] = Field(min_length=1)
    summary_ko: str

    @field_validator("title_ko", "summary_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class SubThemeItem(BaseModel):
    id: str
    parent_theme_id: str
    label_ko: str
    description_ko: str

    @field_validator("label_ko", "description_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class YearSummary(BaseModel):
    year: int = Field(ge=2005, le=2018)
    episode_count: int = Field(ge=0)
    era_ids: list[str] = Field(default_factory=list)
    key_cast: list[str] = Field(default_factory=list)
    availability_counts: dict[AvailabilityStatus, int]
    highlight_special_ids: list[str] = Field(default_factory=list)


class OntologyGraphNode(BaseModel):
    id: str
    kind: GraphNodeKind
    label_ko: str
    short_label_ko: str = Field(min_length=1, max_length=12)
    cluster_id: str
    special_id: Optional[str] = None
    era_id: Optional[str] = None
    year: Optional[int] = Field(default=None, ge=2005, le=2018)
    episode_count: Optional[int] = Field(default=None, ge=0)
    availability_status: Optional[AvailabilityStatus] = None

    @field_validator("label_ko", "short_label_ko")
    @classmethod
    def check_hangul(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class OntologyGraphEdge(BaseModel):
    id: str
    source: str
    target: str
    kind: GraphEdgeKind
    label_ko: Optional[str] = None
    weight: int = Field(default=1, ge=1, le=3)

    @model_validator(mode="after")
    def check_no_self_loop(self) -> "OntologyGraphEdge":
        if self.source == self.target:
            raise ValueError(f"Self-loop edge not allowed: {self.source!r}")
        return self


class ThumbnailProbeStats(BaseModel):
    verified_live_count: int = Field(default=0, ge=0)
    optimistic_fallback_count: int = Field(default=0, ge=0)
    maxres_count: int = Field(default=0, ge=0)
    sd_count: int = Field(default=0, ge=0)
    hq_count: int = Field(default=0, ge=0)
    mq_count: int = Field(default=0, ge=0)


class OntologyConfig(BaseModel):
    axes: dict[str, list[OntologyAxisItem]]
    taste_questions: list[TasteQuestion] = Field(min_length=1)
    sub_themes: list[SubThemeItem] = Field(default_factory=list)
    years: list[YearSummary] = Field(default_factory=list)
    graph_nodes: list[OntologyGraphNode] = Field(default_factory=list)
    graph_edges: list[OntologyGraphEdge] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_graph_integrity(self) -> "OntologyConfig":
        if self.graph_edges:
            node_ids = {n.id for n in self.graph_nodes}
            for edge in self.graph_edges:
                if edge.source not in node_ids or edge.target not in node_ids:
                    raise ValueError(
                        f"Graph edge {edge.id!r} references missing node: "
                        f"source={edge.source!r}, target={edge.target!r}"
                    )
        return self

    @field_validator("axes")
    @classmethod
    def check_axes_keys(cls, v: dict[str, list[OntologyAxisItem]]) -> dict[str, list[OntologyAxisItem]]:
        required = {
            "format",
            "themes",
            "members_focus",
            "mood",
            "viewing_context",
            "intensity",
        }
        missing = required - set(v.keys())
        if missing:
            raise ValueError(f"Missing ontology axes: {sorted(missing)}")
        for k, items in v.items():
            if not items:
                raise ValueError(f"Ontology axis {k!r} must not be empty")
        return v


class OntologyTags(BaseModel):
    format: list[str] = Field(min_length=1)
    themes: list[str] = Field(min_length=1)
    members_focus: list[str] = Field(min_length=1)
    mood: list[str] = Field(min_length=1)
    viewing_context: list[str] = Field(min_length=1)
    intensity: str

    @field_validator("intensity")
    @classmethod
    def check_intensity(cls, v: str) -> str:
        if v not in VALID_INTENSITIES:
            raise ValueError(f"Invalid intensity {v!r}; expected one of {sorted(VALID_INTENSITIES)}")
        return v


class EpisodeRelations(BaseModel):
    prev_episode_id: Optional[str] = None
    next_episode_id: Optional[str] = None
    sequel_ids: list[str] = Field(default_factory=list)
    related_special_ids: list[str] = Field(default_factory=list)

    @field_validator("prev_episode_id", "next_episode_id")
    @classmethod
    def check_rel_ep_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and not EPISODE_ID_RE.match(v):
            raise ValueError(f"Invalid related episode_id: {v!r}")
        return v


class YouTubePart(BaseModel):
    video_id: str = Field(min_length=5)
    part_index: int = Field(ge=1)
    special_playlist_index: Optional[int] = Field(default=None, ge=1)
    title: str = Field(min_length=1)
    channel_id: str = Field(min_length=5)
    channel_name: str = Field(min_length=1)
    duration_sec: int = Field(ge=0)
    tier: CanonicalTier
    match_confidence: float = Field(ge=0.0, le=1.0)
    match_reason: str = Field(min_length=1)
    thumbnail_url: str = ""
    hq_thumbnail_url: str = ""

    @model_validator(mode="after")
    def populate_thumbnails(self) -> "YouTubePart":
        if not self.thumbnail_url:
            self.thumbnail_url = f"https://i.ytimg.com/vi/{self.video_id}/maxresdefault.jpg"
        if not self.hq_thumbnail_url:
            self.hq_thumbnail_url = f"https://i.ytimg.com/vi/{self.video_id}/sddefault.jpg"
        return self


class EpisodeYouTubeInfo(BaseModel):
    availability_status: AvailabilityStatus = AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    canonical_tier: CanonicalTier = CanonicalTier.UNAVAILABLE
    episode_playlist_id: Optional[str] = None
    special_playlist_id: Optional[str] = None
    parts: list[YouTubePart] = Field(default_factory=list)
    dedup_removed_count: int = Field(default=0, ge=0)

    @model_validator(mode="after")
    def validate_youtube_invariants(self) -> "EpisodeYouTubeInfo":
        # Check unique video_id, unique part_index, and ascending part_index
        seen_videos: set[str] = set()
        seen_parts: set[int] = set()
        prev_idx = 0
        for part in self.parts:
            if part.video_id in seen_videos:
                raise ValueError(f"Duplicate video_id {part.video_id!r} inside episode parts")
            seen_videos.add(part.video_id)
            if part.part_index in seen_parts:
                raise ValueError(f"Duplicate part_index {part.part_index} inside episode parts")
            seen_parts.add(part.part_index)
            if part.part_index < prev_idx:
                raise ValueError("parts must be sorted in ascending order of part_index")
            prev_idx = part.part_index

        # Original canonical_tier must never contain edited/highlight/unavailable or 5minstealer parts
        if self.canonical_tier.value in ORIGINAL_TIERS:
            for part in self.parts:
                if part.tier.value in EDITED_OR_UNAVAILABLE_TIERS:
                    raise ValueError(
                        f"Edited/unavailable tier {part.tier.value!r} cannot be placed inside "
                        f"original canonical_tier {self.canonical_tier.value!r}"
                    )
                if part.channel_id == OBUNSUNSAK_CHANNEL_ID:
                    raise ValueError("오분순삭 channel cannot be placed inside original canonical slot")
                if "🔴" in part.title or "라이브스트리밍" in part.title:
                    raise ValueError(f"LIVE stream cannot be placed inside original slot: {part.title!r}")

        # Playlist separation: episode_playlist_id and special_playlist_id must not collide
        if (
            self.episode_playlist_id is not None
            and self.special_playlist_id is not None
            and self.episode_playlist_id == self.special_playlist_id
        ):
            raise ValueError("episode_playlist_id and special_playlist_id must be strictly separated")

        return self


class Episode(BaseModel):
    episode_id: str
    global_number: int = Field(ge=1, le=616)
    era_id: str
    season_number: int = Field(ge=1, le=3)
    season_label: str
    episode_number: int = Field(ge=1, le=563)
    air_date: str
    title_ko: str
    title_en: str
    ko_source: KoSource
    special_id: Optional[str] = None
    synopsis_ko: str
    synopsis_en: str = ""
    filming_locations: list[str] = Field(default_factory=list)
    cast_members: list[str] = Field(default_factory=list)
    guests: list[str] = Field(default_factory=list)
    runtime_min_est: int = Field(ge=10, le=240)
    ontology: OntologyTags
    relations: EpisodeRelations
    thumbnail_url: Optional[str] = None
    hq_thumbnail_url: Optional[str] = None
    sub_themes: list[str] = Field(default_factory=list)
    signature_moment_ko: Optional[str] = None
    youtube: EpisodeYouTubeInfo = Field(default_factory=EpisodeYouTubeInfo)

    @field_validator("episode_id")
    @classmethod
    def check_episode_id(cls, v: str) -> str:
        if not EPISODE_ID_RE.match(v):
            raise ValueError(f"Invalid episode_id format: {v!r}")
        return v

    @field_validator("air_date")
    @classmethod
    def check_air_date(cls, v: str) -> str:
        return _validate_air_date(v)

    @field_validator("title_ko", "synopsis_ko")
    @classmethod
    def check_korean_fields(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)


class Special(BaseModel):
    special_id: str
    title_ko: str
    summary_ko: str
    era_id: str
    episode_ids: list[str] = Field(min_length=1)
    episode_count: int = Field(ge=1)
    start_date: str
    end_date: str
    ontology: OntologyTags
    playlist_id: Optional[str] = None
    availability_status: AvailabilityStatus = AvailabilityStatus.UNAVAILABLE_ON_YOUTUBE
    total_original_parts: int = Field(default=0, ge=0)
    total_duration_sec: int = Field(default=0, ge=0)
    thumbnail_url: Optional[str] = None
    preview_thumbnails: list[str] = Field(default_factory=list)
    preview_hq_thumbnails: list[str] = Field(default_factory=list)
    special_type: SpecialType = SpecialType.SINGLE_CLASSIC
    entry_episode_id: Optional[str] = None
    co_aired_special_ids: list[str] = Field(default_factory=list)
    series_group_id: Optional[str] = None
    series_group_label: Optional[str] = None
    sub_themes: list[str] = Field(default_factory=list)
    signature_quotes: list[str] = Field(default_factory=list)
    related_special_ids: list[str] = Field(default_factory=list)
    sequel_special_ids: list[str] = Field(default_factory=list)
    sub_arc_chapters: list[SubArcChapter] = Field(default_factory=list)

    @field_validator("title_ko", "summary_ko")
    @classmethod
    def check_korean_fields(cls, v: str, info) -> str:
        return _validate_hangul_nonempty(v, info.field_name)

    @field_validator("start_date", "end_date")
    @classmethod
    def check_dates(cls, v: str) -> str:
        return _validate_air_date(v)

    @model_validator(mode="after")
    def check_counts(self) -> "Special":
        if self.episode_count != len(self.episode_ids):
            raise ValueError("episode_count must match len(episode_ids)")
        for eid in self.episode_ids:
            if not EPISODE_ID_RE.match(eid):
                raise ValueError(f"Invalid episode_id in special: {eid!r}")
        return self


class YouTubeCatalogItem(BaseModel):
    video_id: str = Field(min_length=5)
    title: str
    channel_id: str
    channel_name: str
    duration_sec: Optional[int] = Field(default=None, ge=0)
    tier: CanonicalTier
    parsed_air_date: Optional[str] = None
    part_index: Optional[int] = Field(default=None, ge=1)
    matched_episode_id: Optional[str] = None
    playlist_ids: list[str] = Field(default_factory=list)
    match_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    excluded_reason: Optional[str] = None
    thumbnail_url: str = ""

    @model_validator(mode="after")
    def populate_thumbnail(self) -> "YouTubeCatalogItem":
        if not self.thumbnail_url:
            self.thumbnail_url = f"https://i.ytimg.com/vi/{self.video_id}/maxresdefault.jpg"
        return self

    @field_validator("parsed_air_date")
    @classmethod
    def check_parsed_date(cls, v: Optional[str]) -> Optional[str]:
        if v is not None:
            return _validate_air_date(v)
        return v


class PlaylistEntry(BaseModel):
    playlist_id: str = Field(min_length=4)
    title: str
    channel_id: str
    channel_name: str
    kind: PlaylistKind
    verified_official_only: bool
    special_id: Optional[str] = None
    episode_id: Optional[str] = None
    video_ids: list[str] = Field(default_factory=list)
    item_count: int = Field(ge=0)
    total_duration_sec: int = Field(ge=0)
    is_reverse_order: bool = False


class CoverageReport(BaseModel):
    generated_at: str
    total_episodes: int = Field(ge=1)
    status_counts: dict[AvailabilityStatus, int]
    tier_counts: dict[CanonicalTier, int]
    total_youtube_videos_scanned: int = Field(ge=0)
    unique_catalog_videos: int = Field(ge=0)
    dedup_removed_total: int = Field(ge=0)
    excluded_edited_count: int = Field(ge=0)
    excluded_live_or_invalid_count: int = Field(ge=0)
    unmatched_episode_ids: list[str] = Field(default_factory=list)
    ko_source_counts: dict[KoSource, int]
    thumbnail_probe_stats: Optional[ThumbnailProbeStats] = None
