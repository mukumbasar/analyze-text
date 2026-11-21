# Project: analyze-text

## Strict Boundaries (Non-Negotiable)

- **Git:** NEVER run `git commit`, `git push`, `git amend`, `git reset`, or stage files. Read-only commands (`git status`, `git diff`, `git log`) are allowed. The human handles all commits.
- **Dependencies:** NEVER install, update, or remove packages (`npm install`, `pnpm`, `yarn`, `brew`, etc.). Only use libraries already present in `package.json`. If a new package is needed, stop and ask for explicit permission first.

## Tech Stack

- **Build Tool:** Vite (`vite.config.ts`)
- **Framework:** React + TypeScript (strict mode via `tsconfig.app.json`)
- **Styling:** Tailwind CSS v4 (`src/index.css`)
- **Linter & Formatter:** Biome (`biome.json`, run `npx biome check --write .`)

## Architecture & Isolation Rules

Keep a strict one-way dependency flow (`features` -> `store`/`services`/`workers` -> `engine`) so heavy analysis runs off the main thread without runtime crashes:

- `src/engine/`: Pure TypeScript text-analysis functions. **NO React, NO DOM (`window`/`document`), NO side effects** — must stay runtime-agnostic so both UI and Web Workers can import it.
- `src/workers/`: Web Workers for background text processing. **NO React, NO DOM/`window` access** (breaks worker threads). Only import pure logic from `src/engine/` and communicate via `postMessage`.
- `src/services/`: File handling, parsing, and persistence helpers. Pure TypeScript only (no React components/JSX).
- `src/store/`: Client state management (no JSX/UI rendering).
- `src/features/`: Feature-scoped React UI components and hooks.
- `src/App.tsx`: Root layout and top-level component wiring.
- `src/main.tsx`: React DOM entry point.
- `src/index.css`: Tailwind CSS entry point and global styles.
- `public/`: Static unbundled assets served at root (`/`).

## Coding Conventions

- Use TypeScript interfaces/types for all function inputs and outputs; avoid `any`.
- Keep analysis logic pure and unit-testable inside `src/engine/`.
- Use Tailwind utility classes directly; avoid custom CSS unless required.
- Run `npx biome check --write .` before finishing edits.
