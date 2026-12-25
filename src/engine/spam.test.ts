import { describe, expect, it } from "vitest";
import {
	analyzeSpamDeterministic,
	classifySpamSemanticVerdict,
	combineSpamSignals,
	prepareSpamMlInput,
	SPAM_METRIC_ID,
	SPAM_ML_MAX_CHARS,
	SPAM_SEMANTIC_CAUTION_MIN_SCORE,
	SPAM_SEMANTIC_RISK_MIN_SCORE,
} from "./spam";

describe("analyzeSpamDeterministic", () => {
	it("returns Clean with 0 triggers for empty, whitespace, prototype keys, and clean professional copy", () => {
		for (const input of [
			"",
			"   \n\n  ",
			"constructor __proto__ toString valueOf",
			"Review your Q3 API metrics and export the PDF report for your B2B team.",
			"TL bazlı faturalarınızı API üzerinden PDF olarak indirin ve SEO raporlarını inceleyin.",
		]) {
			const result = analyzeSpamDeterministic(input);
			expect(result.verdict).toBe("Clean");
			expect(result.triggerCount).toBe(0);
			expect(result.matches).toEqual([]);
		}
	});

	it("detects English spam phrases, excessive punctuation, and ALL CAPS while ignoring common acronyms", () => {
		const text =
			"ACT NOW to claim 100% free access with guaranteed results!!! Send your PDF via API to AI UX UI SEO B2B teams. MASSIVE SAVINGS inside.";
		const result = analyzeSpamDeterministic(text);

		expect(result.language).toBe("en");
		expect(result.verdict).toBe("Spam risk");
		expect(result.triggerCount).toBe(5);
		expect(result.matches.map((m) => m.text)).toEqual([
			"ACT NOW",
			"100% free",
			"guaranteed",
			"!!!",
			"MASSIVE SAVINGS",
		]);

		for (let i = 0; i < result.matches.length; i += 1) {
			const match = result.matches[i];
			expect(match).toBeDefined();
			if (match) {
				expect(text.slice(match.start, match.end)).toBe(match.text);
				expect(match.metricId).toBe(SPAM_METRIC_ID);
				if (i > 0) {
					const prev = result.matches[i - 1];
					expect(prev && match.start >= prev.end).toBe(true);
				}
			}
		}
	});

	it("detects Turkish spam phrases, Turkish İ/I casing, excessive punctuation, and ALL CAPS", () => {
		const text =
			"HEMEN TIKLA! %100 ücretsiz ve garantili planı sınırlı süre içinde kaçırma!!! ÖZEL KAMPANYA başladı.";
		const result = analyzeSpamDeterministic(text);

		expect(result.language).toBe("tr");
		expect(result.verdict).toBe("Spam risk");
		expect(result.matches.map((m) => m.text)).toEqual([
			"HEMEN TIKLA",
			"%100 ücretsiz",
			"garantili",
			"sınırlı süre",
			"kaçırma",
			"!!!",
			"ÖZEL KAMPANYA",
		]);
		for (const match of result.matches) {
			expect(text.slice(match.start, match.end)).toBe(match.text);
		}
	});

	it("enforces ALL CAPS minimum length (5+ letters) or 2+ consecutive all-caps words", () => {
		// Single short non-acronym word (< 5 letters) does not trigger
		expect(
			analyzeSpamDeterministic("Read the SALE note today.").triggerCount,
		).toBe(0);
		// Single 5+ letter ALL CAPS word triggers Caution
		const singleLong = analyzeSpamDeterministic("Read the BONUS note today.");
		expect(singleLong.triggerCount).toBe(1);
		expect(singleLong.verdict).toBe("Caution");
		expect(singleLong.matches[0]?.text).toBe("BONUS");

		// Two consecutive short ALL CAPS words trigger Caution
		const consecutive = analyzeSpamDeterministic("Read BIG SALE today.");
		expect(consecutive.triggerCount).toBe(1);
		expect(consecutive.verdict).toBe("Caution");
		expect(consecutive.matches[0]?.text).toBe("BIG SALE");
	});
});

describe("prepareSpamMlInput & combineSpamSignals", () => {
	it("caps ML input at SPAM_ML_MAX_CHARS (~1,500 chars)", () => {
		const longText = `  ${"a".repeat(SPAM_ML_MAX_CHARS + 500)}  `;
		const capped = prepareSpamMlInput(longText);
		expect(capped.length).toBe(SPAM_ML_MAX_CHARS);
	});

	it("applies semantic confidence thresholds and takes the higher-risk verdict when combining deterministic + ML signals", () => {
		expect(
			classifySpamSemanticVerdict(SPAM_SEMANTIC_CAUTION_MIN_SCORE - 0.01),
		).toBe("Clean");
		expect(classifySpamSemanticVerdict(SPAM_SEMANTIC_CAUTION_MIN_SCORE)).toBe(
			"Caution",
		);
		expect(
			classifySpamSemanticVerdict(SPAM_SEMANTIC_RISK_MIN_SCORE - 0.01),
		).toBe("Caution");
		expect(classifySpamSemanticVerdict(SPAM_SEMANTIC_RISK_MIN_SCORE)).toBe(
			"Spam risk",
		);

		const cleanDet = analyzeSpamDeterministic(
			"Send weekly updates to readers.",
		);

		// Clean deterministic + Clean ML (0.06 spam -> 94% clean confidence)
		const cleanFused = combineSpamSignals(cleanDet, 0.06);
		expect(cleanFused.verdict).toBe("Clean");
		expect(cleanFused.statDisplay).toBe("94% confidence");

		// Clean deterministic + Caution ML -> Caution wins
		const cautionMl = combineSpamSignals(cleanDet, 0.62);
		expect(cautionMl.verdict).toBe("Caution");
		expect(cautionMl.statDisplay).toBe("62% confidence");

		// Clean deterministic + Spam risk ML -> Spam risk wins
		const riskMl = combineSpamSignals(cleanDet, 0.91);
		expect(riskMl.verdict).toBe("Spam risk");
		expect(riskMl.statDisplay).toBe("91% confidence");

		// 1 deterministic trigger (Caution) + Clean ML -> Caution wins and reports triggers
		const oneTriggerDet = analyzeSpamDeterministic(
			"Save now with guaranteed quality.",
		);
		const detWinsCaution = combineSpamSignals(oneTriggerDet, 0.12);
		expect(detWinsCaution.verdict).toBe("Caution");
		expect(detWinsCaution.statDisplay).toBe("1 trigger");

		// 2+ deterministic triggers (Spam risk) + Caution ML -> Spam risk wins and reports triggers
		const twoTriggerDet = analyzeSpamDeterministic(
			"Act now! Guaranteed offer!!!",
		);
		const detWinsRisk = combineSpamSignals(twoTriggerDet, 0.55);
		expect(detWinsRisk.verdict).toBe("Spam risk");
		expect(detWinsRisk.statDisplay).toBe("3 triggers");

		// Deterministic-only fallback when semanticConfidence is null
		const pendingMl = combineSpamSignals(cleanDet, null);
		expect(pendingMl.verdict).toBe("Clean");
		expect(pendingMl.statDisplay).toBe("0 triggers");
	});
});
