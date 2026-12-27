# Contributing to NovaStage

Thank you for your interest in contributing to NovaStage! Whether you are fixing a bug, improving documentation, adding cloud catalog resources, or proposing a new feature, your contributions are welcome.

All participants are expected to follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting Started

### Prerequisites

- **Node.js 22+** and **npm**
- **Git**
- A **Supabase** project (or local Supabase instance) for full-stack development
- Optional: **Upstash Redis**, **Resend**, and **Gemini** credentials for distributed locks, email, and built-in AI features

### Local Setup

```sh
git clone https://github.com/AyoubElleuch/NovaStage.git
cd NovaStage
npm install
cp .env.example .env.local
```

Configure the environment variables documented in `.env.example`, apply migrations in `supabase/migrations/` in numerical order, and start the dev server:

```sh
npm run dev
```

## Branching & Pull Requests

- **`master`** is the production release branch.
- **`dev`** is the active integration branch.
- Create feature or fix branches from **`dev`** (for example, `feat/gcp-icons` or `fix/canvas-zoom`) and open your pull request targeting **`dev`**.
- Keep pull requests focused, small, and easy to review.
- Never commit secrets, `.env.local`, or real user credentials.

### Commit Messages

Use clear, concise conventional-style commit prefixes where possible:

- `feat:` — New user-facing functionality
- `fix:` — Bug fixes
- `refactor:` — Code restructuring without behavior changes
- `test:` — Adding or updating tests
- `docs:` — Documentation updates
- `chore:` — Maintenance, CI, or dependency updates

## Code Quality & Verification

Before opening a pull request, run the same checks enforced by CI:

```sh
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

To auto-format source, documentation, and SQL files:

```sh
npm run format
```

If your changes touch canvas interaction, layout, or UI overlays, also run the relevant Playwright browser suites:

```sh
node scripts/test-browser-suites.mjs canvas usability
```

## Reporting Bugs & Requesting Features

- **Bugs:** Open a GitHub Issue with reproduction steps, expected vs. actual behavior, and environment details (browser, OS, Node version).
- **Features:** Open a GitHub Issue describing the problem you want to solve and your proposed approach before starting large changes.
- **Security Vulnerabilities:** Do **not** open a public issue. Follow our [Security Policy](SECURITY.md) to report vulnerabilities privately.

## Recognition

Everyone who contributes merged code, documentation, design, or security improvements is recognized in [CONTRIBUTORS.md](CONTRIBUTORS.md).
