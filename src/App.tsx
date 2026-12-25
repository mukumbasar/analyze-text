import { useEffect, useMemo, useRef } from "react";
import { SPAM_ML_DEBOUNCE_MS } from "./engine/spam";
import { detectLanguage } from "./engine/textHelpers";
import { CopyEditorPanel } from "./features/editor/CopyEditorPanel";
import { Footer } from "./features/footer/Footer";
import { Header } from "./features/header/Header";
import { ModelLoadingScreen } from "./features/loading/ModelLoadingScreen";
import { ParametersPanel } from "./features/parameters/ParametersPanel";
import { debounce } from "./services/debounce";
import { useAppStore } from "./store/useAppStore";

function App() {
	const theme = useAppStore((state) => state.theme);
	const uiLanguage = useAppStore((state) => state.uiLanguage);
	const copyText = useAppStore((state) => state.copyText);
	const workerStatus = useAppStore((state) => state.workerStatus);
	const workerProgress = useAppStore((state) => state.workerProgress);
	const workerProgressFile = useAppStore((state) => state.workerProgressFile);
	const workerError = useAppStore((state) => state.workerError);
	const initWorker = useAppStore((state) => state.initWorker);
	const retryWorker = useAppStore((state) => state.retryWorker);
	const analyzeWithWorker = useAppStore((state) => state.analyzeWithWorker);
	const clearMlAnalysis = useAppStore((state) => state.clearMlAnalysis);

	const hasRunInitialMlRef = useRef(false);

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
	}, [theme]);

	useEffect(() => {
		document.documentElement.lang = uiLanguage;
	}, [uiLanguage]);

	useEffect(() => {
		initWorker();
	}, [initWorker]);

	const debouncedAnalyzeMl = useMemo(
		() =>
			debounce((text: string) => {
				analyzeWithWorker(text, detectLanguage(text));
			}, SPAM_ML_DEBOUNCE_MS),
		[analyzeWithWorker],
	);

	useEffect(() => {
		return () => {
			debouncedAnalyzeMl.cancel();
		};
	}, [debouncedAnalyzeMl]);

	useEffect(() => {
		if (workerStatus !== "ready") {
			hasRunInitialMlRef.current = false;
			debouncedAnalyzeMl.cancel();
			return;
		}

		if (copyText.trim().length === 0) {
			hasRunInitialMlRef.current = true;
			debouncedAnalyzeMl.cancel();
			clearMlAnalysis();
			return;
		}

		// Run immediately once when the worker becomes ready with restored content;
		// debounce subsequent typing updates (~500ms).
		if (!hasRunInitialMlRef.current) {
			hasRunInitialMlRef.current = true;
			debouncedAnalyzeMl.cancel();
			analyzeWithWorker(copyText, detectLanguage(copyText));
			return;
		}

		debouncedAnalyzeMl(copyText);
	}, [
		workerStatus,
		copyText,
		analyzeWithWorker,
		clearMlAnalysis,
		debouncedAnalyzeMl,
	]);

	if (workerStatus !== "ready") {
		return (
			<ModelLoadingScreen
				status={workerStatus}
				progress={workerProgress}
				file={workerProgressFile}
				errorMessage={workerError}
				onRetry={retryWorker}
			/>
		);
	}

	return (
		<div className="flex min-h-screen flex-col bg-page text-ink lg:h-screen lg:overflow-hidden">
			<Header />

			<main className="mx-auto grid w-full max-w-[1600px] min-h-0 flex-1 grid-cols-1 lg:grid-cols-2 lg:overflow-hidden">
				<CopyEditorPanel />
				<ParametersPanel />
			</main>

			<Footer />
		</div>
	);
}

export default App;
