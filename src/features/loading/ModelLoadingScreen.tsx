import { getUiTranslations } from "../../services/i18n";
import { useAppStore } from "../../store/useAppStore";
import type { WorkerInitStatus } from "../../workers/nliProtocol";

interface ModelLoadingScreenProps {
	readonly status: Exclude<WorkerInitStatus, "ready">;
	readonly progress: number;
	readonly file: string | null;
	readonly errorMessage: string | null;
	readonly onRetry: () => void;
}

export function ModelLoadingScreen({
	status,
	progress,
	file,
	errorMessage,
	onRetry,
}: ModelLoadingScreenProps) {
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const t = getUiTranslations(uiLanguage);
	const safeProgress = Math.max(0, Math.min(100, Math.round(progress)));

	return (
		<div
			data-testid="model-loading-screen"
			className="flex min-h-screen flex-col items-center justify-center bg-page px-6 py-12 text-ink"
		>
			<div className="w-full max-w-md rounded-xl border-2 border-line-strong bg-panel p-6 sm:p-8">
				<div className="flex items-center gap-2.5">
					<span
						aria-hidden="true"
						className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
					/>
					<h1 className="text-xl font-bold tracking-tight text-brand">
						analyze-text
					</h1>
				</div>

				<p className="mt-2 text-sm text-ink-secondary">{t.loading.subtitle}</p>

				{status === "downloading" ? (
					<div className="mt-6 flex flex-col gap-2.5">
						<div className="flex items-center justify-between text-xs font-semibold">
							<span className="text-ink-secondary">
								{t.loading.downloadingLabel}
							</span>
							<span data-testid="model-loading-progress" className="text-ink">
								{safeProgress}%
							</span>
						</div>

						<div
							role="progressbar"
							aria-label={t.loading.progressAriaLabel}
							aria-valuenow={safeProgress}
							aria-valuemin={0}
							aria-valuemax={100}
							className="h-2.5 w-full overflow-hidden rounded-full border border-line bg-subtle"
						>
							<div
								className="h-full rounded-full bg-accent transition-all duration-200"
								style={{ width: `${safeProgress}%` }}
							/>
						</div>

						{file !== null ? (
							<p className="truncate text-xs text-ink-muted">{file}</p>
						) : null}

						<p className="mt-2 text-xs text-ink-muted">
							{t.loading.privacyNote}
						</p>
					</div>
				) : (
					<div className="mt-6 flex flex-col gap-4">
						<div
							role="alert"
							className="rounded-lg border border-accent bg-accent-soft p-3.5 text-xs text-ink"
						>
							<p className="font-semibold">{t.loading.errorHeading}</p>
							<p className="mt-1 text-ink-secondary">
								{errorMessage ?? t.loading.defaultError}
							</p>
						</div>

						<button
							type="button"
							onClick={onRetry}
							className="inline-flex items-center justify-center rounded-lg border border-accent bg-accent px-4 py-2 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring"
						>
							{t.loading.retryButton}
						</button>
					</div>
				)}
			</div>
		</div>
	);
}
