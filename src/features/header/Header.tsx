import { getUiTranslations } from "../../services/i18n";
import { useAppStore } from "../../store/useAppStore";

export function Header() {
	const theme = useAppStore((state) => state.theme);
	const toggleTheme = useAppStore((state) => state.toggleTheme);
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const setUiLanguage = useAppStore((state) => state.setUiLanguage);
	const isDark = theme === "dark";
	const t = getUiTranslations(uiLanguage);

	return (
		<header className="w-full shrink-0 border-b border-line-strong bg-header px-4 py-3.5 sm:px-6">
			<div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-4">
				<div className="flex flex-col">
					<div className="flex items-center gap-2">
						<span
							aria-hidden="true"
							className="inline-block h-2.5 w-2.5 rounded-full bg-accent"
						/>
						<h1 className="text-lg font-bold tracking-tight text-brand sm:text-xl">
							analyze-text
						</h1>
					</div>
					<p className="mt-0.5 text-xs text-ink-secondary sm:text-sm">
						{t.header.subtitle}
					</p>
				</div>

				<div className="flex items-center gap-2">
					<fieldset
						aria-label={t.header.languageGroupLabel}
						data-testid="ui-language-switcher"
						className="m-0 inline-flex items-center overflow-hidden rounded-lg border border-line-strong bg-panel p-0.5 text-xs font-semibold sm:text-sm"
					>
						<button
							type="button"
							onClick={() => setUiLanguage("en")}
							aria-pressed={uiLanguage === "en"}
							aria-label={t.header.switchToEnglish}
							className={`rounded-md px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
								uiLanguage === "en"
									? "bg-accent text-on-accent"
									: "text-ink-secondary hover:text-ink"
							}`}
						>
							EN
						</button>
						<button
							type="button"
							onClick={() => setUiLanguage("tr")}
							aria-pressed={uiLanguage === "tr"}
							aria-label={t.header.switchToTurkish}
							className={`rounded-md px-2.5 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring ${
								uiLanguage === "tr"
									? "bg-accent text-on-accent"
									: "text-ink-secondary hover:text-ink"
							}`}
						>
							TR
						</button>
					</fieldset>

					<button
						type="button"
						onClick={toggleTheme}
						aria-pressed={isDark}
						aria-label={isDark ? t.header.switchToLight : t.header.switchToDark}
						className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-panel px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-ring sm:text-sm"
					>
						<span
							aria-hidden="true"
							className="inline-flex h-4 w-4 items-center justify-center text-accent-ink"
						>
							{isDark ? (
								<svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="2"
									className="h-4 w-4"
								>
									<title>{t.header.lightModeIcon}</title>
									<circle cx="12" cy="12" r="4" />
									<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
								</svg>
							) : (
								<svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="2"
									className="h-4 w-4"
								>
									<title>{t.header.darkModeIcon}</title>
									<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
								</svg>
							)}
						</span>
						<span>{isDark ? t.header.lightLabel : t.header.darkLabel}</span>
					</button>
				</div>
			</div>
		</header>
	);
}
