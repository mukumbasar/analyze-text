// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	EDITOR_CONTENT_STORAGE_KEY,
	isValidProseMirrorDoc,
	safeEditorStateStorage,
} from "./editorStorage";

describe("editorStorage", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		localStorage.clear();
	});

	it("validates ProseMirror doc JSON objects and rejects raw HTML strings or malformed shapes", () => {
		expect(
			isValidProseMirrorDoc({
				type: "doc",
				content: [
					{ type: "paragraph", content: [{ type: "text", text: "Hello" }] },
				],
			}),
		).toBe(true);
		expect(isValidProseMirrorDoc({ type: "doc" })).toBe(true);

		expect(isValidProseMirrorDoc("<p>raw html</p>")).toBe(false);
		expect(isValidProseMirrorDoc(null)).toBe(false);
		expect(isValidProseMirrorDoc([])).toBe(false);
		expect(isValidProseMirrorDoc({ type: "paragraph" })).toBe(false);
		expect(
			isValidProseMirrorDoc({ type: "doc", content: "not-an-array" }),
		).toBe(false);
	});

	it("reads, writes, and removes valid JSON under the app-scoped localStorage key", () => {
		const payload = JSON.stringify({
			state: { copyDoc: { type: "doc", content: [] }, copyText: "hello" },
			version: 0,
		});

		safeEditorStateStorage.setItem(EDITOR_CONTENT_STORAGE_KEY, payload);
		expect(safeEditorStateStorage.getItem(EDITOR_CONTENT_STORAGE_KEY)).toBe(
			payload,
		);

		safeEditorStateStorage.removeItem(EDITOR_CONTENT_STORAGE_KEY);
		expect(
			safeEditorStateStorage.getItem(EDITOR_CONTENT_STORAGE_KEY),
		).toBeNull();
	});

	it("fails silently on quota errors, disabled localStorage, or corrupted JSON", () => {
		localStorage.setItem(EDITOR_CONTENT_STORAGE_KEY, "{not valid json");
		expect(
			safeEditorStateStorage.getItem(EDITOR_CONTENT_STORAGE_KEY),
		).toBeNull();

		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("QuotaExceededError");
		});
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("SecurityError");
		});
		vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
			throw new DOMException("SecurityError");
		});

		expect(() =>
			safeEditorStateStorage.setItem(EDITOR_CONTENT_STORAGE_KEY, "{}"),
		).not.toThrow();
		expect(
			safeEditorStateStorage.getItem(EDITOR_CONTENT_STORAGE_KEY),
		).toBeNull();
		expect(() =>
			safeEditorStateStorage.removeItem(EDITOR_CONTENT_STORAGE_KEY),
		).not.toThrow();
	});
});
