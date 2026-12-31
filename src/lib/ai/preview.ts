import type { AIGenerationMode, AIGenerationOperation } from "./types";
import type { CanvasNode } from "@/lib/canvas/types";
import { resolveGenerationOperation } from "./orchestration";

// Keep the toggle stable while typing, even if a prompt contains "new".
export function previewGeneration(input: {
  mode: AIGenerationMode;
  nodes: Pick<CanvasNode, "node_type">[];
  chosenOperation?: AIGenerationOperation | null;
}) {
  const fallback = resolveGenerationOperation(input.mode, "", input.nodes);
  const canChooseOperation = fallback === "update";
  return {
    canChooseOperation,
    operation: canChooseOperation && input.chosenOperation ? input.chosenOperation : fallback,
  };
}
