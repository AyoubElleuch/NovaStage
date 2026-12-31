import type { AIWorkflowResult, CanvasAIContext } from "./types";

// Check provider identities before layout so a rejected draft can be corrected once.
export function checkUpdateIds(result: AIWorkflowResult, context?: CanvasAIContext) {
  const updating = context?.operation === "update";
  const check = (
    current: { id: string }[],
    proposed: { tempId?: string; id?: string }[],
    removed: string[] = [],
  ) => {
    const known = new Set(current.map((node) => node.id));
    const accounted = new Set(removed);
    for (const id of removed)
      if (!updating || !known.has(id))
        throw new Error("Delete only existing IDs from the selected diagram.");
    for (const node of proposed) {
      if (node.id && (!updating || !known.has(node.id)))
        throw new Error("Use id only for retained UUIDs. For new resources supply only a tempId.");
      const key = node.id || node.tempId;
      if (key && known.has(key)) {
        if (accounted.has(key))
          throw new Error("An existing ID was repeated or both retained and removed.");
        accounted.add(key);
      }
    }
    if (updating && current.some((node) => !accounted.has(node.id)))
      throw new Error(
        "Return all retained resources with original UUIDs and list only explicitly requested deletions.",
      );
  };
  if (result.mode === "workflow") {
    const existing = context?.existingMilestones || [];
    check(existing, result.milestones, result.deletedMilestoneIds);
    for (const node of result.milestones) {
      const saved = existing.find((m) => m.id === (node.id || node.tempId));
      if (
        node.checkpoints.some(
          (cp) => cp.id && (!updating || !saved?.checkpoints.some((old) => old.id === cp.id)),
        )
      )
        throw new Error(
          "Keep checkpoint IDs on their original milestone. Omit id for new checkpoints.",
        );
    }
  } else {
    check(
      context?.existingServiceNodes || [],
      result.serviceNodes || [],
      result.deletedServiceNodeIds,
    );
    check(context?.existingGroups || [], result.groups || [], result.deletedGroupIds);
  }
}
