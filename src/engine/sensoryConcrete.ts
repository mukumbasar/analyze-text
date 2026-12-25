import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	tokenizeWords,
	type WordToken,
} from "./textHelpers";
import type { DiagnosticMatch } from "./types";

export const SENSORY_CONCRETE_METRIC_ID = "sensory-concrete";
export const SENSORY_CONCRETE_METRIC_LABEL = "Sensory & Concrete";

/**
 * Verdict thresholds applied to concrete anchor share (`anchorCount / (anchorCount + buzzwordCount)`):
 * - anchorCount === 0 && buzzwordCount === 0 -> "Neutral"
 * - share >= CONCRETE_MIN_SHARE -> "Concrete"
 * - share <= TOO_ABSTRACT_MAX_SHARE -> "Too abstract"
 * - otherwise -> "Mixed"
 */
export const CONCRETE_MIN_SHARE = 0.6;
export const TOO_ABSTRACT_MAX_SHARE = 0.35;

export type SensoryConcreteVerdict =
	| "Concrete"
	| "Mixed"
	| "Too abstract"
	| "Neutral";

export type SensoryConcreteKind = "anchor" | "buzzword";

export type ConcreteAnchorSubtype =
	| "currency"
	| "percentage"
	| "timeframe"
	| "metric"
	| "number";

export interface SensoryConcreteMatch extends DiagnosticMatch {
	readonly kind: SensoryConcreteKind;
	readonly subtype: ConcreteAnchorSubtype | "abstraction";
}

export interface SensoryConcreteResult {
	readonly language: SupportedLanguage;
	readonly verdict: SensoryConcreteVerdict;
	readonly anchorCount: number;
	readonly buzzwordCount: number;
	/** Concrete anchor share in [0, 1], or `null` when both counts are `0`. */
	readonly concreteShare: number | null;
	readonly statDisplay: string;
	readonly matches: readonly SensoryConcreteMatch[];
}

interface RawAnchorSpan {
	readonly start: number;
	readonly end: number;
	readonly subtype: ConcreteAnchorSubtype;
}

const ANCHOR_SUBTYPE_PRIORITY: ReadonlyMap<ConcreteAnchorSubtype, number> =
	new Map([
		["currency", 5],
		["percentage", 4],
		["timeframe", 3],
		["metric", 2],
		["number", 1],
	]);

/**
 * Locale-aware number core supporting English (`1,500.50`, `2.5`) and Turkish
 * (`1.500`, `1.500,50`, `2,5`) formats. Linear-time with no nested quantifiers.
 */
const NUM_CORE = String.raw`(?:\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
const NUM_RANGE = String.raw`${NUM_CORE}(?:[ \t]*[-–][ \t]*${NUM_CORE})?`;

/**
 * Prefix currency (`$50`, `$1,500.50`, `€200`, `£99`, `₺1.500`, `$5M`, `$2 million`).
 */
const PREFIX_CURRENCY_REGEX = new RegExp(
	String.raw`(?:[$€£₺])[ \t]*${NUM_RANGE}(?:[kKmMbB](?![\p{L}\p{N}])|\+)?(?:[ \t]+(?:thousand|million|billion|bin|milyon|milyar)(?![\p{L}\p{N}]))?`,
	"gu",
);

/**
 * Turkish prefix percentage (`%20`, `%99,9`, `%2.5`, `%20'lik`).
 */
const PREFIX_PERCENT_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])%[ \t]*${NUM_RANGE}(?:['’][\p{L}]+)?(?![\p{L}\p{N}%])`,
	"gu",
);

/**
 * Postfix percentage (`20%`, `99.9%`, `2,5%`).
 */
const POSTFIX_PERCENT_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])${NUM_RANGE}[ \t]*%`,
	"gu",
);

/**
 * Postfix currency (`500 TL`, `1.500 TL`, `500 TL'ye`, `250₺`, `50 USD`, `100 EUR`, `1.200 lira`).
 */
