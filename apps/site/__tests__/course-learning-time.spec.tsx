import { render, screen, within } from "@testing-library/react";
import { TimeAllocation } from "../../../libs/feature/analysis/src/lib/components/student/TimeAllocation";

const mockQuery = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: { metrics: { getCourseLearningTimes: { useQuery: () => mockQuery() } } }
}));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) => {
			if (key === "Course_Time_Hours_Minutes") return `${values?.hours}h ${values?.minutes}m`;
			if (key === "Course_Time_Minutes") return `${values?.minutes}m`;
			return key;
		}
	})
}));

describe("course learning time chart", () => {
	it("shows course names, durations and a scrollable accessible list", () => {
		mockQuery.mockReturnValue({
			data: [
				{ courseId: "a", title: "First", seconds: 5400 },
				{ courseId: "b", title: "Second", seconds: 120 }
			]
		});
		render(<TimeAllocation />);
		const list = screen.getByRole("list", { name: "timeAllocationTitle" });
		expect(list.className).toContain("overflow-y-auto");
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
