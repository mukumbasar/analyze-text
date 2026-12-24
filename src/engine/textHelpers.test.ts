import { describe, expect, it } from "vitest";
import {
	detectLanguage,
	normalizeCase,
	splitSentences,
	tokenizeWords,
} from "./textHelpers";

describe("tokenizeWords", () => {
	it("tokenizes English and Turkish words without splitting Turkish diacritics", () => {
		const text = "İstanbul'da çağdaş ürün geliştirme, don't stop at 3.5x!";
		const tokens = tokenizeWords(text);

		expect(tokens.map((t) => t.text)).toEqual([
			"İstanbul'da",
			"çağdaş",
			"ürün",
			"geliştirme",
			"don't",
			"stop",
			"at",
			"3.5",
			"x",
		]);

		for (const token of tokens) {
			expect(text.slice(token.start, token.end)).toBe(token.text);
		}
	});

	it("returns an empty array for empty, whitespace, and punctuation-only strings", () => {
		expect(tokenizeWords("")).toEqual([]);
		expect(tokenizeWords("   \n\t  ")).toEqual([]);
		expect(tokenizeWords("... --- !!! ???")).toEqual([]);
	});

	it("handles Turkish İ/I casing via normalizeCase", () => {
		expect(normalizeCase("İSTANBUL IŞIK", "tr")).toBe("istanbul ışık");
		expect(normalizeCase("IDEA INPUT", "en")).toBe("idea input");
	});
});

describe("detectLanguage", () => {
	it("detects English copy including loanwords with occasional diacritics", () => {
		expect(
			detectLanguage(
				"We help your team ship faster and save hours every week.",
			),
		).toBe("en");
		expect(
			detectLanguage("The café façade is ready for you and your clients."),
		).toBe("en");
	});

	it("detects Turkish copy with diacritics and via stopword tie-breaker without diacritics", () => {
		expect(detectLanguage("Bu ürün ekibiniz için çok hızlı ve güvenli.")).toBe(
			"tr",
		);
		expect(detectLanguage("Bu urun ekibiniz icin cok hizli ve guvenli.")).toBe(
			"tr",
		);
		expect(detectLanguage("İstanbul'da yeni dönem başladı.")).toBe("tr");
	});

	it("defaults to en for empty, whitespace, or numeric input", () => {
		expect(detectLanguage("")).toBe("en");
		expect(detectLanguage("   ")).toBe("en");
		expect(detectLanguage("123 456 789")).toBe("en");
	});
});

describe("splitSentences", () => {
	it("treats double newlines as paragraph sentence boundaries", () => {
		const text = "Launch faster today\n\nSave 4 hours every week. Try it now!";
		const spans = splitSentences(text);

		expect(spans.map((s) => s.text)).toEqual([
			"Launch faster today",
			"Save 4 hours every week.",
			"Try it now!",
		]);

		for (const span of spans) {
			expect(text.slice(span.start, span.end)).toBe(span.text);
		}
	});

	it("respects English and Turkish abbreviations and decimals", () => {
		const enText =
			"Dr. Smith met Mr. Jones about version 2.5 at 3.14 seconds. They launched!";
		expect(splitSentences(enText).map((s) => s.text)).toEqual([
			"Dr. Smith met Mr. Jones about version 2.5 at 3.14 seconds.",
			"They launched!",
		]);

		const trText =
			"Av. Yılmaz bkz. madde 4.2 ve vb. kuralları inceledi. Süreç tamamlandı.";
		const trSpans = splitSentences(trText);
		expect(trSpans.map((s) => s.text)).toEqual([
			"Av. Yılmaz bkz. madde 4.2 ve vb. kuralları inceledi.",
			"Süreç tamamlandı.",
		]);
		for (const span of trSpans) {
			expect(trText.slice(span.start, span.end)).toBe(span.text);
		}
	});

	it("returns an empty array for empty or whitespace-only text", () => {
		expect(splitSentences("")).toEqual([]);
		expect(splitSentences("  \n\n  ")).toEqual([]);
	});
});
