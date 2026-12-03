import { database } from "@self-learning/database/server";
import { calculateCourseLearningTimes, getCourseLearningTimes } from "./course-learning-time";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() }, course: { findMany: jest.fn() } }
}));

function event(
	courseId: string,
	minute: number,
	type: string,
	payload: unknown = {},
	resourceId = "lesson"
) {
	return { courseId, resourceId, type, payload, createdAt: new Date(minute * 60000) };
}

describe("course learning time", () => {
	it("uses the largest submitted duration once, without counting related events twice", () => {
		const events = [
			event("a", 0, "LESSON_OPEN", { lessonAttemptId: "one" }),
			event("a", 5, "LESSON_VIDEO_PLAY"),
			event("a", 10, "LESSON_LEARNING_SUBMIT", {
				lessonAttemptId: "one",
				effectiveTimeLearned: 200
			}),
			event("a", 11, "LESSON_LEARNING_SUBMIT", {
				lessonAttemptId: "one",
				effectiveTimeLearned: 300
			}),
			event("a", 12, "LESSON_EXIT", { lessonAttemptId: "one" })
		];
		expect(calculateCourseLearningTimes(events).get("a")).toBe(300);
	});

	it("estimates incomplete and legacy activity, separating gaps over 30 minutes", () => {
		const events = [
			event("a", 0, "LESSON_OPEN", { lessonAttemptId: "unfinished" }),
			event("a", 10, "LESSON_VIDEO_PLAY"),
			event("a", 20, "LESSON_EXIT", { lessonAttemptId: "unfinished" }),
			event("a", 60, "LESSON_OPEN"),
			event("a", 65, "LESSON_COMPLETE"),
			event("b", 0, "LESSON_OPEN")
		];
		const result = calculateCourseLearningTimes(events);
		expect(result.get("a")).toBe(1500);
		expect(result.get("b")).toBe(0);
	});

	it("scopes the query to the user, omits missing and zero-time courses, and sorts durations", async () => {
		const findEvents = database.eventLog.findMany as jest.Mock;
		const findCourses = database.course.findMany as jest.Mock;
		findEvents.mockResolvedValue([
			event("a", 0, "LESSON_LEARNING_SUBMIT", {
				lessonAttemptId: "a",
				effectiveTimeLearned: 100
			}),
			event("b", 0, "LESSON_LEARNING_SUBMIT", {
				lessonAttemptId: "b",
				effectiveTimeLearned: 200
			}),
			event("missing", 0, "LESSON_LEARNING_SUBMIT", {
				lessonAttemptId: "c",
				effectiveTimeLearned: 300
			}),
			event("zero", 0, "LESSON_OPEN")
		]);
		findCourses.mockResolvedValue([
			{ courseId: "a", slug: "a-course", title: "A" },
			{ courseId: "b", slug: "b-course", title: "B" }
		]);
		expect(await getCourseLearningTimes("alice")).toEqual([
			{ courseId: "b", slug: "b-course", title: "B", seconds: 200 },
			{ courseId: "a", slug: "a-course", title: "A", seconds: 100 }
		]);
		expect(findEvents).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					username: "alice",
					courseId: { not: null },
					type: { startsWith: "LESSON_" }
				}
			})
		);
		expect(findCourses).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { courseId: { in: ["a", "b", "missing"] } },
				select: { courseId: true, slug: true, title: true }
			})
		);
	});
});
