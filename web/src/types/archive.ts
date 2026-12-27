export type AvailabilityStatus =
  | 'full_available'
  | 'partial_available'
  | 'segmented_only'
  | 'unavailable_on_youtube';

export type CanonicalTier =
  | 'original_full_part'
  | 'original_single_full'
  | 'original_segmented_playlist'
  | 'edited_highlight'
  | 'edited_compilation'
  | 'unavailable';

export type KoSource =
  | 'youtube_official'
  | 'kowiki'
  | 'curated_ko'
  | 'enwiki_localized';

export type PlaylistKind =
  | 'official_special'
  | 'official_monthly'
  | 'official_episode_segmented'
  | 'curated_official_special';

export interface Era {
  era_id: string;
  name_ko: string;
  short_label: string;
  start_date: string;
  end_date: string;
  episode_count: number;
  summary_ko: string;
  core_cast: string[];
}

export interface OntologyAxisItem {
  id: string;
  label_ko: string;
  description_ko: string;
}

export type OntologyAxisKey =
  | 'format'
  | 'themes'
  | 'members_focus'
  | 'mood'
  | 'viewing_context'
  | 'intensity';

export interface OntologyAxes {
  format: OntologyAxisItem[];
  themes: OntologyAxisItem[];
  members_focus: OntologyAxisItem[];
  mood: OntologyAxisItem[];
  viewing_context: OntologyAxisItem[];
  intensity: OntologyAxisItem[];
}

export interface TasteOption {
  option_id: string;
  label_ko: string;
  hint_ko: string;
  tag_weights: Record<string, number>;
  era_ids?: string[];
}

export interface TasteQuestion {
  question_id: string;
  step_order: number;
  prompt_ko: string;
  multi_select: boolean;
  options: TasteOption[];
}

export type SpecialType = 'multi_arc' | 'season_era' | 'single_classic';

export interface SubArcChapter {
  chapter_id: string;
  title_ko: string;
  episode_ids: string[];
  summary_ko: string;
}

export interface SubThemeItem {
  id: string;
  parent_theme_id: string;
  label_ko: string;
  description_ko: string;
}

export interface YearSummary {
  year: number;
  episode_count: number;
  era_ids: string[];
  key_cast: string[];
  availability_counts: Record<AvailabilityStatus, number>;
  highlight_special_ids: string[];
}

export type GraphNodeKind = 'special' | 'series_group' | 'format' | 'theme' | 'era';
export type GraphEdgeKind =
  | 'sequel_of'
  | 'spin_off'
  | 'co_aired_bridge'
  | 'same_format'
  | 'shared_theme'
  | 'era_highlight';

export interface OntologyGraphNode {
  id: string;
  kind: GraphNodeKind;
  label_ko: string;
  short_label_ko: string;
  cluster_id: string;
  special_id?: string | null;
  era_id?: string | null;
  year?: number | null;
  episode_count?: number;
  availability_status?: AvailabilityStatus;
}

export interface OntologyGraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  label_ko?: string | null;
  weight: number;
}

export interface OntologyConfig {
  axes: OntologyAxes;
  taste_questions: TasteQuestion[];
  sub_themes?: SubThemeItem[];
  years?: YearSummary[];
  graph_nodes?: OntologyGraphNode[];
  graph_edges?: OntologyGraphEdge[];
}

export interface EpisodeOntology {
  format: string[];
  themes: string[];
  members_focus: string[];
  mood: string[];
  viewing_context: string[];
  intensity: string;
}

export interface EpisodeRelations {
  prev_episode_id: string | null;
  next_episode_id: string | null;
  sequel_ids: string[];
  related_special_ids: string[];
}

export interface YouTubePart {
  video_id: string;
  part_index: number;
  special_playlist_index?: number | null;
  title: string;
  channel_id: string;
  channel_name: string;
  duration_sec: number;
  tier: CanonicalTier;
  match_confidence: number;
  match_reason: string;
  thumbnail_url?: string | null;
  hq_thumbnail_url?: string | null;
}

export interface EpisodeYouTubeInfo {
  availability_status: AvailabilityStatus;
  canonical_tier: CanonicalTier;
  episode_playlist_id: string | null;
  special_playlist_id: string | null;
  parts: YouTubePart[];
  dedup_removed_count: number;
}

export interface Episode {
  episode_id: string;
  global_number: number;
  era_id: string;
  season_number: number;
  season_label: string;
  episode_number: number;
  air_date: string;
  title_ko: string;
  title_en: string;
  ko_source: KoSource;
  special_id: string | null;
  synopsis_ko: string;
  synopsis_en: string;
  filming_locations: string[];
  cast_members: string[];
  guests: string[];
  runtime_min_est: number;
  ontology: EpisodeOntology;
  relations: EpisodeRelations;
  youtube: EpisodeYouTubeInfo;
  thumbnail_url?: string | null;
  hq_thumbnail_url?: string | null;
  sub_themes?: string[];
  signature_moment_ko?: string | null;
}

