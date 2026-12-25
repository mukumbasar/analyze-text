import { describe, expect, it } from "vitest";
import {
	analyzeBvsSentenceDeterministic,
	BoundedLruCache,
	BVS_CACHE_KEY_PREFIX,
	BVS_MAX_SENTENCE_CHARS,
	BVS_MAX_SENTENCES,
	BVS_MIN_CONFIDENCE,
	BVS_MIN_MARGIN,
	classifyBvsSentence,
	prepareBenefitVsSpecSentences,
	scoreBenefitVsSpec,
} from "./benefitVsSpec";

describe("prepareBenefitVsSpecSentences", () => {
	it("returns empty array for empty, whitespace, and short (< 4 word) sentences", () => {
		expect(prepareBenefitVsSpecSentences("")).toEqual([]);
		expect(prepareBenefitVsSpecSentences("   \n\n  ")).toEqual([]);
		expect(
			prepareBenefitVsSpecSentences("Too short. Only three words! Hi."),
		).toEqual([]);
	});

	it("preserves decimals and en/tr abbreviations without fragmenting sentences, collapses whitespace, truncates at 250 chars, and caps at 10 sentences", () => {
		const decimalsAndAbbr =
			"Save 1.500 TL and 2.5 hours daily, e.g. via automation, i.e. zero manual work. Raporları, örn. haftalık özetler vb. tek tıkla alın.";
		const parsed = prepareBenefitVsSpecSentences(decimalsAndAbbr);
		expect(parsed).toHaveLength(2);
		expect(parsed[0]?.text).toBe(
			"Save 1.500 TL and 2.5 hours daily, e.g. via automation, i.e. zero manual work.",
		);
		expect(parsed[0]?.cacheKey).toBe(
			`${BVS_CACHE_KEY_PREFIX}${parsed[0]?.text}`,
		);
		expect(parsed[1]?.text).toBe(
			"Raporları, örn. haftalık özetler vb. tek tıkla alın.",
		);

		// Collapses whitespace & truncates at 250 chars
		const longSentence = `You   save   hours\t${"word ".repeat(80)}today.`;
		const truncated = prepareBenefitVsSpecSentences(longSentence);
		expect(truncated).toHaveLength(1);
		expect(truncated[0]?.text.length).toBeLessThanOrEqual(
			BVS_MAX_SENTENCE_CHARS,
		);
		expect(truncated[0]?.text).not.toContain("  ");
		expect(truncated[0]?.cacheKey).toBe(
			`${BVS_CACHE_KEY_PREFIX}${truncated[0]?.text}`,
		);

		// Caps at first 10 valid sentences
		const twelveValid = Array.from(
			{ length: 12 },
			(_, idx) => `Sentence number ${idx + 1} has enough words.`,
		).join(" ");
		const capped = prepareBenefitVsSpecSentences(twelveValid);
		expect(capped).toHaveLength(BVS_MAX_SENTENCES);
		expect(capped[9]?.text).toBe("Sentence number 10 has enough words.");
	});
});

