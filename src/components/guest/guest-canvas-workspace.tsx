"use client";

import ProjectCanvasClient from "@/app/dashboard/projects/[slug]/project-canvas-client";
import {
  DEFAULT_LOCAL_CANVAS_NAME,
  LOCAL_GUEST_USER,
  LOCAL_PROJECT_ID,
  LOCAL_PROJECT_SLUG,
} from "@/lib/canvas/local-workspace";
import { useMobileNav } from "@/lib/mobile-nav-context";

export default function GuestCanvasWorkspace() {
  const { toggle } = useMobileNav();

  return (
    <ProjectCanvasClient
      project={{
        id: LOCAL_PROJECT_ID,
        slug: LOCAL_PROJECT_SLUG,
        name: DEFAULT_LOCAL_CANVAS_NAME,
      }}
      initialNodes={[]}
      initialEdges={[]}
      initialClaimRequests={[]}
      currentUser={LOCAL_GUEST_USER}
      isOwner={true}
      localMode={true}
      onOpenMobileSidebar={toggle}
    />
  );
}
