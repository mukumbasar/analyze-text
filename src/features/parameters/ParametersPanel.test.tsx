// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	analyzeSpamDeterministic,
	combineSpamSignals,
} from "../../engine/spam";
import { calibrateToneVoice } from "../../engine/toneAlignment";
import { useAppStore } from "../../store/useAppStore";
import { ParametersPanel } from "./ParametersPanel";

function resetStore() {
	localStorage.clear();
	useAppStore.setState({
		copyText: "",
		copyDoc: null,
		targetTone: "Casual",
		theme: "light",
		uiLanguage: "en",
		workerStatus: "ready",
		workerProgress: 100,
		workerProgressFile: null,
		workerError: null,
		spamResult: null,
		spamAnalyzedText: null,
		isAnalyzingSpam: false,
		benefitVsSpecResult: null,
		benefitVsSpecAnalyzedText: null,
		isAnalyzingBenefitVsSpec: false,
		openingHookResult: null,
		openingHookAnalyzedText: null,
		isAnalyzingOpeningHook: false,
		toneVoiceResult: null,
		toneVoiceAnalyzedText: null,
		isAnalyzingToneVoice: false,
	});
	localStorage.clear();
}

describe("ParametersPanel (Ego Ratio)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Ego Ratio when copy is empty", () => {
		render(<ParametersPanel />);

		const egoCard = screen.getByTestId("metric-card-ego-ratio");
		expect(egoCard).toHaveTextContent("Ego Ratio");
		expect(egoCard).toHaveTextContent("—");
		expect(egoCard).toHaveTextContent("Awaiting analysis");
	});

	it("updates the Ego Ratio card live for English and Turkish copy", () => {
		render(<ParametersPanel />);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("You save 3 hours a day while your team stays focused.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"0:2 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("I built my product myself because I trust my vision.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"I-heavy",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"5:0 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("We built our product because we love our roadmap.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"We-heavy",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"4:0 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Siz ve ekibiniz için sürekli çalışıyoruz.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"1:2 I/We:You",
		);

		act(() => {
			useAppStore.getState().setCopyText("Fast tools for modern teams.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"No pronouns",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"0:0 I/We:You",
		);
	});
});

describe("ParametersPanel (Authority)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Authority when copy is empty", () => {
		render(<ParametersPanel />);

		const authorityCard = screen.getByTestId("metric-card-authority");
		expect(authorityCard).toHaveTextContent("Authority");
		expect(authorityCard).toHaveTextContent("—");
		expect(authorityCard).toHaveTextContent("Awaiting analysis");
	});

	it("updates the Authority card live across Strong, Moderate, and Weak English and Turkish copy", () => {
		render(<ParametersPanel />);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Ship verified updates faster with zero guesswork.");
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Strong",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"0 weakeners",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					`Maybe ${Array(30).fill("clear").join(" ")} copy delivers steady growth.`,
				);
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Moderate",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"1 weakener",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"Just reaching out because I think we might sort of delay launch.",
				);
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Weak",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"4 weakeners",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Sadece sormak istedim, belki yarın konuşabiliriz.");
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Weak",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"2 weakeners",
		);

		// Low-confidence Turkish -(y)Abilir and 2nd-person polite requests do not affect card score
		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"Bu araç işinizi hızlandırabilir. Raporu inceleyebilir misiniz?",
				);
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Strong",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"0 weakeners",
		);

		// Negative possibility (-mAyAbilir) counts as high-confidence weakener
		act(() => {
			useAppStore
				.getState()
				.setCopyText("Bu yöntem her senaryoda çalışmayabilir.");
		});
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"Weak",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"1 weakener",
		);
	});
});

describe("ParametersPanel (Passive Voice)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Passive Voice when copy is empty", () => {
		render(<ParametersPanel />);

		const passiveCard = screen.getByTestId("metric-card-passive-voice");
		expect(passiveCard).toHaveTextContent("Passive Voice");
		expect(passiveCard).toHaveTextContent("—");
		expect(passiveCard).toHaveTextContent("Awaiting analysis");
	});

	it("updates the Passive Voice card live across Active, Mixed, and Passive-heavy English and Turkish copy", () => {
		render(<ParametersPanel />);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Your team launches updates faster every single week.");
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Active",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"0 passive",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"The draft was sent. Teams ship fast. Metrics guide choices. Users stay happy.",
				);
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Mixed",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"1 passive",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"The report was written yesterday and emails were automatically sent.",
				);
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Passive-heavy",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"2 passive",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Rapor dün yazıldı ve ödemeler otomatik olarak alındı.");
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Passive-heavy",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"2 passive",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Hemen tıklayın, ürünü deneyin ve sonuçlara bakın.");
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Active",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"0 passive",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Ben yapabilirim. Bu yapılabilir. Onay bekleniyor.");
		});
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"Passive-heavy",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"2 passive",
		);
	});
});

