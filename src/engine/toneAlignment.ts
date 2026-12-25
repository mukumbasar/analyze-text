import type { AuthorityVerdict } from "./authority";
import { type BenefitVsSpecVerdict, BoundedLruCache } from "./benefitVsSpec";
import type { EgoVerdict } from "./egoRatio";
import type { OpeningHookVerdict } from "./openingHook";
import type { PassiveVoiceVerdict } from "./passiveVoice";
import type { SensoryConcreteVerdict } from "./sensoryConcrete";
import type { SpamVerdict } from "./spam";
import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
} from "./textHelpers";

export const TONE_PROFILES = [
	"Casual",
	"Corporate",
	"Sales",
	"Technical",
] as const;

export type ToneProfile = (typeof TONE_PROFILES)[number];

export type ToneAlignmentVerdict = "Matches" | "Mixed" | "Off-tone";

export type ToneMetricKey =
	| "ego-ratio"
	| "authority"
	| "passive-voice"
	| "sensory-concrete"
	| "spam"
	| "benefit-vs-spec"
	| "opening-hook";

export const TONE_ML_MAX_CHARS = 1500;
export const TONE_LRU_CACHE_MAX_ENTRIES = 300;
export const TONE_CACHE_KEY_PREFIX = "tone:";

/**
 * Empirical per-profile priors and spread scales for 4-way `multi_label: false`
 * NLI voice probabilities under quantized MiniLMv2 WASM (`onnx/model_quantized.onnx`),
 * calibrated on multi-sentence (5-sentence) bilingual `en`/`tr` drafts.
 */
export const TONE_VOICE_NLI_PRIORS: Readonly<Record<ToneProfile, number>> = {
	Casual: 0.2298,
	Corporate: 0.2736,
	Sales: 0.2322,
	Technical: 0.2644,
};

export const TONE_VOICE_NLI_SCALES: Readonly<Record<ToneProfile, number>> = {
	Casual: 0.0373,
	Corporate: 0.0447,
	Sales: 0.0274,
	Technical: 0.0431,
};

export const TONE_VOICE_TEMPERATURE = 0.65;
export const TONE_VOICE_CUE_WEIGHT = 0.55;
export const TONE_VOICE_SALES_CUE_WEIGHT = 0.6;
export const TONE_VOICE_MAX_CUE_CONTRIBUTION = 3;

const WORD_START = "(?<![\\p{L}\\p{N}])";
const WORD_END = "(?![\\p{L}\\p{N}])";

function buildUnicodeBoundaryRegex(pattern: string): RegExp {
	return new RegExp(`${WORD_START}(?:${pattern})${WORD_END}`, "gu");
}

/**
 * General-purpose, strictly linear-time, Unicode-safe bilingual voice cues
 * (avoiding product nouns like food/drink so DTC e-commerce copy is never
 * misclassified as Casual).
 */
const TONE_CASUAL_CUE_REGEX = buildUnicodeBoundaryRegex(
	[
		"hey\\s+(?:folks|everyone|friends|team)",
		"hi\\s+friends",
		"good\\s+morning\\s+team",
		"heads\\s+up",
		"awesome",
		"super\\s+short",
		"hangout",
		"standup",
		"slack",
		"discord",
		"ping\\s+me",
		"hit\\s+reply",
		"give\\s+it\\s+a\\s+spin",
		"weekend",
		"cozy",
		"folks",
		"selam\\s+(?:millet|arkadaşlar)",
		"merhaba\\s+dostlar",
		"günaydın\\s+ekip",
		"arkadaşlar",
		"ufak\\s+bir",
		"küçük\\s+bir\\s+not",
		"iyi\\s+tatiller",
		"keyifli\\p{L}*",
		"sohbet\\p{L}*",
		"görüşürüz",
		"takılırız",
		"kurcalayacağız",
		"derim",
	].join("|"),
);

