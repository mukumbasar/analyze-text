// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	DEFAULT_UI_LANGUAGE,
	loadUiLanguagePreference,
	saveUiLanguagePreference,
	UI_LANGUAGE_STORAGE_KEY,
} from "./preferences";

describe("UI language preference persistence", () => {
	beforeEach(() => {
		localStorage.clear();
		vi.restoreAllMocks();
	});

	it("defaults to en when no preference is stored or stored value is invalid", () => {
		expect(loadUiLanguagePreference()).toBe(DEFAULT_UI_LANGUAGE);

		localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, "fr");
		expect(loadUiLanguagePreference()).toBe("en");
	});

	it("persists and restores en / tr choices safely", () => {
		saveUiLanguagePreference("tr");
		expect(localStorage.getItem(UI_LANGUAGE_STORAGE_KEY)).toBe("tr");
		expect(loadUiLanguagePreference()).toBe("tr");

		saveUiLanguagePreference("en");
		expect(localStorage.getItem(UI_LANGUAGE_STORAGE_KEY)).toBe("en");
		expect(loadUiLanguagePreference()).toBe("en");
	});

	it("falls back to en silently if localStorage throws", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new DOMException("SecurityError");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new DOMException("QuotaExceededError");
		});

		expect(() => saveUiLanguagePreference("tr")).not.toThrow();
		expect(loadUiLanguagePreference()).toBe("en");
	});
});