export interface Special {
  special_id: string;
  title_ko: string;
  summary_ko: string;
  era_id: string;
  episode_ids: string[];
  episode_count: number;
  start_date: string;
  end_date: string;
  ontology: EpisodeOntology;
  playlist_id: string | null;
  availability_status: AvailabilityStatus;
  total_original_parts: number;
  total_duration_sec: number;
  thumbnail_url?: string | null;
  preview_thumbnails?: string[] | null;
  preview_hq_thumbnails?: string[] | null;
  special_type?: SpecialType;
  entry_episode_id?: string | null;
  co_aired_special_ids?: string[];
  series_group_id?: string | null;
  series_group_label?: string | null;
  sub_themes?: string[];
  signature_quotes?: string[];
  related_special_ids?: string[];
  sequel_special_ids?: string[];
  sub_arc_chapters?: SubArcChapter[];
}

export interface YouTubeCatalogItem {
  video_id: string;
  title: string;
  channel_id: string;
  channel_name: string;
  duration_sec: number;
  tier: CanonicalTier;
  parsed_air_date: string | null;
  part_index: number | null;
  matched_episode_id: string | null;
  playlist_ids: string[];
  match_confidence: number;
  excluded_reason: string | null;
  thumbnail_url?: string | null;
}

export interface PlaylistEntry {
  playlist_id: string;
  title: string;
  channel_id: string;
  channel_name: string;
  kind: PlaylistKind;
  verified_official_only: boolean;
  special_id: string | null;
  episode_id: string | null;
  video_ids: string[];
  item_count: number;
  total_duration_sec: number;
  is_reverse_order?: boolean;
}

export interface ThumbnailProbeStats {
  verified_live_count: number;
  optimistic_fallback_count: number;
  maxres_count: number;
  sd_count: number;
  hq_count: number;
  mq_count: number;
}

export interface CoverageReport {
  generated_at: string;
  total_episodes: number;
  status_counts: Record<AvailabilityStatus, number>;
  tier_counts: Record<CanonicalTier, number>;
  total_youtube_videos_scanned: number;
  unique_catalog_videos: number;
  dedup_removed_total: number;
  excluded_edited_count: number;
  excluded_live_or_invalid_count: number;
  unmatched_episode_ids: string[];
  ko_source_counts: Record<KoSource, number>;
  thumbnail_probe_stats?: ThumbnailProbeStats;
}

export interface ArchiveDataset {
  eras: Era[];
  ontology: OntologyConfig;
  specials: Special[];
  episodes: Episode[];
  youtubeCatalog: YouTubeCatalogItem[];
  playlists: PlaylistEntry[];
  coverageReport: CoverageReport;
}

export type NavTab = 'home' | 'specials' | 'episodes' | 'random';

export type BrowseSortMode = 'chronological' | 'newest' | 'episode_count' | 'availability';

export type SpecialScopeFilter = 'all' | 'multi' | 'single';

export interface BrowseFilterState {
  query: string;
  eraId: string;
  year: number | null;
  format: string;
  mood: string;
  onlyFullAvailable: boolean;
  specialScope: SpecialScopeFilter;
  sort: BrowseSortMode;
}

export interface SeriesEntryResolution {
  special: Special;
  orderedArc: Episode[];
  firstEpisode: Episode | undefined;
  entryEpisode: Episode | undefined;
  entryPartIndex: number | undefined;
  totalCount: number;
  activeEpisode: Episode | undefined;
  isMultiPart: boolean;
  isEntryPlayable: boolean;
  isEntryOriginalFull: boolean;
}

export interface SeriesEntryUnit {
  kind: 'special' | 'episode';
  id: string;
  title_ko: string;
  summary_ko: string;
  availability_status: AvailabilityStatus;
  yearLabel: string;
  castMembers: string[];
  primaryFormat: string | undefined;
  viewingContexts: string[];
  eraId: string;
  special?: Special;
  orderedArc: Episode[];
  entryEpisode: Episode;
  resolution?: SeriesEntryResolution;
}

export interface MoodPreset {
  id: string;
  label_ko: string;
  formatIds?: string[];
  moodIds?: string[];
  viewingContextIds?: string[];
  themeIds?: string[];
}

export interface MoodRecommendation {
  kind: 'special' | 'episode';
  id: string;
  title_ko: string;
  summary_ko: string;
  availability_status: AvailabilityStatus;
  special?: Special;
  orderedArc: Episode[];
  entryEpisode: Episode;
  yearLabel: string;
  castMembers: string[];
  unit: SeriesEntryUnit;
}

export type YouTubeUrlMode = 'https' | 'android_intent';
export type YouTubeLinkLevel = 1 | 2 | 3;

export interface YouTubePartLink {
  episodeId: string;
  episodeTitle: string;
  globalNumber: number;
  partIndex: number;
  videoId: string;
  title: string;
  durationSec: number;
  url: string;
  httpsUrl: string;
}

export interface YouTubeQueueBatch {
  batchIndex: number;
  label: string;
  videoIds: string[];
  episodeIds: string[];
  url: string;
  httpsUrl: string;
  partLinks: YouTubePartLink[];
}

export interface YouTubeExportBundle {
  videoIds: string[];
  idsNewline: string;
  idsComma: string;
  urlsNewline: string;
  watchVideosUrls: string[];
}

export interface YouTubeLinkPlan {
  isAvailable: boolean;
  level: YouTubeLinkLevel | null;
  strategyLabel: string;
  primaryUrl: string | null;
  primaryHttpsUrl: string | null;
  playlistId: string | null;
  batches: YouTubeQueueBatch[];
  partLinks: YouTubePartLink[];
  totalVideos: number;
  exportBundle: YouTubeExportBundle;
  noteKo: string;
}
