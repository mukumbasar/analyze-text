import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	tokenizeWords,
	type WordToken,
} from "./textHelpers";
import type { DiagnosticMatch } from "./types";

export const SPAM_METRIC_ID = "spam";
export const SPAM_METRIC_LABEL = "Spam";

/** Maximum character length sent to the multilingual NLI worker for whole-document spam classification. */
export const SPAM_ML_MAX_CHARS = 1500;

/** Debounce interval (ms) for triggering ML spam inference after typing stops. */
export const SPAM_ML_DEBOUNCE_MS = 500;

/**
 * Semantic NLI confidence thresholds for the spam/manipulation class
 * (calibrated against quantized MiniLMv2-L6-mnli-xnli on browser WASM):
 * - score < SPAM_SEMANTIC_CAUTION_MIN_SCORE (0.55) -> "Clean"
 * - 0.55 <= score < SPAM_SEMANTIC_RISK_MIN_SCORE (0.75) -> "Caution"
 * - score >= 0.75 -> "Spam risk"
 */
export const SPAM_SEMANTIC_CAUTION_MIN_SCORE = 0.55;
export const SPAM_SEMANTIC_RISK_MIN_SCORE = 0.75;

/**
 * Deterministic surface trigger thresholds:
 * - 0 triggers -> "Clean"
 * - 1 trigger -> at least "Caution"
 * - 2+ triggers -> "Spam risk"
 */
export const SPAM_DETERMINISTIC_CAUTION_MIN_TRIGGERS = 1;
export const SPAM_DETERMINISTIC_RISK_MIN_TRIGGERS = 2;

/** Minimum letter length for a standalone ALL CAPS word trigger (or 2+ consecutive ALL CAPS words). */
export const SPAM_ALL_CAPS_MIN_WORD_LENGTH = 5;
export const SPAM_ALL_CAPS_MIN_CONSECUTIVE_WORDS = 2;

export type SpamVerdict = "Clean" | "Caution" | "Spam risk";
export type SpamTriggerKind =
	| "all-caps"
	| "excessive-punctuation"
	| "spam-phrase";

export interface SpamMatch extends DiagnosticMatch {
	readonly kind: SpamTriggerKind;
}

export interface SpamDeterministicResult {
	readonly language: SupportedLanguage;
	readonly triggerCount: number;
	readonly verdict: SpamVerdict;
	readonly matches: readonly SpamMatch[];
}

export interface SpamAnalysisResult {
	readonly language: SupportedLanguage;
	readonly verdict: SpamVerdict;
	readonly deterministicVerdict: SpamVerdict;
	readonly semanticVerdict: SpamVerdict | null;
	readonly triggerCount: number;
	/** Probability in [0, 1] assigned to the spam/manipulation label, or `null` if ML has not run. */
	readonly semanticConfidence: number | null;
	readonly statDisplay: string;
	readonly matches: readonly SpamMatch[];
}

const VERDICT_SEVERITY: ReadonlyMap<SpamVerdict, number> = new Map([
	["Clean", 0],
	["Caution", 1],
	["Spam risk", 2],
]);

/** Common acronyms ignored by the ALL CAPS trigger to prevent false positives. */
const IGNORED_ACRONYMS: ReadonlySet<string> = new Set([
	"AI",
	"API",
	"ATM",
	"B2B",
	"B2C",
	"CDN",
	"CEO",
	"CFO",
	"CLI",
	"CPU",
	"CRM",
	"CSS",
	"CSV",
	"CTA",
	"CTO",
	"DNS",
	"EFT",
	"EN",
	"ERP",
	"EU",
	"EUR",
	"FAQ",
	"FPS",
	"GBP",
	"GDPR",
	"GPU",
	"HR",
	"HTML",
	"HTTP",
	"HTTPS",
	"IBAN",
	"ID",
	"INC",
	"IP",
	"ISO",
	"IT",
	"JSON",
	"KDV",
	"KPI",
	"KVKK",
	"LLC",
	"LTD",
	"ML",
	"MVP",
	"NLI",
	"OKR",
	"ONNX",
	"OS",
	"PDF",
	"PIN",
	"PR",
	"QA",
	"RAM",
	"ROI",
	"SAAS",
	"SDK",
	"SEO",
	"SGK",
	"SLA",
	"SMS",
	"SQL",
	"SSL",
	"TBMM",
	"TC",
	"TL",
	"TLS",
	"TR",
	"TRY",
	"UI",
	"UK",
	"URL",
	"US",
	"USB",
	"USD",
	"UX",
	"VAT",
	"VIP",
	"WASM",
	"WPM",
]);

