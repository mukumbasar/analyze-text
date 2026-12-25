import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	splitSentences,
	tokenizeWords,
} from "./textHelpers";
import type { DiagnosticMatch } from "./types";

export const EGO_METRIC_ID = "ego-ratio";
export const EGO_METRIC_LABEL = "Ego Ratio";

export const OPENING_SENTENCE_COUNT = 3;
export const OPENING_SENTENCE_WEIGHT = 1.5;
export const BODY_SENTENCE_WEIGHT = 1.0;

/**
 * Symmetric verdict thresholds applied to weighted pronoun shares:
 * - readerShare >= 0.60 -> "You-led"
 * - senderShare >= 0.60 (readerShare <= 0.40):
 *     - weightedSenderSingular > weightedSenderPlural -> "I-heavy"
 *     - otherwise -> "We-heavy"
 * - otherwise -> "Balanced"
 */
export const YOU_LED_MIN_READER_SHARE = 0.6;
export const SENDER_DOMINANT_MIN_SHARE = 0.6;

export type EgoVerdict =
	| "You-led"
	| "Balanced"
	| "I-heavy"
	| "We-heavy"
	| "No pronouns";
export type EgoRole = "sender" | "reader";
export type SenderNumber = "singular" | "plural";
export type EgoMatchSource = "pronoun" | "tr-verb-ending";

export interface EgoMatch extends DiagnosticMatch {
	readonly role: EgoRole;
	readonly senderNumber: SenderNumber | null;
	readonly source: EgoMatchSource;
	readonly weight: number;
	readonly inOpening: boolean;
}

export interface EgoRatioResult {
	readonly language: SupportedLanguage;
	readonly verdict: EgoVerdict;
	readonly senderCount: number;
	readonly senderSingularCount: number;
	readonly senderPluralCount: number;
	readonly readerCount: number;
	readonly weightedSender: number;
	readonly weightedSenderSingular: number;
	readonly weightedSenderPlural: number;
	readonly weightedReader: number;
	/** Weighted reader share in [0, 1], or null when no sender/reader signals exist. */
	readonly readerShare: number | null;
	/** Weighted sender share in [0, 1], or null when no sender/reader signals exist. */
	readonly senderShare: number | null;
	readonly statDisplay: string;
	readonly matches: readonly EgoMatch[];
}

const EN_SINGULAR_SENDER_PRONOUNS: ReadonlySet<string> = new Set([
	"i",
	"me",
	"my",
	"mine",
	"myself",
]);

const EN_PLURAL_SENDER_PRONOUNS: ReadonlySet<string> = new Set([
	"we",
	"us",
	"our",
	"ours",
	"ourselves",
]);

const EN_READER_PRONOUNS: ReadonlySet<string> = new Set([
	"you",
	"your",
	"yours",
	"yourself",
	"yourselves",
]);

const EN_CONTRACTION_SUFFIXES: ReadonlySet<string> = new Set([
	"m",
	"re",
	"ve",
	"ll",
	"d",
]);

const TR_SINGULAR_SENDER_PRONOUNS: ReadonlySet<string> = new Set([
	"ben",
	"beni",
	"bana",
	"bende",
	"benden",
	"benim",
	"kendim",
	"kendimi",
	"kendime",
	"kendimde",
	"kendimden",
	"kendimin",
]);

const TR_PLURAL_SENDER_PRONOUNS: ReadonlySet<string> = new Set([
	"biz",
	"bizi",
	"bize",
	"bizde",
	"bizden",
	"bizim",
	"bizler",
	"bizleri",
	"bizlere",
	"bizlerde",
	"bizlerden",
	"bizlerin",
	"kendimiz",
	"kendimizi",
	"kendimize",
	"kendimizde",
	"kendimizden",
	"kendimizin",
	"kendilerimiz",
	"kendilerimizi",
	"kendilerimize",
	"kendilerimizde",
	"kendilerimizden",
	"kendilerimizin",
]);

const TR_READER_PRONOUNS: ReadonlySet<string> = new Set([
	"sen",
	"seni",
	"sana",
	"sende",
	"senden",
	"senin",
	"kendin",
	"kendini",
	"kendine",
	"kendinde",
	"kendinden",
	"kendinin",
	"siz",
	"sizi",
	"size",
	"sizde",
	"sizden",
	"sizin",
	"sizler",
	"sizleri",
	"sizlere",
	"sizlerde",
	"sizlerden",
	"sizlerin",
	"kendiniz",
	"kendinizi",
	"kendinize",
	"kendinizde",
	"kendinizden",
	"kendinizin",
	"kendileriniz",
	"kendilerinizi",
	"kendilerinize",
	"kendilerinizde",
	"kendilerinizden",
	"kendilerinizin",
]);

/**
 * Linear-time Turkish pro-drop person ending matchers:
 * - 1st-person singular continuous: -iyorum/-ıyorum/-uyorum/-üyorum
 * - 1st-person plural continuous: -iyoruz/-ıyoruz/-uyoruz/-üyoruz
 *   (both require a stem before the narrow vowel so the noun "yorum" is never matched).
 * - 2nd-person plural/polite: -sınız/-siniz/-sunuz/-sünüz, -ınız/-iniz/-unuz/-ünüz
 *   (requires at least 2 stem letters).
 */
