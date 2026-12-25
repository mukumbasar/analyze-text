import { describe, expect, it } from "vitest";
import {
	buildToneCacheKey,
	calibrateToneVoice,
	evaluateToneAlignment,
	prepareToneMlInput,
	TONE_CACHE_KEY_PREFIX,
	TONE_ML_MAX_CHARS,
	TONE_PROFILES,
	TONE_SPAM_RISK_SCORE_CAP,
	type ToneMetricVerdicts,
} from "./toneAlignment";

describe("prepareToneMlInput & buildToneCacheKey", () => {
	it("collapses whitespace, caps at 1500 chars, and namespaces cache keys", () => {
		expect(prepareToneMlInput("   \n\t  ")).toBe("");
		const normalized = prepareToneMlInput("Hello   team.\n\nReady   for Q3.");
		expect(normalized).toBe("Hello team. Ready for Q3.");
		expect(buildToneCacheKey(normalized)).toBe(
			`${TONE_CACHE_KEY_PREFIX}Hello team. Ready for Q3.`,
		);

		const longText = "word ".repeat(500);
		expect(prepareToneMlInput(longText).length).toBeLessThanOrEqual(
			TONE_ML_MAX_CHARS,
		);
	});
});

describe("calibrateToneVoice", () => {
	it("prior-centers raw WASM scores into percentages summing to exactly 100%", () => {
		const corporateVoice = calibrateToneVoice({
			Casual: 0.14,
			Corporate: 0.35,
			Sales: 0.25,
			Technical: 0.26,
		});
		expect(corporateVoice.dominantProfile).toBe("Corporate");
		expect(corporateVoice.dominantPercent).toBeGreaterThan(50);

		const total = TONE_PROFILES.reduce(
			(sum, profile) => sum + corporateVoice.percentages[profile],
			0,
		);
		expect(total).toBe(100);
	});

	it("handles NaN and out-of-range raw scores safely", () => {
		const safe = calibrateToneVoice({
			Casual: Number.NaN,
			Corporate: Number.POSITIVE_INFINITY,
			Sales: -1,
			Technical: 2,
		});
		const total = TONE_PROFILES.reduce(
			(sum, profile) => sum + safe.percentages[profile],
			0,
		);
		expect(total).toBe(100);
		expect(Number.isFinite(safe.dominantPercent)).toBe(true);
	});

	it("incorporates bilingual voice cues so B2B SaaS Sales copy without an explicit CTA still detects Sales", () => {
		const b2bSales = calibrateToneVoice(
			{ Casual: 0.212, Corporate: 0.273, Sales: 0.251, Technical: 0.263 },
			"Automate your billing cycle to save 6 hours every week, reduce customer churn, and close deals twice as fast with a tailored proposal.",
			"en",
		);
		expect(b2bSales.dominantProfile).toBe("Sales");
	});

	it("synthesizes structural 7-metric signals so warm DTC consumer sales copy still detects Sales", () => {
		const warmConsumerVoice = calibrateToneVoice(
			{ Casual: 0.26, Corporate: 0.24, Sales: 0.23, Technical: 0.27 },
			"Tired of waking up stiff? Sleep deeper with organic cotton and start your 30-night trial today.",
			"en",
		);
		const result = evaluateToneAlignment("Sales", warmConsumerVoice, {
			egoRatio: "You-led",
			authority: "Strong",
			passiveVoice: "Active",
			sensoryConcrete: "Concrete",
			spam: "Clean",
			benefitVsSpec: "Benefit-led",
			openingHook: "Pain",
		});
		expect(result.dominantProfile).toBe("Sales");
		expect(result.verdict).toBe("Matches");
	});
});

describe("evaluateToneAlignment", () => {
	const salesMetrics: ToneMetricVerdicts = {
		egoRatio: "You-led",
		authority: "Strong",
		passiveVoice: "Active",
		sensoryConcrete: "Concrete",
		spam: "Clean",
		benefitVsSpec: "Benefit-led",
		openingHook: "Promise",
	};

	const technicalMetrics: ToneMetricVerdicts = {
		egoRatio: "No pronouns",
		authority: "Strong",
		passiveVoice: "Active",
		sensoryConcrete: "Concrete",
		spam: "Clean",
		benefitVsSpec: "Spec-heavy",
		openingHook: "Flat intro",
	};

	it("produces distinct alignment verdicts when switching Target Tone Profile synchronously on the same ML voice", () => {
		const salesVoice = calibrateToneVoice({
			Casual: 0.16,
			Corporate: 0.2,
			Sales: 0.42,
			Technical: 0.22,
		});

		const asSales = evaluateToneAlignment("Sales", salesVoice, salesMetrics);
		expect(asSales.verdict).toBe("Matches");
		expect(asSales.alignmentScore).toBeGreaterThanOrEqual(70);
		expect(asSales.driver.kind).toBe("strong-match");

		// Re-evaluating the exact same Sales draft against Technical should drop to Off-tone
		const asTechnical = evaluateToneAlignment(
			"Technical",
			salesVoice,
			salesMetrics,
		);
		expect(asTechnical.verdict).toBe("Off-tone");
		expect(asTechnical.alignmentScore).toBeLessThan(45);
	});

	it("rewards Technical specs and stays lenient on Flat intro / No pronouns for Technical target", () => {
		const techVoice = calibrateToneVoice({
			Casual: 0.15,
			Corporate: 0.21,
			Sales: 0.22,
			Technical: 0.42,
		});

		const result = evaluateToneAlignment(
			"Technical",
			techVoice,
			technicalMetrics,
		);
		expect(result.verdict).toBe("Matches");
		expect(result.alignmentScore).toBeGreaterThanOrEqual(80);
	});

	it("applies a hard Spam risk cap so spammy copy never scores Matches on Sales, Corporate, or Technical", () => {
		const salesVoice = calibrateToneVoice({
			Casual: 0.15,
			Corporate: 0.2,
			Sales: 0.45,
			Technical: 0.2,
		});

		const spammySalesMetrics: ToneMetricVerdicts = {
			...salesMetrics,
			spam: "Spam risk",
		};

		const result = evaluateToneAlignment(
			"Sales",
			salesVoice,
			spammySalesMetrics,
		);
		expect(result.spamCapApplied).toBe(true);
		expect(result.alignmentScore).toBeLessThanOrEqual(TONE_SPAM_RISK_SCORE_CAP);
		expect(result.verdict).not.toBe("Matches");
		expect(result.driver.kind).toBe("spam-guard");
	});

	it("handles neutral short Casual copy fairly without over-penalizing No claims or Flat intro", () => {
		const casualVoice = calibrateToneVoice({
			Casual: 0.32,
			Corporate: 0.2,
			Sales: 0.24,
			Technical: 0.24,
		});

		const casualMetrics: ToneMetricVerdicts = {
			egoRatio: "Balanced",
			authority: "Moderate",
			passiveVoice: "Active",
			sensoryConcrete: "Neutral",
			spam: "Clean",
			benefitVsSpec: "No claims",
			openingHook: "Flat intro",
		};

		const result = evaluateToneAlignment("Casual", casualVoice, casualMetrics);
		expect(result.verdict).toBe("Matches");
		expect(result.alignmentScore).toBeGreaterThanOrEqual(70);
	});
});
