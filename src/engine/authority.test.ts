import { describe, expect, it } from "vitest";
import {
	AUTHORITY_METRIC_ID,
	AUTHORITY_MODERATE_MIN_RATE,
	AUTHORITY_RATE_WORD_BASE,
	AUTHORITY_WEAK_MIN_RATE,
	analyzeAuthority,
} from "./authority";

describe("analyzeAuthority", () => {
	it("handles empty, whitespace, punctuation, prototype keys, and clean copy safely without NaN", () => {
		for (const input of [
			"",
			"   \n\n  ",
			"... --- !!! 123",
			"Ship reliable software faster every week.",
			"constructor __proto__ toString valueOf",
		]) {
			const result = analyzeAuthority(input);
			expect(result.verdict).toBe("Strong");
			expect(result.count).toBe(0);
			expect(result.possibleCount).toBe(0);
			expect(result.rate).toBe(0);
			expect(Number.isNaN(result.rate)).toBe(false);
			expect(result.statDisplay).toBe("0 weakeners");
			expect(result.matches).toEqual([]);
		}
	});

	it("matches English single-word, multi-word, and contextual 'just' weakeners with high confidence and exact non-overlapping offsets", () => {
		const text =
			"Just reaching out because I feel like we might sort of try to ship a bit earlier. Just wanted to note I think this seems like a fairly good plan, perhaps.";
		const result = analyzeAuthority(text);

		expect(result.language).toBe("en");
		expect(result.count).toBe(11);
		expect(result.possibleCount).toBe(0);
		expect(result.statDisplay).toBe("11 weakeners");
		expect(result.verdict).toBe("Weak");
		expect(result.matches.map((m) => m.text)).toEqual([
			"Just reaching out",
			"I feel like",
			"might",
			"sort of",
			"try to",
			"a bit",
			"Just wanted",
			"I think",
			"seems like",
			"fairly",
			"perhaps",
		]);

		for (let i = 0; i < result.matches.length; i += 1) {
			const match = result.matches[i];
			expect(match).toBeDefined();
			if (match) {
				expect(text.slice(match.start, match.end)).toBe(match.text);
				expect(match.metricId).toBe(AUTHORITY_METRIC_ID);
				expect(match.confidence).toBe("high");
				expect(match.reason.length).toBeGreaterThan(0);
				if (i > 0) {
					const previous = result.matches[i - 1];
					expect(previous && match.start >= previous.end).toBe(true);
				}
			}
		}
	});

	it("matches 'just' only when followed by softening verbs and ignores standalone 'just' or partial word stems", () => {
		const cleanText =
			"Just ship the release today. We just launched a mighty platform with almostly zero downtime and just rewards.";
		const cleanResult = analyzeAuthority(cleanText);
		expect(cleanResult.count).toBe(0);
		expect(cleanResult.possibleCount).toBe(0);
		expect(cleanResult.verdict).toBe("Strong");
		expect(cleanResult.matches).toEqual([]);

		const softenersText =
			"Just checking in, just wondering about timing, just thought you should know, and just asking for feedback.";
		const softenersResult = analyzeAuthority(softenersText);
		expect(softenersResult.matches.map((m) => m.text)).toEqual([
			"Just checking",
			"just wondering",
			"just thought",
			"just asking",
		]);
		for (const match of softenersResult.matches) {
			expect(softenersText.slice(match.start, match.end)).toBe(match.text);
			expect(match.confidence).toBe("high");
		}
	});

	it("does not match multi-word phrases across punctuation or paragraph breaks", () => {
		const brokenPhrases =
			"Sort, of clear. I\n\nthink we ship fast. Just. Wanted to confirm. I feel, like moving forward.";
		const result = analyzeAuthority(brokenPhrases);
		expect(result.count).toBe(0);
		expect(result.matches).toEqual([]);

		const softBreakText = "We are trying\nto deliver kind  of fast results.";
		const softBreakResult = analyzeAuthority(softBreakText);
		expect(softBreakResult.matches.map((m) => m.text)).toEqual([
			"trying\nto",
			"kind  of",
		]);
		for (const match of softBreakResult.matches) {
			expect(softBreakText.slice(match.start, match.end)).toBe(match.text);
		}
	});

	it("detects static Turkish weakeners with diacritics, multi-word phrases, and Turkish İ/I casing as high confidence", () => {
		const trText =
			"Sadece sormak istedim, bence bu plan kısmen hazır sayılır. Görünüşe göre biraz zaman alır ama belki muhtemelen bir nevi çözüm sunar.";
		const result = analyzeAuthority(trText);

		expect(result.language).toBe("tr");
		expect(result.matches.map((m) => m.text)).toEqual([
			"Sadece sormak istedim",
			"bence",
			"kısmen",
			"sayılır",
			"Görünüşe göre",
			"biraz",
			"belki",
			"muhtemelen",
			"bir nevi",
		]);
		expect(result.count).toBe(9);
		expect(result.possibleCount).toBe(0);
		expect(result.verdict).toBe("Weak");

		for (const match of result.matches) {
			expect(trText.slice(match.start, match.end)).toBe(match.text);
			expect(match.confidence).toBe("high");
		}

		const upperTr =
			"SADECE HATIRLATMAK İSTEDİM, SANIRIM GALİBA GİBİ GÖRÜNÜYOR VE SADECE MERAK ETTİM.";
		const upperResult = analyzeAuthority(upperTr);
		expect(upperResult.language).toBe("tr");
		expect(upperResult.count).toBe(5);
		expect(upperResult.matches.map((m) => m.text)).toEqual([
			"SADECE HATIRLATMAK İSTEDİM",
			"SANIRIM",
			"GALİBA",
			"GİBİ GÖRÜNÜYOR",
			"SADECE MERAK ETTİM",
		]);
		for (const match of upperResult.matches) {
			expect(upperTr.slice(match.start, match.end)).toBe(match.text);
		}

		const asciiTr = analyzeAuthority("Sadece sormak istedim.");
		expect(asciiTr.language).toBe("tr");
		expect(asciiTr.count).toBe(1);
		expect(asciiTr.statDisplay).toBe("1 weakener");
	});

	it("classifies Turkish -(y)Abil + aorist forms structurally: skips 2nd-person requests, scores -mAyAbilir as high, and positive/1st/3rd interrogatives as low", () => {
		// 2nd-person interrogative polite requests -> SKIP (neither high nor low)
		const politeRequests =
			"Dosyayı gönderebilir misiniz? Yarın bakabilir misin? Bunu onaylayabilir mısınız?";
		const politeResult = analyzeAuthority(politeRequests);
		expect(politeResult.language).toBe("tr");
		expect(politeResult.count).toBe(0);
		expect(politeResult.possibleCount).toBe(0);
		expect(politeResult.rate).toBe(0);
		expect(politeResult.verdict).toBe("Strong");
		expect(politeResult.matches).toEqual([]);

		// Negative possibility (-mAyAbilir + any personal suffix) -> HIGH confidence
		const negText =
			"Bu plan çalışmayabilir. Yetişmeyebiliriz. Onlar katılmayabilirler. OLMAYABİLİR.";
		const negResult = analyzeAuthority(negText);
		expect(negResult.language).toBe("tr");
		expect(negResult.count).toBe(4);
		expect(negResult.possibleCount).toBe(0);
		expect(negResult.verdict).toBe("Weak");
		expect(negResult.matches.map((m) => m.text)).toEqual([
			"çalışmayabilir",
			"Yetişmeyebiliriz",
			"katılmayabilirler",
			"OLMAYABİLİR",
		]);
		for (const match of negResult.matches) {
			expect(negText.slice(match.start, match.end)).toBe(match.text);
			expect(match.confidence).toBe("high");
		}

		// Positive -(y)Abilir (including bare "olabilir") + 1st/3rd interrogatives -> LOW confidence only (no score penalty)
		const lowText =
			"Bu yöntem yararlı olabilir. Ekip raporu hazırlayabilir. Yarın başlayabilir miyiz? Deneyebilir miyim? Gecikebilir mi? Katılabilirler mi? Siz görebilirsiniz.";
		const lowResult = analyzeAuthority(lowText);
		expect(lowResult.language).toBe("tr");
		expect(lowResult.count).toBe(0);
		expect(lowResult.possibleCount).toBe(7);
		expect(lowResult.rate).toBe(0);
		expect(lowResult.verdict).toBe("Strong");
		expect(lowResult.statDisplay).toBe("0 weakeners");
		expect(lowResult.matches.map((m) => m.text)).toEqual([
			"olabilir",
			"hazırlayabilir",
			"başlayabilir miyiz",
			"Deneyebilir miyim",
			"Gecikebilir mi",
			"Katılabilirler mi",
			"görebilirsiniz",
		]);
		for (const match of lowResult.matches) {
			expect(lowText.slice(match.start, match.end)).toBe(match.text);
			expect(match.confidence).toBe("low");
		}

		// Plain "bilir" (verb bilmek) must NOT match -(y)Abilir
		const bilmekResult = analyzeAuthority(
			"Ekip kuralları iyi bilir ve siz de bilirsiniz.",
		);
		expect(bilmekResult.language).toBe("tr");
		expect(bilmekResult.count).toBe(0);
		expect(bilmekResult.possibleCount).toBe(0);
		expect(bilmekResult.matches).toEqual([]);
	});

	it("enforces Turkish precedence and returns matches sorted in non-overlapping document order", () => {
		const mixedText =
			"Bu plan olabilir ama bence yetişmeyebilir ve dosyayı inceleyebilir misiniz? Yarın başlayabilir miyiz?";
		const result = analyzeAuthority(mixedText);

		expect(result.language).toBe("tr");
		expect(result.count).toBe(2);
		expect(result.possibleCount).toBe(2);
		expect(result.statDisplay).toBe("2 weakeners");
		expect(
			result.matches.map((m) => ({
				text: m.text,
				confidence: m.confidence,
			})),
		).toEqual([
			{ text: "olabilir", confidence: "low" },
			{ text: "bence", confidence: "high" },
			{ text: "yetişmeyebilir", confidence: "high" },
			{ text: "başlayabilir miyiz", confidence: "low" },
		]);

		for (let i = 0; i < result.matches.length; i += 1) {
			const match = result.matches[i];
			expect(match).toBeDefined();
			if (match) {
				expect(mixedText.slice(match.start, match.end)).toBe(match.text);
				if (i > 0) {
					const previous = result.matches[i - 1];
					expect(previous && match.start >= previous.end).toBe(true);
				}
			}
		}
	});

	it("applies normalized per-100-word thresholds using high-confidence counts only", () => {
		const filler = (count: number) => Array(count).fill("clear").join(" ");

		// 1 weakener in 51 words -> rate = 1.96 < AUTHORITY_MODERATE_MIN_RATE (2) -> Strong
		const strong = analyzeAuthority(`Maybe ${filler(50)}.`);
		expect(strong.wordCount).toBe(51);
		expect(strong.count).toBe(1);
		expect(strong.rate).toBeCloseTo((1 / 51) * AUTHORITY_RATE_WORD_BASE, 6);
		expect(strong.rate).toBeLessThan(AUTHORITY_MODERATE_MIN_RATE);
		expect(strong.verdict).toBe("Strong");
		expect(strong.statDisplay).toBe("1 weakener");

		// 1 weakener in 50 words -> rate = 2.0 === AUTHORITY_MODERATE_MIN_RATE -> Moderate
		const moderateLower = analyzeAuthority(`Maybe ${filler(49)}.`);
		expect(moderateLower.wordCount).toBe(50);
		expect(moderateLower.rate).toBe(AUTHORITY_MODERATE_MIN_RATE);
		expect(moderateLower.verdict).toBe("Moderate");
		expect(moderateLower.statDisplay).toBe("1 weakener");

		// 1 weakener in 21 words -> rate = 4.76 < AUTHORITY_WEAK_MIN_RATE (5) -> Moderate
		const moderateUpper = analyzeAuthority(`Perhaps ${filler(20)}.`);
		expect(moderateUpper.wordCount).toBe(21);
		expect(moderateUpper.rate).toBeLessThan(AUTHORITY_WEAK_MIN_RATE);
		expect(moderateUpper.verdict).toBe("Moderate");

		// 1 weakener in 20 words -> rate = 5.0 === AUTHORITY_WEAK_MIN_RATE -> Weak
		const weakBoundary = analyzeAuthority(`Possibly ${filler(19)}.`);
		expect(weakBoundary.wordCount).toBe(20);
		expect(weakBoundary.rate).toBe(AUTHORITY_WEAK_MIN_RATE);
		expect(weakBoundary.verdict).toBe("Weak");
		expect(weakBoundary.statDisplay).toBe("1 weakener");
	});
});
