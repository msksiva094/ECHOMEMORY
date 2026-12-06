import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Maximize2,
  Network,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { NavModuleId } from '../types/models';

type GraphNodeType = 'memory' | 'document' | 'decision' | 'project' | 'member';

interface GraphNode {
  id: string;
  entityId: string;
  type: GraphNodeType;
  label: string;
  subtitle: string;
  x: number;
  y: number;
}

interface GraphEdge {
  id: string;
  source: string;
  target: string;
  relation: string;
  conflict?: boolean;
}

const NODE_COLORS: Record<GraphNodeType, string> = {
  memory: '#4f46e5',
  document: '#0284c7',
  decision: '#059669',
  project: '#d97706',
  member: '#64748b',
};

const NODE_LABELS: Record<GraphNodeType, string> = {
  memory: 'Memory',
  document: 'Document',
  decision: 'Decision',
  project: 'Project',
  member: 'Team Member',
};

export function KnowledgeGraphView() {
  const { memories, documents, decisions, projects, members, conflicts, navigateToEntity } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [visibleTypes, setVisibleTypes] = useState<Record<GraphNodeType, boolean>>({
    memory: true,
    document: true,
    decision: true,
    project: true,
    member: true,
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>({});

  const draggingNodeRef = useRef<string | null>(null);
  const panningRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Build real nodes and edges from Firestore entities
  const { baseNodes, edges } = useMemo(() => {
    const rawNodes: Omit<GraphNode, 'x' | 'y'>[] = [];
    const rawEdges: GraphEdge[] = [];
    const nodeIds = new Set<string>();

    const addNode = (node: Omit<GraphNode, 'x' | 'y'>) => {
      if (!visibleTypes[node.type]) return;
      if (nodeIds.has(node.id)) return;
      nodeIds.add(node.id);
      rawNodes.push(node);
    };

    projects.slice(0, 20).forEach((p) =>
      addNode({ id: `project:${p.id}`, entityId: p.id, type: 'project', label: `${p.code}: ${p.name}`, subtitle: p.status }),
    );
    memories.slice(0, 35).forEach((m) =>
      addNode({ id: `memory:${m.id}`, entityId: m.id, type: 'memory', label: m.title, subtitle: `${m.category} · Imp ${m.importance}/5` }),
    );
    documents.slice(0, 25).forEach((d) =>
      addNode({ id: `document:${d.id}`, entityId: d.id, type: 'document', label: d.title, subtitle: `${d.fileType.toUpperCase()} · ${d.status}` }),
    );
    decisions.slice(0, 25).forEach((dec) =>
      addNode({ id: `decision:${dec.id}`, entityId: dec.id, type: 'decision', label: dec.title, subtitle: `${dec.status} · ${dec.impact}` }),
    );
    members
      .filter((m) => m.status === 'active')
      .slice(0, 20)
      .forEach((m) =>
        addNode({ id: `member:${m.userId}`, entityId: m.userId, type: 'member', label: m.displayName, subtitle: `${m.role} · ${m.department || 'Org'}` }),
      );

    const addEdge = (source: string, target: string, relation: string, conflict = false) => {
      if (!nodeIds.has(source) || !nodeIds.has(target) || source === target) return;
      const edgeId = `${source}->${target}:${relation}`;
      rawEdges.push({ id: edgeId, source, target, relation, conflict });
    };

    projects.forEach((p) => addEdge(`member:${p.leadId}`, `project:${p.id}`, 'leads'));
    memories.forEach((m) => {
      if (m.projectId) addEdge(`memory:${m.id}`, `project:${m.projectId}`, 'in_project');
      addEdge(`member:${m.createdBy}`, `memory:${m.id}`, 'authored');
      m.relatedMemoryIds.forEach((id) => addEdge(`memory:${m.id}`, `memory:${id}`, 'relates_to'));
      m.relatedDocumentIds.forEach((id) => addEdge(`memory:${m.id}`, `document:${id}`, 'references'));
      m.relatedDecisionIds.forEach((id) => addEdge(`memory:${m.id}`, `decision:${id}`, 'informs'));
    });
    documents.forEach((d) => {
      if (d.projectId) addEdge(`document:${d.id}`, `project:${d.projectId}`, 'in_project');
      addEdge(`member:${d.uploadedBy}`, `document:${d.id}`, 'uploaded');
    });
    decisions.forEach((dec) => {
      if (dec.projectId) addEdge(`decision:${dec.id}`, `project:${dec.projectId}`, 'in_project');
      addEdge(`member:${dec.ownerId}`, `decision:${dec.id}`, 'owns');
      dec.relatedDocumentIds.forEach((id) => addEdge(`decision:${dec.id}`, `document:${id}`, 'based_on'));
      dec.relatedMemoryIds.forEach((id) => addEdge(`decision:${dec.id}`, `memory:${id}`, 'informed_by'));
    });
    conflicts
      .filter((c) => c.status === 'open' || c.status === 'investigating')
      .forEach((c) => {
        addEdge(`${c.sourceAType}:${c.sourceAId}`, `${c.sourceBType}:${c.sourceBId}`, 'conflict', true);
      });

    // Deterministic force-relaxed radial layout grouped by type
    const cx = 460;
    const cy = 280;
    const placed: GraphNode[] = rawNodes.map((n, idx) => {
      const ringRadius = n.type === 'project' ? 110 : n.type === 'member' ? 235 : 185;
      const angle = (idx / Math.max(1, rawNodes.length)) * Math.PI * 2;
      return {
        ...n,
        x: cx + Math.cos(angle) * ringRadius,
        y: cy + Math.sin(angle) * ringRadius,
      };
    });

    // 40 iterations of spring-repulsion relaxation so connected clusters group cleanly
    const mapById = new Map(placed.map((n) => [n.id, n]));
    for (let iter = 0; iter < 40; iter += 1) {
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          const a = placed[i];
          const b = placed[j];
          const dx = b.x - a.x || 0.1;
          const dy = b.y - a.y || 0.1;
          const dist = Math.hypot(dx, dy) || 1;
          if (dist < 140) {
            const force = ((140 - dist) / dist) * 0.12;
            a.x -= dx * force;
            a.y -= dy * force;
            b.x += dx * force;
            b.y += dy * force;
          }
        }
      }
      for (const e of rawEdges) {
        const s = mapById.get(e.source);
        const t = mapById.get(e.target);
        if (!s || !t) continue;
        const dx = t.x - s.x;
        const dy = t.y - s.y;
        const dist = Math.hypot(dx, dy) || 1;
        const targetDist = 115;
        const pull = ((dist - targetDist) / dist) * 0.04;
        s.x += dx * pull;
        s.y += dy * pull;
        t.x -= dx * pull;
        t.y -= dy * pull;
      }
    }

    return { baseNodes: placed, edges: rawEdges };
  }, [projects, memories, documents, decisions, members, conflicts, visibleTypes]);

  // Seed/merge node positions whenever nodes change
  useEffect(() => {
    setPositions((prev) => {
      const next: Record<string, { x: number; y: number }> = {};
      for (const n of baseNodes) {
        next[n.id] = prev[n.id] ?? { x: n.x, y: n.y };
      }
      return next;
    });
  }, [baseNodes]);

  const nodes = useMemo(
    () =>
      baseNodes.map((n) => ({
        ...n,
        x: positions[n.id]?.x ?? n.x,
        y: positions[n.id]?.y ?? n.y,
      })),
    [baseNodes, positions],
  );

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;

  const connectedEdges = useMemo(() => {
    if (!selectedNodeId) return [];
    return edges.filter((e) => e.source === selectedNodeId || e.target === selectedNodeId);
  }, [edges, selectedNodeId]);

  const matchesSearch = (label: string) =>
    !searchQuery.trim() || label.toLowerCase().includes(searchQuery.trim().toLowerCase());

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingNodeRef.current && svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      const x = (e.clientX - rect.left - pan.x) / zoom;
      const y = (e.clientY - rect.top - pan.y) / zoom;
      const id = draggingNodeRef.current;
      setPositions((prev) => ({ ...prev, [id]: { x, y } }));
    } else if (panningRef.current) {
      const dx = e.clientX - panningRef.current.startX;
      const dy = e.clientY - panningRef.current.startY;
      setPan({ x: panningRef.current.origX + dx, y: panningRef.current.origY + dy });
    }
  };

  const handlePointerUp = () => {
    draggingNodeRef.current = null;
    panningRef.current = null;
  };

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => Math.min(2.2, Math.max(0.45, Number((z - e.deltaY * 0.001).toFixed(2)))));
    };
    svgEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', handleWheel);
  }, [nodes.length]);

  const jumpToNode = (node: GraphNode) => {
    const map: Record<GraphNodeType, NavModuleId> = {
      memory: 'memory',
      document: 'documents',
      decision: 'decisions',
      project: 'projects',
      member: 'users',
    };
    navigateToEntity(map[node.type], node.entityId);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Knowledge Graph
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Interactive map of live relationships across memories, documents, decisions, projects, and team members.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
            title="Zoom in"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.15).toFixed(2))))}
            title="Zoom out"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            title="Reset viewport"
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Highlight nodes by title..."
            className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(NODE_LABELS) as GraphNodeType[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setVisibleTypes((prev) => ({ ...prev, [t]: !prev[t] }))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors ${
                visibleTypes[t]
                  ? 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400 opacity-60'
              }`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: NODE_COLORS[t] }} />
              {NODE_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      {/* Graph Canvas & Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden relative min-h-[520px]">
          {nodes.length === 0 ? (
            <div className="h-[520px] flex flex-col items-center justify-center text-center p-8">
              <Network className="w-8 h-8 text-slate-300 dark:text-slate-700 mb-3" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No graph nodes available</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Add memories, documents, decisions, or projects to visualize relationships.
              </p>
            </div>
          ) : (
            <svg
              ref={svgRef}
              className="w-full h-[540px] cursor-grab active:cursor-grabbing select-none touch-none"
              onPointerDown={(e) => {
                if (e.target === svgRef.current) {
                  panningRef.current = { startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
                }
              }}
              onPointerMove={handleSvgPointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
            >
              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {edges.map((edge) => {
                  const s = nodeMap.get(edge.source);
                  const t = nodeMap.get(edge.target);
                  if (!s || !t) return null;
                  const highlighted = selectedNodeId === edge.source || selectedNodeId === edge.target;
                  return (
                    <line
                      key={edge.id}
                      x1={s.x}
                      y1={s.y}
                      x2={t.x}
                      y2={t.y}
                      stroke={edge.conflict ? '#dc2626' : highlighted ? '#4f46e5' : '#94a3b8'}
                      strokeOpacity={highlighted || edge.conflict ? 0.85 : 0.35}
                      strokeWidth={edge.conflict ? 2 : highlighted ? 1.8 : 1}
                      strokeDasharray={edge.conflict ? '5 4' : undefined}
                    />
                  );
                })}

                {/* Nodes */}
                {nodes.map((node) => {
                  const active = selectedNodeId === node.id;
                  const matched = matchesSearch(node.label);
                  const radius = node.type === 'project' ? 16 : 12;
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      className="cursor-pointer"
                      opacity={matched ? 1 : 0.22}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        draggingNodeRef.current = node.id;
                        setSelectedNodeId(node.id);
                      }}
                    >
                      {active && (
                        <circle
                          r={radius + 5}
                          fill="none"
                          stroke={NODE_COLORS[node.type]}
                          strokeOpacity={0.45}
                          strokeWidth={2}
                        />
                      )}
                      <circle r={radius} fill={NODE_COLORS[node.type]} />
                      <text
                        y={radius + 13}
                        textAnchor="middle"
                        className="fill-slate-700 dark:fill-slate-200 text-[10px] font-medium pointer-events-none"
                      >
                        {node.label.length > 22 ? `${node.label.slice(0, 20)}…` : node.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}

          <div className="absolute bottom-3 left-3 text-[11px] font-mono tabular-nums text-slate-400 bg-white/90 dark:bg-slate-900/90 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800">
            {nodes.length} nodes · {edges.length} edges · Drag nodes or scroll to zoom ({Math.round(zoom * 100)}%)
          </div>
        </div>

        {/* Node Inspector */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
            Node Inspector
          </h2>

          {!selectedNode ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              Select or drag any node in the graph to inspect its connections and open the underlying record.
            </div>
          ) : (
            <div className="space-y-5 flex-1">
              <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="text-xs font-medium capitalize" style={{ color: NODE_COLORS[selectedNode.type] }}>
                  {NODE_LABELS[selectedNode.type]}
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-1">
                  {selectedNode.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{selectedNode.subtitle}</p>
                <button
                  type="button"
                  onClick={() => jumpToNode(selectedNode)}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Open full record
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                  Connected relationships ({connectedEdges.length})
                </div>
                {connectedEdges.length === 0 ? (
                  <p className="text-xs text-slate-400">No direct links yet. Link projects, documents, or memories to grow this node’s neighborhood.</p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {connectedEdges.map((edge) => {
                      const otherId = edge.source === selectedNode.id ? edge.target : edge.source;
                      const other = nodeMap.get(otherId);
                      if (!other) return null;
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => setSelectedNodeId(other.id)}
                          className="w-full text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <div className="text-[11px] font-mono text-slate-400">
                            {edge.conflict ? 'Conflict with' : edge.relation.replace(/_/g, ' ')} · {NODE_LABELS[other.type]}
                          </div>
                          <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate mt-0.5">
                            {other.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
