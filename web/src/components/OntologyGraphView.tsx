import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ExternalLink, Minus, Network, Play, Plus, RotateCcw } from 'lucide-react';
import type {
  ArchiveDataset,
  Episode,
  GraphEdgeKind,
  OntologyGraphEdge,
  OntologyGraphNode,
  Special,
  YouTubeUrlMode,
} from '../types/archive';
import { getEntryEpisodeForSpecial, getEraById, getSpecialById } from '../lib/dataLoader';
import { buildEpisodeLinkPlan } from '../lib/youtubeLinker';
import { ThumbnailImage, getEpisodeThumbnailUrls } from './ThumbnailImage';

interface OntologyGraphViewProps {
  dataset: ArchiveDataset;
  urlMode: YouTubeUrlMode;
  onOpenEpisode: (episode: Episode) => void;
  onFilterByEra?: (eraId: string) => void;
  onFilterByFormat?: (formatId: string) => void;
  onFilterByTheme?: (themeId: string) => void;
}

const MAX_VISIBLE_NODES = 22;

const CLUSTER_META: Array<{ id: string; label: string }> = [
  { id: 'chase', label: '추격전 계보' },
  { id: 'music', label: '가요제 계보' },
  { id: 'company', label: '무한상사 계보' },
  { id: 'sports', label: '장기 스포츠' },
  { id: 'travel', label: '해외·여행' },
  { id: 'talk', label: '토크·콩트' },
  { id: 'calendar', label: '달력·연말' },
  { id: 'hub', label: '시대·테마 허브' },
  { id: 'archive_ext', label: '레전드 특선' },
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
  spin_off: '파생/연관',
  co_aired_bridge: '동시방영 연결',
  same_format: '동일 포맷',
  shared_theme: '공유 테마',
  era_highlight: '시대 대표',
};

function wrapShortLabel(raw: string): [string, string | null] {
  const clean = raw.trim();
  if (clean.length <= 6) return [clean, null];
  const maxTotal = clean.slice(0, 14);
  const spaceIdx = maxTotal.lastIndexOf(' ', 7);
  const dotIdx = maxTotal.lastIndexOf('·', 7);
  const splitAt = Math.max(spaceIdx, dotIdx);
  if (splitAt >= 3 && splitAt <= 8) {
    const line1 = maxTotal.slice(0, splitAt + (dotIdx === splitAt ? 1 : 0)).trim();
    const line2 = maxTotal.slice(splitAt + 1).trim().slice(0, 8);
    return [line1, line2 || null];
  }
  const line1 = maxTotal.slice(0, 6);
  const line2 = maxTotal.slice(6, 12);
  return [line1, line2.length > 0 ? line2 : null];
}

interface PositionedNode {
  node: OntologyGraphNode;
  x: number;
  y: number;
}

