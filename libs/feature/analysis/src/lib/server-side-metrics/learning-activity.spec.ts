import { database } from "@self-learning/database/server";
import { getActivityTimestamps, getLearningActivity, getQuizActivity } from "./learning-activity";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() } }
}));

const event = (minute: number, payload: unknown, resourceId = "lesson") => ({
	courseId: "course",
	resourceId,
	createdAt: new Date(minute * 60000),
	payload
});

describe("learning activity", () => {
	it("returns valid quiz submissions for the user and selected course", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([
			event(0, { solved: true }),
			event(1, { solved: false }),
			event(2, { solved: "true" }),
			event(3, null)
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
	it("counts each attempt once and groups older events into sessions without duplicating identified attempts", () => {
		const activities = getActivityTimestamps([
			event(12, { lessonAttemptId: "a" }),
			event(0, { lessonAttemptId: "a" }),
			event(5, {}),
			event(60, {}),
			event(70, {}),
			event(110, {}),
			event(10, { lessonAttemptId: "b" }, "other")
		]);
		expect(activities.map(date => date.getTime() / 60000).sort((a, b) => a - b)).toEqual([
			0, 10, 60, 110
		]);
	});

	it("reads only the authenticated user's lesson events", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([event(0, { lessonAttemptId: "a" })]);
		expect(await getLearningActivity("alice")).toEqual([new Date(0)]);
		expect(findMany).toHaveBeenCalledWith({
			where: { username: "alice", type: { startsWith: "LESSON_" } },
			select: { courseId: true, resourceId: true, createdAt: true, payload: true }
		});
	});
	it("filters course activity by both the authenticated user and selected course", async () => {
		const findMany = database.eventLog.findMany as jest.Mock;
		findMany.mockResolvedValue([]);
		await getLearningActivity("alice", "course-a");
		expect(findMany).toHaveBeenCalledWith({
			where: { username: "alice", courseId: "course-a", type: { startsWith: "LESSON_" } },
			select: { courseId: true, resourceId: true, createdAt: true, payload: true }
		});
	});
});
