<p align="center">
  <img src="docs/logo-dark.svg" width="270" alt="NovaStage">
</p>

<p align="center"><strong>Plan releases and map cloud systems together on one canvas.</strong></p>

<p align="center">
  <a href="https://github.com/AyoubElleuch/NovaStage/actions/workflows/ci.yml"><img alt="CI Pipeline" src="https://github.com/AyoubElleuch/NovaStage/actions/workflows/ci.yml/badge.svg"></a>
  <a href="#beta-v130"><img alt="Release" src="https://img.shields.io/badge/Beta-v1.3.0-10b981"></a>
  <a href="https://nextjs.org/"><img alt="Next.js" src="https://img.shields.io/badge/Next.js-16.5-black?logo=next.js"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-blue?logo=typescript"></a>
  <a href="https://supabase.com/"><img alt="Supabase" src="https://img.shields.io/badge/Supabase-PostgreSQL-3ECF8E?logo=supabase"></a>
</p>

<p align="center"><a href="#local-development">Local setup</a> · <a href="#architecture">Architecture</a> · <a href="docs/canvas-mcp.md">Connect your AI</a></p>

## Overview

NovaStage gives engineering teams a shared workspace for delivery planning and cloud architecture. Milestones carry actionable checkpoints and dependency connections; AWS and Google Cloud resources carry service configuration, infrastructure boundaries and typed data-flow connections. Project permissions, editing claims and database transactions protect collaborative work.

### Cloud diagrams

**AWS** &nbsp; An Application Load Balancer routes HTTP traffic to an Amazon ECS cluster on port 8080.

![AWS canvas showing the load balancer and API microservices in separate subnets](docs/aws-canvas.png)

**Google Cloud** &nbsp; Cloud Run publishes an order event to Pub/Sub for processing.

![Google Cloud canvas showing an order event flowing from Cloud Run to Pub/Sub](docs/google-cloud-canvas.png)

### Capabilities

- **Collaborative canvas:** Pan, zoom, search, drag cards, inspect details and follow collaborators. PostgreSQL stores project state; Supabase realtime broadcasts interaction and editing events.
- **Google Cloud canvas:** 62 services with official SVG icons, provider search, editable regions and configuration, claims, typed connections (including AWS links), undo/redo, shared viewing and Mermaid export. Build diagrams manually or with the built-in assistant.
- **Delivery workflows:** Milestones, checkpoint progress, dependency validation, parallel tracks, merge points and a Release Pulse view of blocked work and readiness.
- **AWS architectures:** Search a catalog of 300+ service symbols, inspect configuration, and organize resources inside region, VPC, availability-zone and subnet boundaries.
- **Built-in generation:** Choose Workflow, AWS Architecture, or Google Cloud Architecture. Select **Add new** for a separate diagram or **Update existing** to revise one. Review the proposed changes before saving. Gemini generates a structured graph, and the server validates it before layout.
- **Bring your own assistant:** Open Codex or Claude with a prepared request and temporary canvas access. Review the draft and its diagram preview before appending it. MCP supports workflows and AWS diagrams. Persistent MCP connections are available under Advanced. See [MCP setup](docs/canvas-mcp.md).
- **Consistent layout:** Both generation paths share deterministic placement, content-aware card dimensions, nested group sizing, geometry checks and obstacle-aware connection routing. Long built-in chains wrap across rows.
- **View-only sharing:** Project owners can enable or revoke a public canvas link. Visitors can navigate and inspect shared content without editing or viewing project membership.
- **Access controls:** Project membership, roles, row-level security, editing leases and generation locks govern protected actions.

## Beta v1.3.0

Beta v1.3.0 adds Google Cloud generation, named connections and a shared update control. Voice dictation appends to the prompt. Browser support and microphone permissions determine availability.

