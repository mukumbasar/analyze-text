# Roadmap: analyze-text

Deterministic (`Dict` / `JS + Dict`) parameters go first in `src/engine/`, followed by `ML` / `JS + ML` parameters off the main thread in `src/workers/`. Steps `3`–`10` are the **8 core analysis parameters**.

- [ ] **1. Base UI Shell, Header, Copy Editor & Bottom Disclaimer**
  - **Header (`src/App.tsx`, `src/features/`):** Project title (`analyze-text`) and concise subtitle describing its purpose (real-time copywriting and tone diagnostics).
  - **Editor & Controls (`src/features/`, `src/store/`):** TipTap rich-text copy editor and a **Target Tone Profile** selector (`Casual`, `Corporate`, `Sales`, `Technical`) backed by Zustand.
  - **Results Container (`src/features/`):** Layout displaying empty/placeholder states (no analysis logic yet), visually separating a dedicated **Tone Alignment** panel (Step 10, paired with the selected profile) from the grid/list of the remaining **7 Copy Metrics** (Steps 3–9).
  - **Footer Bar (`src/App.tsx`, `src/features/`):** Pinned to the bottom with a reserved bottom-left slot (for Step 2) and a disclaimer stating that scores/classifications are automated heuristic/ML predictions—not guarantees—and the user is solely responsible for the copy they publish or send.

- [ ] **2. Estimated Reading Time (Bottom-Left)**
  - **Definition:** Estimates reading duration at ~200–225 WPM to gauge pacing.
  - **Logic (`src/engine/`):** Pure function returning estimated reading time in minutes from tokenized word count (`0` when empty/whitespace; clean display for short snippets like `< 1 min` or `1 min`).
  - **UI (`src/features/`, `src/App.tsx`):** Render reading time pinned to the bottom-left footer slot.

- [ ] **3. Ego Ratio (`Dict`)**
  - **Definition:** Measures reader-centricity vs. self-focus by comparing sender pronouns (`we`, `our`, `ours`, `us`, `ourselves`) against reader pronouns (`you`, `your`, `yours`, `yourself`, `yourselves`), weighted heavier in the opening 2–3 sentences.
  - **Logic (`src/engine/`):** Case-insensitive word-boundary matching with opening-sentence weighting; handle zero-pronoun and one-sided cases without `NaN` or division-by-zero errors.
  - **UI (`src/features/`):** Stacked card: verdict (`You-led`, `Balanced`, `We-heavy`, `No pronouns`) over stat (`1:4 We/You`).

- [ ] **4. Authority (`Dict`, formerly Hedging)**
  - **Definition:** Measures conviction by detecting qualifiers and softeners that erode certainty (`maybe`, `might`, `perhaps`, `possibly`, `sort of`, `kind of`, `try to`, `just`, `hopefully`, `somewhat`, `a bit`, `arguably`).
  - **Logic (`src/engine/`):** Match single- and multi-word weakeners via word/phrase boundaries, normalized by word count.
  - **UI (`src/features/`):** Stacked card: verdict (`Strong`, `Moderate`, `Weak`) over stat (`0 weakeners`).

- [ ] **5. Passive Voice (`Dict`)**
  - **Definition:** Identifies passive verb constructions (`be` auxiliary + optional adverb + regular `-ed` or irregular past participle) that obscure the actor and slow momentum.
  - **Logic (`src/engine/`):** Match passive constructions while filtering common predicate adjectives (e.g., `is ready`, `is available`) to minimize false positives.
  - **UI (`src/features/`):** Stacked card: verdict (`Active`, `Mixed`, `Passive-heavy`) over stat (`0 passive`).

- [ ] **6. Sensory & Concrete (`JS + Dict`)**
  - **Definition:** Contrasts tangible anchors (numbers, `%`, currency/metrics, timeframes, sensory/concrete words) against vague corporate abstractions (`synergy`, `leverage`, `optimize`, `solution`, `innovative`, `seamless`, `world-class`, `various`, `things`).
  - **Logic (`src/engine/`):** Extract numeric/metric/timeframe patterns with JS regex and weigh dictionary-backed concrete terms against abstract fillers.
  - **UI (`src/features/`):** Stacked card: verdict (`Concrete`, `Mixed`, `Too abstract`) over stat (`5 anchors · 1 buzzword`).

- [ ] **7. Spam (`JS + ML`)**
  - **Definition:** Evaluates deliverability and trust risk by combining surface triggers (`ALL CAPS`, excessive `!!!`, phrases like `act now`, `100% free`, `guaranteed`) with semantic detection of aggressive cold outreach or scammy manipulation.
  - **Logic (`src/engine/` + `src/workers/` + `src/services/`):** Compute deterministic surface heuristics in `src/engine/`, run off-main-thread `@huggingface/transformers` classification in `src/workers/`, and expose a typed worker client bridge in `src/services/`.
  - **UI (`src/features/`):** Stacked card: verdict (`Clean`, `Caution`, `Spam risk`) over stat (`94% confidence` or `0 triggers`).

- [ ] **8. Benefit vs. Spec (`ML`)**
  - **Definition:** Measures customer-outcome focus by classifying copy statements into **Benefits** (reader outcomes, saved time/money, risk reduction) vs. **Specs** (product features, technical attributes, implementation details).
  - **Logic (`src/workers/`):** Classify statements off the main thread via `@huggingface/transformers` (ignoring neutral filler) and compute benefit-to-spec share.
  - **UI (`src/features/`):** Stacked card: verdict (`Benefit-led`, `Balanced`, `Spec-heavy`) over stat (`72% benefit`).

- [ ] **9. Opening Hook (`ML`)**
  - **Definition:** Evaluates lead strength by classifying the first 2–3 sentences into persuasive drivers (**Curiosity**, **Pain**, **Desire**) vs. a **Flat intro** (generic preamble or low-tension opener).
  - **Logic (`src/engine/` + `src/workers/`):** Deterministically extract the first 2–3 sentences in `src/engine/` (handling abbreviations and decimals), then classify them via `@huggingface/transformers` in `src/workers/`.
  - **UI (`src/features/`):** Stacked card: verdict (`Curiosity`, `Pain`, `Desire`, `Flat intro`) over stat (`84% confidence`).

- [ ] **10. Tone (`ML`)**
  - **Definition:** Identifies the copy's dominant stylistic voice and checks alignment against the user's selected **Target Tone Profile** (`Casual`, `Corporate`, `Sales`, `Technical`).
  - **Logic (`src/workers/`):** Run zero-shot classification via `@huggingface/transformers` in `src/workers/` across the 4 profiles and compare confidence scores against the active target profile.
  - **UI (`src/features/`):** Display alignment verdict (`Matches [Profile]`, `Mixed`, `Off-tone`), detected dominant voice with confidence (e.g., `Detected: Corporate (81%)`), a subtle 4-profile percentage breakdown, and worker states (`Loading model...`, `Analyzing...`, `—`).
