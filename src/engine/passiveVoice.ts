import {
	detectLanguage,
	normalizeCase,
	type SupportedLanguage,
	splitSentences,
	tokenizeWords,
	type WordToken,
} from "./textHelpers";
import type { DiagnosticMatch } from "./types";

export const PASSIVE_VOICE_METRIC_ID = "passive-voice";
export const PASSIVE_VOICE_METRIC_LABEL = "Passive Voice";

/**
 * Verdict thresholds applied to passive sentence share (`passiveSentenceCount / sentenceCount`):
 * - share < PASSIVE_MIXED_MIN_SHARE -> "Active"
 * - PASSIVE_MIXED_MIN_SHARE <= share < PASSIVE_HEAVY_MIN_SHARE -> "Mixed"
 * - share >= PASSIVE_HEAVY_MIN_SHARE -> "Passive-heavy"
 */
export const PASSIVE_MIXED_MIN_SHARE = 0.15;
export const PASSIVE_HEAVY_MIN_SHARE = 0.35;

/** Maximum optional intervening adverbs allowed in English `be + adverb* + participle` spans. */
export const EN_MAX_INTERVENING_ADVERBS = 2;

export type PassiveVoiceVerdict = "Active" | "Mixed" | "Passive-heavy";
export type PassiveMatchSource =
	| "en-regular-ed"
	| "en-irregular"
	| "tr-passive-suffix";

export interface PassiveMatch extends DiagnosticMatch {
	readonly source: PassiveMatchSource;
}

export interface PassiveVoiceResult {
	readonly language: SupportedLanguage;
	readonly verdict: PassiveVoiceVerdict;
	readonly count: number;
	readonly passiveSentenceCount: number;
	readonly sentenceCount: number;
	/** Share of sentences containing passive voice in [0, 1] (`0` when empty). */
	readonly passiveShare: number;
	readonly statDisplay: string;
	readonly matches: readonly PassiveMatch[];
}

/**
 * Horizontal whitespace or at most a single soft line break between words,
 * preventing English passive spans from crossing punctuation or `\n\n` breaks.
 */
