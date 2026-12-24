// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "../../store/useAppStore";
import { ParametersPanel } from "./ParametersPanel";

function resetStore() {
	localStorage.clear();
	useAppStore.setState({
		copyText: "",
		targetTone: "Casual",
		theme: "light",
	});
}

describe("ParametersPanel (Ego Ratio)", () => {
	beforeEach(() => {
		resetStore();
	});

	afterEach(() => {
		cleanup();
	});

	it("renders placeholder state for Ego Ratio when copy is empty", () => {
		render(<ParametersPanel />);

		const egoCard = screen.getByTestId("metric-card-ego-ratio");
		expect(egoCard).toHaveTextContent("Ego Ratio");
		expect(egoCard).toHaveTextContent("—");
		expect(egoCard).toHaveTextContent("Awaiting analysis");
	});

	it("updates the Ego Ratio card live for English and Turkish copy", () => {
		render(<ParametersPanel />);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("You save 3 hours a day while your team stays focused.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"0:2 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("I built my product myself because I trust my vision.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"I-heavy",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"5:0 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("We built our product because we love our roadmap.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"We-heavy",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"4:0 I/We:You",
		);

		act(() => {
			useAppStore
				.getState()
				.setCopyText("Siz ve ekibiniz için sürekli çalışıyoruz.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"You-led",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"1:2 I/We:You",
		);

		act(() => {
			useAppStore.getState().setCopyText("Fast tools for modern teams.");
		});
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"No pronouns",
		);
		expect(screen.getByTestId("metric-card-ego-ratio")).toHaveTextContent(
			"0:0 I/We:You",
		);
	});
});
