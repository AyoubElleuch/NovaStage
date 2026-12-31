import type { CanvasNode, CanvasEdge } from "@/lib/canvas/types";
import type { AIWorkflowResult } from "@/lib/ai/types";
import { normalizeArchitectureTopology } from "@/lib/ai/architecture-topology";
import { placeAddition } from "./diagram-layout";
import { autoLayoutNodes } from "@/lib/canvas/auto-layout";
import { createCloudServiceNodeData } from "./cloud-services";
import { createAWSServiceNodeData } from "@/lib/canvas/aws-service-node";
import { architectureHandles } from "@/lib/canvas/architecture-routing";
import { assertWorkflowMode } from "../mcp/workflow";
import { assertSemanticGraph } from "../ai/semantic-graph";
import { assertCanvasGeometry } from "./geometry-validation";
import { getNodeDimensions } from "./coordinate-math";
import { isAIGenerationMode } from "@/lib/ai/types";

// Fold only a proven chain. Branches, groups and feedback loops keep their Dagre ranks.
function foldChain(nodes: CanvasNode[], edges: CanvasEdge[], x: number, y: number) {
  if (
    nodes.length < 7 ||
    edges.length !== nodes.length - 1 ||
    nodes.some((n) => n.node_type === "group")
  )
    return;
  const ordered = [...nodes].sort((a, b) => a.sort_order - b.sort_order);
  if (
    !ordered
      .slice(1)
      .every((node, i) =>
        edges.some((e) => e.source_node_id === ordered[i].id && e.target_node_id === node.id),
      )
  )
    return;
  const columns = Math.ceil(Math.sqrt(nodes.length * 1.5));
  const dx = Math.max(...nodes.map((n) => n.width)) + 160;
  const dy = Math.max(...nodes.map((n) => n.height)) + 140;
  ordered.forEach((node, i) => {
    const row = Math.floor(i / columns),
      col = i % columns;
    node.position_x = x + (row % 2 ? columns - 1 - col : col) * dx;
    node.position_y = y + row * dy;
  });
}

// Each obstacle forbids an interval of horizontal or vertical translations.
// Pick the shortest safe move, preserving all relative positions and containment.
function clearObstacles(nodes: CanvasNode[], existing: CanvasNode[]) {
  const horizontal: number[][] = [],
    vertical: number[][] = [];
  for (const other of existing) {
    const size = getNodeDimensions(other);
    for (const node of nodes) {
      if (node.parent_group_id) continue;
      const left = other.position_x - node.position_x - node.width - 72;
      const right = other.position_x + size.width - node.position_x + 72;
      const top = other.position_y - node.position_y - node.height - 72;
      const bottom = other.position_y + size.height - node.position_y + 72;
      if (top < 0 && bottom > 0) horizontal.push([left, right]);
      if (left < 0 && right > 0) vertical.push([top, bottom]);
    }
  }
  const firstGap = (intervals: number[][]) =>
    intervals
      .sort((a, b) => a[0] - b[0])
      .reduce((offset, [lo, hi]) => (lo < offset ? Math.max(offset, hi) : offset), 0);
  const dx = firstGap(horizontal),
    dy = firstGap(vertical);
  for (const node of nodes) {
    if (dx <= dy) node.position_x += dx;
    else node.position_y += dy;
  }
}

