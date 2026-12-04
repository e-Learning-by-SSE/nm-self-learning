import { database } from "@self-learning/database/server";
import { getCourseData } from "@self-learning/course";
import { getCourseLessonAnalytics } from "./course-lesson-analytics";

jest.mock("@self-learning/course", () => ({ getCourseData: jest.fn() }));
jest.mock("@self-learning/database/server", () => ({
	database: {
		enrollment: { findFirst: jest.fn() },
		eventLog: { findFirst: jest.fn(), findMany: jest.fn() },
		startedLesson: { findFirst: jest.fn() },
		course: { findUnique: jest.fn() },
		lesson: { findMany: jest.fn() },
		completedLesson: { findMany: jest.fn() }
	}
}));

const event = (resourceId: string, type: string, payload: unknown) => ({
	courseId: "course",
	resourceId,
	type,
	payload,
	createdAt: new Date(0)
});

beforeEach(() => {
	jest.clearAllMocks();
	(database.enrollment.findFirst as jest.Mock).mockResolvedValue({ id: "enrollment" });
	(database.eventLog.findFirst as jest.Mock).mockResolvedValue(null);
	(database.startedLesson.findFirst as jest.Mock).mockResolvedValue(null);
	(database.course.findUnique as jest.Mock).mockResolvedValue({ slug: "course-slug" });
	(getCourseData as jest.Mock).mockResolvedValue({
		content: [
			{ title: "First", content: [{ lessonId: "b" }] },
			{ title: "Second", content: [{ lessonId: "a" }] }
		]
	});
	(database.lesson.findMany as jest.Mock).mockResolvedValue([
		{ lessonId: "a", title: "A", slug: "a" },
		{ lessonId: "b", title: "B", slug: "b" }
	]);
	(database.completedLesson.findMany as jest.Mock).mockResolvedValue([{ lessonId: "a" }]);
	(database.eventLog.findMany as jest.Mock).mockResolvedValue([
		event("a", "LESSON_LEARNING_SUBMIT", {
			lessonAttemptId: "attempt",
			effectiveTimeLearned: 90
		}),
		event("a", "LESSON_QUIZ_SUBMISSION", { solved: false }),
		event("a", "LESSON_QUIZ_SUBMISSION", { solved: true })
	]);
});

test("returns the personal outline in order with per-unit time and quiz attempts", async () => {
	const result = await getCourseLessonAnalytics("alice", "course");
	expect(result).toEqual([
		{
			title: "First",
			lessons: [
				{
					lessonId: "b",
					title: "B",
					slug: "b",
					courseSlug: "course-slug",
					completed: false,
					hasEvents: false,
					seconds: null,
					correctAnswers: 0,
					wrongAnswers: 0
				}
			]
		},
		{
			title: "Second",
			lessons: [
				{
					lessonId: "a",
					title: "A",
					slug: "a",
					courseSlug: "course-slug",
					completed: true,
					hasEvents: true,
					seconds: 90,
					correctAnswers: 1,
					wrongAnswers: 1
				}
			]
		}
	]);
	expect(database.completedLesson.findMany).toHaveBeenCalledWith({
		where: { username: "alice", lessonId: { in: ["b", "a"] } },
		select: { lessonId: true },
		distinct: ["lessonId"]
	});
	expect(getCourseData).toHaveBeenCalledWith("course-slug", "alice");
	expect(database.eventLog.findMany).toHaveBeenCalledWith(
		expect.objectContaining({
			where: {
				username: "alice",
				courseId: "course",
				resourceId: { in: ["b", "a"] },
				type: { startsWith: "LESSON_" }
			}
		})
	);
});

test("does not reveal a course without the learner's enrollment or activity", async () => {
	(database.enrollment.findFirst as jest.Mock).mockResolvedValue(null);
	expect(await getCourseLessonAnalytics("alice", "other")).toEqual([]);
	expect(database.course.findUnique).not.toHaveBeenCalled();
});
