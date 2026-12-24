import { tokenizeWords } from "./textHelpers";

export const DEFAULT_READING_WPM = 200;

export interface ReadingTimeResult {
	readonly wordCount: number;
	readonly minutes: number;
	readonly display: string;
}

export function estimateReadingTime(
	text: string,
	wordsPerMinute: number = DEFAULT_READING_WPM,
): ReadingTimeResult {
	const safeWpm =
		Number.isFinite(wordsPerMinute) && wordsPerMinute > 0
			? wordsPerMinute
			: DEFAULT_READING_WPM;

	const wordCount = tokenizeWords(text).length;

	if (wordCount === 0) {
		return {
			wordCount: 0,
			minutes: 0,
			display: "0 min",
		};
	}

	const rawMinutes = wordCount / safeWpm;

	if (rawMinutes < 1) {
		return {
			wordCount,
			minutes: 1,
			display: "< 1 min",
		};
	}

	const minutes = Math.round(rawMinutes);
	return {
		wordCount,
		minutes,
		display: `${minutes} min`,
	};
}
