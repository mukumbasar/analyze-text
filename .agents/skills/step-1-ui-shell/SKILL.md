---

name: step-1-ui-shell
description: >-
Implementation guide for Roadmap Step 1 (Base UI Shell, Header, Copy Editor &
Bottom Disclaimer) in analyze-text. Use this skill when implementing,
reviewing, or updating Step 1 of docs/ROADMAP.md.
---

# Step 1: Base UI Shell, Header, Copy Editor & Bottom Disclaimer

Follow this layout and structural guide when implementing Step 1. Do not add Step 2+ analysis, engine, or worker logic.

## Page Shell & Layout

1. **Top Header:**
   - Render the project title (`analyze-text`), a concise subtitle describing its purpose (real-time copywriting and tone diagnostics), and a **Light / Dark** theme toggle.
2. **Middle Split Workspace (Left & Right Sections):**
   - Separate the main middle area vertically down the middle into two balanced columns/sections (stacking cleanly on narrow viewports).
   - **Left Section — Copy Editor:**
     - **Top Bar (above editor):** Place the **Reading Time** slot (placeholder in Step 1) on the **left**, and the **Target Tone Profile** dropdown (`Casual`, `Corporate`, `Sales`, `Technical`) on the **right**.
     - **Editor:** TipTap rich-text copy editor below the top bar, supporting drag-and-drop text import. Extract plain text with `editor.getText({ blockSeparator: '\n\n' })` and debounce Zustand store updates (~80 ms).
   - **Right Section — Parameters:**
     - **7 Copy Metrics:** Render placeholder cards for the 7 parameters (`Ego Ratio`, `Authority`, `Passive Voice`, `Sensory & Concrete`, `Spam`, `Benefit vs. Spec`, `Opening Hook`) so that all metric cards cover **equal space** (uniform grid cells).
     - **Tone Alignment (Main Focus):** Place the **Tone** panel at the **bottom** of the right section, spanning the **full horizontal width** of the right section and paired with the selected Target Tone Profile.
3. **Bottom Footer:**
   - Pin the disclaimer bar to the bottom stating that scores/classifications are automated heuristic/ML predictions—not guarantees—and the user is solely responsible for the copy they publish or send.

## Theming & Color Palette (`light` and `dark`)

Devise both themes **strictly from four colors only**—**dark purple**, **white**, **black**, and **orange**—without introducing any outside hues (use opacity/alpha variations of these four colors for subtle borders, dividers, or muted states):

- **Light Theme (high white ratio, crisp black ink, purple framing, orange focus):**
  - **White** (~70–75%): primary page background, editor canvas, and metric card surfaces.
  - **Black** (~15–20%): primary body text, headings, and crisp structural borders (via low-opacity black where subtle).
  - **Dark Purple** (~5–10%): header/structural accents, Tone panel framing, badges, and secondary surface contrast.
  - **Orange** (~3–5%): active controls, focus rings, dropdown/toggle highlights, and primary Tone emphasis.
- **Dark Theme (black + dark purple surfaces, white ink, orange focus):**
  - **Black** (~45–55%): primary page canvas and deep editor background.
  - **Dark Purple** (~25–35%): elevated parameter cards, header/footer bars, and prominent Tone Alignment panel surface.
  - **White** (~15–20%): primary readable text, headings, and subtle borders (via low-opacity white where muted).
  - **Orange** (~5%): active controls, focus rings, highlights, and primary Tone emphasis.

## Step 1 Implementation Checklist

1. **Config Check:** Verify `tsconfig.app.json` strict settings (add `"strict": true` if missing) and confirm `vite.config.ts` keeps `worker: { format: "es" }`.
2. **Theme Tokens (`src/index.css`):** Define the `light` and `dark` theme variables strictly using the four palette colors (and alpha mixes thereof) so all components share one source of truth.
3. **Store (`src/store/`):** Create Zustand state for copy text, `targetTone` (`Casual` | `Corporate` | `Sales` | `Technical`), and `theme` (`light` | `dark`), keeping JSX out of `src/store/`.
4. **Features (`src/features/`) & Root (`src/App.tsx`):** Build the header (with theme toggle), split middle workspace, editor top bar + TipTap editor, equal-sized 7-metric placeholder grid + full-width bottom Tone panel, and bottom disclaimer footer using Tailwind utility classes.
5. **Tests & Exit Gate:**
   - Add concise `// @vitest-environment jsdom` component tests in `src/features/*.test.tsx` and `src/App.test.tsx` covering layout structure, light/dark theme switching, profile dropdown selection, and editor-to-store updates.
   - Run `npx vitest run` and `npm run check` (`biome check --write .`) and confirm both pass.