const EXCESSIVE_PUNCTUATION_REGEX = /[!?]{3,}/g;
const UPPERCASE_LETTER_REGEX = /\p{Lu}/gu;
const LOWERCASE_LETTER_REGEX = /\p{Ll}/u;
const NON_LETTER_OR_APOSTROPHE_REGEX = /[^\p{L}]/u;
const PHRASE_GAP_REGEX = /^(?:[ \t]+|[ \t]*\r?\n[ \t]*)$/u;
const HYPHEN_OR_SPACE_GAP_REGEX =
	/^(?:[ \t]+|[ \t]*[-–][ \t]*|[ \t]*\r?\n[ \t]*)$/u;

/** Percent-containing spam phrases matched with Unicode boundaries (since `%` is outside word tokens). */
const EN_PERCENT_SPAM_REGEX =
	/(?<![\p{L}\p{N}])100[ \t]*%[ \t]+(?:free|guaranteed|satisfied)(?![\p{L}\p{N}])/giu;
const TR_PERCENT_SPAM_REGEX =
	/(?<![\p{L}\p{N}])(?:%[ \t]*100|100[ \t]*%)[ \t]+(?:ücretsiz|garantili|bedava)(?![\p{L}\p{N}])/giu;

const EN_SPAM_PHRASES: readonly string[] = [
	"congratulations you won",
	"you have been selected",
	"once in a lifetime",
	"do not miss out",
	"double your income",
	"claim your prize",
	"earn money fast",
	"make money fast",
	"don't miss out",
	"you've been selected",
	"exclusive deal",
	"limited offer",
	"expires today",
	"final notice",
	"limited time",
	"no obligation",
	"lowest price",
	"last chance",
	"cash bonus",
	"click here",
	"click now",
	"order now",
	"apply now",
	"risk free",
	"free gift",
	"hurry up",
	"no catch",
	"act now",
	"buy now",
	"guaranteed",
	"miracle",
	"urgent",
	"winner",
];

const TR_SPAM_PHRASES: readonly string[] = [
	"yüzde yüz ücretsiz",
	"yüzde yüz garantili",
	"hemen satın al",
	"fırsatı kaçırmayın",
	"fırsatı kaçırma",
	"inanılmaz fırsat",
	"tamamen ücretsiz",
	"ödülünüzü alın",
	"hediye kazanın",
	"hemen tıklayın",
	"hemen başvur",
	"sınırlı sayıda",
	"sadece bugün",
	"hemen tıkla",
	"sınırlı süre",
	"büyük fırsat",
	"tıkla kazan",
	"özel teklif",
	"hızlı para",
	"kolay para",
	"son uyarı",
	"zengin ol",
	"hemen al",
	"son şans",
	"son gün",
	"kaçırmayın",
	"garantili",
	"kazandınız",
	"kaçırma",
	"risksiz",
	"şartsız",
	"bedava",
	"mucize",
	"acil",
];

interface PhraseIndex {
	readonly maxLength: number;
	readonly byLength: ReadonlyMap<number, ReadonlySet<string>>;
}

function buildPhraseIndex(
	phrases: readonly string[],
	language: SupportedLanguage,
): PhraseIndex {
	const byLength = new Map<number, Set<string>>();
	let maxLength = 0;

	for (const phrase of phrases) {
		const normalized = normalizeCase(phrase, language);
		const length = normalized.split(" ").length;
		if (length > maxLength) {
			maxLength = length;
		}
		let bucket = byLength.get(length);
		if (bucket === undefined) {
			bucket = new Set<string>();
			byLength.set(length, bucket);
		}
		bucket.add(normalized);
	}

	return { maxLength, byLength };
}

