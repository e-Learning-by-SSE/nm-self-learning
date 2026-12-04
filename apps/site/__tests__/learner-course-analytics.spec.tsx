import { render, screen, within } from "@testing-library/react";
import LearnerCourseAnalyticsPage from "../pages/learning-analytics/[courseId]";

let courseId = "a";
let sessionStatus = "authenticated";
const progress = jest.fn();
const time = jest.fn();
const daily = jest.fn();
const quiz = jest.fn();
const courseLink = jest.fn();
const lessons = jest.fn();
jest.mock("next/router", () => ({ useRouter: () => ({ query: { courseId }, isReady: true }) }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ status: sessionStatus }) }));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({
		i18n: { language: "en" },
		t: (key: string, values?: Record<string, unknown>) =>
			key === "Course_Analysis_Title"
				? `Analysis: ${values?.title}`
				: key === "Course_Lessons_Completed"
					? `${values?.completed}/${values?.total}`
					: key === "Course_Time_Minutes"
						? `${values?.minutes} min`
						: key
	})
}));
jest.mock("@self-learning/analysis", () => ({
	LearningStatisticsNotice: () => <div>Statistics notice</div>,
	GeneralHeatmap: ({ courseId }: { courseId: string }) => <div>Heatmap: {courseId}</div>
}));
jest.mock("@self-learning/api", () => ({ withTranslations: () => jest.fn() }));
jest.mock("@self-learning/api-client", () => ({
	trpc: {
		metrics: {
			getRecentCourseProgress: { useQuery: () => progress() },
			getLearnerCourseLink: { useQuery: () => courseLink() },
			getCourseLessonAnalytics: {
				useQuery: (input: unknown, options: unknown) => lessons(input, options)
			},
			getCourseLearningTimes: { useQuery: () => time() },
			getStudentMetric_DailyLearningTimeByCourse: { useQuery: () => daily() },
			getCourseQuizResults: { useQuery: (input: unknown) => quiz(input) }
		}
	}
}));

beforeEach(() => {
	courseId = "a";
	sessionStatus = "authenticated";
	courseLink.mockReturnValue({ data: null });
	lessons.mockReturnValue({
		data: [
			{
				title: "Chapter one",
				lessons: [
					{
						lessonId: "one",
						courseSlug: "alpha course",
						slug: "unit one",
						title: "Unit one",
						completed: true,
						hasEvents: true,
						seconds: 120,
						correctAnswers: 3,
						wrongAnswers: 1
					}
				]
			},
			{
				title: "Chapter two",
				lessons: [
					{
						lessonId: "two",
						courseSlug: "alpha course",
						slug: "unit-two",
						title: "Unit two",
						completed: false,
						hasEvents: false,
						seconds: null,
						correctAnswers: 0,
						wrongAnswers: 0
					}
				]
			}
		]
	});
	progress.mockReturnValue({
		data: [
			{
				courseId: "a",
				title: "Alpha",
				slug: "alpha course",
				progress: 50,
				completedLessonCount: 1,
				lessonCount: 2
			}
		]
	});
	time.mockReturnValue({ data: [{ courseId: "a", title: "Alpha", seconds: 120 }] });
	daily.mockReturnValue({
		data: [
			{ courseId: "a", day: new Date("2026-01-02T00:00:00Z"), timeSeconds: 60 },
			{ courseId: "b", day: new Date("2026-01-03T00:00:00Z"), timeSeconds: 600 }
		]
	});
	quiz.mockReturnValue({ data: { correctAnswers: 3, wrongAnswers: 1 } });
});