describe("ParametersPanel (Sensory & Concrete)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Sensory & Concrete when copy is empty", () => {
		render(<ParametersPanel />);

		const card = screen.getByTestId("metric-card-sensory-concrete");
		expect(card).toHaveTextContent("Sensory & Concrete");
		expect(card).toHaveTextContent("—");
		expect(card).toHaveTextContent("Awaiting analysis");
	});

	it("updates Sensory & Concrete live across Concrete, Mixed, Too abstract, and Neutral copy in English and Turkish", () => {
		render(<ParametersPanel />);

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"Save $50 in 14 days with 20% faster builds, 30 min setup, and 5x throughput without synergy fluff.",
				);
		});
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("Concrete");
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("5 anchors · 1 buzzword");

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Cut latency by 20% with innovative workflow tools.");
		});
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("Mixed");
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("1 anchor · 1 buzzword");

		act(() => {
			useAppStore
				.getState()
				.setCopyText(
					"Uçtan uca katma değer sağlayan yenilikçi ve bütünsel çözümlerimizle sinerji yaratın.",
				);
		});
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("Too abstract");
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("0 anchors · 5 buzzwords");

		act(() => {
			useAppStore.getState().setCopyText("Write clear sentences for readers.");
		});
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("Neutral");
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("0 anchors · 0 buzzwords");
	});
});

describe("ParametersPanel (Spam)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Spam when copy is empty", () => {
		render(<ParametersPanel />);

		const card = screen.getByTestId("metric-card-spam");
		expect(card).toHaveTextContent("Spam");
		expect(card).toHaveTextContent("—");
		expect(card).toHaveTextContent("Awaiting analysis");
	});

	it("renders deterministic triggers immediately and displays fused ML confidence once ready", () => {
		render(<ParametersPanel />);

		const spammyCopy = "ACT NOW for 100% free guaranteed savings!!!";
		act(() => {
			useAppStore.getState().setCopyText(spammyCopy);
		});
		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent(
			"Spam risk",
		);
		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent(
			"4 triggers",
		);

		const cleanCopy = "Your weekly product summary is ready to review.";
		const cleanFused = combineSpamSignals(
			analyzeSpamDeterministic(cleanCopy, "en"),
			0.06,
		);
		act(() => {
			useAppStore.setState({
				copyText: cleanCopy,
				spamResult: cleanFused,
				spamAnalyzedText: cleanCopy,
				isAnalyzingSpam: false,
			});
		});
		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent("Clean");
		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent(
			"94% confidence",
		);
	});
});

describe("ParametersPanel (Benefit vs. Spec)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder when empty, Analyzing while pending, and ML verdicts once ready", () => {
		render(<ParametersPanel />);

		const card = screen.getByTestId("metric-card-benefit-vs-spec");
		expect(card).toHaveTextContent("Benefit vs. Spec");
		expect(card).toHaveTextContent("—");
		expect(card).toHaveTextContent("Awaiting analysis");

		const sample = "You save 4 hours every week with zero manual steps.";
		act(() => {
			useAppStore.setState({
				copyText: sample,
				isAnalyzingBenefitVsSpec: true,
			});
		});
		expect(card).toHaveTextContent("Analyzing...");

		act(() => {
			useAppStore.setState({
				benefitVsSpecResult: {
					verdict: "Benefit-led",
					benefitCount: 5,
					specCount: 2,
					evaluatedSentences: 7,
					benefitPercent: 71,
					statDisplay: "71% benefit",
				},
				benefitVsSpecAnalyzedText: sample,
				isAnalyzingBenefitVsSpec: false,
			});
		});
		expect(card).toHaveTextContent("Benefit-led");
		expect(card).toHaveTextContent("71% benefit");

		act(() => {
			useAppStore.setState({
				benefitVsSpecResult: {
					verdict: "No claims",
					benefitCount: 0,
					specCount: 0,
					evaluatedSentences: 0,
					benefitPercent: null,
					statDisplay: "—",
				},
				benefitVsSpecAnalyzedText: sample,
				isAnalyzingBenefitVsSpec: false,
			});
		});
		expect(card).toHaveTextContent("No claims");
		expect(card).toHaveTextContent("—");
	});
});

