import { database } from "@self-learning/database/server";
import { getActivityIntervals, getLearningActivity, getQuizActivity } from "./learning-activity";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() } }
}));

const event = (
	minute: number,
	payload: unknown,
	resourceId = "lesson",
	courseId = "course",
	type = "LESSON_VIEW"
) => ({
	type,
	courseId,
	resourceId,
	createdAt: new Date(minute * 60000),
	payload
});

describe("learning activity", () => {
	it("returns valid quiz submissions for the user and selected course", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([
			event(0, { solved: true }, "lesson", "course", "LESSON_QUIZ_SUBMISSION"),
			event(1, { solved: false }, "lesson", "course", "LESSON_QUIZ_SUBMISSION"),
			event(2, { solved: "true" }, "lesson", "course", "LESSON_QUIZ_SUBMISSION"),
			event(3, null, "lesson", "course", "LESSON_QUIZ_SUBMISSION")
		]);
		expect(await getQuizActivity("alice", "course-a")).toEqual([
			{ createdAt: new Date(0), solved: true },
			{ createdAt: new Date(60000), solved: false }
		]);
		expect(findMany).toHaveBeenCalledWith({
			where: { username: "alice", courseId: "course-a", type: "LESSON_QUIZ_SUBMISSION" },
			select: { createdAt: true, payload: true }
		});
	});
	it("uses successive events from the same attempt to measure learning time", () => {
		const intervals = getActivityIntervals([
			event(0, { lessonAttemptId: "a" }),
			event(5, { lessonAttemptId: "a" })
		]);
		expect(
			intervals.map(interval => interval.end.getTime() - interval.start.getTime())
		).toEqual([5 * 60000]);
	});
	it("attributes activity through a course switch to the course being left", () => {
		const intervals = getActivityIntervals([
			{ ...event(0, { lessonAttemptId: "a" }), courseId: "course-a" },
			{ ...event(30, undefined, "course-b", "course-b", "COURSE_START") },
			{ ...event(40, { lessonAttemptId: "b" }), courseId: "course-b" },
			{ ...event(60, { lessonAttemptId: "c" }), courseId: "course-b" }
		]);
		expect(
			intervals.map(interval => [
				interval.courseId,
				interval.start.getTime() / 60000,
				interval.end.getTime() / 60000
			])
		).toEqual([
			["course-a", 0, 30],
			["course-b", 40, 60]
		]);
	});
	it("ends an interval at logout and does not bridge into the next session", () => {
		const intervals = getActivityIntervals([
			event(0, { lessonAttemptId: "a" }),
			event(30, undefined, "course", "course", "USER_LOGOUT"),
			event(31, { lessonAttemptId: "b" }),
			event(32, { lessonAttemptId: "c" })
		]);
		expect(
			intervals.map(interval => [
				interval.start.getTime() / 60000,
				interval.end.getTime() / 60000
			])
		).toEqual([
			[0, 30],
			[31, 32]
		]);
	});
	it("caps each activity interval at one hour", () => {
		const intervals = getActivityIntervals([
			event(0, { lessonAttemptId: "a" }),
			event(61, { lessonAttemptId: "b" })
		]);
		expect(
			intervals.map(interval => interval.end.getTime() - interval.start.getTime())
		).toEqual([60 * 60000]);
	});

	it("reads the authenticated user's lesson events and logout markers", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([
			event(0, { lessonAttemptId: "a" }),
			event(1, { lessonAttemptId: "b" })
		]);
		expect(await getLearningActivity("alice")).toEqual([
			{ courseId: "course", start: new Date(0), end: new Date(60000) }
		]);
		expect(findMany).toHaveBeenCalledWith({
			where: {
				username: "alice",
				OR: [{ courseId: { not: null } }, { type: "USER_LOGIN" }, { type: "USER_LOGOUT" }]
			},
			select: { type: true, courseId: true, resourceId: true, createdAt: true, payload: true }
		});
	});
	it("loads all course events to detect course switches before filtering the selected course", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([]);
		await getLearningActivity("alice", "course-a");
		expect(findMany).toHaveBeenCalledWith({
			where: {
				username: "alice",
				OR: [{ courseId: { not: null } }, { type: "USER_LOGIN" }, { type: "USER_LOGOUT" }]
			},
			select: { type: true, courseId: true, resourceId: true, createdAt: true, payload: true }
		});
	});
});
