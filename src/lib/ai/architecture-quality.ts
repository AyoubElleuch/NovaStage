import { getGCPService } from "../canvas/cloud-services";
import type { AIWorkflowResult, PromptDecomposition } from "./types";
import { getAWSServiceDefinition, normalizeAWSServiceId } from "@/lib/canvas/aws-catalog-lookup";
import { architectureTopologyIssues, normalizeArchitectureTopology } from "./architecture-topology";
import { assertSemanticGraph } from "./semantic-graph";

export interface ArchitectureQualityResult {
  ok: boolean;
  issues: string[];
}

export function normalizeArchitectureResult(
  result: AIWorkflowResult | null,
): AIWorkflowResult | null {
  if (!result) return null;
  const normalized: AIWorkflowResult = {
    ...result,
    // Architecture wire schema omits workflow-only arrays.
    milestones: result.milestones ?? [],
    edges: result.edges ?? [],
    serviceNodes: (result.serviceNodes || []).map((service) => {
      const entries = Array.isArray(service.configEntries)
        ? service.configEntries.filter((entry) => entry?.key?.trim())
        : [];
      const entryConfig = Object.fromEntries(
        entries.map((entry) => [entry.key.trim(), String(entry.value ?? "")]),
      );
      const existingConfig = service.config && !Array.isArray(service.config) ? service.config : {};
      return {
        ...service,
        serviceId:
          result.mode === "gcp_architecture"
            ? service.serviceId.trim().toLowerCase()
            : normalizeAWSServiceId(service.serviceId),
        config: { ...entryConfig, ...existingConfig },
        configEntries: undefined,
      };
    }),
  };
  // Preserve invalid topology for the bounded correction attempt; never erase evidence.
  return architectureTopologyIssues(normalized).length
    ? normalized
    : normalizeArchitectureTopology(normalized);
}

/** Rejects shallow/generic topology drafts before they can mutate the canvas. */
export function evaluateArchitectureQuality(
  result: AIWorkflowResult | null,
  prompt: string,
  decomposition?: PromptDecomposition,
): ArchitectureQualityResult {
  if (!result) return { ok: false, issues: ["No structured topology was returned"] };

  const services = result.serviceNodes || [];
  const groups = result.groups || [];
  const edges = result.dataFlowEdges || [];
  const explicitlySmall = /\b(minimal|tiny|simple|static|proof of concept|poc|prototype)\b/i.test(
    prompt,
  );
  const complex =
    !explicitlySmall &&
    result.intent !== "update_pipeline" &&
    (/\b(production|complex|enterprise|multi-region|highly available|advanced)\b/i.test(prompt) ||
      decomposition?.complexityTier === "enterprise");
  const minimumServices = complex ? 6 : 1;
  const issues: string[] = architectureTopologyIssues(result);
  try {
    assertSemanticGraph(
      { ...result, mode: result.mode || "aws_architecture" },
      result.mode || "aws_architecture",
    );
  } catch (error) {
    issues.push(error instanceof Error ? error.message : "Invalid architecture");
  }

  if (services.length < minimumServices) {
    issues.push(
      `Only ${services.length} services were provided; at least ${minimumServices} purposeful services are required`,
    );
  }
  const unknownServices = services.filter((service) =>
    result.mode === "gcp_architecture"
      ? !getGCPService(service.serviceId)
      : !getAWSServiceDefinition(normalizeAWSServiceId(service.serviceId)),
  );
  if (unknownServices.length > 0) {
    issues.push(
      `Unknown cloud service IDs: ${unknownServices.map((service) => service.serviceId).join(", ")}`,
    );
  }
  const minimumEdges = Math.max(services.length - 1, 0);
  if (edges.length < minimumEdges) {
    issues.push(
      `Only ${edges.length} connections were provided; the service data paths are incomplete`,
    );
  }
  const configured = services.filter(
    (service) => service.config && Object.keys(service.config).length >= 2,
  ).length;
  if (complex && !groups.length)
    issues.push("Group related services by responsibility or deployment boundary.");
  if (edges.some((edge) => !edge.label?.trim()))
    issues.push("Name each flow with its payload or action.");
  if (complex && services.length > 0 && configured / services.length < 0.5) {
    issues.push("Fewer than half of the services include concrete operational configuration");
  }
  const vpcHosted =
    result.mode !== "gcp_architecture" &&
    services.some((service) =>
      ["ec2", "ecs", "eks", "fargate", "rds", "aurora", "elasticache", "elb"].includes(
        normalizeAWSServiceId(service.serviceId),
      ),
    );
  if (vpcHosted && !groups.some((group) => group.style === "vpc")) {
    issues.push("VPC-hosted services were returned without a VPC boundary");
  }

  return { ok: issues.length === 0, issues };
}

/** Minimum safety bar after the quality-improvement retry. */
export function hasUsableArchitecture(result: AIWorkflowResult | null): result is AIWorkflowResult {
  if (
    !result ||
    !Array.isArray(result.serviceNodes) ||
    !Array.isArray(result.groups) ||
    !Array.isArray(result.dataFlowEdges)
  ) {
    return false;
  }
  try {
    assertSemanticGraph({ ...result, mode: result.mode || "aws_architecture" });
  } catch {
    return false;
  }
  const serviceIds = new Set(result.serviceNodes.map((service) => service.tempId).filter(Boolean));
  const groupIds = new Set(result.groups.map((group) => group.tempId).filter(Boolean));
  const resourceIds = new Set([...serviceIds, ...groupIds]);
  const validEdges = result.dataFlowEdges.filter(
    (edge) =>
      edge.fromId &&
      edge.toId &&
      edge.fromId !== edge.toId &&
      resourceIds.has(edge.fromId) &&
      resourceIds.has(edge.toId),
  );

  return (
    serviceIds.size >= 1 &&
    architectureTopologyIssues(result).length === 0 &&
    result.serviceNodes.every((service) =>
      Boolean(
        result.mode === "gcp_architecture"
          ? getGCPService(service.serviceId)
          : getAWSServiceDefinition(service.serviceId),
      ),
    ) &&
    (serviceIds.size === 1 || validEdges.length >= Math.min(2, serviceIds.size - 1))
  );
}
