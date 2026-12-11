# Roadmap: analyze-text

Real-time copywriting and tone diagnostics supporting **English (`en`)** and **Turkish (`tr`)** copy inputs (UI and docs remain in English). Deterministic (`Dict` / `JS + Dict`) parameters go first in `src/engine/`. ML parameters (`Steps 7–10`) share **one quantized multilingual NLI worker** (`Xenova/mDeBERTa-v3-base-xnli`, `dtype: 'q8'`, `env.allowLocalModels = false`, `env.useBrowserCache = true`) off the main thread in `src/workers/`, debounced (~1 s after typing stops) with monotonic `requestId` cancellation, worker lifecycle states (`idle`, `downloading` with progress, `ready`, `unavailable`) in `src/services/` + Zustand, and sequential execution (**7 → 8 → 9 → 10**) emitting incremental results as each step completes. All 7 copy metrics (`Steps 3–9`) feed into **Step 10 (Tone)**, which evaluates overall alignment using a distinct scoring formula and signal weighting for each selected **Target Tone Profile**.

- [ ] **1. Base UI Shell, Header, Copy Editor & Bottom Disclaimer**
  - **Config Check (`package.json`, `tsconfig.app.json`, `vite.config.ts`):** Verify TypeScript strict settings and Vite ES worker bundling (`worker: { format: 'es' }`) before building.
  - **Theming & Palette (`src/index.css`, `src/store/`, `src/features/`):** Support **Light** and **Dark** themes built exclusively from **dark purple**, **white**, **black**, and **orange** by varying their usage rates between modes (plus a light/dark toggle in the header).
  - **Header (`src/App.tsx`, `src/features/`):** Project title (`analyze-text`) on top, concise subtitle describing its purpose (real-time copywriting and tone diagnostics), and theme toggle.
  - **Middle Split Layout (`src/App.tsx`, `src/features/`):** Two side-by-side sections separated down the middle:
    - **Left — Editor & Controls (`src/features/`, `src/store/`):** A top bar above the editor containing a **Reading Time** slot on the left and a **Target Tone Profile** dropdown (`Casual`, `Corporate`, `Sales`, `Technical`) on the right, backed by Zustand. Below it sits the TipTap rich-text copy editor (supporting drag-and-drop text import), extracting plain text with explicit paragraph breaks (`editor.getText({ blockSeparator: '\n\n' })`) and debouncing store updates (~80 ms) so typing stays responsive and paragraphs never concatenate without whitespace.
    - **Right — Parameters (`src/features/`):** Empty/placeholder states only (no analysis logic yet). The **7 Copy Metrics** cover equal space in a uniform layout, while the **Tone Alignment** panel sits at the **bottom** spanning the **full horizontal width** of the right section as the main focus.
  - **Footer Bar (`src/App.tsx`, `src/features/`):** Pinned to the bottom with a disclaimer stating that scores/classifications are automated heuristic/ML predictions—not guarantees—and the user is solely responsible for the copy they publish or send.

- [ ] **2. Estimated Reading Time & Shared Text Helpers (Editor Top-Left)**
  - **Definition:** Estimates reading duration at ~200–225 WPM to gauge pacing, and establishes shared bilingual tokenization/language helpers in `src/engine/`.
  - **Logic (`src/engine/`):** Pure functions using Unicode-aware word boundaries (`\p{L}` / `\p{N}` with `/u` flag so Turkish characters `ı, ğ, ü, ş, ö, ç` are never split by ASCII `\b`), lightweight `en` | `tr` language detection, and sentence splitting that treats `\n\n` paragraph breaks as boundaries while respecting `en`/`tr` abbreviations (`Mr.`, `Dr.`, `Av.`, `vb.`, `bkz.`) and decimals. Return `0` minutes when empty/whitespace (`< 1 min` or `1 min` display for short snippets).
  - **UI (`src/features/`, `src/App.tsx`):** Render reading time in the top-left bar above the text editor.

