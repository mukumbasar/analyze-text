# Project: analyze-text

Real-time copywriting and tone diagnostics web app supporting **English (`en`)** and **Turkish (`tr`)** copy inputs (UI and documentation remain in English). Deterministic heuristics run in pure TypeScript; ML classifications run off the main thread in Web Workers.

## Strict Boundaries

- **Git:** NEVER run `git commit`, `git push`, `git amend`, `git reset`, or stage files. Read-only commands (`git status`, `git diff`, `git log`) are allowed. The human handles all commits.
- **Dependencies:** NEVER install, update, or remove packages (`npm install`, `pnpm`, `yarn`, `brew`, etc.). Only use the packages listed below. If another library is better suited, stop, propose it, and wait for the human to install it and confirm.
- **No One-Shotting (User-Guided):** Use `docs/ROADMAP.md` (and any matching `.agents/skills/step-*/SKILL.md` guide) as the feature and implementation reference, but only execute the specific roadmap step or ad-hoc task explicitly requested by the user. Never one-shot the entire roadmap, combine multiple unrequested steps, or pre-build future logic/UI. Stop after completing the requested task and wait for the user's next instruction.
- **Roadmap Checkboxes:** NEVER tick or mark a `docs/ROADMAP.md` item as complete (`- [x]`). Updating roadmap completion status is strictly a human responsibility and out of bounds for the agent.
- **Minimal Scope:** Only create or modify files required for the requested task. Do not touch unrelated files or refactor outside the current scope.

## Security & Privacy

- **100% Client-Side Copy Privacy:** Never transmit user copy, metrics, or telemetry over the network (network requests are strictly limited to fetching model/WASM assets). Persist UI preferences only (theme, target tone) in `localStorage`—never user copy.
- **No Raw HTML / XSS:** Never use `dangerouslySetInnerHTML`, `innerHTML`, or `eval`. Validate dropped files (`.txt`/`.md` only, ≤ 500 KB) and insert imported text strictly as plain text—never parsed as raw HTML. Render all tooltip and diagnostic strings as plain text/React nodes.
- **Safe Text Engine (`src/engine/`):** Use `Set`/`Map` (never plain object indexing) for word/phrase dictionaries to prevent prototype-key collisions (`constructor`, `__proto__`), and write linear-time regexes without nested quantifiers to prevent ReDoS.

## Tech Stack & Allowed Packages

- **Runtime & UI:** `react` (`^19.3.1`), `react-dom` (`^19.3.1`), `typescript` (`~7.0.2`, strict mode via `tsconfig.app.json`)
- **Rich Text Editor:** `@tiptap/core` (`^3.35.0`), `@tiptap/react` (`^3.35.0`), `@tiptap/pm` (`^3.35.0`), `@tiptap/starter-kit` (`^3.35.0`)
- **State Management:** `zustand` (`^5.1.0`)
- **Client-Side ML:** `@huggingface/transformers` (`^4.3.2`, running `onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX`)
- **Styling:** `tailwindcss` (`^4.3.5`), `@tailwindcss/vite` (`^4.3.5`, entry at `src/index.css`)
- **Build, Test & Lint:** `vite` (`^8.3.6`), `@vitejs/plugin-react` (`^6.1.2`), `vitest` (`^5.1.1`), `@testing-library/react` (`^16.3.3`), `@testing-library/dom` (`^10.4.2`), `@testing-library/jest-dom` (`^8.0.0`), `@testing-library/user-event` (`^14.6.15`), `jsdom` (`^31.0.1`), `@biomejs/biome` (`^2.6.8`)

## Architecture

Enforce a strict one-way dependency flow (`features` -> `store` -> `services` -> `workers` -> `engine`):

