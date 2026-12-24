/**
 * Shared plain-text diagnostic match span returned by deterministic engine
 * metrics (Steps 3–7) to drive view-only editor hover highlights (Step 11).
 */
export interface DiagnosticMatch {
	readonly start: number;
	readonly end: number;
	readonly text: string;
	readonly metricId: string;
	readonly metricLabel: string;
	readonly reason: string;
}
