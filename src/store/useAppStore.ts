import type { JSONContent } from "@tiptap/core";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { BenefitVsSpecResult } from "../engine/benefitVsSpec";
import type { OpeningHookResult } from "../engine/openingHook";
import type { SpamAnalysisResult } from "../engine/spam";
import type { SupportedLanguage } from "../engine/textHelpers";
import type { ToneVoiceResult } from "../engine/toneAlignment";
import {
	EDITOR_CONTENT_STORAGE_KEY,
	isValidProseMirrorDoc,
	safeEditorStateStorage,
} from "../services/editorStorage";
import { plainTextToTipTapDoc } from "../services/fileImport";
import { getNliWorkerClient } from "../services/nliWorkerClient";
import {
	loadTargetTonePreference,
	loadThemePreference,
	loadUiLanguagePreference,
	saveTargetTonePreference,
	saveThemePreference,
	saveUiLanguagePreference,
	type TargetToneProfile,
	type ThemeMode,
	type UiLanguage,
} from "../services/preferences";
import type {
	WorkerInitStatus,
	WorkerToMainMessage,
} from "../workers/nliProtocol";

export interface AppState {
	copyText: string;
	copyDoc: JSONContent | null;
	targetTone: TargetToneProfile;
	theme: ThemeMode;
	uiLanguage: UiLanguage;
	workerStatus: WorkerInitStatus;
	workerProgress: number;
	workerProgressFile: string | null;
	workerError: string | null;
	spamResult: SpamAnalysisResult | null;
	spamAnalyzedText: string | null;
	isAnalyzingSpam: boolean;
	benefitVsSpecResult: BenefitVsSpecResult | null;
	benefitVsSpecAnalyzedText: string | null;
	isAnalyzingBenefitVsSpec: boolean;
	openingHookResult: OpeningHookResult | null;
	openingHookAnalyzedText: string | null;
	isAnalyzingOpeningHook: boolean;
	toneVoiceResult: ToneVoiceResult | null;
	toneVoiceAnalyzedText: string | null;
	isAnalyzingToneVoice: boolean;
	setCopyText: (text: string) => void;
	setCopyContent: (text: string, doc: JSONContent | null) => void;
	setTargetTone: (tone: TargetToneProfile) => void;
	setTheme: (theme: ThemeMode) => void;
	toggleTheme: () => void;
	setUiLanguage: (language: UiLanguage) => void;
	initWorker: () => void;
	retryWorker: () => void;
	analyzeWithWorker: (text: string, language: SupportedLanguage) => void;
	clearMlAnalysis: () => void;
}

interface PersistedEditorSlice {
	copyDoc: JSONContent | null;
	copyText: string;
}

let unsubscribeWorker: (() => void) | null = null;
let subscribedClientRef: ReturnType<typeof getNliWorkerClient> | null = null;
let workerInitRequested = false;
let activeAnalysisRequestId = 0;
let pendingAnalysisText: string | null = null;

export function resetWorkerSubscription(): void {
	if (unsubscribeWorker !== null) {
		unsubscribeWorker();
		unsubscribeWorker = null;
	}
	subscribedClientRef = null;
	workerInitRequested = false;
	activeAnalysisRequestId = 0;
	pendingAnalysisText = null;
}