const EN_PHRASE_INDEX = buildPhraseIndex(EN_SPAM_PHRASES, "en");
const TR_PHRASE_INDEX = buildPhraseIndex(TR_SPAM_PHRASES, "tr");

function hasContinuousGap(
	text: string,
	tokens: readonly WordToken[],
	startIndex: number,
	length: number,
	allowHyphen: boolean,
): boolean {
	const gapRegex = allowHyphen ? HYPHEN_OR_SPACE_GAP_REGEX : PHRASE_GAP_REGEX;
	for (let offset = 0; offset < length - 1; offset += 1) {
		const current = tokens[startIndex + offset];
		const next = tokens[startIndex + offset + 1];
		if (current === undefined || next === undefined) {
			return false;
		}
		if (!gapRegex.test(text.slice(current.end, next.start))) {
			return false;
		}
	}
	return true;
}

function isAllCapsCandidateToken(token: WordToken): {
	readonly isAllCaps: boolean;
	readonly letterCount: number;
} {
	// Skip tokens containing digits, apostrophes, or any lowercase letter
	if (
		NON_LETTER_OR_APOSTROPHE_REGEX.test(token.text) ||
		LOWERCASE_LETTER_REGEX.test(token.text)
	) {
		return { isAllCaps: false, letterCount: 0 };
	}

	const upperMatches = token.text.match(UPPERCASE_LETTER_REGEX);
	const letterCount = upperMatches?.length ?? 0;
	if (letterCount < 2) {
		return { isAllCaps: false, letterCount };
	}

	if (IGNORED_ACRONYMS.has(token.text.toUpperCase())) {
		return { isAllCaps: false, letterCount };
	}

	return { isAllCaps: true, letterCount };
}

function collectPercentPhraseMatches(
	text: string,
	language: SupportedLanguage,
): SpamMatch[] {
	const pattern =
		language === "tr" ? TR_PERCENT_SPAM_REGEX : EN_PERCENT_SPAM_REGEX;
	const regex = new RegExp(pattern.source, pattern.flags);
	const matches: SpamMatch[] = [];

	for (const match of text.matchAll(regex)) {
		const start = match.index;
		const matched = match[0];
		if (start !== undefined && matched.length > 0) {
			matches.push({
				start,
				end: start + matched.length,
				text: matched,
				metricId: SPAM_METRIC_ID,
				metricLabel: SPAM_METRIC_LABEL,
				reason: "Promotional spam trigger phrase",
				kind: "spam-phrase",
			});
		}
	}

	return matches;
}

function collectTokenPhraseMatches(
	text: string,
	tokens: readonly WordToken[],
	language: SupportedLanguage,
): SpamMatch[] {
	const normalizedTokens = tokens.map((token) =>
		normalizeCase(token.text, language).replace(/’/g, "'"),
	);
	const index = language === "tr" ? TR_PHRASE_INDEX : EN_PHRASE_INDEX;
	const matches: SpamMatch[] = [];

	let tokenIndex = 0;
	while (tokenIndex < tokens.length) {
		let matchedLength = 0;

		for (let length = index.maxLength; length >= 1; length -= 1) {
			if (tokenIndex + length > tokens.length) {
				continue;
			}
			const bucket = index.byLength.get(length);
			if (bucket === undefined) {
				continue;
			}

			const candidate =
				length === 1
					? (normalizedTokens[tokenIndex] ?? "")
					: normalizedTokens.slice(tokenIndex, tokenIndex + length).join(" ");

			if (!bucket.has(candidate)) {
				continue;
			}

			const allowHyphen = language === "en" && candidate === "risk free";
			if (
				length > 1 &&
				!hasContinuousGap(text, tokens, tokenIndex, length, allowHyphen)
			) {
				continue;
			}

			const startToken = tokens[tokenIndex];
			const endToken = tokens[tokenIndex + length - 1];
			if (startToken !== undefined && endToken !== undefined) {
				matches.push({
					start: startToken.start,
					end: endToken.end,
					text: text.slice(startToken.start, endToken.end),
					metricId: SPAM_METRIC_ID,
					metricLabel: SPAM_METRIC_LABEL,
					reason: "Promotional spam trigger phrase",
					kind: "spam-phrase",
				});
			}
			matchedLength = length;
			break;
		}

		tokenIndex += matchedLength > 0 ? matchedLength : 1;
	}

	return matches;
}

