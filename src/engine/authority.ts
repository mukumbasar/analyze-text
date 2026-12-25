import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	tokenizeWords,
	type WordToken,
} from "./textHelpers";
import type { DiagnosticMatch } from "./types";

export const AUTHORITY_METRIC_ID = "authority";
export const AUTHORITY_METRIC_LABEL = "Authority";

/** Normalization denominator for weakener density (high-confidence weakeners per 100 words). */
export const AUTHORITY_RATE_WORD_BASE = 100;

/**
 * Verdict thresholds applied to high-confidence weakeners per 100 words:
 * - rate < AUTHORITY_MODERATE_MIN_RATE -> "Strong"
 * - AUTHORITY_MODERATE_MIN_RATE <= rate < AUTHORITY_WEAK_MIN_RATE -> "Moderate"
 * - rate >= AUTHORITY_WEAK_MIN_RATE -> "Weak"
 */
export const AUTHORITY_MODERATE_MIN_RATE = 2;
export const AUTHORITY_WEAK_MIN_RATE = 5;

export type AuthorityVerdict = "Strong" | "Moderate" | "Weak";
export type AuthorityConfidence = "high" | "low";
export type AuthorityCategory =
	| "qualifier"
	| "tentative-framing"
	| "softener"
	| "tr-negative-possibility"
	| "tr-possibility";

export interface AuthorityMatch extends DiagnosticMatch {
	readonly phrase: string;
	readonly category: AuthorityCategory;
	readonly confidence: AuthorityConfidence;
}

export interface AuthorityResult {
	readonly language: SupportedLanguage;
	readonly verdict: AuthorityVerdict;
	/** High-confidence weakener count (drives `rate`, `verdict`, and `statDisplay`). */
	readonly count: number;
	/** Low-confidence possible weakener count (does not affect `rate` or `verdict`). */
	readonly possibleCount: number;
	readonly wordCount: number;
	/** High-confidence weakeners normalized per `AUTHORITY_RATE_WORD_BASE` words. */
	readonly rate: number;
	readonly statDisplay: string;
	readonly matches: readonly AuthorityMatch[];
}

interface WeakenerEntry {
	readonly phrase: string;
	readonly category: "qualifier" | "tentative-framing" | "softener";
}

interface PhraseIndex {
	readonly maxLength: number;
	readonly byLength: ReadonlyMap<number, ReadonlyMap<string, WeakenerEntry>>;
}

const EN_WEAKENERS: readonly WeakenerEntry[] = [
	// Single-word qualifiers & hedges
	{ phrase: "maybe", category: "qualifier" },
	{ phrase: "might", category: "qualifier" },
	{ phrase: "perhaps", category: "qualifier" },
	{ phrase: "possibly", category: "qualifier" },
	{ phrase: "arguably", category: "qualifier" },
	{ phrase: "hopefully", category: "qualifier" },
	{ phrase: "somewhat", category: "qualifier" },
	{ phrase: "almost", category: "qualifier" },
	{ phrase: "fairly", category: "qualifier" },
	// Multi-word qualifiers
	{ phrase: "sort of", category: "qualifier" },
	{ phrase: "kind of", category: "qualifier" },
	{ phrase: "a bit", category: "qualifier" },
	{ phrase: "pretty much", category: "qualifier" },
	// Tentative framing
	{ phrase: "try to", category: "tentative-framing" },
	{ phrase: "trying to", category: "tentative-framing" },
	{ phrase: "i think", category: "tentative-framing" },
	{ phrase: "i guess", category: "tentative-framing" },
	{ phrase: "i feel like", category: "tentative-framing" },
	{ phrase: "seems like", category: "tentative-framing" },
	{ phrase: "seems to", category: "tentative-framing" },
	{ phrase: "appears to", category: "tentative-framing" },
	// Contextual "just" softeners (only matched when followed by a softening verb)
	{ phrase: "just wanted", category: "softener" },
	{ phrase: "just checking", category: "softener" },
	{ phrase: "just wondering", category: "softener" },
	{ phrase: "just reaching out", category: "softener" },
	{ phrase: "just thought", category: "softener" },
	{ phrase: "just asking", category: "softener" },
];