- [ ] **3. Ego Ratio (`Dict`)**
  - **Definition:** Measures reader-centricity vs. self-focus by comparing sender pronouns—singular and plural (`I`, `me`, `my`, `mine`, `myself`, `we`, `our`, `ours`, `us`, `ourselves` / `ben`, `biz`, `benim`, `bizim`, `bana`, `bize`)—against reader pronouns (`you`, `your`, `yours`, `yourself`, `yourselves` / `sen`, `siz`, `senin`, `sizin`, `sana`, `size`), weighted heavier in the opening 2–3 sentences.
  - **Logic (`src/engine/`):** Case-insensitive Unicode word-boundary matching (`toLocaleLowerCase('tr')` when `tr` is detected) with opening-sentence weighting; handle zero-pronoun and one-sided cases without `NaN` or division-by-zero errors.
  - **UI (`src/features/`):** Stacked card: verdict (`You-led`, `Balanced`, `We-heavy`, `No pronouns`) over stat (`1:4 I/We:You`).

- [ ] **4. Authority (`Dict`, formerly Hedging)**
  - **Definition:** Measures conviction by detecting qualifiers and softeners that erode certainty (`maybe`, `might`, `perhaps`, `possibly`, `sort of`, `kind of`, `try to`, `hopefully`, `somewhat`, `a bit`, `arguably`, plus `just` only when followed by a softening verb such as `just wanted`/`just checking`; Turkish: `belki`, `sanırım`, `galiba`, `biraz`, `muhtemelen`, `bir nevi`, `sanki`).
  - **Logic (`src/engine/`):** Match single- and multi-word weakeners via Unicode word/phrase boundaries, normalized by word count.
  - **UI (`src/features/`):** Stacked card: verdict (`Strong`, `Moderate`, `Weak`) over stat (`0 weakeners`).

- [ ] **5. Passive Voice (`Dict`)**
  - **Definition:** Identifies passive verb constructions that obscure the actor and slow momentum—in English (`be` auxiliary + optional adverb + regular `-ed` or irregular past participle) and in Turkish (verb-stem passive suffixes `-ıl/-il/-ul/-ül`, `-ın/-in/-un/-ün` followed by tense/mood markers).
  - **Logic (`src/engine/`):** Route by detected language (`en` | `tr`). For English, match regular `-ed` forms (filtering common predicate adjectives like `is ready`, `is available`) plus a compact dictionary of common irregular past participles (`written`, `built`, `sent`, `made`, `taken`, `given`, `found`, etc.). For Turkish, match passive suffix morphology on verb stems while excluding common lexicalized non-passive words.
  - **UI (`src/features/`):** Stacked card: verdict (`Active`, `Mixed`, `Passive-heavy`) over stat (`0 passive`).

- [ ] **6. Sensory & Concrete (`JS + Dict`)**
  - **Definition:** Contrasts tangible structural anchors (numbers, `%`, currency `$`/`€`/`£`/`₺`/`TL`, metrics/units, timeframes like `min`/`hr`/`days`/`saat`/`gün`/`ay`/`yıl`) against vague corporate abstractions (`synergy`, `leverage`, `optimize`, `solution`, `innovative`, `seamless`, `world-class`, `various`, `things` / `sinerji`, `inovatif`, `uçtan uca`, `katma değer`, `çözüm`, `bütünsel`, `çeşitli`).
  - **Logic (`src/engine/`):** Extract numeric, currency, metric, and timeframe patterns via JS regex (avoiding a bloated general physical-noun dictionary) and weigh concrete anchors against `en`/`tr` abstract buzzwords.
  - **UI (`src/features/`):** Stacked card: verdict (`Concrete`, `Mixed`, `Too abstract`) over stat (`5 anchors · 1 buzzword`).

