import { BoundedLruCache } from "./benefitVsSpec";
import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	splitSentences,
	tokenizeWords,
} from "./textHelpers";

export const OPENING_HOOK_METRIC_ID = "opening-hook";
export const OPENING_HOOK_METRIC_LABEL = "Opening Hook";

/**
 * Adaptive Opener Window, caching, and WASM-calibrated fusion constants.
 *
 * Calibrated directly against `onnxruntime-web` WASM on
 * `onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX` (`onnx/model_quantized.onnx`)
 * using `multi_label: true` (preserving both entailment and contradiction logits).
 */
export const OPENING_HOOK_DEFAULT_SENTENCES = 2;
export const OPENING_HOOK_EXPANDED_SENTENCES = 3;
export const OPENING_HOOK_MIN_TWO_SENTENCE_WORDS = 15;
export const OPENING_HOOK_MAX_CHARS = 500;
export const OPENING_HOOK_LRU_CACHE_MAX_ENTRIES = 300;
export const OPENING_HOOK_CACHE_KEY_PREFIX = "hook:";

/**
 * Empirical per-label neutral priors and spread scales for `multi_label: true`
 * NLI scores under quantized MiniLMv2 WASM, plus fusion and fallback cutoffs.
 */
export const OPENING_HOOK_NLI_PRIORS = {
	pain: 0.11,
	promise: 0.5,
	flat: 0.3,
} as const;

export const OPENING_HOOK_NLI_SCALES = {
	pain: 0.1,
	promise: 0.18,
	flat: 0.12,
} as const;

export const OPENING_HOOK_NLI_WEIGHT = 0.6;
export const OPENING_HOOK_HOOK_CUE_WEIGHT = 0.95;
export const OPENING_HOOK_FLAT_CUE_WEIGHT = 1.05;
export const OPENING_HOOK_MAX_CUE_CONTRIBUTION = 3;

/**
 * WASM fallback thresholds: if `Pain` or `Promise` wins with calibrated
 * confidence below `0.42` or top-vs-runner-up margin below `0.08`, fall back
 * conservatively to `Flat intro`.
 */
export const OPENING_HOOK_MIN_CONFIDENCE = 0.42;
export const OPENING_HOOK_MIN_MARGIN = 0.08;

export type OpeningHookVerdict = "Pain" | "Promise" | "Flat intro";

export interface PreparedOpeningHook {
	readonly text: string;
	readonly cacheKey: string;
	readonly openerSentenceCount: number;
	readonly totalSentences: number;
	readonly wordCount: number;
}

export interface OpeningHookMlScores {
	readonly pain: number;
	readonly promise: number;
	readonly flat: number;
}

export interface OpeningHookDeterministicSignals {
	readonly painHits: number;
	readonly promiseHits: number;
	readonly flatHits: number;
	readonly negatedPainHits: number;
}

export interface OpeningHookResult {
	readonly verdict: OpeningHookVerdict;
	readonly confidencePercent: number;
	readonly openerSentenceCount: number;
	readonly totalSentences: number;
	readonly statDisplay: string;
}

const WORD_START = "(?<![\\p{L}\\p{N}])";
const WORD_END = "(?![\\p{L}\\p{N}])";

function buildUnicodeBoundaryRegex(pattern: string): RegExp {
	return new RegExp(`${WORD_START}(?:${pattern})${WORD_END}`, "gu");
}

/**
 * Strictly linear-time, Unicode-safe bilingual opening-cue patterns.
 * Tested against normalized lowercase text (Turkish-aware via `normalizeCase`)
 * so `İ/i` and `I/ı` casing never slips through.
 */
const FLAT_GREETING_EN_REGEX =
	/^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening)|greetings|welcome\s+to)(?![\p{L}\p{N}])/u;
