import type { JSONContent } from "@tiptap/core";
import type { StateStorage } from "zustand/middleware";

export const EDITOR_CONTENT_STORAGE_KEY = "analyze-text:editor-content";
export const EDITOR_PERSIST_DEBOUNCE_MS = 250;

export function isValidProseMirrorDoc(value: unknown): value is JSONContent {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}

	const candidate = value as { type?: unknown; content?: unknown };
	if (candidate.type !== "doc") {
		return false;
	}

	return candidate.content === undefined || Array.isArray(candidate.content);
}

/**
 * Zustand `StateStorage` wrapper around `localStorage` that wraps all reads,
 * writes, and removals in `try/catch` so quota exceeded, disabled-storage, or
 * malformed-JSON errors fail silently.
 */
export const safeEditorStateStorage: StateStorage = {
	getItem(name: string): string | null {
		try {
			if (typeof globalThis.localStorage === "undefined") {
				return null;
			}
			const raw = globalThis.localStorage.getItem(name);
			if (raw === null) {
				return null;
			}
			// Validate JSON syntax before handing to Zustand's JSON parser
			JSON.parse(raw);
			return raw;
		} catch {
			return null;
		}
	},
	setItem(name: string, value: string): void {
		try {
			if (typeof globalThis.localStorage === "undefined") {
				return;
			}
			globalThis.localStorage.setItem(name, value);
		} catch {
			// Ignore quota exceeded or disabled/restricted storage errors
		}
	},
	removeItem(name: string): void {
		try {
			if (typeof globalThis.localStorage === "undefined") {
				return;
			}
			globalThis.localStorage.removeItem(name);
		} catch {
			// Ignore disabled/restricted storage errors
		}
	},
};
