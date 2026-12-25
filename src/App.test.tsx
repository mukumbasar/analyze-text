// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import {
	analyzeSpamDeterministic,
	combineSpamSignals,
	SPAM_ML_DEBOUNCE_MS,
} from "./engine/spam";
import { calibrateToneVoice } from "./engine/toneAlignment";
import { COPY_METRICS } from "./features/parameters/ParametersPanel";
import {
	type NliWorkerClient,
	setNliWorkerClient,
	type WorkerMessageListener,
} from "./services/nliWorkerClient";
import { resetWorkerSubscription, useAppStore } from "./store/useAppStore";
import type { WorkerToMainMessage } from "./workers/nliProtocol";

function createFakeWorkerClient() {
	const listeners = new Set<WorkerMessageListener>();
	let nextRequestId = 0;

	const emit = (message: WorkerToMainMessage) => {
		for (const listener of listeners) {
			listener(message);
		}
	};

	const initSpy = vi.fn<() => void>();
	const analyzeSpy =
		vi.fn<(text: string, language: string, requestId: number) => void>();
	const cancelPendingSpy = vi.fn<() => void>();

	const client: NliWorkerClient & {
		readonly initSpy: typeof initSpy;
		readonly analyzeSpy: typeof analyzeSpy;
		readonly cancelPendingSpy: typeof cancelPendingSpy;
		readonly emit: (message: WorkerToMainMessage) => void;
	} = {
		initSpy,
		analyzeSpy,
		cancelPendingSpy,
		emit,
		init() {
			initSpy();
		},
		analyze(text, language) {
			nextRequestId += 1;
			analyzeSpy(text, language, nextRequestId);
			return nextRequestId;
		},
		cancelPending() {
			cancelPendingSpy();
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		terminate() {
			listeners.clear();
		},
	};

	return client;
}

function resetStore(workerStatus: "downloading" | "ready" | "error" = "ready") {
	resetWorkerSubscription();
	localStorage.clear();
	document.documentElement.removeAttribute("data-theme");
	document.documentElement.removeAttribute("lang");
	useAppStore.setState({
		copyText: "",
		copyDoc: null,
		targetTone: "Casual",
		theme: "light",
		uiLanguage: "en",
		workerStatus,
		workerProgress: workerStatus === "ready" ? 100 : 0,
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

describe("App shell & worker bootstrap", () => {
	let fakeWorker: ReturnType<typeof createFakeWorkerClient>;

	beforeEach(() => {
		fakeWorker = createFakeWorkerClient();
		setNliWorkerClient(fakeWorker);
		resetStore("ready");
	});

	afterEach(() => {
		vi.useRealTimers();
		cleanup();
		resetWorkerSubscription();
		setNliWorkerClient(null);
	});

	it("shows full-screen model loading progress on mount and reveals the workspace once ready", () => {
		resetStore("downloading");
		render(<App />);

		expect(fakeWorker.initSpy).toHaveBeenCalledTimes(1);
		expect(screen.getByTestId("model-loading-screen")).toBeInTheDocument();
		expect(screen.getByTestId("model-loading-progress")).toHaveTextContent(
			"0%",
		);
		expect(screen.queryByTestId("metrics-grid")).not.toBeInTheDocument();

		act(() => {
			fakeWorker.emit({
				type: "status",
				status: "downloading",
				progress: 64,
				file: "onnx/model_quantized.onnx",
			});
		});

		expect(screen.getByTestId("model-loading-progress")).toHaveTextContent(
			"64%",
		);
		expect(screen.getByText("onnx/model_quantized.onnx")).toBeInTheDocument();

		act(() => {
			fakeWorker.emit({ type: "status", status: "ready" });
		});

		expect(
			screen.queryByTestId("model-loading-screen"),
		).not.toBeInTheDocument();
		expect(screen.getByTestId("metrics-grid")).toBeInTheDocument();
		// Empty editor skips ML worker calls
		expect(fakeWorker.analyzeSpy).not.toHaveBeenCalled();
	});

	it("shows error state with Retry button on worker load failure and recovers on retry", async () => {
		const user = userEvent.setup();
		resetStore("downloading");
		render(<App />);

		act(() => {
			fakeWorker.emit({
				type: "status",
				status: "error",
				message: "Failed to fetch model weights",
			});
		});

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Failed to fetch model weights",
		);
		const retryButton = screen.getByRole("button", { name: "Retry" });
		await user.click(retryButton);

		expect(fakeWorker.initSpy).toHaveBeenCalledTimes(2);
		expect(screen.getByTestId("model-loading-progress")).toHaveTextContent(
			"0%",
		);

		act(() => {
			fakeWorker.emit({ type: "status", status: "ready" });
		});
		expect(screen.getByTestId("metrics-grid")).toBeInTheDocument();
	});

	it("debounces ML spam worker calls (~500ms) and updates the Spam card with fused results", () => {
		vi.useFakeTimers();
		render(<App />);

		const sampleCopy =
			"Reply today before we double pricing for everyone tomorrow.";
		act(() => {
			useAppStore.getState().setCopyText(sampleCopy);
		});

		// Should not fire before debounce window elapses
		expect(fakeWorker.analyzeSpy).not.toHaveBeenCalled();

		act(() => {
			vi.advanceTimersByTime(SPAM_ML_DEBOUNCE_MS);
		});

		expect(fakeWorker.analyzeSpy).toHaveBeenCalledTimes(1);
		expect(fakeWorker.analyzeSpy).toHaveBeenCalledWith(sampleCopy, "en", 1);

		const det = analyzeSpamDeterministic(sampleCopy, "en");
		const fused = combineSpamSignals(det, 0.89);

		act(() => {
			fakeWorker.emit({
				type: "spam-result",
				requestId: 1,
				result: fused,
			});
		});

		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent(
			"Spam risk",
		);
		expect(screen.getByTestId("metric-card-spam")).toHaveTextContent(
			"89% confidence",
		);
		expect(screen.getByTestId("metric-card-benefit-vs-spec")).toHaveTextContent(
			"Analyzing...",
		);

		act(() => {
			fakeWorker.emit({
				type: "benefit-vs-spec-result",
				requestId: 1,
				result: {
					verdict: "Benefit-led",
					benefitCount: 3,
					specCount: 1,
					evaluatedSentences: 4,
					benefitPercent: 75,
					statDisplay: "75% benefit",
				},
			});
		});

		expect(screen.getByTestId("metric-card-benefit-vs-spec")).toHaveTextContent(
			"Benefit-led",
		);
		expect(screen.getByTestId("metric-card-benefit-vs-spec")).toHaveTextContent(
			"75% benefit",
		);
		expect(screen.getByTestId("metric-card-opening-hook")).toHaveTextContent(
			"Analyzing...",
		);

		act(() => {
			fakeWorker.emit({
				type: "opening-hook-result",
				requestId: 1,
				result: {
					verdict: "Promise",
					confidencePercent: 72,
					openerSentenceCount: 1,
					totalSentences: 1,
					statDisplay: "72% · first 1 of 1 sentence",
				},
			});
		});

		expect(screen.getByTestId("metric-card-opening-hook")).toHaveTextContent(
			"Promise",
		);
		expect(screen.getByTestId("metric-card-opening-hook")).toHaveTextContent(
			"72% · first 1 of 1 sentence",
		);
		expect(screen.getByTestId("tone-alignment-panel")).toHaveTextContent(
			"Analyzing...",
		);

		const toneVoice = calibrateToneVoice({
			Casual: 0.16,
			Corporate: 0.2,
			Sales: 0.42,
			Technical: 0.22,
		});
		act(() => {
			fakeWorker.emit({
				type: "tone-voice-result",
				requestId: 1,
				result: toneVoice,
			});
		});

		expect(screen.getByTestId("tone-detected-voice")).toHaveTextContent(
			/Detected: Sales \(\d+%\)/,
		);
		expect(fakeWorker.analyzeSpy).toHaveBeenCalledTimes(1);
	});

	it("renders header, split workspace with 7 metrics, bottom Tone panel, and disclaimer footer", () => {
		render(<App />);

		expect(
			screen.getByRole("heading", { level: 1, name: "analyze-text" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(/Real-time copywriting and tone diagnostics/i),
		).toBeInTheDocument();

		// Left editor section
		expect(screen.getByTestId("reading-time-slot")).toBeInTheDocument();
		expect(screen.getByTestId("language-detection-slot")).toBeInTheDocument();
		expect(
			screen.getByRole("textbox", { name: "Copy editor" }),
		).toBeInTheDocument();

		// Right parameters section: all 7 metrics + bottom Tone Alignment panel
		const metricsGrid = screen.getByTestId("metrics-grid");
		expect(metricsGrid.children).toHaveLength(7);
		for (const metric of COPY_METRICS) {
			expect(screen.getByTestId(`metric-card-${metric.id}`)).toHaveTextContent(
				metric.label,
			);
		}

		expect(screen.getByTestId("tone-alignment-panel")).toBeInTheDocument();
		expect(screen.getByTestId("tone-target-badge")).toHaveTextContent(
			"Target: Casual",
		);

		// Bottom disclaimer footer
		expect(screen.getByRole("contentinfo")).toHaveTextContent(
			/automated heuristic and ML predictions/i,
		);
		expect(screen.getByRole("contentinfo")).toHaveTextContent(
			/solely responsible for the copy/i,
		);
	});

	it("toggles between light and dark themes and updates document data-theme", async () => {
		const user = userEvent.setup();
		render(<App />);

		expect(document.documentElement.dataset.theme).toBe("light");

		const toggleButton = screen.getByRole("button", {
			name: "Switch to dark theme",
		});
		await user.click(toggleButton);

		expect(useAppStore.getState().theme).toBe("dark");
		expect(document.documentElement.dataset.theme).toBe("dark");
		expect(localStorage.getItem("analyze-text:theme")).toBe("dark");

		const lightButton = screen.getByRole("button", {
			name: "Switch to light theme",
		});
		await user.click(lightButton);

		expect(useAppStore.getState().theme).toBe("light");
		expect(document.documentElement.dataset.theme).toBe("light");
		expect(localStorage.getItem("analyze-text:theme")).toBe("light");
	});

	it("synchronizes Target Tone Profile dropdown changes with the bottom Tone Alignment panel", async () => {
		const user = userEvent.setup();
		render(<App />);

		const dropdown = screen.getByRole("combobox", {
			name: "Target Tone Profile",
		});
		await user.selectOptions(dropdown, "Sales");

		expect(screen.getByTestId("tone-target-badge")).toHaveTextContent(
			"Target: Sales",
		);
	});

	it("switches UI language between EN and TR, translates interface chrome and metrics, and caches preference", async () => {
		const user = userEvent.setup();
		render(<App />);

		expect(document.documentElement.lang).toBe("en");
		expect(screen.getByTestId("ui-language-switcher")).toBeInTheDocument();

		act(() => {
			useAppStore
				.getState()
				.setCopyText("You save $50 in 14 days without guesswork.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);

		const trButton = screen.getByRole("button", {
			name: "Switch interface language to Turkish",
		});
		await user.click(trButton);

		expect(useAppStore.getState().uiLanguage).toBe("tr");
		expect(document.documentElement.lang).toBe("tr");
		expect(localStorage.getItem("analyze-text:ui-language")).toBe("tr");

		// Header, editor controls, metric cards, tone panel, and footer switch to Turkish
		expect(
			screen.getByText(/Gerçek zamanlı metin yazarlığı ve ton analizi/i),
		).toBeInTheDocument();
		expect(screen.getByTestId("reading-time-slot")).toHaveTextContent(
			"Okuma Süresi",
		);
		expect(screen.getByTestId("reading-time-value")).toHaveTextContent(
			"< 1 dk",
		);
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"İngilizce",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"Ego Oranı",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"Okur odaklı",
		);
		expect(screen.getByTestId("tone-target-badge")).toHaveTextContent(
			"Hedef: Samimi",
		);
		expect(screen.getByRole("contentinfo")).toHaveTextContent(
			/Sorumluluk Reddi:/i,
		);

		// Switching back to EN restores English UI and persists "en"
		const enButton = screen.getByRole("button", {
			name: "Arayüz dilini İngilizce yap",
		});
		await user.click(enButton);

		expect(useAppStore.getState().uiLanguage).toBe("en");
		expect(document.documentElement.lang).toBe("en");
		expect(localStorage.getItem("analyze-text:ui-language")).toBe("en");
		expect(screen.getByTestId("reading-time-slot")).toHaveTextContent(
			"Reading Time",
		);
	});
});