const FLAT_PREAMBLE_EN_REGEX = buildUnicodeBoundaryRegex(
	[
		"hope\\s+you\\s+are",
		"hope\\s+you['’]re",
		"hope\\s+this\\s+finds\\s+you",
		"i\\s+am\\s+writing\\s+to",
		"i['’]m\\s+writing\\s+to",
		"we\\s+are\\s+pleased\\s+to",
		"please\\s+find\\s+attached",
		"in\\s+this\\s+(?:document|edition|article|post|guide|report)",
		"meeting\\s+(?:minutes|notes)",
		"thanks?\\s+for\\s+joining",
		"below\\s+is\\s+(?:the\\s+)?summary",
		"company\\s+news",
		"office\\s+hours",
		"quarterly\\s+roadmap",
		"will\\s+close\\s+early",
		"for\\s+your\\s+reference",
	].join("|"),
);

const FLAT_GREETING_TR_REGEX =
	/^(?:merhaba|selam|selamlar|günaydın|iyi\s+günler|iyi\s+çalışmalar|sayın|değerli|hoş\s+geldiniz)(?![\p{L}\p{N}])/u;
const FLAT_PREAMBLE_TR_REGEX = buildUnicodeBoundaryRegex(
	[
		"hoş\\s+geldiniz",
		"umarım\\s+(?:haftanız|iyisiniz|her\\s+şey)",
		"paylaşmak\\s+için\\s+yazıyorum",
		"ekte\\s+paylaşıyorum",
		"bu\\s+(?:sayıda|belgede|yazıda|raporda)",
		"toplantı(?:nın)?\\s+notlar\\p{L}*",
		"katılımınız\\s+için\\s+teşekkür\\p{L}*",
		"özetini\\s+aşağıda",
		"bilgilendirme\\s+paylaşmak",
		"kapalı\\s+olacaktır",
		"çalışma\\s+takvimini\\s+özetliyoruz",
	].join("|"),
);

const FLAT_TECH_SPEC_REGEX = buildUnicodeBoundaryRegex(
	[
		// Software / architecture / security
		"react\\s*\\d*",
		"typescript",
		"javascript",
		"postgresql",
		"redis",
		"rest\\s+(?:api|endpoints?)",
		"https",
		"oauth\\d*",
		"json",
		"wasm",
		"onnx",
		"browser\\s+memory",
		"tarayıcı\\s+belleğinde",
		"uç\\s+noktaları",
		"kimlik\\s+doğrulama\\p{L}*",
		"üzerinde\\s+çalışır",
		// Hardware / physical specs & units
		"\\d+(?:[.,]\\d+)?\\s*(?:kg|g|mm|cm|inç|inch|hz|ghz|mhz|gb|tb|mb|mah|wh|db|kbps|w|mp|megapixel\\p{L}*|megapiksel\\p{L}*)",
		"oled",
		"amoled",
		"lcd",
		"thunderbolt\\s*\\d*",
		"usb-?c",
		"hdmi",
		"sdxc",
		"bluetooth",
		"nvme",
		"ssd",
		"pcie",
		"cnc",
		"unibody",
		"alüminyum\\s+gövde\\p{L}*",
		"yenileme\\s+hızı",
		"bağlantı\\s+noktası",
		"kamera\\s+sensörü",
		"dinamik\\s+sürücü",
		"dsp\\s+yongası",
		"gürültü\\s+engelleme",
		"ip\\d{2}",
	].join("|"),
);

const NEGATED_PAIN_EN_REGEX = buildUnicodeBoundaryRegex(
	"(?:zero|no|without|eliminate|eliminates|eliminating|end|ends|stop|stops)\\s+(?:\\p{L}+\\s+){0,2}(?:bottlenecks?|errors?|delays?|churn|headaches?|friction|busywork|bugs?|outages?)",
);

const NEGATED_PAIN_TR_REGEX = buildUnicodeBoundaryRegex(
	"(?:sıfır\\s+(?:hata|kesinti|gecikme|sorun)|(?:hata|gecikme|sorun|kesinti)\\s+olmadan)",
);

const PAIN_EN_REGEX = buildUnicodeBoundaryRegex(
	[
		"wastes?",
		"wasting",
		"burns?",
		"burning",
		"churn(?:ing)?",
		"leaks?",
		"leaking",
		"breaks?",
		"breaking",
		"broken",
		"stalls?",
		"costly",
		"costs?\\s+(?:your|you|us|real)",
		"los(?:e|es|ing)",
		"tired\\s+of",
		"struggl(?:e|es|ing)",
		"missed\\s+\\p{L}+",
		"fines?",
		"errors?",
		"regressions?",
		"bottlenecks?",
		"quitting",
		"bounces?",
		"silently\\s+kill\\p{L}*",
		"frustrat(?:ed|ing)",
		"headaches?",
		"overwhelmed",
		"stuck\\s+(?:in|with)",
		"falling\\s+behind",
		"bleeding",
	].join("|"),
);