describe("scoreBenefitVsSpec", () => {
	it("ignores Neutral, low-confidence (< 0.44), and ambiguous near-tie (< 0.08 margin) predictions and returns No claims when B + S = 0", () => {
		const noClaims = scoreBenefitVsSpec([
			{ label: "neutral", confidence: 0.92, margin: 0.8 },
			{ label: "benefit", confidence: BVS_MIN_CONFIDENCE - 0.01, margin: 0.1 },
			{ label: "spec", confidence: 0.48, margin: BVS_MIN_MARGIN - 0.01 },
		]);
		expect(noClaims.verdict).toBe("No claims");
		expect(noClaims.benefitCount).toBe(0);
		expect(noClaims.specCount).toBe(0);
		expect(noClaims.benefitPercent).toBeNull();
		expect(noClaims.statDisplay).toBe("—");
	});

	it("derives Benefit-led (>= 60%), Balanced (40–59%), and Spec-heavy (< 40%) from rounded benefitPercent", () => {
		// 3/5 = 60% -> Benefit-led
		const benefitLed = scoreBenefitVsSpec([
			{ label: "benefit", confidence: 0.8 },
			{ label: "benefit", confidence: 0.7 },
			{ label: "benefit", confidence: 0.6 },
			{ label: "spec", confidence: 0.75 },
			{ label: "spec", confidence: 0.65 },
			{ label: "neutral", confidence: 0.95 },
		]);
		expect(benefitLed.benefitPercent).toBe(60);
		expect(benefitLed.verdict).toBe("Benefit-led");
		expect(benefitLed.statDisplay).toBe("60% benefit");

		// 2/5 = 40% -> Balanced
		const balancedLower = scoreBenefitVsSpec([
			{ label: "benefit", confidence: 0.8 },
			{ label: "benefit", confidence: 0.5 },
			{ label: "spec", confidence: 0.75 },
			{ label: "spec", confidence: 0.65 },
			{ label: "spec", confidence: 0.55 },
		]);
		expect(balancedLower.benefitPercent).toBe(40);
		expect(balancedLower.verdict).toBe("Balanced");
		expect(balancedLower.statDisplay).toBe("40% benefit");

		// 1/3 = 33% -> Spec-heavy
		const specHeavy = scoreBenefitVsSpec([
			{ label: "benefit", confidence: 0.8 },
			{ label: "spec", confidence: 0.75 },
			{ label: "spec", confidence: 0.65 },
		]);
		expect(specHeavy.benefitPercent).toBe(33);
		expect(specHeavy.verdict).toBe("Spec-heavy");
		expect(specHeavy.statDisplay).toBe("33% benefit");

		// Rounding boundary: 13/22 = 59.09% -> rounds to 59 -> Balanced
		const balancedUpper = scoreBenefitVsSpec([
			...Array.from({ length: 13 }, () => ({
				label: "benefit" as const,
				confidence: 0.8,
			})),
			...Array.from({ length: 9 }, () => ({
				label: "spec" as const,
				confidence: 0.8,
			})),
		]);
		expect(balancedUpper.benefitPercent).toBe(59);
		expect(balancedUpper.verdict).toBe("Balanced");
	});
});

describe("BoundedLruCache", () => {
	it("evicts least-recently-used entries when capacity is exceeded", () => {
		const cache = new BoundedLruCache<string, number>(2);
		cache.set("a", 1);
		cache.set("b", 2);
		// Touch "a" so "b" becomes least recently used
		expect(cache.get("a")).toBe(1);
		cache.set("c", 3);

		expect(cache.size).toBe(2);
		expect(cache.get("b")).toBeUndefined();
		expect(cache.get("a")).toBe(1);
		expect(cache.get("c")).toBe(3);
	});
});

