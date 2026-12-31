import { NextRequest, NextResponse } from "next/server";
import { requireCanvasAccess, type CanvasRouteContext } from "@/lib/canvas/access";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { executeAIPipeline } from "@/lib/ai/pipeline";
import { CanvasAIContext, isAIGenerationMode } from "@/lib/ai/types";
import { resolveGenerationOperation } from "@/lib/ai/orchestration";
import { getServiceMetadata } from "@/lib/canvas/cloud-services";
import { getProjectCanvasData } from "@/lib/canvas/server";
import { canvasFingerprint, createCanvasPreview } from "@/lib/canvas/ai-preview";
import { getAiRequestLimit } from "@/lib/plans";

export const maxDuration = 120;

export async function POST(request: NextRequest, context: CanvasRouteContext) {
  let projectToUnlock: string | null = null;
  let quotaConsumed = false;

  try {
    const access = await requireCanvasAccess(context);
    if (access.response) return access.response;
    const { session, project } = access;

    const body = await request.json().catch(() => ({}));
    if (body.action === "apply_preview") {
      const supabase = await createClient();
      const { data: lock, error: lockError } = await supabase.rpc("acquire_project_ai_lock", {
        p_project_id: project.id,
      });
      if (lockError || !lock?.success)
        return NextResponse.json(
          {
            error: "COLLISION_LOCKED",
            message: "Another generation is active. Try applying this preview again shortly.",
          },
          { status: 409 },
        );
      projectToUnlock = project.id;
      const { error } = await createAdminClient().rpc("accept_canvas_ai_preview", {
        p_preview_id: body.id,
        p_project_id: project.id,
        p_user_id: session.user.id,
      });
      if (error)
        return NextResponse.json(
          {
            error: "PREVIEW_STALE",
            message:
              "This preview expired or the canvas changed. Generate a new preview; nothing was applied.",
          },
          { status: 409 },
        );
      const saved = await getProjectCanvasData(project.id);
      return NextResponse.json({ success: true, ...saved });
    }
    if (body.action === "dismiss_preview") {
      const { error } = await createAdminClient()
        .from("canvas_ai_previews")
        .delete()
        .eq("id", body.id)
        .eq("project_id", project.id)
        .eq("user_id", session.user.id);
      return NextResponse.json({ success: !error }, { status: error ? 500 : 200 });
    }
    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
    const mode = body?.mode ?? "workflow";
    if (!isAIGenerationMode(mode)) {
      return NextResponse.json(
        { error: "Choose Workflow, AWS Architecture or Google Cloud Architecture." },
        { status: 400 },
      );
    }

    if (!prompt) {
      return NextResponse.json(
        { error: "Prompt is required to generate or update a workflow" },
        { status: 400 },
      );
    }

    const supabase = await createClient();

    // 1. Acquire Project AI Generation Collision Lock
    const { data: lockResult, error: lockErr } = await supabase.rpc("acquire_project_ai_lock", {
      p_project_id: project.id,
    });

    if (lockErr) {
      console.error("Lock RPC error:", lockErr);
      return NextResponse.json(
        { error: "Failed to verify project AI availability" },
        { status: 500 },
      );
    }

    if (lockResult && !lockResult.success) {
      return NextResponse.json(
        {
          error: "COLLISION_LOCKED",
          message:
            lockResult.error ||
            "Another collaborator is currently using AI for this project. Please wait.",
          generatingUser: lockResult.generating_user || "A collaborator",
        },
        { status: 409 },
      );
    }

    // Set lock tracking for cleanup in finally block
    projectToUnlock = project.id;

    // 2. Resolve user's subscription tier and dynamic quota limit
    const userPlan =
      (session.profile?.plan as string) || (session.user.user_metadata?.plan as string) || "free";

    const maxAiRequests = getAiRequestLimit(userPlan);

    let quotaResult: {
      success: boolean;
      error?: string;
      requests_used?: number;
      requests_remaining?: number;
    } | null = null;

    const { data: rpcData, error: quotaErr } = await supabase.rpc("consume_user_ai_quota");

    if (!quotaErr && rpcData?.success) {
      quotaResult = rpcData;
    } else if (
      !quotaErr &&
      rpcData &&
      !rpcData.success &&
      (rpcData.requests_used ?? 10) >= maxAiRequests
    ) {
      return NextResponse.json(
        {
          error: "QUOTA_EXCEEDED",
          message:
            rpcData.error ||
            `You have reached your limit of ${maxAiRequests} AI workflow requests.`,
          requests_used: rpcData.requests_used ?? maxAiRequests,
          requests_remaining: 0,
          max_requests: maxAiRequests,
        },
        { status: 403 },
      );
    } else {
      // Robust tier-aware quota check: check profiles count directly
      try {
        const adminClient = createAdminClient();
        const { data: currentProfile } = await adminClient
          .from("profiles")
          .select("ai_requests_count")
          .eq("id", session.user.id)
          .maybeSingle();

        const currentUsed = currentProfile?.ai_requests_count ?? 0;
        if (currentUsed >= maxAiRequests) {
          return NextResponse.json(
            {
              error: "QUOTA_EXCEEDED",
              message: `You have reached your limit of ${maxAiRequests} AI workflow requests.`,
              requests_used: currentUsed,
              requests_remaining: 0,
              max_requests: maxAiRequests,
            },
            { status: 403 },
          );
        }

        await adminClient
          .from("profiles")
          .update({
            ai_requests_count: currentUsed + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("id", session.user.id);

        quotaResult = {
          success: true,
          requests_used: currentUsed + 1,
          requests_remaining: Math.max(0, maxAiRequests - (currentUsed + 1)),
        };
      } catch (adminErr) {
        if (!quotaErr && rpcData && !rpcData.success) {
          return NextResponse.json(
            {
              error: "QUOTA_EXCEEDED",
              message:
                rpcData.error ||
                `You have reached your limit of ${maxAiRequests} AI workflow requests.`,
              requests_used: rpcData.requests_used ?? maxAiRequests,
              requests_remaining: 0,
              max_requests: maxAiRequests,
            },
            { status: 403 },
          );
        }
        throw adminErr;
      }
    }

    if (quotaResult && !quotaResult.success) {
      return NextResponse.json(
        {
          error: "QUOTA_EXCEEDED",
          message:
            quotaResult.error ||
            `You have reached your limit of ${maxAiRequests} AI workflow requests.`,
          requests_used: quotaResult.requests_used ?? maxAiRequests,
          requests_remaining: quotaResult.requests_remaining ?? 0,
          max_requests: maxAiRequests,
        },
        { status: 403 },
      );
    }

    quotaConsumed = true;

    // 3. Load current canvas graph state to provide as context
    const baseline = await canvasFingerprint(project.id);
    const currentCanvasData = await getProjectCanvasData(project.id);
    const operation = resolveGenerationOperation(
      mode,
      prompt,
      currentCanvasData.nodes,
      body?.operation,
    );
    const serviceType = mode === "gcp_architecture" ? "gcp_service" : "aws_service";
    const architectureNodeIds = new Set<string>();
    const byId = new Map(currentCanvasData.nodes.map((n) => [n.id, n]));
    for (const node of currentCanvasData.nodes) {
      if (node.node_type !== serviceType) continue;
      architectureNodeIds.add(node.id);
      let parent = node.parent_group_id;
      while (
        parent &&
        !architectureNodeIds.has(parent) &&
        byId.get(parent)?.node_type === "group"
      ) {
        architectureNodeIds.add(parent);
        parent = byId.get(parent)?.parent_group_id;
      }
    }
    const aiContext: CanvasAIContext = {
      existingMilestones: currentCanvasData.nodes
        .filter((node) => !node.node_type || node.node_type === "milestone")
        .map((n, idx) => ({
          id: n.id,
          order: n.sort_order ?? idx,
          title: n.title,
          description: n.description,
          color: n.color,
          status: n.status,
          checkpoints: (n.checkpoints || []).map((cp) => ({
            id: cp.id,
            title: cp.title,
            is_completed: cp.is_completed,
            sort_order: cp.sort_order,
          })),
        })),
      existingEdges: currentCanvasData.edges
        .filter((edge) => {
          const source = currentCanvasData.nodes.find((node) => node.id === edge.source_node_id);
          const target = currentCanvasData.nodes.find((node) => node.id === edge.target_node_id);
          return (
            (!source?.node_type || source.node_type === "milestone") &&
            (!target?.node_type || target.node_type === "milestone")
          );
        })
        .map((e) => ({
          id: e.id,
          sourceId: e.source_node_id,
          label: e.label,
          targetId: e.target_node_id,
        })),
      existingServiceNodes: currentCanvasData.nodes
        .filter((node) => node.node_type === serviceType && getServiceMetadata(node))
        .map((node) => ({
          id: node.id,
          serviceId: getServiceMetadata(node)!.serviceId,
          name: node.title,
          description: node.description,
          region: getServiceMetadata(node)!.region,
          config: getServiceMetadata(node)!.config,
          parentGroupId: node.parent_group_id,
        })),
      existingGroups: currentCanvasData.nodes
        .filter(
          (node) =>
            architectureNodeIds.has(node.id) && node.node_type === "group" && node.group_metadata,
        )
        .map((node) => ({
          id: node.id,
          label: node.group_metadata!.label,
          style: node.group_metadata!.style,
          childNodeIds: node.group_metadata!.childNodeIds.filter((id) =>
            architectureNodeIds.has(id),
          ),
          parentGroupId: node.parent_group_id,
        })),
      existingDataFlowEdges: currentCanvasData.edges
        .filter(
          (edge) =>
            architectureNodeIds.has(edge.source_node_id) &&
            architectureNodeIds.has(edge.target_node_id),
        )
        .map((edge) => ({
          id: edge.id,
          sourceId: edge.source_node_id,
          targetId: edge.target_node_id,
          edgeType: edge.edge_type,
          label: edge.label,
        })),
      operation,
    };

    // 4. Call Multi-Phase AI Pipeline to generate or update structured DAG workflow
    let workflowResult;
    try {
      workflowResult = await executeAIPipeline(prompt, mode, aiContext, {
        plan: userPlan,
        operation,
      });
    } catch (aiErr: unknown) {
      console.error("Gemini AI Processing failed:", aiErr);

      // Rollback consumed quota on AI API failure
      if (quotaConsumed) {
        await supabase.rpc("restore_user_ai_quota");
        quotaConsumed = false;
      }

      const errMsg = aiErr instanceof Error ? aiErr.message : "Failed to process workflow with AI";
      return NextResponse.json({ error: "AI_GENERATION_FAILED", message: errMsg }, { status: 502 });
    }

    const preview = await createCanvasPreview(
      project.id,
      session.user.id,
      mode,
      workflowResult,
      currentCanvasData.nodes,
      baseline,
    );

    return NextResponse.json({
      success: true,
      intent: workflowResult.intent,
      mode: workflowResult.mode,
      operation,
      summary: workflowResult.summary,
      preview,
      nodes: currentCanvasData.nodes,
      edges: currentCanvasData.edges,
      requests_used: quotaResult?.requests_used ?? 1,
      requests_remaining: quotaResult?.requests_remaining ?? 0,
    });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Internal Server Error";
    console.error("AI Workflow route error:", err);

    // Rollback quota if error happened after consumption
    if (quotaConsumed) {
      try {
        const supabase = await createClient();
        await supabase.rpc("restore_user_ai_quota");
      } catch (restoreErr) {
        console.error("Failed to restore AI quota on error:", restoreErr);
      }
    }

    return NextResponse.json({ error: errorMsg }, { status: 500 });
  } finally {
    // 6. Always release project lock when done
    if (projectToUnlock) {
      try {
        const supabase = await createClient();
        await supabase.rpc("release_project_ai_lock", {
          p_project_id: projectToUnlock,
        });
      } catch (releaseErr) {
        console.error("Failed to release AI lock on complete:", releaseErr);
      }
    }
  }
}

export async function GET(_request: NextRequest, context: CanvasRouteContext) {
  const access = await requireCanvasAccess(context, 403);
  if (access.response) return access.response;
  const { session, project } = access;
  const { data, error } = await createAdminClient()
    .from("canvas_ai_previews")
    .select("id,graph,summary,expires_at")
    .eq("project_id", project.id)
    .eq("user_id", session.user.id)
    .is("applied_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Unable to load AI preview" }, { status: 503 });
  return NextResponse.json(
    {
      preview: data
        ? { id: data.id, ...data.graph, expiresAt: data.expires_at, summary: data.summary }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
