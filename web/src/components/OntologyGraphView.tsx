import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  CalendarRange,
  ExternalLink,
  Minus,
  Network,
  Play,
  Plus,
  RotateCcw,
  Users,
} from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  GraphEdgeKind,
  OntologyGraphEdge,
  OntologyGraphNode,
  Special,
  YouTubeUrlMode,
} from '../types/archive';
import {
  getEntryEpisodeForSpecial,
  getEpisodesForSpecial,
  getEraById,
  getSpecialById,
} from '../lib/dataLoader';
import {
  ERA_BANDS,
  MEMBER_TENURES,
  TIMELINE_END_YEAR,
  TIMELINE_START_YEAR,
  TIMELINE_YEARS,
  dateToDecimalYear,
} from '../lib/mudoTimeline';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { FORMAT_META } from './BrandAssets';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

interface OntologyGraphViewProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenEpisode: (episode: Episode) => void;
  onFilterByEra?: (eraId: string) => void;
  onFilterByFormat?: (formatId: string) => void;
  onFilterByTheme?: (themeId: string) => void;
  onFilterByMember?: (memberId: string) => void;
}

const MAX_VISIBLE_NODES = 22;

const CLUSTER_META: Array<{ id: string; label: string; accent: string }> = [
  { id: 'chase', label: '추격전 계보', accent: '#B91C1C' },
  { id: 'music', label: '가요제 계보', accent: '#A16207' },
  { id: 'company', label: '무한상사 계보', accent: '#0F766E' },
  { id: 'sports', label: '장기 스포츠', accent: '#1D4ED8' },
  { id: 'travel', label: '해외·여행', accent: '#0369A1' },
  { id: 'talk', label: '토크·콩트', accent: '#4A3F42' },
  { id: 'calendar', label: '달력·연말', accent: '#6D28D9' },
  { id: 'hub', label: '시대·테마 허브', accent: '#9A3412' },
  { id: 'archive_ext', label: '레전드 특선', accent: '#15803D' },
];

const NODE_KIND_LABEL: Record<OntologyGraphNode['kind'], string> = {
  special: '특집',
  series_group: '계보 허브',
  format: '포맷 허브',
  theme: '테마 허브',
  era: '방송 시대',
};

const EDGE_KIND_LABEL: Record<GraphEdgeKind, string> = {
  sequel_of: '후속 계보',
  spin_off: '파생·연관',
  co_aired_bridge: '동시방영',
  same_format: '동일 포맷',
  shared_theme: '공유 테마',
  era_highlight: '시대 대표',
};

const CANVAS_W = 980;
const CANVAS_H = 540;
const PLOT_LEFT = 84;
const PLOT_RIGHT = 948;
const PLOT_TOP = 64;
const PLOT_BOTTOM = 382;
const MEMBER_STRIP_TOP = 414;
const MEMBER_ROW_H = 10.5;

function yearToX(decimalYear: number): number {
  const ratio = (decimalYear - TIMELINE_START_YEAR) / (TIMELINE_END_YEAR - TIMELINE_START_YEAR);
  const clamped = Math.min(1, Math.max(0, ratio));
  return PLOT_LEFT + clamped * (PLOT_RIGHT - PLOT_LEFT);
}

function wrapShortLabel(raw: string): [string, string | null] {
  const clean = raw.replace(/\s*\([^)]*\)\s*/g, ' ').trim() || raw.trim();
  if (clean.length <= 7) return [clean, null];
  const maxTotal = clean.slice(0, 15);
  const spaceIdx = maxTotal.lastIndexOf(' ', 8);
  const dotIdx = maxTotal.lastIndexOf('·', 8);
  const splitAt = Math.max(spaceIdx, dotIdx);
  if (splitAt >= 3 && splitAt <= 8) {
    const line1 = maxTotal.slice(0, splitAt + (dotIdx === splitAt ? 1 : 0)).trim();
    const line2 = maxTotal.slice(splitAt + 1).trim().slice(0, 8);
    return [line1, line2 || null];
  }
  const line1 = maxTotal.slice(0, 7);
  const line2 = maxTotal.slice(7, 14);
  return [line1, line2.length > 0 ? line2 : null];
}

interface PositionedNode {
  node: OntologyGraphNode;
  x: number;
  y: number;
  decimalYear: number;
  laneIndex: number;
}

type LayoutMode = 'timeline' | 'lineage';

const ERA_YEAR_CENTER: Record<string, number> = {
  'era-1-reckless': 2005.55,
  'era-2-unreasonable': 2006.08,
  'era-3-early-classic': 2007.35,
  'era-4-golden-6': 2010.5,
  'era-5-10th-anniv': 2014.25,
  'era-6-late-finale': 2017.15,
};

