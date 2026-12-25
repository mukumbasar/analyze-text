import { describe, expect, it } from "vitest";
import {
	analyzeOpeningHookDeterministic,
	createEmptyOpeningHookResult,
	OPENING_HOOK_CACHE_KEY_PREFIX,
	OPENING_HOOK_MAX_CHARS,
	prepareOpeningHook,
	scoreOpeningHook,
} from "./openingHook";

describe("prepareOpeningHook (Adaptive Opener Window)", () => {
	it("returns null for empty or whitespace-only copy", () => {
		expect(prepareOpeningHook("")).toBeNull();
		expect(prepareOpeningHook("   \n\n\t  ")).toBeNull();
	});

	it("selects 1 sentence when totalSentences is 1", () => {
		const prepared = prepareOpeningHook(
			"Cut your onboarding time in half with automated playbooks.",
		);
		expect(prepared).not.toBeNull();
		expect(prepared?.openerSentenceCount).toBe(1);
		expect(prepared?.totalSentences).toBe(1);
		expect(prepared?.cacheKey).toBe(
			`${OPENING_HOOK_CACHE_KEY_PREFIX}Cut your onboarding time in half with automated playbooks.`,
		);
	});

	it("selects 2 sentences for normal drafts (>= 15 words in first 2 sentences)", () => {
		const copy = [
			"Every Friday afternoon, your finance team wastes four hours chasing missing receipts.",
			"One delayed approval stalls the entire monthly close across departments.",
			"Here is how our platform solves it automatically.",
			"Sign up today to try it.",
		].join(" ");

		const prepared = prepareOpeningHook(copy);
		expect(prepared?.openerSentenceCount).toBe(2);
		expect(prepared?.totalSentences).toBe(4);
		expect(prepared?.text).toContain("chasing missing receipts.");
		expect(prepared?.text).toContain("monthly close across departments.");
		expect(prepared?.text).not.toContain("Here is how");
	});

	it("expands to 3 sentences when first 2 sentences total fewer than 15 words", () => {
		const copy = [
			"Stop waiting.",
			"Invoices pile up fast.",
			"Every delayed approval stalls your entire monthly close and hurts cash flow.",
			"Automate approvals in two minutes.",
		].join(" ");

		const prepared = prepareOpeningHook(copy);
		expect(prepared?.openerSentenceCount).toBe(3);
		expect(prepared?.totalSentences).toBe(4);
		expect(prepared?.text).toContain("hurts cash flow.");
		expect(prepared?.text).not.toContain("Automate approvals");
	});

	it("keeps 2 sentences when short draft only has 2 sentences total", () => {
		const prepared = prepareOpeningHook("Hi team. Quick update.");
		expect(prepared?.openerSentenceCount).toBe(2);
		expect(prepared?.totalSentences).toBe(2);
	});

	it("respects Turkish/English decimals and abbreviations, collapses whitespace, and caps length", () => {
		const copy =
			"Fatura tutarı   1.500 TL civarında (örn. KDV dahil) olabilir.\n\nİkinci cümlede detayları paylaşıyoruz.";
		const prepared = prepareOpeningHook(copy);
		expect(prepared?.totalSentences).toBe(2);
		expect(prepared?.openerSentenceCount).toBe(2);
		expect(prepared?.text).not.toContain("  ");
		expect(prepared?.text).not.toContain("\n");

		const longOpener = `${"word ".repeat(140)}end.`;
		const capped = prepareOpeningHook(longOpener);
		expect(capped?.text.length).toBeLessThanOrEqual(OPENING_HOOK_MAX_CHARS);
	});
});

describe("analyzeOpeningHookDeterministic", () => {
	it("extracts English and Turkish cues with Turkish diacritic & İ/I casing support", () => {
		const trFlat = analyzeOpeningHookDeterministic(
			"İYİ GÜNLER, Ekim ayı bültenimize hoş geldiniz. Toplantı notlarını ekte paylaşıyorum.",
			"tr",
		);
		expect(trFlat.flatHits).toBeGreaterThanOrEqual(4);
		expect(trFlat.painHits).toBe(0);

		const trPain = analyzeOpeningHookDeterministic(
			"İadeler artıyor ve geciken teslimatlar yüzünden müşteriler kaybediliyor.",
			"tr",
		);
		expect(trPain.painHits).toBeGreaterThanOrEqual(2);

		const trPromise = analyzeOpeningHookDeterministic(
			"Tek tıkla kurulum süresini yarıya indirip ekibinizin işini hızlandırın.",
			"tr",
		);
		expect(trPromise.promiseHits).toBeGreaterThanOrEqual(3);

		const trHardwareSpec = analyzeOpeningHookDeterministic(
			"Yeni seri 1,24 kg ağırlığında CNC işlenmiş alüminyum gövdeye sahiptir. 14 inç OLED ekranı 120 Hz yenileme hızı sunar.",
			"tr",
		);
		expect(trHardwareSpec.flatHits).toBeGreaterThanOrEqual(4);
	});

	it("treats negated pain phrases as Promise rather than Pain", () => {
		const signals = analyzeOpeningHookDeterministic(
			"Imagine shipping every feature with zero manual QA bottlenecks.",
			"en",
		);
		expect(signals.negatedPainHits).toBe(1);
		expect(signals.painHits).toBe(0);
		expect(signals.promiseHits).toBeGreaterThanOrEqual(2);
	});
});