export const useAppStore = create<AppState>()(
	persist(
		(set, get) => {
			const handleWorkerMessage = (message: WorkerToMainMessage): void => {
				if (message.type === "status") {
					if (message.status === "downloading") {
						set((state) => ({
							workerStatus: "downloading",
							workerProgress: Math.max(state.workerProgress, message.progress),
							workerProgressFile:
								message.file !== undefined
									? message.file
									: state.workerProgressFile,
							workerError: null,
						}));
						return;
					}
					if (message.status === "ready") {
						set({
							workerStatus: "ready",
							workerProgress: 100,
							workerError: null,
						});
						return;
					}
					if (message.status === "error") {
						workerInitRequested = false;
						set({
							workerStatus: "error",
							workerError: message.message,
						});
						return;
					}
				}

				if (message.type === "spam-result") {
					if (message.requestId !== activeAnalysisRequestId) {
						return;
					}
					set({
						spamResult: message.result,
						spamAnalyzedText: pendingAnalysisText,
						isAnalyzingSpam: false,
					});
					return;
				}

				if (message.type === "benefit-vs-spec-result") {
					if (message.requestId !== activeAnalysisRequestId) {
						return;
					}
					set({
						benefitVsSpecResult: message.result,
						benefitVsSpecAnalyzedText: pendingAnalysisText,
						isAnalyzingBenefitVsSpec: false,
					});
					return;
				}

				if (message.type === "opening-hook-result") {
					if (message.requestId !== activeAnalysisRequestId) {
						return;
					}
					set({
						openingHookResult: message.result,
						openingHookAnalyzedText: pendingAnalysisText,
						isAnalyzingOpeningHook: false,
					});
					return;
				}

				if (message.type === "tone-voice-result") {
					if (message.requestId !== activeAnalysisRequestId) {
						return;
					}
					set({
						toneVoiceResult: message.result,
						toneVoiceAnalyzedText: pendingAnalysisText,
						isAnalyzingToneVoice: false,
					});
					return;
				}

				if (message.type === "analysis-error") {
					if (message.requestId !== activeAnalysisRequestId) {
						return;
					}
					set({
						isAnalyzingSpam: false,
						isAnalyzingBenefitVsSpec: false,
						isAnalyzingOpeningHook: false,
						isAnalyzingToneVoice: false,
					});
				}
			};

			const ensureSubscribed = () => {
				const client = getNliWorkerClient();
				if (subscribedClientRef !== client) {
					if (unsubscribeWorker !== null) {
						unsubscribeWorker();
					}
					unsubscribeWorker = client.subscribe(handleWorkerMessage);
					subscribedClientRef = client;
				}
				return client;
			};

			return {
				copyText: "",
				copyDoc: null,
				targetTone: loadTargetTonePreference(),
				theme: loadThemePreference(),
				uiLanguage: loadUiLanguagePreference(),
				workerStatus: "downloading",
				workerProgress: 0,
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
				setCopyText: (text: string) => {
					set({
						copyText: text,
						copyDoc: text.length > 0 ? plainTextToTipTapDoc(text) : null,
					});
				},
				setCopyContent: (text: string, doc: JSONContent | null) => {
					set({
						copyText: text,
						copyDoc: text.length > 0 && isValidProseMirrorDoc(doc) ? doc : null,
					});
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
						const nextTheme: ThemeMode =
							state.theme === "light" ? "dark" : "light";
						saveThemePreference(nextTheme);
						return { theme: nextTheme };
					});
				},
				setUiLanguage: (language: UiLanguage) => {
					saveUiLanguagePreference(language);
					set({ uiLanguage: language });
				},
				initWorker: () => {
					if (get().workerStatus === "ready" || workerInitRequested) {
						return;
					}
					workerInitRequested = true;
					set({
						workerStatus: "downloading",
						workerProgress: 0,
						workerProgressFile: null,
						workerError: null,
					});
					const client = ensureSubscribed();
					client.init();
				},
				retryWorker: () => {
					workerInitRequested = true;
					set({
						workerStatus: "downloading",
						workerProgress: 0,
						workerProgressFile: null,
						workerError: null,
					});
					const client = ensureSubscribed();
					client.init();
				},
				analyzeWithWorker: (text: string, language: SupportedLanguage) => {
					if (text.trim().length === 0) {
						get().clearMlAnalysis();
						return;
					}
					if (get().workerStatus !== "ready") {
						return;
					}
					const client = ensureSubscribed();
					pendingAnalysisText = text;
					set({
						isAnalyzingSpam: true,
						isAnalyzingBenefitVsSpec: true,
						isAnalyzingOpeningHook: true,
						isAnalyzingToneVoice: true,
					});
					activeAnalysisRequestId = client.analyze(text, language);
				},
				clearMlAnalysis: () => {
					const client = ensureSubscribed();
					client.cancelPending();
					activeAnalysisRequestId = 0;
					pendingAnalysisText = null;
					set({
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
				},
			};
		},
		{
			name: EDITOR_CONTENT_STORAGE_KEY,
			storage: createJSONStorage<PersistedEditorSlice>(
				() => safeEditorStateStorage,
			),
			partialize: (state): PersistedEditorSlice => ({
				copyDoc: state.copyDoc,
				copyText: state.copyText,
			}),
			merge: (persistedState, currentState) => {
				const candidate =
					typeof persistedState === "object" && persistedState !== null
						? (persistedState as { copyDoc?: unknown; copyText?: unknown })
						: null;

				const restoredDoc = isValidProseMirrorDoc(candidate?.copyDoc)
					? candidate.copyDoc
					: null;
				const restoredText =
					typeof candidate?.copyText === "string" ? candidate.copyText : "";

				return {
					...currentState,
					copyDoc: restoredDoc,
					copyText: restoredText,
				};
			},
		},
	),
);
