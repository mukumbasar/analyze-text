import { describe, expect, it } from "vitest";
import { DEFAULT_READING_WPM, estimateReadingTime } from "./readingTime";

function repeatWord(word: string, count: number): string {
	return Array.from({ length: count }, () => word).join(" ");
}

describe("estimateReadingTime", () => {
	it("returns 0 minutes for empty, whitespace, or punctuation-only input", () => {
		expect(estimateReadingTime("")).toEqual({
			wordCount: 0,
			minutes: 0,
			display: "0 min",
		});
		expect(estimateReadingTime("   \n\n\t  ")).toEqual({
			wordCount: 0,
			minutes: 0,
			display: "0 min",
		});
		expect(estimateReadingTime("... !!! ---")).toEqual({
			wordCount: 0,
			minutes: 0,
			display: "0 min",
		});
	});

	it("returns < 1 min for short English and Turkish snippets below 1 minute", () => {
		expect(estimateReadingTime("Write clearer copy today.")).toEqual({
			wordCount: 4,
			minutes: 1,
			display: "< 1 min",
		});

		expect(
			estimateReadingTime("İstanbul'da yeni ürün tanıtımı çok hızlı başladı."),
		).toEqual({
			wordCount: 7,
			minutes: 1,
			display: "< 1 min",
		});

		expect(
			estimateReadingTime(repeatWord("word", DEFAULT_READING_WPM - 1)),
		).toEqual({
			wordCount: DEFAULT_READING_WPM - 1,
			minutes: 1,
			display: "< 1 min",
		});
	});

	it("scales reading time accurately at and above the WPM threshold", () => {
		expect(
			estimateReadingTime(repeatWord("copy", DEFAULT_READING_WPM)),
		).toEqual({
			wordCount: DEFAULT_READING_WPM,
			minutes: 1,
			display: "1 min",
		});

		expect(
			estimateReadingTime(repeatWord("metin", DEFAULT_READING_WPM * 2)),
		).toEqual({
			wordCount: DEFAULT_READING_WPM * 2,
			minutes: 2,
			display: "2 min",
		});

		// Falls back safely if an invalid WPM is passed (no NaN / Infinity)
		expect(estimateReadingTime(repeatWord("word", 400), 0)).toEqual({
			wordCount: 400,
			minutes: 2,
			display: "2 min",
		});
	});
});