const POSTFIX_CURRENCY_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])${NUM_RANGE}(?:[kKmMbB](?![\p{L}\p{N}]))?[ \t]*(?:TL|TRY|USD|EUR|GBP|₺|\$|€|£|lira|dolar|euro)(?:['’][\p{L}]+)?(?![\p{L}\p{N}])`,
	"giu",
);

/**
 * Number-paired timeframes across English & Turkish (including Turkish case suffixes
 * like `5 günde`, `2 saatte`, `3 ayda`, `10 yılda`, `30 dk'da`, `2,5 saat`).
 * Short units (`s`, `h`, `min`, `hr`, `dk`, `sn`, `ay`) enforce strict Unicode word boundaries.
 */
const EN_TIMEFRAME_UNITS =
	"ms|secs?|seconds?|s|mins?|minutes?|hrs?|hours?|h|days?|wks?|weeks?|mos?|months?|yrs?|years?";
const TR_TIMEFRAME_UNITS =
	"sn|saniye(?:de|lik|den|ye|ler)?|dk|dakika(?:da|lık|dan|ya|lar)?|saat(?:te|lik|ten|e|ler)?|gün(?:de|lük|den|e|ler)?|hafta(?:da|lık|dan|ya|lar)?|ay(?:da|lık|dan|a|lar)?|yıl(?:da|lık|dan|a|lar)?|sene(?:de|lik|den|ye|ler)?";

const NUMBER_TIMEFRAME_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])${NUM_RANGE}[ \t]*(?:${EN_TIMEFRAME_UNITS}|${TR_TIMEFRAME_UNITS})(?:['’][\p{L}]+)?(?![\p{L}\p{N}])`,
	"giu",
);

/**
 * Quantifier-paired timeframes (`every day`, `two hours`, `her gün`, `üç ayda`, `iki saatte`).
 * Bare standalone `ay`/`gün`/`saat`/`yıl` without a number or quantifier will NOT match.
 */
const EN_QUANTIFIER_TIMEFRAME_REGEX =
	/(?<![\p{L}\p{N}])(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|every|each|per)[ \t]+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)(?![\p{L}\p{N}])/giu;