const PHRASE_GAP_REGEX = /^(?:[ \t]+|[ \t]*\r?\n[ \t]*)$/u;
const APOSTROPHE_REGEX = /['’]/;
const EN_REGULAR_ED_REGEX = /^[a-z]{2,}ed$/;
const EN_AMBIGUOUS_S_CONTRACTION_REGEX = /^[a-z]+'s$/;

const EN_BE_AUXILIARIES: ReadonlySet<string> = new Set([
	"am",
	"is",
	"are",
	"was",
	"were",
	"be",
	"being",
	"been",
	"isn't",
	"aren't",
	"wasn't",
	"weren't",
	"i'm",
	"you're",
	"we're",
	"they're",
	"who're",
	"there're",
]);

/**
 * Determiners/pronouns that signal an active present-perfect direct object
 * after an ambiguous `'s` contraction (`She's written a book.`), distinguishing
 * active `has` from passive `is` (`It's written well.`).
 */
const EN_DIRECT_OBJECT_STARTERS: ReadonlySet<string> = new Set([
	"a",
	"an",
	"the",
	"my",
	"your",
	"his",
	"her",
	"its",
	"our",
	"their",
	"this",
	"that",
	"these",
	"those",
	"some",
	"any",
	"all",
]);

const EN_EXCLUDED_S_CONTRACTIONS: ReadonlySet<string> = new Set(["let's"]);

const EN_PASSIVE_ADVERBS: ReadonlySet<string> = new Set([
	"not",
	"never",
	"always",
	"often",
	"still",
	"already",
	"also",
	"just",
	"now",
	"only",
	"even",
	"ever",
	"seldom",
	"rarely",
	"well",
	"better",
	"best",
	"soon",
	"later",
	"first",
	"then",
	"here",
	"there",
	"yet",
	"too",
	"very",
	"so",
	"quite",
	"rather",
	"almost",
	"nearly",
	"most",
	"more",
	"less",
	"least",
	"further",
]);

const EN_NON_ADVERB_LY: ReadonlySet<string> = new Set([
	"ally",
	"apply",
	"belly",
	"bully",
	"chilly",
	"curly",
	"daily",
	"deadly",
	"early",
	"elderly",
	"family",
	"folly",
	"friendly",
	"ghastly",
	"hilly",
	"holy",
	"imply",
	"italy",
	"jelly",
	"jolly",
	"july",
	"likely",
	"lily",
	"lively",
	"lonely",
	"lovely",
	"lowly",
	"manly",
	"monthly",
	"multiply",
	"oily",
	"orderly",
	"rally",
	"rely",
	"reply",
	"silly",
	"smelly",
	"supply",
	"surly",
	"tally",
	"timely",
	"ugly",
	"unlikely",
	"weekly",
	"yearly",
]);

const EN_IRREGULAR_PARTICIPLES: ReadonlySet<string> = new Set([
	"awoken",
	"beaten",
	"begun",
	"bent",
	"bitten",
	"blown",
	"born",
	"borne",
	"bought",
	"bound",
	"broken",
	"brought",
	"built",
	"burnt",
	"caught",
	"chosen",
	"cut",
	"dealt",
	"done",
	"drawn",
	"driven",
	"eaten",
	"fed",
	"felt",
	"forbidden",
	"forgotten",
	"forgiven",
	"fought",
	"found",
	"frozen",
	"given",
	"gotten",
	"grown",
	"heard",
	"held",
	"hidden",
	"hit",
	"hung",
	"hurt",
	"kept",
	"known",
	"laid",
	"led",
	"lent",
	"lit",
	"lost",
	"made",
	"meant",
	"met",
	"mistaken",
	"overcome",
	"overtaken",
	"paid",
	"proven",
	"put",
	"read",
	"rebuilt",
	"repaid",
	"rewritten",
	"ridden",
	"run",
	"said",
	"seen",
	"sent",
	"set",
	"shaken",
	"shed",
	"shot",
	"shown",
	"shut",
	"sold",
	"sought",
	"spent",
	"split",
	"spoken",
	"spread",
	"stolen",
	"struck",
	"stuck",
	"sung",
	"sunk",
	"swept",
	"sworn",
	"taken",
	"taught",
	"thought",
	"thrown",
	"told",
	"torn",
	"understood",
	"undertaken",
	"undone",
	"upheld",
	"withdrawn",
	"withheld",
	"won",
	"worn",
	"wound",
	"woven",
	"written",
]);

/**
 * Common `-ed` predicate adjectives and non-verb `-ed` words that follow `be`
 * without forming passive voice (e.g., `is interested`, `is tired`, `is excited`).
 */
const EN_NON_PASSIVE_ED_WORDS: ReadonlySet<string> = new Set([
	"aged",
	"ahead",
	"amazed",
	"amused",
	"annoyed",
	"ashamed",
	"astonished",
	"balanced",
	"bed",
	"biped",
	"bleed",
	"blessed",
	"bored",
	"bread",
	"breed",
	"civilized",
	"coed",
	"complicated",
	"concerned",
	"confused",
	"creed",
	"crowded",
	"curved",
	"dead",
	"dedicated",
	"deed",
	"delighted",
	"depressed",
	"detailed",
	"determined",
	"devoted",
	"disappointed",
	"disgusted",
	"educated",
	"embarrassed",
	"excited",
	"exhausted",
	"experienced",
	"expired",
	"fascinated",
	"feed",
	"focused",
	"frightened",
	"frustrated",
	"gifted",
	"greed",
	"hatred",
	"head",
	"heed",
	"honored",
	"hundred",
	"impressed",
	"infrared",
	"inspired",
	"instead",
	"interested",
	"intrigued",
	"kindred",
	"lead",
	"limited",
	"located",
	"married",
	"mixed",
	"moped",
	"motivated",
	"naked",
	"need",
	"obsessed",
	"offended",
	"opposed",
	"outdated",
	"overwhelmed",
	"pleased",
	"polished",
	"prepared",
	"privileged",
	"puzzled",
	"qualified",
	"red",
	"reed",
	"related",
	"relaxed",
	"relieved",
	"renowned",
	"retired",
	"sacred",
	"satisfied",
	"scared",
	"seasoned",
	"seed",
	"shocked",
	"shred",
	"skilled",
	"sled",
	"sophisticated",
	"specialized",
	"speed",
	"stead",
	"steed",
	"stressed",
	"stunned",
	"suited",
	"surprised",
	"talented",
	"terrified",
	"thread",
	"thrilled",
	"tired",
	"tread",
	"troubled",
	"united",
	"unlimited",
	"unrelated",
	"unrivaled",
	"watershed",
	"weed",
	"wicked",
	"worried",
]);

/**
 * Common Turkish reflexive/intransitive/active verb stems, predicative adjectives,
 * pronouns, and lexicalized nouns ending in `-ıl/-il/-ul/-ül`, `-ın/-in/-un/-ün`,
 * or post-vowel `-n` (`-an/-en`) that are NOT passive voice even when followed
 * by tense/copula endings.
 * Note: actual passives of these stems (e.g., `kullanıl-`, `düşünül-`, `savunul-`,
 * `görül-`) produce a different captured stem and still match cleanly.
 */
const TR_EXCLUDED_PASSIVE_STEMS: ReadonlySet<string> = new Set([
	// Reflexive / middle / intransitive & active stems ending in -ıl/-il/-ul/-ül or -ın/-in/-un/-ün
	"arın",
	"avun",
	"ayrıl",
	"barın",
	"bayıl",
	"bozul",
	"büzül",
	"çırpın",
	"çözün",
	"dağıl",
	"didin",
	"dokun",
	"dövün",
	"düşün",
	"edin",
	"eğil",
	"geçin",
	"gezin",
	"giyin",
	"görün",
	"ısın",
	"kaçın",
	"kasıl",
	"katıl",
	"kıvrıl",
	"koyul",
	"kurtul",
	"övün",
	"sakın",
	"salın",
	"sarıl",
	"savun",
	"sevin",
	"sezin",
	"sığın",
	"sıkıl",
	"soyun",
	"sürün",
	"süzül",
	"takıl",
	"tutun",
	"üzül",
	"yakın",
	"yanıl",
	"yayıl",
	"yorul",
	// Active / reflexive / inchoative stems ending in -an/-en (post-vowel -n lookalikes)
	"beğen",
	"beslen",
	"canlan",
	"davran",
	"dayan",
	"dinlen",
	"diren",
	"dolan",
	"duygulan",
	"eğlen",
	"endişelen",
	"evlen",
	"faydalan",
	"güçlen",
	"gururlan",
	"güven",
	"hastalan",
	"hazırlan",
	"heyecanlan",
	"hızlan",
	"hoşlan",
	"hüzünlen",
	"ilgilen",
	"inan",
	"kaygılan",
	"kazan",
	"kıskan",
	"kullan",
	"odaklan",
	"öfkelen",
	"öğren",
	"özen",
	"saklan",
	"seslen",
	"sinirlen",
	"şekillen",
	"şüphelen",
	"taran",
	"tüken",
	"umutlan",
	"usan",
	"utan",
	"uyan",
	"uzan",
	"yararlan",
	"yaslan",
	"yaşlan",
	"yıkan",
	"zorlan",
	// Lexicalized nouns, adjectives, pronouns, adverbs, and copula negatives (`değildi`, `mümkündü`, etc.)
	"acil",
	"adil",
	"akıl",
	"alan",
	"altın",
	"basın",
	"benden",
	"bizden",
	"bugün",
	"bundan",
	"bunun",
	"buradan",
	"bütün",
	"çılgın",
	"dahil",
	"dalgın",
	"değil",
	"derin",
	"dolgun",
	"düzgün",
	"ekran",
	"erken",
	"etkin",
	"fosil",
	"gönül",
	"hemen",
	"heyecan",
	"insan",
	"kadın",
	"kalın",
	"katil",
	"kendin",
	"kesin",
	"keskin",
	"kısmen",
	"koşul",
	"memnun",
	"mobil",
	"mümkün",
	"nasıl",
	"neden",
	"nereden",
	"nesil",
	"ödül",
	"okul",
	"olgun",
	"ondan",
	"onun",
	"oradan",
	"oran",
	"oyun",
	"özgün",
	"plan",
	"profil",
	"roman",
	"seçkin",
	"senden",
	"senin",
	"serin",
	"sizden",
	"sizin",
	"sorun",
	"stabil",
	"şundan",
	"şunun",
	"tamamen",
	"tatil",
	"ürün",
	"üstün",
	"uygun",
	"uzman",
	"uzun",
	"üzgün",
	"yalan",
	"yarın",
	"yaygın",
	"yetkin",
	"yoğun",
	"yorgun",
	"zaman",
	"zaten",
	"zengin",
]);

/**
 * Linear-time Turkish passive stem + finite tense/mood matchers:
 * Group 1 captures the stem through the passive suffix:
 * - `-ıl/-ul/-ül` (`[ıuü]l`)
 * - `-il` guarded by `(?<![ae]b)il` so active ability (`yapabilirim`, `gidebilirim`,
 *   `çözebiliriz`, `olabilir`, `yapamayabilirim`) is NEVER misclassified on `il`
 * - post-`l` `-ın/-in/-un/-ün` AND post-vowel `-n` (`[aeıiuü]n`, e.g., `alın-`,
 *   `bilin-`, `söylen-`, `beklen-`, `denen-`, `okun-`)
 *
 * True passive + ability forms (`yapılabilir`, `çözülebilir`, `alınabilir`,
 * `bilinebilir`, `söylenebilir`, `okunabilir`, `denenebilir`) match cleanly because
 * the passive suffix precedes `-abil/-ebil`. Word-final 2nd-person plural imperatives
 * (`tıklayın`, `deneyin`, `bakın`, `seçin`, `kaydolun`, `inceleyin`) lack a tense/mood
 * tail and are structurally excluded.
 */
const TR_PASSIVE_PATTERNS: readonly RegExp[] = [
	// Definite past (-DI)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:a?ma|e?me|abil|ebil)?(?:dı|di|du|dü)(?:m|n|k|nız|niz|nuz|nüz|lar|ler)?$/u,
	// Evidential past (-mIş)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:a?ma|e?me|abil|ebil)?(?:mış|miş|muş|müş)(?:tır|tir|tur|tür|tı|ti|tu|tü|sa|se|ım|im|um|üm|sın|sin|sun|sün|ız|iz|uz|üz|sınız|siniz|sunuz|sünüz|lar|ler)?$/u,
	// Present continuous (-Iyor)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:(?:ıyor|iyor|uyor|üyor)|(?:a?mı|e?mi)yor|(?:abil|ebil)iyor)(?:du|dum|dun|duk|dunuz|dular|dur|sa|sam|san|sak|sanız|salar|um|sun|uz|sunuz|lar)?$/u,
	// Formal progressive (-mAktA)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:ma|me)?(?:makta|mekte)(?:dır|dir|ydı|ydi|ysa|yse|yım|yim|sın|sin|yız|yiz|sınız|siniz|lar|ler)?$/u,
	// Future (-(y)AcAk)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:(?:acak|ecek)|(?:a?ma|e?me)(?:yacak|yecek)|(?:abil|ebil)ecek)(?:tır|tir|tı|ti|sa|se|lar|ler|sın|sin|sınız|siniz)?$/u,
	// Future 1st-person softened (-(y)AcAğ-)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:(?:acağ|eceğ)|(?:a?ma|e?me)(?:yacağ|yeceğ)|(?:abil|ebil)eceğ)(?:ım|im|ız|iz)$/u,
	// Aorist positive & passive-ability (-Ir / -Abilir / -mAyAbilir)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:(?:ır|ir|ur|ür)|(?:abil|ebil|a?mayabil|e?meyebil)ir)(?:dı|di|du|dü|sa|se|ım|im|um|üm|sın|sin|sun|sün|ız|iz|uz|üz|sınız|siniz|sunuz|sünüz|lar|ler)?$/u,
	// Aorist negative (-mAz / -AmAz)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:a?ma|e?me)z(?:dı|di|sa|se|sın|sin|sınız|siniz|lar|ler)?$/u,
	// Necessitative (-mAlI)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:ma|me)?(?:malı|meli)(?:dır|dir|ydı|ydi|ysa|yse|yım|yim|sın|sin|yız|yiz|sınız|siniz|lar|ler)?$/u,
	// Conditional (-sA)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:a?ma|e?me|abil|ebil)?(?:sa|se)(?:ydı|ydi|m|n|k|nız|niz|lar|ler)?$/u,
	// 3rd-person imperative / optative (-sIn)
	/^(\p{L}{2,}(?:[ıuü]l|(?<![ae]b)il|[aeıiuü]n))(?:ma|me)?(?:sın|sin|sun|sün)(?:lar|ler)?$/u,
];

function normalizeEnglishApostrophe(word: string): string {
	return normalizeCase(word, "en").replace(/’/g, "'");
}

function isAmbiguousSContraction(normalizedWord: string): boolean {
	return (
		EN_AMBIGUOUS_S_CONTRACTION_REGEX.test(normalizedWord) &&
		!EN_EXCLUDED_S_CONTRACTIONS.has(normalizedWord)
	);
}

function isEnglishBeAuxiliary(normalizedWord: string): boolean {
	return (
		EN_BE_AUXILIARIES.has(normalizedWord) ||
		isAmbiguousSContraction(normalizedWord)
	);
}

function isEnglishAdverb(normalizedWord: string): boolean {
	if (EN_PASSIVE_ADVERBS.has(normalizedWord)) {
		return true;
	}
	return (
		normalizedWord.length >= 5 &&
		normalizedWord.endsWith("ly") &&
		!EN_NON_ADVERB_LY.has(normalizedWord) &&
		/^[a-z]+$/.test(normalizedWord)
	);
}

function classifyEnglishParticiple(
	normalizedWord: string,
): "en-irregular" | "en-regular-ed" | null {
	if (EN_IRREGULAR_PARTICIPLES.has(normalizedWord)) {
		return "en-irregular";
	}
	if (
		EN_REGULAR_ED_REGEX.test(normalizedWord) &&
		!EN_NON_PASSIVE_ED_WORDS.has(normalizedWord)
	) {
		return "en-regular-ed";
	}
	return null;
}

function hasContinuousGap(
	text: string,
	first: WordToken,
	second: WordToken,
): boolean {
	const gap = text.slice(first.end, second.start);
	return PHRASE_GAP_REGEX.test(gap);
}

function collectEnglishPassiveMatches(
	text: string,
	tokens: readonly WordToken[],
): PassiveMatch[] {
	const normalized = tokens.map((token) =>
		normalizeEnglishApostrophe(token.text),
	);
	const matches: PassiveMatch[] = [];

	let i = 0;
	while (i < tokens.length) {
		const auxWord = normalized[i];
		const auxToken = tokens[i];
		if (
			auxWord === undefined ||
			auxToken === undefined ||
			!isEnglishBeAuxiliary(auxWord)
		) {
			i += 1;
			continue;
		}

		const isAmbiguousS = isAmbiguousSContraction(auxWord);

		// Scan up to EN_MAX_INTERVENING_ADVERBS optional adverbs followed by a participle
		let cursor = i + 1;
		let adverbsSeen = 0;
		let matchedEndIndex = -1;
		let matchedSource: "en-irregular" | "en-regular-ed" | null = null;

		while (cursor < tokens.length) {
			const prevToken = tokens[cursor - 1];
			const currToken = tokens[cursor];
			const currWord = normalized[cursor];
			if (
				prevToken === undefined ||
				currToken === undefined ||
				currWord === undefined ||
				!hasContinuousGap(text, prevToken, currToken)
			) {
				break;
			}

			// Do not consume another `be` auxiliary (e.g., `It's been saved` matches `been saved`, `is being updated` matches `being updated`)
			if (EN_BE_AUXILIARIES.has(currWord)) {
				break;
			}

			const participleKind = classifyEnglishParticiple(currWord);
			if (participleKind !== null) {
				matchedEndIndex = cursor;
				matchedSource = participleKind;
				break;
			}

			if (
				adverbsSeen < EN_MAX_INTERVENING_ADVERBS &&
				isEnglishAdverb(currWord)
			) {
				adverbsSeen += 1;
				cursor += 1;
				continue;
			}

			break;
		}

		if (matchedEndIndex !== -1 && matchedSource !== null) {
			const endToken = tokens[matchedEndIndex];

			// Disambiguate `'s` contractions: skip when the participle is immediately followed
			// by a direct-object determiner/pronoun (e.g., `She's written a book.` -> active `has`).
			if (isAmbiguousS && endToken !== undefined) {
				const followingToken = tokens[matchedEndIndex + 1];
				const followingWord = normalized[matchedEndIndex + 1];
				if (
					followingToken !== undefined &&
					followingWord !== undefined &&
					hasContinuousGap(text, endToken, followingToken) &&
					EN_DIRECT_OBJECT_STARTERS.has(followingWord)
				) {
					i = matchedEndIndex + 1;
					continue;
				}
			}

			if (endToken !== undefined) {
				matches.push({
					start: auxToken.start,
					end: endToken.end,
					text: text.slice(auxToken.start, endToken.end),
					metricId: PASSIVE_VOICE_METRIC_ID,
					metricLabel: PASSIVE_VOICE_METRIC_LABEL,
					reason: "Passive voice construction obscures the actor",
					source: matchedSource,
				});
			}
			i = matchedEndIndex + 1;
			continue;
		}

		i += 1;
	}

	return matches;
}

function isTurkishPassiveVerb(normalizedWord: string): boolean {
	for (const pattern of TR_PASSIVE_PATTERNS) {
		const match = pattern.exec(normalizedWord);
		if (match !== null) {
			const stem = match[1];
			if (stem !== undefined && !TR_EXCLUDED_PASSIVE_STEMS.has(stem)) {
				return true;
			}
		}
	}
	return false;
}

function collectTurkishPassiveMatches(
	tokens: readonly WordToken[],
): PassiveMatch[] {
	const matches: PassiveMatch[] = [];

	for (const token of tokens) {
		if (APOSTROPHE_REGEX.test(token.text)) {
			continue;
		}
		const normalized = normalizeCase(token.text, "tr");
		if (isTurkishPassiveVerb(normalized)) {
			matches.push({
				start: token.start,
				end: token.end,
				text: token.text,
				metricId: PASSIVE_VOICE_METRIC_ID,
				metricLabel: PASSIVE_VOICE_METRIC_LABEL,
				reason: "Turkish passive verb suffix obscures the actor",
				source: "tr-passive-suffix",
			});
		}
	}

	return matches;
}

function countSentencesWithMatches(
	sentences: ReadonlyArray<{ readonly start: number; readonly end: number }>,
	matches: readonly PassiveMatch[],
): number {
	if (sentences.length === 0 || matches.length === 0) {
		return 0;
	}

	let sentenceIndex = 0;
	let matchIndex = 0;
	let passiveSentenceCount = 0;

	while (sentenceIndex < sentences.length && matchIndex < matches.length) {
		const sentence = sentences[sentenceIndex];
		const match = matches[matchIndex];
		if (sentence === undefined || match === undefined) {
			break;
		}

		if (match.end <= sentence.start) {
			matchIndex += 1;
		} else if (match.start >= sentence.end) {
			sentenceIndex += 1;
		} else {
			passiveSentenceCount += 1;
			sentenceIndex += 1;
		}
	}

	return passiveSentenceCount;
}

function resolveVerdict(passiveShare: number): PassiveVoiceVerdict {
	if (passiveShare >= PASSIVE_HEAVY_MIN_SHARE) {
		return "Passive-heavy";
	}
	if (passiveShare >= PASSIVE_MIXED_MIN_SHARE) {
		return "Mixed";
	}
	return "Active";
}

export function analyzePassiveVoice(
	text: string,
	languageOverride?: SupportedLanguage,
): PassiveVoiceResult {
	const language = languageOverride ?? detectLanguage(text);

	if (text.trim().length === 0) {
		return {
			language,
			verdict: "Active",
			count: 0,
			passiveSentenceCount: 0,
			sentenceCount: 0,
			passiveShare: 0,
			statDisplay: "0 passive",
			matches: [],
		};
	}

	const tokens = tokenizeWords(text);
	if (tokens.length === 0) {
		return {
			language,
			verdict: "Active",
			count: 0,
			passiveSentenceCount: 0,
			sentenceCount: 0,
			passiveShare: 0,
			statDisplay: "0 passive",
			matches: [],
		};
	}

	const matches =
		language === "tr"
			? collectTurkishPassiveMatches(tokens)
			: collectEnglishPassiveMatches(text, tokens);

	const sentences = splitSentences(text);
	const sentenceCount = sentences.length;
	const passiveSentenceCount = countSentencesWithMatches(sentences, matches);
	const passiveShare =
		sentenceCount > 0 ? passiveSentenceCount / sentenceCount : 0;
	const count = matches.length;

	return {
		language,
		verdict: resolveVerdict(passiveShare),
		count,
		passiveSentenceCount,
		sentenceCount,
		passiveShare,
		statDisplay: `${count} passive`,
		matches,
	};
}