function computeChronologicalLayout(
  nodes: OntologyGraphNode[],
  edges: OntologyGraphEdge[],
  dataset: ArchiveDataset,
  mode: LayoutMode
): PositionedNode[] {
  const hubs = nodes.filter((n) => n.kind !== 'special');
  const specials = nodes.filter((n) => n.kind === 'special');

  // Resolve exact decimal year for every node
  const nodeYear = new Map<string, number>();
  for (const n of nodes) {
    if (n.kind === 'special') {
      const sp = getSpecialById(n.special_id ?? n.id, dataset);
      nodeYear.set(n.id, dateToDecimalYear(sp?.start_date, n.year));
    } else if (n.kind === 'era') {
      const eraId = n.id.replace(/^era:/, '');
      nodeYear.set(n.id, ERA_YEAR_CENTER[eraId] ?? dateToDecimalYear(null, n.year));
    } else {
      // Compute mean year of connected specials if available
      const connectedYears: number[] = [];
      for (const e of edges) {
        const peerId = e.source === n.id ? e.target : e.target === n.id ? e.source : null;
        if (!peerId) continue;
        const peerSp = getSpecialById(peerId, dataset);
        if (peerSp) connectedYears.push(dateToDecimalYear(peerSp.start_date, null));
      }
      if (connectedYears.length > 0) {
        const avg = connectedYears.reduce((s, v) => s + v, 0) / connectedYears.length;
        nodeYear.set(n.id, avg);
      } else {
        nodeYear.set(n.id, dateToDecimalYear(null, n.year));
      }
    }
  }

  // Group specials by format lane or chronological stagger
  const laneOrder = [
    'chase',
    'music_festival',
    'sitcom_skit',
    'long_project',
    'travel_variety',
    'talk_studio',
    'physical_challenge',
    'calendar_annual',
    'documentary_empathy',
  ];

  // Determine how many distinct primary formats exist among visible specials
  const presentFormats = Array.from(
    new Set(
      specials
        .map((n) => getSpecialById(n.id, dataset)?.ontology.format[0] ?? 'talk_studio')
        .filter(Boolean)
    )
  ).sort((a, b) => laneOrder.indexOf(a) - laneOrder.indexOf(b));

  const useFormatLanes = mode === 'timeline' && presentFormats.length >= 3;
  const bandHeight = PLOT_BOTTOM - PLOT_TOP;

  // Compute sequel chain membership so connected sequels sit on coherent horizontal tracks
  const visibleSpecialIds = new Set(specials.map((n) => n.id));
  const chainParent = new Map<string, string>();
  const findRoot = (id: string): string => {
    let cur = id;
    while (chainParent.has(cur) && chainParent.get(cur) !== cur) {
      cur = chainParent.get(cur)!;
    }
    return cur;
  };
  for (const sp of specials) chainParent.set(sp.id, sp.id);
  for (const e of edges) {
    if (
      (e.kind === 'sequel_of' || e.kind === 'spin_off') &&
      visibleSpecialIds.has(e.source) &&
      visibleSpecialIds.has(e.target)
    ) {
      const ra = findRoot(e.source);
      const rb = findRoot(e.target);
      if (ra !== rb) chainParent.set(rb, ra);
    }
  }
  const chainRoots = Array.from(new Set(specials.map((n) => findRoot(n.id))));
  const chainIndexMap = new Map(chainRoots.map((root, idx) => [root, idx]));

  const sortedSpecials = [...specials].sort((a, b) => {
    const ya = nodeYear.get(a.id) ?? 2011;
    const yb = nodeYear.get(b.id) ?? 2011;
    if (ya !== yb) return ya - yb;
    return a.id.localeCompare(b.id);
  });

  const positioned: PositionedNode[] = [];

  // Place Hubs: in timeline mode, pin neatly in upper rail or exact era band; in lineage mode, left anchor / top spine
  const nonEraHubs = hubs.filter((h) => h.kind !== 'era');
  const eraHubs = hubs.filter((h) => h.kind === 'era');

  eraHubs.forEach((h) => {
    const decYear = nodeYear.get(h.id) ?? 2011;
    positioned.push({
      node: h,
      x: yearToX(decYear),
      y: PLOT_TOP + 34,
      decimalYear: decYear,
      laneIndex: 0,
    });
  });

  nonEraHubs.forEach((h, idx) => {
    const decYear = nodeYear.get(h.id) ?? 2011.5;
    if (mode === 'lineage') {
      const stepY =
        nonEraHubs.length === 1
          ? PLOT_TOP + bandHeight * 0.5
          : PLOT_TOP + 54 + (idx / Math.max(1, nonEraHubs.length - 1)) * (bandHeight - 108);
      positioned.push({
        node: h,
        x: PLOT_LEFT + 44,
        y: stepY,
        decimalYear: decYear,
        laneIndex: idx,
      });
    } else {
      // Spread non-era hubs smoothly along top band
      const spacing = (PLOT_RIGHT - PLOT_LEFT - 120) / Math.max(1, nonEraHubs.length);
      const xPos =
        nonEraHubs.length === 1
          ? (PLOT_LEFT + PLOT_RIGHT) / 2
          : PLOT_LEFT + 60 + spacing * idx + spacing * 0.5;
      positioned.push({
        node: h,
        x: xPos,
        y: PLOT_TOP + 28,
        decimalYear: decYear,
        laneIndex: 0,
      });
    }
  });

  // Place Specials chronologically along X = air_date!
  const specialTop = hubs.length > 0 && mode === 'timeline' ? PLOT_TOP + 82 : PLOT_TOP + 36;
  const specialBottom = PLOT_BOTTOM - 46;
  const specialSpanY = Math.max(120, specialBottom - specialTop);

  // Track Y lanes for clean non-overlapping rows
  const numRows = useFormatLanes
    ? presentFormats.length
    : Math.min(5, Math.max(3, Math.ceil(sortedSpecials.length / 4)));

  sortedSpecials.forEach((n, idx) => {
    const decYear = nodeYear.get(n.id) ?? 2011;
    const x =
      mode === 'lineage' && nonEraHubs.length > 0
        ? PLOT_LEFT + 135 + ((decYear - TIMELINE_START_YEAR) / (TIMELINE_END_YEAR - TIMELINE_START_YEAR)) * (PLOT_RIGHT - PLOT_LEFT - 145)
        : yearToX(decYear);

    let laneIdx = 0;
    if (useFormatLanes) {
      const sp = getSpecialById(n.id, dataset);
      const fmt = sp?.ontology.format[0] ?? 'talk_studio';
      laneIdx = Math.max(0, presentFormats.indexOf(fmt));
    } else if (chainRoots.length >= 2 && chainRoots.length <= 6) {
      laneIdx = (chainIndexMap.get(findRoot(n.id)) ?? idx) % numRows;
    } else {
      // Alternating wave row so chronological neighbors never collide horizontally
      laneIdx = idx % numRows;
    }

    const rowFrac = numRows === 1 ? 0.5 : laneIdx / (numRows - 1);
    const y = specialTop + rowFrac * specialSpanY;

    positioned.push({
      node: n,
      x,
      y,
      decimalYear: decYear,
      laneIndex: laneIdx,
    });
  });

  // Vertical-first anti-overlap relaxation (preserves X chronological fidelity tightly!)
  const minDx = 100;
  const minDy = 62;
  for (let iter = 0; iter < 24; iter += 1) {
    for (let i = 0; i < positioned.length; i += 1) {
      for (let j = i + 1; j < positioned.length; j += 1) {
        const a = positioned[i];
        const b = positioned[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
          const overlapY = minDy - Math.abs(dy);
          const dirY = dy === 0 ? (i % 2 === 0 ? -1 : 1) : Math.sign(dy);
          // Push mostly vertically so X-axis chronological position stays accurate
          const shiftY = overlapY * 0.38;
          if (a.node.kind === 'special') a.y -= dirY * shiftY;
          if (b.node.kind === 'special') b.y += dirY * shiftY;

          // Tiny horizontal nudge only if still overlapping vertically
          if (Math.abs(dx) < 34) {
            const dirX = dx === 0 ? 1 : Math.sign(dx);
            const nudgeX = (34 - Math.abs(dx)) * 0.12;
            if (a.node.kind === 'special') a.x -= dirX * nudgeX;
            if (b.node.kind === 'special') b.x += dirX * nudgeX;
          }
        }
      }
    }

    for (const p of positioned) {
      if (p.node.kind === 'special') {
        p.x = Math.min(PLOT_RIGHT - 18, Math.max(PLOT_LEFT + 18, p.x));
        p.y = Math.min(specialBottom, Math.max(specialTop, p.y));
      }
    }
  }

  return positioned;
}

