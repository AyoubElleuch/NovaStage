import { describe, expect, it } from "vitest";
import { sampleArchitecture, sampleWorkflow } from "../mcp/test-fixtures";
import { arrangeDiagrams, diagramParts } from "./diagram-layout";
import { buildAIGraph } from "./ai-graph";

describe("built-in in-memory reconciliation", () => {
  it("packs disconnected diagrams as units, keeping nested groups and internal offsets intact", () => {
    const a = buildAIGraph(
      { ...sampleArchitecture(), intent: "create_pipeline" },
      [],
      "aws_architecture",
    );
    const b = buildAIGraph({ ...sampleWorkflow(), intent: "create_pipeline" }, [], "workflow");
    const nodes = [...a.nodes, ...b.nodes.map((n) => ({ ...n, position_x: n.position_x + 6000 }))];
    const edges = [...a.edges, ...b.edges];
    const parts = diagramParts(nodes, edges);
    expect(parts).toHaveLength(2);
    const result = arrangeDiagrams(parts);
    expect(Math.max(...result.map((n) => n.position_x))).toBeLessThan(6000);
    for (const part of parts) {
      const offsets = part.nodes.map((n) => {
        const moved = result.find((m) => m.id === n.id)!;
        return [moved.position_x - n.position_x, moved.position_y - n.position_y].join(",");
      });
      expect(new Set(offsets).size).toBe(1);
    }
    expect(arrangeDiagrams(diagramParts(result, edges))).toEqual(result);
  });
  it("wraps a long chain while preserving step order, edge names and a separate append area", () => {
    const milestones = Array.from({ length: 10 }, (_, i) => ({
      tempId: "m" + i,
      title: "Step " + i,
      checkpoints: [{ title: "Verify " + i }],
    }));
    const input = {
      intent: "create_pipeline" as const,
      summary: "Chain",
      milestones,
      edges: milestones
        .slice(1)
        .map((m, i) => ({ fromId: "m" + i, toId: m.tempId, label: "Gate " + i })),
    };
    const graph = buildAIGraph(input, [], "workflow");
    const second = buildAIGraph(input, graph.nodes, "workflow");
    expect(new Set(graph.nodes.map((n) => n.position_y)).size).toBeGreaterThan(1);
    expect(graph.edges.map((e) => e.label)).toEqual(input.edges.map((e) => e.label));
    expect(Math.min(...second.nodes.map((n) => n.position_y))).toBeGreaterThan(
      Math.max(...graph.nodes.map((n) => n.position_y + n.height)),
    );
    expect(graph.nodes.map((n) => n.sort_order)).toEqual(milestones.map((_, i) => i));
  });
  it("moves an expanding update clear of unrelated content without moving the obstacle", () => {
    const input = sampleWorkflow();
    const old = buildAIGraph({ ...input, intent: "create_pipeline" }, [], "workflow").nodes;
    const start = old.find((n) => n.title === input.milestones[0].title)!;
    const obstacle = { ...old.find((n) => n !== start)!, node_type: "annotation" as const };
    const before = structuredClone(obstacle);
    const changed = buildAIGraph(
      {
        ...input,
        intent: "update_pipeline",
        milestones: [{ ...input.milestones[0], id: start.id }, input.milestones[1]],
      },
      [start, obstacle],
      "workflow",
    );
    expect(changed.nodes.some((n) => n.id === start.id)).toBe(true);
    expect(obstacle).toEqual(before);
    expect(
      changed.nodes.every(
        (n) =>
          n.position_y >= obstacle.position_y + obstacle.height + 24 ||
          n.position_x >= obstacle.position_x + obstacle.width + 24,
      ),
    ).toBe(true);
  });
  it("preserves retained IDs, completed checkpoints, claims and the diagram anchor", () => {
    const created = buildAIGraph(
      { ...sampleWorkflow(), intent: "create_pipeline" },
      [],
      "workflow",
    );
    const existing = created.nodes;
    existing[0].position_x = 500;
    existing[0].position_y = 700;
    existing[0].checkpoints[0].is_completed = true;
    existing[0].claimed_by = "owner";
    const update = { ...sampleWorkflow(), intent: "update_pipeline" as const };
    update.milestones = update.milestones.map((m) => {
      const old = existing.find((n) => n.title === m.title)!;
      return {
        ...m,
        id: old.id,
        tempId: old.id,
        checkpoints: old.checkpoints.slice(1).map((cp) => ({ id: cp.id, title: cp.title })),
      };
    });
    update.edges = [{ fromId: update.milestones[0].tempId, toId: update.milestones[1].tempId }];
    const before = structuredClone(existing);
    const graph = buildAIGraph(update, existing, "workflow");
    expect(graph.nodes.map((n) => n.id).sort()).toEqual(existing.map((n) => n.id).sort());
    expect(graph.nodes.find((n) => n.id === existing[0].id)!.claimed_by).toBe("owner");
    expect(
      graph.nodes
        .flatMap((n) => n.checkpoints)
        .find((cp) => cp.id === existing[0].checkpoints[0].id)?.is_completed,
    ).toBe(true);
    expect(existing).toEqual(before);
  });
  it("places AWS below a wide workflow and rejects another mode's updates or deletions", () => {
    const tasks = buildAIGraph(
      { ...sampleWorkflow(), intent: "create_pipeline" },
      [],
      "workflow",
    ).nodes;
    const architecture = buildAIGraph(
      { ...sampleArchitecture(), intent: "create_pipeline" },
      tasks,
      "aws_architecture",
    );
    expect(Math.min(...architecture.nodes.map((n) => n.position_y))).toBeGreaterThan(
      Math.max(...tasks.map((n) => n.position_y + n.height)),
    );
    expect(() =>
      buildAIGraph(
        { ...sampleArchitecture(), intent: "update_pipeline", deletedMilestoneIds: [tasks[0].id] },
        tasks,
        "aws_architecture",
      ),
    ).toThrow();
    expect(() =>
      buildAIGraph(
        {
          ...sampleArchitecture(),
          intent: "update_pipeline",
          serviceNodes: [{ ...sampleArchitecture().serviceNodes[0], id: tasks[0].id }],
        },
        tasks,
        "aws_architecture",
      ),
    ).toThrow(/other-mode/);
    expect(() =>
      buildAIGraph(
        {
          ...sampleArchitecture(),
          intent: "update_pipeline",
          serviceNodes: [{ ...sampleArchitecture().serviceNodes[0], tempId: tasks[0].id }],
        },
        tasks,
        "aws_architecture",
      ),
    ).toThrow(/other-mode/);
  });
  it("does not collapse repeated checkpoint titles into one persisted ID", () => {
    const input = sampleWorkflow();
    input.milestones[0].checkpoints = Array.from({ length: 4 }, () => ({
      title: "Verify a separate deployment",
    }));
    const existing = buildAIGraph({ ...input, intent: "create_pipeline" }, [], "workflow").nodes;
    const update = { ...input, intent: "update_pipeline" as const, edges: [] };
    update.milestones = input.milestones.map((node) => ({
      ...node,
      id: existing.find((old) => old.title === node.title)!.id,
    }));
    const graph = buildAIGraph(update, existing, "workflow");
    const cps = graph.nodes.find((node) => node.title === input.milestones[0].title)!.checkpoints;
    expect(new Set(cps.map((cp) => cp.id)).size).toBe(4);
  });
});
