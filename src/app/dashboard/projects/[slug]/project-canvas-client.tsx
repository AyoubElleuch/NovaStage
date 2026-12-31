"use client";
import { arrangeDiagrams, diagramParts } from "@/lib/canvas/diagram-layout";
import {
  CLOUD_PROVIDER_LABELS,
  createCloudServiceNodeData,
  SERVICE_NODE_SIZE,
  isServiceNode,
} from "@/lib/canvas/cloud-services";
import type { CloudProvider } from "@/lib/canvas/types";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useReducer,
  useRef,
  useSyncExternalStore,
} from "react";
import { Loader2, Flag, Box, Sparkles, X, Scan, Trash2 } from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import {
  CanvasNode,
  CanvasEdge,
  CanvasClaimRequest,
  CanvasTool,
  CanvasViewport,
  CollaboratorPresence,
  HandlePosition,
  CanvasNetworkStatus,
  EdgeType,
} from "@/lib/canvas/types";
import {
  snapToGrid,
  getUserColor,
  getNodeHandlePosition,
  canConnectMilestones,
  detectCycle,
  findNearestHandle,
  getClosestHandleToPoint,
  exportToMermaid,
  getNodeDimensions,
} from "@/lib/canvas/coordinate-math";
import {
  readRecovery,
  writeRecovery,
  recoveryKey,
  canRecoverDraft,
  type CanvasRecovery,
} from "@/lib/canvas/recovery";
import {
  clearLocalCanvas,
  readLocalCanvas,
  renameLocalCanvas,
  writeLocalCanvas,
} from "@/lib/canvas/local-workspace";
import {
  alignNodePosition,
  fitCanvasNodes,
  getDragNodeIds,
  getOpenNodePosition,
  zoomAroundCenter,
  getCanvasNodeAtPoint,
} from "@/lib/canvas/workspace";
import { useCanvasVisualViewport } from "@/lib/canvas/use-visual-viewport";
import { AIGenerationOperation } from "@/lib/ai/types";
import { readAIGenerationResponse, toAIGenerationError } from "@/lib/ai/response";
import {
  applyOps,
  canRedo as historyCanRedo,
  canUndo as historyCanUndo,
  describeOpsDone,
  diffCanvas,
  emptyHistory,
  findCheckpoint,
  findEdge,
  invertOps,
  recordHistory,
  type CanvasOp,
  type CanvasState,
  type History,
} from "@/lib/canvas/history";
import {
  describeSave,
  friendlySaveError,
  INITIAL_SAVE_STATE,
  reduceSaveState,
} from "@/lib/canvas/save-status";
import CanvasAIReview from "@/components/canvas/canvas-ai-review";
import type { AIPreview } from "@/lib/ai/response";
import CanvasViewportContainer from "@/components/canvas/canvas-viewport";
import CanvasNodeComponent from "@/components/canvas/canvas-node";
import CanvasEdgeLayer from "@/components/canvas/canvas-edge-layer";
import CanvasDock from "@/components/canvas/canvas-dock";
import CanvasDrawer from "@/components/canvas/canvas-drawer";
import CanvasMobileNodeBar from "@/components/canvas/canvas-mobile-node-bar";
import CanvasHud from "@/components/canvas/canvas-hud";
import CanvasCursors from "@/components/canvas/canvas-cursors";
import CanvasClaimModal from "@/components/canvas/canvas-claim-modal";
import CanvasAIAssistant from "@/components/canvas/canvas-ai-assistant";
import CanvasAIAura from "@/components/canvas/canvas-ai-aura";
import CanvasMinimap from "@/components/canvas/canvas-minimap";
import CanvasNotebook from "@/components/canvas/canvas-notebook";
import CanvasReleasePulse from "@/components/canvas/canvas-release-pulse";
import CanvasServicePalette from "@/components/canvas/canvas-service-palette";
import CanvasNavigator from "@/components/canvas/canvas-navigator";
import CanvasShortcuts from "@/components/canvas/canvas-shortcuts";
import CanvasGuide from "@/components/canvas/canvas-guide";
import CanvasChangeBanner from "@/components/canvas/canvas-change-banner";
import { isGuideDismissed, setGuideDismissed, subscribeGuide } from "@/lib/canvas/guide";
import { useNotifications } from "@/components/notifications/notification-provider";
import { canvasSounds } from "@/lib/canvas/sound-effects";

interface ProjectCanvasClientProps {
  project: {
    id: string;
    slug: string;
    name: string;
    description?: string | null;
    invite_code?: string;
    created_by?: string | null;
  };
  initialNodes: CanvasNode[];
  initialEdges: CanvasEdge[];
  initialClaimRequests: CanvasClaimRequest[];
  currentUser: {
    id: string;
    email: string;
    fullName: string;
    avatarUrl?: string | null;
  };
  isOwner: boolean;
  localMode?: boolean;
  onOpenMobileSidebar?: () => void;
  initialAiRequestsRemaining?: number;
  maxAiRequests?: number;
  userPlan?: string;
}

type DragState = {
  nodeId: string;
  startPos: { x: number; y: number };
  pointerStartScreen: { x: number; y: number };
  lastPosition: { x: number; y: number };
  initialPositions?: Map<string, { x: number; y: number }>;
  lastPositions?: Map<string, { x: number; y: number }>;
};

type DraftEdgeState = {
  sourceNode: CanvasNode;
  sourceHandle: HandlePosition;
  currentPos: { x: number; y: number };
};

