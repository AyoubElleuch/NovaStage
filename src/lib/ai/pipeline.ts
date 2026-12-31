import {
  CanvasAIContext,
  AIWorkflowResult,
  AIGenerationMode,
  AIGenerationOperation,
  isAIGenerationMode,
} from "./types";

import { generateDeepWorkflow } from "./phases/generate";
import { generateCloudArchitecture } from "./phases/generate-cloud";
import { validateAndRepairWorkflow } from "./phases/validate";
import { assertSemanticGraph } from "./semantic-graph";

export * from "./types";

export async function executeAIPipeline(
  prompt: string,
  mode: AIGenerationMode = "workflow",
  context?: CanvasAIContext,
  options?: { plan?: string; operation?: AIGenerationOperation },
): Promise<AIWorkflowResult> {
  if (!isAIGenerationMode(mode))
    throw new Error("Choose Workflow, AWS Architecture or Google Cloud Architecture.");
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    throw new Error("Prompt cannot be empty");
  }

  const pipelineContext = context
    ? { ...context, operation: options?.operation || context.operation }
    : context;

  // One graph request, with a single correction pass for invalid drafts.
  let rawWorkflow: AIWorkflowResult;
  switch (mode) {
    case "gcp_architecture":
    case "aws_architecture":
      rawWorkflow = await generateCloudArchitecture(cleanPrompt, undefined, pipelineContext, mode);
      break;
    case "workflow":
    default:
      rawWorkflow = await generateDeepWorkflow(cleanPrompt, undefined, pipelineContext);
      break;
  }

  // Phase 3: Validate the selected mode, then normalize without changing meaning.
  assertSemanticGraph(rawWorkflow, mode);
  const { workflow: validatedWorkflow, report } = validateAndRepairWorkflow(rawWorkflow);

  if (process.env.NODE_ENV !== "production") {
    console.log(
      `[AI Pipeline] Mode: ${mode}. Generated ${validatedWorkflow.milestones.length} milestones, ` +
        `${validatedWorkflow.serviceNodes?.length ?? 0} service nodes, ` +
        `${validatedWorkflow.edges.length} edges. Validation report:`,
      report,
    );
  }

  return validatedWorkflow;
}