const TR_WEAKENERS: readonly WeakenerEntry[] = [
	// Single-word qualifiers & hedges (bare "olabilir" handled by -(y)Abil suffix matcher)
	{ phrase: "belki", category: "qualifier" },
	{ phrase: "biraz", category: "qualifier" },
	{ phrase: "muhtemelen", category: "qualifier" },
	{ phrase: "sanki", category: "qualifier" },
	{ phrase: "kısmen", category: "qualifier" },
	{ phrase: "nispeten", category: "qualifier" },
	{ phrase: "sayılır", category: "qualifier" },
	// Multi-word qualifiers
	{ phrase: "bir nevi", category: "qualifier" },
	// Tentative framing
	{ phrase: "sanırım", category: "tentative-framing" },
	{ phrase: "galiba", category: "tentative-framing" },
	{ phrase: "bence", category: "tentative-framing" },
	{ phrase: "tahminimce", category: "tentative-framing" },
	{ phrase: "gibi görünüyor", category: "tentative-framing" },
	{ phrase: "görünüşe göre", category: "tentative-framing" },
	// Softening openers
	{ phrase: "sadece sormak istedim", category: "softener" },
	{ phrase: "sadece hatırlatmak istedim", category: "softener" },
	{ phrase: "sadece merak ettim", category: "softener" },
];

/**
 * Matches horizontal whitespace or at most a single line break between words
 * of a multi-word phrase, preventing matches across punctuation or paragraph
 * breaks (`\n\n`). Linear-time without nested quantifiers.
 */
const PHRASE_GAP_REGEX = /^(?:[ \t]+|[ \t]*\r?\n[ \t]*)$/u;