const TR_QUANTIFIER_TIMEFRAME_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])(?:(?:iki|üç|dört|beş|altı|yedi|sekiz|dokuz|on|yirmi|otuz|her)[ \t]+(?:${TR_TIMEFRAME_UNITS})|bir[ \t]+(?:saniyede|saniyelik|dakikada|dakikalık|saatte|saatlik|günde|günlük|haftada|haftalık|ayda|aylık|yılda|yıllık|senede|senelik))(?:['’][\p{L}]+)?(?![\p{L}\p{N}])`,
	"giu",
);

/**
 * Number-paired metrics & units (`250 ms`, `50 m`, `10 km`, `500 GB`, `3.5x`, `200 WPM`, `10 kat`).
 * Strict Unicode word boundaries prevent `admin`, `three`, etc. from misfiring.
 */
const METRIC_UNITS =
	"kbps|mbps|gbps|bps|kb|mb|gb|tb|khz|mhz|ghz|hz|px|rem|em|mm|cm|km|m|kg|mg|gr|gram|g|lbs?|oz|ml|lt|litre|l|ft|mi|mph|wpm|rpm|fps|dpi|x|kat(?:ı|ına|lık)?|adet|kişi(?:lik)?|thousand|million|billion|bin|milyon|milyar";

const NUMBER_METRIC_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])${NUM_RANGE}[ \t]*(?:${METRIC_UNITS})(?:['’][\p{L}]+)?(?![\p{L}\p{N}])`,
	"giu",
);

/**
 * Standalone numeric anchors (`1,500.50`, `42`, `10k`, `50+`).
 */
const STANDALONE_NUMBER_REGEX = new RegExp(
	String.raw`(?<![\p{L}\p{N}])${NUM_RANGE}(?:[kKmMbB](?![\p{L}\p{N}])|\+)?(?![\p{L}\p{N}])`,
	"gu",
);

/**
 * Phrase gap rules:
 * - Standard multi-word phrases allow horizontal whitespace or a single soft line break.
 * - Hyphenated English buzzwords (`world-class`, `best-in-class`, `state-of-the-art`) also allow `-` / `–`.
 */
const SPACE_GAP_REGEX = /^(?:[ \t]+|[ \t]*\r?\n[ \t]*)$/u;
const HYPHEN_OR_SPACE_GAP_REGEX =
	/^(?:[ \t]+|[ \t]*[-–][ \t]*|[ \t]*\r?\n[ \t]*)$/u;

const EN_SINGLE_BUZZWORDS: ReadonlySet<string> = new Set([
	// Core roadmap English abstractions & fluff
	"synergy",
	"synergies",
	"leverage",
	"leverages",
	"leveraged",
	"leveraging",
	"optimize",
	"optimizes",
	"optimized",
	"optimizing",
	"solution",
	"solutions",
	"innovative",
	"innovatively",
	"seamless",
	"seamlessly",
	"various",
	"things",
	"holistic",
	"holistically",
	"robust",
	"robustly",
	"scalable",
	"streamline",
	"streamlines",
	"streamlined",
	"streamlining",
	"empower",
	"empowers",
	"empowered",
	"empowering",
	"unlock",
	"unlocks",
	"unlocked",
	"unlocking",
	"elevate",
	"elevates",
	"elevated",
	"elevating",
	"transform",
	"transforms",
	"transformed",
	"transforming",
	"turnkey",
	"disruptive",
	"disruptively",
	"ecosystem",
	"ecosystems",
	"paradigm",
	"paradigms",
	"alignment",
	"stuff",
	"many",
	"several",
	"significantly",
	"greatly",
	"efficiently",
	"effectively",
	"properly",
	"simply",
	"literally",
]);

interface MultiWordPattern {
	readonly parts: readonly string[];
	readonly allowHyphen: boolean;
	readonly lastTokenSuffixAware: boolean;
}

const EN_MULTI_WORD_BUZZWORDS: readonly MultiWordPattern[] = [
	{
		parts: ["state", "of", "the", "art"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["best", "in", "class"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["end", "to", "end"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["world", "class"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["cutting", "edge"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["next", "gen"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["game", "changer"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["game", "changers"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["value", "added"],
		allowHyphen: true,
		lastTokenSuffixAware: false,
	},
];

const TR_MULTI_WORD_BUZZWORDS: readonly MultiWordPattern[] = [
	{
		parts: ["sınıfının", "en", "iyisi"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["etkili", "bir", "şekilde"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["uçtan", "uca"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["katma", "değer"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["dijital", "dönüşüm"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["müşteri", "odaklı"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["çözüm", "odaklı"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["bütünsel", "çözüm"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["dünya", "çapında"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["rekabet", "avantaj"],
		allowHyphen: false,
		lastTokenSuffixAware: true,
	},
	{
		parts: ["fark", "yaratan"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["değer", "katan"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["önemli", "ölçüde"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
	{
		parts: ["büyük", "ölçüde"],
		allowHyphen: false,
		lastTokenSuffixAware: false,
	},
];

/** Exact-match Turkish single-word buzzwords (invariable adjectives/adverbs/determiners). */
const TR_EXACT_SINGLE_BUZZWORDS: ReadonlySet<string> = new Set([
	"bazı",
	"birçok",
	"bütünsel",
	"çeşitli",
	"entegre",
	"etkin",
	"etkindir",
	"inovatif",
	"oldukça",
	"stratejik",
]);

/**
 * Inflectable Turkish single-word buzzword stems matched with standard Turkish
 * nominal/adjectival suffixes (e.g., `çözümler`, `çözümümüz`, `ekosistemde`,
 * `sürdürülebilirlik`, `verimliliği`, `şeyler`).
 */
const TR_SUFFIX_AWARE_SINGLE_STEMS: readonly string[] = [
	"sürdürülebilir",
	"transformasyon",
	"optimizasyon",
	"ekosistem",
	"yenilikçi",
	"kapsamlı",
	"sinerji",
	"verimli",
	"dinamik",
	"çözüm",
	"esnek",
	"şey",
];

/**
 * Linear-time Turkish nominal/adjectival suffix matcher for buzzword stems.
 * Accepts common plural, possessive, case, derivational (`-lik/-li`), and copula endings.
 */
const TR_BUZZWORD_SUFFIX_REGEX =
	/^(?:(?:lar|ler)?(?:ımız|imiz|umuz|ümüz|ınız|iniz|unuz|ünüz|ım|im|um|üm|ın|in|un|ün|sı|si|su|sü|ı|i|u|ü)?(?:nda|nde|ndan|nden|na|ne|nı|ni|nu|nü|da|de|ta|te|dan|den|tan|ten|la|le|yla|yle|ya|ye|yı|yi|yu|yü|a|e|ı|i|u|ü)?|(?:lık|lik|luk|lük)(?:lar|ler)?(?:ı|i|u|ü|ını|ini|unu|ünü|da|de)?|(?:lı|li|lu|lü)|(?:lığı|liği|luğu|lüğü)(?:nı|ni|nu|nü|ne|na)?|(?:dır|dir|dur|dür|tır|tir|tur|tür)|k)$/u;

function collectRegexAnchors(
	text: string,
	pattern: RegExp,
	subtype: ConcreteAnchorSubtype,
	target: RawAnchorSpan[],
): void {
	const regex = new RegExp(pattern.source, pattern.flags);
	for (const match of text.matchAll(regex)) {
		const start = match.index;
		const matched = match[0];
		if (start !== undefined && matched.length > 0) {
			target.push({
				start,
				end: start + matched.length,
				subtype,
			});
		}
	}
}

function mergeAnchorSpans(spans: readonly RawAnchorSpan[]): RawAnchorSpan[] {
	if (spans.length === 0) {
		return [];
	}

	const sorted = [...spans].sort((a, b) =>
		a.start !== b.start ? a.start - b.start : b.end - a.end,
	);

	const merged: RawAnchorSpan[] = [];
	let current = sorted[0];
	if (current === undefined) {
		return [];
	}

	for (let i = 1; i < sorted.length; i += 1) {
		const next = sorted[i];
		if (next === undefined) {
			continue;
		}
		if (next.start <= current.end) {
			const currentPriority = ANCHOR_SUBTYPE_PRIORITY.get(current.subtype) ?? 0;
			const nextPriority = ANCHOR_SUBTYPE_PRIORITY.get(next.subtype) ?? 0;
			current = {
				start: current.start,
				end: Math.max(current.end, next.end),
				subtype:
					nextPriority > currentPriority ? next.subtype : current.subtype,
			};
		} else {
			merged.push(current);
			current = next;
		}
	}
	merged.push(current);

	return merged;
}

function buildAnchorReason(subtype: ConcreteAnchorSubtype): string {
	switch (subtype) {
		case "currency":
			return "Concrete currency anchor";
		case "percentage":
			return "Concrete percentage anchor";
		case "timeframe":
			return "Concrete timeframe anchor";
		case "metric":
			return "Concrete metric / unit anchor";
		case "number":
			return "Concrete numeric anchor";
	}
}

function extractConcreteAnchors(text: string): SensoryConcreteMatch[] {
	const rawSpans: RawAnchorSpan[] = [];

	collectRegexAnchors(text, PREFIX_CURRENCY_REGEX, "currency", rawSpans);
	collectRegexAnchors(text, PREFIX_PERCENT_REGEX, "percentage", rawSpans);
	collectRegexAnchors(text, POSTFIX_PERCENT_REGEX, "percentage", rawSpans);
	collectRegexAnchors(text, POSTFIX_CURRENCY_REGEX, "currency", rawSpans);
	collectRegexAnchors(text, NUMBER_TIMEFRAME_REGEX, "timeframe", rawSpans);
	collectRegexAnchors(
		text,
		EN_QUANTIFIER_TIMEFRAME_REGEX,
		"timeframe",
		rawSpans,
	);
	collectRegexAnchors(
		text,
		TR_QUANTIFIER_TIMEFRAME_REGEX,
		"timeframe",
		rawSpans,
	);
	collectRegexAnchors(text, NUMBER_METRIC_REGEX, "metric", rawSpans);
	collectRegexAnchors(text, STANDALONE_NUMBER_REGEX, "number", rawSpans);

	const merged = mergeAnchorSpans(rawSpans);
	return merged.map((span) => ({
		start: span.start,
		end: span.end,
		text: text.slice(span.start, span.end),
		metricId: SENSORY_CONCRETE_METRIC_ID,
		metricLabel: SENSORY_CONCRETE_METRIC_LABEL,
		reason: buildAnchorReason(span.subtype),
		kind: "anchor",
		subtype: span.subtype,
	}));
}

function hasValidPhraseGaps(
	text: string,
	tokens: readonly WordToken[],
	startIndex: number,
	length: number,
	allowHyphen: boolean,
): boolean {
	const gapRegex = allowHyphen ? HYPHEN_OR_SPACE_GAP_REGEX : SPACE_GAP_REGEX;
	for (let offset = 0; offset < length - 1; offset += 1) {
		const current = tokens[startIndex + offset];
		const next = tokens[startIndex + offset + 1];
		if (current === undefined || next === undefined) {
			return false;
		}
		const gap = text.slice(current.end, next.start);
		if (!gapRegex.test(gap)) {
			return false;
		}
	}
	return true;
}

function matchesTurkishStemWithSuffix(
	normalizedToken: string,
	stem: string,
): boolean {
	if (normalizedToken === stem) {
		return true;
	}
	if (!normalizedToken.startsWith(stem)) {
		return false;
	}
	const tail = normalizedToken.slice(stem.length);
	return TR_BUZZWORD_SUFFIX_REGEX.test(tail);
}

function matchesMultiWordPattern(
	text: string,
	tokens: readonly WordToken[],
	normalizedTokens: readonly string[],
	startIndex: number,
	pattern: MultiWordPattern,
): boolean {
	const length = pattern.parts.length;
	if (startIndex + length > tokens.length) {
		return false;
	}
	if (
		!hasValidPhraseGaps(text, tokens, startIndex, length, pattern.allowHyphen)
	) {
		return false;
	}

	for (let offset = 0; offset < length; offset += 1) {
		const tokenNorm = normalizedTokens[startIndex + offset];
		const expected = pattern.parts[offset];
		if (tokenNorm === undefined || expected === undefined) {
			return false;
		}

		const isLast = offset === length - 1;
		if (isLast && pattern.lastTokenSuffixAware) {
			if (!matchesTurkishStemWithSuffix(tokenNorm, expected)) {
				return false;
			}
		} else if (tokenNorm !== expected) {
			return false;
		}
	}

	return true;
}

function isSingleBuzzwordMatch(
	normalizedToken: string,
	language: SupportedLanguage,
): boolean {
	if (language === "en") {
		return EN_SINGLE_BUZZWORDS.has(normalizedToken);
	}

	if (TR_EXACT_SINGLE_BUZZWORDS.has(normalizedToken)) {
		return true;
	}

	for (const stem of TR_SUFFIX_AWARE_SINGLE_STEMS) {
		if (matchesTurkishStemWithSuffix(normalizedToken, stem)) {
			return true;
		}
	}

	return false;
}

function extractBuzzwords(
	text: string,
	tokens: readonly WordToken[],
	language: SupportedLanguage,
): SensoryConcreteMatch[] {
	const normalizedTokens = tokens.map((token) =>
		normalizeCase(token.text, language),
	);
	const multiWordPatterns =
		language === "tr" ? TR_MULTI_WORD_BUZZWORDS : EN_MULTI_WORD_BUZZWORDS;
	const matches: SensoryConcreteMatch[] = [];

	let tokenIndex = 0;
	while (tokenIndex < tokens.length) {
		let matchedLength = 0;

		// Multi-word patterns are ordered longest-first to avoid double-counting.
		for (const pattern of multiWordPatterns) {
			if (
				matchesMultiWordPattern(
					text,
					tokens,
					normalizedTokens,
					tokenIndex,
					pattern,
				)
			) {
				const startToken = tokens[tokenIndex];
				const endToken = tokens[tokenIndex + pattern.parts.length - 1];
				if (startToken !== undefined && endToken !== undefined) {
					matches.push({
						start: startToken.start,
						end: endToken.end,
						text: text.slice(startToken.start, endToken.end),
						metricId: SENSORY_CONCRETE_METRIC_ID,
						metricLabel: SENSORY_CONCRETE_METRIC_LABEL,
						reason: "Vague corporate buzzword weakens concreteness",
						kind: "buzzword",
						subtype: "abstraction",
					});
				}
				matchedLength = pattern.parts.length;
				break;
			}
		}

		if (matchedLength === 0) {
			const token = tokens[tokenIndex];
			const normalized = normalizedTokens[tokenIndex];
			if (
				token !== undefined &&
				normalized !== undefined &&
				isSingleBuzzwordMatch(normalized, language)
			) {
				matches.push({
					start: token.start,
					end: token.end,
					text: token.text,
					metricId: SENSORY_CONCRETE_METRIC_ID,
					metricLabel: SENSORY_CONCRETE_METRIC_LABEL,
					reason: "Vague corporate buzzword weakens concreteness",
					kind: "buzzword",
					subtype: "abstraction",
				});
				matchedLength = 1;
			}
		}

		tokenIndex += matchedLength > 0 ? matchedLength : 1;
	}

	return matches;
}

function formatStatDisplay(anchorCount: number, buzzwordCount: number): string {
	const anchorLabel = anchorCount === 1 ? "1 anchor" : `${anchorCount} anchors`;
	const buzzwordLabel =
		buzzwordCount === 1 ? "1 buzzword" : `${buzzwordCount} buzzwords`;
	return `${anchorLabel} · ${buzzwordLabel}`;
}

function resolveVerdict(
	anchorCount: number,
	buzzwordCount: number,
): {
	readonly verdict: SensoryConcreteVerdict;
	readonly concreteShare: number | null;
} {
	const total = anchorCount + buzzwordCount;
	if (total === 0) {
		return { verdict: "Neutral", concreteShare: null };
	}

	const concreteShare = anchorCount / total;
	if (concreteShare >= CONCRETE_MIN_SHARE) {
		return { verdict: "Concrete", concreteShare };
	}
	if (concreteShare <= TOO_ABSTRACT_MAX_SHARE) {
		return { verdict: "Too abstract", concreteShare };
	}
	return { verdict: "Mixed", concreteShare };
}

export function analyzeSensoryConcrete(
	text: string,
	languageOverride?: SupportedLanguage,
): SensoryConcreteResult {
	const language = languageOverride ?? detectLanguage(text);

	if (text.trim().length === 0) {
		return {
			language,
			verdict: "Neutral",
			anchorCount: 0,
			buzzwordCount: 0,
			concreteShare: null,
			statDisplay: formatStatDisplay(0, 0),
			matches: [],
		};
	}

	const tokens = tokenizeWords(text);
	if (tokens.length === 0) {
		return {
			language,
			verdict: "Neutral",
			anchorCount: 0,
			buzzwordCount: 0,
			concreteShare: null,
			statDisplay: formatStatDisplay(0, 0),
			matches: [],
		};
	}

	const anchorMatches = extractConcreteAnchors(text);
	const buzzwordMatches = extractBuzzwords(text, tokens, language);

	// Exclude any buzzword span that overlaps a concrete anchor span (defensive guarantee).
	const nonOverlappingBuzzwords = buzzwordMatches.filter(
		(buzz) =>
			!anchorMatches.some(
				(anchor) => buzz.start < anchor.end && buzz.end > anchor.start,
			),
	);

	const matches = [...anchorMatches, ...nonOverlappingBuzzwords].sort(
		(a, b) => a.start - b.start,
	);
	const anchorCount = anchorMatches.length;
	const buzzwordCount = nonOverlappingBuzzwords.length;
	const { verdict, concreteShare } = resolveVerdict(anchorCount, buzzwordCount);

	return {
		language,
		verdict,
		anchorCount,
		buzzwordCount,
		concreteShare,
		statDisplay: formatStatDisplay(anchorCount, buzzwordCount),
		matches,
	};
}