/** Build the complete graph in memory before one transactional database write. */
export function buildGeneratedGraph(
  input: AIWorkflowResult,
  existing: CanvasNode[],
  retained: CanvasNode[] = [],
  options?: { compactChains?: boolean },
) {
  if (!isAIGenerationMode(input.mode))
    throw new Error("Choose Workflow, AWS Architecture or Google Cloud Architecture.");
  assertWorkflowMode(input, input.mode);
  assertSemanticGraph(input);
  const workflow = normalizeArchitectureTopology(input);
  const ids = new Map<string, string>();
  const resolve = (id: string) => {
    if (!ids.has(id)) ids.set(id, id);
    return ids.get(id)!;
  };
  const nodes: CanvasNode[] = [];
  const base = (key: string, title: string, node_type: CanvasNode["node_type"]): CanvasNode => ({
    id: resolve(key),
    project_id: "",
    title,
    node_type,
    description: "",
    status: "draft",
    position_x: 0,
    position_y: 0,
    width: 320,
    height: 180,
    color: "default",
    sort_order: nodes.length,
    claimed_by: null,
    version: 1,
    checkpoints: [],
  });
  for (const milestone of [...workflow.milestones].sort((a, b) =>
    a.tempId!.localeCompare(b.tempId!),
  )) {
    nodes.push({
      ...base(milestone.tempId!, milestone.title, "milestone"),
      description: milestone.description || "",
      color: milestone.color || "default",
      sort_order: [
        "planning",
        "architecture",
        "implementation",
        "testing",
        "deployment",
        "operations",
      ].indexOf(milestone.phase || "implementation"),
      checkpoints: milestone.checkpoints.map((cp, sort_order) => ({
        id: `${milestone.tempId}_checkpoint_${sort_order}`,
        node_id: resolve(milestone.tempId!),
        project_id: "",
        title: cp.title,
        is_completed: false,
        sort_order,
      })),
    });
  }
  for (const group of [...(workflow.groups || [])].sort((a, b) =>
    a.tempId.localeCompare(b.tempId),
  )) {
    nodes.push({
      ...base(group.tempId, group.label, "group"),
      width: 400,
      height: 300,
      parent_group_id: group.parentGroupTempId ? resolve(group.parentGroupTempId) : null,
      group_metadata: {
        label: group.label,
        style: group.style,
        childNodeIds: group.childTempIds.map(resolve),
      },
    });
  }
  for (const service of [...(workflow.serviceNodes || [])].sort((a, b) =>
    a.tempId.localeCompare(b.tempId),
  )) {
    const cloud =
      workflow.mode === "gcp_architecture"
        ? createCloudServiceNodeData("gcp", service.serviceId)
        : null;
    if (cloud?.gcp_metadata) {
      cloud.gcp_metadata.region = service.region || cloud.gcp_metadata.region;
      cloud.gcp_metadata.config = { ...cloud.gcp_metadata.config, ...service.config };
    }
    nodes.push({
      ...base(service.tempId, service.name || service.serviceId, "aws_service"),
      ...(cloud ?? createAWSServiceNodeData(service.serviceId, service.region, service.config)),
      title: service.name || service.serviceId,
      description: service.description || "",
      parent_group_id: service.parentGroupTempId ? resolve(service.parentGroupTempId) : null,
    });
  }
  for (const node of nodes) {
    const saved = retained.find((saved) => saved.id === node.id);
    if (saved && node.node_type !== "group") {
      node.width = saved.width;
      node.height = saved.height;
    }
  }
  const seenEdges = new Set<string>();
  const edges: CanvasEdge[] = [];
  for (const edge of [
    ...workflow.edges.map((edge) => ({
      ...edge,
      edgeType: "dependency" as const,
      label: edge.label,
    })),
    ...(workflow.dataFlowEdges || []),
  ]) {
    const source_node_id = resolve(edge.fromId),
      target_node_id = resolve(edge.toId);
    const key = `${source_node_id}:${target_node_id}:${edge.edgeType}:${edge.label || ""}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push({
      id: `edge_${edges.length}`,
      project_id: "",
      source_node_id,
      target_node_id,
      source_handle: "right",
      target_handle: "left",
      edge_type: edge.edgeType,
      label: edge.label || null,
    });
  }
  const startX = retained.length
    ? Math.min(...retained.map((node) => node.position_x))
    : existing.length
      ? Math.max(...existing.map((node) => node.position_x + getNodeDimensions(node).width)) + 200
      : 100;
  const startY = retained.length ? Math.min(...retained.map((node) => node.position_y)) : 100;
  const arranged = autoLayoutNodes(nodes, edges, { startX, startY });
  const byId = new Map(arranged.map((node) => [node.id, node]));
  // Step numbering follows dependency ranks, never the provider's array order.
  [...arranged]
    .sort(
      (a, b) =>
        a.position_x - b.position_x || a.position_y - b.position_y || a.id.localeCompare(b.id),
    )
    .forEach((node, index) => {
      node.sort_order = index;
    });
  if (options?.compactChains) foldChain(arranged, edges, startX, startY);
  if (options?.compactChains && !retained.length) placeAddition(arranged, existing);
  if (retained.length) clearObstacles(arranged, existing);
  for (const edge of edges) {
    const handles = architectureHandles(
      byId.get(edge.source_node_id)!,
      byId.get(edge.target_node_id)!,
    );
    edge.source_handle = handles.source;
    edge.target_handle = handles.target;
  }
  assertCanvasGeometry(arranged, edges, existing);
  return { mode: input.mode, nodes: arranged, edges };
}
