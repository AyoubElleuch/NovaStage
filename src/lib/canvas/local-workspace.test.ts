import { describe, expect, it } from "vitest";
import {
  clearLocalCanvas,
  DEFAULT_LOCAL_CANVAS_NAME,
  hasLocalCanvasContent,
  LOCAL_CANVAS_STORAGE_KEY,
  LOCAL_GUEST_USER,
  LOCAL_PROJECT_ID,
  readLocalCanvas,
  renameLocalCanvas,
  writeLocalCanvas,
} from "./local-workspace";
import { emptyHistory } from "./history";
import type { CanvasEdge, CanvasNode } from "./types";

function createFakeStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

const sampleNode = (id: string, title = "Milestone 1"): CanvasNode => ({
  id,
  project_id: "any-project",
  title,
  description: "Test description",
  status: "draft",
  position_x: 120,
  position_y: 240,
  width: 280,
  height: 170,
  color: "default",
  sort_order: 0,
  claimed_by: "someone-else",
  claim_expires_at: "2026-01-01T00:00:00.000Z",
  version: 1,
  checkpoints: [],
  node_type: "milestone",
});

describe("local-workspace browser storage", () => {
  it("returns an empty default workspace when storage is empty or corrupted", () => {
    const storage = createFakeStorage();
    const initial = readLocalCanvas(storage);
    expect(initial.name).toBe(DEFAULT_LOCAL_CANVAS_NAME);
    expect(initial.nodes).toEqual([]);
    expect(initial.edges).toEqual([]);
    expect(hasLocalCanvasContent(storage)).toBe(false);

    storage.setItem(LOCAL_CANVAS_STORAGE_KEY, "{not-valid-json");
    const corrupted = readLocalCanvas(storage);
    expect(corrupted.nodes).toEqual([]);
    expect(corrupted.name).toBe(DEFAULT_LOCAL_CANVAS_NAME);
  });

  it("writes and normalizes nodes, edges, and ownership for browser-only editing", () => {
    const storage = createFakeStorage();
    const n1 = sampleNode("node-1", "API Gateway");
    const n2 = sampleNode("node-2", "Postgres DB");
    const validEdge: CanvasEdge = {
      id: "edge-1",
      project_id: "old",
      source_node_id: "node-1",
      target_node_id: "node-2",
      source_handle: "right",
      target_handle: "left",
      edge_type: "dependency",
    };
    const danglingEdge: CanvasEdge = {
      id: "edge-orphan",
      project_id: "old",
      source_node_id: "node-1",
      target_node_id: "missing-node",
      source_handle: "right",
      target_handle: "left",
      edge_type: "dependency",
    };

    const ok = writeLocalCanvas(
      {
        name: "  Commerce Stack  ",
        nodes: [n1, n2],
        edges: [validEdge, danglingEdge],
        history: emptyHistory(),
      },
      storage,
    );

    expect(ok).toBe(true);
    expect(hasLocalCanvasContent(storage)).toBe(true);

    const saved = readLocalCanvas(storage);
    expect(saved.name).toBe("Commerce Stack");
    expect(saved.nodes).toHaveLength(2);
    expect(saved.nodes[0].project_id).toBe(LOCAL_PROJECT_ID);
    expect(saved.nodes[0].claimed_by).toBe(LOCAL_GUEST_USER.id);
    expect(saved.nodes[0].claim_expires_at).toBeNull();
    expect(saved.edges).toHaveLength(1);
    expect(saved.edges[0].id).toBe("edge-1");
    expect(saved.edges[0].project_id).toBe(LOCAL_PROJECT_ID);
  });

  it("renames and clears local canvas cleanly", () => {
    const storage = createFakeStorage();
    writeLocalCanvas(
      {
        name: "Initial",
        nodes: [sampleNode("node-1")],
        edges: [],
      },
      storage,
    );
    storage.setItem(
      `novastage:notebook:${LOCAL_PROJECT_ID}:entries`,
      '{"notes":[],"questions":[]}',
    );

    const renamed = renameLocalCanvas("Payments Design", storage);
    expect(renamed).toBe("Payments Design");
    expect(readLocalCanvas(storage).name).toBe("Payments Design");
    expect(readLocalCanvas(storage).nodes).toHaveLength(1);

    clearLocalCanvas(storage);
    expect(hasLocalCanvasContent(storage)).toBe(false);
    expect(storage.getItem(`novastage:notebook:${LOCAL_PROJECT_ID}:entries`)).toBeNull();
  });
});