const PAIN_TR_REGEX = buildUnicodeBoundaryRegex(
	[
		"kaybediyor\\p{L}*",
		"kaybı\\p{L}*",
		"kaybettiriyor\\p{L}*",
		"boşa\\s+gidiyor\\p{L}*",
		"yorulmadınız\\s+mı",
		"bozulan",
		"hatalar\\p{L}*",
		"maliyet\\p{L}*",
		"geciken",
		"geç\\s+teslim",
		"aksatıyor\\p{L}*",
		"gözden\\s+kaçıyor\\p{L}*",
		"zarar\\s+gör\\p{L}*",
		"iadeler\\s+artıyor",
		"kopukluk\\p{L}*",
		"güvenlik\\s+açık\\p{L}*",
		"yavaş\\s+açılan",
		"gelirinden\\s+çalıyor",
		"zorlanıyor\\p{L}*",
		"tükeniyor\\p{L}*",
		"sıkıntı\\p{L}*",
		"sorun(?:lar)?",
	].join("|"),
);

const PROMISE_EN_REGEX = buildUnicodeBoundaryRegex(
	[
		"save\\s+\\d+",
		"saving\\s+\\d+",
		"cut\\s+(?:your\\s+)?\\p{L}+\\s+(?:\\p{L}+\\s+)?in\\s+half",
		"twice\\s+as\\s+fast",
		"doubl(?:e|ing)",
		"grow\\s+\\p{L}+",
		"lift\\s+\\p{L}+",
		"boost\\s+\\p{L}+",
		"unlock\\s+\\p{L}+",
		"discover\\s+(?:the|how)",
		"what\\s+if",
		"imagine\\s+\\p{L}+",
		"here\\s+is\\s+how",
		"instant\\s+\\p{L}+",
		"in\\s+(?:under\\s+)?(?:\\p{L}+\\s+)?minutes",
		"without\\s+(?:spending|another)",
	].join("|"),
);

const PROMISE_TR_REGEX = buildUnicodeBoundaryRegex(
	[
		"kazandıran",
		"kazanın",
		"yarıya\\s+indir\\p{L}*",
		"keşfedin",
		"ister\\s+misiniz",
		"iki\\s+kat",
		"ikiye\\s+katla\\p{L}*",
		"artırın",
		"hızlandırın",
		"tek\\s+tıkla",
		"yükseltebilir\\p{L}*",
		"ilk\\s+günden",
		"sırrını",
		"netlik\\s+sağlayın",
		"saniyeler\\s+içinde",
		"hemen\\s+deneyin",
		"dönüştüren",
		"kolayca",
	].join("|"),
);

function countRegexMatches(text: string, regex: RegExp): number {
	const fresh = new RegExp(regex.source, regex.flags);
	let count = 0;
	for (const _ of text.matchAll(fresh)) {
		count += 1;
	}
	return count;
}

function clampUnitInterval(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.min(1, value));
}

function softmaxThree(
	a: number,
	b: number,
	c: number,
): [number, number, number] {
	const maxVal = Math.max(a, b, c);
	const expA = Math.exp(a - maxVal);
	const expB = Math.exp(b - maxVal);
	const expC = Math.exp(c - maxVal);
	const sum = expA + expB + expC;
	if (!Number.isFinite(sum) || sum <= 0) {
		return [1 / 3, 1 / 3, 1 / 3];
	}
	return [expA / sum, expB / sum, expC / sum];
}

export function createOpeningHookCache(
	maxEntries: number = OPENING_HOOK_LRU_CACHE_MAX_ENTRIES,
): BoundedLruCache<string, OpeningHookMlScores> {
	return new BoundedLruCache<string, OpeningHookMlScores>(maxEntries);
}

