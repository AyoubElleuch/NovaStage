import { emptyHistory, type History } from "./history";
import type { CanvasEdge, CanvasNode } from "./types";

export const LOCAL_PROJECT_ID = "local-browser-canvas";
export const LOCAL_PROJECT_SLUG = "local";
export const DEFAULT_LOCAL_CANVAS_NAME = "Untitled Canvas";
export const LOCAL_CANVAS_STORAGE_KEY = "novastage:local-canvas:v1";
export const LOCAL_CANVAS_CHANGED_EVENT = "novastage:local-canvas-changed";

export const LOCAL_GUEST_USER = {
  id: "local-guest",
  email: "",
  fullName: "You",
  avatarUrl: null as string | null,
} as const;

export interface LocalCanvasWorkspace {
  version: 1;
  name: string;
  updatedAt: number;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  history: History;
}

const MAX_BYTES = 4_000_000;

function resolveStorage(
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function emptyLocalCanvas(name = DEFAULT_LOCAL_CANVAS_NAME): LocalCanvasWorkspace {
  return {
    version: 1,
    name: sanitizeLocalCanvasName(name),
    updatedAt: 0,
    nodes: [],
    edges: [],
    history: emptyHistory(),
  };
}

export function sanitizeLocalCanvasName(name: unknown): string {
  if (typeof name !== "string") return DEFAULT_LOCAL_CANVAS_NAME;
  const trimmed = name.trim().slice(0, 80);
  return trimmed || DEFAULT_LOCAL_CANVAS_NAME;
}

function normalizeLocalNodes(nodes: CanvasNode[]): CanvasNode[] {
  const holder = {
    id: LOCAL_GUEST_USER.id,
    fullName: LOCAL_GUEST_USER.fullName,
    email: LOCAL_GUEST_USER.email,
    avatarUrl: LOCAL_GUEST_USER.avatarUrl,
  };

  return nodes.map((node, index) => ({
    ...node,
    project_id: LOCAL_PROJECT_ID,
    sort_order: typeof node.sort_order === "number" ? node.sort_order : index,
    version: typeof node.version === "number" ? node.version : 1,
    checkpoints: Array.isArray(node.checkpoints) ? node.checkpoints : [],
    claimed_by: LOCAL_GUEST_USER.id,
    claim_holder: holder,
    claim_expires_at: null,
  }));
}

function normalizeLocalEdges(edges: CanvasEdge[], nodeIds: Set<string>): CanvasEdge[] {
  return edges
    .filter(
      (edge) =>
        edge &&
        typeof edge.id === "string" &&
        nodeIds.has(edge.source_node_id) &&
        nodeIds.has(edge.target_node_id),
    )
    .map((edge) => ({
      ...edge,
      project_id: LOCAL_PROJECT_ID,
    }));
}

function normalizeHistory(history: unknown): History {
  if (!history || typeof history !== "object") return emptyHistory();
  const candidate = history as Partial<History>;
  if (!Array.isArray(candidate.entries)) return emptyHistory();
  const index = candidate.index;
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index > candidate.entries.length
  ) {
    return emptyHistory();
  }
  return {
    entries: candidate.entries,
    index,
  };
}

export function readLocalCanvas(
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): LocalCanvasWorkspace {
  const target = resolveStorage(storage);
  if (!target) return emptyLocalCanvas();

  try {
    const raw = target.getItem(LOCAL_CANVAS_STORAGE_KEY);
    if (!raw || raw.length > MAX_BYTES) return emptyLocalCanvas();
    const parsed = JSON.parse(raw) as Partial<LocalCanvasWorkspace>;
    if (!Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) {
      return emptyLocalCanvas();
    }

    const validNodes = parsed.nodes.filter((node): node is CanvasNode =>
      Boolean(
        node &&
        typeof node === "object" &&
        typeof node.id === "string" &&
        typeof node.title === "string",
      ),
    );
    const nodes = normalizeLocalNodes(validNodes);
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = normalizeLocalEdges(parsed.edges, nodeIds);

    return {
      version: 1,
      name: sanitizeLocalCanvasName(parsed.name),
      updatedAt:
        typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : 0,
      nodes,
      edges,
      history: normalizeHistory(parsed.history),
    };
  } catch {
    return emptyLocalCanvas();
  }
}

export function writeLocalCanvas(
  input: {
    name?: string;
    nodes: CanvasNode[];
    edges: CanvasEdge[];
    history?: History;
  },
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): boolean {
  const target = resolveStorage(storage);
  if (!target) return false;

  try {
    const nodes = normalizeLocalNodes(input.nodes);
    const nodeIds = new Set(nodes.map((node) => node.id));
    const edges = normalizeLocalEdges(input.edges, nodeIds);
    const payload: LocalCanvasWorkspace = {
      version: 1,
      name: sanitizeLocalCanvasName(input.name ?? readLocalCanvas(target).name),
      updatedAt: Date.now(),
      nodes,
      edges,
      history: normalizeHistory(input.history),
    };
    const json = JSON.stringify(payload);
    if (json.length > MAX_BYTES) return false;
    target.setItem(LOCAL_CANVAS_STORAGE_KEY, json);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent(LOCAL_CANVAS_CHANGED_EVENT, { detail: payload }));
    }
    return true;
  } catch {
    return false;
  }
}

export function renameLocalCanvas(
  nextName: string,
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): string {
  const current = readLocalCanvas(storage);
  const sanitized = sanitizeLocalCanvasName(nextName);
  writeLocalCanvas(
    {
      name: sanitized,
      nodes: current.nodes,
      edges: current.edges,
      history: current.history,
    },
    storage,
  );
  return sanitized;
}

export function clearLocalCanvas(
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(LOCAL_CANVAS_STORAGE_KEY);
    target.removeItem(`novastage:notebook:${LOCAL_PROJECT_ID}:entries`);
    target.removeItem(`novastage:canvas:${LOCAL_PROJECT_ID}:edges`);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(LOCAL_CANVAS_CHANGED_EVENT, { detail: emptyLocalCanvas() }),
      );
    }
  } catch {
    // Ignore storage removal errors
  }
}

export function hasLocalCanvasContent(
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null,
): boolean {
  const data = readLocalCanvas(storage);
  return data.nodes.length > 0 || data.edges.length > 0;
}

export function subscribeLocalCanvas(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key === LOCAL_CANVAS_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener(LOCAL_CANVAS_CHANGED_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(LOCAL_CANVAS_CHANGED_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}