export default function OntologyGraphView({
  dataset,
  urlMode,
  onOpenEpisode,
  onFilterByEra,
  onFilterByFormat,
  onFilterByTheme,
  onFilterByMember,
}: OntologyGraphViewProps) {
  const rawNodes = useMemo(() => {
    if (dataset.ontology.graph_nodes && dataset.ontology.graph_nodes.length > 0) {
      return dataset.ontology.graph_nodes;
    }
    const fallback: OntologyGraphNode[] = [];
    for (const fmt of dataset.ontology.axes.format.slice(0, 4)) {
      fallback.push({
        id: `format:${fmt.id}`,
        kind: 'format',
        label_ko: fmt.label_ko,
        short_label_ko: fmt.label_ko.slice(0, 10),
        cluster_id: 'hub',
        episode_count: 1,
      });
    }
    for (const sp of dataset.specials.slice(0, 12)) {
      fallback.push({
        id: sp.special_id,
        kind: 'special',
        label_ko: sp.title_ko,
        short_label_ko: sp.title_ko.slice(0, 10),
        cluster_id: 'chase',
        special_id: sp.special_id,
        era_id: sp.era_id,
        year: Number(sp.start_date.slice(0, 4)) || null,
        episode_count: sp.episode_count,
      });
    }
    return fallback;
  }, [dataset.ontology.graph_nodes, dataset.ontology.axes.format, dataset.specials]);

  const rawEdges = useMemo(
    () => dataset.ontology.graph_edges ?? [],
    [dataset.ontology.graph_edges]
  );

  const availableClusters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of rawNodes) {
      counts.set(node.cluster_id, (counts.get(node.cluster_id) ?? 0) + 1);
    }
    return CLUSTER_META.filter((c) => (counts.get(c.id) ?? 0) > 0).map((c) => ({
      ...c,
      count: counts.get(c.id) ?? 0,
    }));
  }, [rawNodes]);

  const [activeCluster, setActiveCluster] = useState<string>(
    () => availableClusters[0]?.id ?? 'chase'
  );
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('timeline');
  const [sliceIndex, setSliceIndex] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [highlightedMemberId, setHighlightedMemberId] = useState<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  useEffect(() => {
    setSliceIndex(0);
    setSelectedNodeId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [activeCluster, layoutMode]);

  const activeClusterMeta = useMemo(
    () => availableClusters.find((c) => c.id === activeCluster) ?? availableClusters[0],
    [availableClusters, activeCluster]
  );

  const clusterAllNodes = useMemo(
    () => rawNodes.filter((n) => n.cluster_id === activeCluster),
    [rawNodes, activeCluster]
  );

  const { visibleNodes, totalSlices, safeSliceIndex } = useMemo(() => {
    const hubs = clusterAllNodes.filter((n) => n.kind !== 'special').slice(0, 4);
    const specials = clusterAllNodes
      .filter((n) => n.kind === 'special')
      .sort((a, b) => {
        const diffEp = (b.episode_count ?? 1) - (a.episode_count ?? 1);
        if (diffEp !== 0) return diffEp;
        return (a.year ?? 2010) - (b.year ?? 2010);
      });

    const maxSpecialsPerSlice = Math.max(1, MAX_VISIBLE_NODES - hubs.length);
    const sliceCount = Math.max(1, Math.ceil(specials.length / maxSpecialsPerSlice));
    const safeIdx = Math.min(sliceIndex, sliceCount - 1);
    const start = safeIdx * maxSpecialsPerSlice;
    const slicedSpecials = specials.slice(start, start + maxSpecialsPerSlice);

    return {
      visibleNodes: [...hubs, ...slicedSpecials].slice(0, MAX_VISIBLE_NODES),
      totalSlices: sliceCount,
      safeSliceIndex: safeIdx,
    };
  }, [clusterAllNodes, sliceIndex]);

  const visibleNodeIdSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () => rawEdges.filter((e) => visibleNodeIdSet.has(e.source) && visibleNodeIdSet.has(e.target)),
    [rawEdges, visibleNodeIdSet]
  );

  // Compute which visible special nodes feature the highlighted member
  const memberMatchingNodeIds = useMemo(() => {
    if (!highlightedMemberId) return null;
    const memberInfo = MEMBER_TENURES.find((m) => m.id === highlightedMemberId);
    const matched = new Set<string>();
    for (const node of visibleNodes) {
      if (node.kind !== 'special') continue;
      const sp = getSpecialById(node.id, dataset);
      if (!sp) continue;
      if (sp.ontology.members_focus.includes(highlightedMemberId)) {
        matched.add(node.id);
        continue;
      }
      if (memberInfo) {
        const eps = getEpisodesForSpecial(sp.special_id, dataset);
        if (eps.some((ep) => ep.cast_members.includes(memberInfo.nameKo))) {
          matched.add(node.id);
        }
      }
    }
    return matched;
  }, [highlightedMemberId, visibleNodes, dataset]);

  const positionedNodes = useMemo(
    () => computeChronologicalLayout(visibleNodes, visibleEdges, dataset, layoutMode),
    [visibleNodes, visibleEdges, dataset, layoutMode]
  );

  const posMap = useMemo(
    () => new Map(positionedNodes.map((p) => [p.node.id, p])),
    [positionedNodes]
  );

  const nodeMap = useMemo(
    () => new Map(rawNodes.map((n) => [n.id, n])),
    [rawNodes]
  );

  const selectedNode = useMemo(() => {
    if (selectedNodeId && visibleNodeIdSet.has(selectedNodeId)) {
      return nodeMap.get(selectedNodeId) ?? null;
    }
    return visibleNodes.find((n) => n.kind === 'special') ?? visibleNodes[0] ?? null;
  }, [selectedNodeId, visibleNodeIdSet, nodeMap, visibleNodes]);

  const selectedNeighborInfo = useMemo(() => {
    const neighborIds = new Set<string>();
    const incidentEdges: OntologyGraphEdge[] = [];
    if (!selectedNode) return { neighborIds, incidentEdges, neighbors: [] as Array<{ node: OntologyGraphNode; edge: OntologyGraphEdge }> };

    const seenPairs = new Set<string>();
    const neighbors: Array<{ node: OntologyGraphNode; edge: OntologyGraphEdge }> = [];

    for (const edge of rawEdges) {
      if (edge.source === selectedNode.id) {
        neighborIds.add(edge.target);
        incidentEdges.push(edge);
        const peer = nodeMap.get(edge.target);
        if (peer && !seenPairs.has(peer.id)) {
          seenPairs.add(peer.id);
          neighbors.push({ node: peer, edge });
        }
      } else if (edge.target === selectedNode.id) {
        neighborIds.add(edge.source);
        incidentEdges.push(edge);
        const peer = nodeMap.get(edge.source);
        if (peer && !seenPairs.has(peer.id)) {
          seenPairs.add(peer.id);
          neighbors.push({ node: peer, edge });
        }
      }
    }
    return { neighborIds, incidentEdges, neighbors };
  }, [selectedNode, rawEdges, nodeMap]);

  const selectedSpecial: Special | undefined =
    selectedNode && selectedNode.kind === 'special'
      ? getSpecialById(selectedNode.id, dataset)
      : undefined;

  const selectedEntryEpisode: Episode | undefined = selectedSpecial
    ? getEntryEpisodeForSpecial(selectedSpecial, dataset)
    : undefined;

  const selectedCastList = useMemo(() => {
    if (!selectedSpecial) return [];
    const eps = getEpisodesForSpecial(selectedSpecial.special_id, dataset);
    const castSet = new Set<string>();
    for (const ep of eps) {
      for (const name of ep.cast_members) castSet.add(name);
    }
    return Array.from(castSet);
  }, [selectedSpecial, dataset]);

  const selectedThumb = selectedEntryEpisode
    ? getEpisodeThumbnailUrls(selectedEntryEpisode)
    : null;

  const selectedEntryPlan = useMemo(
    () => (selectedEntryEpisode ? buildEpisodeLinkPlan(selectedEntryEpisode, { urlMode }) : null),
    [selectedEntryEpisode, urlMode]
  );

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const target = e.target as Element | null;
    if (target && target.closest('[data-graph-node="true"], [data-member-row="true"]')) return;
    if (e.currentTarget.setPointerCapture) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
    }
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: pan.x,
      originY: pan.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    setPan({
      x: Math.max(-280, Math.min(280, drag.originX + dx)),
      y: Math.max(-180, Math.min(180, drag.originY + dy)),
    });
  };

  const handlePointerUp = (e: PointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const handleNodeKeyDown = (e: KeyboardEvent<SVGGElement>, nodeId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedNodeId(nodeId);
    }
  };

  const handleJumpToNeighbor = (peer: OntologyGraphNode) => {
    if (peer.cluster_id !== activeCluster) {
      setActiveCluster(peer.cluster_id);
    }
    setSelectedNodeId(peer.id);
  };

  const activeMemberInfo = highlightedMemberId
    ? MEMBER_TENURES.find((m) => m.id === highlightedMemberId)
    : null;

  return (
    <section
      data-testid="ontology-graph-view"
      aria-label="시간축 무한도전 온톨로지 계보 그래프"
      className="space-y-4"
    >
      {/* Editorial Section Header + Mode Switch */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pb-3 border-b border-[#E4DFD3]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-[#665E60]">
            <CalendarRange className="w-3.5 h-3.5 text-[#231F20]" />
            <span>X축 시간 연대기 · 2005 → 2018</span>
          </div>
          <h2 className="text-[19px] md:text-[22px] font-black tracking-tight text-[#231F20] mt-0.5">
            무한도전 시간축 온톨로지 &amp; 계보 맵
          </h2>
          <p className="text-[12px] md:text-[13px] text-[#665E60] mt-0.5">
            가로축(X축)은 방영 연도(2005–2018), 곡선은 후속·파생 계보, 하단 바는 출연진 활동 기간을 나타냅니다.
          </p>
        </div>

        {/* Layout Mode Switch + Zoom Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="그래프 배치 방식"
            className="inline-flex rounded-lg bg-[#EFECE3] p-0.5"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('timeline')}
              data-testid="graph-mode-timeline-btn"
              className={`min-h-[36px] px-3 rounded-md text-[12px] font-bold flex items-center gap-1 transition-colors ${
                layoutMode === 'timeline'
                  ? 'bg-[#231F20] text-[#FFCB05]'
                  : 'text-[#665E60] hover:text-[#231F20]'
              }`}
            >
              <CalendarRange className="w-3.5 h-3.5" />
              <span>X축 시간순</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('lineage')}
              data-testid="graph-mode-lineage-btn"
              className={`min-h-[36px] px-3 rounded-md text-[12px] font-bold flex items-center gap-1 transition-colors ${
                layoutMode === 'lineage'
                  ? 'bg-[#231F20] text-[#FFCB05]'
                  : 'text-[#665E60] hover:text-[#231F20]'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>허브 중심</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              data-testid="graph-zoom-out-btn"
              aria-label="그래프 축소"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-white border border-[#E4DFD3] text-[#231F20] flex items-center justify-center hover:border-[#231F20]"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
              data-testid="graph-zoom-in-btn"
              aria-label="그래프 확대"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-white border border-[#E4DFD3] text-[#231F20] flex items-center justify-center hover:border-[#231F20]"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setHighlightedMemberId(null);
              }}
              data-testid="graph-zoom-reset-btn"
              aria-label="그래프 보기 초기화"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-white border border-[#E4DFD3] text-[#231F20] flex items-center justify-center hover:border-[#231F20]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Cluster Selector Strip (Wrapped so every lineage is visible at a glance with zero clipping) */}
      <div className="flex flex-wrap items-center gap-1.5">
        {availableClusters.map((cluster) => {
          const isActive = cluster.id === activeCluster;
          return (
            <button
              key={cluster.id}
              type="button"
              onClick={() => setActiveCluster(cluster.id)}
              data-testid={`graph-cluster-btn-${cluster.id}`}
              aria-pressed={isActive}
              className={`min-h-[40px] px-3 rounded-full text-[12px] font-bold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                isActive
                  ? 'bg-[#231F20] text-[#FFCB05]'
                  : 'bg-[#EFECE3] text-[#4A3F42] hover:bg-[#E4DFD3]'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: isActive ? '#FFCB05' : cluster.accent }}
                aria-hidden="true"
              />
              <span>{cluster.label}</span>
              <span className="text-[10px] opacity-75 tabular-nums">{cluster.count}</span>
            </button>
          );
        })}
      </div>

      {/* Active Slice / Member Highlight Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#665E60]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1 font-semibold">
            <span className="w-4 h-[2.5px] bg-[#C68A00] inline-block rounded" />
            후속 계보
          </span>
          <span className="inline-flex items-center gap-1 font-semibold">
            <span className="w-4 h-[2px] border-t-2 border-dashed border-[#0F766E] inline-block" />
            파생·동시방영
          </span>
          <span className="inline-flex items-center gap-1 font-semibold">
            <Users className="w-3 h-3 text-[#4A3F42]" />
            하단 멤버 바 클릭 시 출연 특집 강조
          </span>
        </div>

        <div className="flex items-center gap-2">
          {activeMemberInfo && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF7D6] text-[#231F20] font-bold">
              <span>{activeMemberInfo.nameKo} 출연 강조 ({memberMatchingNodeIds?.size ?? 0}건)</span>
              {onFilterByMember && (
                <button
                  type="button"
                  onClick={() => onFilterByMember(activeMemberInfo.id)}
                  className="underline text-[#9A6E00]"
                >
                  목록 보기
                </button>
              )}
              <button
                type="button"
                onClick={() => setHighlightedMemberId(null)}
                aria-label="멤버 강조 해제"
                className="font-black px-0.5"
              >
                ×
              </button>
            </span>
          )}

          {totalSlices > 1 && (
            <div className="flex items-center gap-1.5">
              <span className="tabular-nums font-bold text-[#231F20]">
                {safeSliceIndex + 1}/{totalSlices} 구간 ({visibleNodes.length}개)
              </span>
              <button
                type="button"
                onClick={() => setSliceIndex((prev) => (prev + 1) % totalSlices)}
                data-testid="graph-next-slice-btn"
                className="min-h-[32px] px-2.5 rounded-full bg-[#231F20] text-[#FAF8F2] text-[11px] font-bold"
              >
                다음 구간 →
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Panoramic Chronological X-Axis SVG Canvas */}
      <div className="w-full rounded-2xl bg-[#FFFEFA] border border-[#DED8CA] overflow-hidden shadow-[0_2px_16px_rgba(35,31,32,0.04)]">
        <svg
          data-testid="ontology-graph-svg"
          viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
          className="w-full aspect-[980/540] select-none block cursor-grab active:cursor-grabbing"
              style={{ touchAction: 'none' }}
              role="img"
              aria-label={`무한도전 2005–2018 시간축 온톨로지 그래프 (${activeClusterMeta?.label ?? activeCluster})`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              <defs>
                <marker
                  id="arrow-sequel"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#C68A00" />
                </marker>
                <marker
                  id="arrow-spinoff"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="5.5"
                  markerHeight="5.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 2 L 9 5 L 0 8 z" fill="#0F766E" />
                </marker>
              </defs>

              {/* Pan + Zoom Root Group (MUST remain first <g> for scale() transform contract) */}
              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* 1. 6-Era Background Columns aligned to X-axis */}
                {ERA_BANDS.map((band) => {
                  const x1 = yearToX(band.startYear);
                  const x2 = yearToX(band.endYear);
                  const w = Math.max(2, x2 - x1);
                  return (
                    <g key={band.eraId}>
                      <rect
                        x={x1}
                        y={28}
                        width={w}
                        height={PLOT_BOTTOM - 28}
                        fill={band.tint}
                      />
                      <rect x={x1} y={28} width={w} height={4} fill={band.accent} opacity={0.85} />
                      {w >= 48 && (
                        <text
                          x={x1 + w / 2}
                          y={46}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="800"
                          fill={band.accent}
                        >
                          {band.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* 2. Vertical Year Gridlines & X-Axis Year Labels (2005 -> 2018) */}
                {TIMELINE_YEARS.map((yr) => {
                  const x = yearToX(yr);
                  return (
                    <g key={yr}>
                      <line
                        x1={x}
                        y1={54}
                        x2={x}
                        y2={MEMBER_STRIP_TOP + MEMBER_TENURES.length * MEMBER_ROW_H}
                        stroke="#E4DFD3"
                        strokeWidth={yr % 2 === 0 ? 1.1 : 0.7}
                        strokeDasharray={yr % 2 === 0 ? undefined : '3 3'}
                      />
                      <text
                        x={x}
                        y={20}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="800"
                        fill="#4A3F42"
                      >
                        {yr}
                      </text>
                      <text
                        x={x}
                        y={PLOT_BOTTOM + 18}
                        textAnchor="middle"
                        fontSize="10.5"
                        fontWeight="700"
                        fill="#665E60"
                      >
                        {yr}
                      </text>
                    </g>
                  );
                })}

                {/* Plot Baseline Divider */}
                <line
                  x1={PLOT_LEFT}
                  y1={PLOT_BOTTOM}
                  x2={PLOT_RIGHT}
                  y2={PLOT_BOTTOM}
                  stroke="#4A3F42"
                  strokeOpacity={0.28}
                  strokeWidth={1.2}
                />

                {/* Left Y-Axis Labels */}
                <text
                  x={14}
                  y={PLOT_TOP + 16}
                  fontSize="10"
                  fontWeight="800"
                  fill="#665E60"
                >
                  특집·계보
                </text>
                <text
                  x={14}
                  y={MEMBER_STRIP_TOP + 6}
                  fontSize="10"
                  fontWeight="800"
                  fill="#231F20"
                >
                  출연진 연대기
                </text>

                {/* 3. Chronological Bezier Edges */}
                {visibleEdges.map((edge, idx) => {
                  const src = posMap.get(edge.source);
                  const tgt = posMap.get(edge.target);
                  if (!src || !tgt) return null;

                  const isIncident =
                    selectedNode &&
                    (edge.source === selectedNode.id || edge.target === selectedNode.id);
                  const isSequel = edge.kind === 'sequel_of';
                  const isSpinOff = edge.kind === 'spin_off' || edge.kind === 'co_aired_bridge';

                  const strokeColor = isIncident
                    ? isSequel
                      ? '#C68A00'
                      : '#0F766E'
                    : isSequel
                      ? '#D4A017'
                      : isSpinOff
                        ? '#5E9C94'
                        : '#C8C0B0';

                  const opacity = selectedNode
                    ? isIncident
                      ? 0.96
                      : isSequel
                        ? 0.35
                        : 0.14
                    : isSequel
                      ? 0.8
                      : 0.36;

                  // Smooth arched bezier curve sweeping gracefully between chronological points
                  const midX = (src.x + tgt.x) / 2;
                  const dist = Math.hypot(tgt.x - src.x, tgt.y - src.y);
                  const archLift = Math.min(72, Math.max(22, dist * 0.18));
                  const ctrlY = Math.min(src.y, tgt.y) - archLift;

                  const d = `M ${src.x} ${src.y} Q ${midX} ${ctrlY} ${tgt.x} ${tgt.y}`;

                  return (
                    <path
                      key={`${edge.source}-${edge.target}-${edge.kind}-${idx}`}
                      d={d}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={isIncident ? 2.6 : isSequel ? 1.9 : 1.1}
                      strokeDasharray={isSpinOff ? '5 4' : undefined}
                      strokeOpacity={opacity}
                      markerEnd={
                        isSequel
                          ? 'url(#arrow-sequel)'
                          : isIncident && isSpinOff
                            ? 'url(#arrow-spinoff)'
                            : undefined
                      }
                    />
                  );
                })}

                {/* 4. Nodes Positioned Along X-Axis */}
                {positionedNodes.map(({ node, x, y }) => {
                  const isSelected = selectedNode?.id === node.id;
                  const isNeighbor = selectedNeighborInfo.neighborIds.has(node.id);
                  const matchesMember =
                    !memberMatchingNodeIds ||
                    node.kind !== 'special' ||
                    memberMatchingNodeIds.has(node.id);

                  const isDimmed =
                    (selectedNode && !isSelected && !isNeighbor) ||
                    (memberMatchingNodeIds !== null && !matchesMember);

                  const isHub = node.kind !== 'special';
                  const sp =
                    node.kind === 'special'
                      ? getSpecialById(node.special_id ?? node.id, dataset)
                      : undefined;
                  const fmtId = sp?.ontology.format[0];
                  const fmtColor =
                    (fmtId && FORMAT_META[fmtId]?.color) ||
                    activeClusterMeta?.accent ||
                    '#4A3F42';

                  const radius = isHub
                    ? 20
                    : Math.min(20, Math.max(11, 9 + (sp?.episode_count ?? node.episode_count ?? 1) * 1.4));

                  const [line1, line2] = wrapShortLabel(node.short_label_ko || node.label_ko);

                  return (
                    <g
                      key={node.id}
                      data-graph-node="true"
                      data-testid={`graph-node-${node.id}`}
                      role="button"
                      tabIndex={0}
                      aria-label={`${node.label_ko} (${NODE_KIND_LABEL[node.kind]})`}
                      onClick={() => setSelectedNodeId(node.id)}
                      onKeyDown={(e) => handleNodeKeyDown(e, node.id)}
                      style={{ cursor: 'pointer', opacity: isDimmed ? 0.28 : 1 }}
                    >
                      {/* Active Focus Halo */}
                      {isSelected && (
                        <circle
                          cx={x}
                          cy={y}
                          r={radius + 7}
                          fill="#FFCB05"
                          fillOpacity={0.28}
                          stroke="#FFCB05"
                          strokeWidth={2}
                        />
                      )}

                      {/* Node Shape */}
                      {isHub ? (
                        <rect
                          x={x - 36}
                          y={y - 14}
                          width={72}
                          height={28}
                          rx={14}
                          fill={isSelected ? '#FFCB05' : '#231F20'}
                          stroke={isSelected ? '#231F20' : '#FFCB05'}
                          strokeWidth={2}
                        />
                      ) : (
                        <circle
                          cx={x}
                          cy={y}
                          r={radius}
                          fill={isSelected ? '#FFCB05' : '#FFFFFF'}
                          stroke={isSelected ? '#231F20' : isNeighbor ? '#C68A00' : fmtColor}
                          strokeWidth={isSelected ? 3 : isNeighbor ? 2.5 : 2.2}
                        />
                      )}

                      {/* Episode Count Inside Special Node */}
                      {!isHub && (
                        <text
                          x={x}
                          y={y + 3.5}
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="900"
                          fill={isSelected ? '#231F20' : fmtColor}
                        >
                          {sp ? `${sp.episode_count}화` : node.year ? String(node.year).slice(2) : ''}
                        </text>
                      )}

                      {/* Hub Label Inside Pill */}
                      {isHub && (
                        <text
                          x={x}
                          y={y + 3.5}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="800"
                          fill={isSelected ? '#231F20' : '#FAF8F2'}
                        >
                          {line1.slice(0, 7)}
                        </text>
                      )}

                      {/* Crisp Readable Label Below Special Node */}
                      {!isHub && (
                        <g>
                          <rect
                            x={x - 42}
                            y={y + radius + 3}
                            width={84}
                            height={line2 ? 25 : 14}
                            rx={4}
                            fill="#FFFEFA"
                            fillOpacity={0.92}
                          />
                          <text
                            x={x}
                            y={y + radius + 13}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight={isSelected || isNeighbor ? '800' : '700'}
                            fill="#231F20"
                          >
                            {line1}
                          </text>
                          {line2 && (
                            <text
                              x={x}
                              y={y + radius + 24}
                              textAnchor="middle"
                              fontSize="9"
                              fontWeight="600"
                              fill="#665E60"
                            >
                              {line2}
                            </text>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* 5. Synced Bottom X-Axis Member Tenure Ribbon (All 11 Core Members!) */}
                <g aria-label="2005–2018 고정 멤버 활동 기간">
                  <rect
                    x={PLOT_LEFT - 76}
                    y={MEMBER_STRIP_TOP - 4}
                    width={PLOT_RIGHT - PLOT_LEFT + 84}
                    height={MEMBER_TENURES.length * MEMBER_ROW_H + 10}
                    rx={8}
                    fill="#F5F2E9"
                    stroke="#E4DFD3"
                    strokeWidth={1}
                  />
                  {MEMBER_TENURES.map((member, mIdx) => {
                    const rowY = MEMBER_STRIP_TOP + 3 + mIdx * MEMBER_ROW_H;
                    const isActiveMember = highlightedMemberId === member.id;
                    return (
                      <g
                        key={member.id}
                        data-member-row="true"
                        data-testid={`graph-member-tenure-${member.id}`}
                        onClick={() =>
                          setHighlightedMemberId((prev) => (prev === member.id ? null : member.id))
                        }
                        style={{ cursor: 'pointer' }}
                      >
                        {isActiveMember && (
                          <rect
                            x={PLOT_LEFT - 72}
                            y={rowY - 1}
                            width={PLOT_RIGHT - PLOT_LEFT + 76}
                            height={MEMBER_ROW_H}
                            rx={3}
                            fill="#FFCB05"
                            fillOpacity={0.28}
                          />
                        )}
                        <text
                          x={PLOT_LEFT - 8}
                          y={rowY + 7.5}
                          textAnchor="end"
                          fontSize="9"
                          fontWeight={isActiveMember ? '900' : '700'}
                          fill={isActiveMember ? '#231F20' : '#4A3F42'}
                        >
                          {member.nameKo}
                        </text>
                        {member.spans.map(([sY, eY], spanIdx) => {
                          const sx = yearToX(sY);
                          const ex = yearToX(eY);
                          return (
                            <rect
                              key={spanIdx}
                              x={sx}
                              y={rowY + 1.5}
                              width={Math.max(5, ex - sx)}
                              height={6.2}
                              rx={3.1}
                              fill={isActiveMember ? '#231F20' : member.color}
                              fillOpacity={
                                highlightedMemberId && !isActiveMember ? 0.22 : 0.84
                              }
                            />
                          );
                        })}
                      </g>
                    );
                  })}
                </g>
              </g>
            </svg>
      </div>

      {/* Selected Node Rich Inspector Panel (Editorial Horizontal Split on Desktop) */}
      {selectedNode && (
        <div
          data-testid="graph-node-inspector"
          className="rounded-2xl bg-white border border-[#E4DFD3] p-4 md:p-5"
        >
          <div className="flex flex-col md:flex-row gap-4">
            {/* HD Poster Thumbnail for Special Node */}
            {selectedSpecial && selectedEntryEpisode && (
              <div className="w-full md:w-[280px] shrink-0">
                <ThumbnailImage
                  thumbnailUrl={selectedThumb?.thumbnailUrl}
                  hqThumbnailUrl={selectedThumb?.hqThumbnailUrl}
                  alt={`${selectedSpecial.title_ko} 1화 썸네일`}
                  badge={`1화 · 통산 ${selectedEntryEpisode.global_number}화`}
                  placeholderTitle={selectedSpecial.title_ko}
                  placeholderSubtitle={selectedSpecial.start_date}
                  formatId={selectedSpecial.ontology.format[0]}
                  eraId={selectedSpecial.era_id}
                  className="rounded-xl"
                />
              </div>
            )}

            <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-[#231F20] text-[#FFCB05]">
                    {NODE_KIND_LABEL[selectedNode.kind]}
                  </span>
                  {selectedNode.year && (
                    <span className="text-[11px] font-extrabold text-[#4A3F42] tabular-nums">
                      {selectedNode.year}년
                    </span>
                  )}
                  {selectedSpecial && (
                    <span className="text-[11px] font-bold text-[#665E60] tabular-nums">
                      {selectedSpecial.start_date}
                      {selectedSpecial.end_date !== selectedSpecial.start_date
                        ? ` ~ ${selectedSpecial.end_date}`
                        : ''}{' '}
                      · 총 {selectedSpecial.episode_count}화
                    </span>
                  )}
                  {selectedNode.era_id && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#E8ECDA] text-[#3E4532]">
                      {getEraById(selectedNode.era_id, dataset)?.short_label ?? selectedNode.era_id}
                    </span>
                  )}
                </div>

                <h3 className="text-[17px] md:text-[19px] font-black text-[#231F20] leading-snug break-keep">
                  {selectedSpecial ? selectedSpecial.title_ko : selectedNode.label_ko}
                </h3>

                {selectedSpecial && (
                  <p className="text-[13px] text-[#665E60] leading-relaxed line-clamp-2">
                    {selectedSpecial.summary_ko}
                  </p>
                )}

                {/* Full Cast List (Never Truncated!) */}
                {selectedCastList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-[#4A3F42]">
                    <span className="font-extrabold text-[#231F20] mr-0.5">출연:</span>
                    <span>{selectedCastList.join(' · ')}</span>
                  </div>
                )}

                {/* Connected Lineage Neighbor Jumps */}
                {selectedNeighborInfo.neighbors.length > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <p className="text-[11px] font-extrabold text-[#665E60]">
                      연결된 계보·노드 ({selectedNeighborInfo.neighbors.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNeighborInfo.neighbors.slice(0, 8).map(({ node, edge }) => (
                        <button
                          key={`${node.id}-${edge.kind}`}
                          type="button"
                          onClick={() => handleJumpToNeighbor(node)}
                          className="min-h-[34px] px-2.5 py-1 rounded-full bg-[#FAF8F2] border border-[#DED8CA] hover:border-[#231F20] text-[11px] font-bold text-[#231F20] inline-flex items-center gap-1 transition-colors"
                        >
                          <span className="text-[10px] text-[#9A6E00] font-extrabold">
                            {EDGE_KIND_LABEL[edge.kind]}
                          </span>
                          <span>{node.short_label_ko || node.label_ko}</span>
                          {node.year && (
                            <span className="text-[10px] text-[#665E60] tabular-nums">
                              ({node.year})
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Action Row */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EFECE3]">
                {selectedSpecial && selectedEntryEpisode && (
                  <>
                    {selectedEntryPlan?.isAvailable && selectedEntryPlan.primaryUrl && (
                      <a
                        href={selectedEntryPlan.primaryUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="graph-inspector-launch-link"
                        className="min-h-[42px] px-4 rounded-xl bg-[#FFCB05] text-[#231F20] text-[13px] font-black inline-flex items-center justify-center gap-1.5 hover:brightness-95"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>1화부터 바로 보기</span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenEpisode(selectedEntryEpisode)}
                      data-testid="graph-inspector-detail-btn"
                      className="min-h-[42px] px-4 rounded-xl bg-[#231F20] text-[#FAF8F2] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#3A3335]"
                    >
                      <span>상세 · 아크 보기</span>
                    </button>
                  </>
                )}

                {selectedNode.kind === 'era' && onFilterByEra && (
                  <button
                    type="button"
                    onClick={() => onFilterByEra(selectedNode.id.replace(/^era:/, ''))}
                    className="min-h-[42px] px-4 rounded-xl bg-[#231F20] text-[#FFCB05] text-[13px] font-bold"
                  >
                    이 시대 특집 모두 보기
                  </button>
                )}

                {selectedNode.kind === 'format' && onFilterByFormat && (
                  <button
                    type="button"
                    onClick={() => onFilterByFormat(selectedNode.id.replace(/^format:/, ''))}
                    className="min-h-[42px] px-4 rounded-xl bg-[#231F20] text-[#FFCB05] text-[13px] font-bold"
                  >
                    이 포맷 특집 모두 보기
                  </button>
                )}

                {selectedNode.kind === 'theme' && onFilterByTheme && (
                  <button
                    type="button"
                    onClick={() => onFilterByTheme(selectedNode.id.replace(/^theme:/, ''))}
                    className="min-h-[42px] px-4 rounded-xl bg-[#231F20] text-[#FFCB05] text-[13px] font-bold"
                  >
                    이 테마 에피소드 보기
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
