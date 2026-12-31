import catalog from "@/lib/canvas/gcp-catalog.json";
import aws from "@/lib/canvas/aws-catalog.json";
import { EDGE_TYPES } from "@/lib/canvas/types";
import { formatDecompositionContext } from "../prompts/decomposition-context";
/**
 * Shared cloud architecture generation. */

import { CanvasAIContext, AIWorkflowResult, PromptDecomposition } from "../types";
import { buildAWSGenerationSystemInstruction } from "../prompts/system-generate-aws";
import { callGemini } from "../gemini";
import {
  evaluateArchitectureQuality,
  hasUsableArchitecture,
  normalizeArchitectureResult,
} from "../architecture-quality";

export const CLOUD_SCHEMA = {
  type: "OBJECT",
  properties: {
    intent: {
      type: "STRING",
      enum: ["create_pipeline", "update_pipeline", "create_parallel"],
    },
    summary: { type: "STRING" },
    serviceNodes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          tempId: { type: "STRING" },
          serviceId: { type: "STRING" },
          name: { type: "STRING" },
          description: { type: "STRING" },
          region: { type: "STRING" },
          configEntries: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                key: { type: "STRING" },
                value: { type: "STRING" },
              },
              required: ["key", "value"],
            },
          },
          parentGroupTempId: { type: "STRING" },
        },
        required: ["tempId", "serviceId"],
      },
    },
    groups: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          tempId: { type: "STRING" },
          label: { type: "STRING" },
          style: {
            type: "STRING",
            enum: ["vpc", "subnet", "region", "availability_zone", "custom"],
          },
          childTempIds: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
          parentGroupTempId: { type: "STRING" },
        },
        required: ["tempId", "label", "style", "childTempIds"],
      },
    },
    dataFlowEdges: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          fromId: { type: "STRING" },
          toId: { type: "STRING" },
          edgeType: { type: "STRING", enum: EDGE_TYPES.filter((type) => type !== "dependency") },
          label: { type: "STRING" },
          protocol: { type: "STRING" },
        },
        required: ["fromId", "toId", "edgeType", "label"],
      },
    },
    deletedServiceNodeIds: { type: "ARRAY", items: { type: "STRING" } },
    deletedGroupIds: { type: "ARRAY", items: { type: "STRING" } },
  },
  required: ["intent", "summary", "serviceNodes", "groups", "dataFlowEdges"],
};

/**
 * Generate cloud architecture with Gemini
 */
export async function generateCloudArchitecture(
  prompt: string,
  decomposition?: PromptDecomposition,
  context?: CanvasAIContext,
  mode: "aws_architecture" | "gcp_architecture" = "aws_architecture",
): Promise<AIWorkflowResult> {
  const google = mode === "gcp_architecture";
  const provider = google ? "Google Cloud" : "AWS";
  const systemInstruction =
    (google
      ? "Design a Google Cloud architecture. Use project and workload groups (custom), regions and actual VPC/subnet boundaries where applicable. Keep managed APIs outside subnets. Use configEntries for concrete runtime, scaling and resilience settings. The application owns all layout."
      : buildAWSGenerationSystemInstruction(prompt, decomposition)) +
    "\nUse only these serviceId keys: " +
    (google ? catalog : aws).services.map((s) => s.id).join(", ") +
    "\nUse unique tempIds. Omit id on additions. Include only direct children in each group. Label each edge with action or payload and protocol. Show parallel paths, failures, retries and distinct trust or deployment boundaries when relevant. Cover every requested component, keep simple requests small. Empty arrays are valid for unused fields.";
  const contextDescription =
    context?.operation === "update"
      ? "Existing " +
        provider +
        " resources (retain UUIDs): " +
        JSON.stringify({
          services: context.existingServiceNodes,
          groups: context.existingGroups,
          flows: context.existingDataFlowEdges,
        })
      : "Create a new " + provider + " diagram.";
  const decompositionContext = formatDecompositionContext(decomposition);

  const userPromptText =
    `${contextDescription}${decompositionContext}\n\nUser Request: "${prompt}"\n\n` +
    (context?.operation === "update"
      ? "Return the complete desired cloud topology after the update. Preserve each retained resource's exact UUID in both id and tempId. Use new_* tempIds only for additions, and list explicit removals in deletedServiceNodeIds/deletedGroupIds."
      : "Create a distinct new architecture. Do not reuse IDs from existing canvas resources.");

  let result = await callGemini<AIWorkflowResult>(userPromptText, CLOUD_SCHEMA, {
    systemInstruction,
    temperature: 0.2,
  });
  result = normalizeArchitectureResult(
    result && {
      ...result,
      mode,
      intent: context?.operation === "update" ? "update_pipeline" : "create_pipeline",
    },
  );
  let quality = evaluateArchitectureQuality(result, prompt, decomposition);
  if (!quality.ok) {
    result = await callGemini<AIWorkflowResult>(
      `${userPromptText}\n\nThe previous draft was rejected for these reasons:\n- ${quality.issues.join("\n- ")}\nRegenerate the complete topology and correct every issue.`,
      CLOUD_SCHEMA,
      { systemInstruction, temperature: 0.15 },
    );
    result = normalizeArchitectureResult(
      result && {
        ...result,
        mode,
        intent: context?.operation === "update" ? "update_pipeline" : "create_pipeline",
      },
    );
    quality = evaluateArchitectureQuality(result, prompt, decomposition);
  }

  if (hasUsableArchitecture(result)) {
    if (!quality.ok) {
      console.warn(
        "[AI Pipeline] Accepting a usable cloud topology after quality retry:",
        quality.issues,
      );
    }
    return {
      ...result,
      intent: context?.operation === "update" ? "update_pipeline" : "create_pipeline",
      mode,
      milestones: [],
      edges: [],
      decomposition,
    };
  }

  throw new Error(
    "The AI provider did not return a valid cloud topology. No canvas changes were applied; please retry.",
  );
}
