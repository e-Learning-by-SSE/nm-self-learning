import { database } from "@self-learning/database/server";
import {
	makeSessions,
	getDailyLearningTime,
	getHourlyLearningTime,
	getDailyLearningTimeByCourse,
	getLearningStreak,
	getHourlyQuizResults
} from "./student-event-metrics";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() }, course: { findMany: jest.fn() } }
}));
const event = (date: string, courseId: string | null = "a") => ({
	createdAt: new Date(date),
	courseId
});
const findEvents = database.eventLog.findMany as jest.Mock;

beforeEach(() => jest.clearAllMocks());

test("groups ordered and unordered events into sessions, including the 30-minute boundary", () => {
	const events = [
		event("2026-01-01T11:40:00Z"),
		event("2026-01-01T10:00:00Z"),
		event("2026-01-01T10:30:00Z")
	];
	expect(makeSessions(events, false).map(s => (s.end - s.start) / 60000)).toEqual([30, 0]);
});

test("daily and hourly estimates split hourly intervals and use the authenticated username", async () => {
	findEvents.mockResolvedValue([event("2026-01-01T10:50:00Z"), event("2026-01-01T11:10:00Z")]);
	expect(await getDailyLearningTime("alice")).toEqual([
		{ day: new Date("2026-01-01T00:00:00Z"), timeSeconds: 1200 }
	]);
	expect(await getHourlyLearningTime("alice")).toEqual([
		{ hour: new Date("2026-01-01T10:00:00Z"), timeSeconds: 600 },
		{ hour: new Date("2026-01-01T11:00:00Z"), timeSeconds: 600 }
	]);
	expect(findEvents).toHaveBeenCalledWith({
		where: { username: "alice" },
		select: { createdAt: true, courseId: true }
	});
});

test("daily course totals keep courses separate and ignore unassigned activity", async () => {
	findEvents.mockResolvedValue([
		event("2026-01-01T10:00:00Z", "a"),
		event("2026-01-01T10:10:00Z", "a"),
		event("2026-01-01T10:00:00Z", "b"),
		event("2026-01-01T10:20:00Z", "b"),
		event("2026-01-01T10:01:00Z", null)
	]);
	(database.course.findMany as jest.Mock).mockResolvedValue([
		{ courseId: "a", title: "A" },
		{ courseId: "b", title: "B" }
	]);
	const result = await getDailyLearningTimeByCourse("alice");
	expect(result.map(x => [x.courseId, x.timeSeconds, x.courseTitle])).toEqual([
		["a", 600, "A"],
		["b", 1200, "B"]
	]);
});

test("streak counts distinct days and retains the most recent recorded streak", async () => {
	findEvents.mockResolvedValue([
		event("2026-01-01T10:00:00Z"),
		event("2026-01-01T11:00:00Z"),
		event("2026-01-02T10:00:00Z"),
		event("2026-01-05T10:00:00Z")
	]);
	expect(await getLearningStreak("alice")).toEqual({
		longestStreakDays: 2,
		currentStreakDays: 1
	});
});

test("hourly quiz results count recorded submissions and ignore malformed payloads", async () => {
	findEvents.mockResolvedValue([
		{ createdAt: new Date("2026-01-01T10:05:00Z"), payload: { solved: true } },
		{ createdAt: new Date("2026-01-01T10:10:00Z"), payload: { solved: false } },
		{ createdAt: new Date("2026-01-01T10:20:00Z"), payload: {} }
	]);
	expect(await getHourlyQuizResults("alice")).toEqual([
		{
			hour: new Date("2026-01-01T10:00:00Z"),
			correctAnswers: 1,
			wrongAnswers: 1,
			averageAccuracyRate: 50
		}
	]);
	expect(findEvents).toHaveBeenCalledWith({
		where: { username: "alice", type: "LESSON_QUIZ_SUBMISSION" },
		select: { createdAt: true, payload: true }
	});
});
