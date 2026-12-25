export type SupportedLanguage = "en" | "tr";

export interface WordToken {
	readonly text: string;
	readonly start: number;
	readonly end: number;
}

export interface SentenceSpan {
	readonly text: string;
	readonly start: number;
	readonly end: number;
}

/**
 * Linear-time Unicode word tokenizer:
 * - Matches decimals/grouped numbers (e.g., 3.14, 1,000, 2025'te) as single tokens.
 * - Matches Unicode letter/number words with internal apostrophes (e.g., don't, Türkiye'de).
 * - Never splits Turkish diacritics (ı, ğ, ü, ş, ö, ç, İ, Ğ, Ü, Ş, Ö, Ç).
 */
const WORD_TOKEN_REGEX =
	/(?:[\p{N}]+(?:[.,][\p{N}]+)+(?:['’][\p{L}\p{N}]+)*)|(?:[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)/gu;

const TURKISH_EXCLUSIVE_CHARS_REGEX = /[ğĞşŞıİ]/gu;
const TURKISH_SECONDARY_CHARS_REGEX = /[çÇöÖüÜ]/gu;
/**
 * Linear-time morphological tie-breaker for short diacritic-free Turkish verb
 * forms (e.g., `yapabilirim`, `bekleniyor`, `verildi`, `silindi`).
 */
const TURKISH_VERB_MARKER_REGEX =
	/^(?:\p{L}{2,}[ae]bilir(?:im|sin|iz|siniz|ler)?|\p{L}{2,}[ıiuü]yor(?:um|sun|uz|sunuz|lar|du|sa)?|\p{L}{2,}(?:il|in|len|lan)(?:di|dı|ecek|acak|mekte|makta|meli|malı))$/u;

const TURKISH_STOPWORDS: ReadonlySet<string> = new Set([
	"ama",
	"ancak",
	"belki",
	"ben",
	"bence",
	"benim",
	"bir",
	"biraz",
	"biz",
	"bizim",
	"bizler",
	"bizlerde",
	"bizlerden",
	"bizlere",
	"bizleri",
	"bizlerin",
	"boyle",
	"böyle",
	"bu",
	"cok",
	"çok",
	"cunku",
	"çünkü",
	"da",
	"daha",
	"de",
	"degil",
	"değil",
	"fakat",
	"galiba",
	"gibi",
	"hem",
	"her",
	"icin",
	"için",
	"ile",
	"kadar",
	"kendilerimiz",
	"kendilerimizde",
	"kendilerimizden",
	"kendilerimize",
	"kendilerimizi",
	"kendilerimizin",
	"kendileriniz",
	"kendilerinizde",
	"kendilerinizden",
	"kendilerinize",
	"kendilerinizi",
	"kendilerinizin",
	"kendim",
	"kendimde",
	"kendimden",
	"kendime",
	"kendimi",
	"kendimin",
	"kendimiz",
	"kendimizde",
	"kendimizden",
	"kendimize",
	"kendimizi",
	"kendimizin",
	"kendin",
	"kendinde",
	"kendinden",
	"kendine",
	"kendini",
	"kendinin",
	"kendiniz",
	"kendinizde",
	"kendinizden",
	"kendinize",
	"kendinizi",
	"kendinizin",
	"mi",
	"mı",
	"misin",
	"mısın",
	"misiniz",
	"mısınız",
	"miyim",
	"mıyım",
	"miyiz",
	"mıyız",
	"mu",
	"muhtemelen",
	"mü",
	"nasil",
	"nasıl",
	"neden",
	"nispeten",
	"olabilir",
	"olan",
	"olarak",
	"sadece",
	"sanki",
	"sen",
	"senin",
	"simdi",
	"şimdi",
	"siz",
	"sizin",
	"sizler",
	"sizlerde",
	"sizlerden",
	"sizlere",
	"sizleri",
	"sizlerin",
	"soyle",
	"şöyle",
	"tahminimce",
	"var",
	"ve",
	"veya",
	"yok",
]);

const ENGLISH_STOPWORDS: ReadonlySet<string> = new Set([
	"about",
	"all",
	"and",
	"are",
	"but",
	"can",
	"could",
	"don't",
	"for",
	"from",
	"has",
	"have",
	"how",
	"into",
	"it's",
	"its",
	"just",
	"more",
	"not",
	"one",
	"our",
	"out",
	"that",
	"the",
	"their",
	"they",
	"this",
	"was",
	"we",
	"were",
	"what",
	"when",
	"which",
	"who",
	"will",
	"with",
	"would",
	"you",
	"you're",
	"your",
]);

const ABBREVIATIONS: ReadonlySet<string> = new Set([
	"a.s",
	"a.ş",
	"apt",
	"av",
	"bkz",
	"cad",
	"co",
	"corp",
	"dept",
	"doc",
	"doç",
	"dr",
	"e.g",
	"eg",
	"est",
	"etc",
	"fig",
	"i.e",
	"ie",
	"inc",
	"jr",
	"ltd",
	"mah",
	"mr",
	"mrs",
	"ms",
	"no",
	"orn",
	"örn",
	"prof",
	"say",
	"sf",
	"sn",
	"sok",
	"sr",
	"st",
	"sti",
	"şti",
	"sy",
	"t.c",
	"uzm",
	"vb",
	"vd",
	"vs",
	"yrd",
	"yy",
]);

const DIGIT_REGEX = /^\p{N}$/u;
const WORD_CHAR_OR_DOT_REGEX = /^[\p{L}\p{N}.]$/u;
const WHITESPACE_REGEX = /^\s$/u;
const CLOSING_DELIMITERS: ReadonlySet<string> = new Set([
	'"',
	"'",
	"”",
	"’",
	")",
	"]",
	"»",
]);

export function normalizeCase(
	text: string,
	language: SupportedLanguage,
): string {
	return language === "tr" ? text.toLocaleLowerCase("tr") : text.toLowerCase();
}

export function tokenizeWords(text: string): WordToken[] {
	if (text.length === 0) {
		return [];
	}

	const tokens: WordToken[] = [];
	const regex = new RegExp(WORD_TOKEN_REGEX.source, WORD_TOKEN_REGEX.flags);

	for (const match of text.matchAll(regex)) {
		const word = match[0];
		const start = match.index;
		if (start !== undefined && word.length > 0) {
			tokens.push({
				text: word,
				start,
				end: start + word.length,
			});
		}
	}

	return tokens;
}

export function detectLanguage(text: string): SupportedLanguage {
	if (text.trim().length === 0) {
		return "en";
	}

	const exclusiveMatches = text.match(TURKISH_EXCLUSIVE_CHARS_REGEX);
	const secondaryMatches = text.match(TURKISH_SECONDARY_CHARS_REGEX);

	let trScore =
		(exclusiveMatches?.length ?? 0) * 3 + (secondaryMatches?.length ?? 0) * 2;
	let enScore = 0;

	const tokens = tokenizeWords(text);
	for (const token of tokens) {
		const trLower = token.text.toLocaleLowerCase("tr");
		const enLower = token.text.toLowerCase();

		if (
			TURKISH_STOPWORDS.has(trLower) ||
			TURKISH_VERB_MARKER_REGEX.test(trLower)
		) {
			trScore += 2;
		}
		if (ENGLISH_STOPWORDS.has(enLower)) {
			enScore += 2;
		}
	}

	return trScore > enScore ? "tr" : "en";
}

function trimSpan(
	text: string,
	start: number,
	end: number,
): SentenceSpan | null {
	let trimmedStart = start;
	let trimmedEnd = end;

	while (
		trimmedStart < trimmedEnd &&
		WHITESPACE_REGEX.test(text[trimmedStart] ?? "")
	) {
		trimmedStart += 1;
	}

	while (
		trimmedEnd > trimmedStart &&
		WHITESPACE_REGEX.test(text[trimmedEnd - 1] ?? "")
	) {
		trimmedEnd -= 1;
	}

	if (trimmedStart >= trimmedEnd) {
		return null;
	}

	return {
		text: text.slice(trimmedStart, trimmedEnd),
		start: trimmedStart,
		end: trimmedEnd,
	};
}

function isAbbreviationBeforeDot(
	text: string,
	paraStart: number,
	dotIndex: number,
): boolean {
	let cursor = dotIndex - 1;
	while (
		cursor >= paraStart &&
		WORD_CHAR_OR_DOT_REGEX.test(text[cursor] ?? "")
	) {
		cursor -= 1;
	}

	const candidate = text.slice(cursor + 1, dotIndex).replace(/^\.+/, "");
	if (candidate.length === 0) {
		return false;
	}

	const lowerTr = candidate.toLocaleLowerCase("tr");
	const lowerEn = candidate.toLowerCase();

	return ABBREVIATIONS.has(lowerTr) || ABBREVIATIONS.has(lowerEn);
}

function findParagraphRanges(
	text: string,
): Array<{ readonly start: number; readonly end: number }> {
	const ranges: Array<{ readonly start: number; readonly end: number }> = [];
	const breakRegex = /\r?\n[ \t]*\r?\n+/g;
	let cursor = 0;

	for (const match of text.matchAll(breakRegex)) {
		const matchIndex = match.index;
		if (matchIndex !== undefined) {
			if (matchIndex > cursor) {
				ranges.push({ start: cursor, end: matchIndex });
			}
			cursor = matchIndex + match[0].length;
		}
	}

	if (cursor < text.length) {
		ranges.push({ start: cursor, end: text.length });
	}

	return ranges;
}

export function splitSentences(text: string): SentenceSpan[] {
	if (text.trim().length === 0) {
		return [];
	}

	const sentences: SentenceSpan[] = [];
	const paragraphs = findParagraphRanges(text);

	for (const para of paragraphs) {
		let sentenceStart = para.start;
		let index = para.start;

		while (index < para.end) {
			const char = text[index] ?? "";

			if (char === "." || char === "!" || char === "?") {
				let endPunct = index;
				while (
					endPunct + 1 < para.end &&
					(text[endPunct + 1] === "." ||
						text[endPunct + 1] === "!" ||
						text[endPunct + 1] === "?")
				) {
					endPunct += 1;
				}

				const isSingleDot = char === "." && endPunct === index;
				const prevChar = index > para.start ? (text[index - 1] ?? "") : "";
				const nextChar =
					endPunct + 1 < para.end ? (text[endPunct + 1] ?? "") : "";

				if (isSingleDot) {
					// Decimal number (e.g., 3.14 or 4.2)
					if (DIGIT_REGEX.test(prevChar) && DIGIT_REGEX.test(nextChar)) {
						index = endPunct + 1;
						continue;
					}

					// Internal dot without following whitespace or closing delimiter (e.g., example.com, U.S.A.)
					if (
						endPunct + 1 < para.end &&
						!WHITESPACE_REGEX.test(nextChar) &&
						!CLOSING_DELIMITERS.has(nextChar)
					) {
						index = endPunct + 1;
						continue;
					}

					// Known en/tr abbreviation (e.g., Mr., Dr., Av., vb., bkz.)
					if (
						endPunct + 1 < para.end &&
						isAbbreviationBeforeDot(text, para.start, index)
					) {
						index = endPunct + 1;
						continue;
					}
				}

				let boundaryEnd = endPunct + 1;
				while (
					boundaryEnd < para.end &&
					CLOSING_DELIMITERS.has(text[boundaryEnd] ?? "")
				) {
					boundaryEnd += 1;
				}

				// If closing delimiters are immediately followed by a non-whitespace character, do not split
				if (
					boundaryEnd < para.end &&
					!WHITESPACE_REGEX.test(text[boundaryEnd] ?? "")
				) {
					index = boundaryEnd;
					continue;
				}

				const span = trimSpan(text, sentenceStart, boundaryEnd);
				if (span !== null) {
					sentences.push(span);
				}

				sentenceStart = boundaryEnd;
				index = boundaryEnd;
				continue;
			}

			index += 1;
		}

		const trailing = trimSpan(text, sentenceStart, para.end);
		if (trailing !== null) {
			sentences.push(trailing);
		}
	}

	return sentences;
}
