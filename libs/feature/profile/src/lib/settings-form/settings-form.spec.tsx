import { render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { FeatureSettingsForm } from "@self-learning/profile";
import userEvent from "@testing-library/user-event";

describe("FeatureSettingsForm", () => {
	it("should turn on both settings when statistics is turned on", async () => {
		const onChange = jest.fn();
		const initialState = {
			learningDiary: false,
			learningStatistics: false
		};
		render(<FeatureSettingsForm featureSettings={initialState} onChange={onChange} />);
		const toggle = screen.getByTestId("ltb-toggle");
		await userEvent.click(toggle);

		await waitFor(() => {
			expect(onChange).toHaveBeenCalledWith({
				learningDiary: true,
				learningStatistics: true
			});
		});
	});

	it("should turn off learning diary when statistics is turned off", async () => {
		const onChange = jest.fn();
		const initialState = {
			learningDiary: true,
			learningStatistics: true
		};
		render(<FeatureSettingsForm featureSettings={initialState} onChange={onChange} />);

		const statisticsCheckbox = screen.getByTestId("statistics-toggle");
		await userEvent.click(statisticsCheckbox);
		expect(onChange).not.toHaveBeenCalled();
		await userEvent.click(screen.getByTestId("dialog-cancel-button"));
		expect(onChange).not.toHaveBeenCalled();
		expect(statisticsCheckbox).toHaveAttribute("aria-checked", "true");

		await userEvent.click(statisticsCheckbox);
		await userEvent.click(screen.getByRole("button", { name: /Disable_Statistics_Confirm/i }));

		await waitFor(() => {
			expect(onChange).toHaveBeenCalledWith({
				learningDiary: false,
				learningStatistics: false
			});
		});
	});
});
