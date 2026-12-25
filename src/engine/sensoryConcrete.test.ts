import { describe, expect, it } from "vitest";
import {
	analyzeSensoryConcrete,
	CONCRETE_MIN_SHARE,
	SENSORY_CONCRETE_METRIC_ID,
	TOO_ABSTRACT_MAX_SHARE,
} from "./sensoryConcrete";

describe("analyzeSensoryConcrete", () => {
	it("returns Neutral with zero counts and no NaN for empty, whitespace, punctuation, prototype keys, and plain text without signals", () => {
		for (const input of [
			"",
			"   \n\n  ",
			"... --- !!!",
			"Send clear updates directly to your readers.",
			"constructor __proto__ toString valueOf",
		]) {
			const result = analyzeSensoryConcrete(input);
			expect(result.verdict).toBe("Neutral");
			expect(result.anchorCount).toBe(0);
			expect(result.buzzwordCount).toBe(0);
			expect(result.concreteShare).toBeNull();
			expect(result.statDisplay).toBe("0 anchors · 0 buzzwords");
			expect(result.matches).toEqual([]);
		}
	});

	it("extracts English concrete anchors as single merged spans without double-counting and respects strict unit boundaries", () => {
		const text =
			"Save $50 and 1,500.50 in 14 days with 20% lower latency (250 ms) and 5 min setup. Your admin checks three items without extra noise.";
		const result = analyzeSensoryConcrete(text);

		expect(result.language).toBe("en");
		expect(result.anchorCount).toBe(6);
		expect(result.buzzwordCount).toBe(0);
		expect(result.verdict).toBe("Concrete");
		expect(result.statDisplay).toBe("6 anchors · 0 buzzwords");
		expect(result.matches.map((m) => m.text)).toEqual([
			"$50",
			"1,500.50",
			"14 days",
			"20%",
			"250 ms",
			"5 min",
		]);

		for (let i = 0; i < result.matches.length; i += 1) {
			const match = result.matches[i];
			expect(match).toBeDefined();
			if (match) {
				expect(text.slice(match.start, match.end)).toBe(match.text);
				expect(match.metricId).toBe(SENSORY_CONCRETE_METRIC_ID);
				expect(match.kind).toBe("anchor");
				if (i > 0) {
					const prev = result.matches[i - 1];
					expect(prev && match.start >= prev.end).toBe(true);
				}
			}
		}

		// Words like "admin" and "three" must not misfire on short units ("min", "hr", "s", "m")
		const cleanUnits = analyzeSensoryConcrete(
			"The admin sent three short notes about modern systems.",
		);
		expect(cleanUnits.anchorCount).toBe(0);
		expect(cleanUnits.verdict).toBe("Neutral");
	});

	it("extracts Turkish locale anchors (prefix %, grouped TL, decimals, and case-suffixed timeframes) and requires number/quantifier pairing", () => {
		const text =
			"Ekibiniz 5 günde %20 hız kazanır, 1.500 TL tasarruf eder ve 2,5 saat yerine 30 dk'da kurulum tamamlar. Sonuçlar 2 saatte, 3 ayda ve 10 yılda ölçülür.";
		const result = analyzeSensoryConcrete(text);

		expect(result.language).toBe("tr");
		expect(result.anchorCount).toBe(8);
		expect(result.buzzwordCount).toBe(0);
		expect(result.verdict).toBe("Concrete");
		expect(result.statDisplay).toBe("8 anchors · 0 buzzwords");
		expect(result.matches.map((m) => m.text)).toEqual([
			"5 günde",
			"%20",
			"1.500 TL",
			"2,5 saat",
			"30 dk'da",
			"2 saatte",
			"3 ayda",
			"10 yılda",
		]);
		for (const match of result.matches) {
			expect(text.slice(match.start, match.end)).toBe(match.text);
			expect(match.kind).toBe("anchor");
		}

		// Bare Turkish timeframe nouns without a number or quantifier must NOT match
		const bareTimeframes = analyzeSensoryConcrete(
			"Güzel bir gün, uzun bir ay, sakin bir saat ve yeni yıl.",
		);
		expect(bareTimeframes.language).toBe("tr");
		expect(bareTimeframes.anchorCount).toBe(0);
		expect(bareTimeframes.verdict).toBe("Neutral");
	});

	it("matches English single-word, inflected, and hyphenated corporate buzzwords accurately", () => {
		const text =
			"We leverage innovative, world-class, best-in-class, and state-of-the-art solutions to seamlessly optimize end-to-end synergy across your ecosystem.";
		const result = analyzeSensoryConcrete(text);

		expect(result.language).toBe("en");
		expect(result.anchorCount).toBe(0);
		expect(result.buzzwordCount).toBe(11);
		expect(result.verdict).toBe("Too abstract");
		expect(result.statDisplay).toBe("0 anchors · 11 buzzwords");
		expect(result.matches.map((m) => m.text)).toEqual([
			"leverage",
			"innovative",
			"world-class",
			"best-in-class",
			"state-of-the-art",
			"solutions",
			"seamlessly",
			"optimize",
			"end-to-end",
			"synergy",
			"ecosystem",
		]);
		for (const match of result.matches) {
			expect(text.slice(match.start, match.end)).toBe(match.text);
			expect(match.kind).toBe("buzzword");
		}
	});

	it("matches Turkish multi-word and suffix-aware buzzwords with İ/I casing as single hits", () => {
		const text =
			"UÇTAN UCA KATMA DEĞERLİ ve DİJİTAL DÖNÜŞÜM odaklı bütünsel çözümlerimizle etkili bir şekilde rekabet avantajını ve sürdürülebilirliği artırın. Bu etkinlik bugün başlıyor.";
		const result = analyzeSensoryConcrete(text);

		expect(result.language).toBe("tr");
		expect(result.anchorCount).toBe(0);
		expect(result.verdict).toBe("Too abstract");
		expect(result.matches.map((m) => m.text)).toEqual([
			"UÇTAN UCA",
			"KATMA DEĞERLİ",
			"DİJİTAL DÖNÜŞÜM",
			"bütünsel çözümlerimizle",
			"etkili bir şekilde",
			"rekabet avantajını",
			"sürdürülebilirliği",
		]);
		// "etkinlik" (event) must not be falsely flagged as "etkin"
		expect(result.matches.some((m) => m.text === "etkinlik")).toBe(false);
		for (const match of result.matches) {
			expect(text.slice(match.start, match.end)).toBe(match.text);
			expect(match.kind).toBe("buzzword");
		}
	});

	it("applies concrete-share thresholds accurately for Concrete, Mixed, and Too abstract verdicts", () => {
		// 3 anchors, 2 buzzwords -> 0.60 === CONCRETE_MIN_SHARE -> Concrete
		const concrete = analyzeSensoryConcrete(
			"Cut $50, 20%, and 14 days without synergy or leverage.",
		);
		expect(concrete.anchorCount).toBe(3);
		expect(concrete.buzzwordCount).toBe(2);
		expect(concrete.concreteShare).toBe(CONCRETE_MIN_SHARE);
		expect(concrete.verdict).toBe("Concrete");
		expect(concrete.statDisplay).toBe("3 anchors · 2 buzzwords");

		// 1 anchor, 1 buzzword -> 0.50 -> Mixed
		const mixed = analyzeSensoryConcrete(
			"Save 30 min with an innovative setup.",
		);
		expect(mixed.anchorCount).toBe(1);
		expect(mixed.buzzwordCount).toBe(1);
		expect(mixed.concreteShare).toBe(0.5);
		expect(mixed.verdict).toBe("Mixed");
		expect(mixed.statDisplay).toBe("1 anchor · 1 buzzword");

		// 1 anchor, 2 buzzwords -> 0.333 <= TOO_ABSTRACT_MAX_SHARE (0.35) -> Too abstract
		const abstractCopy = analyzeSensoryConcrete(
			"Save 20% through holistic synergy.",
		);
		expect(abstractCopy.anchorCount).toBe(1);
		expect(abstractCopy.buzzwordCount).toBe(2);
		expect(abstractCopy.concreteShare).toBeLessThanOrEqual(
			TOO_ABSTRACT_MAX_SHARE,
		);
		expect(abstractCopy.verdict).toBe("Too abstract");
		expect(abstractCopy.statDisplay).toBe("1 anchor · 2 buzzwords");
	});
});