- `src/engine/`: Pure TypeScript analysis functions supporting both English and Turkish text (returning match character offsets for deterministic metrics). **NO React, NO DOM (`window`/`document`), NO side effects** — runtime-agnostic for both UI and Web Workers. Always use Unicode-aware word boundaries (`\p{L}` / `\p{N}` with `/u`) rather than ASCII `\b` so Turkish characters (`ı, ğ, ü, ş, ö, ç`) are handled accurately.
- `src/workers/`: Web Workers running `@huggingface/transformers` (`device: 'wasm'`, `dtype: 'q8'`, `env.allowLocalModels = false`, `env.useBrowserCache = true`) via a single shared quantized multilingual NLI model (`onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX`), eagerly loaded on mount (`downloading` with progress → `ready` | `error`), sequential pipeline execution (`7 → 8 → 9 → 10`) emitting incremental results, micro-batched sentence inference with monotonic `requestId` cancellation between chunks, ~1,500-char input caps for whole-document steps, and a bounded per-sentence LRU cache (300 entries). **NO React, NO DOM/`window` access.** Import pure logic only from `src/engine/`.
- `src/services/`: Pure TypeScript helpers (typed worker client bridge, debouncing, UI-preference persistence; no React/JSX).
- `src/store/`: Zustand client state stores (no JSX/UI). Target Tone Profile changes recompute Step 10 alignment synchronously in `src/engine/` without re-running the worker.
- `src/features/`: Feature-scoped React UI components and hooks (including the full-screen model loading view, TipTap editor extracting text with `{ blockSeparator: '\n\n' }`, validated `.txt`/`.md` plain-text `handleDrop`, and view-only `Decoration.inline` hover highlights).
- `src/App.tsx`: Root layout and top-level wiring.
- `src/main.tsx`: React DOM entry point.
- `src/index.css`: Tailwind CSS entry point.
- `public/`: Static unbundled assets served at `/`.

## UI Layout & Theming

- **Startup Loading Screen (from Step 7):** Full-screen loader displaying model download progress (or an error state with **Retry**) that reveals the fully functional workspace once the worker reaches `ready`.
- **Top Header:** Project title (`analyze-text`) and concise subtitle (plus theme toggle).
- **Split Middle Workspace:** Divided down the middle into two sections:
  - **Left Section (Copy Editor):** Top bar with **Reading Time** on the left and the **Target Tone Profile** dropdown (`Casual`, `Corporate`, `Sales`, `Technical`) on the right, sitting directly above the TipTap copy editor.
  - **Right Section (Parameters):** Uniform grid where the **7 Copy Metrics** occupy equal space, with the primary **Tone** alignment panel placed at the **bottom** spanning the full horizontal width of the right section.
- **Bottom Footer:** Pinned disclaimer stating automated heuristic/ML scores are predictions—not guarantees—and the user is solely responsible for the copy they publish or send.
- **Two Themes (`light` & `dark`), 4-Color Palette:** Every UI surface, border, text style, and accent across both themes must be derived **exclusively** from **dark purple**, **white**, **black**, and **orange** (varying their usage ratios—and opacity/alpha mixes of only those four colors—between Light and Dark modes without introducing any outside hues).

## Coding & Testing

- Define explicit TypeScript interfaces/types for all function inputs and outputs; never use `any`.
- Keep analysis logic pure and unit-testable inside `src/engine/`.
- Use Tailwind utility classes directly; avoid custom CSS unless required.
- **Vitest Suite (co-located `*.test.ts` / `*.test.tsx`):** Write concise, high-signal tests for every task (no bloated fixtures):
  - `src/engine/*.test.ts`: Standard English and Turkish inputs (including Turkish diacritics `ı, ğ, ü, ş, ö, ç` and `İ/i` casing), match offsets, boundary thresholds, and edge cases (empty string, whitespace, punctuation/numbers, zero-denominator cases).
  - `src/workers/*.test.ts`: `postMessage` request/response contracts, eager init progress/error states, stale `requestId` cancellation, heuristic + ML fusion, and empty/malformed input handling.
  - `src/features/*.test.tsx` & `src/App.test.tsx`: Add `// @vitest-environment jsdom` on line 1; test core rendering, user interactions, and layout wiring.
- **Exit Gate:** Run `npm run typecheck`, `npx vitest run`, and `npm run check` (`biome check --write .`), confirm all three pass, summarize changes concisely, and wait for user approval.
