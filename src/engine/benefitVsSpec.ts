import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	splitSentences,
	tokenizeWords,
} from "./textHelpers";

export const BENEFIT_VS_SPEC_METRIC_ID = "benefit-vs-spec";
export const BENEFIT_VS_SPEC_METRIC_LABEL = "Benefit vs. Spec";

/**
 * Sentence eligibility, batching, WASM-calibrated fusion, and caching constants.
 *
 * Calibrated directly against `onnxruntime-web` WASM on
 * `onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX` (`onnx/model_quantized.onnx`)
 * using `multi_label: false` across 4 internal NLI clauses (`benefit`, `spec`,
 * `pain`, `office`) fused with bilingual deterministic cues.
 */
export const BVS_MIN_SENTENCE_WORDS = 4;
export const BVS_MAX_SENTENCE_CHARS = 250;
export const BVS_MAX_SENTENCES = 10;
export const BVS_MICRO_BATCH_SIZE = 3;
export const BVS_MIN_CONFIDENCE = 0.44;
export const BVS_MIN_MARGIN = 0.08;
/**
 * Stricter confidence & margin gate when a sentence has zero deterministic
 * cues for its winning claim (`benefit` or `spec`) so friendly casual/corporate
 * statements do not leak into Benefit/Spec while high-confidence pure-NLI
 * semantic claims still pass.
 */
export const BVS_PURE_NLI_MIN_CONFIDENCE = 0.62;
export const BVS_PURE_NLI_MIN_MARGIN = 0.2;
export const BVS_LRU_CACHE_MAX_ENTRIES = 300;
export const BVS_CACHE_KEY_PREFIX = "bvs:";

/**
 * Empirical per-label neutral priors and spread scales for 4-way `multi_label: false`
 * NLI scores under quantized MiniLMv2 WASM.
 */
export const BVS_NLI_PRIORS = {
	benefit: 0.328,
	spec: 0.325,
	pain: 0.131,
	office: 0.216,
} as const;

export const BVS_NLI_SCALES = {
	benefit: 0.05,
	spec: 0.06,
	pain: 0.05,
	office: 0.035,
} as const;

export const BVS_NLI_WEIGHT = 0.55;
export const BVS_CLAIM_CUE_WEIGHT = 1.15;
export const BVS_NEUTRAL_CUE_WEIGHT = 1.25;
export const BVS_MAX_CUE_CONTRIBUTION = 3;

/**
 * Verdict thresholds applied to rounded `benefitPercent = Math.round((B / (B + S)) * 100)`:
 * - B + S === 0 -> "No claims"
 * - benefitPercent >= 60 -> "Benefit-led"
 * - 40 <= benefitPercent <= 59 -> "Balanced"
 * - benefitPercent < 40 -> "Spec-heavy"
 */
export const BVS_BENEFIT_LED_MIN_PERCENT = 60;
export const BVS_BALANCED_MIN_PERCENT = 40;

export type BenefitVsSpecVerdict =
	| "Benefit-led"
	| "Balanced"
	| "Spec-heavy"
	| "No claims";

export type SentenceClaimLabel = "benefit" | "spec" | "neutral";

export interface PreparedBvsSentence {
	readonly text: string;
	readonly cacheKey: string;
}

export interface BvsMlScores {
	readonly benefit: number;
	readonly spec: number;
	readonly pain: number;
	readonly office: number;
}

export interface BvsDeterministicSignals {
	readonly benefitHits: number;
	readonly specHits: number;
	readonly officeHits: number;
	readonly painHits: number;
	readonly fluffHits: number;
	readonly pureFluffPenalty: number;
}

export interface SentenceClaimClassification {
	readonly label: SentenceClaimLabel;
	readonly confidence: number;
	/** Gap between top and runner-up class probability; near-ties below `BVS_MIN_MARGIN` are ignored. */
	readonly margin?: number;
}

export interface BenefitVsSpecResult {
	readonly verdict: BenefitVsSpecVerdict;
	readonly benefitCount: number;
	readonly specCount: number;
	readonly evaluatedSentences: number;
	/** Rounded benefit percentage in [0, 100], or `null` when `benefitCount + specCount === 0`. */
	readonly benefitPercent: number | null;
	readonly statDisplay: string;
}

const WORD_START = "(?<![\\p{L}\\p{N}])";
const WORD_END = "(?![\\p{L}\\p{N}])";