test("shows only the selected course's progress, time, daily activity and quiz results", () => {
	render(<LearnerCourseAnalyticsPage />);
	expect(screen.getByText("Analysis: Alpha")).toBeTruthy();
	expect(screen.getByText("Heatmap: a")).toBeTruthy();
	expect(quiz).toHaveBeenLastCalledWith({ courseId: "a" });
	expect(lessons).toHaveBeenLastCalledWith(
		{ courseId: "a" },
		{ enabled: true, staleTime: 0, refetchOnMount: "always" }
	);
	expect(screen.getByRole("link", { name: "Analysis: Alpha" }).getAttribute("href")).toBe(
		"/courses/alpha%20course"
	);
	expect(screen.getByText("50%")).toBeTruthy();
	expect(screen.getByText("1/2")).toBeTruthy();
	expect(screen.getAllByText("2 min")).toHaveLength(2);
	expect(screen.getByText("Jan 2, 2026")).toBeTruthy();
	expect(screen.getByRole("list", { name: "Course_Analysis_Activity" }).tabIndex).toBe(0);
	expect(screen.queryByText("Jan 3, 2026")).toBeNull();
	const table = screen.getByRole("table");
	expect(within(table).getByRole("rowheader", { name: "Chapter one" })).toBeTruthy();
	expect(within(table).getByRole("rowheader", { name: "Chapter two" })).toBeTruthy();
	expect(within(table).getByRole("link", { name: "Unit one" }).getAttribute("href")).toBe(
		"/courses/alpha%20course/unit%20one"
	);
	expect(within(table).getByText("75%")).toBeTruthy();
	expect(
		within(within(table).getByRole("row", { name: /Unit one/ })).getByText("completed")
	).toBeTruthy();
	expect(
		within(within(table).getByRole("row", { name: /Unit two/ })).getByText(
			"Course_Analysis_Not_Completed"
		)
	).toBeTruthy();
	expect(within(table).getAllByText("Course_Analysis_Unavailable")).toHaveLength(2);
	const section = screen.getByRole("region", { name: "Course_Analysis_Quiz" });
	expect(within(section).getByText("4")).toBeTruthy();
	expect(within(section).getByText("75%")).toBeTruthy();
});

test("shows missing data for a course with activity but no enrollment", () => {
	progress.mockReturnValue({ data: [] });
	time.mockReturnValue({ data: [] });
	courseLink.mockReturnValue({ data: { slug: "historical-course" } });
	daily.mockReturnValue({
		data: [
			{
				courseId: "a",
				courseTitle: "Alpha",
				day: new Date("2026-01-02T00:00:00Z"),
				timeSeconds: 0
			}
		]
	});
	quiz.mockReturnValue({ data: { correctAnswers: 0, wrongAnswers: 0 } });
	render(<LearnerCourseAnalyticsPage />);
	expect(screen.getByText("Analysis: Alpha")).toBeTruthy();
	expect(screen.getByRole("link", { name: "Analysis: Alpha" }).getAttribute("href")).toBe(
		"/courses/historical-course"
	);
	expect(screen.getByText("Course_Analysis_Progress_Unavailable")).toBeTruthy();
	expect(
		within(screen.getByRole("region", { name: "Course_Analysis_Time" })).getByText(
			"Course_Analysis_Unavailable"
		)
	).toBeTruthy();
	expect(screen.getByText("Course_Analysis_Quiz_Empty")).toBeTruthy();
});

test("shows an unknown course and loading and error states", () => {
	courseId = "unknown";
	const { rerender } = render(<LearnerCourseAnalyticsPage />);
	expect(screen.getByText("Course_Not_Found")).toBeTruthy();
	progress.mockReturnValue({ isLoading: true });
	rerender(<LearnerCourseAnalyticsPage />);
	expect(screen.getByRole("status")).toBeTruthy();
	progress.mockReturnValue({ isError: true });
	rerender(<LearnerCourseAnalyticsPage />);
	expect(screen.getByRole("alert")).toBeTruthy();
});

test("refreshes the table before showing cached completion statuses", () => {
	lessons.mockReturnValue({
		isFetching: true,
		data: [{ title: "Cached", lessons: [{ lessonId: "a", title: "Old unit" }] }]
	});
	render(<LearnerCourseAnalyticsPage />);
	expect(screen.queryByText("Old unit")).toBeNull();
	expect(screen.getByRole("status")).toBeTruthy();
});

test("hides the unit table when no lesson events are available", () => {
	lessons.mockReturnValue({ data: [{ title: "Chapter", lessons: [{ hasEvents: false }] }] });
	render(<LearnerCourseAnalyticsPage />);
	expect(screen.queryByRole("table")).toBeNull();
	expect(screen.getByText("Course_Analysis_Units_No_Statistics")).toBeTruthy();
	expect(screen.queryByText("Course_Analysis_Units_Note")).toBeNull();
});