function computeDeterministicLayout(
  nodes: OntologyGraphNode[],
  edges: OntologyGraphEdge[]
): PositionedNode[] {
  const width = 720;
  const height = 480;
  const cx = width / 2;
  const cy = height / 2;

  const hubs = nodes.filter((n) => n.kind !== 'special');
  const specials = nodes.filter((n) => n.kind === 'special');

  // Sort specials chronologically so arcs read naturally around the ring
  const sortedSpecials = [...specials].sort((a, b) => {
    const ya = a.year ?? 2010;
    const yb = b.year ?? 2010;
    if (ya !== yb) return ya - yb;
    return a.id.localeCompare(b.id);
  });

  const positions = new Map<string, { x: number; y: number }>();

  // Place hubs in center / inner core
  if (hubs.length === 1) {
    positions.set(hubs[0].id, { x: cx, y: cy });
  } else if (hubs.length > 1) {
    const innerRx = hubs.length <= 4 ? 105 : 150;
    const innerRy = hubs.length <= 4 ? 72 : 98;
    hubs.forEach((hub, idx) => {
      const angle = (idx / hubs.length) * Math.PI * 2 - Math.PI / 2;
      positions.set(hub.id, {
        x: cx + Math.cos(angle) * innerRx,
        y: cy + Math.sin(angle) * innerRy,
      });
    });
  }

  // Place specials in 1 or 2 concentric outer ellipses
  if (sortedSpecials.length > 0) {
    const midCount = sortedSpecials.length > 12 ? Math.floor(sortedSpecials.length * 0.42) : 0;
    const innerSpecials = sortedSpecials.slice(0, midCount);
    const outerSpecials = sortedSpecials.slice(midCount);

    if (innerSpecials.length > 0) {
      const rx = 185;
      const ry = 122;
      innerSpecials.forEach((sp, idx) => {
        const angle = (idx / innerSpecials.length) * Math.PI * 2 - Math.PI / 2 + 0.18;
        positions.set(sp.id, {
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
        });
      });
    }

    const outerRx = 285;
    const outerRy = 182;
    outerSpecials.forEach((sp, idx) => {
      const angle = (idx / outerSpecials.length) * Math.PI * 2 - Math.PI / 2;
      positions.set(sp.id, {
        x: cx + Math.cos(angle) * outerRx,
        y: cy + Math.sin(angle) * outerRy,
      });
    });
  }

  // Deterministic anti-overlap relaxation pass (20 iterations)
  const ordered = nodes.map((n) => ({
    node: n,
    pos: positions.get(n.id) ?? { x: cx, y: cy },
  }));

  // Slight edge attraction along sequel edges to keep chains coherent
  const visibleIds = new Set(nodes.map((n) => n.id));
  const sequelPairs = edges.filter(
    (e) => e.kind === 'sequel_of' && visibleIds.has(e.source) && visibleIds.has(e.target)
  );

  for (let iter = 0; iter < 20; iter += 1) {
    for (let i = 0; i < ordered.length; i += 1) {
      for (let j = i + 1; j < ordered.length; j += 1) {
        const a = ordered[i].pos;
        const b = ordered[j].pos;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minX = 94;
        const minY = 66;
        const normDist = Math.hypot(dx / minX, dy / minY);
        if (normDist < 1) {
          const safeDist = Math.max(0.05, normDist);
          const push = (1 - safeDist) * 0.45;
          const ux = dx === 0 && dy === 0 ? ((i % 2 === 0 ? 1 : -1) * 12) : (dx / safeDist) * push * 0.5;
          const uy = dx === 0 && dy === 0 ? ((j % 2 === 0 ? 1 : -1) * 10) : (dy / safeDist) * push * 0.5;
          a.x -= ux;
          a.y -= uy;
          b.x += ux;
          b.y += uy;
        }
      }
    }

    for (const edge of sequelPairs) {
      const src = ordered.find((o) => o.node.id === edge.source)?.pos;
      const dst = ordered.find((o) => o.node.id === edge.target)?.pos;
      if (!src || !dst) continue;
      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 190) {
        const pull = (dist - 190) * 0.04;
        const ux = (dx / dist) * pull;
        const uy = (dy / dist) * pull;
        src.x += ux;
        src.y += uy;
        dst.x -= ux;
        dst.y -= uy;
      }
    }

    for (const item of ordered) {
      item.pos.x = Math.max(58, Math.min(width - 58, item.pos.x));
      item.pos.y = Math.max(44, Math.min(height - 50, item.pos.y));
    }
  }

  return ordered.map((o) => ({
    node: o.node,
    x: Math.round(o.pos.x),
    y: Math.round(o.pos.y),
  }));
}

function buildFallbackGraph(dataset: ArchiveDataset): {
  nodes: OntologyGraphNode[];
  edges: OntologyGraphEdge[];
} {
  const nodes: OntologyGraphNode[] = [];
  const edges: OntologyGraphEdge[] = [];
  const seenIds = new Set<string>();

  for (const fmt of dataset.ontology.axes.format.slice(0, 4)) {
    const id = `fmt:${fmt.id}`;
    seenIds.add(id);
    nodes.push({
      id,
      kind: 'format',
      label_ko: fmt.label_ko,
      short_label_ko: fmt.label_ko.slice(0, 10),
      cluster_id: fmt.id === 'chase' ? 'chase' : 'hub',
    });
  }

  for (const sp of dataset.specials.slice(0, 12)) {
    seenIds.add(sp.special_id);
    nodes.push({
      id: sp.special_id,
      kind: 'special',
      label_ko: sp.title_ko,
      short_label_ko: sp.title_ko.slice(0, 10),
      cluster_id: sp.ontology.format.includes('chase') ? 'chase' : 'hub',
      special_id: sp.special_id,
      era_id: sp.era_id,
      year: Number(sp.start_date.slice(0, 4)) || null,
      episode_count: sp.episode_count,
      availability_status: sp.availability_status,
    });
    const fmtId = `fmt:${sp.ontology.format[0] ?? 'chase'}`;
    if (seenIds.has(fmtId)) {
      edges.push({
        id: `fallback:${fmtId}->${sp.special_id}`,
        source: fmtId,
        target: sp.special_id,
        kind: 'same_format',
        weight: 1,
      });
    }
  }

  return { nodes, edges };
}