function buildUnicodeBoundaryRegex(pattern: string): RegExp {
	return new RegExp(`${WORD_START}(?:${pattern})${WORD_END}`, "gu");
}

/**
 * Strictly linear-time, Unicode-safe bilingual cue patterns evaluated against
 * normalized lowercase text (`normalizeCase`).
 */
const BVS_SPEC_REGEX = buildUnicodeBoundaryRegex(
	[
		// Software / architecture / security / storage
		"react\\s*\\d*",
		"typescript",
		"javascript",
		"python",
		"node\\.?js",
		"postgresql",
		"redis",
		"sqlite",
		"rest\\s+api",
		"graphql",
		"api",
		"json",
		"xml",
		"yaml",
		"webhook\\p{L}*",
		"oauth\\d*",
		"sso",
		"wasm",
		"webassembly",
		"onnx",
		"web\\s+worker",
		"prosemirror",
		"role-based",
		"access\\s+controls?",
		"browser\\s+memory",
		"compilation",
		"serialized",
		"quantized",
		"configuration\\s+panels?",
		"s3\\s+buckets?",
		"aes-?\\d+",
		"encryption",
		"encrypted",
		"key\\s+rotation",
		"https",
		"tls",
		"sdk",
		"rol\\s+tabanlı",
		"erişim\\s+denetimi",
		"yapılandırması",
		"tarayıcı\\s+belleğinde",
		"üzerinde\\s+çalışır",
		"kullanarak\\s+çalış\\p{L}*",
		"biçiminde",
		"bulut\\s+depolama\\p{L}*",
		"anahtar\\s+döndürme",
		"şifreli",
		// Hardware / physical specs & measurement units
		"\\d+(?:[.,]\\d+)?\\s*(?:kg|g|mg|mm|cm|inç|inch|hz|ghz|mhz|gb|tb|mb|mah|w|mp|megapixel\\p{L}*|megapiksel\\p{L}*)",
		"oled",
		"amoled",
		"lcd",
		"thunderbolt\\s*\\d*",
		"usb-?c",
		"hdmi",
		"sdxc",
		"wi-?fi\\s*\\d*",
		"bluetooth",
		"aluminum\\s+chassis",
		"alüminyum\\s+gövde\\p{L}*",
		"cnc-milled",
		"refresh\\s+rate",
		"yenileme\\s+hızı",
		"bağlantı\\s+noktası",
		"card\\s+slot",
		"camera\\s+sensor",
		"kamera\\s+sensörü",
		"optical\\s+image",
		"optik\\s+sabitleme",
		"raw\\s+(?:stills|photo\\p{L}*|fotoğraf\\p{L}*)",
		"ağırlığındadır",
		"gövdeye\\s+sahip\\p{L}*",
	].join("|"),
);

const BVS_BENEFIT_REGEX = buildUnicodeBoundaryRegex(
	[
		// English customer outcomes (time, money, risk reduction, comfort, confidence, quality)
		"save\\s+(?:your\\s+\\p{L}+\\s+)?\\d+",
		"save\\s+(?:time|money|hours?)",
		"spend\\s+less\\s+time",
		"cut\\s+(?:your\\s+)?\\p{L}+\\s+(?:\\p{L}+\\s+)?in\\s+half",
		"reduce\\s+(?:customer\\s+)?(?:churn|costs?|errors?|risk|time)",
		"close\\s+deals\\s+faster",
		"tailored\\s+proposal",
		"in\\s+minutes",
		"sleep\\s+deeper",
		"keeps?\\s+you\\s+cool",
		"feeling\\s+confident",
		"delight\\s+your",
		"actually\\s+enjoy",
		"productive\\s+on",
		"comfortable\\s+all",
		"without\\s+high\\s+\\p{L}+\\s+bills?",
		"instant\\s+follow-up\\s+alerts?",
		"automating\\s+repetitive",
		"automate\\s+your",
		"faster\\s+results?",
		"lift\\s+\\p{L}+",
		"grow\\s+\\p{L}+",
		"boost\\s+\\p{L}+",
		// Turkish customer outcomes
		"zaman\\s+kazan\\p{L}*",
		"saat\\s+kazan\\p{L}*",
		"kaybını\\s+önle\\p{L}*",
		"anlık\\s+uyarı\\p{L}*",
		"satışları\\s+hızlandır\\p{L}*",
		"özel\\s+teklif",
		"dakikalar\\s+içinde",
		"daha\\s+rahat\\s+uyu\\p{L}*",
		"emin\\s+olarak",
		"keyifle\\s+aç\\p{L}*",
		"ikna\\s+edici",
		"yarıya\\s+indir\\p{L}*",
		"ilk\\s+günden\\s+değer",
		"erken\\s+teslim",
		"sepet\\s+ortalamanız\\p{L}*\\s+\\p{L}+",
		"kolayca\\s+büyüt\\p{L}*",
		"hızlandırın",
		"artırın",
	].join("|"),
);

