import {
	BoundedLruCache,
	BVS_LRU_CACHE_MAX_ENTRIES,
	BVS_MICRO_BATCH_SIZE,
	type BvsMlScores,
	classifyBvsSentence,
	prepareBenefitVsSpecSentences,
	type SentenceClaimClassification,
	scoreBenefitVsSpec,
} from "../engine/benefitVsSpec";
import {
	createEmptyOpeningHookResult,
	createOpeningHookCache,
	OPENING_HOOK_LRU_CACHE_MAX_ENTRIES,
	type OpeningHookMlScores,
	prepareOpeningHook,
	scoreOpeningHook,
} from "../engine/openingHook";
import {
	analyzeSpamDeterministic,
	combineSpamSignals,
	prepareSpamMlInput,
} from "../engine/spam";
import type { SupportedLanguage } from "../engine/textHelpers";
import {
	buildToneCacheKey,
	calibrateToneVoice,
	createToneVoiceCache,
	prepareToneMlInput,
	TONE_LRU_CACHE_MAX_ENTRIES,
	type ToneVoiceRawScores,
} from "../engine/toneAlignment";
import {
	BVS_NLI_BENEFIT_LABEL,
	BVS_NLI_CANDIDATE_LABELS,
	BVS_NLI_HYPOTHESIS_TEMPLATE,
	BVS_NLI_OFFICE_LABEL,
	BVS_NLI_PAIN_LABEL,
	BVS_NLI_SPEC_LABEL,
	type MainToWorkerMessage,
	OPENING_HOOK_NLI_CANDIDATE_LABELS,
	OPENING_HOOK_NLI_FLAT_LABEL,
	OPENING_HOOK_NLI_HYPOTHESIS_TEMPLATE,
	OPENING_HOOK_NLI_PAIN_LABEL,
	OPENING_HOOK_NLI_PROMISE_LABEL,
	SPAM_NLI_CANDIDATE_LABELS,
	SPAM_NLI_HYPOTHESIS_TEMPLATE,
	SPAM_NLI_RISKY_LABEL,
	TONE_NLI_CANDIDATE_LABELS,
	TONE_NLI_CASUAL_LABEL,
	TONE_NLI_CORPORATE_LABEL,
	TONE_NLI_HYPOTHESIS_TEMPLATE,
	TONE_NLI_SALES_LABEL,
	TONE_NLI_TECHNICAL_LABEL,
	type WorkerToMainMessage,
} from "./nliProtocol";

export interface NliProgressEvent {
	readonly status: string;
	readonly file?: string;
	readonly progress?: number;
	readonly loaded?: number;
	readonly total?: number;
}

export interface ZeroShotResultItem {
	readonly labels: readonly string[];
	readonly scores: readonly number[];
}

export type ZeroShotClassifierFn = (
	text: string | readonly string[],
	candidateLabels: readonly string[],
	options?: {
		readonly hypothesis_template?: string;
		readonly multi_label?: boolean;
	},
) => Promise<ZeroShotResultItem | readonly ZeroShotResultItem[]>;

export interface NliWorkerDependencies {
	readonly loadClassifier: (
		onProgress: (event: NliProgressEvent) => void,
	) => Promise<ZeroShotClassifierFn>;
	readonly postMessage: (message: WorkerToMainMessage) => void;
	readonly bvsCacheMaxEntries?: number;
	readonly openingHookCacheMaxEntries?: number;
	readonly toneCacheMaxEntries?: number;
}

function clampProgress(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.min(100, Math.round(value)));
}

function normalizeBatchOutput(
	raw: ZeroShotResultItem | readonly ZeroShotResultItem[],
): readonly ZeroShotResultItem[] {
	return Array.isArray(raw) ? raw : [raw as ZeroShotResultItem];
}