const TONE_CORPORATE_CUE_REGEX = buildUnicodeBoundaryRegex(
	[
		"dear\\s+(?:stakeholders|colleagues|shareholders|partners)",
		"stakeholders?",
		"shareholders?",
		"board\\s+of\\s+directors",
		"board-approved",
		"governance",
		"compliance",
		"regulatory",
		"fiscal\\s+(?:quarter|year)",
		"attestation",
		"investor\\s+relations",
		"please\\s+be\\s+(?:advised|informed)",
		"audit(?:ed)?",
		"procurement",
		"legal\\s+counsel",
		"corporate\\s+secretary",
		"executive\\s+leadership",
		"chief\\s+operating\\s+officer",
		"human\\s+resources",
		"general\\s+meeting",
		"committee",
		"sayın\\s+\\p{L}+",
		"değerli\\s+iş\\s+ortaklarımız",
		"paydaşlar\\p{L}*",
		"pay\\s+sahipleri",
		"faaliyet\\s+(?:özet|rapor)\\p{L}*",
		"bilginize\\s+sunarız",
		"yönetim\\s+kurulu\\p{L}*",
		"uyum\\s+(?:politika|standart|prosedür)\\p{L}*",
		"denetim\\s+(?:rapor|komite|görüş|kuruluş)\\p{L}*",
		"yatırımcı\\s+ilişkileri",
		"mali\\s+(?:tablo|yıl|işler)\\p{L}*",
		"kurumsal\\s+(?:yönetim|sekreterlik|portal|internet)",
		"olağan\\s+genel\\s+kurul",
		"hukuk\\s+müşavirliği",
		"insan\\s+kaynakları",
		"mevzuat",
		"iştirak\\p{L}*",
	].join("|"),
);

const TONE_SALES_CUE_REGEX = buildUnicodeBoundaryRegex(
	[
		"free\\s+(?:demo|trial)",
		"try\\s+it\\s+free",
		"\\d+-(?:day|night)\\s+(?:risk-free\\s+|easy\\s+)?(?:trial|returns?)",
		"book\\s+your",
		"order\\s+your",
		"shop\\s+(?:the|now)",
		"start\\s+your",
		"launch\\s+your",
		"save\\s+\\d+%",
		"save\\s+(?:your\\s+\\p{L}+\\s+)?\\d+",
		"cut\\s+\\p{L}+\\s+in\\s+half",
		"reduce\\s+(?:customer\\s+)?churn",
		"close\\s+(?:more\\s+)?(?:qualified\\s+)?deals",
		"double\\s+reply\\s+rates",
		"lift\\s+\\p{L}+\\s+rates",
		"conversions?",
		"subscribers?",
		"customers?\\s+rely",
		"revenue\\s+climb",
		"act\\s+now",
		"100%\\s+free",
		"limited\\s+time\\s+offer",
		"click\\s+here",
		"ücretsiz\\s+(?:deneme\\p{L}*|demo\\p{L}*|hesab\\p{L}*|deneyin)",
		"sipariş\\s+verin",
		"hemen\\s+(?:planlayın|açın|başlatın|tıkla\\p{L}*)",
		"bugün\\s+(?:başlatın|sipariş)",
		"şimdi\\s+(?:seçin|kaydol)",
		"satış\\s+büyüme\\p{L}*",
		"satışlar\\p{L}*\\s+(?:iki\\s+kat|hızlandır\\p{L}*)",
		"müşteri\\s+kaybı\\p{L}*",
		"dönüşüm\\s+oran\\p{L}*",
		"sepet\\s+ortalamanız\\p{L}*",
		"deneme\\s+fırsatı\\p{L}*",
		"zaman\\s+kazan\\p{L}*",
		"yarıya\\s+indir\\p{L}*",
	].join("|"),
);