describe("classifyBvsSentence (4-label WASM NLI + deterministic fusion)", () => {
	it("extracts bilingual benefit, spec, office, pain, and pure-fluff cues with Turkish casing", () => {
		const trSpec = analyzeBvsSentenceDeterministic(
			"14 inç OLED ekranı 120 Hz yenileme hızı sunar.",
			"tr",
		);
		expect(trSpec.specHits).toBeGreaterThanOrEqual(3);
		expect(trSpec.benefitHits).toBe(0);

		const trPain = analyzeBvsSentenceDeterministic(
			"Her ay sonunda ekibiniz eksik faturaların peşinde saatler kaybediyor.",
			"tr",
		);
		expect(trPain.painHits).toBeGreaterThanOrEqual(2);

		const enFluff = analyzeBvsSentenceDeterministic(
			"We deliver holistic, world-class transformation for next-gen enterprise alignment.",
			"en",
		);
		expect(enFluff.pureFluffPenalty).toBe(2);
	});

	it("separates Benefit, Spec, office notices, pain statements, buzzword fluff, and zero-keyword semantic specs", () => {
		const benefit = classifyBvsSentence(
			"Otomatik durum raporları ile ekibiniz her hafta 6 saat zaman kazanır.",
			{ benefit: 0.34, spec: 0.33, pain: 0.12, office: 0.21 },
			"tr",
		);
		expect(benefit.label).toBe("benefit");
		expect(benefit.confidence).toBeGreaterThanOrEqual(BVS_MIN_CONFIDENCE);

		const hwSpec = classifyBvsSentence(
			"14 inç OLED ekranı 120 Hz yenileme hızı sunar.",
			{ benefit: 0.36, spec: 0.31, pain: 0.12, office: 0.21 },
			"tr",
		);
		expect(hwSpec.label).toBe("spec");
		expect(hwSpec.confidence).toBeGreaterThanOrEqual(BVS_MIN_CONFIDENCE);

		const office = classifyBvsSentence(
			"Please review the attached meeting minutes and share any schedule conflicts.",
			{ benefit: 0.35, spec: 0.31, pain: 0.12, office: 0.22 },
			"en",
		);
		expect(office.label).toBe("neutral");

		const pain = classifyBvsSentence(
			"Manuel veri girişi küçük hataları büyük maliyetlere dönüştürüyor.",
			{ benefit: 0.36, spec: 0.3, pain: 0.14, office: 0.2 },
			"tr",
		);
		expect(pain.label).toBe("neutral");

		const fluff = classifyBvsSentence(
			"We deliver holistic, world-class transformation for next-gen enterprise alignment.",
			{ benefit: 0.3, spec: 0.36, pain: 0.12, office: 0.22 },
			"en",
		);
		expect(fluff.label).toBe("neutral");

		// Pure zero-keyword semantic Spec (no deterministic hits, strong NLI passes >= 0.62 / margin >= 0.20)
		const semanticSpec = classifyBvsSentence(
			"The microservice streams binary frames over gRPC using Protocol Buffers.",
			{ benefit: 0.25, spec: 0.48, pain: 0.11, office: 0.16 },
			"en",
		);
		expect(semanticSpec.label).toBe("spec");
		expect(semanticSpec.confidence).toBeGreaterThanOrEqual(BVS_MIN_CONFIDENCE);

		// Casual Turkish chatter with zero benefit cues & modest NLI drift stays Neutral
		const casualChatter = classifyBvsSentence(
			"Uzun bültenleri okumak hepimizi yoruyor, o yüzden bu notu kısa tuttum.",
			{ benefit: 0.39, spec: 0.33, pain: 0.1, office: 0.18 },
			"tr",
		);
		expect(casualChatter.label).toBe("neutral");

		// Corporate financial announcement & spam hype stay Neutral
		const corpReport = classifyBvsSentence(
			"Yıllık gelirimiz %14 artış gösterirken operasyonel giderlerimiz yönetim kurulu hedefleri doğrultusunda gerçekleşti.",
			{ benefit: 0.43, spec: 0.25, pain: 0.13, office: 0.19 },
			"tr",
		);
		expect(corpReport.label).toBe("neutral");

		const spamHype = classifyBvsSentence(
			"ACT NOW FOR 100% FREE GUARANTEED ACCESS BEFORE THIS LIMITED TIME OFFER EXPIRES!!!",
			{ benefit: 0.38, spec: 0.33, pain: 0.09, office: 0.2 },
			"en",
		);
		expect(spamHype.label).toBe("neutral");

		const casualLunch = classifyBvsSentence(
			"Dolaba soğuk kahve ve maden suyu da koyduk, öğleden sonra rahat rahat takılırız.",
			{ benefit: 0.44, spec: 0.22, pain: 0.12, office: 0.22 },
			"tr",
		);
		expect(casualLunch.label).toBe("neutral");
	});
});