describe("scoreOpeningHook", () => {
	it("classifies Pain, Promise, and Flat intro openings across English and Turkish", () => {
		const painPrepared = prepareOpeningHook(
			"Every Friday afternoon, your finance team wastes four hours chasing missing receipts. One delayed approval stalls the entire monthly close. Third sentence here.",
		);
		if (painPrepared === null) {
			throw new Error("Expected painPrepared");
		}
		const pain = scoreOpeningHook(
			painPrepared,
			{ pain: 0.25, promise: 0.35, flat: 0.25 },
			"en",
		);
		expect(pain.verdict).toBe("Pain");
		expect(pain.statDisplay).toMatch(/^\d+% · first 2 of 3 sentences$/);

		const promisePrepared = prepareOpeningHook(
			"Haftada 6 saat kazandıran otomatik raporlama ile ekibiniz asıl işine odaklansın. Tek tıkla tüm projelerde netlik sağlayın.",
		);
		if (promisePrepared === null) {
			throw new Error("Expected promisePrepared");
		}
		const promise = scoreOpeningHook(
			promisePrepared,
			{ pain: 0.06, promise: 0.72, flat: 0.22 },
			"tr",
		);
		expect(promise.verdict).toBe("Promise");
		expect(promise.statDisplay).toMatch(/^\d+% · first 2 of 2 sentences$/);

		const flatPrepared = prepareOpeningHook(
			"Merhaba, umarım haftanız güzel geçiyordur. Ürün ekibimizden kısa bir bilgilendirme paylaşmak için yazıyorum.",
		);
		if (flatPrepared === null) {
			throw new Error("Expected flatPrepared");
		}
		const flat = scoreOpeningHook(
			flatPrepared,
			{ pain: 0.06, promise: 0.58, flat: 0.36 },
			"tr",
		);
		expect(flat.verdict).toBe("Flat intro");
		expect(flat.statDisplay).toMatch(/^\d+% · first 2 of 2 sentences$/);
	});

	it("classifies pure semantic-only hooks via prior-centered NLI even with zero deterministic cues", () => {
		const semanticPain = prepareOpeningHook(
			"A single outage during peak traffic can wipe out months of hard-earned customer trust.",
		);
		if (semanticPain === null) {
			throw new Error("Expected semanticPain");
		}
		const result = scoreOpeningHook(
			semanticPain,
			{ pain: 0.36, promise: 0.39, flat: 0.23 },
			"en",
		);
		expect(result.verdict).toBe("Pain");
		expect(result.statDisplay).toMatch(/^\d+% · first 1 of 1 sentence$/);
	});

	it("falls back to Flat intro when a Hook win is below confidence or margin thresholds", () => {
		const neutralPrepared = prepareOpeningHook(
			"The regional office schedule was revised on Tuesday afternoon.",
		);
		if (neutralPrepared === null) {
			throw new Error("Expected neutralPrepared");
		}
		// Slightly nudges Promise above Flat, but margin is too narrow (< 0.08) -> Flat intro fallback
		const fallback = scoreOpeningHook(
			neutralPrepared,
			{ pain: 0.1, promise: 0.55, flat: 0.32 },
			"en",
		);
		expect(fallback.verdict).toBe("Flat intro");
	});

	it("handles NaN/non-finite NLI scores and empty results safely", () => {
		const empty = createEmptyOpeningHookResult();
		expect(empty.verdict).toBe("Flat intro");
		expect(empty.statDisplay).toBe("—");

		const prepared = prepareOpeningHook("Hello team, quick status note.");
		if (prepared === null) {
			throw new Error("Expected prepared");
		}
		const safe = scoreOpeningHook(
			prepared,
			{ pain: Number.NaN, promise: Number.POSITIVE_INFINITY, flat: -1 },
			"en",
		);
		expect(safe.verdict).toBe("Flat intro");
		expect(Number.isFinite(safe.confidencePercent)).toBe(true);
	});
});
