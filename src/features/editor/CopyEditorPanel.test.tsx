// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { EDITOR_CONTENT_STORAGE_KEY } from "../../services/editorStorage";
import {
	MAX_IMPORT_FILE_SIZE_BYTES,
	plainTextToTipTapDoc,
} from "../../services/fileImport";
import { setNliWorkerClient } from "../../services/nliWorkerClient";
import { resetWorkerSubscription, useAppStore } from "../../store/useAppStore";
import { CopyEditorPanel } from "./CopyEditorPanel";

function resetStore() {
	resetWorkerSubscription();
	setNliWorkerClient({
		init: () => {},
		analyze: () => 1,
		cancelPending: () => {},
		subscribe: () => () => {},
		terminate: () => {},
	});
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

describe("CopyEditorPanel", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		cleanup();
		resetWorkerSubscription();
		setNliWorkerClient(null);
	});

	it("renders Reading Time and Language slots and updates Target Tone Profile in store", async () => {
		const user = userEvent.setup();
		render(<CopyEditorPanel />);

		expect(screen.getByTestId("reading-time-slot")).toHaveTextContent(
			"Reading Time",
		);
		expect(screen.getByTestId("reading-time-value")).toHaveTextContent("0 min");
		expect(screen.getByTestId("language-detection-slot")).toHaveTextContent(
			"Language",
		);
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"—",
		);
		expect(screen.getByTestId("copy-editor-scroll-container")).toHaveClass(
			"overflow-y-auto",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Ship reliable updates faster every single week.");
		});
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"English",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Ekibiniz için hızlı ve güvenilir güncellemeler sunun.");
		});
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"Turkish",
		);

		act(() => {
			useAppStore.getState().setCopyText("   ");
		});
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"—",
		);

		const select = screen.getByRole("combobox", {
			name: "Target Tone Profile",
		});
		expect(select).toHaveValue("Casual");

		await user.selectOptions(select, "Technical");

		expect(select).toHaveValue("Technical");
		expect(useAppStore.getState().targetTone).toBe("Technical");
		expect(localStorage.getItem("analyze-text:target-tone")).toBe("Technical");
	});

	it("imports dropped .txt files strictly as plain text and syncs debounced paragraphs to store", async () => {
		render(<CopyEditorPanel />);

		const editorTextbox = screen.getByRole("textbox", { name: "Copy editor" });
		const file = new File(
			["First paragraph\n\n<b>Not HTML</b> & Turkish: ığüşöç"],
			"copy.txt",
			{ type: "text/plain" },
		);

		await act(async () => {
			fireEvent.drop(editorTextbox, {
				dataTransfer: {
					files: [file],
					types: ["Files"],
				},
			});
		});

		await waitFor(
			() => {
				expect(useAppStore.getState().copyText).toBe(
					"First paragraph\n\n<b>Not HTML</b> & Turkish: ığüşöç",
				);
			},
			{ timeout: 1000 },
		);

		expect(screen.getByTestId("reading-time-value")).toHaveTextContent(
			"< 1 min",
		);
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"Turkish",
		);

		// Raw HTML tags must remain literal text, never parsed into DOM elements
		expect(editorTextbox.querySelector("b")).toBeNull();
		expect(editorTextbox).toHaveTextContent("<b>Not HTML</b>");

		// Persisted locally as ProseMirror JSON + plain text under app-scoped key (not raw HTML)
		const storedRaw = localStorage.getItem(EDITOR_CONTENT_STORAGE_KEY);
		expect(storedRaw).not.toBeNull();
		const parsed = JSON.parse(storedRaw ?? "{}") as {
			state?: { copyDoc?: { type?: string }; copyText?: string };
		};
		expect(parsed.state?.copyDoc?.type).toBe("doc");
		expect(parsed.state?.copyText).toBe(
			"First paragraph\n\n<b>Not HTML</b> & Turkish: ığüşöç",
		);
	});

	it("restores persisted ProseMirror JSON after refresh and immediately runs diagnostics", async () => {
		const restoredCopy =
			"You save $50 in 14 days because maybe the report was written yesterday.";
		const persistedPayload = JSON.stringify({
			state: {
				copyDoc: plainTextToTipTapDoc(restoredCopy),
				copyText: restoredCopy,
			},
			version: 0,
		});
		localStorage.setItem(EDITOR_CONTENT_STORAGE_KEY, persistedPayload);

		await act(async () => {
			await useAppStore.persist.rehydrate();
		});

		render(<App />);

		// Editor displays restored content immediately
		expect(
			screen.getByRole("textbox", { name: "Copy editor" }),
		).toHaveTextContent(restoredCopy);

		// Reading time, language, and all deterministic copy metrics run immediately on restored content
		expect(screen.getByTestId("reading-time-value")).toHaveTextContent(
			"< 1 min",
		);
		expect(screen.getByTestId("language-detection-value")).toHaveTextContent(
			"English",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);
		expect(screen.getByTestId("metric-card-authority")).toHaveTextContent(
			"1 weakener",
		);
		expect(screen.getByTestId("metric-card-passive-voice")).toHaveTextContent(
			"1 passive",
		);
		expect(
			screen.getByTestId("metric-card-sensory-concrete"),
		).toHaveTextContent("2 anchors · 0 buzzwords");
	});

	it("fails silently if localStorage throws a quota error when persisting editor updates", async () => {
		render(<CopyEditorPanel />);

		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("QuotaExceededError");
		});

		const editorTextbox = screen.getByRole("textbox", { name: "Copy editor" });
		const file = new File(["You save 20% every week."], "copy.txt", {
			type: "text/plain",
		});

		await act(async () => {
			fireEvent.drop(editorTextbox, {
				dataTransfer: {
					files: [file],
					types: ["Files"],
				},
			});
		});

		await waitFor(
			() => {
				expect(useAppStore.getState().copyText).toBe(
					"You save 20% every week.",
				);
			},
			{ timeout: 1000 },
		);

		expect(screen.getByTestId("reading-time-value")).toHaveTextContent(
			"< 1 min",
		);
	});

	it("rejects unsupported file types and files larger than 500 KB on drop", async () => {
		render(<CopyEditorPanel />);

		const editorTextbox = screen.getByRole("textbox", { name: "Copy editor" });

		const htmlFile = new File(["<p>unsafe</p>"], "unsafe.html", {
			type: "text/html",
		});
		fireEvent.drop(editorTextbox, {
			dataTransfer: {
				files: [htmlFile],
				types: ["Files"],
			},
		});

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Unsupported file type. Please drop a .txt or .md file.",
		);
		expect(useAppStore.getState().copyText).toBe("");

		const oversizedFile = new File(
			["a".repeat(MAX_IMPORT_FILE_SIZE_BYTES + 1)],
			"large.md",
			{ type: "text/markdown" },
		);
		fireEvent.drop(editorTextbox, {
			dataTransfer: {
				files: [oversizedFile],
				types: ["Files"],
			},
		});

		expect(screen.getByRole("alert")).toHaveTextContent("500 KB");
		expect(useAppStore.getState().copyText).toBe("");
	});
});
