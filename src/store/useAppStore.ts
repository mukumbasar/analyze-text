import { create } from "zustand";
import {
	loadTargetTonePreference,
	loadThemePreference,
	saveTargetTonePreference,
	saveThemePreference,
	type TargetToneProfile,
	type ThemeMode,
} from "../services/preferences";

export interface AppState {
	copyText: string;
	targetTone: TargetToneProfile;
	theme: ThemeMode;
	setCopyText: (text: string) => void;
	setTargetTone: (tone: TargetToneProfile) => void;
	setTheme: (theme: ThemeMode) => void;
	toggleTheme: () => void;
}

export const useAppStore = create<AppState>((set) => ({
	copyText: "",
	targetTone: loadTargetTonePreference(),
	theme: loadThemePreference(),
	setCopyText: (text: string) => {
		set({ copyText: text });
	},
	setTargetTone: (tone: TargetToneProfile) => {
		saveTargetTonePreference(tone);
		set({ targetTone: tone });
	},
	setTheme: (theme: ThemeMode) => {
		saveThemePreference(theme);
		set({ theme });
	},
	toggleTheme: () => {
		set((state) => {
			const nextTheme: ThemeMode = state.theme === "light" ? "dark" : "light";
			saveThemePreference(nextTheme);
			return { theme: nextTheme };
		});
	},
}));
