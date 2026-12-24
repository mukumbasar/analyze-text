import { useEffect } from "react";
import { CopyEditorPanel } from "./features/editor/CopyEditorPanel";
import { Footer } from "./features/footer/Footer";
import { Header } from "./features/header/Header";
import { ParametersPanel } from "./features/parameters/ParametersPanel";
import { useAppStore } from "./store/useAppStore";

function App() {
	const theme = useAppStore((state) => state.theme);

	useEffect(() => {
		document.documentElement.dataset.theme = theme;
	}, [theme]);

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
