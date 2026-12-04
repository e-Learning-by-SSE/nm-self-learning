import { render, screen, within } from "@testing-library/react";
import { TimeAllocation } from "../../../libs/feature/analysis/src/lib/components/student/TimeAllocation";

const mockQuery = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: { metrics: { getCourseLearningTimes: { useQuery: () => mockQuery() } } }
}));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => {
			if (key === "Course_Analysis_Open") return `Analysis: ${values?.title}`;
			if (key === "Course_Time_Hours_Minutes") return `${values?.hours}h ${values?.minutes}m`;
			if (key === "Course_Time_Minutes") return `${values?.minutes}m`;
			return key;
		}
	})
}));

describe("course learning time chart", () => {
	it("shows linked course names and durations in an accessible list", () => {
		mockQuery.mockReturnValue({
			data: [
				{ courseId: "a", slug: "first-course", title: "First", seconds: 5400 },
				{ courseId: "b", slug: "second-course", title: "Second", seconds: 120 }
			]
		});
		render(<TimeAllocation />);
		const list = screen.getByRole("list", { name: "timeAllocationTitle" });
		expect(
			within(list).getByRole("link", { name: "Analysis: First" }).getAttribute("href")
		).toBe("/learning-analytics/a");
		expect(
			within(list)
				.getByRole("link", { name: "Analysis: First" })
				.querySelector("[aria-hidden=true]")
		).toBeTruthy();
		expect(within(list).getByText("1h 30m")).toBeTruthy();
		expect(within(list).getByText("2m")).toBeTruthy();
		expect(screen.getByText("Course_Time_Estimate_Note")).toBeTruthy();
	});
	it.each([
		[{ isLoading: true }, "loading"],
		[{ isError: true }, "Course_Time_Error"],
		[{ data: [] }, "noDataAvailable"]
	])("displays query state", (query, label) => {
		mockQuery.mockReturnValue(query);
		render(<TimeAllocation />);
		expect(screen.getByText(label)).toBeTruthy();
	});
});