const BVS_OFFICE_GREETING_START_REGEX =
	/^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon|evening)|merhaba|selam|günaydın)(?![\p{L}\p{N}])/u;

const BVS_OFFICE_NOTICE_REGEX = buildUnicodeBoundaryRegex(
	[
		"hope\\s+you\\s+are",
		"meeting\\s+(?:minutes|notes)",
		"schedule\\s+conflicts?",
		"company\\s+retreat",
		"board\\s+sync",
		"room\\s+\\d+\\p{L}*",
		"please\\s+review\\s+the\\s+attached",
		"give\\s+it\\s+a\\s+spin",
		"grab\\s+your\\s+next\\s+coffee",
		"drop\\s+a\\s+quick\\s+note",
		"monday\\s+standup",
		"revenue\\s+grew",
		"operating\\s+expenses",
		"board-approved",
		"audit\\s+documentation",
		"act\\s+now",
		"100%\\s+free",
		"guaranteed\\s+access",
		"limited\\s+time\\s+offer",
		"click\\s+here",
		"umarım\\s+(?:bu\\s+hafta|haftanız)",
		"ekip\\s+buluşmamız",
		"toplantı\\s+notlar\\p{L}*",
		"ekte\\s+paylaşıyorum",
		"yönetim\\s+toplantımız",
		"salonuna\\s+alındı",
		"ofisinde\\s+yapılacaktır",
		"küçük\\s+bir\\s+not",
		"öğle\\s+yemeği",
		"mutfakta",
		"soğuk\\s+kahve",
		"maden\\s+suyu",
		"rahat\\s+rahat\\s+takılırız",
		"ekstra\\s+tepsi",
		"aşağıda\\s+görüşürüz",
		"iyi\\s+tatiller",
		"hafta\\s+sonuna",
		"yıllık\\s+gelir\\p{L}*",
		"yönetim\\s+kurulu",
		"faaliyet\\s+özet\\p{L}*",
		"bilginize\\s+sunarız",
		"mali\\s+tablo\\p{L}*",
		"denetim\\s+rapor\\p{L}*",
		"yatırımcı\\s+ilişkileri",
		"hemen\\s+tıkla\\p{L}*",
		"%100\\s+ücretsiz",
	].join("|"),
);

const BVS_PAIN_NONCLAIM_REGEX = buildUnicodeBoundaryRegex(
	[
		"wastes?\\s+(?:\\p{L}+\\s+)?hours?",
		"chasing\\s+missing",
		"silently\\s+kill\\p{L}*",
		"costly\\s+\\p{L}+\\s+errors?",
		"manual\\s+copy-pasting",
		"wipe\\s+out\\s+months",
		"outage\\s+during",
		"saatler\\s+kaybediyor\\p{L}*",
		"sessizce\\s+kaybettiriyor\\p{L}*",
		"büyük\\s+maliyetlere\\s+dönüştürüyor",
		"çöken\\s+ödeme",
		"anında\\s+yok\\s+ediyor",
		"siparişi\\s+yok\\s+ediyor",
		"eksik\\s+faturalar\\p{L}*",
	].join("|"),
);

