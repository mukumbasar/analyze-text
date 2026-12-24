import { useMemo } from "react";
import { analyzeEgoRatio, EGO_METRIC_ID } from "../../engine/egoRatio";
import { TARGET_TONE_PROFILES } from "../../services/preferences";
import { useAppStore } from "../../store/useAppStore";

interface CopyMetricDescriptor {
	readonly id: string;
	readonly label: string;
}

export const COPY_METRICS: readonly CopyMetricDescriptor[] = [
	{ id: "ego-ratio", label: "Ego Ratio" },
	{ id: "authority", label: "Authority" },
	{ id: "passive-voice", label: "Passive Voice" },
	{ id: "sensory-concrete", label: "Sensory & Concrete" },
	{ id: "spam", label: "Spam" },
	{ id: "benefit-vs-spec", label: "Benefit vs. Spec" },
	{ id: "opening-hook", label: "Opening Hook" },
] as const;

export function ParametersPanel() {
	const copyText = useAppStore((state) => state.copyText);
	const targetTone = useAppStore((state) => state.targetTone);

	const hasCopy = copyText.trim().length > 0;
	const egoRatio = useMemo(
		() => (hasCopy ? analyzeEgoRatio(copyText) : null),
		[copyText, hasCopy],
	);

	return (
		<section
			aria-label="Copy diagnostics parameters"
			className="flex min-h-0 flex-col justify-between gap-5 bg-page p-4 sm:p-5 lg:h-full lg:overflow-y-auto"
		>
			<div className="flex flex-col gap-3">
				<div className="flex items-center justify-between">
					<h2 className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
						Copy Metrics
					</h2>
					<span className="text-xs text-ink-muted">7 parameters</span>
				</div>

				<div
					data-testid="metrics-grid"
					className="grid auto-rows-fr grid-cols-1 gap-3 sm:grid-cols-2"
				>
					{COPY_METRICS.map((metric) => {
						const isEgoMetric = metric.id === EGO_METRIC_ID;
						const verdict =
							isEgoMetric && egoRatio !== null ? egoRatio.verdict : "—";
						const stat =
							isEgoMetric && egoRatio !== null
								? egoRatio.statDisplay
								: "Awaiting analysis";
						const highlightAttention =
							isEgoMetric &&
							(egoRatio?.verdict === "I-heavy" ||
								egoRatio?.verdict === "We-heavy");

						return (
							<article
								key={metric.id}
								data-testid={`metric-card-${metric.id}`}
								className={`flex min-h-[5.5rem] flex-col justify-between rounded-lg border bg-panel p-3.5 ${
									highlightAttention ? "border-accent" : "border-line"
								}`}
							>
								<div className="flex items-center justify-between gap-2">
									<h3 className="text-xs font-semibold tracking-wide text-ink-secondary">
										{metric.label}
									</h3>
									{highlightAttention ? (
										<span
											aria-hidden="true"
											className="inline-block h-2 w-2 rounded-full bg-accent"
										/>
									) : null}
								</div>
								<div className="mt-2 flex flex-col">
									<p className="text-base font-bold text-ink">{verdict}</p>
									<p className="text-xs text-ink-muted">{stat}</p>
								</div>
							</article>
						);
					})}
				</div>
			</div>

			<section
				aria-label="Tone Alignment"
				data-testid="tone-alignment-panel"
				className="mt-auto w-full rounded-xl border-2 border-line-tone bg-tone p-4 sm:p-5"
			>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<div className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
						/>
						<h2 className="text-sm font-bold tracking-wide text-brand uppercase">
							Tone Alignment
						</h2>
					</div>

					<span
						data-testid="tone-target-badge"
						className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-badge px-3 py-1 text-xs font-semibold text-on-badge"
					>
						<span
							aria-hidden="true"
							className="inline-block h-1.5 w-1.5 rounded-full bg-accent"
						/>
						Target: {targetTone}
					</span>
				</div>

				<div className="mt-3 flex flex-col gap-1">
					<p className="text-xl font-bold text-ink">—</p>
					<p className="text-xs text-ink-secondary">
						Tone synthesis across all 7 copy metrics will appear here.
					</p>
				</div>

				<div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
					{TARGET_TONE_PROFILES.map((profile) => {
						const isSelected = profile === targetTone;
						return (
							<div
								key={profile}
								className={`flex flex-col rounded-lg border px-3 py-2 ${
									isSelected
										? "border-accent bg-accent-soft"
										: "border-line bg-tone-slot"
								}`}
							>
								<span
									className={`text-xs font-semibold ${
										isSelected ? "text-accent-ink" : "text-ink-secondary"
									}`}
								>
									{profile}
								</span>
								<span className="mt-0.5 text-xs font-medium text-ink-muted">
									—
								</span>
							</div>
						);
					})}
				</div>
			</section>
		</section>
	);
}