export function normalizeAndCapOpener(rawOpener: string): string {
	const collapsed = rawOpener.replace(/\s+/gu, " ").trim();
	if (collapsed.length <= OPENING_HOOK_MAX_CHARS) {
		return collapsed;
	}
	return collapsed.slice(0, OPENING_HOOK_MAX_CHARS).trimEnd();
}

export function buildOpeningHookCacheKey(normalizedOpener: string): string {
	return `${OPENING_HOOK_CACHE_KEY_PREFIX}${normalizedOpener}`;
}

/**
 * Adaptive Opener Window:
 * - Uses shared bilingual `splitSentences` to compute `totalSentences`.
 * - Selects the first 1 sentence when `totalSentences === 1`.
 * - Selects the first 2 sentences for normal drafts, expanding to 3 only when
 *   `totalSentences >= 3` and the first 2 sentences total fewer than 15 words.
 * - Collapses whitespace and caps at `OPENING_HOOK_MAX_CHARS` (500 chars).
 */
export function prepareOpeningHook(text: string): PreparedOpeningHook | null {
	if (text.trim().length === 0) {
		return null;
	}

	const sentences = splitSentences(text);
	const totalSentences = sentences.length;
	if (totalSentences === 0) {
		return null;
	}

	let openerSentenceCount = 1;
	if (totalSentences >= OPENING_HOOK_DEFAULT_SENTENCES) {
		const firstTwoText = `${sentences[0]?.text ?? ""} ${sentences[1]?.text ?? ""}`;
		const firstTwoWords = tokenizeWords(firstTwoText).length;
		if (
			totalSentences >= OPENING_HOOK_EXPANDED_SENTENCES &&
			firstTwoWords < OPENING_HOOK_MIN_TWO_SENTENCE_WORDS
		) {
			openerSentenceCount = OPENING_HOOK_EXPANDED_SENTENCES;
		} else {
			openerSentenceCount = OPENING_HOOK_DEFAULT_SENTENCES;
		}
	}

	const rawOpener = sentences
		.slice(0, openerSentenceCount)
		.map((span) => span.text)
		.join(" ");
	const normalized = normalizeAndCapOpener(rawOpener);
	if (normalized.length === 0) {
		return null;
	}

	return {
		text: normalized,
		cacheKey: buildOpeningHookCacheKey(normalized),
		openerSentenceCount,
		totalSentences,
		wordCount: tokenizeWords(normalized).length,
	};
}

export function analyzeOpeningHookDeterministic(
	openerText: string,
	language?: SupportedLanguage,
): OpeningHookDeterministicSignals {
	if (openerText.trim().length === 0) {
		return {
			painHits: 0,
			promiseHits: 0,
			flatHits: 0,
			negatedPainHits: 0,
		};
	}

	const resolvedLanguage = language ?? detectLanguage(openerText);
	const normalized = normalizeCase(openerText, resolvedLanguage);

	const hasGreeting =
		FLAT_GREETING_EN_REGEX.test(normalized) ||
		FLAT_GREETING_TR_REGEX.test(normalized);
	const flatHits =
		(hasGreeting ? 2 : 0) +
		countRegexMatches(normalized, FLAT_PREAMBLE_EN_REGEX) * 1.5 +
		countRegexMatches(normalized, FLAT_PREAMBLE_TR_REGEX) * 1.5 +
		countRegexMatches(normalized, FLAT_TECH_SPEC_REGEX) * 1.2;

	const negatedPainHits =
		countRegexMatches(normalized, NEGATED_PAIN_EN_REGEX) +
		countRegexMatches(normalized, NEGATED_PAIN_TR_REGEX);

	const rawPainHits =
		countRegexMatches(normalized, PAIN_EN_REGEX) +
		countRegexMatches(normalized, PAIN_TR_REGEX);
	const painHits = Math.max(0, rawPainHits - negatedPainHits);

	const promiseHits =
		countRegexMatches(normalized, PROMISE_EN_REGEX) +
		countRegexMatches(normalized, PROMISE_TR_REGEX) +
		negatedPainHits;

	return {
		painHits,
		promiseHits,
		flatHits,
		negatedPainHits,
	};
}