function extractSpamScore(
	raw: ZeroShotResultItem | readonly ZeroShotResultItem[],
): number {
	const item = normalizeBatchOutput(raw)[0];
	if (!item || !Array.isArray(item.labels) || !Array.isArray(item.scores)) {
		return 0;
	}

	const riskyIndex = item.labels.indexOf(SPAM_NLI_RISKY_LABEL);
	if (riskyIndex < 0) {
		return 0;
	}

	const score = item.scores[riskyIndex];
	return typeof score === "number" && Number.isFinite(score) ? score : 0;
}

function extractBvsScores(item: ZeroShotResultItem | undefined): BvsMlScores {
	if (!item || !Array.isArray(item.labels) || !Array.isArray(item.scores)) {
		return { benefit: 0, spec: 0, pain: 0, office: 0 };
	}

	const getScore = (label: string): number => {
		const idx = item.labels.indexOf(label);
		if (idx < 0) {
			return 0;
		}
		const score = item.scores[idx];
		return typeof score === "number" && Number.isFinite(score) ? score : 0;
	};

	return {
		benefit: getScore(BVS_NLI_BENEFIT_LABEL),
		spec: getScore(BVS_NLI_SPEC_LABEL),
		pain: getScore(BVS_NLI_PAIN_LABEL),
		office: getScore(BVS_NLI_OFFICE_LABEL),
	};
}

function extractOpeningHookScores(
	raw: ZeroShotResultItem | readonly ZeroShotResultItem[],
): OpeningHookMlScores {
	const item = normalizeBatchOutput(raw)[0];
	if (!item || !Array.isArray(item.labels) || !Array.isArray(item.scores)) {
		return { pain: 0, promise: 0, flat: 0 };
	}

	const getScore = (label: string): number => {
		const idx = item.labels.indexOf(label);
		if (idx < 0) {
			return 0;
		}
		const score = item.scores[idx];
		return typeof score === "number" && Number.isFinite(score) ? score : 0;
	};

	return {
		pain: getScore(OPENING_HOOK_NLI_PAIN_LABEL),
		promise: getScore(OPENING_HOOK_NLI_PROMISE_LABEL),
		flat: getScore(OPENING_HOOK_NLI_FLAT_LABEL),
	};
}

function extractToneVoiceRawScores(
	raw: ZeroShotResultItem | readonly ZeroShotResultItem[],
): ToneVoiceRawScores {
	const item = normalizeBatchOutput(raw)[0];
	if (!item || !Array.isArray(item.labels) || !Array.isArray(item.scores)) {
		return { Casual: 0.25, Corporate: 0.25, Sales: 0.25, Technical: 0.25 };
	}

	const getScore = (label: string): number => {
		const idx = item.labels.indexOf(label);
		if (idx < 0) {
			return 0;
		}
		const score = item.scores[idx];
		return typeof score === "number" && Number.isFinite(score) ? score : 0;
	};

	return {
		Casual: getScore(TONE_NLI_CASUAL_LABEL),
		Corporate: getScore(TONE_NLI_CORPORATE_LABEL),
		Sales: getScore(TONE_NLI_SALES_LABEL),
		Technical: getScore(TONE_NLI_TECHNICAL_LABEL),
	};
}

function isSupportedLanguage(value: unknown): value is SupportedLanguage {
	return value === "en" || value === "tr";
}

function formatErrorMessage(error: unknown): string {
	if (error instanceof Error && error.message.trim().length > 0) {
		return error.message;
	}
	return "Failed to initialize the multilingual NLI model.";
}