const TONE_TECHNICAL_CUE_REGEX = buildUnicodeBoundaryRegex(
	[
		"react\\s*\\d*",
		"typescript",
		"wasm",
		"onnx",
		"web\\s+worker",
		"lru\\s+cache",
		"prosemirror",
		"rest\\s+(?:api|endpoints?)",
		"oauth\\d*",
		"aes-?\\d+",
		"sha-?\\d+",
		"grpc",
		"mtls",
		"tls\\s*\\d*(?:\\.\\d+)?",
		"protocol\\s+buffers?",
		"postgresql",
		"redis",
		"kafka",
		"avro",
		"kubernetes",
		"envoy",
		"prometheus",
		"pgbouncer",
		"nvme",
		"ssd",
		"pcie",
		"thunderbolt",
		"usb-?c",
		"hdmi",
		"sdxc",
		"oled",
		"cmos",
		"hevc",
		"b-tree",
		"subqueries",
		"write-ahead",
		"isp\\s+pipeline",
		"vapor\\s+chamber",
		"\\d+(?:[.,]\\d+)?\\s*(?:kg|hz|ghz|mhz|gb|tb|mb\\/s|gbps|kbps|wh|db|mm|inç|inch|fps|megapixel\\p{L}*|megapiksel\\p{L}*)",
		"derlemesi",
		"tarayıcı\\s+içinde",
		"mikroservis",
		"veritabanı\\p{L}*",
		"konteyner",
		"ölçekleme",
		"bağlantı\\s+(?:noktası|havuzu)",
		"şifreli",
		"kodeği",
		"sürücü",
		"yongası",
		"parquet",
		"indeksleme",
		"sağlama\\s+toplamı",
		"belirteç\\p{L}*",
		"rol\\s+tabanlı",
		"erişim\\s+denetimi",
		"sso",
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

/** Alignment score (0–100) verdict cutoffs. */
export const TONE_MATCHES_MIN_SCORE = 70;
export const TONE_MIXED_MIN_SCORE = 45;
export const TONE_SPAM_RISK_SCORE_CAP = 58;

export interface ToneVoiceRawScores {
	readonly Casual: number;
	readonly Corporate: number;
	readonly Sales: number;
	readonly Technical: number;
}

export interface ToneVoiceResult {
	readonly rawScores: ToneVoiceRawScores;
	readonly baseLogits: Readonly<Record<ToneProfile, number>>;
	readonly probabilities: Readonly<Record<ToneProfile, number>>;
	readonly percentages: Readonly<Record<ToneProfile, number>>;
	readonly dominantProfile: ToneProfile;
	readonly dominantPercent: number;
}

export interface ToneMetricVerdicts {
	readonly egoRatio: EgoVerdict;
	readonly authority: AuthorityVerdict;
	readonly passiveVoice: PassiveVoiceVerdict;
	readonly sensoryConcrete: SensoryConcreteVerdict;
	readonly spam: SpamVerdict;
	readonly benefitVsSpec: BenefitVsSpecVerdict;
	readonly openingHook: OpeningHookVerdict;
}

export type ToneAlignmentDriver =
	| {
			readonly kind: "spam-guard";
			readonly targetProfile: ToneProfile;
	  }
	| {
			readonly kind: "voice-mismatch";
			readonly detectedProfile: ToneProfile;
			readonly targetProfile: ToneProfile;
	  }
	| {
			readonly kind: "metric-gap";
			readonly metricId: ToneMetricKey;
			readonly metricVerdict: string;
			readonly targetProfile: ToneProfile;
	  }
	| {
			readonly kind: "strong-match";
			readonly metricId: ToneMetricKey;
			readonly metricVerdict: string;
			readonly targetProfile: ToneProfile;
	  };

export interface ToneAlignmentResult {
	readonly targetProfile: ToneProfile;
	readonly verdict: ToneAlignmentVerdict;
	readonly alignmentScore: number;
	readonly voiceScore: number;
	readonly metricsScore: number;
	readonly dominantProfile: ToneProfile;
	readonly dominantPercent: number;
	readonly percentages: Readonly<Record<ToneProfile, number>>;
	readonly spamCapApplied: boolean;
	readonly driver: ToneAlignmentDriver;
}

interface ProfileRubric {
	readonly voiceWeight: number;
	readonly metricsWeight: number;
	readonly weights: Readonly<Record<ToneMetricKey, number>>;
	readonly ego: Readonly<Record<EgoVerdict, number>>;
	readonly authority: Readonly<Record<AuthorityVerdict, number>>;
	readonly passive: Readonly<Record<PassiveVoiceVerdict, number>>;
	readonly sensory: Readonly<Record<SensoryConcreteVerdict, number>>;
	readonly spam: Readonly<Record<SpamVerdict, number>>;
	readonly benefitVsSpec: Readonly<Record<BenefitVsSpecVerdict, number>>;
	readonly openingHook: Readonly<Record<OpeningHookVerdict, number>>;
}

const PROFILE_RUBRICS: ReadonlyMap<ToneProfile, ProfileRubric> = new Map([
	[
		"Sales",
		{
			voiceWeight: 0.55,
			metricsWeight: 0.45,
			weights: {
				"ego-ratio": 0.18,
				authority: 0.12,
				"passive-voice": 0.08,
				"sensory-concrete": 0.12,
				spam: 0.14,
				"benefit-vs-spec": 0.18,
				"opening-hook": 0.18,
			},
			ego: {
				"You-led": 1.0,
				Balanced: 0.75,
				"No pronouns": 0.55,
				"We-heavy": 0.25,
				"I-heavy": 0.2,
			},
			authority: {
				Strong: 1.0,
				Moderate: 0.65,
				Weak: 0.2,
			},
			passive: {
				Active: 1.0,
				Mixed: 0.65,
				"Passive-heavy": 0.2,
			},
			sensory: {
				Concrete: 1.0,
				Mixed: 0.7,
				Neutral: 0.55,
				"Too abstract": 0.2,
			},
			spam: {
				Clean: 1.0,
				Caution: 0.5,
				"Spam risk": 0.0,
			},
			benefitVsSpec: {
				"Benefit-led": 1.0,
				Balanced: 0.75,
				"No claims": 0.45,
				"Spec-heavy": 0.15,
			},
			openingHook: {
				Promise: 1.0,
				Pain: 1.0,
				"Flat intro": 0.3,
			},
		},
	],
	[
		"Technical",
		{
			voiceWeight: 0.55,
			metricsWeight: 0.45,
			weights: {
				"ego-ratio": 0.08,
				authority: 0.16,
				"passive-voice": 0.08,
				"sensory-concrete": 0.2,
				spam: 0.14,
				"benefit-vs-spec": 0.26,
				"opening-hook": 0.08,
			},
			ego: {
				"No pronouns": 1.0,
				Balanced: 0.9,
				"You-led": 0.65,
				"We-heavy": 0.5,
				"I-heavy": 0.35,
			},
			authority: {
				Strong: 1.0,
				Moderate: 0.7,
				Weak: 0.25,
			},
			passive: {
				Active: 0.95,
				Mixed: 0.85,
				"Passive-heavy": 0.65,
			},
			sensory: {
				Concrete: 1.0,
				Mixed: 0.75,
				Neutral: 0.55,
				"Too abstract": 0.15,
			},
			spam: {
				Clean: 1.0,
				Caution: 0.3,
				"Spam risk": 0.0,
			},
			benefitVsSpec: {
				"Spec-heavy": 1.0,
				Balanced: 0.75,
				"No claims": 0.55,
				"Benefit-led": 0.15,
			},
			openingHook: {
				"Flat intro": 0.85,
				Pain: 0.65,
				Promise: 0.55,
			},
		},
	],
	[
		"Corporate",
		{
			voiceWeight: 0.55,
			metricsWeight: 0.45,
			weights: {
				"ego-ratio": 0.16,
				authority: 0.18,
				"passive-voice": 0.12,
				"sensory-concrete": 0.16,
				spam: 0.2,
				"benefit-vs-spec": 0.1,
				"opening-hook": 0.08,
			},
			ego: {
				Balanced: 1.0,
				"You-led": 0.9,
				"No pronouns": 0.85,
				"We-heavy": 0.65,
				"I-heavy": 0.25,
			},
			authority: {
				Strong: 1.0,
				Moderate: 0.75,
				Weak: 0.25,
			},
			passive: {
				Active: 1.0,
				Mixed: 0.8,
				"Passive-heavy": 0.5,
			},
			sensory: {
				Concrete: 1.0,
				Mixed: 0.75,
				Neutral: 0.6,
				"Too abstract": 0.25,
			},
			spam: {
				Clean: 1.0,
				Caution: 0.3,
				"Spam risk": 0.0,
			},
			benefitVsSpec: {
				Balanced: 1.0,
				"Benefit-led": 0.8,
				"No claims": 0.8,
				"Spec-heavy": 0.6,
			},
			openingHook: {
				Promise: 0.8,
				"Flat intro": 0.8,
				Pain: 0.6,
			},
		},
	],
	[
		"Casual",
		{
			voiceWeight: 0.6,
			metricsWeight: 0.4,
			weights: {
				"ego-ratio": 0.18,
				authority: 0.1,
				"passive-voice": 0.16,
				"sensory-concrete": 0.1,
				spam: 0.2,
				"benefit-vs-spec": 0.1,
				"opening-hook": 0.16,
			},
			ego: {
				"You-led": 1.0,
				Balanced: 0.95,
				"I-heavy": 0.75,
				"We-heavy": 0.75,
				"No pronouns": 0.65,
			},
			authority: {
				Strong: 0.95,
				Moderate: 0.85,
				Weak: 0.55,
			},
			passive: {
				Active: 1.0,
				Mixed: 0.7,
				"Passive-heavy": 0.25,
			},
			sensory: {
				Concrete: 0.95,
				Mixed: 0.85,
				Neutral: 0.75,
				"Too abstract": 0.35,
			},
			spam: {
				Clean: 1.0,
				Caution: 0.45,
				"Spam risk": 0.05,
			},
			benefitVsSpec: {
				"Benefit-led": 0.85,
				Balanced: 0.85,
				"No claims": 0.85,
				"Spec-heavy": 0.35,
			},
			openingHook: {
				Promise: 0.9,
				Pain: 0.85,
				"Flat intro": 0.8,
			},
		},
	],
]);

function clampUnitInterval(value: number): number {
	if (!Number.isFinite(value)) {
		return 0;
	}
	return Math.max(0, Math.min(1, value));
}

function softmaxFour(
	values: readonly [number, number, number, number],
): [number, number, number, number] {
	const maxVal = Math.max(values[0], values[1], values[2], values[3]);
	const exp0 = Math.exp(values[0] - maxVal);
	const exp1 = Math.exp(values[1] - maxVal);
	const exp2 = Math.exp(values[2] - maxVal);
	const exp3 = Math.exp(values[3] - maxVal);
	const sum = exp0 + exp1 + exp2 + exp3;
	if (!Number.isFinite(sum) || sum <= 0) {
		return [0.25, 0.25, 0.25, 0.25];
	}
	return [exp0 / sum, exp1 / sum, exp2 / sum, exp3 / sum];
}

/**
 * Largest-remainder rounding so the 4 displayed profile percentages always sum
 * to exactly 100%.
 */
function roundPercentagesTo100(
	probs: Readonly<Record<ToneProfile, number>>,
): Record<ToneProfile, number> {
	const entries = TONE_PROFILES.map((profile) => {
		const exact = clampUnitInterval(probs[profile]) * 100;
		const floor = Math.floor(exact);
		return {
			profile,
			floor,
			remainder: exact - floor,
		};
	});

	let remaining = 100 - entries.reduce((sum, item) => sum + item.floor, 0);
	const byRemainder = [...entries].sort((a, b) => b.remainder - a.remainder);

	for (let idx = 0; idx < byRemainder.length && remaining > 0; idx += 1) {
		const item = byRemainder[idx];
		if (item !== undefined) {
			item.floor += 1;
			remaining -= 1;
		}
	}

	const result: Record<ToneProfile, number> = {
		Casual: 25,
		Corporate: 25,
		Sales: 25,
		Technical: 25,
	};
	for (const item of entries) {
		result[item.profile] = item.floor;
	}
	return result;
}

function computeStructuralVoiceLogits(
	metrics: ToneMetricVerdicts,
): Record<ToneProfile, number> {
	let Casual = 0;
	let Corporate = 0;
	let Sales = 0;
	let Technical = 0;

	if (metrics.benefitVsSpec === "Spec-heavy") {
		Technical += 1.35;
		Sales -= 0.7;
		Casual -= 0.35;
	} else if (metrics.benefitVsSpec === "Benefit-led") {
		Sales += 0.95;
		Technical -= 0.65;
	} else if (metrics.benefitVsSpec === "Balanced") {
		Sales += 0.35;
	} else if (metrics.benefitVsSpec === "No claims") {
		Corporate += 0.2;
		Casual += 0.2;
	}

	if (metrics.openingHook === "Pain" || metrics.openingHook === "Promise") {
		Sales += 1.05;
		Corporate -= 0.45;
		Casual -= 0.35;
	} else if (metrics.openingHook === "Flat intro") {
		Corporate += 0.2;
		Technical += 0.15;
		Casual += 0.15;
		Sales -= 0.25;
	}

	if (metrics.egoRatio === "You-led") {
		Sales += 0.3;
		Casual += 0.2;
		Technical -= 0.2;
	} else if (metrics.egoRatio === "No pronouns") {
		Technical += 0.2;
		Corporate += 0.2;
	}

	if (metrics.passiveVoice === "Passive-heavy") {
		Corporate += 0.25;
		Technical += 0.2;
		Casual -= 0.45;
		Sales -= 0.25;
	}

	return { Casual, Corporate, Sales, Technical };
}

export function createToneVoiceCache(
	maxEntries: number = TONE_LRU_CACHE_MAX_ENTRIES,
): BoundedLruCache<string, ToneVoiceResult> {
	return new BoundedLruCache<string, ToneVoiceResult>(maxEntries);
}

export function prepareToneMlInput(text: string): string {
	const collapsed = text.replace(/\s+/gu, " ").trim();
	if (collapsed.length <= TONE_ML_MAX_CHARS) {
		return collapsed;
	}
	return collapsed.slice(0, TONE_ML_MAX_CHARS).trimEnd();
}

export function buildToneCacheKey(normalizedText: string): string {
	return `${TONE_CACHE_KEY_PREFIX}${normalizedText}`;
}

export function calibrateToneVoice(
	rawScores: ToneVoiceRawScores,
	text?: string,
	language?: SupportedLanguage,
): ToneVoiceResult {
	const safeRaw: ToneVoiceRawScores = {
		Casual: clampUnitInterval(rawScores.Casual),
		Corporate: clampUnitInterval(rawScores.Corporate),
		Sales: clampUnitInterval(rawScores.Sales),
		Technical: clampUnitInterval(rawScores.Technical),
	};

	let casualBoost = 0;
	let corporateBoost = 0;
	let salesBoost = 0;
	let technicalBoost = 0;

	if (text !== undefined && text.trim().length > 0) {
		const resolvedLanguage = language ?? detectLanguage(text);
		const normalized = normalizeCase(text, resolvedLanguage);
		casualBoost =
			Math.min(
				countRegexMatches(normalized, TONE_CASUAL_CUE_REGEX),
				TONE_VOICE_MAX_CUE_CONTRIBUTION,
			) * TONE_VOICE_CUE_WEIGHT;
		corporateBoost =
			Math.min(
				countRegexMatches(normalized, TONE_CORPORATE_CUE_REGEX),
				TONE_VOICE_MAX_CUE_CONTRIBUTION,
			) * TONE_VOICE_CUE_WEIGHT;
		salesBoost =
			Math.min(
				countRegexMatches(normalized, TONE_SALES_CUE_REGEX),
				TONE_VOICE_MAX_CUE_CONTRIBUTION,
			) * TONE_VOICE_SALES_CUE_WEIGHT;
		technicalBoost =
			Math.min(
				countRegexMatches(normalized, TONE_TECHNICAL_CUE_REGEX),
				TONE_VOICE_MAX_CUE_CONTRIBUTION,
			) * TONE_VOICE_CUE_WEIGHT;
	}

	const zCasual =
		((safeRaw.Casual - TONE_VOICE_NLI_PRIORS.Casual) /
			TONE_VOICE_NLI_SCALES.Casual) *
			TONE_VOICE_TEMPERATURE +
		casualBoost;
	const zCorporate =
		((safeRaw.Corporate - TONE_VOICE_NLI_PRIORS.Corporate) /
			TONE_VOICE_NLI_SCALES.Corporate) *
			TONE_VOICE_TEMPERATURE +
		corporateBoost;
	const zSales =
		((safeRaw.Sales - TONE_VOICE_NLI_PRIORS.Sales) /
			TONE_VOICE_NLI_SCALES.Sales) *
			TONE_VOICE_TEMPERATURE +
		salesBoost;
	const zTechnical =
		((safeRaw.Technical - TONE_VOICE_NLI_PRIORS.Technical) /
			TONE_VOICE_NLI_SCALES.Technical) *
			TONE_VOICE_TEMPERATURE +
		technicalBoost;

	const baseLogits: Record<ToneProfile, number> = {
		Casual: zCasual,
		Corporate: zCorporate,
		Sales: zSales,
		Technical: zTechnical,
	};

	const [pCasual, pCorporate, pSales, pTechnical] = softmaxFour([
		zCasual,
		zCorporate,
		zSales,
		zTechnical,
	]);
	const probabilities: Record<ToneProfile, number> = {
		Casual: pCasual,
		Corporate: pCorporate,
		Sales: pSales,
		Technical: pTechnical,
	};
	const percentages = roundPercentagesTo100(probabilities);

	let dominantProfile: ToneProfile = "Casual";
	let bestProb = -1;
	for (const profile of TONE_PROFILES) {
		if (probabilities[profile] > bestProb) {
			bestProb = probabilities[profile];
			dominantProfile = profile;
		}
	}

	return {
		rawScores: safeRaw,
		baseLogits,
		probabilities,
		percentages,
		dominantProfile,
		dominantPercent: percentages[dominantProfile],
	};
}

/**
 * Evaluates overall alignment against the selected Target Tone Profile by
 * synthesizing calibrated ML voice logits with structural signals from all
 * 7 copy diagnostics and applying profile-specific weightings. Runs
 * synchronously in `src/engine/` on Target Tone profile changes.
 */
export function evaluateToneAlignment(
	targetProfile: ToneProfile,
	voice: ToneVoiceResult,
	metrics: ToneMetricVerdicts,
): ToneAlignmentResult {
	const rubric =
		PROFILE_RUBRICS.get(targetProfile) ??
		(PROFILE_RUBRICS.get("Casual") as ProfileRubric);

	const structural = computeStructuralVoiceLogits(metrics);
	const fusedLogits: [number, number, number, number] = [
		(voice.baseLogits?.Casual ?? 0) + structural.Casual,
		(voice.baseLogits?.Corporate ?? 0) + structural.Corporate,
		(voice.baseLogits?.Sales ?? 0) + structural.Sales,
		(voice.baseLogits?.Technical ?? 0) + structural.Technical,
	];
	const [pCasual, pCorporate, pSales, pTechnical] = softmaxFour(fusedLogits);
	const effectiveProbabilities: Record<ToneProfile, number> = {
		Casual: pCasual,
		Corporate: pCorporate,
		Sales: pSales,
		Technical: pTechnical,
	};
	const percentages = roundPercentagesTo100(effectiveProbabilities);

	let dominantProfile: ToneProfile = "Casual";
	let bestProb = -1;
	for (const profile of TONE_PROFILES) {
		if (effectiveProbabilities[profile] > bestProb) {
			bestProb = effectiveProbabilities[profile];
			dominantProfile = profile;
		}
	}
	const dominantPercent = percentages[dominantProfile];

	const targetVoiceProb = clampUnitInterval(
		effectiveProbabilities[targetProfile],
	);
	const voiceScore = clampUnitInterval(
		targetVoiceProb * 1.45 + (dominantProfile === targetProfile ? 0.25 : 0),
	);

	const metricBreakdown: Array<{
		readonly id: ToneMetricKey;
		readonly verdict: string;
		readonly weight: number;
		readonly score: number;
	}> = [
		{
			id: "ego-ratio",
			verdict: metrics.egoRatio,
			weight: rubric.weights["ego-ratio"],
			score: rubric.ego[metrics.egoRatio],
		},
		{
			id: "authority",
			verdict: metrics.authority,
			weight: rubric.weights.authority,
			score: rubric.authority[metrics.authority],
		},
		{
			id: "passive-voice",
			verdict: metrics.passiveVoice,
			weight: rubric.weights["passive-voice"],
			score: rubric.passive[metrics.passiveVoice],
		},
		{
			id: "sensory-concrete",
			verdict: metrics.sensoryConcrete,
			weight: rubric.weights["sensory-concrete"],
			score: rubric.sensory[metrics.sensoryConcrete],
		},
		{
			id: "spam",
			verdict: metrics.spam,
			weight: rubric.weights.spam,
			score: rubric.spam[metrics.spam],
		},
		{
			id: "benefit-vs-spec",
			verdict: metrics.benefitVsSpec,
			weight: rubric.weights["benefit-vs-spec"],
			score: rubric.benefitVsSpec[metrics.benefitVsSpec],
		},
		{
			id: "opening-hook",
			verdict: metrics.openingHook,
			weight: rubric.weights["opening-hook"],
			score: rubric.openingHook[metrics.openingHook],
		},
	];

	let weightedMetricSum = 0;
	let totalWeight = 0;
	for (const item of metricBreakdown) {
		weightedMetricSum += item.weight * item.score;
		totalWeight += item.weight;
	}
	const metricsScore =
		totalWeight > 0 ? clampUnitInterval(weightedMetricSum / totalWeight) : 0;

	const combined = clampUnitInterval(
		voiceScore * rubric.voiceWeight + metricsScore * rubric.metricsWeight,
	);
	let alignmentScore = Math.round(combined * 100);

	const spamCapApplied =
		metrics.spam === "Spam risk" &&
		targetProfile !== "Casual" &&
		alignmentScore > TONE_SPAM_RISK_SCORE_CAP;
	if (spamCapApplied) {
		alignmentScore = TONE_SPAM_RISK_SCORE_CAP;
	}

	let verdict: ToneAlignmentVerdict;
	if (alignmentScore >= TONE_MATCHES_MIN_SCORE) {
		verdict = "Matches";
	} else if (alignmentScore >= TONE_MIXED_MIN_SCORE) {
		verdict = "Mixed";
	} else {
		verdict = "Off-tone";
	}

	let driver: ToneAlignmentDriver;
	if (spamCapApplied) {
		driver = {
			kind: "spam-guard",
			targetProfile,
		};
	} else if (verdict === "Matches") {
		const strongest = [...metricBreakdown].sort(
			(a, b) => b.weight * b.score - a.weight * a.score,
		)[0];
		driver = {
			kind: "strong-match",
			metricId: strongest?.id ?? "ego-ratio",
			metricVerdict: strongest?.verdict ?? metrics.egoRatio,
			targetProfile,
		};
	} else if (voiceScore < 0.35 && dominantProfile !== targetProfile) {
		driver = {
			kind: "voice-mismatch",
			detectedProfile: dominantProfile,
			targetProfile,
		};
	} else {
		const biggestGap = [...metricBreakdown].sort(
			(a, b) => b.weight * (1 - b.score) - a.weight * (1 - a.score),
		)[0];
		driver = {
			kind: "metric-gap",
			metricId: biggestGap?.id ?? "spam",
			metricVerdict: biggestGap?.verdict ?? metrics.spam,
			targetProfile,
		};
	}

	return {
		targetProfile,
		verdict,
		alignmentScore,
		voiceScore,
		metricsScore,
		dominantProfile,
		dominantPercent,
		percentages,
		spamCapApplied,
		driver,
	};
}
