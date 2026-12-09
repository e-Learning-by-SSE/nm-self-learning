import { fireEvent, render, screen, within } from "@testing-library/react";
import { GeneralHeatmap } from "../../../libs/feature/analysis/src/lib/components/student/GeneralHeatmap";

const mockQuery = jest.fn();
const mockQuizQuery = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: {
		metrics: {
			getLearningActivity: { useQuery: (input: unknown) => mockQuery(input) },
			getQuizActivity: { useQuery: (input: unknown) => mockQuizQuery(input) }
		}
	}
}));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } })
}));

describe("learning activity distributions", () => {
	beforeEach(() => mockQuizQuery.mockReturnValue({}));
	it("switches to quiz success rates and distinguishes missing submissions from failures", () => {
		mockQuery.mockReturnValue({ data: [] });
		mockQuizQuery.mockReturnValue({
			data: [
				{ createdAt: new Date(2024, 0, 1, 10), solved: true },
				{ createdAt: new Date(2024, 0, 1, 10), solved: false },
				{ createdAt: new Date(2024, 1, 6, 15), solved: false }
			]
		});
		render(<GeneralHeatmap courseId="course-a" />);
		fireEvent.change(screen.getByLabelText("Activity_Metric_Label"), {
			target: { value: "quiz" }
		});
		const day = screen.getByRole("region", { name: "Activity_Distribution_Day" });
		expect(
			within(day).getByText("Activity_Period_Morning").parentElement?.textContent
		).toContain("50%");
		expect(
			within(day).getByText("Activity_Period_Afternoon").parentElement?.textContent
		).toContain("0%");
		expect(within(day).getByText("Activity_Period_Night").parentElement?.textContent).toContain(
			"—"
		);
		expect(mockQuizQuery).toHaveBeenLastCalledWith({ courseId: "course-a" });
	});
	it("groups local dates into day periods, weekdays and months and shows relative shares", () => {
		mockQuery.mockReturnValue({
			data: [
				{ start: new Date(2024, 0, 1, 10), end: new Date(2024, 0, 1, 10, 0, 1) },
				{ start: new Date(2024, 1, 6, 10), end: new Date(2024, 1, 6, 10, 0, 1) },
				{ start: new Date(2024, 0, 1, 11), end: new Date(2024, 0, 1, 11, 0, 1) }
			]
		});
		render(<GeneralHeatmap />);
		const day = screen.getByRole("region", { name: "Activity_Distribution_Day" });
		const week = screen.getByRole("region", { name: "Activity_Distribution_Week" });
		const year = screen.getByRole("region", { name: "Activity_Distribution_Year" });
		expect(
			within(day).getByText("Activity_Period_Morning").parentElement?.textContent
		).toContain("100%");
		expect(within(week).getByText("Mon").parentElement?.textContent).toContain("66.7%");
		expect(within(year).getByText("Feb").parentElement?.textContent).toContain("33.3%");
	});
	it("places the boundaries of each day period in the correct field", () => {
		mockQuery.mockReturnValue({
			data: [0, 5, 6, 11, 12, 14, 15, 17, 18, 21, 22, 23].map(hour => ({
				start: new Date(2024, 0, 1, hour),
				end: new Date(2024, 0, 1, hour, 0, 1)
			}))
		});
		render(<GeneralHeatmap />);
		const day = screen.getByRole("region", { name: "Activity_Distribution_Day" });
		expect(within(day).getByText("Activity_Period_Night").parentElement?.textContent).toContain(
			"33.3%"
		);
		for (const period of ["Morning", "Midday", "Afternoon", "Evening"]) {
			expect(
				within(day).getByText(`Activity_Period_${period}`).parentElement?.textContent
			).toContain("16.7%");
		}
	});
	it("requests activity for the selected course and shows a course-specific heading", () => {
		mockQuery.mockReturnValue({
			data: [{ start: new Date(2024, 0, 1, 10), end: new Date(2024, 0, 1, 10, 0, 1) }]
		});
		render(<GeneralHeatmap courseId="course-a" />);
		expect(mockQuery).toHaveBeenLastCalledWith({ courseId: "course-a" });
		expect(screen.getByText("Course_Activity_Distribution_Title")).toBeTruthy();
	});

	it.each([
		[{ isLoading: true }, "loading"],
		[{ isError: true }, "Activity_Distribution_Error"],
		[{ data: [] }, "Activity_Distribution_Empty"]
	])("displays query state", (query, label) => {
		mockQuery.mockReturnValue(query);
		render(<GeneralHeatmap />);
		expect(screen.getByText(label)).toBeTruthy();
	});
});
