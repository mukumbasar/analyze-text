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
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_IMPORT_FILE_SIZE_BYTES } from "../../services/fileImport";
import { useAppStore } from "../../store/useAppStore";
import { CopyEditorPanel } from "./CopyEditorPanel";

function resetStore() {
	localStorage.clear();
	useAppStore.setState({
		copyText: "",
		targetTone: "Casual",
		theme: "light",
	});
}

describe("CopyEditorPanel", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders Reading Time slot and updates Target Tone Profile in store", async () => {
		const user = userEvent.setup();
		render(<CopyEditorPanel />);

		expect(screen.getByTestId("reading-time-slot")).toHaveTextContent(
			"Reading Time",
		);
		expect(screen.getByTestId("reading-time-value")).toHaveTextContent("0 min");
		expect(screen.getByTestId("copy-editor-scroll-container")).toHaveClass(
			"overflow-y-auto",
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

		// Raw HTML tags must remain literal text, never parsed into DOM elements
		expect(editorTextbox.querySelector("b")).toBeNull();
		expect(editorTextbox).toHaveTextContent("<b>Not HTML</b>");
		// Copy text must never be persisted in localStorage
		expect(Object.values(localStorage)).not.toContain(
			"First paragraph\n\n<b>Not HTML</b> & Turkish: ığüşöç",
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
