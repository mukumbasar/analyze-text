// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "./App";
import { COPY_METRICS } from "./features/parameters/ParametersPanel";
import { useAppStore } from "./store/useAppStore";

function resetStore() {
	localStorage.clear();
	document.documentElement.removeAttribute("data-theme");
	useAppStore.setState({
		copyText: "",
		targetTone: "Casual",
		theme: "light",
	});
}

describe("App shell", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders header, split workspace with 7 metrics, bottom Tone panel, and disclaimer footer", () => {
		render(<App />);

		expect(
			screen.getByRole("heading", { level: 1, name: "analyze-text" }),
		).toBeInTheDocument();
		expect(
			screen.getByText(/Real-time copywriting and tone diagnostics/i),
		).toBeInTheDocument();

		// Left editor section
		expect(screen.getByTestId("reading-time-slot")).toBeInTheDocument();
		expect(
			screen.getByRole("textbox", { name: "Copy editor" }),
		).toBeInTheDocument();

		// Right parameters section: all 7 metrics + bottom Tone Alignment panel
		const metricsGrid = screen.getByTestId("metrics-grid");
		expect(metricsGrid.children).toHaveLength(7);
		for (const metric of COPY_METRICS) {
			expect(screen.getByTestId(`metric-card-${metric.id}`)).toHaveTextContent(
				metric.label,
			);
		}

		expect(screen.getByTestId("tone-alignment-panel")).toBeInTheDocument();
		expect(screen.getByTestId("tone-target-badge")).toHaveTextContent(
			"Target: Casual",
		);

		// Bottom disclaimer footer
		expect(screen.getByRole("contentinfo")).toHaveTextContent(
			/automated heuristic and ML predictions/i,
		);
		expect(screen.getByRole("contentinfo")).toHaveTextContent(
			/solely responsible for the copy/i,
		);
	});

	it("toggles between light and dark themes and updates document data-theme", async () => {
		const user = userEvent.setup();
		render(<App />);

		expect(document.documentElement.dataset.theme).toBe("light");

		const toggleButton = screen.getByRole("button", {
			name: "Switch to dark theme",
		});
		await user.click(toggleButton);

		expect(useAppStore.getState().theme).toBe("dark");
		expect(document.documentElement.dataset.theme).toBe("dark");
		expect(localStorage.getItem("analyze-text:theme")).toBe("dark");

		const lightButton = screen.getByRole("button", {
			name: "Switch to light theme",
		});
		await user.click(lightButton);

		expect(useAppStore.getState().theme).toBe("light");
		expect(document.documentElement.dataset.theme).toBe("light");
		expect(localStorage.getItem("analyze-text:theme")).toBe("light");
	});

	it("synchronizes Target Tone Profile dropdown changes with the bottom Tone Alignment panel", async () => {
		const user = userEvent.setup();
		render(<App />);

		const dropdown = screen.getByRole("combobox", {
			name: "Target Tone Profile",
		});
		await user.selectOptions(dropdown, "Sales");

		expect(screen.getByTestId("tone-target-badge")).toHaveTextContent(
			"Target: Sales",
		);
	});
});