const APOSTROPHE_REGEX = /['’]/;

/**
 * Structural Turkish `-(y)Abil` + aorist matchers (linear-time, Unicode-aware):
 * - Negative possibility: `-mAyAbilir` + optional personal suffix (`"" | im | sin | iz | siniz | ler`)
 * - Bare 3rd-person `-(y)Abilir`: stem + `[ae]bilir` (checked with following `mi/mı` particle)
 * - Inflected positive `-(y)Abilir`: stem + `[ae]bilir` + `(im | sin | iz | siniz | ler)`
 */
const TR_NEGATIVE_POSSIBILITY_REGEX =
	/^\p{L}{2,}(?:mayabil|meyebil)ir(?:im|sin|iz|siniz|ler)?$/u;
const TR_BARE_ABILIR_REGEX = /^\p{L}{2,}[ae]bilir$/u;
const TR_INFLECTED_ABILIR_REGEX =
	/^\p{L}{2,}[ae]bilir(?:im|sin|iz|siniz|ler)$/u;
const TR_SECOND_PERSON_QUESTION_REGEX = /^m[iı](?:sin|sın|siniz|sınız)$/u;
const TR_FIRST_OR_THIRD_PERSON_QUESTION_REGEX = /^m[iı](?:yim|yım|yiz|yız)?$/u;
const TR_BARE_QUESTION_PARTICLE_REGEX = /^m[iı]$/u;

function buildPhraseIndex(
	entries: readonly WeakenerEntry[],
	language: SupportedLanguage,
): PhraseIndex {
	const mutableByLength = new Map<number, Map<string, WeakenerEntry>>();
	let maxLength = 0;

	for (const entry of entries) {
		const normalized = normalizeCase(entry.phrase, language);
		const parts = normalized.split(" ");
		const length = parts.length;
		if (length > maxLength) {
			maxLength = length;
		}

		let bucket = mutableByLength.get(length);
		if (bucket === undefined) {
			bucket = new Map<string, WeakenerEntry>();
			mutableByLength.set(length, bucket);
		}
		bucket.set(normalized, {
			phrase: normalized,
			category: entry.category,
		});
	}

	return { maxLength, byLength: mutableByLength };
}

const EN_PHRASE_INDEX = buildPhraseIndex(EN_WEAKENERS, "en");
const TR_PHRASE_INDEX = buildPhraseIndex(TR_WEAKENERS, "tr");

function hasContinuousPhraseWhitespace(
	text: string,
	tokens: readonly WordToken[],
	startIndex: number,
	length: number,
): boolean {
	for (let offset = 0; offset < length - 1; offset += 1) {
		const current = tokens[startIndex + offset];
		const next = tokens[startIndex + offset + 1];
		if (current === undefined || next === undefined) {
			return false;
		}
		const gap = text.slice(current.end, next.start);
		if (!PHRASE_GAP_REGEX.test(gap)) {
			return false;
		}
	}
	return true;
}

function isRangeUnconsumed(
	consumed: readonly boolean[],
	startIndex: number,
	length: number,
): boolean {
	for (let offset = 0; offset < length; offset += 1) {
		if (consumed[startIndex + offset] === true) {
			return false;
		}
	}
	return true;
}

function markRangeConsumed(
	consumed: boolean[],
	startIndex: number,
	length: number,
): void {
	for (let offset = 0; offset < length; offset += 1) {
		consumed[startIndex + offset] = true;
	}
}

function buildStaticMatchReason(category: WeakenerEntry["category"]): string {
	switch (category) {
		case "qualifier":
			return "Qualifier softens certainty";
		case "tentative-framing":
			return "Tentative phrasing weakens conviction";
		case "softener":
			return "Softening phrase reduces authority";
	}
}

function formatWeakenerStat(count: number): string {
	return count === 1 ? "1 weakener" : `${count} weakeners`;
}

function resolveVerdict(rate: number): AuthorityVerdict {
	if (rate >= AUTHORITY_WEAK_MIN_RATE) {
		return "Weak";
	}
	if (rate >= AUTHORITY_MODERATE_MIN_RATE) {
		return "Moderate";
	}
	return "Strong";
}

function collectStaticMatches(
	text: string,
	tokens: readonly WordToken[],
	normalizedTokens: readonly string[],
	index: PhraseIndex,
	consumed: boolean[],
	matches: AuthorityMatch[],
): void {
	let tokenIndex = 0;
	while (tokenIndex < tokens.length) {
		if (consumed[tokenIndex] === true) {
			tokenIndex += 1;
			continue;
		}

		let matchedLength = 0;

		for (let length = index.maxLength; length >= 1; length -= 1) {
			if (tokenIndex + length > tokens.length) {
				continue;
			}
			if (!isRangeUnconsumed(consumed, tokenIndex, length)) {
				continue;
			}
			if (
				length > 1 &&
				!hasContinuousPhraseWhitespace(text, tokens, tokenIndex, length)
			) {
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

			const entry = bucket.get(candidate);
			if (entry !== undefined) {
				const startToken = tokens[tokenIndex];
				const endToken = tokens[tokenIndex + length - 1];
				if (startToken !== undefined && endToken !== undefined) {
					matches.push({
						start: startToken.start,
						end: endToken.end,
						text: text.slice(startToken.start, endToken.end),
						metricId: AUTHORITY_METRIC_ID,
						metricLabel: AUTHORITY_METRIC_LABEL,
						reason: buildStaticMatchReason(entry.category),
						phrase: entry.phrase,
						category: entry.category,
						confidence: "high",
					});
				}
				markRangeConsumed(consumed, tokenIndex, length);
				matchedLength = length;
				break;
			}
		}

		tokenIndex += matchedLength > 0 ? matchedLength : 1;
	}
}

function collectTurkishNegativePossibility(
	tokens: readonly WordToken[],
	normalizedTokens: readonly string[],
	consumed: boolean[],
	matches: AuthorityMatch[],
): void {
	for (let i = 0; i < tokens.length; i += 1) {
		if (consumed[i] === true) {
			continue;
		}
		const token = tokens[i];
		const normalized = normalizedTokens[i];
		if (
			token === undefined ||
			normalized === undefined ||
			APOSTROPHE_REGEX.test(token.text)
		) {
			continue;
		}

		if (TR_NEGATIVE_POSSIBILITY_REGEX.test(normalized)) {
			consumed[i] = true;
			matches.push({
				start: token.start,
				end: token.end,
				text: token.text,
				metricId: AUTHORITY_METRIC_ID,
				metricLabel: AUTHORITY_METRIC_LABEL,
				reason: "Negative possibility (-mAyAbilir) softens certainty",
				phrase: normalized,
				category: "tr-negative-possibility",
				confidence: "high",
			});
		}
	}
}

function collectTurkishPositiveAndInterrogativeAbilir(
	text: string,
	tokens: readonly WordToken[],
	normalizedTokens: readonly string[],
	consumed: boolean[],
	matches: AuthorityMatch[],
): void {
	for (let i = 0; i < tokens.length; i += 1) {
		if (consumed[i] === true) {
			continue;
		}
		const token = tokens[i];
		const normalized = normalizedTokens[i];
		if (
			token === undefined ||
			normalized === undefined ||
			APOSTROPHE_REGEX.test(token.text)
		) {
			continue;
		}

		if (TR_BARE_ABILIR_REGEX.test(normalized)) {
			const nextToken = tokens[i + 1];
			const nextNormalized = normalizedTokens[i + 1];
			const canJoinNext =
				nextToken !== undefined &&
				nextNormalized !== undefined &&
				consumed[i + 1] !== true &&
				!APOSTROPHE_REGEX.test(nextToken.text) &&
				hasContinuousPhraseWhitespace(text, tokens, i, 2);

			if (canJoinNext && TR_SECOND_PERSON_QUESTION_REGEX.test(nextNormalized)) {
				// 2nd-person interrogative (-(y)Abilir + mi/mı + -sin/-siniz) is typically a polite request, not a hedge.
				markRangeConsumed(consumed, i, 2);
				continue;
			}

			if (
				canJoinNext &&
				TR_FIRST_OR_THIRD_PERSON_QUESTION_REGEX.test(nextNormalized)
			) {
				markRangeConsumed(consumed, i, 2);
				matches.push({
					start: token.start,
					end: nextToken.end,
					text: text.slice(token.start, nextToken.end),
					metricId: AUTHORITY_METRIC_ID,
					metricLabel: AUTHORITY_METRIC_LABEL,
					reason: "Possible hedge (interrogative -(y)Abilir)",
					phrase: `${normalized} ${nextNormalized}`,
					category: "tr-possibility",
					confidence: "low",
				});
				continue;
			}

			consumed[i] = true;
			matches.push({
				start: token.start,
				end: token.end,
				text: token.text,
				metricId: AUTHORITY_METRIC_ID,
				metricLabel: AUTHORITY_METRIC_LABEL,
				reason:
					"Possible hedge (-(y)Abilir may express ability or possibility)",
				phrase: normalized,
				category: "tr-possibility",
				confidence: "low",
			});
			continue;
		}

		if (TR_INFLECTED_ABILIR_REGEX.test(normalized)) {
			const nextToken = tokens[i + 1];
			const nextNormalized = normalizedTokens[i + 1];
			const isThirdPluralQuestion =
				normalized.endsWith("ler") &&
				nextToken !== undefined &&
				nextNormalized !== undefined &&
				consumed[i + 1] !== true &&
				!APOSTROPHE_REGEX.test(nextToken.text) &&
				hasContinuousPhraseWhitespace(text, tokens, i, 2) &&
				TR_BARE_QUESTION_PARTICLE_REGEX.test(nextNormalized);

			if (isThirdPluralQuestion) {
				markRangeConsumed(consumed, i, 2);
				matches.push({
					start: token.start,
					end: nextToken.end,
					text: text.slice(token.start, nextToken.end),
					metricId: AUTHORITY_METRIC_ID,
					metricLabel: AUTHORITY_METRIC_LABEL,
					reason: "Possible hedge (interrogative -(y)Abilir)",
					phrase: `${normalized} ${nextNormalized}`,
					category: "tr-possibility",
					confidence: "low",
				});
				continue;
			}

			consumed[i] = true;
			matches.push({
				start: token.start,
				end: token.end,
				text: token.text,
				metricId: AUTHORITY_METRIC_ID,
				metricLabel: AUTHORITY_METRIC_LABEL,
				reason:
					"Possible hedge (-(y)Abilir may express ability or possibility)",
				phrase: normalized,
				category: "tr-possibility",
				confidence: "low",
			});
		}
	}
}

export function analyzeAuthority(
	text: string,
	languageOverride?: SupportedLanguage,
): AuthorityResult {
	const language = languageOverride ?? detectLanguage(text);

	if (text.trim().length === 0) {
		return {
			language,
			verdict: "Strong",
			count: 0,
			possibleCount: 0,
			wordCount: 0,
			rate: 0,
			statDisplay: formatWeakenerStat(0),
			matches: [],
		};
	}

	const tokens = tokenizeWords(text);
	const wordCount = tokens.length;

	if (wordCount === 0) {
		return {
			language,
			verdict: "Strong",
			count: 0,
			possibleCount: 0,
			wordCount: 0,
			rate: 0,
			statDisplay: formatWeakenerStat(0),
			matches: [],
		};
	}

	const normalizedTokens = tokens.map((token) =>
		normalizeCase(token.text, language),
	);
	const consumed = new Array<boolean>(tokens.length).fill(false);
	const matches: AuthorityMatch[] = [];

	if (language === "tr") {
		// Precedence:
		// 1. Negative possibility (-mAyAbilir) -> high confidence
		// 2. Static TR_WEAKENERS (longest first) -> high confidence
		// 3. 2nd-person skip / low-confidence -(y)Abilir on remaining unmatched spans
		collectTurkishNegativePossibility(
			tokens,
			normalizedTokens,
			consumed,
			matches,
		);
		collectStaticMatches(
			text,
			tokens,
			normalizedTokens,
			TR_PHRASE_INDEX,
			consumed,
			matches,
		);
		collectTurkishPositiveAndInterrogativeAbilir(
			text,
			tokens,
			normalizedTokens,
			consumed,
			matches,
		);
		matches.sort((a, b) => a.start - b.start);
	} else {
		collectStaticMatches(
			text,
			tokens,
			normalizedTokens,
			EN_PHRASE_INDEX,
			consumed,
			matches,
		);
	}

	let count = 0;
	let possibleCount = 0;
	for (const match of matches) {
		if (match.confidence === "high") {
			count += 1;
		} else {
			possibleCount += 1;
		}
	}

	const rate = (count / wordCount) * AUTHORITY_RATE_WORD_BASE;
	const verdict = resolveVerdict(rate);

	return {
		language,
		verdict,
		count,
		possibleCount,
		wordCount,
		rate,
		statDisplay: formatWeakenerStat(count),
		matches,
	};
}
