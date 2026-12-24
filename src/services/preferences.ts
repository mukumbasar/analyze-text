export type ThemeMode = "light" | "dark";

export const TARGET_TONE_PROFILES = [
	"Casual",
	"Corporate",
	"Sales",
	"Technical",
] as const;

export type TargetToneProfile = (typeof TARGET_TONE_PROFILES)[number];

export const DEFAULT_THEME: ThemeMode = "light";
export const DEFAULT_TARGET_TONE: TargetToneProfile = "Casual";

const THEME_STORAGE_KEY = "analyze-text:theme";
const TARGET_TONE_STORAGE_KEY = "analyze-text:target-tone";

function isThemeMode(value: string): value is ThemeMode {
	return value === "light" || value === "dark";
}

function isTargetToneProfile(value: string): value is TargetToneProfile {
	return (TARGET_TONE_PROFILES as readonly string[]).includes(value);
}

function safeGetStorageItem(key: string): string | null {
	try {
		if (typeof globalThis.localStorage === "undefined") {
			return null;
		}
		return globalThis.localStorage.getItem(key);
	} catch {
		return null;
	}
}

function safeSetStorageItem(key: string, value: string): void {
	try {
		if (typeof globalThis.localStorage === "undefined") {
			return;
		}
		globalThis.localStorage.setItem(key, value);
	} catch {
		// Ignore storage quota or restricted context errors
	}
}

export function loadThemePreference(): ThemeMode {
	const stored = safeGetStorageItem(THEME_STORAGE_KEY);
	if (stored !== null && isThemeMode(stored)) {
		return stored;
	}
	return DEFAULT_THEME;
}

export function saveThemePreference(theme: ThemeMode): void {
	safeSetStorageItem(THEME_STORAGE_KEY, theme);
}

export function loadTargetTonePreference(): TargetToneProfile {
	const stored = safeGetStorageItem(TARGET_TONE_STORAGE_KEY);
	if (stored !== null && isTargetToneProfile(stored)) {
		return stored;
	}
	return DEFAULT_TARGET_TONE;
}

export function saveTargetTonePreference(tone: TargetToneProfile): void {
	safeSetStorageItem(TARGET_TONE_STORAGE_KEY, tone);
}