function collectExcessivePunctuationMatches(text: string): SpamMatch[] {
	const regex = new RegExp(
		EXCESSIVE_PUNCTUATION_REGEX.source,
		EXCESSIVE_PUNCTUATION_REGEX.flags,
	);
	const matches: SpamMatch[] = [];

	for (const match of text.matchAll(regex)) {
		const start = match.index;
		const matched = match[0];
		if (start !== undefined && matched.length > 0) {
			matches.push({
				start,
				end: start + matched.length,
				text: matched,
				metricId: SPAM_METRIC_ID,
				metricLabel: SPAM_METRIC_LABEL,
				reason: "Excessive punctuation increases spam risk",
				kind: "excessive-punctuation",
			});
		}
	}

	return matches;
}

function collectAllCapsMatches(
	text: string,
	tokens: readonly WordToken[],
): SpamMatch[] {
	const matches: SpamMatch[] = [];
	let i = 0;

	while (i < tokens.length) {
		const token = tokens[i];
		if (token === undefined) {
			break;
		}

		const info = isAllCapsCandidateToken(token);
		if (!info.isAllCaps) {
			i += 1;
			continue;
		}

		// Extend run across consecutive ALL CAPS tokens separated only by horizontal whitespace
		let endIndex = i;
		let maxWordLetters = info.letterCount;

		while (endIndex + 1 < tokens.length) {
			const curr = tokens[endIndex];
			const next = tokens[endIndex + 1];
			if (curr === undefined || next === undefined) {
				break;
			}
			if (!PHRASE_GAP_REGEX.test(text.slice(curr.end, next.start))) {
				break;
			}
			const nextInfo = isAllCapsCandidateToken(next);
			if (!nextInfo.isAllCaps) {
				break;
			}
			endIndex += 1;
			if (nextInfo.letterCount > maxWordLetters) {
				maxWordLetters = nextInfo.letterCount;
			}
		}

		const runWordCount = endIndex - i + 1;
		if (
			runWordCount >= SPAM_ALL_CAPS_MIN_CONSECUTIVE_WORDS ||
			maxWordLetters >= SPAM_ALL_CAPS_MIN_WORD_LENGTH
		) {
			const endToken = tokens[endIndex];
			if (endToken !== undefined) {
				matches.push({
					start: token.start,
					end: endToken.end,
					text: text.slice(token.start, endToken.end),
					metricId: SPAM_METRIC_ID,
					metricLabel: SPAM_METRIC_LABEL,
					reason: "ALL CAPS shouting reduces trust and deliverability",
					kind: "all-caps",
				});
			}
		}

		i = endIndex + 1;
	}

	return matches;
}

function deduplicateOverlappingMatches(
	phraseMatches: readonly SpamMatch[],
	punctuationMatches: readonly SpamMatch[],
	allCapsMatches: readonly SpamMatch[],
): SpamMatch[] {
	const accepted: SpamMatch[] = [];

	const tryAdd = (candidate: SpamMatch) => {
		const overlaps = accepted.some(
			(existing) =>
				candidate.start < existing.end && candidate.end > existing.start,
		);
		if (!overlaps) {
			accepted.push(candidate);
		}
	};

	for (const match of phraseMatches) {
		tryAdd(match);
	}
	for (const match of punctuationMatches) {
		tryAdd(match);
	}
	for (const match of allCapsMatches) {
		tryAdd(match);
	}

	accepted.sort((a, b) => a.start - b.start);
	return accepted;
}

