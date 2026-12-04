import { render, screen, fireEvent } from "@testing-library/react";
import { MyLearningPath } from "../../../libs/feature/analysis/src/lib/components/student/MyLearningPath";

const mockQuery = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: { metrics: { getRecentCourseProgress: { useQuery: () => mockQuery() } } }
}));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			key === "Course_Analysis_Open"
				? `Analysis: ${values?.title}`
				: key === "Course_Progress_Label"
					? `Progress: ${values?.title}`
					: key === "Course_Lessons_Completed"
						? `${values?.completed}/${values?.total}`
						: key === "Course_Group_Page"
							? `Page ${values?.page}/${values?.total}`
							: key
	})
}));

const courses = Array.from({ length: 6 }, (_, index) => ({
	courseId: `${index}`,
	slug: `course-${index}`,
	title: `Course ${index}`,
	progress: 50,
	completedLessonCount: 1,
	lessonCount: 2
}));

describe("recent course progress", () => {
	it.each([0, 3, 5])("shows %i courses without navigation", count => {
		mockQuery.mockReturnValue({ data: courses.slice(0, count) });
		render(<MyLearningPath />);
		expect(screen.queryAllByRole("progressbar")).toHaveLength(count);
		expect(screen.queryByRole("button", { name: "Next_Course_Group" })).toBeNull();
		if (count === 0) expect(screen.getByText("Recent_Courses_Empty")).toBeTruthy();
		else expect(screen.getByText("Page 1/1")).toBeTruthy();
	});

	it("shows five courses and navigates to the remaining course and back", () => {
		mockQuery.mockReturnValue({ data: courses });
		render(<MyLearningPath />);
		expect(screen.getAllByRole("progressbar")).toHaveLength(5);
		expect(screen.getByText("Page 1/2")).toBeTruthy();
		expect(
			screen
				.getByRole("progressbar", { name: "Progress: Course 0" })
				.getAttribute("aria-valuenow")
		).toBe("50");
		expect(screen.getByRole("link", { name: "Analysis: Course 0" }).getAttribute("href")).toBe(
			"/learning-analytics/0"
		);
		expect(
			screen
				.getByRole("progressbar", { name: "Progress: Course 0" })
				.closest("a")
				?.getAttribute("href")
		).toBe("/learning-analytics/0");
		expect(screen.getAllByText("1/2")).toHaveLength(5);
		fireEvent.click(screen.getByRole("button", { name: "Next_Course_Group" }));
		expect(screen.getAllByRole("progressbar")).toHaveLength(1);
		expect(screen.getByText("Course 5")).toBeTruthy();
		expect(screen.getByText("Page 2/2")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Previous_Course_Group" }));
		expect(screen.getByText("Course 0")).toBeTruthy();
		expect(screen.getByText("Page 1/2")).toBeTruthy();
	});

	it.each([
		[{ isLoading: true }, "Recent_Courses_Loading"],
		[{ isError: true }, "Recent_Courses_Error"]
	])("displays a query state", (query, text) => {
		mockQuery.mockReturnValue(query);
		render(<MyLearningPath />);
		expect(screen.getByText(text)).toBeTruthy();
	});
});