- [ ] **7. Spam (`JS + ML`)**
  - **Definition:** Evaluates deliverability and trust risk by combining deterministic surface triggers (`ALL CAPS`, excessive `!!!`, phrases like `act now`, `100% free`, `guaranteed` / `hemen tıkla`, `%100 ücretsiz`, `garantili`, `sınırlı süre`, `kaçırma`) with semantic detection of aggressive outreach or manipulation.
  - **Logic (`src/engine/` + `src/workers/`):** Compute deterministic surface triggers in `src/engine/` and run zero-shot semantic spam classification in the shared NLI worker. Combine both signals by taking the higher-risk verdict (`Spam risk`, `Caution`, `Clean`), falling back immediately to deterministic triggers while model weights are downloading or offline.
  - **UI (`src/features/`):** Stacked card: verdict (`Clean`, `Caution`, `Spam risk`) over stat (`94% confidence` or `0 triggers`).

- [ ] **8. Benefit vs. Spec (`ML`)**
  - **Definition:** Measures customer-outcome focus by classifying copy statements into **Benefits** (reader outcomes, saved time/money, risk reduction) vs. **Specs** (product features, technical attributes, implementation details).
  - **Logic (`src/workers/`):** Filter out sentences shorter than **4 words**, truncate sentences at **250 chars**, and cap evaluation at the **first 12 valid sentences** sent to the shared NLI worker in a single batched inference call. Use descriptive English NLI candidate clauses (`Benefit`, `Spec`, `Neutral`—leveraging XNLI cross-lingual transfer for both `en` and `tr` inputs), ignore sentences where `Neutral` wins or top confidence is `< 0.45`, and cache results in a `Map<string, Classification>` keyed by trimmed sentence so unchanged sentences are never re-run. Compute `benefitShare = B / (B + S)` (`Benefit-led` >= 60%, `Balanced` 40–59%, `Spec-heavy` < 40%, `No claims` when `B + S = 0`).
  - **UI (`src/features/`):** Stacked card: verdict (`Benefit-led`, `Balanced`, `Spec-heavy`, `No claims`) over stat (`72% benefit` or `—`).

- [ ] **9. Opening Hook (`ML`)**
  - **Definition:** Evaluates lead strength by classifying the first 2–3 sentences into persuasive drivers (**Curiosity**, **Pain**, **Desire**) vs. a **Flat intro** (generic preamble or low-tension opener).
  - **Logic (`src/engine/` + `src/workers/`):** Extract the first 2–3 sentences in `src/engine/` via the shared sentence splitter, then classify them in the shared NLI worker using descriptive `hypothesis_template` clauses for each hook driver rather than bare labels.
  - **UI (`src/features/`):** Stacked card: verdict (`Curiosity`, `Pain`, `Desire`, `Flat intro`) over stat (`84% confidence`).

- [ ] **10. Tone (`ML`)**
  - **Definition:** Synthesizes all 7 copy diagnostics alongside ML voice classification to evaluate overall alignment against the user's selected **Target Tone Profile** (`Casual`, `Corporate`, `Sales`, `Technical`). Every parameter (`Ego Ratio`, `Authority`, `Passive Voice`, `Sensory & Concrete`, `Spam`, `Benefit vs. Spec`, `Opening Hook`) feeds into Step 10, and **each target profile uses a distinct scoring formula and signal weighting** to judge alignment.
  - **Logic (`src/engine/` + `src/workers/`):** Run zero-shot voice classification across the 4 profiles in the shared NLI worker, then apply profile-specific alignment formulas in `src/engine/` that weight the 7 copy metrics differently per selected profile (e.g., `Sales` rewards `You-led`, strong `Opening Hook`, `Benefit-led`, and penalizes `Spam risk`; `Technical` rewards `Spec-heavy`, `Concrete`, and `Strong` authority; `Corporate` rewards balanced `Ego Ratio`, `Strong` authority, `Concrete` anchors, and zero `Spam risk`; `Casual` rewards conversational voice without penalizing relaxed structure).
  - **UI (`src/features/`):** Display alignment verdict (`Matches [Profile]`, `Mixed`, `Off-tone`), detected dominant voice with confidence (e.g., `Detected: Corporate (81%)`), a subtle 4-profile percentage breakdown, and worker states (`Downloading model...`, `Analyzing...`, `—`).