export default function ProjectCanvasClient({
  project,
  initialNodes,
  initialEdges,
  currentUser,
  isOwner,
  localMode = false,
  onOpenMobileSidebar,
  initialAiRequestsRemaining = 10,
  maxAiRequests = 10,
  userPlan = "free",
}: ProjectCanvasClientProps) {
  useCanvasVisualViewport();
  const { notify } = useNotifications();
  const supabase = useMemo(() => (localMode ? null : createClient()), [localMode]);
  const canvasChannelRef = useRef<RealtimeChannel | null>(null);
  const [canvasRootElement, setCanvasRootElement] = useState<HTMLDivElement | null>(null);
  const [isEvicted, setIsEvicted] = useState(false);
  const [localCanvasName, setLocalCanvasName] = useState(project.name);
  const [isLocalHydrated, setIsLocalHydrated] = useState(!localMode);
  const effectiveProjectName = localMode ? localCanvasName : project.name;
  const [isAIAssistantOpen, setIsAIAssistantOpen] = useState(false);
  const [aiRequestsRemaining, setAiRequestsRemaining] = useState(initialAiRequestsRemaining);
  const [isAIGenerating, setIsAIGenerating] = useState(false);
  const [aiGeneratingUser, setAiGeneratingUser] = useState<string | null>(null);
  const [isAuraExiting, setIsAuraExiting] = useState(false);
  const [isNotebookOpen, setIsNotebookOpen] = useState(false);
  const [isReleasePulseOpen, setIsReleasePulseOpen] = useState(false);

  const handleEviction = useCallback(() => {
    if (localMode) return;
    setIsEvicted(true);
    notify({
      tone: "error",
      title: "Access Revoked",
      message: "You have been removed from this project by the owner. Redirecting to workspace...",
    });
    if (canvasChannelRef.current && supabase) {
      try {
        supabase.removeChannel(canvasChannelRef.current);
      } catch {}
      canvasChannelRef.current = null;
    }
    // Hard redirect immediately to projects dashboard
    window.location.replace("/dashboard");
  }, [localMode, notify, supabase]);

  // Core Canvas State
  const [nodes, setNodes] = useState<CanvasNode[]>(initialNodes);
  const [edges, setEdges] = useState<CanvasEdge[]>(initialEdges);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [activeTool, setActiveTool] = useState<CanvasTool>("select");
  const [snapGrid, setSnapGrid] = useState(true);
  const [serviceProvider, setServiceProvider] = useState<CloudProvider>("aws");
  const [isServicePaletteOpen, setIsServicePaletteOpen] = useState(false);
  const [isNavigatorOpen, setIsNavigatorOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isGuideRequested, setIsGuideRequested] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => {
      setIsMobile(mq.matches);
      if (mq.matches) {
        setActiveTool("hand");
      }
    };
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Show the first-run guide until this person dismisses it (the server snapshot hides it to avoid hydration drift).
  const isGuideDismissedForUser = useSyncExternalStore(
    subscribeGuide,
    () => isGuideDismissed(currentUser.id),
    () => true,
  );
  const isGuideAutoVisible = !isGuideDismissedForUser;

  const hasNodes = nodes.length > 0;
  const closeGuide = useCallback(() => {
    setIsGuideRequested(false);
    setGuideDismissed(currentUser.id, true);
  }, [currentUser.id]);

  const toggleGuide = useCallback(() => {
    if (isGuideRequested || (isGuideAutoVisible && hasNodes)) {
      closeGuide();
      return;
    }
    setIsGuideRequested(true);
    setIsNavigatorOpen(false);
    setIsServicePaletteOpen(false);
  }, [closeGuide, hasNodes, isGuideAutoVisible, isGuideRequested]);

  // Sync edges into browser cache
  useEffect(() => {
    try {
      const cacheKey = `novastage:canvas:${project.id}:edges`;
      window.localStorage.setItem(cacheKey, JSON.stringify(edges));
    } catch {}
  }, [edges, project.id]);

  // Marquee Selection State
  const [selectionMarquee, setSelectionMarquee] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);
  const selectionMarqueeRef = useRef<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Network & Connection Quality State
  const [networkStatus, setNetworkStatus] = useState<CanvasNetworkStatus>("online");
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [followingUserId, setFollowingUserId] = useState<string | null>(null);
  const resyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveStateRef = useRef(INITIAL_SAVE_STATE);
  const followingUserIdRef = useRef<string | null>(null);
  useEffect(() => {
    followingUserIdRef.current = followingUserId;
  }, [followingUserId]);
  const lastOutboundCursorTimeRef = useRef<number>(0);
  const lastOutboundPosRef = useRef<{ x: number; y: number } | null>(null);

  // Viewport State
  const [viewport, setViewport] = useState<CanvasViewport>({
    x: 100,
    y: 100,
    zoom: 1.0,
  });

  // Dragging & Linking State
  const [draggingNode, setDraggingNode] = useState<DragState | null>(null);
  const draggingNodeRef = useRef<DragState | null>(null);

  const [draftEdge, setDraftEdge] = useState<DraftEdgeState | null>(null);
  const draftEdgeRef = useRef<DraftEdgeState | null>(null);
  const [snappedHandle, setSnappedHandle] = useState<{
    node: CanvasNode;
    handle: HandlePosition;
  } | null>(null);
  const [isCycleDetected, setIsCycleDetected] = useState(false);

  // Multiplayer Presence & Claims State
  const [collaborators, setCollaborators] = useState<CollaboratorPresence[]>([]);
  const collaboratorsRef = useRef<CollaboratorPresence[]>([]);
  const [incomingClaimModal, setIncomingClaimModal] = useState<CanvasClaimRequest | null>(null);

  // Undo / redo history stores the user's own changes (deltas), so reverting never overwrites collaborators.
  const historyRef = useRef<History>(emptyHistory());
  const nodesRef = useRef<CanvasNode[]>(initialNodes);
  const edgesRef = useRef<CanvasEdge[]>(initialEdges);
  const historyQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [aiPreview, setAiPreview] = useState<AIPreview | null>(null);
  const [aiChange, setAiChange] = useState<{ text: string; index: number; label: string } | null>(
    null,
  );
  const [saveState, dispatchSave] = useReducer(reduceSaveState, INITIAL_SAVE_STATE);

  useEffect(() => {
    nodesRef.current = nodes;
    edgesRef.current = edges;
  }, [nodes, edges]);

  useEffect(() => {
    saveStateRef.current = saveState;
  }, [saveState]);

  const storageKey = recoveryKey(project.id, currentUser.id);
  const confirmedCanvasRef = useRef<CanvasState>({ nodes: initialNodes, edges: initialEdges });
  const [recoveryDraft, setRecoveryDraft] = useState<CanvasRecovery | null>(null);
  const [recoveryPersistent, setRecoveryPersistent] = useState(true);
  const [isRecovering, setIsRecovering] = useState(false);
  const preserveDraft = useCallback(() => {
    if (localMode) return;
    const draft = {
      savedAt: Date.now(),
      base: confirmedCanvasRef.current,
      canvas: { nodes: nodesRef.current, edges: edgesRef.current },
      history: historyRef.current,
    };
    if (!diffCanvas(draft.base, draft.canvas).length) return;
    setRecoveryDraft(draft);
    try {
      setRecoveryPersistent(writeRecovery(localStorage, storageKey + ":draft", draft));
    } catch {
      setRecoveryPersistent(false);
    }
  }, [localMode, storageKey]);

  useEffect(() => {
    if (!localMode) return;
    const timer = setTimeout(() => {
      const saved = readLocalCanvas();
      nodesRef.current = saved.nodes;
      edgesRef.current = saved.edges;
      historyRef.current = saved.history;
      setLocalCanvasName(saved.name);
      setNodes(saved.nodes);
      setEdges(saved.edges);
      setCanUndo(historyCanUndo(saved.history));
      setCanRedo(historyCanRedo(saved.history));
      setHistoryIndex(saved.history.index);
      setIsLocalHydrated(true);
    }, 0);
    return () => clearTimeout(timer);
  }, [localMode]);

  useEffect(() => {
    if (!localMode || !isLocalHydrated) return;
    writeLocalCanvas({
      name: localCanvasName,
      nodes,
      edges,
      history: historyRef.current,
    });
  }, [localMode, isLocalHydrated, localCanvasName, nodes, edges, historyIndex]);

  useEffect(() => {
    if (!localMode) return;
    const flushLocal = () => {
      if (!isLocalHydrated) return;
      writeLocalCanvas({
        name: localCanvasName,
        nodes: nodesRef.current,
        edges: edgesRef.current,
        history: historyRef.current,
      });
    };
    window.addEventListener("pagehide", flushLocal);
    return () => window.removeEventListener("pagehide", flushLocal);
  }, [localMode, isLocalHydrated, localCanvasName]);

  useEffect(() => {
    if (localMode) return;
    const timer = setTimeout(() => {
      try {
        const saved = readRecovery(localStorage, storageKey);
        const draft = readRecovery(localStorage, storageKey + ":draft");
        const current = confirmedCanvasRef.current;
        if (saved && !diffCanvas(saved.canvas, current).length) {
          historyRef.current = saved.history;
          setCanUndo(historyCanUndo(saved.history));
          setCanRedo(historyCanRedo(saved.history));
          setHistoryIndex(saved.history.index);
        } else if (saved && diffCanvas(saved.base, saved.canvas).length) setRecoveryDraft(saved);
        if (draft) setRecoveryDraft(draft);
      } catch {
        /* Storage can be disabled by the browser. */
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [localMode, storageKey]);

  useEffect(() => {
    if (localMode) return;
    const timer = setTimeout(() => {
      const canvas = { nodes: nodesRef.current, edges: edgesRef.current };
      if (!saveState.pending && !saveState.diverged) confirmedCanvasRef.current = canvas;
      try {
        writeRecovery(localStorage, storageKey, {
          savedAt: Date.now(),
          base: confirmedCanvasRef.current,
          canvas,
          history: historyRef.current,
        });
      } catch {}
    }, 100);
    return () => clearTimeout(timer);
  }, [localMode, nodes, edges, saveState, storageKey, historyIndex]);

  useEffect(() => {
    if (localMode) return;
    const flush = () => {
      try {
        writeRecovery(localStorage, storageKey, {
          savedAt: Date.now(),
          base: confirmedCanvasRef.current,
          canvas: { nodes: nodesRef.current, edges: edgesRef.current },
          history: historyRef.current,
        });
      } catch {}
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [localMode, storageKey]);

  const syncHistoryFlags = useCallback(() => {
    setCanUndo(historyCanUndo(historyRef.current));
    setCanRedo(historyCanRedo(historyRef.current));
    setHistoryIndex(historyRef.current.index);
  }, []);

  // Records the change from the latest known canvas to the given one and returns what changed.
  const pushHistorySnapshot = useCallback(
    (newNodes: CanvasNode[], newEdges: CanvasEdge[]): CanvasOp[] => {
      const ops = diffCanvas(
        { nodes: nodesRef.current, edges: edgesRef.current },
        { nodes: newNodes, edges: newEdges },
      );
      nodesRef.current = newNodes;
      edgesRef.current = newEdges;
      if (!ops.length) return ops;
      historyRef.current = recordHistory(historyRef.current, ops);
      syncHistoryFlags();
      return ops;
    },
    [syncHistoryFlags],
  );

  const trackSave = useCallback(
    async <T,>(operation: () => Promise<T>): Promise<T> => {
      dispatchSave({ type: "started" });
      try {
        const result = await operation();
        dispatchSave({ type: "succeeded" });
        return result;
      } catch (error) {
        preserveDraft();
        dispatchSave({ type: "failed", message: friendlySaveError(error) });
        throw error;
      }
    },
    [preserveDraft],
  );

  // Warn before leaving while a save is in flight or the canvas is known to be out of sync.
  useEffect(() => {
    if (localMode) return;
    if (!saveState.pending && !saveState.diverged && (!recoveryDraft || recoveryPersistent)) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [localMode, saveState.pending, saveState.diverged, recoveryDraft, recoveryPersistent]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) || null;

  const getCanvasArea = useCallback(() => {
    const element =
      canvasRootElement?.querySelector<HTMLElement>("[data-canvas-viewport]") || canvasRootElement;
    return {
      width: element?.clientWidth || window.innerWidth,
      height: element?.clientHeight || window.innerHeight,
      rightInset: (selectedNodeId || isReleasePulseOpen) && !isMobile ? 420 : 0,
      bottomInset: selectedNodeId && isMobile ? 280 : 0,
    };
  }, [canvasRootElement, selectedNodeId, isMobile, isReleasePulseOpen]);

  const handleFitView = useCallback(
    (selectionOnly = false) => {
      const targets = selectionOnly
        ? nodes.filter((node) => selectedNodeIds.has(node.id) || selectedNodeId === node.id)
        : nodes;
      if (selectionOnly && !targets.length) return;
      setFollowingUserId(null);
      setViewport(fitCanvasNodes(targets, getCanvasArea()));
    },
    [nodes, selectedNodeIds, selectedNodeId, getCanvasArea],
  );

  const handleZoom = useCallback(
    (zoom: number) => {
      setFollowingUserId(null);
      setViewport((previous) => zoomAroundCenter(previous, zoom, getCanvasArea()));
    },
    [getCanvasArea],
  );

  // Open existing diagrams at a usable scale once the canvas is measured.
  const hasInitiallyFitted = useRef(false);
  useEffect(() => {
    const targetNodes = localMode ? nodes : initialNodes;
    if (!canvasRootElement || !isLocalHydrated || hasInitiallyFitted.current || !targetNodes.length)
      return;
    hasInitiallyFitted.current = true;
    // Leave room for the first-run guide so it never opens over the diagram.
    const leftInset =
      !isGuideDismissed(currentUser.id) && canvasRootElement.clientWidth >= 900 ? 340 : 0;
    setViewport(
      fitCanvasNodes(targetNodes, {
        width: canvasRootElement.clientWidth,
        height: canvasRootElement.clientHeight,
        leftInset,
      }),
    );
  }, [canvasRootElement, initialNodes, isLocalHydrated, localMode, nodes, currentUser.id]);

  // ---------------------------------------------------------------------------
  // Canvas CRUD & Concurrency Methods
  // ---------------------------------------------------------------------------

  // Broadcast Helper to notify peers immediately over Realtime channel
  const broadcastEvent = useCallback((event: string, payload: unknown) => {
    try {
      canvasChannelRef.current?.send({
        type: "broadcast",
        event,
        payload,
      });
    } catch (e) {
      console.warn("Failed to broadcast canvas event:", e);
    }
  }, []);

  // Secure fetch helper that immediately triggers eviction if user lost access
  const secureFetch = useCallback(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fetch(input, init);
      let revoked = res.status === 401;
      if (res.status === 403) {
        // Only the project membership check means "removed"; other 403s are ordinary permission answers.
        const body = await res
          .clone()
          .json()
          .catch(() => null);
        revoked = body?.error === "Forbidden" || body?.error === "Unauthorized";
      }
      if (revoked) {
        handleEviction();
        throw new Error("Access Revoked");
      }
      return res;
    },
    [handleEviction],
  );

  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const versionsRef = useRef(new Map(initialNodes.map((node) => [node.id, node.version])));

  // Sends one canvas mutation and throws unless the server confirms it was stored.
  const saveRequest = useCallback(
    async (
      path: "canvas" | "canvas/checkpoints" | "canvas/claim",
      body: Record<string, unknown>,
    ) => {
      const execute = async () => {
        const payload = { ...body };
        if (body.action === "update_node")
          payload.expected_version = versionsRef.current.get(String(body.node_id));
        if (body.action === "apply_layout")
          payload.nodes = (body.nodes as CanvasNode[]).map((node) => ({
            ...node,
            version: versionsRef.current.get(node.id) ?? node.version,
          }));
        const response = await secureFetch(`/api/dashboard/projects/${project.slug}/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        let data: { success?: boolean; error?: string; [key: string]: unknown } | null = null;
        try {
          data = await response.json();
        } catch {}
        if (!response.ok || !data?.success)
          throw new Error(data?.error || "Unable to save canvas changes. Please try again.");
        const versions = (data.versions ||
          (typeof data.version === "number"
            ? { [String(body.node_id)]: data.version }
            : {})) as Record<string, number>;
        for (const [id, version] of Object.entries(versions)) versionsRef.current.set(id, version);
        if (data.node) {
          const node = data.node as CanvasNode;
          versionsRef.current.set(node.id, node.version);
        }
        setNodes((current) =>
          current.map((node) =>
            versions[node.id] ? { ...node, version: versions[node.id] } : node,
          ),
        );
        return data;
      };
      const queued = saveQueueRef.current.then(execute);
      saveQueueRef.current = queued.catch(() => {});
      return queued;
    },
    [project.slug, secureFetch],
  );

  // Resync full canvas state on reconnection or after a failed save.
  const resyncCanvasState = useCallback(
    async (options: { quiet?: boolean } = {}) => {
      try {
        const pending = saveQueueRef.current;
        await pending;
        if (pending !== saveQueueRef.current) return false;
        if (saveStateRef.current.diverged) preserveDraft();
        const res = await secureFetch(`/api/dashboard/projects/${project.slug}/canvas`, {
          cache: "no-store",
        });
        if (res.ok) {
          const hadUnsavedEdits = saveStateRef.current.diverged;
          const data = await res.json();
          if (pending !== saveQueueRef.current) return false;
          if (data.nodes) {
            versionsRef.current = new Map(
              (data.nodes as CanvasNode[]).map((node) => [node.id, node.version]),
            );
            nodesRef.current = data.nodes;
            setNodes(data.nodes);
          }
          if (data.edges) {
            edgesRef.current = data.edges;
            setEdges(data.edges);
          }
          confirmedCanvasRef.current = { nodes: data.nodes, edges: data.edges };
          dispatchSave({ type: "synced" });
          if (!options.quiet) {
            notify(
              hadUnsavedEdits
                ? {
                    tone: "error",
                    title: "Draft preserved",
                    message:
                      "Your unsaved edits are kept on this device. Review or download the draft before restoring it.",
                  }
                : { title: "Canvas Synced", message: "Refreshed latest roadmap changes" },
            );
          }
          return true;
        }
      } catch (e) {
        console.warn("Failed to resync canvas state:", e);
      }
      return false;
    },
    [notify, preserveDraft, project.slug, secureFetch],
  );

  // A failed save leaves the screen showing the saved version; say what happened and how to recover.
  const reportSaveFailure = useCallback(
    async (title: string, error: unknown) => {
      console.error(title, error);
      const synced = await resyncCanvasState({ quiet: true });
      // Collaborators may have received the change that was just rejected; have them reload the saved version.
      if (synced) broadcastEvent("canvas:resync", { userId: currentUser.id });
      const reason = friendlySaveError(error);
      notify({
        tone: "error",
        title,
        message: synced
          ? `${reason} The canvas now shows the saved version.`
          : `${reason} Reconnect to refresh the canvas.`,
      });
    },
    [broadcastEvent, currentUser.id, notify, resyncCanvasState],
  );

  // Add Milestone Box (Optimistic Instant Pop)
  const handleAddNode = useCallback(
    (customPos?: { x: number; y: number }) => {
      if (isAIGenerating) return;
      const position =
        customPos ||
        getOpenNodePosition(nodes, viewport, {
          ...getCanvasArea(),
          rightInset: isMobile ? 0 : 420,
        });
      const posX = position.x;
      const posY = position.y;
      const finalX = snapGrid ? snapToGrid(posX) : posX;
      const finalY = snapGrid ? snapToGrid(posY) : posY;

      const stepNum =
        nodes.filter((node) => !node.node_type || node.node_type === "milestone").length + 1;
      const defaultTitle = `Milestone Step ${stepNum}`;
      const clientNodeId = crypto.randomUUID();

      const myHolder = {
        id: currentUser.id,
        fullName: currentUser.fullName,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
      };

      const optimisticNode: CanvasNode = {
        id: clientNodeId,
        project_id: project.id,
        title: defaultTitle,
        description: "",
        status: "draft",
        position_x: finalX,
        position_y: finalY,
        width: 280,
        height: 170,
        color: "default",
        sort_order: nodes.length,
        claimed_by: currentUser.id,
        claim_holder: myHolder,
        version: 1,
        checkpoints: [],
        node_type: "milestone",
      };

      // 0ms instant local insertion
      setNodes((prev) => [...prev, optimisticNode]);
      setSelectedNodeId(clientNodeId);
      setIsMobileDrawerOpen(isMobile);
      setIsAIAssistantOpen(false);
      setIsNotebookOpen(false);
      setIsReleasePulseOpen(false);
      setIsServicePaletteOpen(false);
      setIsNavigatorOpen(false);
      setSelectedNodeIds(new Set([clientNodeId]));
      pushHistorySnapshot([...nodes, optimisticNode], edges);
      canvasSounds.addNode();
      broadcastEvent("node:created", { node: optimisticNode });
      notify({ title: "Milestone Created", message: `Added "${defaultTitle}" to canvas` });

      // Background persistence
      if (!localMode) {
        void trackSave(() =>
          saveRequest("canvas", {
            action: "create_node",
            id: clientNodeId,
            title: defaultTitle,
            position_x: finalX,
            position_y: finalY,
            checkpoints: [],
          }),
        ).catch((e) => reportSaveFailure("Milestone Not Saved", e));
      }
    },
    [
      broadcastEvent,
      currentUser.avatarUrl,
      currentUser.email,
      currentUser.fullName,
      currentUser.id,
      edges,
      isAIGenerating,
      localMode,
      nodes,
      notify,
      project.id,
      saveRequest,
      trackSave,
      reportSaveFailure,
      pushHistorySnapshot,
      snapGrid,
      getCanvasArea,
      viewport,
      isMobile,
    ],
  );

  // Add AWS Service Node (Optimistic Instant Pop)
  const handleAddCloudService = useCallback(
    (provider: CloudProvider, serviceId: string, customPos?: { x: number; y: number }) => {
      if (isAIGenerating) return;
      const position =
        customPos ||
        getOpenNodePosition(
          nodes,
          viewport,
          { ...getCanvasArea(), rightInset: isMobile ? 0 : 420 },
          SERVICE_NODE_SIZE,
        );
      const posX = position.x;
      const posY = position.y;
      const finalX = snapGrid ? snapToGrid(posX) : posX;
      const finalY = snapGrid ? snapToGrid(posY) : posY;

      const serviceData = createCloudServiceNodeData(provider, serviceId);
      const serviceName = serviceData.title;
      const clientNodeId = crypto.randomUUID();

      const myHolder = {
        id: currentUser.id,
        fullName: currentUser.fullName,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
      };

      const optimisticNode: CanvasNode = {
        id: clientNodeId,
        project_id: project.id,
        title: serviceName,
        description: "",
        status: "draft",
        position_x: finalX,
        position_y: finalY,
        width: serviceData.width,
        height: serviceData.height,
        color: "default",
        sort_order: nodes.length,
        claimed_by: currentUser.id,
        claim_holder: myHolder,
        version: 1,
        checkpoints: [],
        node_type: serviceData.node_type,
        aws_metadata: serviceData.aws_metadata,
        gcp_metadata: serviceData.gcp_metadata,
      };

      // 0ms instant local insertion & close palette
      setIsServicePaletteOpen(false);
      setNodes((prev) => [...prev, optimisticNode]);
      setSelectedNodeId(clientNodeId);
      setIsMobileDrawerOpen(isMobile);
      setIsAIAssistantOpen(false);
      setIsNotebookOpen(false);
      setIsReleasePulseOpen(false);
      setIsServicePaletteOpen(false);
      setIsNavigatorOpen(false);
      setSelectedNodeIds(new Set([clientNodeId]));
      pushHistorySnapshot([...nodes, optimisticNode], edges);
      canvasSounds.addNode();
      broadcastEvent("node:created", { node: optimisticNode });
      notify({
        title: `${CLOUD_PROVIDER_LABELS[provider]} Service Added`,
        message: `Added "${serviceName}" to canvas`,
      });

      // Background persistence
      if (!localMode) {
        void trackSave(() =>
          saveRequest("canvas", {
            action: "create_node",
            id: clientNodeId,
            title: serviceName,
            node_type: serviceData.node_type,
            width: serviceData.width,
            height: serviceData.height,
            position_x: finalX,
            position_y: finalY,
            aws_metadata: serviceData.aws_metadata,
            gcp_metadata: serviceData.gcp_metadata,
            checkpoints: [],
          }),
        ).catch((e) =>
          reportSaveFailure(`${CLOUD_PROVIDER_LABELS[provider]} Service Not Saved`, e),
        );
      }
    },
    [
      broadcastEvent,
      currentUser.avatarUrl,
      currentUser.email,
      currentUser.fullName,
      currentUser.id,
      edges,
      isAIGenerating,
      localMode,
      nodes,
      notify,
      project.id,
      saveRequest,
      trackSave,
      reportSaveFailure,
      pushHistorySnapshot,
      snapGrid,
      getCanvasArea,
      viewport,
      isMobile,
    ],
  );

  // Add Group Container (Optimistic Instant Pop)
  const handleAddGroup = useCallback(
    (customPos?: { x: number; y: number }) => {
      if (isAIGenerating) return;
      const area = { ...getCanvasArea(), rightInset: isMobile ? 0 : 420 };
      const position =
        customPos || getOpenNodePosition(nodes, viewport, area, { width: 440, height: 320 });
      const posX = position.x;
      const posY = position.y;
      const finalX = snapGrid ? snapToGrid(posX) : posX;
      const finalY = snapGrid ? snapToGrid(posY) : posY;

      const defaultTitle = "New Group";
      const clientNodeId = crypto.randomUUID();

      const myHolder = {
        id: currentUser.id,
        fullName: currentUser.fullName,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
      };

      const optimisticNode: CanvasNode = {
        id: clientNodeId,
        project_id: project.id,
        title: defaultTitle,
        description: "",
        status: "draft",
        position_x: finalX,
        position_y: finalY,
        width: 440,
        height: 320,
        color: "default",
        sort_order: nodes.length,
        claimed_by: currentUser.id,
        claim_holder: myHolder,
        version: 1,
        checkpoints: [],
        node_type: "group",
        group_metadata: {
          label: defaultTitle,
          style: "custom",
          childNodeIds: [],
        },
      };

      // 0ms instant local insertion
      setNodes((prev) => [...prev, optimisticNode]);
      setSelectedNodeId(clientNodeId);
      setIsMobileDrawerOpen(isMobile);
      setIsAIAssistantOpen(false);
      setIsNotebookOpen(false);
      setIsReleasePulseOpen(false);
      setIsServicePaletteOpen(false);
      setIsNavigatorOpen(false);
      setSelectedNodeIds(new Set([clientNodeId]));
      pushHistorySnapshot([...nodes, optimisticNode], edges);
      canvasSounds.addNode();
      broadcastEvent("node:created", { node: optimisticNode });
      notify({ title: "Group Created", message: `Added "${defaultTitle}" to canvas` });

      // Background persistence
      if (!localMode) {
        void trackSave(() =>
          saveRequest("canvas", {
            action: "create_node",
            id: clientNodeId,
            title: defaultTitle,
            node_type: "group",
            width: 440,
            height: 320,
            position_x: finalX,
            position_y: finalY,
            group_metadata: {
              label: defaultTitle,
              style: "vpc",
              childNodeIds: [],
            },
            checkpoints: [],
          }),
        ).catch((e) => reportSaveFailure("Group Not Saved", e));
      }
    },
    [
      broadcastEvent,
      currentUser.avatarUrl,
      currentUser.email,
      currentUser.fullName,
      currentUser.id,
      edges,
      isAIGenerating,
      localMode,
      nodes,
      notify,
      project.id,
      saveRequest,
      trackSave,
      reportSaveFailure,
      pushHistorySnapshot,
      snapGrid,
      getCanvasArea,
      viewport,
      isMobile,
    ],
  );

  // Update Milestone Content
  const handleUpdateNode = useCallback(
    async (nodeId: string, updates: Partial<CanvasNode>) => {
      const nextNodes = nodesRef.current.map((n) => (n.id === nodeId ? { ...n, ...updates } : n));
      pushHistorySnapshot(nextNodes, edgesRef.current);
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, ...updates } : n)));
      if (localMode) return;

      // Instant broadcast to collaborators
      broadcastEvent("node:updated", { nodeId, updates });

      try {
        await trackSave(() =>
          saveRequest("canvas", { action: "update_node", node_id: nodeId, updates }),
        );
      } catch (e) {
        await reportSaveFailure("Changes Not Saved", e);
        throw e;
      }
    },
    [broadcastEvent, localMode, pushHistorySnapshot, saveRequest, trackSave, reportSaveFailure],
  );

  // Delete Milestone Box
  const handleDeleteNode = useCallback(
    async (nodeId: string) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!localMode && target && target.claimed_by !== currentUser.id && !isOwner) {
        notify({
          tone: "error",
          title: "Action Denied",
          message: "You must claim this milestone box to delete it",
        });
        return;
      }

      const nextNodes = nodes.filter((n) => n.id !== nodeId);
      const nextEdges = edges.filter(
        (e) => e.source_node_id !== nodeId && e.target_node_id !== nodeId,
      );

      setNodes(nextNodes);
      setEdges(nextEdges);
      setSelectedNodeId((current) => (current === nodeId ? null : current));
      setSelectedNodeIds((current) => {
        const copy = new Set(current);
        copy.delete(nodeId);
        return copy;
      });

      pushHistorySnapshot(nextNodes, nextEdges);
      canvasSounds.deleteNode();
      if (localMode) {
        notify({ title: "Node Deleted", message: "You can undo this with Ctrl or ⌘ Z." });
        return;
      }
      broadcastEvent("node:deleted", { nodeId });

      try {
        await trackSave(() => saveRequest("canvas", { action: "delete_node", node_id: nodeId }));
        notify({ title: "Node Deleted", message: "You can undo this with Ctrl or ⌘ Z." });
      } catch (e) {
        await reportSaveFailure("Delete Not Saved", e);
      }
    },
    [
      broadcastEvent,
      currentUser.id,
      edges,
      isOwner,
      localMode,
      nodes,
      notify,
      pushHistorySnapshot,
      saveRequest,
      trackSave,
      reportSaveFailure,
    ],
  );

  // Delete All Selected Nodes (Atomic Batch Delete)
  const handleDeleteSelectedNodes = useCallback(async () => {
    const idsToDelete = new Set(selectedNodeIds);
    if (selectedNodeId) idsToDelete.add(selectedNodeId);
    if (idsToDelete.size === 0) return;

    // Filter nodes permitted to be deleted
    const deletableNodeIds = new Set<string>();
    for (const id of idsToDelete) {
      const target = nodes.find((n) => n.id === id);
      if (target && (localMode || target.claimed_by === currentUser.id || isOwner)) {
        deletableNodeIds.add(id);
      }
    }

    if (deletableNodeIds.size === 0) {
      notify({
        tone: "error",
        title: "Action Denied",
        message: "You must claim the selected nodes or be the project owner to delete them",
      });
      return;
    }

    // Atomic local state update
    const nextNodes = nodes.filter((n) => !deletableNodeIds.has(n.id));
    const nextEdges = edges.filter(
      (e) => !deletableNodeIds.has(e.source_node_id) && !deletableNodeIds.has(e.target_node_id),
    );

    setNodes(nextNodes);
    setEdges(nextEdges);
    setSelectedNodeId(null);
    setSelectedNodeIds(new Set());

    pushHistorySnapshot(nextNodes, nextEdges);
    canvasSounds.deleteNode();

    notify({
      title: "Deleted",
      message: `Deleted ${deletableNodeIds.size} ${deletableNodeIds.size === 1 ? "item" : "items"} from canvas`,
    });

    if (localMode) return;

    // Broadcast deletions to collaborators
    for (const nodeId of deletableNodeIds) {
      broadcastEvent("node:deleted", { nodeId });
    }

    // Delete in database in parallel
    try {
      await trackSave(async () => {
        const saves = await Promise.allSettled(
          Array.from(deletableNodeIds).map((nodeId) =>
            saveRequest("canvas", { action: "delete_node", node_id: nodeId }),
          ),
        );
        if (saves.some((result) => result.status === "rejected"))
          throw new Error("Some selected items could not be deleted.");
      });
    } catch (e) {
      await reportSaveFailure("Delete Not Fully Saved", e);
    }
  }, [
    broadcastEvent,
    currentUser.id,
    edges,
    isOwner,
    localMode,
    nodes,
    notify,
    pushHistorySnapshot,
    saveRequest,
    trackSave,
    reportSaveFailure,
    selectedNodeId,
    selectedNodeIds,
  ]);

  // Toggle Checkpoint Checkbox
  const handleToggleCheckpoint = useCallback(
    async (checkpointId: string, nodeId: string, nextCompleted: boolean) => {
      const toggle = (list: CanvasNode[]) =>
        list.map((n) => {
          if (n.id !== nodeId) return n;
          const updatedCps = n.checkpoints.map((cp) =>
            cp.id === checkpointId ? { ...cp, is_completed: nextCompleted } : cp,
          );
          const allDone = updatedCps.every((c) => c.is_completed);
          const anyDone = updatedCps.some((c) => c.is_completed);
          const nextStatus = allDone ? "completed" : anyDone ? "in_progress" : "draft";
          return { ...n, checkpoints: updatedCps, status: nextStatus as CanvasNode["status"] };
        });
      pushHistorySnapshot(toggle(nodesRef.current), edgesRef.current);
      setNodes(toggle);

      if (nextCompleted) {
        canvasSounds.completeTask();
      }
      if (localMode) return;

      // Fast broadcast to all peers
      broadcastEvent("checkpoint:toggled", {
        nodeId,
        checkpointId,
        isCompleted: nextCompleted,
      });

      try {
        await trackSave(() =>
          saveRequest("canvas/checkpoints", {
            action: "toggle",
            node_id: nodeId,
            checkpoint_id: checkpointId,
            is_completed: nextCompleted,
          }),
        );
      } catch (e) {
        await reportSaveFailure("Checkpoint Not Saved", e);
      }
    },
    [broadcastEvent, localMode, pushHistorySnapshot, saveRequest, trackSave, reportSaveFailure],
  );

  // Add Checkpoint (waits for the server so the checkpoint has its real ID, or generates locally in browser mode)
  const handleAddCheckpoint = useCallback(
    async (nodeId: string, title: string) => {
      if (localMode) {
        const targetNode = nodesRef.current.find((n) => n.id === nodeId);
        const checkpoint: CanvasNode["checkpoints"][number] = {
          id: crypto.randomUUID(),
          node_id: nodeId,
          project_id: project.id,
          title,
          is_completed: false,
          sort_order: targetNode?.checkpoints.length ?? 0,
        };
        const addLocal = (list: CanvasNode[]) =>
          list.map((n) => {
            if (n.id !== nodeId) return n;
            const nextCps = [...n.checkpoints, checkpoint];
            const anyDone = nextCps.some((c) => c.is_completed);
            return {
              ...n,
              checkpoints: nextCps,
              status: (anyDone ? "in_progress" : "draft") as CanvasNode["status"],
            };
          });
        pushHistorySnapshot(addLocal(nodesRef.current), edgesRef.current);
        setNodes(addLocal);
        return;
      }

      try {
        const data = await trackSave(() =>
          saveRequest("canvas/checkpoints", { action: "add", node_id: nodeId, title }),
        );
        const checkpoint = data.checkpoint as CanvasNode["checkpoints"][number] | undefined;
        if (!checkpoint) throw new Error("The checkpoint was not returned by the server.");
        const add = (list: CanvasNode[]) =>
          list.map((n) =>
            n.id === nodeId ? { ...n, checkpoints: [...n.checkpoints, checkpoint] } : n,
          );
        pushHistorySnapshot(add(nodesRef.current), edgesRef.current);
        setNodes(add);
        broadcastEvent("checkpoint:added", { nodeId, checkpoint });
      } catch (e) {
        await reportSaveFailure("Checkpoint Not Added", e);
      }
    },
    [
      broadcastEvent,
      localMode,
      project.id,
      pushHistorySnapshot,
      saveRequest,
      trackSave,
      reportSaveFailure,
    ],
  );

  // Delete Checkpoint
  const handleDeleteCheckpoint = useCallback(
    async (checkpointId: string, nodeId: string) => {
      const remove = (list: CanvasNode[]) =>
        list.map((n) =>
          n.id === nodeId
            ? { ...n, checkpoints: n.checkpoints.filter((c) => c.id !== checkpointId) }
            : n,
        );
      pushHistorySnapshot(remove(nodesRef.current), edgesRef.current);
      setNodes(remove);
      if (localMode) return;

      broadcastEvent("checkpoint:deleted", { nodeId, checkpointId });

      try {
        await trackSave(() =>
          saveRequest("canvas/checkpoints", {
            action: "delete",
            node_id: nodeId,
            checkpoint_id: checkpointId,
          }),
        );
      } catch (e) {
        await reportSaveFailure("Checkpoint Not Deleted", e);
      }
    },
    [broadcastEvent, localMode, pushHistorySnapshot, saveRequest, trackSave, reportSaveFailure],
  );

  // Claim Methods with instant peer broadcast
  const handleClaimNode = useCallback(
    async (nodeId: string) => {
      const expiresAt = localMode ? null : new Date(Date.now() + 5 * 60 * 1000).toISOString();
      const myHolder = {
        id: currentUser.id,
        fullName: currentUser.fullName,
        email: currentUser.email,
        avatarUrl: currentUser.avatarUrl,
      };

      // Optimistic instant local update
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                claimed_by: currentUser.id,
                claim_holder: myHolder,
                claim_expires_at: expiresAt,
              }
            : n,
        ),
      );
      if (localMode) return;

      // Peers only hear about the claim once the server has actually granted it.
      try {
        await saveRequest("canvas/claim", { action: "claim", node_id: nodeId });
        broadcastEvent("claim:changed", {
          nodeId,
          claimedBy: currentUser.id,
          claimHolder: myHolder,
          expiresAt,
          action: "claim",
        });
        notify({ title: "Claim Acquired", message: "You now have exclusive edit lock" });
      } catch (e) {
        console.error("Failed to claim node:", e);
        await resyncCanvasState({ quiet: true });
        notify({ tone: "error", title: "Claim Failed", message: friendlySaveError(e) });
      }
    },
    [
      broadcastEvent,
      currentUser.avatarUrl,
      currentUser.email,
      currentUser.fullName,
      currentUser.id,
      localMode,
      notify,
      resyncCanvasState,
      saveRequest,
    ],
  );

  const handleReleaseNode = useCallback(
    async (nodeId: string) => {
      if (localMode) return;
      // Optimistic instant local release
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? { ...n, claimed_by: null, claim_holder: null, claim_expires_at: null }
            : n,
        ),
      );

      // Instant broadcast to peers
      broadcastEvent("claim:changed", {
        nodeId,
        claimedBy: null,
        claimHolder: null,
        expiresAt: null,
        action: "release",
      });

      try {
        await saveRequest("canvas/claim", { action: "release", node_id: nodeId });
        notify({ title: "Claim Released", message: "Milestone is now free for collaborators" });
      } catch (e) {
        console.error("Failed to release claim:", e);
        await resyncCanvasState({ quiet: true });
        notify({
          tone: "error",
          title: "Release Failed",
          message: `${friendlySaveError(e)} The canvas now shows who holds this card.`,
        });
      }
    },
    [broadcastEvent, localMode, notify, resyncCanvasState, saveRequest],
  );

  const handleRequestClaim = useCallback(
    async (node: CanvasNode) => {
      if (!node.claimed_by) {
        handleClaimNode(node.id);
        return;
      }

      try {
        const data = await saveRequest("canvas/claim", {
          action: "request_claim",
          node_id: node.id,
        });
        const request = data.request as { id?: string } | undefined;
        broadcastEvent("claim:requested", {
          id: request?.id,
          node_id: node.id,
          node_title: node.title,
          requester_id: currentUser.id,
          requester_name: currentUser.fullName,
          current_holder_id: node.claimed_by,
        });

        notify({
          title: "Claim Requested",
          message: `Sent edit handoff request to ${node.claim_holder?.fullName || "the editor"}.`,
        });
      } catch (e) {
        console.error("Failed to request claim:", e);
        notify({ tone: "error", title: "Request Failed", message: friendlySaveError(e) });
      }
    },
    [broadcastEvent, currentUser.fullName, currentUser.id, handleClaimNode, notify, saveRequest],
  );

  const handleResolveClaimRequest = useCallback(
    async (requestId: string, accept: boolean) => {
      try {
        await saveRequest("canvas/claim", {
          action: "resolve_claim",
          request_id: requestId,
          accept,
        });
        if (accept && incomingClaimModal) {
          const newHolder = {
            id: incomingClaimModal.requester_id,
            fullName: incomingClaimModal.requester_name || "Collaborator",
            email: "",
            avatarUrl: null,
          };

          broadcastEvent("claim:changed", {
            nodeId: incomingClaimModal.node_id,
            claimedBy: incomingClaimModal.requester_id,
            claimHolder: newHolder,
            expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
            action: "transfer",
          });

          setNodes((prev) =>
            prev.map((n) =>
              n.id === incomingClaimModal.node_id
                ? {
                    ...n,
                    claimed_by: incomingClaimModal.requester_id,
                    claim_holder: newHolder,
                  }
                : n,
            ),
          );
        }

        setIncomingClaimModal(null);
        notify({
          title: accept ? "Claim Granted" : "Claim Request Declined",
          message: accept ? "Transferred edit lock to collaborator" : undefined,
        });
      } catch (e) {
        console.error("Failed to resolve claim:", e);
        setIncomingClaimModal(null);
        notify({
          tone: "error",
          title: "Request Not Resolved",
          message: `${friendlySaveError(e)} The request may have expired.`,
        });
      }
    },
    [broadcastEvent, incomingClaimModal, notify, saveRequest],
  );

  const handleForceUnlock = useCallback(
    async (nodeId: string) => {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? { ...n, claimed_by: null, claim_holder: null, claim_expires_at: null }
            : n,
        ),
      );

      try {
        await saveRequest("canvas/claim", { action: "force_unlock", node_id: nodeId });
        broadcastEvent("claim:changed", {
          nodeId,
          claimedBy: null,
          claimHolder: null,
          expiresAt: null,
          action: "force_unlock",
        });
        notify({ title: "Milestone Unlocked", message: "Owner override applied" });
      } catch (e) {
        console.error("Failed to force unlock:", e);
        await resyncCanvasState({ quiet: true });
        notify({ tone: "error", title: "Unlock Failed", message: friendlySaveError(e) });
      }
    },
    [broadcastEvent, notify, resyncCanvasState, saveRequest],
  );

  // Sends history operations to the server in order, skipping anything whose target another person already removed.
  const persistOps = useCallback(
    async (ops: CanvasOp[], before: CanvasState, after: CanvasState) => {
      const nodeIn = (state: CanvasState, id: string) => state.nodes.find((node) => node.id === id);
      // Cards nobody holds (for example, AI-generated ones) must be claimed before they can be edited or deleted.
      const ensureClaim = async (nodeId: string) => {
        const node = nodeIn(after, nodeId) ?? nodeIn(before, nodeId);
        if (node && !node.claimed_by)
          await saveRequest("canvas/claim", { action: "claim", node_id: nodeId });
      };
      for (const op of ops) {
        switch (op.kind) {
          case "node:create": {
            const node = op.node;
            const data = await saveRequest("canvas", {
              action: "create_node",
              id: node.id,
              title: node.title,
              description: node.description,
              position_x: node.position_x,
              position_y: node.position_y,
              width: node.width,
              height: node.height,
              node_type: node.node_type,
              aws_metadata: node.aws_metadata,
              gcp_metadata: node.gcp_metadata,
              group_metadata: node.group_metadata,
              annotation_metadata: node.annotation_metadata,
              parent_group_id: node.parent_group_id,
              checkpoints: node.checkpoints.map((checkpoint) => checkpoint.title),
            });
            const extra: Record<string, unknown> = {};
            if (node.color && node.color !== "default") extra.color = node.color;
            if (node.status !== "draft" && !node.checkpoints.length) extra.status = node.status;
            if (Object.keys(extra).length)
              await saveRequest("canvas", {
                action: "update_node",
                node_id: node.id,
                updates: extra,
              });
            const created = (data.node as CanvasNode | null)?.checkpoints ?? [];
            for (const [index, checkpoint] of node.checkpoints.entries()) {
              if (checkpoint.is_completed && created[index]) {
                await saveRequest("canvas/checkpoints", {
                  action: "toggle",
                  node_id: node.id,
                  checkpoint_id: created[index].id,
                  is_completed: true,
                });
              }
            }
            break;
          }
          case "node:delete":
            if (!nodeIn(before, op.node.id)) break;
            await ensureClaim(op.node.id);
            await saveRequest("canvas", { action: "delete_node", node_id: op.node.id });
            break;
          case "node:update":
            if (!nodeIn(after, op.nodeId)) break;
            await ensureClaim(op.nodeId);
            await saveRequest("canvas", {
              action: "update_node",
              node_id: op.nodeId,
              updates: op.to,
            });
            break;
          case "checkpoint:add":
            if (!nodeIn(after, op.nodeId)) break;
            await ensureClaim(op.nodeId);
            await saveRequest("canvas/checkpoints", {
              action: "add",
              node_id: op.nodeId,
              title: op.checkpoint.title,
            });
            break;
          case "checkpoint:delete": {
            const target = findCheckpoint(nodeIn(before, op.nodeId), op.checkpoint);
            if (!target) break;
            await ensureClaim(op.nodeId);
            await saveRequest("canvas/checkpoints", {
              action: "delete",
              node_id: op.nodeId,
              checkpoint_id: target.id,
            });
            break;
          }
          case "checkpoint:toggle":
          case "checkpoint:edit": {
            const target = findCheckpoint(nodeIn(after, op.nodeId), op.checkpoint);
            if (!target) break;
            await ensureClaim(op.nodeId);
            await saveRequest(
              "canvas/checkpoints",
              op.kind === "checkpoint:toggle"
                ? {
                    action: "toggle",
                    node_id: op.nodeId,
                    checkpoint_id: target.id,
                    is_completed: op.to,
                  }
                : { action: "edit", node_id: op.nodeId, checkpoint_id: target.id, title: op.to },
            );
            break;
          }
          case "edge:create": {
            if (!nodeIn(after, op.edge.source_node_id) || !nodeIn(after, op.edge.target_node_id))
              break;
            const data = await saveRequest("canvas", {
              action: "create_edge",
              source_node_id: op.edge.source_node_id,
              target_node_id: op.edge.target_node_id,
              source_handle: op.edge.source_handle,
              target_handle: op.edge.target_handle,
              edge_type: op.edge.edge_type,
            });
            const created = data.edge as CanvasEdge | undefined;
            if (created && op.edge.label)
              await saveRequest("canvas", {
                action: "update_edge",
                edge_id: created.id,
                updates: { label: op.edge.label, edge_type: op.edge.edge_type },
              });
            break;
          }
          case "edge:delete": {
            const target = findEdge(before.edges, op.edge);
            if (target) await saveRequest("canvas", { action: "delete_edge", edge_id: target.id });
            break;
          }
          case "edge:update": {
            const target = findEdge(after.edges, op.edge);
            if (target)
              await saveRequest("canvas", {
                action: "update_edge",
                edge_id: target.id,
                updates: {
                  label: op.to.label ?? "",
                  edge_type: op.to.edge_type ?? op.edge.edge_type,
                },
              });
            break;
          }
        }
      }
    },
    [saveRequest],
  );

  const clearRecovery = () => {
    setRecoveryDraft(null);
    try {
      localStorage.removeItem(storageKey + ":draft");
    } catch {}
  };
  const recoverDraft = async () => {
    if (!recoveryDraft || isRecovering) return;
    setIsRecovering(true);
    try {
      if (!(await resyncCanvasState({ quiet: true })))
        throw new Error("Reconnect before restoring your draft.");
      const before = { nodes: nodesRef.current, edges: edgesRef.current };
      if (!canRecoverDraft(recoveryDraft, before))
        throw new Error(
          "The shared canvas changed. Download your draft to recover it without overwriting other edits.",
        );
      const ops = diffCanvas(recoveryDraft.base, recoveryDraft.canvas);
      await trackSave(() => persistOps(ops, before, recoveryDraft.canvas));
      pushHistorySnapshot(recoveryDraft.canvas.nodes, recoveryDraft.canvas.edges);
      await resyncCanvasState({ quiet: true });
      clearRecovery();
      broadcastEvent("canvas:resync", { userId: currentUser.id });
    } catch (error) {
      notify({ tone: "error", title: "Draft not restored", message: friendlySaveError(error) });
    } finally {
      setIsRecovering(false);
    }
  };

  // Undo / Redo apply the inverse (or the original) of one recorded change locally, then save it.
  const stepHistory = useCallback(
    (direction: "undo" | "redo") => {
      if (isAIGenerating) return;
      // Steps run one at a time so rapid presses stay ordered and a failure can restore the right position.
      historyQueueRef.current = historyQueueRef.current.then(async () => {
        const history = historyRef.current;
        const entryIndex = direction === "undo" ? history.index - 1 : history.index;
        const entry = history.entries[entryIndex];
        if (!entry) return;
        const ops = direction === "undo" ? invertOps(entry) : entry;
        const before: CanvasState = { nodes: nodesRef.current, edges: edgesRef.current };
        const after = applyOps(before, ops);
        if (diffCanvas(before, applyOps(after, invertOps(ops))).length) {
          notify({
            tone: "error",
            title: "History conflicts with newer edits",
            message:
              "This change can no longer be safely undone or redone. The shared canvas has been kept.",
          });
          return;
        }
        historyRef.current = {
          ...history,
          index: direction === "undo" ? entryIndex : entryIndex + 1,
        };
        syncHistoryFlags();
        nodesRef.current = after.nodes;
        edgesRef.current = after.edges;
        setNodes(after.nodes);
        setEdges(after.edges);
        const remaining = new Set(after.nodes.map((node) => node.id));
        setSelectedNodeId((current) => (current && !remaining.has(current) ? null : current));
        setSelectedNodeIds((current) => new Set([...current].filter((id) => remaining.has(id))));
        if (localMode) {
          notify({
            title: direction === "undo" ? "Undo Applied" : "Redo Applied",
            message:
              direction === "undo"
                ? "Your last change was reverted."
                : "Your change was re-applied.",
          });
          return;
        }
        try {
          await trackSave(() => persistOps(ops, before, after));
          // Adopt the server's IDs for anything that was re-created, and tell collaborators to do the same.
          await resyncCanvasState({ quiet: true });
          broadcastEvent("canvas:resync", { userId: currentUser.id });
          notify({
            title: direction === "undo" ? "Undo Applied" : "Redo Applied",
            message:
              direction === "undo"
                ? "Your last change was reverted and saved."
                : "Your change was re-applied and saved.",
          });
        } catch (error) {
          historyRef.current = history;
          syncHistoryFlags();
          await reportSaveFailure(
            direction === "undo" ? "Undo Not Saved" : "Redo Not Saved",
            error,
          );
        }
      });
    },
    [
      broadcastEvent,
      currentUser.id,
      isAIGenerating,
      localMode,
      notify,
      persistOps,
      reportSaveFailure,
      resyncCanvasState,
      syncHistoryFlags,
      trackSave,
    ],
  );

  const handleUndo = useCallback(() => stepHistory("undo"), [stepHistory]);
  const handleRedo = useCallback(() => stepHistory("redo"), [stepHistory]);

  // Generate Visual Workflow Pipeline with AI
  const handleGenerateAIWorkflow = useCallback(
    async (promptText: string, mode?: string, operation?: AIGenerationOperation) => {
      const generatorName = currentUser.fullName || currentUser.email;
      setIsAIGenerating(true);
      setAiGeneratingUser(generatorName);
      setIsAuraExiting(false);
      setAiChange(null);
      broadcastEvent("ai:generating_start", {
        userId: currentUser.id,
        userName: generatorName,
      });

      try {
        const res = await secureFetch(
          `/api/dashboard/projects/${project.slug}/canvas/ai-generate`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: promptText,
              mode: mode || "workflow",
              ...(operation ? { operation } : {}),
            }),
            signal: AbortSignal.timeout(125_000),
          },
        );

        const data = await readAIGenerationResponse(res);

        if (data.preview) {
          setAiPreview({ ...data.preview, summary: data.summary });
          if (typeof data.requests_remaining === "number")
            setAiRequestsRemaining(data.requests_remaining);
          setIsAIAssistantOpen(false);
          return;
        }
        if (data.success && data.nodes) {
          const isUpdateIntent = data.intent === "update_pipeline";
          let changeOps: CanvasOp[] = [];

          if (isUpdateIntent) {
            const nextEdges = data.edges || edgesRef.current;
            changeOps = pushHistorySnapshot(data.nodes, nextEdges);
            setNodes(data.nodes);
            setEdges(nextEdges);

            broadcastEvent("canvas:batch_updated", {
              nodes: data.nodes,
              edges: data.edges,
              creatorName: generatorName,
              summary: data.summary,
            });

            notify({
              title: "Pipeline Updated",
              message: data.summary || "AI updated the workflow pipeline.",
            });
          } else {
            // Merge synchronously from the latest known canvas, so history records exactly what the generation added.
            const generatedById = new Map<string, CanvasNode>(
              data.nodes.map((n: CanvasNode) => [n.id, n]),
            );
            const knownNodeIds = new Set(nodesRef.current.map((n) => n.id));
            const nextNodes: CanvasNode[] = [
              ...nodesRef.current.map((n) => generatedById.get(n.id) ?? n),
              ...data.nodes.filter((n: CanvasNode) => !knownNodeIds.has(n.id)),
            ];
            let nextEdges: CanvasEdge[] = edgesRef.current;
            if (data.edges) {
              const generatedEdges: CanvasEdge[] = data.edges;
              const generatedEdgeById = new Map(generatedEdges.map((e) => [e.id, e]));
              const knownEdgeIds = new Set(edgesRef.current.map((e) => e.id));
              nextEdges = [
                ...edgesRef.current.map((e) => generatedEdgeById.get(e.id) ?? e),
                ...generatedEdges.filter((e) => !knownEdgeIds.has(e.id)),
              ];
            }

            changeOps = pushHistorySnapshot(nextNodes, nextEdges);
            setNodes(nextNodes);
            setEdges(nextEdges);

            broadcastEvent("canvas:batch_created", {
              nodes: data.nodes,
              edges: data.edges,
              creatorName: generatorName,
              summary: data.summary,
            });

            notify({
              title: "Workflow Generated",
              message: data.summary || "New AI workflow pipeline added to canvas.",
            });
          }

          if (changeOps.length) {
            setAiChange({
              text: describeOpsDone(changeOps),
              index: historyRef.current.index,
              label:
                mode === "gcp_architecture"
                  ? "Google Cloud architecture generated"
                  : mode === "aws_architecture"
                    ? "AWS architecture generated"
                    : "Workflow generated",
            });
          }

          if (typeof data.requests_remaining === "number") {
            setAiRequestsRemaining(data.requests_remaining);
          }

          if (data.nodes.length) setViewport(fitCanvasNodes(data.nodes, getCanvasArea()));
          setIsAIAssistantOpen(false);
        }
      } catch (error) {
        throw toAIGenerationError(error);
      } finally {
        broadcastEvent("ai:generating_end", { userId: currentUser.id });
        setIsAuraExiting(true);
      }
    },
    [
      broadcastEvent,
      currentUser.email,
      currentUser.fullName,
      currentUser.id,
      getCanvasArea,
      notify,
      project.slug,
      pushHistorySnapshot,
      secureFetch,
    ],
  );

  useEffect(() => {
    if (localMode) return;
    let active = true;
    void fetch(`/api/dashboard/projects/${project.slug}/canvas/ai-generate`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (active && data?.preview) setAiPreview(data.preview);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [localMode, project.slug]);

  const resolveAIPreview = async (apply: boolean) => {
    if (!aiPreview) return;
    const response = await secureFetch(
      `/api/dashboard/projects/${project.slug}/canvas/ai-generate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: apply ? "apply_preview" : "dismiss_preview",
          id: aiPreview.id,
        }),
      },
    );
    const data = await response.json();
    if (!response.ok || !data.success)
      throw new Error(data.message || data.error || "Unable to resolve this preview.");
    if (apply) {
      const ops = pushHistorySnapshot(data.nodes, data.edges);
      if (ops.length)
        setAiChange({
          text: describeOpsDone(ops),
          index: historyRef.current.index,
          label: aiPreview.nodes.some((node) => node.node_type === "gcp_service")
            ? "Google Cloud architecture generated"
            : aiPreview.nodes.some((node) => node.node_type === "aws_service")
              ? "AWS architecture generated"
              : "Workflow generated",
        });
      setNodes(data.nodes);
      setEdges(data.edges);
      versionsRef.current = new Map(
        (data.nodes as CanvasNode[]).map((node) => [node.id, node.version]),
      );
      confirmedCanvasRef.current = { nodes: data.nodes, edges: data.edges };
      broadcastEvent("canvas:resync", { userId: currentUser.id });
      const appliedIds = new Set(aiPreview.nodes.map((n) => n.id));
      const applied = (data.nodes as CanvasNode[]).filter((n) => appliedIds.has(n.id));
      setViewport(fitCanvasNodes(applied.length ? applied : data.nodes, getCanvasArea()));
      notify({
        title: "AI changes applied",
        message: aiPreview.summary || "Your reviewed diagram has been saved.",
      });
    }
    setAiPreview(null);
  };

  // ---------------------------------------------------------------------------
  // 1. Supabase Realtime Subscription & Presence
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (localMode || !supabase) return;
    const channelName = `project-canvas:${project.id}`;
    const channel = supabase.channel(channelName, {
      config: {
        presence: { key: currentUser.id },
      },
    });

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const activeCollaborators: CollaboratorPresence[] = [];

        for (const [key, presences] of Object.entries(state)) {
          const p = (
            presences as unknown as Array<{
              email?: string;
              fullName?: string;
              avatarUrl?: string | null;
              cursor?: { x: number; y: number } | null;
              selectedNodeId?: string | null;
            }>
          )[0];
          if (p) {
            activeCollaborators.push({
              userId: key,
              email: p.email || "",
              fullName: p.fullName || p.email?.split("@")[0] || "Collaborator",
              avatarUrl: p.avatarUrl || null,
              color: getUserColor(key),
              cursor: p.cursor || null,
              selectedNodeId: p.selectedNodeId || null,
              lastActive: Date.now(),
            });
          }
        }
        collaboratorsRef.current = activeCollaborators;
        setCollaborators(activeCollaborators);
      })
      .on("broadcast", { event: "cursor" }, ({ payload }) => {
        setCollaborators((prev) =>
          prev.map((c) => (c.userId === payload.userId ? { ...c, cursor: payload.cursor } : c)),
        );

        // If following this user, smoothly update viewport to center on their cursor
        const followedId = followingUserIdRef.current;
        if (followedId && payload.userId === followedId && payload.cursor) {
          setViewport((prev) => ({
            ...prev,
            x: Math.round(window.innerWidth / 2 - payload.cursor.x * prev.zoom),
            y: Math.round(window.innerHeight / 2 - payload.cursor.y * prev.zoom),
          }));
        }
      })
      .on("broadcast", { event: "claim:changed" }, ({ payload }) => {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === payload.nodeId
              ? {
                  ...n,
                  claimed_by: payload.claimedBy,
                  claim_holder: payload.claimHolder,
                  claim_expires_at: payload.expiresAt,
                }
              : n,
          ),
        );

        if (payload.action === "release" && payload.claimedBy === null) {
          setNodes((prev) =>
            prev.map((n) =>
              n.id === payload.nodeId ? { ...n, claimed_by: null, claim_holder: null } : n,
            ),
          );
        }
      })
      .on("broadcast", { event: "node:updated" }, ({ payload }) => {
        setNodes((prev) =>
          prev.map((n) => (n.id === payload.nodeId ? { ...n, ...payload.updates } : n)),
        );
      })
      .on("broadcast", { event: "node:drag" }, ({ payload }) => {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === payload.nodeId ? { ...n, position_x: payload.x, position_y: payload.y } : n,
          ),
        );
      })
      .on("broadcast", { event: "checkpoint:toggled" }, ({ payload }) => {
        setNodes((prev) =>
          prev.map((n) => {
            if (n.id !== payload.nodeId) return n;
            const updatedCps = n.checkpoints.map((cp) =>
              cp.id === payload.checkpointId ? { ...cp, is_completed: payload.isCompleted } : cp,
            );
            const allDone = updatedCps.every((c) => c.is_completed);
            const anyDone = updatedCps.some((c) => c.is_completed);
            const nextStatus = allDone ? "completed" : anyDone ? "in_progress" : "draft";

            return {
              ...n,
              checkpoints: updatedCps,
              status: nextStatus as CanvasNode["status"],
            };
          }),
        );
      })
      .on("broadcast", { event: "claim:requested" }, ({ payload }) => {
        if (payload.current_holder_id === currentUser.id) {
          setIncomingClaimModal(payload);
          notify({
            title: "Edit Claim Requested",
            message: `${payload.requester_name || "A collaborator"} wants to edit "${payload.node_title || "Milestone"}"`,
          });
        }
      })
      .on("broadcast", { event: "canvas:batch_created" }, ({ payload }) => {
        if (payload?.nodes && Array.isArray(payload.nodes)) {
          setNodes((prev) => {
            const existingIds = new Set(prev.map((n) => n.id));
            const newNodes = payload.nodes.filter((n: CanvasNode) => !existingIds.has(n.id));
            return [...prev, ...newNodes];
          });
        }
        if (payload?.edges && Array.isArray(payload.edges)) {
          setEdges((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const newEdges = payload.edges.filter((e: CanvasEdge) => !existingIds.has(e.id));
            return [...prev, ...newEdges];
          });
        }
        notify({
          title: "AI Workflow Added",
          message: `${payload?.creatorName || "A collaborator"} generated new milestones with AI.`,
        });
      })
      .on("broadcast", { event: "canvas:batch_updated" }, ({ payload }) => {
        if (payload?.nodes && Array.isArray(payload.nodes)) {
          setNodes(payload.nodes);
        }
        if (payload?.edges && Array.isArray(payload.edges)) {
          setEdges(payload.edges);
        }
        notify({
          title: "AI Workflow Updated",
          message:
            payload?.summary ||
            `${payload?.creatorName || "A collaborator"} updated the workflow pipeline with AI.`,
        });
      })
      .on("broadcast", { event: "ai:generating_start" }, ({ payload }) => {
        if (payload?.userId !== currentUser.id) {
          setIsAIGenerating(true);
          setAiGeneratingUser(payload?.userName || "A collaborator");
          setIsAuraExiting(false);
        }
      })
      .on("broadcast", { event: "ai:generating_end" }, ({ payload }) => {
        if (payload?.userId !== currentUser.id) {
          setIsAuraExiting(true);
        }
      })
      .on("broadcast", { event: "edge:created" }, ({ payload }) => {
        if (payload?.edge) {
          const newEdge = payload.edge as CanvasEdge;
          setEdges((prev) => {
            if (prev.some((e) => e.id === newEdge.id)) return prev;
            return [...prev, newEdge];
          });
        }
      })
      .on("broadcast", { event: "edge:updated" }, ({ payload }) => {
        if (payload?.edge)
          setEdges((previous) =>
            previous.map((edge) => (edge.id === payload.edge.id ? payload.edge : edge)),
          );
      })
      .on("broadcast", { event: "claim:renewed" }, ({ payload }) => {
        setNodes((prev) =>
          prev.map((n) =>
            n.id === payload?.nodeId && n.claimed_by === payload?.userId
              ? { ...n, claim_expires_at: payload.expiresAt }
              : n,
          ),
        );
      })
      .on("broadcast", { event: "edge:confirmed" }, ({ payload }) => {
        // The creator's optimistic edge ID was replaced by the stored one; follow it so later edits target a real row.
        if (payload?.clientId && payload?.edge) {
          setEdges((prev) => prev.map((e) => (e.id === payload.clientId ? payload.edge : e)));
        }
      })
      .on("broadcast", { event: "canvas:resync" }, ({ payload }) => {
        if (payload?.userId === currentUser.id) return;
        if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
        resyncTimerRef.current = setTimeout(() => {
          void resyncCanvasState({ quiet: true });
        }, 200);
      })
      .on("broadcast", { event: "edge:deleted" }, ({ payload }) => {
        if (payload?.edgeId) {
          setEdges((prev) => prev.filter((e) => e.id !== payload.edgeId));
        }
      })
      .on("broadcast", { event: "node:created" }, ({ payload }) => {
        if (payload?.node) {
          const newNode = payload.node as CanvasNode;
          setNodes((prev) => {
            if (prev.some((n) => n.id === newNode.id)) return prev;
            return [...prev, { ...newNode, checkpoints: newNode.checkpoints || [] }];
          });
        }
      })
      .on("broadcast", { event: "node:deleted" }, ({ payload }) => {
        if (payload?.nodeId) {
          setNodes((prev) => prev.filter((n) => n.id !== payload.nodeId));
          setEdges((prev) =>
            prev.filter(
              (e) => e.source_node_id !== payload.nodeId && e.target_node_id !== payload.nodeId,
            ),
          );
        }
      })
      .on("broadcast", { event: "checkpoint:added" }, ({ payload }) => {
        if (payload?.nodeId && payload?.checkpoint) {
          setNodes((prev) =>
            prev.map((n) =>
              n.id === payload.nodeId
                ? {
                    ...n,
                    checkpoints: n.checkpoints.some((c) => c.id === payload.checkpoint.id)
                      ? n.checkpoints
                      : [...n.checkpoints, payload.checkpoint],
                  }
                : n,
            ),
          );
        }
      })
      .on("broadcast", { event: "checkpoint:deleted" }, ({ payload }) => {
        if (payload?.nodeId && payload?.checkpointId) {
          setNodes((prev) =>
            prev.map((n) =>
              n.id === payload.nodeId
                ? {
                    ...n,
                    checkpoints: n.checkpoints.filter((c) => c.id !== payload.checkpointId),
                  }
                : n,
            ),
          );
        }
      });

    canvasChannelRef.current = channel;
    // Changes made by others while the realtime channel was down are never replayed, so reload after reconnecting.
    let wasDisconnected = false;
    channel.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        setNetworkStatus("online");
        if (wasDisconnected) {
          wasDisconnected = false;
          void resyncCanvasState({ quiet: true });
        }
        await channel.track({
          userId: currentUser.id,
          email: currentUser.email,
          fullName: currentUser.fullName,
          avatarUrl: currentUser.avatarUrl,
          cursor: null,
          selectedNodeId: null,
        });
      } else if (status === "TIMED_OUT" || status === "CHANNEL_ERROR") {
        wasDisconnected = true;
        setNetworkStatus("reconnecting");
      } else if (status === "CLOSED") {
        wasDisconnected = true;
        setNetworkStatus("offline");
      }
    });

    const handleOnline = () => {
      setNetworkStatus("online");
      void resyncCanvasState();
    };
    const handleOffline = () => setNetworkStatus("offline");

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (resyncTimerRef.current) clearTimeout(resyncTimerRef.current);
      if (canvasChannelRef.current === channel) {
        canvasChannelRef.current = null;
      }
      supabase.removeChannel(channel);
    };
  }, [
    localMode,
    project.id,
    currentUser.id,
    currentUser.email,
    currentUser.fullName,
    currentUser.avatarUrl,
    supabase,
    notify,
    resyncCanvasState,
  ]);

  // Ping probe
  useEffect(() => {
    if (localMode) return;
    let isCancelled = false;

    const measureLatency = async () => {
      if (!navigator.onLine) {
        setNetworkStatus("offline");
        return;
      }

      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }

      const start = performance.now();
      try {
        const res = await fetch("/api/ping", {
          method: "HEAD",
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });

        if (!isCancelled && (res.ok || res.status === 204)) {
          const rtt = Math.max(1, Math.round(performance.now() - start));
          setLatencyMs(rtt);
          setNetworkStatus(rtt > 300 ? "slow" : "online");
        } else if (!isCancelled) {
          // The browser is online but NovaStage answered with an error.
          setNetworkStatus("reconnecting");
        }
      } catch (err: unknown) {
        if (isCancelled) return;
        if (!navigator.onLine) {
          setNetworkStatus("offline");
        } else if (err instanceof Error && err.name === "TimeoutError") {
          setLatencyMs(5000);
          setNetworkStatus("slow");
        } else {
          setNetworkStatus("reconnecting");
        }
      }
    };

    measureLatency();
    const pingInterval = setInterval(measureLatency, 5000);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        measureLatency();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      isCancelled = true;
      clearInterval(pingInterval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [localMode]);

  // Membership verify
  useEffect(() => {
    if (localMode || isEvicted) return;

    let isChecking = false;
    const verifyAccess = async () => {
      if (isChecking) return;
      isChecking = true;
      try {
        const res = await fetch(`/api/dashboard/projects/${project.slug}/canvas?access=1`, {
          cache: "no-store",
          headers: { pragma: "no-cache", "cache-control": "no-cache" },
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          handleEviction();
          return;
        }
        if (res.status === 204) return;
        const json = await res.json();
        if (
          json.error === "Forbidden" ||
          json.error === "Unauthorized" ||
          json.error === "Project not found"
        ) {
          handleEviction();
        }
      } catch {
      } finally {
        isChecking = false;
      }
    };

    verifyAccess();
    // A full canvas read per poll is expensive; membership changes are also caught on focus and by every save.
    const interval = setInterval(() => {
      if (document.visibilityState !== "hidden") void verifyAccess();
    }, 10_000);
    window.addEventListener("focus", verifyAccess);

    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", verifyAccess);
    };
  }, [handleEviction, isEvicted, localMode, project.slug]);

  // Expiration scanner
  useEffect(() => {
    if (localMode) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNodes((prev) => {
        let hasExpired = false;
        const next = prev.map((n) => {
          if (n.claimed_by && n.claim_expires_at) {
            const exp = new Date(n.claim_expires_at).getTime();
            if (exp <= now) {
              hasExpired = true;
              return {
                ...n,
                claimed_by: null,
                claim_holder: null,
                claim_expires_at: null,
              };
            }
          }
          return n;
        });
        return hasExpired ? next : prev;
      });
    }, 2500);

    return () => clearInterval(timer);
  }, [localMode]);

  // Heartbeat lease renewal. It reads the latest nodes from a ref so edits never restart (and starve) the timer.
  useEffect(() => {
    if (localMode) return;
    const interval = setInterval(async () => {
      const heldNodes = nodesRef.current.filter((n) => n.claimed_by === currentUser.id);
      for (const node of heldNodes) {
        try {
          const data = await saveRequest("canvas/claim", { action: "heartbeat", node_id: node.id });
          const expiresAt = data.expiresAt as string;
          setNodes((prev) =>
            prev.map((n) =>
              n.id === node.id && n.claimed_by === currentUser.id
                ? { ...n, claim_expires_at: expiresAt }
                : n,
            ),
          );
          broadcastEvent("claim:renewed", { nodeId: node.id, userId: currentUser.id, expiresAt });
        } catch (error) {
          // Network problems are retried next minute; a rejected renewal means the claim is really gone.
          if (error instanceof Error && /no longer hold/i.test(error.message)) {
            await resyncCanvasState({ quiet: true });
            notify({
              tone: "error",
              title: "Edit access ended",
              message: `You no longer hold "${node.title}". Claim it again to keep editing.`,
            });
          }
        }
      }
    }, 60000);

    return () => clearInterval(interval);
  }, [broadcastEvent, currentUser.id, localMode, notify, resyncCanvasState, saveRequest]);

  // Pointer Move (Cursor broadcast + dragging + magnetic handle snapping)
  const [alignmentGuides, setAlignmentGuides] = useState<{ axis: "x" | "y"; value: number }[]>([]);
  const handlePointerMove = useCallback(
    (worldPos: { x: number; y: number }, screenPos: { x: number; y: number }) => {
      const now = performance.now();
      const lastTime = lastOutboundCursorTimeRef.current;
      const lastPos = lastOutboundPosRef.current;

      const elapsed = now - lastTime;
      const distSq = lastPos
        ? (worldPos.x - lastPos.x) ** 2 + (worldPos.y - lastPos.y) ** 2
        : Infinity;

      const activeDrag = draggingNodeRef.current;

      if (elapsed >= 28 && (distSq >= 2.0 || activeDrag)) {
        lastOutboundCursorTimeRef.current = now;
        lastOutboundPosRef.current = worldPos;

        const dtSec = Math.max(elapsed / 1000, 0.016);
        const vx = lastPos ? (worldPos.x - lastPos.x) / dtSec : 0;
        const vy = lastPos ? (worldPos.y - lastPos.y) / dtSec : 0;

        canvasChannelRef.current?.send({
          type: "broadcast",
          event: "cursor",
          payload: {
            userId: currentUser.id,
            cursor: worldPos,
            t: now,
            vx,
            vy,
          },
        });
      }

      // Dragging single or multiple nodes
      if (activeDrag) {
        const dx = (screenPos.x - activeDrag.pointerStartScreen.x) / viewport.zoom;
        const dy = (screenPos.y - activeDrag.pointerStartScreen.y) / viewport.zoom;

        const initMap = activeDrag.initialPositions;
        const isBatch = initMap && initMap.size > 1;

        if (isBatch) {
          const currentBatchPositions = new Map<string, { x: number; y: number }>();
          const snappedDx = snapGrid
            ? snapToGrid(activeDrag.startPos.x + dx, 16) - activeDrag.startPos.x
            : dx;
          const snappedDy = snapGrid
            ? snapToGrid(activeDrag.startPos.y + dy, 16) - activeDrag.startPos.y
            : dy;
          for (const [nodeId, initial] of initMap) {
            currentBatchPositions.set(nodeId, {
              x: initial.x + snappedDx,
              y: initial.y + snappedDy,
            });
          }
          setNodes((prev) =>
            prev.map((node) => {
              const position = currentBatchPositions.get(node.id);
              return position ? { ...node, position_x: position.x, position_y: position.y } : node;
            }),
          );
          draggingNodeRef.current = {
            ...activeDrag,
            lastPosition: currentBatchPositions.get(activeDrag.nodeId) || activeDrag.lastPosition,
            lastPositions: currentBatchPositions,
          };
          if (elapsed >= 28) {
            for (const [nodeId, position] of currentBatchPositions) {
              broadcastEvent("node:drag", { nodeId, x: position.x, y: position.y });
            }
          }
        } else {
          let nextX = activeDrag.startPos.x + dx;
          let nextY = activeDrag.startPos.y + dy;
          if (snapGrid) {
            const moving = nodes.find((node) => node.id === activeDrag.nodeId);
            if (moving) {
              const aligned = alignNodePosition(
                moving,
                { x: nextX, y: nextY },
                nodes,
                viewport.zoom,
              );
              nextX = aligned.x;
              nextY = aligned.y;
              setAlignmentGuides(aligned.guides);
            }
          }
          const lastPosition = { x: nextX, y: nextY };
          draggingNodeRef.current = { ...activeDrag, lastPosition };
          setNodes((prev) =>
            prev.map((n) =>
              n.id === activeDrag.nodeId ? { ...n, position_x: nextX, position_y: nextY } : n,
            ),
          );

          canvasChannelRef.current?.send({
            type: "broadcast",
            event: "node:drag",
            payload: {
              nodeId: activeDrag.nodeId,
              x: nextX,
              y: nextY,
            },
          });
        }
      }

      // Draft Edge linking + Magnetic snapping
      if (draftEdgeRef.current) {
        // Check expanded 50px handle radius
        const nearest = findNearestHandle(worldPos, nodes, draftEdgeRef.current.sourceNode.id, 50);
        if (nearest) {
          setSnappedHandle({ node: nearest.node, handle: nearest.handle });
          const cycle =
            ![draftEdgeRef.current.sourceNode, nearest.node].every(
              (item) => isServiceNode(item) || item.node_type === "group",
            ) &&
            detectCycle(edges, {
              sourceNodeId: draftEdgeRef.current.sourceNode.id,
              targetNodeId: nearest.node.id,
            });
          setIsCycleDetected(cycle);
          setDraftEdge((prev) => (prev ? { ...prev, currentPos: nearest.position } : null));
        } else {
          // Check if hovering anywhere over another node body to snap magnetically to its closest port
          const hoveredCandidate = nodes.find(
            (n) =>
              n.id !== draftEdgeRef.current!.sourceNode.id &&
              worldPos.x >= n.position_x &&
              worldPos.x <= n.position_x + getNodeDimensions(n).width &&
              worldPos.y >= n.position_y &&
              worldPos.y <= n.position_y + getNodeDimensions(n).height,
          );

          if (hoveredCandidate) {
            const bestHandle = getClosestHandleToPoint(hoveredCandidate, worldPos);
            const bestPos = getNodeHandlePosition(hoveredCandidate, bestHandle);
            setSnappedHandle({ node: hoveredCandidate, handle: bestHandle });
            const cycle =
              ![draftEdgeRef.current.sourceNode, hoveredCandidate].every(
                (item) => isServiceNode(item) || item.node_type === "group",
              ) &&
              detectCycle(edges, {
                sourceNodeId: draftEdgeRef.current.sourceNode.id,
                targetNodeId: hoveredCandidate.id,
              });
            setIsCycleDetected(cycle);
            setDraftEdge((prev) => (prev ? { ...prev, currentPos: bestPos } : null));
          } else {
            setSnappedHandle(null);
            setIsCycleDetected(false);
            setDraftEdge((prev) => (prev ? { ...prev, currentPos: worldPos } : null));
          }
        }
      }
    },
    [snapGrid, currentUser.id, viewport.zoom, nodes, edges, broadcastEvent],
  );

  const handleDragEnd = useCallback(async () => {
    const completedDrag = draggingNodeRef.current;
    if (!completedDrag) return;

    draggingNodeRef.current = null;
    setDraggingNode(null);
    setAlignmentGuides([]);

    const positions =
      completedDrag.lastPositions || new Map([[completedDrag.nodeId, completedDrag.lastPosition]]);
    const changed = Array.from(positions).filter(([id, position]) => {
      const initial = completedDrag.initialPositions?.get(id) || completedDrag.startPos;
      return initial.x !== position.x || initial.y !== position.y;
    });
    if (!changed.length) return;
    pushHistorySnapshot(
      nodes.map((node) => {
        const position = positions.get(node.id);
        return position ? { ...node, position_x: position.x, position_y: position.y } : node;
      }),
      edges,
    );
    if (localMode) return;
    try {
      await trackSave(() =>
        saveRequest("canvas", {
          action: "apply_layout",
          nodes: changed.map(([id, pos]) => ({ id, position_x: pos.x, position_y: pos.y })),
        }),
      );
      broadcastEvent("canvas:resync", { userId: currentUser.id });
    } catch (error) {
      await reportSaveFailure("Position Not Saved", error);
    }
  }, [
    pushHistorySnapshot,
    nodes,
    edges,
    localMode,
    broadcastEvent,
    currentUser.id,
    saveRequest,
    trackSave,
    reportSaveFailure,
  ]);

  const diagrams = useMemo(() => diagramParts(nodes, edges), [nodes, edges]);
  const arrangeCanvas = async () => {
    const arranged = arrangeDiagrams(diagrams);
    const positions = new Map(arranged.map((n) => [n.id, n]));
    const next = nodes.map((n) => positions.get(n.id)!);
    const moved = next.filter(
      (n, i) => n.position_x !== nodes[i].position_x || n.position_y !== nodes[i].position_y,
    );
    setFollowingUserId(null);
    setViewport(fitCanvasNodes(next, getCanvasArea()));
    if (!moved.length) return;
    pushHistorySnapshot(next, edges);
    setNodes(next);
    if (localMode) return;
    try {
      await trackSave(() =>
        saveRequest("canvas", {
          action: "apply_layout",
          nodes: moved.map(({ id, position_x, position_y }) => ({ id, position_x, position_y })),
        }),
      );
      broadcastEvent("canvas:resync", { userId: currentUser.id });
    } catch (error) {
      await reportSaveFailure("Layout not saved", error);
    }
  };

  // Marquee Selection Handlers
  const handleMarqueeStart = (worldPos: { x: number; y: number }) => {
    const initMarquee = {
      startX: worldPos.x,
      startY: worldPos.y,
      currentX: worldPos.x,
      currentY: worldPos.y,
    };
    selectionMarqueeRef.current = initMarquee;
    setSelectionMarquee(initMarquee);
    setSelectedNodeId(null);
    setSelectedNodeIds(new Set());
  };

  const handleMarqueeChange = (worldPos: { x: number; y: number }) => {
    const marquee = selectionMarqueeRef.current;
    if (!marquee) return;
    marquee.currentX = worldPos.x;
    marquee.currentY = worldPos.y;
    setSelectionMarquee({ ...marquee });

    const minX = Math.min(marquee.startX, worldPos.x);
    const maxX = Math.max(marquee.startX, worldPos.x);
    const minY = Math.min(marquee.startY, worldPos.y);
    const maxY = Math.max(marquee.startY, worldPos.y);

    const insideIds = new Set<string>();
    for (const node of nodes) {
      const { width: nw, height: nh } = getNodeDimensions(node);
      const nodeRight = node.position_x + nw;
      const nodeBottom = node.position_y + nh;

      // Check bounding box intersection
      const intersects =
        node.position_x < maxX && nodeRight > minX && node.position_y < maxY && nodeBottom > minY;

      if (intersects) {
        insideIds.add(node.id);
      }
    }
    setSelectedNodeIds(insideIds);
    if (insideIds.size === 1) {
      setSelectedNodeId(Array.from(insideIds)[0]);
    } else {
      setSelectedNodeId(null);
    }
  };

  const handleMarqueeEnd = () => {
    selectionMarqueeRef.current = null;
    setSelectionMarquee(null);
  };

  // Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement &&
          (e.target.isContentEditable ||
            e.target.closest("select, button, [role='dialog']") ||
            (e.target.closest("[data-canvas-ui]") &&
              !e.target.closest("[data-canvas-navigation]"))))
      ) {
        return;
      }

      // Radar focus supports canvas navigation shortcuts without deleting graph items.
      if (
        e.target instanceof Element &&
        e.target.closest("[data-canvas-navigation]") &&
        (e.key === "Delete" || e.key === "Backspace")
      )
        return;

      // Holding a shortcut must not fall through to browser zoom or navigation.
      if (e.repeat) {
        const modifierShortcut =
          (e.ctrlKey || e.metaKey) &&
          ["k", "z", "y", "a", "+", "=", "-", "0"].includes(e.key.toLowerCase());
        const selectionShortcut =
          (e.key === "Delete" || e.key === "Backspace") &&
          (selectedNodeIds.size > 0 || selectedNodeId);
        if (
          modifierShortcut ||
          selectionShortcut ||
          (e.shiftKey && ["Digit1", "Digit2"].includes(e.code))
        )
          e.preventDefault();
        return;
      }

      if (e.key === "Escape") {
        setSelectedNodeId(null);
        setSelectedNodeIds(new Set());
        draftEdgeRef.current = null;
        setDraftEdge(null);
        setSnappedHandle(null);
        setIsCycleDetected(false);
        setIsMobileDrawerOpen(false);
        setIsNavigatorOpen(false);
        setIsServicePaletteOpen(false);
        setFollowingUserId(null);
      } else if (isAIGenerating) {
        return;
      } else if (e.key === "?" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsShortcutsOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsNavigatorOpen((open) => !open);
      } else if (e.shiftKey && e.code === "Digit1") {
        e.preventDefault();
        handleFitView();
      } else if (e.shiftKey && e.code === "Digit2") {
        e.preventDefault();
        handleFitView(true);
      } else if ((e.ctrlKey || e.metaKey) && ["+", "=", "-", "0"].includes(e.key)) {
        e.preventDefault();
        handleZoom(e.key === "0" ? 1 : viewport.zoom * (e.key === "-" ? 1 / 1.2 : 1.2));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))
      ) {
        e.preventDefault();
        handleRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedNodeIds(new Set(nodes.map((n) => n.id)));
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "v" || e.key === "V")) {
        setActiveTool("select");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "h" || e.key === "H")) {
        setActiveTool("hand");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "n" || e.key === "N")) {
        handleAddNode();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedNodeIds.size > 0 || selectedNodeId) {
          e.preventDefault();
          handleDeleteSelectedNodes();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleAddNode,
    handleDeleteNode,
    handleDeleteSelectedNodes,
    handleRedo,
    handleUndo,
    isAIGenerating,
    nodes,
    selectedNodeId,
    selectedNodeIds,
    handleFitView,
    handleZoom,
    viewport.zoom,
  ]);

  // Linking & Port Click
  const handlePortClick = async (node: CanvasNode, handle: HandlePosition) => {
    const activeDraft = draftEdgeRef.current;
    if (!activeDraft) {
      const nextDraft = {
        sourceNode: node,
        sourceHandle: handle,
        currentPos: getNodeHandlePosition(node, handle),
      };
      draftEdgeRef.current = nextDraft;
      setDraftEdge(nextDraft);
      notify({ title: "Connection Started", message: "Choose a port on another milestone" });
      return;
    }

    if (activeDraft.sourceNode.id === node.id) {
      draftEdgeRef.current = null;
      setDraftEdge(null);
      setSnappedHandle(null);
      return;
    }

    const sourceNodeId = activeDraft.sourceNode.id;
    const targetNodeId = node.id;
    const sourceHandle = activeDraft.sourceHandle;
    const canConnect = canConnectMilestones(activeDraft.sourceNode, node, currentUser.id, isOwner);

    draftEdgeRef.current = null;
    setDraftEdge(null);
    setSnappedHandle(null);

    if (!canConnect) {
      notify({
        tone: "error",
        title: "Claim Required",
        message: "You must claim at least one of the milestone boxes to create a connection",
      });
      return;
    }

    // Check for circular dependency
    const architectureLink = [activeDraft.sourceNode, node].every(
      (item) => isServiceNode(item) || item.node_type === "group",
    );
    const cycle = !architectureLink && detectCycle(edges, { sourceNodeId, targetNodeId });
    if (cycle) {
      notify({
        tone: "error",
        title: "Circular Dependency",
        message: "Connecting these milestones would create a circular dependency loop",
      });
      return;
    }

    const exists = edges.some(
      (edge) => edge.source_node_id === sourceNodeId && edge.target_node_id === targetNodeId,
    );
    if (exists) {
      notify({
        title: "Already Connected",
        message: "These milestones already have a dependency wire",
      });
      return;
    }

    const targetHandle: HandlePosition =
      snappedHandle?.node.id === node.id
        ? snappedHandle.handle
        : handle !== "left"
          ? handle
          : getClosestHandleToPoint(node, activeDraft.currentPos);

    const edgeType: EdgeType = architectureLink ? "data_flow" : "dependency";

    // 0ms instant local insertion
    const clientEdgeId = `edge_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const optimisticEdge: CanvasEdge = {
      id: clientEdgeId,
      project_id: project.id,
      source_node_id: sourceNodeId,
      target_node_id: targetNodeId,
      source_handle: sourceHandle,
      target_handle: targetHandle,
      edge_type: edgeType,
    };

    const nextEdges = [...edges, optimisticEdge];
    setEdges(nextEdges);
    pushHistorySnapshot(nodes, nextEdges);
    canvasSounds.link();
    notify({
      title: "Connected!",
      message: architectureLink ? "Architecture data flow wire created" : "Dependency wire created",
    });
    if (localMode) return;
    broadcastEvent("edge:created", { edge: optimisticEdge });

    // Cache immediately in browser localStorage
    const cacheKey = `novastage:canvas:${project.id}:edges`;
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify(nextEdges));
    } catch (err) {
      console.warn("Failed to cache edges in localStorage:", err);
    }

    // Background persistence with success reconciliation & automatic rollback on error
    trackSave(() =>
      saveRequest("canvas", {
        action: "create_edge",
        source_node_id: sourceNodeId,
        target_node_id: targetNodeId,
        source_handle: sourceHandle,
        target_handle: targetHandle,
        edge_type: edgeType,
      }),
    )
      .then((data) => {
        const stored = data.edge as CanvasEdge | undefined;
        if (!stored) throw new Error("Failed to persist dependency wire");
        // Edge confirmed and persisted on server; collaborators still hold the temporary ID, so tell them.
        setEdges((prev) => prev.map((e) => (e.id === clientEdgeId ? stored : e)));
        edgesRef.current = edgesRef.current.map((e) => (e.id === clientEdgeId ? stored : e));
        broadcastEvent("edge:confirmed", { clientId: clientEdgeId, edge: stored });
        try {
          const currentCached = JSON.parse(
            window.localStorage.getItem(cacheKey) || "[]",
          ) as CanvasEdge[];
          const updatedCached = currentCached.map((e) => (e.id === clientEdgeId ? stored : e));
          window.localStorage.setItem(cacheKey, JSON.stringify(updatedCached));
        } catch {}
      })
      .catch((err) => {
        // Instant rollback on error
        setEdges((prev) => prev.filter((e) => e.id !== clientEdgeId));
        edgesRef.current = edgesRef.current.filter((e) => e.id !== clientEdgeId);
        try {
          const currentCached = JSON.parse(
            window.localStorage.getItem(cacheKey) || "[]",
          ) as CanvasEdge[];
          const rolledBack = currentCached.filter((e) => e.id !== clientEdgeId);
          window.localStorage.setItem(cacheKey, JSON.stringify(rolledBack));
        } catch {}
        broadcastEvent("edge:deleted", { edgeId: clientEdgeId });
        void reportSaveFailure("Connection Not Saved", err);
      });
  };

  const handleStartLink = (node: CanvasNode, handle: HandlePosition, e: React.PointerEvent) => {
    e.preventDefault();
    void handlePortClick(node, handle);
  };

  const handleUpdateEdge = async (
    edgeId: string,
    updates: { label: string; edge_type: EdgeType },
  ) => {
    const previous = edgesRef.current.find((edge) => edge.id === edgeId);
    if (localMode) {
      if (!previous) return;
      const updatedEdge: CanvasEdge = {
        ...previous,
        label: updates.label,
        edge_type: updates.edge_type,
      };
      const nextEdges = edgesRef.current.map((edge) => (edge.id === edgeId ? updatedEdge : edge));
      pushHistorySnapshot(nodesRef.current, nextEdges);
      setEdges(nextEdges);
      return;
    }
    const data = await trackSave(() =>
      saveRequest("canvas", { action: "update_edge", edge_id: edgeId, updates }),
    );
    const stored = data.edge as CanvasEdge | undefined;
    if (!stored) throw new Error("Unable to save connection");
    const nextEdges = edgesRef.current.map((edge) => (edge.id === edgeId ? stored : edge));
    if (previous) pushHistorySnapshot(nodesRef.current, nextEdges);
    setEdges(nextEdges);
    broadcastEvent("edge:updated", { edge: stored });
  };

  const handleDeleteEdge = async (edgeId: string) => {
    const edge = edges.find((e) => e.id === edgeId);
    if (edge && !localMode) {
      const src = nodes.find((n) => n.id === edge.source_node_id);
      const tgt = nodes.find((n) => n.id === edge.target_node_id);
      const canDelete =
        isOwner || src?.claimed_by === currentUser.id || tgt?.claimed_by === currentUser.id;
      if (!canDelete) {
        notify({
          tone: "error",
          title: "Action Denied",
          message: "You must claim a linked milestone box to remove this link",
        });
        return;
      }
    }

    const nextEdges = edges.filter((e) => e.id !== edgeId);
    setEdges(nextEdges);
    pushHistorySnapshot(nodes, nextEdges);
    canvasSounds.deleteNode();
    if (localMode) return;
    broadcastEvent("edge:deleted", { edgeId });

    // Cache updated edges in browser
    const cacheKey = `novastage:canvas:${project.id}:edges`;
    try {
      window.localStorage.setItem(cacheKey, JSON.stringify(nextEdges));
    } catch {}

    try {
      await trackSave(() => saveRequest("canvas", { action: "delete_edge", edge_id: edgeId }));
    } catch (e) {
      await reportSaveFailure("Connection Not Removed", e);
    }
  };

  const handleJumpToNode = (targetNodeId: string) => {
    const target = nodes.find((n) => n.id === targetNodeId);
    if (!target) return;

    setIsNotebookOpen(false);
    setIsReleasePulseOpen(false);
    setFollowingUserId(null);
    setIsMobileDrawerOpen(false);
    setSelectedNodeId(target.id);
    setSelectedNodeIds(new Set([target.id]));
    const area = getCanvasArea();
    setViewport(fitCanvasNodes([target], { ...area, rightInset: isMobile ? 0 : 420 }));
  };

  // Export handlers
  const handleExportMermaid = async () => {
    try {
      const markdown = exportToMermaid(nodes, edges);
      await navigator.clipboard.writeText(markdown);
      notify({
        title: "Mermaid Code Copied",
        message: "Copied Mermaid.js diagram definition to clipboard",
      });
    } catch {
      notify({
        title: "Clipboard unavailable",
        message: "Allow clipboard access or use JSON export to download the canvas.",
      });
    }
  };

  const handleExportJSON = () => {
    const data = {
      project: { id: project.id, name: effectiveProjectName, slug: project.slug },
      nodes,
      edges,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.slug}-roadmap.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify({ title: "Roadmap Exported", message: `Downloaded ${project.slug}-roadmap.json` });
  };

  const handleRenameLocalCanvas = (nextName: string) => {
    const sanitized = renameLocalCanvas(nextName);
    setLocalCanvasName(sanitized);
    notify({ title: "Canvas Renamed", message: `Saved as "${sanitized}" in your browser` });
  };

  const handleResetLocalCanvas = () => {
    clearLocalCanvas();
    nodesRef.current = [];
    edgesRef.current = [];
    historyRef.current = emptyHistory();
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setSelectedNodeIds(new Set());
    setLocalCanvasName("Untitled Canvas");
    syncHistoryFlags();
    notify({ title: "Local Canvas Cleared", message: "Started a fresh browser canvas." });
  };

  const toggleServicePalette = (provider: CloudProvider) => {
    setSelectedNodeId(null);
    setIsMobileDrawerOpen(false);
    setIsNavigatorOpen(false);
    setIsAIAssistantOpen(false);
    setIsNotebookOpen(false);
    setIsReleasePulseOpen(false);
    setServiceProvider(provider);
    setIsServicePaletteOpen((open) => serviceProvider !== provider || !open);
  };

  const milestoneNodes = nodes
    .filter((n) => !n.node_type || n.node_type === "milestone")
    .sort((a, b) => a.sort_order - b.sort_order);
  const milestoneIndex = new Map(milestoneNodes.map((node, index) => [node.id, index]));
  const completedCount = milestoneNodes.filter((n) =>
    n.checkpoints.length > 0
      ? n.checkpoints.every((c) => c.is_completed)
      : n.status === "completed",
  ).length;

  const isGuideVisible =
    (isGuideRequested || (isGuideAutoVisible && nodes.length > 0)) &&
    !isNavigatorOpen &&
    !isServicePaletteOpen &&
    !isAIAssistantOpen &&
    !isAIGenerating &&
    !(isMobile && selectedNode);

  if (isEvicted) {
    return (
      <div className="fixed inset-0 z-50 flex h-screen w-screen flex-col items-center justify-center bg-neutral-950 text-white">
        <div className="flex flex-col items-center gap-4 text-center px-4">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-neutral-900 border border-neutral-800 text-neutral-400">
            <Loader2 className="h-6 w-6 animate-spin text-neutral-300" />
          </div>
          <h2 className="text-lg font-semibold text-neutral-100">Access Revoked</h2>
          <p className="max-w-sm text-xs text-neutral-400">
            You have been removed from this project by the owner. Redirecting you to your projects
            workspace...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={setCanvasRootElement}
      className="canvas-workspace @container/controls relative h-full w-full overflow-hidden select-none"
    >
      {recoveryDraft && (
        <section
          data-canvas-ui
          role="status"
          aria-label="Canvas recovery"
          className="absolute left-1/2 top-20 z-40 w-[min(440px,calc(100%-24px))] -translate-x-1/2 rounded-2xl border border-amber-200 bg-white p-4 text-xs shadow-xl dark:border-amber-800 dark:bg-[#161d27]"
        >
          <p className="font-semibold">Unsaved draft available</p>
          <p className="mt-1 text-neutral-500 dark:text-neutral-300">
            {recoveryPersistent
              ? "Kept on this device for 7 days."
              : "Browser storage is unavailable. Download this draft before closing the tab."}{" "}
            Restore is available only while the shared canvas matches the draft’s starting point.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={isRecovering}
              onClick={() => void recoverDraft()}
              className="font-semibold text-emerald-600"
            >
              {isRecovering ? "Restoring…" : "Restore draft"}
            </button>
            <button
              type="button"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(recoveryDraft.canvas, null, 2)], {
                    type: "application/json",
                  }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = `${project.slug}-recovered-draft.json`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download draft
            </button>
            <button type="button" onClick={clearRecovery}>
              Dismiss
            </button>
          </div>
        </section>
      )}
      {/* Top Floating HUD with Follow Mode and Export */}
      <CanvasHud
        projectSlug={project.slug}
        projectName={effectiveProjectName}
        inviteCode={project.invite_code}
        isOwner={isOwner}
        localMode={localMode}
        onRenameProject={localMode ? handleRenameLocalCanvas : undefined}
        onResetCanvas={
          localMode && (nodes.length > 0 || edges.length > 0) ? handleResetLocalCanvas : undefined
        }
        onOpenMobileSidebar={onOpenMobileSidebar}
        totalNodes={milestoneNodes.length}
        completedNodes={completedCount}
        collaborators={collaborators}
        currentUserId={currentUser.id}
        networkStatus={networkStatus}
        latencyMs={latencyMs}
        saveIndicator={describeSave(saveState, networkStatus)}
        onSaveAction={(action) => {
          if (action === "dismiss") dispatchSave({ type: "dismissed" });
          else
            void resyncCanvasState().then((ok) => {
              if (!ok)
                notify({
                  tone: "error",
                  title: "Still offline",
                  message: "NovaStage couldn't be reached. Try again when your connection returns.",
                });
            });
        }}
        followingUserId={followingUserId}
        onToggleFollowUser={(uId) => setFollowingUserId((prev) => (prev === uId ? null : uId))}
        onExportMermaid={handleExportMermaid}
        onExportJSON={handleExportJSON}
        onCopyInvite={async () => {
          if (project.invite_code) {
            await navigator.clipboard.writeText(project.invite_code);
            notify({ title: "Invite Code Copied", message: project.invite_code });
          }
        }}
      />

      <CanvasNavigator
        onFocusSelection={selectedNodeIds.size > 0 ? () => handleFitView(true) : undefined}
        nodes={nodes}
        isOpen={isNavigatorOpen}
        onToggle={() => {
          setIsServicePaletteOpen(false);
          setIsNavigatorOpen((open) => !open);
        }}
        onClose={() => setIsNavigatorOpen(false)}
        onJumpToNode={handleJumpToNode}
      />

      {!nodes.length && !isAIGenerating && !isGuideVisible && (
        <section
          data-canvas-ui
          aria-label="Start your canvas"
          className="canvas-empty-state absolute inset-0 z-10 flex items-center justify-center px-5 pb-32 pt-28 pointer-events-none"
        >
          <div className="canvas-empty-card pointer-events-auto w-full max-w-lg rounded-3xl border border-neutral-200/80 bg-linear-to-br from-white via-white/95 to-emerald-50/80 p-6 text-center shadow-xl shadow-emerald-950/5 backdrop-blur-xl sm:p-8 dark:border-[#283548] dark:from-[#161d27] dark:via-[#161d27]/95 dark:to-[#1e2634]">
            <span className="mx-auto hidden md:grid h-14 w-14 place-items-center rounded-2xl border border-emerald-200/60 bg-emerald-50 shadow-sm dark:border-emerald-500/20 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <Sparkles className="h-5 w-5" />
            </span>
            <h2 className="mt-5 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-white">
              <span className="md:hidden">Start your canvas</span>
              <span className="hidden md:inline">Make room for your next idea</span>
            </h2>
            <p className="mt-2 text-sm leading-6 text-neutral-500 dark:text-neutral-300">
              Plan a milestone, map your cloud architecture, or let AI help you start.
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleAddNode()}
                className="flex min-h-11 flex-col items-center gap-2 rounded-xl border border-neutral-200 px-2 py-4 text-xs font-semibold text-neutral-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-[#283548] dark:text-white dark:hover:bg-[#1e2634]"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-100/70 dark:bg-emerald-500/10">
                  <Flag className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                </span>
                Add Milestone
                <span className="hidden text-[11px] font-normal leading-4 text-neutral-500 sm:block dark:text-neutral-400">
                  A step with checkpoints to tick off
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setServiceProvider("aws");
                  setIsServicePaletteOpen(true);
                }}
                className="flex min-h-11 flex-col items-center gap-2 rounded-xl border border-neutral-200 px-2 py-4 text-xs font-semibold text-neutral-700 hover:border-orange-400 hover:bg-orange-50 dark:border-[#283548] dark:text-white dark:hover:bg-[#1e2634]"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-100/70 dark:bg-orange-500/10">
                  <Box className="h-5 w-5 text-orange-500" />
                </span>
                AWS Services
                <span className="hidden text-[11px] font-normal leading-4 text-neutral-500 sm:block dark:text-neutral-400">
                  Place and connect architecture parts
                </span>
              </button>
              <button
                type="button"
                onClick={() => setIsAIAssistantOpen(true)}
                className="flex min-h-11 flex-col items-center gap-2 rounded-xl border border-neutral-200 px-2 py-4 text-xs font-semibold text-neutral-700 hover:border-violet-400 hover:bg-violet-50 dark:border-[#283548] dark:text-white dark:hover:bg-[#1e2634]"
              >
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-violet-100/70 dark:bg-violet-500/10">
                  <Sparkles className="h-5 w-5 text-violet-500 dark:text-violet-400" />
                </span>
                Ask AI
                <span className="hidden text-[11px] font-normal leading-4 text-neutral-500 sm:block dark:text-neutral-400">
                  Draft a workflow or AWS diagram
                </span>
              </button>
            </div>
            <p className="mt-6 border-t border-neutral-200/70 pt-4 text-[11px] leading-5 text-neutral-500 dark:border-[#283548] dark:text-neutral-300">
              <span className="md:hidden">
                Drag to pan · Pinch to zoom · Tap a card for details
              </span>
              <span className="hidden md:inline">
                Drag to select · Space to pan · Ctrl K to find
              </span>{" "}
              ·{" "}
              <button
                type="button"
                data-guide-trigger
                onClick={toggleGuide}
                className="font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 dark:text-emerald-400"
              >
                How it works
              </button>
            </p>
          </div>
        </section>
      )}

      {isGuideVisible && <CanvasGuide isTouch={isMobile} onClose={closeGuide} />}

      {aiChange && historyIndex === aiChange.index && !isAIGenerating && !draftEdge && (
        <CanvasChangeBanner
          label={aiChange.label}
          text={aiChange.text}
          onUndo={() => {
            handleUndo();
            setAiChange(null);
          }}
          onDismiss={() => setAiChange(null)}
        />
      )}

      {draftEdge && (
        <div
          data-canvas-ui
          role="status"
          className="pointer-events-auto absolute left-1/2 top-[7.25rem] z-30 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/95 py-1.5 pl-3 pr-1.5 text-xs text-emerald-900 shadow-lg backdrop-blur dark:border-emerald-500/40 dark:bg-[#10281f]/95 dark:text-emerald-100 sm:top-[5.5rem]"
        >
          <span className="min-w-0">
            Connecting from <strong className="font-semibold">{draftEdge.sourceNode.title}</strong>.
            Choose a dot on another card<span className="hidden sm:inline"> · Esc to cancel</span>
          </span>
          <button
            type="button"
            onClick={() => {
              draftEdgeRef.current = null;
              setDraftEdge(null);
              setSnappedHandle(null);
            }}
            className="h-11 shrink-0 rounded-lg px-3 font-semibold hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 sm:h-8 dark:hover:bg-emerald-500/20"
          >
            Cancel
          </button>
        </div>
      )}

      {selectedNodeIds.size > 1 && !isAIGenerating && (
        <div
          data-canvas-ui
          role="toolbar"
          aria-label="Selected items"
          className="absolute left-1/2 top-24 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-neutral-200 bg-white/95 p-1.5 text-neutral-600 shadow-lg backdrop-blur dark:border-[#283548] dark:bg-[#161d27]/95 dark:text-neutral-300"
        >
          <span className="whitespace-nowrap px-2 text-xs font-semibold">
            {selectedNodeIds.size} selected
          </span>
          <button
            type="button"
            aria-label="Fit selected items"
            title="Fit selection (Shift 2)"
            onClick={() => handleFitView(true)}
            className="grid h-10 w-10 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-[#1e2634]"
          >
            <Scan className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Delete selected items"
            onClick={handleDeleteSelectedNodes}
            className="grid h-10 w-10 place-items-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Deselect all items"
            onClick={() => {
              setSelectedNodeId(null);
              setSelectedNodeIds(new Set());
            }}
            className="grid h-10 w-10 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-[#1e2634]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Infinite Interactive Canvas Viewport with Marquee Selection */}
      <CanvasViewportContainer
        viewport={viewport}
        onViewportChange={(vp) => {
          setFollowingUserId(null); // Cancel follow mode when user manually pans/zooms
          setViewport(vp);
        }}
        activeTool={activeTool}
        allowHandToolClick={isMobile}
        isDraggingNode={Boolean(draggingNode)}
        selectionMarquee={selectionMarquee}
        onCanvasClick={(worldPos) => {
          if (isAIGenerating) return;
          if (isMobile && activeTool === "hand") {
            const hit = getCanvasNodeAtPoint(nodes, worldPos);
            setSelectedNodeId(hit?.id ?? null);
            setSelectedNodeIds(new Set(hit ? [hit.id] : []));
            setIsMobileDrawerOpen(false);
            setIsAIAssistantOpen(false);
            setIsNotebookOpen(false);
            setIsReleasePulseOpen(false);
            return;
          }
          if (activeTool === "add_node") {
            handleAddNode(worldPos);
            setActiveTool("select");
          } else if (draftEdgeRef.current) {
            draftEdgeRef.current = null;
            setDraftEdge(null);
            setSnappedHandle(null);
          } else {
            setSelectedNodeId(null);
            setSelectedNodeIds(new Set());
          }
        }}
        onPointerMove={handlePointerMove}
        onMarqueeStart={handleMarqueeStart}
        onMarqueeChange={handleMarqueeChange}
        onMarqueeEnd={handleMarqueeEnd}
      >
        {/* SVG Edge / Dependency Wire Layer with Magnetic Snap & Cycle Indicator */}
        <CanvasEdgeLayer
          edges={edges}
          nodes={nodes}
          draftEdge={draftEdge}
          onDeleteEdge={handleDeleteEdge}
          onUpdateEdge={handleUpdateEdge}
          currentUserId={currentUser.id}
          isOwner={isOwner}
          isCycleDetected={isCycleDetected}
          snappedHandle={snappedHandle}
        />

        {/* Canvas Nodes Layer: Groups in background, services and milestones on top */}
        {[...nodes]
          .sort((a, b) => {
            const getLayer = (n: CanvasNode) => {
              if (n.node_type === "group") {
                return n.group_metadata?.style === "vpc" ? 0 : 1;
              }
              return 2;
            };
            return getLayer(a) - getLayer(b);
          })
          .map((node) => (
            <CanvasNodeComponent
              key={node.id}
              node={node}
              stepIndex={milestoneIndex.get(node.id) ?? 0}
              isSelected={selectedNodeId === node.id}
              isMultiSelected={selectedNodeIds.has(node.id)}
              isLinking={Boolean(draftEdge)}
              currentUserId={currentUser.id}
              onSelect={(n, isShift) => {
                if (isAIGenerating) return;
                setIsAIAssistantOpen(false);
                setIsReleasePulseOpen(false);
                setIsServicePaletteOpen(false);
                const activeField = document.activeElement;
                if (
                  activeField instanceof HTMLElement &&
                  activeField.matches("input, textarea, select") &&
                  activeField.closest("[data-canvas-ui]")
                ) {
                  activeField.blur();
                }
                if (isShift) {
                  setSelectedNodeId(null);
                  setSelectedNodeIds((prev) => {
                    const copy = new Set(prev);
                    if (copy.has(n.id)) copy.delete(n.id);
                    else copy.add(n.id);
                    return copy;
                  });
                } else {
                  if (!selectedNodeIds.has(n.id)) {
                    setIsNotebookOpen(false);
                    setSelectedNodeId(n.id);
                    setSelectedNodeIds(new Set([n.id]));
                  } else {
                    setSelectedNodeId(n.id);
                  }
                }
              }}
              onDragStart={(n, e) => {
                if (isAIGenerating) return;
                if (activeTool === "hand") return;

                // If dragging a node that is part of multi-selection, drag all selected
                const dragIds = getDragNodeIds(
                  nodes,
                  selectedNodeIds.has(n.id) ? selectedNodeIds : new Set([n.id]),
                );
                const isBatch = dragIds.size > 1;
                const initPositions = new Map<string, { x: number; y: number }>();

                if (isBatch) {
                  for (const sId of dragIds) {
                    const sNode = nodes.find((item) => item.id === sId);
                    if (sNode) {
                      initPositions.set(sId, { x: sNode.position_x, y: sNode.position_y });
                    }
                  }
                }

                const nextDrag: DragState = {
                  nodeId: n.id,
                  startPos: { x: n.position_x, y: n.position_y },
                  pointerStartScreen: { x: e.clientX, y: e.clientY },
                  lastPosition: { x: n.position_x, y: n.position_y },
                  initialPositions: isBatch ? initPositions : undefined,
                  lastPositions: isBatch ? new Map(initPositions) : undefined,
                };
                draggingNodeRef.current = nextDrag;
                setDraggingNode(nextDrag);
              }}
              onDragEnd={handleDragEnd}
              onStartLink={(n, h, e) => {
                if (isAIGenerating) return;
                handleStartLink(n, h, e);
              }}
              onToggleCheckpoint={(cpId, nId, val) => {
                if (isAIGenerating) return;
                handleToggleCheckpoint(cpId, nId, val);
              }}
              onRequestClaim={(n) => {
                if (isAIGenerating) return;
                handleRequestClaim(n);
              }}
              onClaimNode={(nId) => {
                if (isAIGenerating) return;
                handleClaimNode(nId);
              }}
              onUpdateTitle={(nId, newTitle) => {
                void handleUpdateNode(nId, { title: newTitle }).catch(() => {});
              }}
              onUpdateAnnotation={(nodeId, content) => {
                void handleUpdateNode(nodeId, {
                  annotation_metadata: { ...node.annotation_metadata, content },
                }).catch(() => {});
              }}
              zoom={viewport.zoom}
              onResize={(nId, width, height) => {
                if (!isAIGenerating) void handleUpdateNode(nId, { width, height }).catch(() => {});
              }}
            />
          ))}

        {alignmentGuides.map((guide) => (
          <div
            key={guide.axis}
            aria-hidden="true"
            className="pointer-events-none absolute bg-emerald-500/60"
            style={
              guide.axis === "x"
                ? { left: guide.value, top: -100000, width: 1 / viewport.zoom, height: 200000 }
                : { top: guide.value, left: -100000, height: 1 / viewport.zoom, width: 200000 }
            }
          />
        ))}
        {/* Multiplayer Live Cursors */}
        <CanvasCursors collaborators={collaborators} currentUserId={currentUser.id} />
      </CanvasViewportContainer>

      <CanvasMinimap
        nodes={nodes}
        viewport={viewport}
        onViewportChange={(next) => {
          setFollowingUserId(null);
          setViewport(next);
        }}
        hasSidePanel={Boolean(selectedNode || isReleasePulseOpen || isNotebookOpen) && !isMobile}
      />

      {/* AI Generation Aura Overlay */}
      {isAIGenerating && (
        <CanvasAIAura
          generatingUserName={aiGeneratingUser}
          isAssistantOpen={isAIAssistantOpen}
          isExiting={isAuraExiting}
          onExitComplete={() => {
            setIsAIGenerating(false);
            setAiGeneratingUser(null);
            setIsAuraExiting(false);
          }}
        />
      )}

      {/* Mobile Quick Node Action Bar */}
      {selectedNode && isMobile && !isMobileDrawerOpen && (
        <CanvasMobileNodeBar
          node={selectedNode}
          stepIndex={milestoneIndex.get(selectedNodeId!) ?? 0}
          currentUserId={currentUser.id}
          localMode={localMode}
          onOpenDrawer={() => setIsMobileDrawerOpen(true)}
          onFocusNode={() => setViewport(fitCanvasNodes([selectedNode], getCanvasArea()))}
          onDeselect={() => setSelectedNodeId(null)}
          onClaimNode={handleClaimNode}
          onReleaseNode={handleReleaseNode}
          onRequestClaim={handleRequestClaim}
          onToggleCheckpoint={handleToggleCheckpoint}
        />
      )}

      {/* Slide-Out Right Milestone Detail Screen */}
      {selectedNode && (!isMobile || isMobileDrawerOpen) && (
        <CanvasDrawer
          node={selectedNode}
          allNodes={nodes}
          edges={edges}
          currentUserId={currentUser.id}
          isProjectOwner={isOwner}
          localMode={localMode}
          onClose={() => {
            if (isMobile) {
              setIsMobileDrawerOpen(false);
            } else {
              setSelectedNodeId(null);
            }
          }}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={(nodeId) => {
            setIsMobileDrawerOpen(false);
            handleDeleteNode(nodeId);
          }}
          onToggleCheckpoint={handleToggleCheckpoint}
          onAddCheckpoint={handleAddCheckpoint}
          onDeleteCheckpoint={handleDeleteCheckpoint}
          onClaimNode={handleClaimNode}
          onReleaseNode={handleReleaseNode}
          onRequestClaim={handleRequestClaim}
          onForceUnlock={handleForceUnlock}
          onJumpToNode={handleJumpToNode}
        />
      )}

      <div className="canvas-dock-position pointer-events-none absolute inset-x-0 z-20 flex justify-center px-3">
        <div className="relative min-w-0 max-w-full">
          <div className="pointer-events-auto">
            <CanvasDock
              auxiliaryControls={
                <>
                  <CanvasAIAssistant
                    projectId={project.id}
                    projectSlug={project.slug}
                    isGuest={localMode}
                    onExternalApplied={() => {
                      void resyncCanvasState();
                    }}
                    isOpen={isAIAssistantOpen}
                    portalContainer={canvasRootElement}
                    onToggle={() => {
                      setSelectedNodeId(null);
                      setIsMobileDrawerOpen(false);
                      setIsServicePaletteOpen(false);
                      setIsNavigatorOpen(false);
                      setIsNotebookOpen(false);
                      setIsReleasePulseOpen(false);
                      setIsAIAssistantOpen((prev) => !prev);
                    }}
                    onClose={() => setIsAIAssistantOpen(false)}
                    requestsRemaining={aiRequestsRemaining}
                    maxRequests={maxAiRequests}
                    userPlan={userPlan}
                    existingNodes={nodes}
                    onReloadCanvas={() => {
                      void resyncCanvasState();
                    }}
                    onSubmitPrompt={handleGenerateAIWorkflow}
                  />

                  <CanvasNotebook
                    portalContainer={canvasRootElement}
                    projectId={project.id}
                    isOpen={isNotebookOpen}
                    onToggle={() => {
                      setSelectedNodeId(null);
                      setIsAIAssistantOpen(false);
                      setIsReleasePulseOpen(false);
                      setIsNotebookOpen((open) => !open);
                    }}
                    onClose={() => setIsNotebookOpen(false)}
                  />
                </>
              }
              isBusy={isAIGenerating}
              activeTool={activeTool}
              onSelectTool={setActiveTool}
              viewport={viewport}
              onZoomIn={() => handleZoom(viewport.zoom * 1.2)}
              onZoomOut={() => handleZoom(viewport.zoom / 1.2)}
              onResetZoom={() => handleZoom(1)}
              onFitView={() => handleFitView()}
              diagramTools={
                diagrams.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                        Fit to diagram
                      </span>
                      {diagrams.length <= 100 && (isOwner || localMode) && (
                        <button
                          type="button"
                          onClick={arrangeCanvas}
                          disabled={
                            isAIGenerating ||
                            saveState.pending > 0 ||
                            !!saveState.diverged ||
                            nodes.some((n) => n.claimed_by && n.claimed_by !== currentUser.id)
                          }
                          className="rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white hover:bg-emerald-700"
                        >
                          Arrange diagrams
                        </button>
                      )}
                    </div>
                    <div className="max-h-36 overflow-auto rounded-xl border border-neutral-200 dark:border-[#283548]">
                      {diagrams.map((part) => (
                        <button
                          key={part.nodes[0].id}
                          type="button"
                          title={part.title}
                          onClick={() => {
                            setFollowingUserId(null);
                            setViewport(fitCanvasNodes(part.nodes, getCanvasArea()));
                          }}
                          className="flex w-full items-center justify-between gap-3 px-3 text-left text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#283548]"
                        >
                          <span className="truncate">{part.title}</span>
                          <span className="shrink-0 text-neutral-500 dark:text-neutral-400">
                            {part.nodes.length} cards
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              }
              onAddNode={() => handleAddNode()}
              snapGrid={snapGrid}
              onToggleSnapGrid={() => setSnapGrid((v) => !v)}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onOpenShortcuts={() => setIsShortcutsOpen(true)}
              onOpenGuide={toggleGuide}
              isGuideOpen={isGuideVisible}
              isReleasePulseOpen={isReleasePulseOpen}
              onToggleReleasePulse={() => {
                setSelectedNodeId(null);
                setIsAIAssistantOpen(false);
                setIsNotebookOpen(false);
                setIsReleasePulseOpen((open) => !open);
              }}
              onToggleGoogleCloudPalette={() => toggleServicePalette("gcp")}
              onToggleServicePalette={() => toggleServicePalette("aws")}
              onAddGroup={() => handleAddGroup()}
            />
          </div>
        </div>
      </div>

      {/* Cloud service palette */}
      <CanvasServicePalette
        key={serviceProvider}
        provider={serviceProvider}
        isOpen={isServicePaletteOpen}
        onClose={() => setIsServicePaletteOpen(false)}
        onAddService={(serviceId) => handleAddCloudService(serviceProvider, serviceId)}
      />

      {isReleasePulseOpen && (
        <CanvasReleasePulse
          portalContainer={canvasRootElement}
          nodes={nodes}
          edges={edges}
          onClose={() => setIsReleasePulseOpen(false)}
          onJumpToNode={(nodeId) => {
            setIsReleasePulseOpen(false);
            handleJumpToNode(nodeId);
          }}
        />
      )}

      {aiPreview && (
        <CanvasAIReview
          preview={aiPreview}
          existingNodes={nodes}
          onApply={() => resolveAIPreview(true)}
          onDismiss={() => resolveAIPreview(false)}
        />
      )}

      {/* Realtime Claim Handoff Modal Prompt */}
      {isShortcutsOpen && <CanvasShortcuts onClose={() => setIsShortcutsOpen(false)} />}
      <CanvasClaimModal pendingRequest={incomingClaimModal} onResolve={handleResolveClaimRequest} />
    </div>
  );
}