See the [v1.3.0 release notes](https://github.com/AyoubElleuch/NovaStage/releases/tag/v1.3.0), [v1.2.1 release notes](docs/releases/v1.2.1-pr.md), [v1.2.0 release notes](docs/releases/v1.2.0-pr.md), [technical report and before/after screenshots](docs/canvas-generation-rebuild.md), and [layout contract and limitations](docs/aws-architecture-layout.md).

Apply migrations through `030_google_cloud_ai.sql` before deploying this release. No existing saved canvas is automatically rearranged.

## Architecture

The Next.js App Router serves authenticated project APIs and the React canvas. Built-in generation uses the application's provider credentials and quota; external assistants use scoped MCP access and their own accounts. Both supply semantic graphs. Shared application code validates graph meaning, computes dimensions and layout, checks final geometry, and constructs the persistence payload.

Built-in previews use `accept_canvas_ai_preview` and the transactional `apply_canvas_ai_graph` RPC. Group dragging and multi-card moves use `apply_canvas_layout`; content edits compare node versions. MCP acceptance uses `apply_canvas_mcp_draft`, which commits the diagram and acceptance status together and rejects duplicate acceptance. Ownership, membership, claims and generation guards are checked at protected boundaries.

| Area                     | Implementation                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------- |
| Framework                | Next.js 16.5, React 19, TypeScript                                                    |
| UI                       | Tailwind CSS 4, Lucide icons, HTML cards and SVG connections                          |
| Data and collaboration   | Supabase PostgreSQL, row-level security, realtime broadcasts                          |
| Leases and rate limiting | Upstash Redis with database-backed fallbacks where supported                          |
| Diagram semantics        | Shared validation, canonical AWS and Google Cloud catalog IDs, strict mode separation |
| Geometry                 | Dagre ranking, recursive containment, shared card sizing and orthogonal routes        |
| Verification             | Vitest, Testing Library, Playwright, embedded PostgreSQL                              |

### Important boundaries

Workflow dependencies must be acyclic. AWS feedback loops are legitimate and remain in the graph. Validation rejects malformed references and containment; it does not invent connectivity to make a diagram look complete. External diagrams append alongside existing work and cannot delete existing project content.

Updates reflow the affected diagram around its existing anchor; unrelated diagrams keep their positions. Dense connections can still share routes or labels. Long text uses bounded card previews, with full content in details. Large phone layouts provide an overview; zoom, pan and details support closer inspection.

## Local development

### Requirements

- Node.js 22 or newer and npm.
- A Supabase project or an isolated local Supabase instance.
- Optional Upstash Redis, Resend and built-in model credentials for the corresponding features.

### Setup

```sh
git clone https://github.com/AyoubElleuch/NovaStage.git
cd NovaStage
npm install
cp .env.example .env.local
```

Set the variables documented in `.env.example`, including the Supabase URL, anonymous key, server-only service-role key and application URL. Keep service-role, provider and Redis credentials server-side. Configure optional services only when needed.

For built-in generation, set `GEMINI_API_KEY` on the server. For free-only usage, keep the project on the [Google AI Studio Free tier](https://aistudio.google.com/docs/pricing) with billing disabled. Model availability alone cannot establish your project's billing tier. The client tries Gemini 4 Hydrogen first and falls back to Gemini 3.5 Flash-Lite on timeouts, retirement or server errors. Quota errors stop generation. Review the allowlist in `src/lib/ai/gemini.ts` when Google changes its free models.

Apply the SQL files in `supabase/migrations/` in numerical order through **031**. Migrations 023–026 support MCP and atomic AI graph writes; 027 adds atomic layout batches and 028 adds private AI previews; 029 adds Google Cloud resource metadata and 030 enables Google Cloud preview saves. Migration 031 preserves adaptive diagram placement. Use Canvas Tools to fit one diagram or arrange existing diagrams together. `supabase/schema.sql` is a reference, not a replacement for subsequent migrations. Tests run their own isolated database and must not be pointed at production.

```sh
npm run dev
```

Open [localhost:3000](http://localhost:3000). Built-in generation needs a configured model provider; missing credentials or invalid responses return a failure without a fabricated diagram. External assistants use the setup described in [canvas-mcp.md](docs/canvas-mcp.md).

## Verification

Run `npm run format` to format maintained source, scripts, configuration, documentation and SQL, or `npm run format:check` to verify without writing. CI checks formatting before linting. Prettier uses two-space indentation, a 100-column target and LF endings; pgFormatter handles PostgreSQL and PL/pgSQL. SQL formatting needs Perl (available on the CI runner and in Git for Windows); set `PERL_BINARY` if Perl is installed elsewhere. Generated files, the lockfile, binaries and imported AWS artwork are excluded.

```sh
npm test
npm run lint
npx tsc --noEmit
npm run build
npm run test:aws-layout
npm run preview:aws-layout
npm run test:canvas-browser
npm run test:usability-browser
npm run test:reliability-browser
npm run test:ai-browser
npm run test:generation-browser
# Or run all browser suites, with timings:
node scripts/test-browser-suites.mjs
```

Install Chromium with `npx playwright install chromium` if needed. Browser fixtures use local data and mocked APIs without logging in, consuming paid quota or altering real projects. Screenshots and JSON results are written to `.tmp/canvas-smoke/` and `.tmp/generation-after/`; the geometry gallery is `.tmp/aws-layout-preview.html`.

The generated-diagram browser matrix covers workflow, serverless, nested, feedback and appended diagrams on desktop and phone in both themes. Geometry fixtures also cover parallel branches/joins, disconnected components, shuffled input, long content and large permitted graphs. Database tests execute production migration functions in embedded PostgreSQL and check rollback and mode enforcement. These checks do not establish live-model fidelity or production performance.

The focused unit suite has 200 tests (down from 294), including two checks for the shared canvas access gate. CI performs three dependency installations instead of seven, caches Next build data, and cancels superseded runs. Runner timings vary. The 56 browser checks and 20 rendered diagram views remain.

Before promotion, run the manual staging gate with two test accounts and a disposable project; see [operations](docs/operations.md). Local fixture tests do not certify live infrastructure or deployment readiness.

See the [browser harness README](scripts/canvas-smoke/README.md). CI configuration is in [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Repository map

```text
src/app/                 Pages, authenticated routes and canvas APIs
src/components/canvas/   Cards, groups, connections, viewport and assistant controls
src/lib/ai/              Provider orchestration, semantic validation and prompt contracts
src/lib/canvas/          Graph construction, reconciliation, dimensions, layout and routing
src/lib/mcp/             Scoped external-assistant access, proposal and acceptance
supabase/migrations/     Ordered schema and transactional write functions
scripts/canvas-smoke/    Disposable UI fixtures and browser test adapters
docs/                    Setup, release notes, technical reports and visual evidence
public/aws-icons/        Official AWS service symbols and attribution
```

For the HTTP API inventory and session-cookie authentication, see [docs/api-sdk.md](docs/api-sdk.md) and [public/openapi.yaml](public/openapi.yaml).

## Contributing

Contributions are welcome! Please read our [Contributing Guide](CONTRIBUTING.md), [Code of Conduct](CODE_OF_CONDUCT.md), [Contributors](CONTRIBUTORS.md), and [Security Policy](SECURITY.md).

## License

[MIT](LICENSE).
