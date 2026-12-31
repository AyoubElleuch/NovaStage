import type { CanvasEdge, CanvasNode } from "./types";
import { getNodeDimensions } from "./coordinate-math";

function bounds(nodes: CanvasNode[]) {
  const x = Math.min(...nodes.map((n) => n.position_x)),
    y = Math.min(...nodes.map((n) => n.position_y));
  const width = Math.max(...nodes.map((n) => n.position_x + getNodeDimensions(n).width)) - x;
  const height = Math.max(...nodes.map((n) => n.position_y + getNodeDimensions(n).height)) - y;
  return { x, y, width, height };
}

// Connections and containment travel together, even across cloud providers.
export function diagramParts(nodes: CanvasNode[], edges: CanvasEdge[]) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const neighbors = new Map(nodes.map((n) => [n.id, new Set<string>()]));
  function join(a: string, b: string) {
    if (!byId.has(a) || !byId.has(b)) return;
    neighbors.get(a)!.add(b);
    neighbors.get(b)!.add(a);
  }
  for (const e of edges) join(e.source_node_id, e.target_node_id);
  for (const n of nodes) {
    if (n.parent_group_id) join(n.id, n.parent_group_id);
    for (const child of n.group_metadata?.childNodeIds || []) join(n.id, child);
  }
  const seen = new Set<string>(),
    parts = [];
  for (const n of [...nodes].sort(
    (a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id),
  )) {
    if (seen.has(n.id)) continue;
    const ids = new Set([n.id]);
    for (const id of ids) {
      seen.add(id);
      for (const neighbor of neighbors.get(id)!) ids.add(neighbor);
    }
    const members = Array.from(ids, (id) => byId.get(id)!);
    const title =
      members.find((m) => m.node_type === "group" && !m.parent_group_id)?.title || n.title;
    const kind = members.some((m) => m.node_type === "aws_service")
      ? "AWS"
      : members.some((m) => m.node_type === "gcp_service")
        ? "Google Cloud"
        : members.some((m) => m.node_type === "milestone")
          ? "Workflow"
          : "Canvas";
    parts.push({ nodes: members, title: kind + " · " + title, ...bounds(members) });
  }
  return parts;
}

type Box = ReturnType<typeof bounds>;
const gap = 220;
// Choose the open corner that gives the largest fit-to-screen zoom on a landscape canvas.
function place(box: Box, placed: Box[], origin: { x: number; y: number }) {
  const right = Math.max(origin.x, ...placed.map((p) => p.x + p.width));
  const bottom = Math.max(origin.y, ...placed.map((p) => p.y + p.height));
  const candidates = [
    origin,
    ...placed.flatMap((p) => [
      { x: p.x + p.width + gap, y: p.y },
      { x: p.x, y: p.y + p.height + gap },
    ]),
  ];
  let best = { x: right + gap, y: origin.y },
    score = Infinity;
  for (const { x, y } of candidates) {
    if (
      placed.some(
        (p) =>
          x < p.x + p.width + gap &&
          x + box.width + gap > p.x &&
          y < p.y + p.height + gap &&
          y + box.height + gap > p.y,
      )
    )
      continue;
    const w = Math.max(right, x + box.width) - origin.x,
      h = Math.max(bottom, y + box.height) - origin.y;
    const cost = Math.max(w / 2, h) + 0.02 * (w + h);
    if (cost < score) {
      best = { x, y };
      score = cost;
    }
  }
  return best;
}
export function placeAddition(nodes: CanvasNode[], existing: CanvasNode[]) {
  if (!existing.length || !nodes.length) return;
  const old = bounds(existing),
    box = bounds(nodes);
  const target = place(box, [old], old);
  for (const n of nodes) {
    n.position_x += target.x - box.x;
    n.position_y += target.y - box.y;
  }
}
export function arrangeDiagrams(parts: ReturnType<typeof diagramParts>) {
  const placed: Box[] = [];
  const origin = { x: Math.min(...parts.map((p) => p.x)), y: Math.min(...parts.map((p) => p.y)) };
  return parts.flatMap((part) => {
    const target = place(part, placed, origin);
    placed.push({ ...target, width: part.width, height: part.height });
    return part.nodes.map((n) => ({
      ...n,
      position_x: n.position_x + target.x - part.x,
      position_y: n.position_y + target.y - part.y,
    }));
  });
}
