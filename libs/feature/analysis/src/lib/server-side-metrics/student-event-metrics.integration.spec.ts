import { randomUUID } from "node:crypto";
import { createPrismaClient } from "@self-learning/database/server";
import {
	getDailyLearningTime,
	getDailyLearningTimeByCourse,
	getHourlyLearningTime,
	getHourlyQuizResults,
	getLearningStreak
} from "./student-event-metrics";

test("Event metrics use only the learner's records across courses and days", async () => {
	// Setup
	const prisma = createPrismaClient();
	const rollback = new Error("rollback metrics test");
	const suffix = randomUUID();
	const username = `metrics-${suffix}`;
	const other = `other-${suffix}`;
	const first = `course-a-${suffix}`;
	const second = `course-b-${suffix}`;
	try {
		await prisma.$transaction(async tx => {
			await tx.course.createMany({
				data: [
					{
						courseId: first,
						slug: first,
						title: "First",
						subtitle: "",
						content: [],
						meta: {},
						version: 1,
						type: "STATIC"
					},
					{
						courseId: second,
						slug: second,
						title: "Second",
						subtitle: "",
						content: [],
						meta: {},
						version: 1,
						type: "STATIC"
					}
				]
			});
			await tx.eventLog.createMany({
				data: [
					{
						username,
						courseId: first,
						type: "LESSON_OPEN",
						createdAt: new Date("2024-01-01T10:00:00Z"),
						payload: {}
					},
					{
						username,
						courseId: first,
						type: "LESSON_QUIZ_SUBMISSION",
						createdAt: new Date("2024-01-01T10:10:00Z"),
						payload: { solved: false }
					},
					{
						username,
						courseId: first,
						type: "LESSON_QUIZ_SUBMISSION",
						createdAt: new Date("2024-01-01T10:20:00Z"),
						payload: { solved: true }
					},
					{
						username,
						courseId: first,
						type: "LESSON_EXIT",
						createdAt: new Date("2024-01-01T10:30:00Z"),
						payload: {}
					},
					{
						username,
						courseId: second,
						type: "LESSON_OPEN",
						createdAt: new Date("2024-01-01T12:00:00Z"),
						payload: {}
					},
					{
						username,
						courseId: second,
						type: "LESSON_EXIT",
						createdAt: new Date("2024-01-01T12:20:00Z"),
						payload: {}
					},
					{
						username,
						courseId: first,
						type: "LESSON_OPEN",
						createdAt: new Date("2024-01-02T10:00:00Z"),
						payload: {}
					},
					{
						username: other,
						courseId: first,
						type: "LESSON_QUIZ_SUBMISSION",
						createdAt: new Date("2024-01-01T10:15:00Z"),
						payload: { solved: true }
					}
				]
			});

			// Exercise
			const daily = await getDailyLearningTime(username, tx);
			const hourly = await getHourlyLearningTime(username, tx);
			const byCourse = await getDailyLearningTimeByCourse(username, tx);
			const streak = await getLearningStreak(username, tx);
			const quiz = await getHourlyQuizResults(username, tx);

			// Verify
			expect(daily).toEqual([{ day: new Date("2024-01-01T00:00:00Z"), timeSeconds: 3000 }]);
			expect(hourly).toEqual([
				{ hour: new Date("2024-01-01T10:00:00Z"), timeSeconds: 1800 },
				{ hour: new Date("2024-01-01T12:00:00Z"), timeSeconds: 1200 }
			]);
			expect(byCourse).toEqual([
				{
					courseId: first,
					courseTitle: "First",
					day: new Date("2024-01-01T00:00:00Z"),
					timeSeconds: 1800
				},
				{
					courseId: second,
					courseTitle: "Second",
					day: new Date("2024-01-01T00:00:00Z"),
					timeSeconds: 1200
				}
			]);
			expect(streak).toEqual({
				currentStreakDays: 2,
				longestStreakDays: 2
			});
			expect(quiz).toEqual([
				{
					hour: new Date("2024-01-01T10:00:00Z"),
					correctAnswers: 1,
					wrongAnswers: 1,
					averageAccuracyRate: 50
				}
			]);
			throw rollback;
		});
	} catch (error) {
		if (error !== rollback) throw error;
	} finally {
		await prisma.$disconnect();
	}
}, 30000);