describe("ParametersPanel (Opening Hook)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder when empty, Analyzing while pending, and ML verdicts once ready", () => {
		render(<ParametersPanel />);

		const card = screen.getByTestId("metric-card-opening-hook");
		expect(card).toHaveTextContent("Opening Hook");
		expect(card).toHaveTextContent("—");
		expect(card).toHaveTextContent("Awaiting analysis");

		const sample =
			"Every Friday afternoon, your finance team wastes four hours chasing missing receipts. One delayed approval stalls the close.";
		act(() => {
			useAppStore.setState({
				copyText: sample,
				isAnalyzingOpeningHook: true,
			});
		});
		expect(card).toHaveTextContent("Analyzing...");

		act(() => {
			useAppStore.setState({
				openingHookResult: {
					verdict: "Pain",
					confidencePercent: 68,
					openerSentenceCount: 2,
					totalSentences: 2,
					statDisplay: "68% · first 2 of 2 sentences",
				},
				openingHookAnalyzedText: sample,
				isAnalyzingOpeningHook: false,
			});
		});
		expect(card).toHaveTextContent("Pain");
		expect(card).toHaveTextContent("68% · first 2 of 2 sentences");

		act(() => {
			useAppStore.setState({
				openingHookResult: {
					verdict: "Flat intro",
					confidencePercent: 74,
					openerSentenceCount: 2,
					totalSentences: 5,
					statDisplay: "74% · first 2 of 5 sentences",
				},
				openingHookAnalyzedText: sample,
				isAnalyzingOpeningHook: false,
			});
		});
		expect(card).toHaveTextContent("Flat intro");
		expect(card).toHaveTextContent("74% · first 2 of 5 sentences");
	});
});

describe("ParametersPanel (Tone Alignment)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("shows Analyzing while ML is in flight, renders alignment & 4-profile breakdown once ready, and recomputes synchronously on profile switch", () => {
		render(<ParametersPanel />);

		const sample =
			"Save your team 6 hours every week by automating repetitive status updates. You close deals twice as fast with instant proposals.";

		act(() => {
			useAppStore.setState({
				copyText: sample,
				targetTone: "Sales",
				isAnalyzingToneVoice: true,
			});
		});
		expect(screen.getByTestId("tone-alignment-panel")).toHaveTextContent(
			"Analyzing...",
		);

		const spamClean = combineSpamSignals(
			analyzeSpamDeterministic(sample, "en"),
			0.08,
		);
		const salesVoice = calibrateToneVoice({
			Casual: 0.16,
			Corporate: 0.2,
			Sales: 0.42,
			Technical: 0.22,
		});

		act(() => {
			useAppStore.setState({
				spamResult: spamClean,
				spamAnalyzedText: sample,
				isAnalyzingSpam: false,
				benefitVsSpecResult: {
					verdict: "Benefit-led",
					benefitCount: 2,
					specCount: 0,
					evaluatedSentences: 2,
					benefitPercent: 100,
					statDisplay: "100% benefit",
				},
				benefitVsSpecAnalyzedText: sample,
				isAnalyzingBenefitVsSpec: false,
				openingHookResult: {
					verdict: "Promise",
					confidencePercent: 78,
					openerSentenceCount: 2,
					totalSentences: 2,
					statDisplay: "78% · first 2 of 2 sentences",
				},
				openingHookAnalyzedText: sample,
				isAnalyzingOpeningHook: false,
				toneVoiceResult: salesVoice,
				toneVoiceAnalyzedText: sample,
				isAnalyzingToneVoice: false,
			});
		});

		expect(screen.getByTestId("tone-alignment-verdict")).toHaveTextContent(
			"Matches Sales",
		);
		expect(screen.getByTestId("tone-detected-voice")).toHaveTextContent(
			/Detected: Sales \(\d+%\)/,
		);
		expect(screen.getByTestId("tone-alignment-driver")).toHaveTextContent(
			/Strong signal:/,
		);
		expect(screen.getByTestId("tone-profile-slot-sales")).toHaveTextContent(
			/\d+%/,
		);

		// Switching Target Tone Profile recomputes synchronously in engine without worker rerun
		act(() => {
			useAppStore.getState().setTargetTone("Technical");
		});
		expect(screen.getByTestId("tone-alignment-verdict")).toHaveTextContent(
			"Off-tone",
		);
		expect(screen.getByTestId("tone-alignment-driver")).toHaveTextContent(
			/Copy reads as Sales rather than Technical/,
		);

		// Switching UI language to TR translates Tone Alignment verdict, detected voice, driver, and % format
		act(() => {
			useAppStore.getState().setUiLanguage("tr");
		});
		expect(screen.getByTestId("tone-alignment-verdict")).toHaveTextContent(
			"Ton uyumsuz",
		);
		expect(screen.getByTestId("tone-detected-voice")).toHaveTextContent(
			/Algılanan: Satış \(%\d+\)/,
		);
	});
});
