"use client";

import { useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { APP_RELEASE, APP_RELEASE_DATE } from "@/lib/release";

const releases = [
  {
    version: APP_RELEASE,
    date: APP_RELEASE_DATE,
    title: "Build and update cloud diagrams with AI",
    summary:
      "Turn a prompt into a workflow or cloud diagram, then review the changes before saving.",
    changes: [
      "Create Google Cloud diagrams alongside AWS architectures and workflows. Choose Update existing or Add new in all three modes.",
      "See parallel work, grouped services and labeled connections in AI-generated diagrams.",
      "Long sequences wrap across rows, and expanding diagrams move clear of nearby cards.",
      "Voice dictation appends to your prompt and offers help when microphone access fails.",
      "A new looping video welcomes you on the login and signup pages.",
    ],
  },
  {
    version: "Beta v1.2.1",
    date: "November 18, 2026",
    title: "Google Cloud and a Clearer Canvas",
    summary: "Design with both cloud providers and keep canvas controls in a predictable place.",
    changes: [
      "Add 62 Google Cloud services with official SVG icons and editable settings, and connect them to AWS resources.",
      "The toolbar stays centered with AI and Notebook beside it on desktop. The right details panel fills the screen, and the radar stays visible in the lower-left corner.",
    ],
  },
  {
    version: "Beta v1.2.0",
    date: "November 18, 2026",
    title: "A More Reliable Cloud Canvas",
    summary:
      "Google Cloud resources, easier alignment, safer collaboration, and faster verification with the same NovaStage look.",
    changes: [
      "Google Cloud canvas: Add 62 services with official icons, edit resource settings, and connect them to AWS. Search, sharing, exports, and undo work across both providers.",
      "Clearer controls: A compact dock keeps AWS and Google Cloud visible. Selection focus sits below Find, the radar stays at the bottom, and grid snapping keeps aligned connections straight.",
      "Safer saving: Multi-card moves save together, stale edits are rejected, and failed edits stay available as recovery drafts. Undo history survives refresh on this device.",
      "Review AI changes: Inspect generated diagrams and removals before applying. Previews survive refresh and protect against changes made by collaborators.",
      "Faster verification: A smaller test suite, fewer CI setup steps, cached builds, patched dependencies, and a dedicated staging release check.",
    ],
  },
  {
    version: "Beta v1.1.6",
    date: "November 4, 2026",
    title: "Clearer Canvas, Reliable Saving",
    summary:
      "A guided first canvas, honest save status, undo that persists, and clearer AI generation.",
    changes: [
      "First-project guide: A short dismissible guide covers milestones, checkpoints, connections, claims and navigation, with touch and keyboard wording and larger mobile controls.",
      "Honest saving: The header shows Saved, Saving, Not saved or Offline. Failed saves revert with a reason; there is no offline edit queue. Undo and redo are saved and never overwrite collaborators.",
      "AI generation: See whether a request updates or adds before it runs, get an Undo banner afterwards, and recover from quota, busy and network failures. Pricing shows only enforced limits; billing is not live.",
    ],
  },
  {
    version: "Beta v1.1.5",
    date: "October 26, 2026",
    title: "Clearer Generated Diagrams",
    summary:
      "More readable workflows and AWS architectures, with consistent layouts across built-in AI, Codex and Claude.",
    changes: [
      "Better reading order: Milestones follow their dependencies, parallel branches stay clear, and equivalent requests keep the same layout even when returned in a different order.",
      "Readable cards and boundaries: Long titles and task previews wrap, groups grow around their contents, and connections route around cards and group headers.",
      "Safer generation: Workflow and AWS Architecture stay separate. Invalid diagrams are rejected without inventing tasks, changing dependencies, or saving partial updates.",
      "Review and navigation: Preview external drafts before adding them, fit large diagrams on phones, and preserve completed checkpoints and editing claims when updating a diagram.",
    ],
  },
  {
    version: "Beta v1.1.4",
    date: "October 26, 2026",
    title: "Bring Your Own AI to the Canvas",
    summary:
      "Create workflows or AWS architecture with built-in AI or your own Codex and Claude models, with clearer controls in both themes.",
    changes: [
      "Open your AI: Choose the Codex or Claude button to open its desktop app with your request prepared and temporary canvas access. No terminal setup is needed.",
      "Focused generation: Built-in AI opens first. Both assistants use a custom mode picker. Workflow creates task milestones; AWS Architecture creates only AWS services and groups, with the selected mode enforced when drafts are proposed and accepted.",
      "Clearer controls: Readable Codex and Claude buttons in dark mode, hover feedback only after entering a prompt, and an orange AWS logo in the canvas dock.",
      "More reliable diagrams: Validate AWS catalog IDs and graph references, repair circular dependencies, and save accepted diagrams together so a failed save leaves no partial changes.",
    ],
  },
  {
    version: "Beta v1.1.3",
    date: "October 25, 2026",
    title: "View-Only Sharing & a Better Mobile Canvas",
    summary:
      "Share your canvas without inviting collaborators, with faster loading and more comfortable controls on phones.",
    changes: [
      "Canvas sharing: Send a revocable, view-only link. Visitors can navigate and open canvas details without seeing the project name or members.",
      "Faster mobile loading: Load canvas data in parallel and enter the workspace without the homepage loading intro.",
      "Phone layout: Clearer project header, larger touch controls, a compact tools menu, and panels that stay usable above the keyboard.",
      "Touch navigation: Pan over cards without moving them, pinch to zoom, focus a selected item, and open details immediately when adding content.",
    ],
  },
  {
    version: "Beta v1.1.2",
    date: "October 25, 2026",
    title: "Smoother Canvas Navigation & Keyboard Controls",
    summary:
      "More predictable navigation, easier search, and a new shortcut guide for working comfortably across desktop and mobile.",
    changes: [
      "Touch and pan: Pinch to zoom even when your second finger lands on a card, and hold Space to pan without scrolling the page.",
      "Radar and fit: Drag the minimap viewport without a sudden jump, recover cleanly from interrupted gestures, and fit diagrams clear of canvas controls.",
      "Search: Clear queries quickly, keep typing after switching filters, and navigate results with more reliable keyboard controls.",
      "Keyboard guide: Open the new shortcut reference from the canvas tools or by pressing ?, with accessible focus and scrolling on desktop and mobile.",
    ],
  },
  {
    version: "Beta v1.1.1",
    date: "October 14, 2026",
    title: "Focused on Canvas Usability, Connections & UI Polish",
    summary:
      "Smoother canvas interactions and a more consistent workspace for architecture and delivery planning.",
    changes: [
      "Connections: Easier label editing, expanded connection types, and comfortable multi-port linking.",
      "Milestones: View up to five checkpoints directly on each card.",
      "UI refinement: Accessible custom dropdowns and polished dark mode across palettes and drawers.",
      "Canvas polish: Removed canvas focus outlines, moved notifications to top-center, and fixed the dock layout.",
    ],
  },
  {
    version: "Beta v1.1.0",
    date: "September 29, 2026",
    title: "Canvas Experience, from Milestones to AWS",
    summary:
      "A more comfortable workspace for planning delivery, exploring cloud resources, and navigating complex diagrams on desktop and mobile.",
    changes: [
      "Canvas navigation: Find milestones, AWS services, regions, and tasks with canvas search. Fit the diagram or selection, zoom around the visible center, and navigate with a more accurate minimap.",
      "Clearer milestones: Improved card hierarchy, task progress, editing feedback, and milestone details, with consistent numbering that stays separate from cloud resources.",
      "AWS resource discovery: Search the service catalog by name and category, browse popular services, and inspect readable configuration summaries and deployment states.",
      "Better architecture controls: Move nested groups together, keep connected resources readable, and work with clearer selection and connection affordances.",
      "Everyday polish: Improved touch controls, keyboard shortcuts, empty-state guidance, inspector behavior, and feedback when canvas changes cannot be saved.",
    ],
  },
  {
    version: "Beta v1.0.7",
    date: "September 20, 2026",
    title: "AWS Architecture & AI Orchestration Upgrade",
    summary:
      "Expanded cloud architecture modeling with a complete AWS service catalog, richer topology generation, and more reliable AI-powered canvas updates.",
    changes: [
      "Complete AWS Service Catalog: Added the full AWS service library with official service icons, canonical service metadata, category styling, and configuration details rendered directly on the canvas.",
      "Reliable AI Create & Update Flows: Improved orchestration so new architectures and edits to existing workflows use the correct context, preserve resources, and avoid duplicate topology nodes.",
      "Production-Grade Topology Layouts: Added deeper AWS architecture responses, validated service connections, nested VPC/subnet containment, generous spacing, and safer edge routing without overlaps.",
    ],
  },
  {
    version: "Beta v1.0.6",
    date: "September 7, 2026",
    title: "Early Landing Page",
    summary: "Introduced an early version of the NovaStage landing page.",
    changes: [
      "Early Landing Page: Launched the first version of the NovaStage landing page with an interactive architecture canvas preview.",
    ],
  },
  {
    version: "Beta v1.0.5",
    date: "September 6, 2026",
    title: "Account Tiers & Subscription Preview",
    summary:
      "Introduced provisional pricing and account tiers with functional perk enforcement, plan indicators, and Super Admin tier management. Automated checkout is not live yet while business registration is finalized.",
    changes: [
      "Provisional Account Tiers: Added Free, Plus ($1.99/mo), Pro ($4.99/mo), and Enterprise tiers. Note: Automated billing is not live yet; early testers can preview pricing and join the launch notification list.",
      "Live Tier Perk Enforcement: Active plan perks are now fully functional across the app. Plus unlocks 3x AI quota (30 requests) and 10 members/project; Pro unlocks 5x AI quota (50 requests), frontier models, and 25 members/project.",
    ],
  },
  {
    version: "Beta v1.0.4",
    date: "September 5, 2026",
    title: "A Clearer, Roomier Canvas",
    summary:
      "Improved the AI assistant response experience and made architecture canvases easier to read, navigate, and arrange across desktop and mobile devices.",
    changes: [
      "More Reliable AI Assistance: Added bounded provider requests and clearer handling for delayed or invalid responses, so the assistant fails fast with a useful message instead of hanging or showing raw HTML.",
      "Roomier Architecture Layouts: Updated automatic placement for AWS and standard schemas with dimension-aware spacing, better group padding, and improved nested resource containment.",
      "Smoother Canvas Controls: Improved pan and pinch gestures, enabled canvas-only Ctrl + mouse-wheel zoom, and made the hand tool pan from any point, including inside groups.",
    ],
  },
  {
    version: "Beta v1.0.3",
    date: "September 4, 2026",
    title: "Much Faster Canvas Speed & Slashed Ping Times",
    summary:
      "We removed hidden background connection delays to make NovaStage feel noticeably faster. Server ping dropped from over 300 ms down to under 150 ms (and often under 50 ms on good internet), making moving milestone boxes, connecting cloud resources, and collaborating live feel immediate and smooth.",
    changes: [
      "Cut Connection Ping in Half (300+ ms → Under 150 ms): Eliminated an unnecessary background check that was slowing down every ping. Your live connection dot is now green, responsive, and reflects your real speed.",
      "Instant, Smoother Canvas Experience: Adding milestones, dragging boxes, and seeing team updates on the roadmap now syncs with virtually zero lag.",
      "Faster Release Pipeline: Streamlined our automated quality checks so they finish in a fraction of the time, helping us test and ship new improvements to you much faster.",
    ],
  },
  {
    version: "Beta v1.0.2",
    date: "September 4, 2026",
    title: "AWS Architecture Decoupling & Deployment Lifecycle",
    summary:
      "Decoupled AWS cloud architecture nodes from roadmap milestone tracking, introduced a 1-click Active/Live vs Planned deployment lifecycle for cloud resources, and streamlined architecture network flow.",
    changes: [
      "Milestone & Architecture Decoupling: Cloud infrastructure nodes (ALB, ECS, RDS, VPCs) are now strictly excluded from milestone calculations and Release Pulse, keeping roadmap progress accurate.",
      "AWS Deployment Lifecycle: Added a 1-click 'Planned' vs 'Active / Live' status toggle in the inspector drawer and live glowing badges on canvas cards.",
      "Architecture Flow Inspector: Replaced task-based prerequisite blocker warnings with dedicated Inbound and Outbound service connections with animated data flow wires.",
    ],
  },
  {
    version: "Beta v1.0.1",
    date: "September 3, 2026",
    title: "Avatar Fix, Faster Connections & Sign-up Polish",
    summary:
      "Fixed avatar updates with live previews, made canvas connections instant with browser caching and rollback, and streamlined sign-up with instant dashboard login.",
    changes: [
      "Avatar Fix & Preview: Resolved profile avatar rendering and added live preview in account settings.",
      "Faster Canvas Connections: Connect nodes instantly by clicking anywhere, with expanded snapping and browser caching.",
      "Streamlined Sign-up: Added password confirmation and strength meter, with instant login straight to the dashboard.",
    ],
  },
  {
    version: "Beta v1.0.0",
    date: "September 3, 2026",
    title: "Official Beta Launch",
    summary:
      "NovaStage officially enters Public Beta! We have retired the waitlist, opened instantaneous sign-up with GitHub and email/password, and enhanced workspace stability across all platforms.",
    changes: [
      "Official Public Beta Launch: Deactivated the waitlist and invitation gates to provide instant registration and immediate workspace access for all users.",
      "Direct Authentication: Full support for immediate sign-up and sign-in via GitHub OAuth or email and password without waiting for admin approval.",
    ],
  },
  {
    version: "Alpha v1.6.0",
    date: "September 3, 2026",
    title: "AWS Architecture & Advanced Canvas Power Tools",
    summary:
      "Interactive cloud infrastructure modeling (Alpha), synchronized multi-selection and dragging, container resizing, and 0ms optimistic node placement.",
    changes: [
      "AWS Cloud Modeling (Alpha Preview): Introduced official AWS cloud services across Compute, Storage, Database, Networking, Security, and Management with category badges and configuration tags. (Note: AWS integration is currently in Alpha and intended for testing purposes as topology features continue to evolve).",
      "AI Architecture: Enhanced the AI pipeline to generate cohesive cloud topologies with VPCs, public/private subnets, and connected infrastructure services.",
      "Interactive Container Resizing: Added real-time drag-and-drop corner and edge resizing for VPCs, Subnets, and Custom groups with live dimension tooltips and zoom-compensated tracking.",
      "Roomier Cloud Topology Layout: Expanded subnet and VPC layout spacing with generous padding to cleanly encapsulate contained service cards without border clipping.",
      "Marquee Selection & Synchronized Dragging: Resolved canvas marquee drag selection and enabled synchronized multi-node moving and parallel database updates.",
      "Instant 0ms Node Creation: Added optimistic client-side UUID generation for milestones, AWS services, and groups, eliminating network creation lag.",
    ],
  },
  {
    version: "Alpha v1.5.0",
    date: "September 3, 2026",
    title: "Realtime Synchronization & Canvas Engine Overhaul",
    summary:
      "Sub-millisecond presence broadcasting, distributed lock management, and responsive canvas rendering optimizations.",
    changes: [
      "Optimistic State Propagation: Streamlined canvas state changes with instant client feedback and rollback resiliency.",
      "Distributed Rate Limiting: Hardened token-bucket rate limits across project canvas updates and collaborative cursors.",
      "Workspace Telemetry: Integrated detailed health checks and live heartbeat indicators for collaborative sessions.",
    ],
  },
  {
    version: "Alpha v1.4.1",
    date: "September 3, 2026",
    title: "Eye-Friendly Dark Mode",
    summary:
      "Complete workspace-wide dark mode with a balanced slate palette, instant switching, and light mode by default.",
    changes: [
      "Introduced system-wide dark mode with an eye-friendly, high-contrast palette and instant switching across all pages and canvas tools.",
    ],
  },
  {
    version: "Alpha v1.4.0",
    date: "September 2, 2026",
    title: "Mobile-Native Workspace & Canvas",
    summary:
      "Complete mobile responsiveness overhaul with fluid touch gestures, multi-touch pinch-to-zoom, and responsive controls.",
    changes: [
      "Engineered multi-touch gesture engine supporting fluid 1-finger canvas panning and 2-finger pinch-to-zoom.",
      "Added two-tier mobile canvas layout elevating AI Assistant and Project Notebook cleanly above the bottom toolbar.",
      "Introduced mobile quick-action card for milestones with instant lock claim/release, task toggles, and detail inspection.",
      "Optimized responsive navigation drawers, comfortable app bars, and touch targets across all workspaces and dialogs.",
    ],
  },
  {
    version: "Alpha v1.3.0",
    date: "September 1, 2026",
    title: "Release Pulse",
    summary: "Turn the live roadmap into a clear signal for what is ready, blocked, and critical.",
    changes: [
      "Added a live, task-weighted release readiness score.",
      "Highlighted the longest unfinished dependency path and highest-impact blockers.",
      "Surfaced milestones that are actionable now with direct navigation back to the canvas.",
      "Improved the canvas toolbar on small screens with stable controls and horizontal scrolling.",
      "Polished mobile navigation, project dialogs, and keyboard accessibility across the dashboard.",
    ],
  },
  {
    version: "Alpha v1.2.2",
    date: "August 31, 2026",
    title: "Canvas notebook",
    summary: "Keep planning context close to the roadmap without adding more nodes.",
    changes: [
      "Added a project notebook directly to the canvas dock.",
      "Separated roadmap notes and open questions into focused tabs.",
      "Added automatic private browser saving for each project.",
      "Added the Updates tab with a dated product release history.",
    ],
  },
  {
    version: "Alpha v1.2.1",
    date: "August 20, 2026",
    title: "A faster collaborative canvas",
    summary: "Made large roadmaps easier to navigate and edit together.",
    changes: [
      "Added a minimap, multi-selection, audio feedback, and a refreshed canvas experience.",
      "Introduced distributed Redis-backed rate limiting and claim locks.",
      "Improved checkpoint readability and interaction targets.",
    ],
  },
  {
    version: "Alpha v1.2.0",
    date: "August 19, 2026",
    title: "AI workflow generation",
    summary: "Turn a prompt into a structured roadmap, then refine it in place.",
    changes: [
      "Launched the AI workflow assistant with usage controls.",
      "Added in-place roadmap updates and step insertion.",
      "Upgraded generation to a modular three-phase DAG pipeline.",
    ],
  },
  {
    version: "Alpha v1.1.0",
    date: "August 19, 2026",
    title: "Project collaboration",
    summary: "Added the controls teams need to share a live project safely.",
    changes: [
      "Added join approvals, a five-member project limit, and live member eviction.",
      "Improved edge linking, realtime synchronization, and network health feedback.",
      "Added onboarding and password recovery flows.",
    ],
  },
  {
    version: "Alpha v1.0.0",
    date: "August 18, 2026",
    title: "NovaStage workspace launch",
    summary: "The first complete workspace for planning and shipping project roadmaps.",
    changes: [
      "Launched projects, invite codes, and collaborator management.",
      "Added the realtime canvas with claim locking and multiplayer presence.",
      "Introduced account settings, the admin console, RBAC, and automated tests.",
    ],
  },
] as const;

export default function UpdatesPage() {
  const [visibleCount, setVisibleCount] = useState(3);
  return (
    <div className="mx-auto max-w-3xl">
      <header className="dash-enter border-b border-neutral-200 dark:border-[#283548] pb-8">
        <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
          <Sparkles className="h-4 w-4 text-amber-500 dark:text-amber-400" aria-hidden="true" />
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em]">Release notes</p>
        </div>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-neutral-900 dark:text-white">
          Updates
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-neutral-500 dark:text-neutral-400">
          The meaningful changes shaping NovaStage, from the first workspace release to today.
        </p>
      </header>

      <div
        id="release-history"
        className="relative py-3 before:absolute before:bottom-8 before:left-1.75 before:top-8 before:w-px before:bg-neutral-200 dark:before:bg-[#283548]"
      >
        {releases.slice(0, visibleCount).map((release, index) => (
          <article
            key={release.version}
            className="dash-enter relative grid grid-cols-[16px_1fr] gap-5 py-7"
            style={{ "--dash-delay": `${70 + (index % 3) * 55}ms` } as React.CSSProperties}
          >
            <span
              className={`relative z-10 mt-1 h-3.75 w-3.75 rounded-full border-4 border-white dark:border-[#0f141c] ${
                index === 0
                  ? "bg-neutral-900 dark:bg-emerald-500"
                  : "bg-neutral-300 dark:bg-neutral-600"
              }`}
              aria-hidden="true"
            />
            <div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-xs font-semibold text-neutral-900 dark:text-white">
                  {release.version}
                </span>
                <time className="text-xs text-neutral-400 dark:text-neutral-500">
                  {release.date}
                </time>
                {index === 0 && (
                  <span className="rounded-full bg-neutral-900 dark:bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                    Latest
                  </span>
                )}
              </div>
              <h2 className="mt-3 text-lg font-semibold text-neutral-900 dark:text-white">
                {release.title}
              </h2>
              <p className="mt-1 text-sm leading-6 text-neutral-500 dark:text-neutral-400">
                {release.summary}
              </p>
              <ul className="mt-4 space-y-2">
                {release.changes.map((change) => (
                  <li
                    key={change}
                    className="flex gap-2.5 text-[13px] leading-5 text-neutral-600 dark:text-neutral-300"
                  >
                    <Check
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>{change}</span>
                  </li>
                ))}
              </ul>
            </div>
          </article>
        ))}
      </div>
      {visibleCount < releases.length && (
        <div className="pb-8 pl-9">
          <button
            type="button"
            aria-controls="release-history"
            onClick={() => setVisibleCount((count) => count + 3)}
            className="cursor-pointer text-sm text-blue-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500 dark:text-blue-400"
          >
            Load more
          </button>
        </div>
      )}
    </div>
  );
}