export function classifySpamDeterministicVerdict(
	triggerCount: number,
): SpamVerdict {
	if (triggerCount >= SPAM_DETERMINISTIC_RISK_MIN_TRIGGERS) {
		return "Spam risk";
	}
	if (triggerCount >= SPAM_DETERMINISTIC_CAUTION_MIN_TRIGGERS) {
		return "Caution";
	}
	return "Clean";
}

export function classifySpamSemanticVerdict(
	spamConfidence: number,
): SpamVerdict {
	if (!Number.isFinite(spamConfidence)) {
		return "Clean";
	}
	if (spamConfidence >= SPAM_SEMANTIC_RISK_MIN_SCORE) {
		return "Spam risk";
	}
	if (spamConfidence >= SPAM_SEMANTIC_CAUTION_MIN_SCORE) {
		return "Caution";
	}
	return "Clean";
}

export function prepareSpamMlInput(text: string): string {
	const trimmed = text.trim();
	if (trimmed.length <= SPAM_ML_MAX_CHARS) {
		return trimmed;
	}
	return trimmed.slice(0, SPAM_ML_MAX_CHARS).trimEnd();
}

export function formatTriggerStat(triggerCount: number): string {
	return triggerCount === 1 ? "1 trigger" : `${triggerCount} triggers`;
}

export function analyzeSpamDeterministic(
	text: string,
	languageOverride?: SupportedLanguage,
): SpamDeterministicResult {
	const language = languageOverride ?? detectLanguage(text);

	if (text.trim().length === 0) {
		return {
			language,
			triggerCount: 0,
			verdict: "Clean",
			matches: [],
		};
	}

	const tokens = tokenizeWords(text);
	const percentMatches = collectPercentPhraseMatches(text, language);
	const tokenPhraseMatches = collectTokenPhraseMatches(text, tokens, language);
	const phraseMatches = [...percentMatches, ...tokenPhraseMatches].sort(
		(a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end),
	);
	const punctuationMatches = collectExcessivePunctuationMatches(text);
	const allCapsMatches = collectAllCapsMatches(text, tokens);

	const matches = deduplicateOverlappingMatches(
		phraseMatches,
		punctuationMatches,
		allCapsMatches,
	);
	const triggerCount = matches.length;

	return {
		language,
		triggerCount,
		verdict: classifySpamDeterministicVerdict(triggerCount),
		matches,
	};
}

export function combineSpamSignals(
	deterministic: SpamDeterministicResult,
	semanticConfidence: number | null,
): SpamAnalysisResult {
	const safeConfidence =
		semanticConfidence !== null && Number.isFinite(semanticConfidence)
			? Math.min(1, Math.max(0, semanticConfidence))
			: null;

	const semanticVerdict =
		safeConfidence !== null
			? classifySpamSemanticVerdict(safeConfidence)
			: null;

	const detSeverity = VERDICT_SEVERITY.get(deterministic.verdict) ?? 0;
	const semSeverity =
		semanticVerdict !== null
			? (VERDICT_SEVERITY.get(semanticVerdict) ?? 0)
			: -1;

	const verdict: SpamVerdict =
		semanticVerdict !== null && semSeverity >= detSeverity
			? semanticVerdict
			: deterministic.verdict;

	let statDisplay: string;
	if (safeConfidence !== null && semSeverity >= detSeverity) {
		const classConfidence =
			verdict === "Clean" ? 1 - safeConfidence : safeConfidence;
		statDisplay = `${Math.round(classConfidence * 100)}% confidence`;
	} else {
		statDisplay = formatTriggerStat(deterministic.triggerCount);
	}

	return {
		language: deterministic.language,
		verdict,
		deterministicVerdict: deterministic.verdict,
		semanticVerdict,
		triggerCount: deterministic.triggerCount,
		semanticConfidence: safeConfidence,
		statDisplay,
		matches: deterministic.matches,
	};
}