export function createNliWorkerHandler(deps: NliWorkerDependencies) {
	let classifier: ZeroShotClassifierFn | null = null;
	let initPromise: Promise<ZeroShotClassifierFn> | null = null;
	let latestRequestId = 0;
	const sentenceCache = new BoundedLruCache<string, BvsMlScores>(
		deps.bvsCacheMaxEntries ?? BVS_LRU_CACHE_MAX_ENTRIES,
	);
	const openingHookCache = createOpeningHookCache(
		deps.openingHookCacheMaxEntries ?? OPENING_HOOK_LRU_CACHE_MAX_ENTRIES,
	);
	const toneVoiceCache = createToneVoiceCache(
		deps.toneCacheMaxEntries ?? TONE_LRU_CACHE_MAX_ENTRIES,
	);

	const ensureInitialized = async (): Promise<ZeroShotClassifierFn | null> => {
		if (classifier !== null) {
			deps.postMessage({ type: "status", status: "ready" });
			return classifier;
		}

		if (initPromise !== null) {
			try {
				return await initPromise;
			} catch {
				return null;
			}
		}

		const fileBytes = new Map<string, { loaded: number; total: number }>();
		let lastReportedProgress = -1;

		const reportProgress = (progress: number, file?: string) => {
			const clamped = clampProgress(progress);
			if (clamped !== lastReportedProgress || file !== undefined) {
				lastReportedProgress = Math.max(lastReportedProgress, clamped);
				deps.postMessage({
					type: "status",
					status: "downloading",
					progress: lastReportedProgress,
					...(file !== undefined ? { file } : {}),
				});
			}
		};

		deps.postMessage({
			type: "status",
			status: "downloading",
			progress: 0,
		});

		initPromise = deps.loadClassifier((event) => {
			if (
				event.status === "progress_total" &&
				typeof event.progress === "number"
			) {
				reportProgress(event.progress);
				return;
			}

			if (
				event.status === "initiate" ||
				event.status === "download" ||
				event.status === "progress" ||
				event.status === "done"
			) {
				const file = event.file;
				if (file !== undefined) {
					const existing = fileBytes.get(file) ?? { loaded: 0, total: 0 };
					const total =
						typeof event.total === "number" && event.total > 0
							? event.total
							: existing.total;
					const loaded =
						event.status === "done" && total > 0
							? total
							: typeof event.loaded === "number"
								? event.loaded
								: existing.loaded;
					fileBytes.set(file, { loaded, total });
				}

				let sumLoaded = 0;
				let sumTotal = 0;
				for (const entry of fileBytes.values()) {
					if (entry.total > 0) {
						sumLoaded += Math.min(entry.loaded, entry.total);
						sumTotal += entry.total;
					}
				}

				if (sumTotal > 0) {
					reportProgress((sumLoaded / sumTotal) * 100, file);
				} else if (typeof event.progress === "number") {
					reportProgress(event.progress, file);
				}
			}
		});

		try {
			const loaded = await initPromise;
			classifier = loaded;
			deps.postMessage({ type: "status", status: "ready" });
			return loaded;
		} catch (error) {
			initPromise = null;
			classifier = null;
			deps.postMessage({
				type: "status",
				status: "error",
				message: formatErrorMessage(error),
			});
			return null;
		}
	};

	const runBenefitVsSpec = async (
		requestId: number,
		text: string,
		language: SupportedLanguage,
		activeClassifier: ZeroShotClassifierFn,
	): Promise<boolean> => {
		const prepared = prepareBenefitVsSpecSentences(text);

		if (prepared.length === 0) {
			if (requestId !== latestRequestId) {
				return false;
			}
			deps.postMessage({
				type: "benefit-vs-spec-result",
				requestId,
				result: scoreBenefitVsSpec([]),
			});
			return true;
		}

		// Identify unique cache misses so unchanged or duplicate sentences are never re-run
		const uniqueMisses: Array<{
			readonly text: string;
			readonly cacheKey: string;
		}> = [];
		const seenMissKeys = new Set<string>();

		for (const item of prepared) {
			if (
				sentenceCache.get(item.cacheKey) === undefined &&
				!seenMissKeys.has(item.cacheKey)
			) {
				seenMissKeys.add(item.cacheKey);
				uniqueMisses.push(item);
			}
		}

		for (
			let offset = 0;
			offset < uniqueMisses.length;
			offset += BVS_MICRO_BATCH_SIZE
		) {
			if (requestId !== latestRequestId) {
				return false;
			}

			const chunk = uniqueMisses.slice(offset, offset + BVS_MICRO_BATCH_SIZE);
			const batchTexts = chunk.map((item) => item.text);
			const rawBatch = await activeClassifier(
				batchTexts,
				BVS_NLI_CANDIDATE_LABELS,
				{
					hypothesis_template: BVS_NLI_HYPOTHESIS_TEMPLATE,
					multi_label: false,
				},
			);

			if (requestId !== latestRequestId) {
				return false;
			}

			const outputs = normalizeBatchOutput(rawBatch);
			for (let idx = 0; idx < chunk.length; idx += 1) {
				const sentence = chunk[idx];
				if (sentence !== undefined) {
					sentenceCache.set(sentence.cacheKey, extractBvsScores(outputs[idx]));
				}
			}
		}

		if (requestId !== latestRequestId) {
			return false;
		}

		const classifications: SentenceClaimClassification[] = prepared.map(
			(item) => {
				const cached = sentenceCache.get(item.cacheKey);
				if (cached === undefined) {
					return { label: "neutral", confidence: 0, margin: 0 };
				}
				return classifyBvsSentence(item.text, cached, language);
			},
		);

		deps.postMessage({
			type: "benefit-vs-spec-result",
			requestId,
			result: scoreBenefitVsSpec(classifications),
		});
		return true;
	};

	const runOpeningHook = async (
		requestId: number,
		text: string,
		language: SupportedLanguage,
		activeClassifier: ZeroShotClassifierFn,
	): Promise<boolean> => {
		const prepared = prepareOpeningHook(text);
		if (prepared === null) {
			if (requestId !== latestRequestId) {
				return false;
			}
			deps.postMessage({
				type: "opening-hook-result",
				requestId,
				result: createEmptyOpeningHookResult(),
			});
			return true;
		}

		let mlScores = openingHookCache.get(prepared.cacheKey);
		if (mlScores === undefined) {
			if (requestId !== latestRequestId) {
				return false;
			}

			const rawOutput = await activeClassifier(
				prepared.text,
				OPENING_HOOK_NLI_CANDIDATE_LABELS,
				{
					hypothesis_template: OPENING_HOOK_NLI_HYPOTHESIS_TEMPLATE,
					multi_label: true,
				},
			);

			if (requestId !== latestRequestId) {
				return false;
			}

			mlScores = extractOpeningHookScores(rawOutput);
			openingHookCache.set(prepared.cacheKey, mlScores);
		}

		if (requestId !== latestRequestId) {
			return false;
		}

		deps.postMessage({
			type: "opening-hook-result",
			requestId,
			result: scoreOpeningHook(prepared, mlScores, language),
		});
		return true;
	};

	const runToneVoice = async (
		requestId: number,
		text: string,
		language: SupportedLanguage,
		activeClassifier: ZeroShotClassifierFn,
	): Promise<boolean> => {
		const toneInput = prepareToneMlInput(text);
		if (toneInput.length === 0) {
			return true;
		}

		const cacheKey = buildToneCacheKey(toneInput);
		let voiceResult = toneVoiceCache.get(cacheKey);
		if (voiceResult === undefined) {
			if (requestId !== latestRequestId) {
				return false;
			}

			const rawToneOutput = await activeClassifier(
				toneInput,
				TONE_NLI_CANDIDATE_LABELS,
				{
					hypothesis_template: TONE_NLI_HYPOTHESIS_TEMPLATE,
					multi_label: false,
				},
			);

			if (requestId !== latestRequestId) {
				return false;
			}

			voiceResult = calibrateToneVoice(
				extractToneVoiceRawScores(rawToneOutput),
				toneInput,
				language,
			);
			toneVoiceCache.set(cacheKey, voiceResult);
		}

		if (requestId !== latestRequestId) {
			return false;
		}

		deps.postMessage({
			type: "tone-voice-result",
			requestId,
			result: voiceResult,
		});
		return true;
	};

	const handleAnalyze = async (
		requestId: number,
		text: string,
		language: SupportedLanguage,
	): Promise<void> => {
		if (requestId < latestRequestId) {
			return;
		}
		latestRequestId = requestId;

		const deterministic = analyzeSpamDeterministic(text, language);
		const mlInput = prepareSpamMlInput(text);

		// Skip ML inference for empty/whitespace copy
		if (mlInput.length === 0) {
			const emptySpam = combineSpamSignals(deterministic, null);
			if (requestId !== latestRequestId) {
				return;
			}
			deps.postMessage({
				type: "spam-result",
				requestId,
				result: emptySpam,
			});
			deps.postMessage({
				type: "benefit-vs-spec-result",
				requestId,
				result: scoreBenefitVsSpec([]),
			});
			deps.postMessage({
				type: "opening-hook-result",
				requestId,
				result: createEmptyOpeningHookResult(),
			});
			deps.postMessage({ type: "analysis-complete", requestId });
			return;
		}

		const activeClassifier = classifier ?? (await ensureInitialized());
		if (requestId !== latestRequestId) {
			return;
		}

		if (activeClassifier === null) {
			deps.postMessage({
				type: "analysis-error",
				requestId,
				message: "Model is not ready.",
			});
			return;
		}

		try {
			// Step 7: Semantic Spam + Heuristic Fusion
			const rawSpamOutput = await activeClassifier(
				mlInput,
				SPAM_NLI_CANDIDATE_LABELS,
				{
					hypothesis_template: SPAM_NLI_HYPOTHESIS_TEMPLATE,
					multi_label: false,
				},
			);

			if (requestId !== latestRequestId) {
				return;
			}

			const spamScore = extractSpamScore(rawSpamOutput);
			const fusedSpam = combineSpamSignals(deterministic, spamScore);

			deps.postMessage({
				type: "spam-result",
				requestId,
				result: fusedSpam,
			});

			// Step 8: Benefit vs. Spec (micro-batched with LRU cache & cancellation checks)
			const completedBvs = await runBenefitVsSpec(
				requestId,
				text,
				language,
				activeClassifier,
			);
			if (!completedBvs || requestId !== latestRequestId) {
				return;
			}

			// Step 9: Opening Hook (adaptive opener window + LRU cache & cancellation checks)
			const completedHook = await runOpeningHook(
				requestId,
				text,
				language,
				activeClassifier,
			);
			if (!completedHook || requestId !== latestRequestId) {
				return;
			}

			// Step 10: Tone Voice classification (4-profile genre NLI + LRU cache)
			const completedTone = await runToneVoice(
				requestId,
				text,
				language,
				activeClassifier,
			);
			if (!completedTone || requestId !== latestRequestId) {
				return;
			}

			deps.postMessage({ type: "analysis-complete", requestId });
		} catch (error) {
			if (requestId !== latestRequestId) {
				return;
			}
			deps.postMessage({
				type: "analysis-error",
				requestId,
				message: formatErrorMessage(error),
			});
		}
	};

	const handleMessage = async (rawMessage: unknown): Promise<void> => {
		if (typeof rawMessage !== "object" || rawMessage === null) {
			return;
		}

		const message = rawMessage as Partial<MainToWorkerMessage>;
		if (message.type === "init") {
			await ensureInitialized();
			return;
		}

		if (message.type === "analyze") {
			if (
				typeof message.requestId !== "number" ||
				!Number.isInteger(message.requestId) ||
				message.requestId <= 0 ||
				typeof message.text !== "string"
			) {
				return;
			}

			const language: SupportedLanguage = isSupportedLanguage(message.language)
				? message.language
				: "en";
			await handleAnalyze(message.requestId, message.text, language);
		}
	};

	return {
		handleMessage,
	};
}