const TR_FIRST_PERSON_SINGULAR_ENDING_REGEX = /^\p{L}+[ıiuü]yorum$/u;
const TR_FIRST_PERSON_PLURAL_ENDING_REGEX = /^\p{L}+[ıiuü]yoruz$/u;
const TR_SECOND_PERSON_ENDING_REGEX =
	/^\p{L}{2,}(?:sınız|siniz|sunuz|sünüz|ınız|iniz|unuz|ünüz)$/u;

const APOSTROPHE_REGEX = /['’]/;

interface TokenClassification {
	readonly role: EgoRole;
	readonly senderNumber: SenderNumber | null;
	readonly source: EgoMatchSource;
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

function buildMatchReason(
	role: EgoRole,
	senderNumber: SenderNumber | null,
	source: EgoMatchSource,
	inOpening: boolean,
): string {
	const base =
		source === "tr-verb-ending"
			? role === "sender"
				? senderNumber === "singular"
					? "Turkish 1st-person singular verb ending (I focus)"
					: "Turkish 1st-person plural verb ending (We focus)"
				: "Turkish 2nd-person ending (reader focus)"
			: role === "sender"
				? senderNumber === "singular"
					? "Singular sender pronoun (I focus)"
					: "Plural sender pronoun (We focus)"
				: "Reader pronoun (You focus)";

	return inOpening ? `${base} in opening (${OPENING_SENTENCE_WEIGHT}×)` : base;
}

function classifyEnglishWord(normalized: string): {
	readonly role: EgoRole;
	readonly senderNumber: SenderNumber | null;
} | null {
	if (EN_SINGULAR_SENDER_PRONOUNS.has(normalized)) {
		return { role: "sender", senderNumber: "singular" };
	}
	if (EN_PLURAL_SENDER_PRONOUNS.has(normalized)) {
		return { role: "sender", senderNumber: "plural" };
	}
	if (EN_READER_PRONOUNS.has(normalized)) {
		return { role: "reader", senderNumber: null };
	}
	return null;
}

const SINGLE_LETTER_AFTER_SLASH_REGEX = /^[\p{L}](?![\p{L}\p{N}])/u;
const SINGLE_LETTER_BEFORE_SLASH_REGEX = /(?<![\p{L}\p{N}])[\p{L}]$/u;

/**
 * Ignores single-letter `"I"` when embedded in slash-separated technical
 * acronyms such as `I/O`, `I/F`, `A/I`, or `U/I`, while still matching
 * genuine pronoun pairs like `I/we` or `I/you`.
 */
function isSlashAcronymSingleI(
	fullText: string,
	tokenStart: number,
	tokenEnd: number,
): boolean {
	if (
		fullText[tokenEnd] === "/" &&
		SINGLE_LETTER_AFTER_SLASH_REGEX.test(fullText.slice(tokenEnd + 1))
	) {
		return true;
	}
	if (
		tokenStart > 0 &&
		fullText[tokenStart - 1] === "/" &&
		SINGLE_LETTER_BEFORE_SLASH_REGEX.test(fullText.slice(0, tokenStart - 1))
	) {
		return true;
	}
	return false;
}

function classifyEnglishToken(
	tokenText: string,
	tokenStart: number,
	fullText: string,
): TokenClassification | null {
	const normalized = normalizeCase(tokenText, "en");
	if (
		normalized === "i" &&
		isSlashAcronymSingleI(fullText, tokenStart, tokenStart + tokenText.length)
	) {
		return null;
	}

	const directMatch = classifyEnglishWord(normalized);
	if (directMatch !== null) {
		return {
			role: directMatch.role,
			senderNumber: directMatch.senderNumber,
			source: "pronoun",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	// Match contractions naturally at the apostrophe boundary (e.g. I'm, we're, you're)
	const apostropheIndex = tokenText.search(APOSTROPHE_REGEX);
	if (apostropheIndex > 0) {
		const head = tokenText.slice(0, apostropheIndex);
		const tail = normalizeCase(tokenText.slice(apostropheIndex + 1), "en");

		if (EN_CONTRACTION_SUFFIXES.has(tail)) {
			const headMatch = classifyEnglishWord(normalizeCase(head, "en"));
			if (headMatch !== null) {
				return {
					role: headMatch.role,
					senderNumber: headMatch.senderNumber,
					source: "pronoun",
					start: tokenStart,
					end: tokenStart + head.length,
					text: head,
				};
			}
		}
	}

	return null;
}

function classifyTurkishToken(
	tokenText: string,
	tokenStart: number,
): TokenClassification | null {
	const normalized = normalizeCase(tokenText, "tr");

	// Check explicit pronouns first so words like "kendiniz" are never double-counted as verb endings.
	if (TR_SINGULAR_SENDER_PRONOUNS.has(normalized)) {
		return {
			role: "sender",
			senderNumber: "singular",
			source: "pronoun",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	if (TR_PLURAL_SENDER_PRONOUNS.has(normalized)) {
		return {
			role: "sender",
			senderNumber: "plural",
			source: "pronoun",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	if (TR_READER_PRONOUNS.has(normalized)) {
		return {
			role: "reader",
			senderNumber: null,
			source: "pronoun",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	// Skip tokens with apostrophes (proper noun suffixes like "İstanbul'da") for verb-ending checks
	if (APOSTROPHE_REGEX.test(tokenText)) {
		return null;
	}

	if (TR_FIRST_PERSON_SINGULAR_ENDING_REGEX.test(normalized)) {
		return {
			role: "sender",
			senderNumber: "singular",
			source: "tr-verb-ending",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	if (TR_FIRST_PERSON_PLURAL_ENDING_REGEX.test(normalized)) {
		return {
			role: "sender",
			senderNumber: "plural",
			source: "tr-verb-ending",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	if (TR_SECOND_PERSON_ENDING_REGEX.test(normalized)) {
		return {
			role: "reader",
			senderNumber: null,
			source: "tr-verb-ending",
			start: tokenStart,
			end: tokenStart + tokenText.length,
			text: tokenText,
		};
	}

	return null;
}

function resolveVerdict(
	weightedSenderSingular: number,
	weightedSenderPlural: number,
	weightedReader: number,
): {
	readonly verdict: EgoVerdict;
	readonly readerShare: number | null;
	readonly senderShare: number | null;
} {
	const weightedSender = weightedSenderSingular + weightedSenderPlural;
	const weightedTotal = weightedSender + weightedReader;

	if (weightedTotal <= 0) {
		return {
			verdict: "No pronouns",
			readerShare: null,
			senderShare: null,
		};
	}

	const readerShare = weightedReader / weightedTotal;
	const senderShare = weightedSender / weightedTotal;

	if (readerShare >= YOU_LED_MIN_READER_SHARE) {
		return { verdict: "You-led", readerShare, senderShare };
	}

	if (senderShare >= SENDER_DOMINANT_MIN_SHARE) {
		const verdict: EgoVerdict =
			weightedSenderSingular > weightedSenderPlural ? "I-heavy" : "We-heavy";
		return { verdict, readerShare, senderShare };
	}

	return { verdict: "Balanced", readerShare, senderShare };
}

export function analyzeEgoRatio(
	text: string,
	languageOverride?: SupportedLanguage,
): EgoRatioResult {
	const language = languageOverride ?? detectLanguage(text);

	if (text.trim().length === 0) {
		return {
			language,
			verdict: "No pronouns",
			senderCount: 0,
			senderSingularCount: 0,
			senderPluralCount: 0,
			readerCount: 0,
			weightedSender: 0,
			weightedSenderSingular: 0,
			weightedSenderPlural: 0,
			weightedReader: 0,
			readerShare: null,
			senderShare: null,
			statDisplay: "0:0 I/We:You",
			matches: [],
		};
	}

	const sentences = splitSentences(text);
	const openingSentence =
		sentences[Math.min(OPENING_SENTENCE_COUNT, sentences.length) - 1];
	const openingEndOffset = openingSentence ? openingSentence.end : 0;

	const tokens = tokenizeWords(text);
	const matches: EgoMatch[] = [];
	let senderSingularCount = 0;
	let senderPluralCount = 0;
	let readerCount = 0;
	let weightedSenderSingular = 0;
	let weightedSenderPlural = 0;
	let weightedReader = 0;

	for (const token of tokens) {
		const hit =
			language === "tr"
				? classifyTurkishToken(token.text, token.start)
				: classifyEnglishToken(token.text, token.start, text);

		if (hit === null) {
			continue;
		}

		const inOpening = hit.start < openingEndOffset;
		const weight = inOpening ? OPENING_SENTENCE_WEIGHT : BODY_SENTENCE_WEIGHT;

		if (hit.role === "sender") {
			if (hit.senderNumber === "singular") {
				senderSingularCount += 1;
				weightedSenderSingular += weight;
			} else {
				senderPluralCount += 1;
				weightedSenderPlural += weight;
			}
		} else {
			readerCount += 1;
			weightedReader += weight;
		}

		matches.push({
			start: hit.start,
			end: hit.end,
			text: hit.text,
			metricId: EGO_METRIC_ID,
			metricLabel: EGO_METRIC_LABEL,
			reason: buildMatchReason(
				hit.role,
				hit.senderNumber,
				hit.source,
				inOpening,
			),
			role: hit.role,
			senderNumber: hit.senderNumber,
			source: hit.source,
			weight,
			inOpening,
		});
	}

	const senderCount = senderSingularCount + senderPluralCount;
	const weightedSender = weightedSenderSingular + weightedSenderPlural;
	const { verdict, readerShare, senderShare } = resolveVerdict(
		weightedSenderSingular,
		weightedSenderPlural,
		weightedReader,
	);

	return {
		language,
		verdict,
		senderCount,
		senderSingularCount,
		senderPluralCount,
		readerCount,
		weightedSender,
		weightedSenderSingular,
		weightedSenderPlural,
		weightedReader,
		readerShare,
		senderShare,
		statDisplay: `${senderCount}:${readerCount} I/We:You`,
		matches,
	};
}
