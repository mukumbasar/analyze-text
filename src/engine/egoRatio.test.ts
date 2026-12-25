import { describe, expect, it } from "vitest";
import {
	analyzeEgoRatio,
	BODY_SENTENCE_WEIGHT,
	EGO_METRIC_ID,
	OPENING_SENTENCE_WEIGHT,
} from "./egoRatio";

describe("analyzeEgoRatio", () => {
	it("handles empty, whitespace, punctuation, and zero-pronoun copy without NaN", () => {
		for (const input of [
			"",
			"   \n\n  ",
			"... --- !!! 123",
			"Fast cloud storage for modern engineering teams.",
			"constructor __proto__ toString valueOf",
		]) {
			const result = analyzeEgoRatio(input);
			expect(result.verdict).toBe("No pronouns");
			expect(result.senderCount).toBe(0);
			expect(result.senderSingularCount).toBe(0);
			expect(result.senderPluralCount).toBe(0);
			expect(result.readerCount).toBe(0);
			expect(result.weightedSender).toBe(0);
			expect(result.weightedReader).toBe(0);
			expect(result.readerShare).toBeNull();
			expect(result.senderShare).toBeNull();
			expect(result.statDisplay).toBe("0:0 I/We:You");
			expect(result.matches).toEqual([]);
		}
	});

	it("evaluates English You-led, I-heavy, We-heavy, Balanced, and one-sided copy with contractions and exact offsets", () => {
		const youLedText =
			"You're ready to save hours. Your team gets faster results, and you keep full control while we handle setup.";
		const youLed = analyzeEgoRatio(youLedText);
		expect(youLed.language).toBe("en");
		expect(youLed.verdict).toBe("You-led");
		expect(youLed.senderCount).toBe(1);
		expect(youLed.readerCount).toBe(3);
		expect(youLed.statDisplay).toBe("1:3 I/We:You");
		expect(youLed.matches.map((m) => m.text)).toEqual([
			"You",
			"Your",
			"you",
			"we",
		]);
		for (const match of youLed.matches) {
			expect(youLedText.slice(match.start, match.end)).toBe(match.text);
			expect(match.metricId).toBe(EGO_METRIC_ID);
			expect(match.reason.length).toBeGreaterThan(0);
		}

		const iHeavy = analyzeEgoRatio(
			"I'm thrilled that I built my platform by myself and made it mine.",
		);
		expect(iHeavy.verdict).toBe("I-heavy");
		expect(iHeavy.senderCount).toBe(5);
		expect(iHeavy.senderSingularCount).toBe(5);
		expect(iHeavy.senderPluralCount).toBe(0);
		expect(iHeavy.readerCount).toBe(0);
		expect(iHeavy.statDisplay).toBe("5:0 I/We:You");
		expect(iHeavy.senderShare).toBe(1);
		expect(iHeavy.readerShare).toBe(0);

		const weHeavy = analyzeEgoRatio(
			"I'm glad we built our platform ourselves for our roadmap.",
		);
		expect(weHeavy.verdict).toBe("We-heavy");
		expect(weHeavy.senderCount).toBe(5);
		expect(weHeavy.senderSingularCount).toBe(1);
		expect(weHeavy.senderPluralCount).toBe(4);
		expect(weHeavy.readerCount).toBe(0);
		expect(weHeavy.statDisplay).toBe("5:0 I/We:You");

		const oneSidedReader = analyzeEgoRatio(
			"You choose your workflow and track yours yourself.",
		);
		expect(oneSidedReader.verdict).toBe("You-led");
		expect(oneSidedReader.senderCount).toBe(0);
		expect(oneSidedReader.readerCount).toBe(4);
		expect(oneSidedReader.statDisplay).toBe("0:4 I/We:You");

		const balanced = analyzeEgoRatio(
			"We share our draft with you and your team.",
		);
		expect(balanced.verdict).toBe("Balanced");
		expect(balanced.senderCount).toBe(2);
		expect(balanced.readerCount).toBe(2);
		expect(balanced.statDisplay).toBe("2:2 I/We:You");

		// Slash-separated single-letter acronyms (I/O, U/I) must not count as sender pronoun "I"
		const techAcronym = analyzeEgoRatio(
			"Vacuum workers throttle I/O bandwidth at 200 MB/s while keeping U/I latency low.",
		);
		expect(techAcronym.verdict).toBe("No pronouns");
		expect(techAcronym.senderCount).toBe(0);
	});

	it("weights opening 3 sentences more heavily than later body sentences", () => {
		const openingWeText =
			"We launch today. Clarity matters. Speed matters. Quality matters. You benefit later.";
		const openingWe = analyzeEgoRatio(openingWeText);

		expect(openingWe.senderCount).toBe(1);
		expect(openingWe.readerCount).toBe(1);
		expect(openingWe.weightedSender).toBe(OPENING_SENTENCE_WEIGHT);
		expect(openingWe.weightedReader).toBe(BODY_SENTENCE_WEIGHT);
		expect(openingWe.verdict).toBe("We-heavy");
		expect(openingWe.matches[0]?.inOpening).toBe(true);
		expect(openingWe.matches[1]?.inOpening).toBe(false);

		const openingIText =
			"I lead this project. Clarity matters. Speed matters. Quality matters. We ship together.";
		const openingI = analyzeEgoRatio(openingIText);
		expect(openingI.weightedSenderSingular).toBe(OPENING_SENTENCE_WEIGHT);
		expect(openingI.weightedSenderPlural).toBe(BODY_SENTENCE_WEIGHT);
		expect(openingI.verdict).toBe("I-heavy");

		const openingYouText =
			"You launch faster. Clarity matters. Speed matters. Quality matters. We help behind the scenes.";
		const openingYou = analyzeEgoRatio(openingYouText);

		expect(openingYou.weightedReader).toBe(OPENING_SENTENCE_WEIGHT);
		expect(openingYou.weightedSender).toBe(BODY_SENTENCE_WEIGHT);
		expect(openingYou.verdict).toBe("You-led");
	});

	it("supports Turkish pronouns, İ/I casing, and singular/plural pro-drop verb endings without double-counting", () => {
		const trYouLedText =
			"Sizin ekibiniz için çalışıyoruz. Kendiniz hemen deneyiniz ve sonucu görünüz. Biz buradayız.";
		const trYouLed = analyzeEgoRatio(trYouLedText);

		expect(trYouLed.language).toBe("tr");
		expect(trYouLed.readerCount).toBe(5);
		expect(trYouLed.senderCount).toBe(2);
		expect(trYouLed.senderPluralCount).toBe(2);
		expect(trYouLed.verdict).toBe("You-led");
		expect(trYouLed.statDisplay).toBe("2:5 I/We:You");

		const kendinizMatches = trYouLed.matches.filter(
			(m) => m.text === "Kendiniz",
		);
		expect(kendinizMatches).toHaveLength(1);
		expect(kendinizMatches[0]?.source).toBe("pronoun");

		for (const match of trYouLed.matches) {
			expect(trYouLedText.slice(match.start, match.end)).toBe(match.text);
		}

		const trIHeavy = analyzeEgoRatio(
			"Ben bu ürünü kendim geliştiriyorum ve bunu istiyorum.",
		);
		expect(trIHeavy.language).toBe("tr");
		expect(trIHeavy.verdict).toBe("I-heavy");
		expect(trIHeavy.senderSingularCount).toBe(4);
		expect(trIHeavy.senderPluralCount).toBe(0);
		expect(trIHeavy.statDisplay).toBe("4:0 I/We:You");

		const trWeHeavy = analyzeEgoRatio(
			"Biz ekibimizle hızlı çözümler üretiyoruz ve destek sunuyoruz.",
		);
		expect(trWeHeavy.language).toBe("tr");
		expect(trWeHeavy.verdict).toBe("We-heavy");
		expect(trWeHeavy.senderPluralCount).toBe(3);
		expect(trWeHeavy.senderSingularCount).toBe(0);
		expect(trWeHeavy.statDisplay).toBe("3:0 I/We:You");
	});

	it("does not misclassify the Turkish noun 'yorum' as a 1st-person verb", () => {
		const result = analyzeEgoRatio(
			"Lütfen bir yorum ekleyin ve hemen başlayınız.",
		);
		expect(result.language).toBe("tr");
		expect(result.senderCount).toBe(0);
		expect(result.readerCount).toBe(1);
		expect(result.matches.map((m) => m.text)).toEqual(["başlayınız"]);
	});

	it("handles Turkish uppercase İ/I casing accurately", () => {
		const upperTr = "SİZİN İÇİN ÇALIŞIYORUZ, BİZİ SEÇTİĞİNİZ İÇİN TEŞEKKÜRLER.";
		const result = analyzeEgoRatio(upperTr);
		expect(result.language).toBe("tr");
		expect(result.matches.map((m) => m.text)).toEqual([
			"SİZİN",
			"ÇALIŞIYORUZ",
			"BİZİ",
			"SEÇTİĞİNİZ",
		]);
		expect(result.senderCount).toBe(2);
		expect(result.readerCount).toBe(2);
		expect(result.verdict).toBe("Balanced");
	});

	it("matches pluralized Turkish bizler and sizler pronoun forms", () => {
		const singleSizler = analyzeEgoRatio("Sizler");
		expect(singleSizler.language).toBe("tr");
		expect(singleSizler.verdict).toBe("You-led");
		expect(singleSizler.readerCount).toBe(1);
		expect(singleSizler.senderCount).toBe(0);
		expect(singleSizler.statDisplay).toBe("0:1 I/We:You");

		const sizlerText =
			"Sizler, sizleri, sizlere, sizlerde, sizlerden ve sizlerin hedefleri önemli.";
		const sizlerResult = analyzeEgoRatio(sizlerText);
		expect(sizlerResult.language).toBe("tr");
		expect(sizlerResult.verdict).toBe("You-led");
		expect(sizlerResult.readerCount).toBe(6);
		expect(sizlerResult.senderCount).toBe(0);
		expect(sizlerResult.matches.map((m) => m.text)).toEqual([
			"Sizler",
			"sizleri",
			"sizlere",
			"sizlerde",
			"sizlerden",
			"sizlerin",
		]);
		for (const match of sizlerResult.matches) {
			expect(sizlerText.slice(match.start, match.end)).toBe(match.text);
			expect(match.source).toBe("pronoun");
		}

		const bizlerText =
			"Bizler, bizleri, bizlere, bizlerde, bizlerden ve bizlerin planı hazır.";
		const bizlerResult = analyzeEgoRatio(bizlerText);
		expect(bizlerResult.language).toBe("tr");
		expect(bizlerResult.verdict).toBe("We-heavy");
		expect(bizlerResult.senderCount).toBe(6);
		expect(bizlerResult.senderPluralCount).toBe(6);
		expect(bizlerResult.senderSingularCount).toBe(0);
		expect(bizlerResult.readerCount).toBe(0);
		expect(bizlerResult.matches.map((m) => m.text)).toEqual([
			"Bizler",
			"bizleri",
			"bizlere",
			"bizlerde",
			"bizlerden",
			"bizlerin",
		]);
		for (const match of bizlerResult.matches) {
			expect(bizlerText.slice(match.start, match.end)).toBe(match.text);
			expect(match.senderNumber).toBe("plural");
			expect(match.source).toBe("pronoun");
		}
	});

	it("matches inflected Turkish reflexive sender and reader pronoun forms and ignores 3rd-person pronouns", () => {
		const singularReflexiveText =
			"Kendim, kendimi, kendime, kendimde, kendimden ve kendimin kararları.";
		const singularReflexive = analyzeEgoRatio(singularReflexiveText);
		expect(singularReflexive.language).toBe("tr");
		expect(singularReflexive.verdict).toBe("I-heavy");
		expect(singularReflexive.senderSingularCount).toBe(6);
		expect(singularReflexive.senderPluralCount).toBe(0);
		expect(singularReflexive.readerCount).toBe(0);
		expect(singularReflexive.matches.map((m) => m.text)).toEqual([
			"Kendim",
			"kendimi",
			"kendime",
			"kendimde",
			"kendimden",
			"kendimin",
		]);
		for (const match of singularReflexive.matches) {
			expect(singularReflexiveText.slice(match.start, match.end)).toBe(
				match.text,
			);
			expect(match.senderNumber).toBe("singular");
			expect(match.source).toBe("pronoun");
		}

		const pluralReflexiveText =
			"Kendimiz, kendimizi, kendimize, kendimizde, kendimizden, kendimizin, kendilerimiz, kendilerimizi, kendilerimize, kendilerimizde, kendilerimizden ve kendilerimizin planı.";
		const pluralReflexive = analyzeEgoRatio(pluralReflexiveText);
		expect(pluralReflexive.language).toBe("tr");
		expect(pluralReflexive.verdict).toBe("We-heavy");
		expect(pluralReflexive.senderPluralCount).toBe(12);
		expect(pluralReflexive.senderSingularCount).toBe(0);
		expect(pluralReflexive.readerCount).toBe(0);
		for (const match of pluralReflexive.matches) {
			expect(pluralReflexiveText.slice(match.start, match.end)).toBe(
				match.text,
			);
			expect(match.senderNumber).toBe("plural");
			expect(match.source).toBe("pronoun");
		}

		const readerReflexiveText =
			"Kendin, kendini, kendine, kendinde, kendinden, kendinin, kendiniz, kendinizi, kendinize, kendinizde, kendinizden, kendinizin, kendileriniz, kendilerinizi, kendilerinize, kendilerinizde, kendilerinizden ve kendilerinizin başarısı.";
		const readerReflexive = analyzeEgoRatio(readerReflexiveText);
		expect(readerReflexive.language).toBe("tr");
		expect(readerReflexive.verdict).toBe("You-led");
		expect(readerReflexive.readerCount).toBe(18);
		expect(readerReflexive.senderCount).toBe(0);
		for (const match of readerReflexive.matches) {
			expect(readerReflexiveText.slice(match.start, match.end)).toBe(
				match.text,
			);
			expect(match.source).toBe("pronoun");
		}

		// 3rd-person pronouns must not be matched
		const thirdPersonTr = analyzeEgoRatio(
			"Onlar kendileri ve kendilerini geliştiren ekiplerdir.",
		);
		expect(thirdPersonTr.verdict).toBe("No pronouns");
		expect(thirdPersonTr.matches).toEqual([]);

		const thirdPersonEn = analyzeEgoRatio(
			"They built their roadmap for themselves.",
		);
		expect(thirdPersonEn.verdict).toBe("No pronouns");
		expect(thirdPersonEn.matches).toEqual([]);
	});
});