const BVS_BUZZWORD_FLUFF_REGEX = buildUnicodeBoundaryRegex(
	[
		"synergy",
		"innovative",
		"seamless",
		"world-class",
		"holistic",
		"cutting-edge",
		"next-gen",
		"paradigms?",
		"ecosystem",
		"empowers?",
		"elevate",
		"digital\\s+journey",
		"enterprise\\s+alignment",
		"transformation",
		"leverage",
		"sinerji",
		"inovatif",
		"bütünsel",
		"yenilikçi",
		"ekosistem",
		"dijital\\s+dönüşüm",
		"katma\\s+değer",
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

/**
 * Bounded LRU cache backed by `Map` insertion order (O(1) get/set/evict).
 */
export class BoundedLruCache<K, V> {
	private readonly maxEntries: number;
	private readonly store = new Map<K, V>();

	constructor(maxEntries: number = BVS_LRU_CACHE_MAX_ENTRIES) {
		this.maxEntries = Math.max(1, Math.floor(maxEntries));
	}

	get size(): number {
		return this.store.size;
	}

	get(key: K): V | undefined {
		const value = this.store.get(key);
		if (value === undefined) {
			return undefined;
		}
		// Refresh recency
		this.store.delete(key);
		this.store.set(key, value);
		return value;
	}

	set(key: K, value: V): void {
		if (this.store.has(key)) {
			this.store.delete(key);
		}
		this.store.set(key, value);
		if (this.store.size > this.maxEntries) {
			const oldestKey = this.store.keys().next().value;
			if (oldestKey !== undefined) {
				this.store.delete(oldestKey);
			}
		}
	}

	clear(): void {
		this.store.clear();
	}
}

export function normalizeAndTruncateSentence(rawSentence: string): string {
	const collapsed = rawSentence.replace(/\s+/gu, " ").trim();
	if (collapsed.length <= BVS_MAX_SENTENCE_CHARS) {
		return collapsed;
	}
	return collapsed.slice(0, BVS_MAX_SENTENCE_CHARS).trimEnd();
}

export function buildBvsCacheKey(normalizedTruncatedText: string): string {
	return `${BVS_CACHE_KEY_PREFIX}${normalizedTruncatedText}`;
}

/**
 * Extracts up to `BVS_MAX_SENTENCES` (10) valid sentences with at least
 * `BVS_MIN_SENTENCE_WORDS` (4) words, normalized whitespace, truncated at
 * `BVS_MAX_SENTENCE_CHARS` (250), and tagged with task-namespaced cache keys.
 */
export function prepareBenefitVsSpecSentences(
	text: string,
): PreparedBvsSentence[] {
	if (text.trim().length === 0) {
		return [];
	}

	const sentences = splitSentences(text);
	const prepared: PreparedBvsSentence[] = [];

	for (const span of sentences) {
		if (prepared.length >= BVS_MAX_SENTENCES) {
			break;
		}
		if (tokenizeWords(span.text).length < BVS_MIN_SENTENCE_WORDS) {
			continue;
		}

		const normalized = normalizeAndTruncateSentence(span.text);
		if (normalized.length === 0) {
			continue;
		}

		prepared.push({
			text: normalized,
			cacheKey: buildBvsCacheKey(normalized),
		});
	}

	return prepared;
}

export function analyzeBvsSentenceDeterministic(
	sentence: string,
	language?: SupportedLanguage,
): BvsDeterministicSignals {
	if (sentence.trim().length === 0) {
		return {
			benefitHits: 0,
			specHits: 0,
			officeHits: 0,
			painHits: 0,
			fluffHits: 0,
			pureFluffPenalty: 0,
		};
	}

	const resolvedLanguage = language ?? detectLanguage(sentence);
	const normalized = normalizeCase(sentence, resolvedLanguage);

	const specHits = countRegexMatches(normalized, BVS_SPEC_REGEX);
	const benefitHits = countRegexMatches(normalized, BVS_BENEFIT_REGEX);
	const officeHits =
		(BVS_OFFICE_GREETING_START_REGEX.test(normalized) ? 1 : 0) +
		countRegexMatches(normalized, BVS_OFFICE_NOTICE_REGEX);
	const painHits = countRegexMatches(normalized, BVS_PAIN_NONCLAIM_REGEX);
	const fluffHits = countRegexMatches(normalized, BVS_BUZZWORD_FLUFF_REGEX);
	const pureFluffPenalty =
		fluffHits >= 2 && specHits === 0 && benefitHits === 0 ? 2 : 0;

	return {
		benefitHits,
		specHits,
		officeHits,
		painHits,
		fluffHits,
		pureFluffPenalty,
	};
}

/**
 * Fuses prior-centered 4-way WASM NLI probabilities (`benefit`, `spec`, `pain`,
 * `office`) with bilingual deterministic cues to classify a single sentence into
 * `benefit`, `spec`, or `neutral`.
 */
export function classifyBvsSentence(
	sentence: string,
	mlScores: BvsMlScores,
	language?: SupportedLanguage,
): SentenceClaimClassification {
	const cues = analyzeBvsSentenceDeterministic(sentence, language);

	const mlBenefit = clampUnitInterval(mlScores.benefit);
	const mlSpec = clampUnitInterval(mlScores.spec);
	const mlPain = clampUnitInterval(mlScores.pain);
	const mlOffice = clampUnitInterval(mlScores.office);

	const nliBenefit =
		(mlBenefit - BVS_NLI_PRIORS.benefit) / BVS_NLI_SCALES.benefit;
	const nliSpec = (mlSpec - BVS_NLI_PRIORS.spec) / BVS_NLI_SCALES.spec;
	const nliPain = (mlPain - BVS_NLI_PRIORS.pain) / BVS_NLI_SCALES.pain;
	const nliOffice = (mlOffice - BVS_NLI_PRIORS.office) / BVS_NLI_SCALES.office;

	const benefitLogit =
		nliBenefit * BVS_NLI_WEIGHT +
		Math.min(cues.benefitHits, BVS_MAX_CUE_CONTRIBUTION) * BVS_CLAIM_CUE_WEIGHT;
	const specLogit =
		nliSpec * BVS_NLI_WEIGHT +
		Math.min(cues.specHits, BVS_MAX_CUE_CONTRIBUTION) * BVS_CLAIM_CUE_WEIGHT;
	const neutralLogit =
		Math.max(nliPain, nliOffice) * BVS_NLI_WEIGHT +
		Math.min(
			cues.officeHits + cues.painHits + cues.pureFluffPenalty,
			BVS_MAX_CUE_CONTRIBUTION,
		) *
			BVS_NEUTRAL_CUE_WEIGHT;

	const [benefitProb, specProb, neutralProb] = softmaxThree(
		benefitLogit,
		specLogit,
		neutralLogit,
	);

	const candidates: Array<{
		readonly label: SentenceClaimLabel;
		readonly score: number;
	}> = [
		{ label: "benefit", score: benefitProb },
		{ label: "spec", score: specProb },
		{ label: "neutral", score: neutralProb },
	];
	candidates.sort((a, b) => b.score - a.score);

	const top = candidates[0] ?? {
		label: "neutral" as const,
		score: neutralProb,
	};
	const second = candidates[1] ?? { label: "neutral" as const, score: 0 };
	const margin = Math.max(0, top.score - second.score);

	const lacksDeterministicSupport =
		(top.label === "benefit" && cues.benefitHits === 0) ||
		(top.label === "spec" && cues.specHits === 0);
	if (
		lacksDeterministicSupport &&
		(top.score < BVS_PURE_NLI_MIN_CONFIDENCE ||
			margin < BVS_PURE_NLI_MIN_MARGIN)
	) {
		return {
			label: "neutral",
			confidence: neutralProb,
			margin: 0,
		};
	}

	return {
		label: top.label,
		confidence: top.score,
		margin,
	};
}

export function scoreBenefitVsSpec(
	classifications: readonly SentenceClaimClassification[],
): BenefitVsSpecResult {
	let benefitCount = 0;
	let specCount = 0;

	for (const item of classifications) {
		if (
			!Number.isFinite(item.confidence) ||
			item.confidence < BVS_MIN_CONFIDENCE
		) {
			continue;
		}
		if (
			item.margin !== undefined &&
			(!Number.isFinite(item.margin) || item.margin < BVS_MIN_MARGIN)
		) {
			continue;
		}
		if (item.label === "benefit") {
			benefitCount += 1;
		} else if (item.label === "spec") {
			specCount += 1;
		}
	}

	const totalClaims = benefitCount + specCount;
	if (totalClaims === 0) {
		return {
			verdict: "No claims",
			benefitCount: 0,
			specCount: 0,
			evaluatedSentences: classifications.length,
			benefitPercent: null,
			statDisplay: "—",
		};
	}

	const benefitPercent = Math.round((benefitCount / totalClaims) * 100);
	let verdict: BenefitVsSpecVerdict;
	if (benefitPercent >= BVS_BENEFIT_LED_MIN_PERCENT) {
		verdict = "Benefit-led";
	} else if (benefitPercent >= BVS_BALANCED_MIN_PERCENT) {
		verdict = "Balanced";
	} else {
		verdict = "Spec-heavy";
	}

	return {
		verdict,
		benefitCount,
		specCount,
		evaluatedSentences: classifications.length,
		benefitPercent,
		statDisplay: `${benefitPercent}% benefit`,
	};
}