export function formatOpeningHookStat(
	confidencePercent: number,
	openerSentenceCount: number,
	totalSentences: number,
): string {
	if (totalSentences <= 0 || openerSentenceCount <= 0) {
		return "—";
	}
	const sentenceUnit = totalSentences === 1 ? "sentence" : "sentences";
	return `${confidencePercent}% · first ${openerSentenceCount} of ${totalSentences} ${sentenceUnit}`;
}

export function createEmptyOpeningHookResult(): OpeningHookResult {
	return {
		verdict: "Flat intro",
		confidencePercent: 0,
		openerSentenceCount: 0,
		totalSentences: 0,
		statDisplay: "—",
	};
}

/**
 * Combines prior-centered WASM `multi_label: true` NLI scores with bilingual
 * deterministic opening-hook signals and applies the calibrated WASM fallback
 * rule (`Flat intro` when a Pain/Promise win fails confidence or margin cutoffs).
 */
export function scoreOpeningHook(
	prepared: PreparedOpeningHook,
	mlScores: OpeningHookMlScores,
	language?: SupportedLanguage,
): OpeningHookResult {
	const cues = analyzeOpeningHookDeterministic(prepared.text, language);

	const mlPain = clampUnitInterval(mlScores.pain);
	const mlPromise = clampUnitInterval(mlScores.promise);
	const mlFlat = clampUnitInterval(mlScores.flat);

	const nliPain =
		(mlPain - OPENING_HOOK_NLI_PRIORS.pain) / OPENING_HOOK_NLI_SCALES.pain;
	const nliPromise =
		(mlPromise - OPENING_HOOK_NLI_PRIORS.promise) /
		OPENING_HOOK_NLI_SCALES.promise;
	const nliFlat =
		(mlFlat - OPENING_HOOK_NLI_PRIORS.flat) / OPENING_HOOK_NLI_SCALES.flat;

	const painLogit =
		nliPain * OPENING_HOOK_NLI_WEIGHT +
		Math.min(cues.painHits, OPENING_HOOK_MAX_CUE_CONTRIBUTION) *
			OPENING_HOOK_HOOK_CUE_WEIGHT;
	const promiseLogit =
		nliPromise * OPENING_HOOK_NLI_WEIGHT +
		Math.min(cues.promiseHits, OPENING_HOOK_MAX_CUE_CONTRIBUTION) *
			OPENING_HOOK_HOOK_CUE_WEIGHT;
	const flatLogit =
		nliFlat * OPENING_HOOK_NLI_WEIGHT +
		Math.min(cues.flatHits, OPENING_HOOK_MAX_CUE_CONTRIBUTION) *
			OPENING_HOOK_FLAT_CUE_WEIGHT;

	const [painProb, promiseProb, flatProb] = softmaxThree(
		painLogit,
		promiseLogit,
		flatLogit,
	);

	const candidates: Array<{
		readonly verdict: OpeningHookVerdict;
		readonly score: number;
	}> = [
		{ verdict: "Pain", score: painProb },
		{ verdict: "Promise", score: promiseProb },
		{ verdict: "Flat intro", score: flatProb },
	];
	candidates.sort((a, b) => b.score - a.score);

	const top = candidates[0] ?? {
		verdict: "Flat intro" as const,
		score: flatProb,
	};
	const second = candidates[1] ?? { verdict: "Flat intro" as const, score: 0 };
	const margin = Math.max(0, top.score - second.score);

	const fellBackToFlat =
		top.verdict !== "Flat intro" &&
		(top.score < OPENING_HOOK_MIN_CONFIDENCE ||
			margin < OPENING_HOOK_MIN_MARGIN);

	const finalVerdict: OpeningHookVerdict = fellBackToFlat
		? "Flat intro"
		: top.verdict;
	const finalScore = fellBackToFlat ? flatProb : top.score;
	const confidencePercent = Math.round(finalScore * 100);

	return {
		verdict: finalVerdict,
		confidencePercent,
		openerSentenceCount: prepared.openerSentenceCount,
		totalSentences: prepared.totalSentences,
		statDisplay: formatOpeningHookStat(
			confidencePercent,
			prepared.openerSentenceCount,
			prepared.totalSentences,
		),
	};
}
