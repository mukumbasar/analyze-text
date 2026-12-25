import { describe, expect, it } from "vitest";
import {
	analyzePassiveVoice,
	PASSIVE_HEAVY_MIN_SHARE,
	PASSIVE_MIXED_MIN_SHARE,
	PASSIVE_VOICE_METRIC_ID,
} from "./passiveVoice";

describe("analyzePassiveVoice", () => {
	it("handles empty, whitespace, punctuation, prototype keys, and active copy without NaN", () => {
		for (const input of [
			"",
			"   \n\n  ",
			"... --- !!! 123",
			"Engineers ship fast updates and monitor latency daily.",
			"constructor __proto__ toString valueOf",
		]) {
			const result = analyzePassiveVoice(input);
			expect(result.verdict).toBe("Active");
			expect(result.count).toBe(0);
			expect(result.passiveSentenceCount).toBe(0);
			expect(result.passiveShare).toBe(0);
			expect(Number.isNaN(result.passiveShare)).toBe(false);
			expect(result.statDisplay).toBe("0 passive");
			expect(result.matches).toEqual([]);
		}
	});

	it("passes all roadmap minimum regression checks (should NOT match)", () => {
		const shouldNotMatch = [
			"Ben yapabilirim.",
			"Yapabilirim.",
			"Gidebiliriz.",
			"Yapamayabilirim.",
			"Şimdi tıklayın.",
			"Ücretsiz deneyin.",
			"It is ready.",
			"The app is available.",
			"I have written.",
			"She's written a book.",
		];

		for (const sentence of shouldNotMatch) {
			const result = analyzePassiveVoice(sentence);
			expect(result.count, `Unexpected match for: "${sentence}"`).toBe(0);
			expect(result.verdict, `Unexpected verdict for: "${sentence}"`).toBe(
				"Active",
			);
			expect(result.matches).toEqual([]);
		}
	});

	it("passes all roadmap minimum regression checks (SHOULD match)", () => {
		const shouldMatch: ReadonlyArray<{
			readonly input: string;
			readonly expectedMatch: string;
		}> = [
			{ input: "Bu yapılabilir.", expectedMatch: "yapılabilir" },
			{ input: "Sipariş alındı.", expectedMatch: "alındı" },
			{ input: "Karar verildi.", expectedMatch: "verildi" },
			{ input: "Metin söylenebilir.", expectedMatch: "söylenebilir" },
			{ input: "Onay bekleniyor.", expectedMatch: "bekleniyor" },
			{
				input: "The report was written yesterday.",
				expectedMatch: "was written",
			},
			{
				input: "All changes have been saved.",
				expectedMatch: "been saved",
			},
			{ input: "It's written well.", expectedMatch: "It's written" },
			{ input: "It's been saved.", expectedMatch: "been saved" },
		];

		for (const { input, expectedMatch } of shouldMatch) {
			const result = analyzePassiveVoice(input);
			expect(result.count, `Expected match for: "${input}"`).toBe(1);
			expect(result.matches[0]?.text).toBe(expectedMatch);
			const match = result.matches[0];
			if (match) {
				expect(input.slice(match.start, match.end)).toBe(expectedMatch);
			}
		}
	});

	it("detects English regular -ed, irregular participles, contractions, and optional adverbs while disambiguating 's and active perfect", () => {
		const text =
			"The report was written yesterday. Emails are automatically sent when orders have been built. Changes were not properly reviewed, and errors aren't easily found. It's designed carefully, while she's built the prototype and she has written my guide. Let's read the docs.";
		const result = analyzePassiveVoice(text);

		expect(result.language).toBe("en");
		expect(result.matches.map((m) => m.text)).toEqual([
			"was written",
			"are automatically sent",
			"been built",
			"were not properly reviewed",
			"aren't easily found",
			"It's designed",
		]);
		expect(result.matches.map((m) => m.source)).toEqual([
			"en-irregular",
			"en-irregular",
			"en-irregular",
			"en-regular-ed",
			"en-irregular",
			"en-regular-ed",
		]);

		for (const match of result.matches) {
			expect(text.slice(match.start, match.end)).toBe(match.text);
			expect(match.metricId).toBe(PASSIVE_VOICE_METRIC_ID);
			expect(match.reason.length).toBeGreaterThan(0);
		}
	});

	it("filters English predicate adjectives, stative uses, non-verb -ed words, and spans separated by punctuation or paragraph breaks", () => {
		const text =
			"The release is ready, the door is open, and your team is available. We are excited, tired, interested, focused, and satisfied. The speed is red. It is. Updated tomorrow.\n\nThey are\n\nwritten separately.";
		const result = analyzePassiveVoice(text);

		expect(result.language).toBe("en");
		expect(result.count).toBe(0);
		expect(result.verdict).toBe("Active");
		expect(result.matches).toEqual([]);
	});

	it("guards Turkish active -(y)abil/-(y)ebil while preserving true passive + ability combinations and İ/I casing", () => {
		const activeAbility =
			"Bunu yapabilirim, hemen gidebilirim, sorunu çözebiliriz, bu olabilir ve yetişmeyebilir ama yapamayabilirim.";
		const activeResult = analyzePassiveVoice(activeAbility);
		expect(activeResult.language).toBe("tr");
		expect(activeResult.count).toBe(0);
		expect(activeResult.matches).toEqual([]);

		const passiveAbility =
			"Bu yapılabilir, hata çözülebilir, önlem alınabilir, detay bilinebilir, metin söylenebilir, belge okunabilir ve yöntem denenebilir. RAPOR GÖNDERİLMELİDİR.";
		const passiveResult = analyzePassiveVoice(passiveAbility);
		expect(passiveResult.language).toBe("tr");
		expect(passiveResult.matches.map((m) => m.text)).toEqual([
			"yapılabilir",
			"çözülebilir",
			"alınabilir",
			"bilinebilir",
			"söylenebilir",
			"okunabilir",
			"denenebilir",
			"GÖNDERİLMELİDİR",
		]);
		for (const match of passiveResult.matches) {
			expect(passiveAbility.slice(match.start, match.end)).toBe(match.text);
			expect(match.source).toBe("tr-passive-suffix");
		}
	});

	it("excludes Turkish CTAs/imperatives, reflexives, active stems, and lexicalized words while keeping true passives", () => {
		const activeTr =
			"Hemen tıklayın, ürünü deneyin, bakın, seçin, kaydolun ve inceleyin. Sevindim, hazırlandım, katıldım, ayrıldım ve ekip dinlendi. Yıl, dil, bilim, sonuç, sürün. Ekibimiz aracı kullanıyor, öğreniyor, güveniyor ve zaman kazanıyor.";
		const activeResult = analyzePassiveVoice(activeTr);

		expect(activeResult.language).toBe("tr");
		expect(activeResult.count).toBe(0);
		expect(activeResult.verdict).toBe("Active");
		expect(activeResult.matches).toEqual([]);

		// True passives derived from active stems and post-vowel -n stems still match
		const truePassiveTr =
			"Araç kullanıldı, seçenek düşünüldü, proje savunuldu, onay bekleniyor ve tasarım güncellendi.";
		const truePassiveResult = analyzePassiveVoice(truePassiveTr);
		expect(truePassiveResult.language).toBe("tr");
		expect(truePassiveResult.matches.map((m) => m.text)).toEqual([
			"kullanıldı",
			"düşünüldü",
			"savunuldu",
			"bekleniyor",
			"güncellendi",
		]);
		for (const match of truePassiveResult.matches) {
			expect(truePassiveTr.slice(match.start, match.end)).toBe(match.text);
		}
	});

	it("applies sentence-share thresholds accurately for Active, Mixed, and Passive-heavy verdicts", () => {
		// 1 passive sentence out of 7 -> 0.143 < PASSIVE_MIXED_MIN_SHARE (0.15) -> Active
		const activeDoc =
			"The draft was sent. Teams ship fast. Metrics guide decisions. Users love speed. Clarity wins deals. Owners track goals. Quality scales.";
		const active = analyzePassiveVoice(activeDoc);
		expect(active.sentenceCount).toBe(7);
		expect(active.passiveSentenceCount).toBe(1);
		expect(active.passiveShare).toBeLessThan(PASSIVE_MIXED_MIN_SHARE);
		expect(active.verdict).toBe("Active");
		expect(active.statDisplay).toBe("1 passive");

		// 1 passive sentence out of 4 -> 0.25 -> Mixed
		const mixedDoc =
			"The draft was sent. Teams ship fast. Metrics guide decisions. Users love speed.";
		const mixed = analyzePassiveVoice(mixedDoc);
		expect(mixed.sentenceCount).toBe(4);
		expect(mixed.passiveSentenceCount).toBe(1);
		expect(mixed.passiveShare).toBeGreaterThanOrEqual(PASSIVE_MIXED_MIN_SHARE);
		expect(mixed.passiveShare).toBeLessThan(PASSIVE_HEAVY_MIN_SHARE);
		expect(mixed.verdict).toBe("Mixed");

		// 2 passive sentences out of 5 -> 0.40 >= PASSIVE_HEAVY_MIN_SHARE (0.35) -> Passive-heavy
		const heavyDoc =
			"The draft was sent. The build was tested. Teams ship fast. Metrics guide decisions. Users love speed.";
		const heavy = analyzePassiveVoice(heavyDoc);
		expect(heavy.sentenceCount).toBe(5);
		expect(heavy.passiveSentenceCount).toBe(2);
		expect(heavy.passiveShare).toBeGreaterThanOrEqual(PASSIVE_HEAVY_MIN_SHARE);
		expect(heavy.verdict).toBe("Passive-heavy");
		expect(heavy.statDisplay).toBe("2 passive");
	});
});