export default function OntologyGraphView({
  dataset,
  urlMode,
  onOpenEpisode,
  onFilterByEra,
  onFilterByFormat,
  onFilterByTheme,
}: OntologyGraphViewProps) {
  const graphData = useMemo(() => {
    if (dataset.ontology.graph_nodes && dataset.ontology.graph_nodes.length > 0) {
      return {
        nodes: dataset.ontology.graph_nodes,
        edges: dataset.ontology.graph_edges ?? [],
      };
    }
    return buildFallbackGraph(dataset);
  }, [dataset]);

  const availableClusters = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graphData.nodes) {
      counts.set(node.cluster_id, (counts.get(node.cluster_id) ?? 0) + 1);
    }
    const known = CLUSTER_META.filter((c) => (counts.get(c.id) ?? 0) > 0).map((c) => ({
      ...c,
      count: counts.get(c.id) ?? 0,
    }));
    // Append any unexpected clusters cleanly
    for (const [cid, count] of counts.entries()) {
      if (!CLUSTER_META.some((c) => c.id === cid)) {
        known.push({ id: cid, label: cid, count });
      }
    }
    return known;
  }, [graphData.nodes]);

  const [activeCluster, setActiveCluster] = useState<string>(() => {
    return availableClusters[0]?.id ?? 'chase';
  });
  const [slicePage, setSlicePage] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    if (!availableClusters.some((c) => c.id === activeCluster)) {
      setActiveCluster(availableClusters[0]?.id ?? 'chase');
    }
  }, [availableClusters, activeCluster]);

  const degreeById = useMemo(() => {
    const map = new Map<string, number>();
    for (const edge of graphData.edges) {
      map.set(edge.source, (map.get(edge.source) ?? 0) + 1);
      map.set(edge.target, (map.get(edge.target) ?? 0) + 1);
    }
    return map;
  }, [graphData.edges]);

  const clusterAllNodes = useMemo(() => {
    const raw = graphData.nodes.filter((n) => n.cluster_id === activeCluster);
    return [...raw].sort((a, b) => {
      const aIsHub = a.kind !== 'special' ? 0 : 1;
      const bIsHub = b.kind !== 'special' ? 0 : 1;
      if (aIsHub !== bIsHub) return aIsHub - bIsHub;

      const aSp = a.special_id ? getSpecialById(a.special_id, dataset) : undefined;
      const bSp = b.special_id ? getSpecialById(b.special_id, dataset) : undefined;
      const aMulti = aSp?.special_type === 'multi_arc' || aSp?.special_type === 'season_era' ? 0 : 1;
      const bMulti = bSp?.special_type === 'multi_arc' || bSp?.special_type === 'season_era' ? 0 : 1;
      if (aMulti !== bMulti) return aMulti - bMulti;

      const degDiff = (degreeById.get(b.id) ?? 0) - (degreeById.get(a.id) ?? 0);
      if (degDiff !== 0) return degDiff;

      const epDiff = (b.episode_count ?? 0) - (a.episode_count ?? 0);
      if (epDiff !== 0) return epDiff;

      return a.id.localeCompare(b.id);
    });
  }, [graphData.nodes, activeCluster, dataset, degreeById]);

  // Deterministically cap visible SVG nodes to <= 22 per view
  const { visibleNodes, totalClusterCount, pageCount } = useMemo(() => {
    const total = clusterAllNodes.length;
    if (total <= MAX_VISIBLE_NODES) {
      return { visibleNodes: clusterAllNodes, totalClusterCount: total, pageCount: 1 };
    }
    const hubs = clusterAllNodes.filter((n) => n.kind !== 'special').slice(0, 4);
    const hubIds = new Set(hubs.map((h) => h.id));
    const specials = clusterAllNodes.filter((n) => !hubIds.has(n.id));
    const slotsForSpecials = Math.max(1, MAX_VISIBLE_NODES - hubs.length);
    const totalPages = Math.max(1, Math.ceil(specials.length / slotsForSpecials));
    const safePage = slicePage % totalPages;
    const slicedSpecials = specials.slice(
      safePage * slotsForSpecials,
      safePage * slotsForSpecials + slotsForSpecials
    );
    return {
      visibleNodes: [...hubs, ...slicedSpecials].slice(0, MAX_VISIBLE_NODES),
      totalClusterCount: total,
      pageCount: totalPages,
    };
  }, [clusterAllNodes, slicePage]);

  const visibleNodeIdSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () =>
      graphData.edges.filter(
        (e) => visibleNodeIdSet.has(e.source) && visibleNodeIdSet.has(e.target)
      ),
    [graphData.edges, visibleNodeIdSet]
  );

  const positionedNodes = useMemo(
    () => computeDeterministicLayout(visibleNodes, visibleEdges),
    [visibleNodes, visibleEdges]
  );

  const posById = useMemo(
    () => new Map(positionedNodes.map((p) => [p.node.id, p])),
    [positionedNodes]
  );

  const nodeById = useMemo(
    () => new Map(graphData.nodes.map((n) => [n.id, n])),
    [graphData.nodes]
  );

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;

  const selectedNeighborInfo = useMemo(() => {
    if (!selectedNode) {
      return { edgeIds: new Set<string>(), neighborIds: new Set<string>(), neighbors: [] as Array<{ node: OntologyGraphNode; edge: OntologyGraphEdge }> };
    }
    const edgeIds = new Set<string>();
    const neighborIds = new Set<string>();
    const neighbors: Array<{ node: OntologyGraphNode; edge: OntologyGraphEdge }> = [];

    for (const edge of graphData.edges) {
      if (edge.source === selectedNode.id) {
        edgeIds.add(edge.id);
        neighborIds.add(edge.target);
        const targetNode = nodeById.get(edge.target);
        if (targetNode) neighbors.push({ node: targetNode, edge });
      } else if (edge.target === selectedNode.id) {
        edgeIds.add(edge.id);
        neighborIds.add(edge.source);
        const sourceNode = nodeById.get(edge.source);
        if (sourceNode) neighbors.push({ node: sourceNode, edge });
      }
    }

    return { edgeIds, neighborIds, neighbors };
  }, [selectedNode, graphData.edges, nodeById]);

  const handleClusterSelect = (clusterId: string) => {
    setActiveCluster(clusterId);
    setSlicePage(0);
    setSelectedNodeId(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-graph-node="true"]')) return;
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
      setPan({
        x: Math.max(-220, Math.min(220, drag.origPanX + dx * (1.4 / zoom))),
        y: Math.max(-160, Math.min(160, drag.origPanY + dy * (1.4 / zoom))),
      });
    }
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  const handleNodeKeyDown = (e: KeyboardEvent<SVGGElement>, nodeId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
    }
  };

  const selectedSpecial: Special | undefined = selectedNode?.special_id
    ? getSpecialById(selectedNode.special_id, dataset)
    : undefined;
  const selectedEntryEpisode: Episode | undefined = selectedSpecial
    ? getEntryEpisodeForSpecial(selectedSpecial, dataset)
    : undefined;
  const selectedEntryThumb = selectedEntryEpisode
    ? getEpisodeThumbnailUrls(selectedEntryEpisode)
    : null;
  const selectedEntryPlan = selectedEntryEpisode
    ? buildEpisodeLinkPlan(selectedEntryEpisode, { urlMode })
    : null;
  const selectedEra = selectedNode?.era_id ? getEraById(selectedNode.era_id, dataset) : undefined;

  return (
    <section
      data-testid="ontology-graph-view"
      aria-label="무한도전 온톨로지 계보 그래프"
      className="bg-white rounded-xl border border-[#E4E1D8] p-3.5 space-y-3"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Network className="w-4 h-4 text-[#1B2E59] shrink-0" />
            <h2 className="text-[14px] font-extrabold text-[#141519]">
              연관 특집 · 온톨로지 계보 그래프
            </h2>
          </div>
          <p className="text-[11px] text-[#5A5D66] mt-0.5 leading-relaxed">
            노드를 탭하면 후속 계보·연관 특집과 1화 바로 보기가 열립니다.
          </p>
        </div>

        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-[#E9EEF7] text-[#1B2E59] tabular-nums shrink-0">
          {visibleNodes.length}/{totalClusterCount}노드
        </span>
      </div>

      {/* Cluster Focus Selector */}
      <div
        role="group"
        aria-label="그래프 클러스터 선택"
        className="flex flex-wrap gap-1.5"
      >
        {availableClusters.map((cl) => {
          const active = cl.id === activeCluster;
          return (
            <button
              key={cl.id}
              type="button"
              onClick={() => handleClusterSelect(cl.id)}
              data-testid={`graph-cluster-btn-${cl.id}`}
              aria-pressed={active}
              className={`min-h-[40px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                active
                  ? 'bg-[#1B2E59] border-[#1B2E59] text-white'
                  : 'bg-[#F6F5F0] border-[#E4E1D8] text-[#5A5D66] hover:text-[#141519]'
              }`}
            >
              {cl.label} ({cl.count})
            </button>
          );
        })}
      </div>

      {/* Slice Switcher if Cluster > 22 Nodes */}
      {pageCount > 1 && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#FEF6DC] border border-[#F4B400]/50 px-2.5 py-1.5">
          <span className="text-[11px] font-semibold text-[#B45309]">
            가독성을 위해 화면당 최대 {MAX_VISIBLE_NODES}개 노드를 표시합니다 ({slicePage + 1}/{pageCount}구간)
          </span>
          <button
            type="button"
            onClick={() => {
              setSlicePage((prev) => (prev + 1) % pageCount);
              setSelectedNodeId(null);
            }}
            data-testid="graph-next-slice-btn"
            className="min-h-[36px] px-2.5 rounded-md bg-white border border-[#F4B400] text-[11px] font-bold text-[#141519] shrink-0"
          >
            +{totalClusterCount - visibleNodes.length}개 더보기
          </button>
        </div>
      )}

      {/* Fixed-Height Interactive SVG Canvas */}
      <div className="relative h-[350px] w-full rounded-xl border border-[#E4E1D8] bg-[#F6F5F0] overflow-hidden">
        {/* Zoom Controls */}
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-white/95 backdrop-blur-sm border border-[#E4E1D8] rounded-lg p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
            data-testid="graph-zoom-in-btn"
            aria-label="그래프 확대"
            className="min-h-[44px] min-w-[44px] rounded-md hover:bg-[#F6F5F0] flex items-center justify-center text-[#1B2E59]"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
            data-testid="graph-zoom-out-btn"
            aria-label="그래프 축소"
            className="min-h-[44px] min-w-[44px] rounded-md hover:bg-[#F6F5F0] flex items-center justify-center text-[#1B2E59]"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            data-testid="graph-zoom-reset-btn"
            aria-label="그래프 위치 초기화"
            className="min-h-[44px] px-2 rounded-md hover:bg-[#F6F5F0] flex items-center justify-center gap-1 text-[11px] font-bold text-[#5A5D66]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>초기화</span>
          </button>
        </div>

        <svg
          data-testid="ontology-graph-svg"
          viewBox="0 0 720 480"
          className="w-full h-full select-none cursor-grab active:cursor-grabbing"
          style={{ touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <g transform={`translate(${360 + pan.x}, ${240 + pan.y}) scale(${zoom}) translate(-360, -240)`}>
            {/* Edges */}
            {visibleEdges.map((edge) => {
              const src = posById.get(edge.source);
              const dst = posById.get(edge.target);
              if (!src || !dst) return null;

              const isHighlighted = selectedNodeId
                ? selectedNeighborInfo.edgeIds.has(edge.id)
                : false;
              const isDimmed = Boolean(selectedNodeId && !isHighlighted);

              let stroke = '#94A3B8';
              let strokeWidth = 1.1;
              let dashArray: string | undefined;
              let baseOpacity = 0.45;

              if (edge.kind === 'sequel_of') {
                stroke = '#F4B400';
                strokeWidth = 2.6;
                baseOpacity = 0.92;
              } else if (edge.kind === 'co_aired_bridge' || edge.kind === 'spin_off') {
                stroke = '#1B2E59';
                strokeWidth = 1.7;
                dashArray = '5 3';
                baseOpacity = 0.65;
              }

              return (
                <line
                  key={edge.id}
                  x1={src.x}
                  y1={src.y}
                  x2={dst.x}
                  y2={dst.y}
                  stroke={stroke}
                  strokeWidth={isHighlighted ? strokeWidth + 1.2 : strokeWidth}
                  strokeDasharray={dashArray}
                  opacity={isDimmed ? 0.14 : isHighlighted ? 1 : baseOpacity}
                />
              );
            })}

            {/* Nodes (<= 22) */}
            {positionedNodes.map(({ node, x, y }) => {
              const isSelected = selectedNodeId === node.id;
              const isNeighbor = selectedNeighborInfo.neighborIds.has(node.id);
              const isDimmed = Boolean(selectedNodeId && !isSelected && !isNeighbor);
              const isHub = node.kind !== 'special';
              const r = isHub ? 17 : 13;
              const [line1, line2] = wrapShortLabel(node.short_label_ko || node.label_ko);

              let fill = '#FFFFFF';
              let stroke = '#1B2E59';
              if (node.kind === 'series_group' || node.kind === 'format' || node.kind === 'theme') {
                fill = '#1B2E59';
                stroke = '#F4B400';
              } else if (node.kind === 'era') {
                fill = '#F4B400';
                stroke = '#141519';
              } else if (node.availability_status === 'full_available') {
                fill = '#ECFDF3';
                stroke = '#157347';
              } else if (node.availability_status === 'segmented_only') {
                fill = '#EFF6FF';
                stroke = '#1D4ED8';
              } else if (node.availability_status === 'partial_available') {
                fill = '#FEF6DC';
                stroke = '#B45309';
              } else {
                fill = '#F3F4F6';
                stroke = '#6B7280';
              }

              return (
                <g
                  key={node.id}
                  data-graph-node="true"
                  data-testid={`graph-node-${node.id}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.label_ko} (${NODE_KIND_LABEL[node.kind]})`}
                  aria-pressed={isSelected}
                  transform={`translate(${x}, ${y})`}
                  opacity={isDimmed ? 0.28 : 1}
                  className="cursor-pointer focus:outline-none"
                  onClick={() => setSelectedNodeId((prev) => (prev === node.id ? null : node.id))}
                  onKeyDown={(e) => handleNodeKeyDown(e, node.id)}
                >
                  {/* >= 44x44px comfortable mobile hit target */}
                  <circle cx={0} cy={0} r={34} fill="transparent" />

                  {isSelected && (
                    <circle
                      cx={0}
                      cy={0}
                      r={r + 5}
                      fill="none"
                      stroke="#F4B400"
                      strokeWidth={3}
                    />
                  )}

                  <circle
                    cx={0}
                    cy={0}
                    r={r}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSelected ? 2.8 : 2}
                  />

                  <circle
                    cx={0}
                    cy={0}
                    r={isHub ? 4.5 : 3.5}
                    fill={isHub ? '#F4B400' : stroke}
                  />

                  <text
                    x={0}
                    y={r + 13}
                    textAnchor="middle"
                    fontSize={isHub ? 11 : 10}
                    fontWeight={isSelected || isHub ? 800 : 700}
                    fill="#141519"
                  >
                    <tspan x={0} dy={0}>
                      {line1}
                    </tspan>
                    {line2 && (
                      <tspan x={0} dy={12}>
                        {line2}
                      </tspan>
                    )}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Legend Strip */}
        <div className="absolute bottom-2 left-2 right-2 pointer-events-none flex flex-wrap items-center gap-2 text-[10px] text-[#5A5D66] bg-white/90 backdrop-blur-sm border border-[#E4E1D8] rounded-lg px-2.5 py-1">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-0.5 bg-[#F4B400] inline-block" /> 후속 계보
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-0.5 border-t border-dashed border-[#1B2E59] inline-block" /> 연관·동시방영
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#157347] inline-block" /> 완편
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[#F4B400] inline-block" /> 부분
          </span>
        </div>
      </div>

      {/* Node Inspector Card */}
      {selectedNode ? (
        <div
          data-testid="graph-node-inspector"
          className="rounded-xl bg-[#F6F5F0] border border-[#1B2E59]/30 p-3 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            {selectedSpecial && selectedEntryEpisode && (
              <ThumbnailImage
                thumbnailUrl={selectedEntryThumb?.thumbnailUrl}
                hqThumbnailUrl={selectedEntryThumb?.hqThumbnailUrl}
                alt={`${selectedSpecial.title_ko} 1화 썸네일`}
                badge="1화"
                placeholderTitle={selectedSpecial.title_ko}
                formatId={selectedSpecial.ontology.format[0]}
                eraId={selectedSpecial.era_id}
                compact
                className="w-24 shrink-0 rounded-lg border border-[#E4E1D8]"
              />
            )}

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-[#1B2E59] text-white">
                  {NODE_KIND_LABEL[selectedNode.kind]}
                </span>
                {selectedNode.year && (
                  <span className="text-[11px] font-bold text-[#5A5D66] tabular-nums">
                    {selectedNode.year}년
                  </span>
                )}
                {selectedSpecial && (
                  <span className="text-[11px] font-bold text-[#B45309] tabular-nums">
                    총 {selectedSpecial.episode_count}화
                  </span>
                )}
              </div>
              <h3 className="text-[14px] font-extrabold text-[#141519] leading-snug break-keep">
                {selectedNode.label_ko}
              </h3>
              <p className="text-[12px] text-[#5A5D66] leading-relaxed line-clamp-2 mt-0.5">
                {selectedSpecial
                  ? selectedSpecial.summary_ko
                  : selectedEra
                    ? selectedEra.summary_ko
                    : `${selectedNeighborInfo.neighbors.length}개의 특집·노드와 연결되어 있습니다.`}
              </p>
            </div>
          </div>

          {/* 1-Hop Connected Neighbors */}
          {selectedNeighborInfo.neighbors.length > 0 && (
            <div className="space-y-1">
              <p className="text-[11px] font-bold text-[#5A5D66]">
                연결된 노드 ({selectedNeighborInfo.neighbors.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selectedNeighborInfo.neighbors.slice(0, 6).map(({ node, edge }) => (
                  <button
                    key={`${edge.id}-${node.id}`}
                    type="button"
                    onClick={() => {
                      if (node.cluster_id !== activeCluster) {
                        setActiveCluster(node.cluster_id);
                        setSlicePage(0);
                      }
                      setSelectedNodeId(node.id);
                    }}
                    className="min-h-[36px] px-2 py-1 rounded-lg bg-white border border-[#E4E1D8] hover:border-[#1B2E59] text-[11px] font-semibold text-[#141519] flex items-center gap-1 max-w-full"
                  >
                    <span className="text-[10px] font-bold text-[#1B2E59] shrink-0">
                      {EDGE_KIND_LABEL[edge.kind]}
                    </span>
                    <span className="truncate">{node.short_label_ko || node.label_ko}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Inspector Actions */}
          <div className="flex items-center gap-2 pt-0.5">
            {selectedSpecial && selectedEntryEpisode ? (
              <>
                {selectedEntryPlan?.isAvailable && selectedEntryPlan.primaryUrl && (
                  <a
                    href={selectedEntryPlan.primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="graph-inspector-play-btn"
                    className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#F4B400] text-[#141519] text-[12px] font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                    <span className="truncate">1화 바로 재생</span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => onOpenEpisode(selectedEntryEpisode)}
                  data-testid="graph-inspector-detail-btn"
                  className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#1B2E59] text-white text-[12px] font-bold"
                >
                  1화 상세 · 아크 보기
                </button>
              </>
            ) : selectedNode.kind === 'era' && selectedNode.era_id && onFilterByEra ? (
              <button
                type="button"
                onClick={() => onFilterByEra(selectedNode.era_id!)}
                className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#1B2E59] text-white text-[12px] font-bold"
              >
                이 시대 특집 모아보기
              </button>
            ) : selectedNode.kind === 'format' && onFilterByFormat ? (
              <button
                type="button"
                onClick={() => onFilterByFormat(selectedNode.id.replace(/^fmt:/, ''))}
                className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#1B2E59] text-white text-[12px] font-bold"
              >
                이 포맷 특집 모아보기
              </button>
            ) : selectedNode.kind === 'theme' && onFilterByTheme ? (
              <button
                type="button"
                onClick={() => onFilterByTheme(selectedNode.id.replace(/^thm:/, ''))}
                className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#1B2E59] text-white text-[12px] font-bold"
              >
                이 테마 회차 모아보기
              </button>
            ) : null}
          </div>
        </div>
      ) : (
        <p className="text-[11px] text-[#5A5D66] text-center py-1">
          위 그래프에서 노드를 선택하면 연결된 계보와 1화 재생 버튼이 표시됩니다.
        </p>
      )}
    </section>
  );
}
