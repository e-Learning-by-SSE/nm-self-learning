import { authProcedure, t } from "../trpc";
import { z } from "zod";
import { database } from "@self-learning/database/server";
import { getCurrentLecturePeriod } from "./university-semester";
import { getRecentCourseProgress } from "@self-learning/completion/server";
import {
	getCourseLearningTimes,
	getCourseLessonAnalytics,
	getCourseQuizResults,
	getLearningActivity,
	getQuizActivity,
	getDailyLearningTime,
	getHourlyLearningTime,
	getDailyLearningTimeByCourse,
	getLearningStreak,
	getHourlyQuizResults
} from "@self-learning/analysis/server";
import {
	getAuthorMetric_AverageCourseCompletionRate,
	getAuthorCourseLessonActivity,
	getSubjects
} from "@self-learning/database/server";

export const MetricsRouter = t.router({
	getLearningActivity: authProcedure
		.input(z.object({ courseId: z.string().min(1) }).optional())
		.query(({ ctx, input }) => getLearningActivity(ctx.user.name, input?.courseId)),
	getQuizActivity: authProcedure
		.input(z.object({ courseId: z.string().min(1) }).optional())
		.query(({ ctx, input }) => getQuizActivity(ctx.user.name, input?.courseId)),
	getCourseLearningTimes: authProcedure.query(({ ctx }) => getCourseLearningTimes(ctx.user.name)),
	getLearnerCourseLink: authProcedure
		.input(z.object({ courseId: z.string().min(1) }))
		.query(async ({ ctx, input }) => {
			const where = { username: ctx.user.name, courseId: input.courseId };
			const [enrollment, activity, started] = await Promise.all([
				database.enrollment.findFirst({ where, select: { id: true } }),
				database.eventLog.findFirst({ where, select: { id: true } }),
				database.startedLesson.findFirst({ where, select: { startedLessonId: true } })
			]);
			if (!enrollment && !activity && !started) return null;
			return database.course.findUnique({
				where: { courseId: input.courseId },
				select: { slug: true, title: true }
			});
		}),
	getCourseLessonAnalytics: authProcedure
		.input(z.object({ courseId: z.string().min(1) }))
		.query(({ ctx, input }) => getCourseLessonAnalytics(ctx.user.name, input.courseId)),
	getCourseQuizResults: authProcedure
		.input(z.object({ courseId: z.string().min(1) }))
		.query(({ ctx, input }) => getCourseQuizResults(ctx.user.name, input.courseId)),
	getRecentCourseProgress: authProcedure.query(({ ctx }) =>
		getRecentCourseProgress(ctx.user.name)
	),
	getCurrentLecturePeriod: authProcedure.query(() => getCurrentLecturePeriod()),
	getStudentMetric_DailyLearningTime: authProcedure.query(({ ctx }) =>
		getDailyLearningTime(ctx.user.name)
	),
	getStudentMetric_HourlyLearningTime: authProcedure.query(({ ctx }) =>
		getHourlyLearningTime(ctx.user.name)
	),
	getStudentMetric_DailyLearningTimeByCourse: authProcedure.query(({ ctx }) =>
		getDailyLearningTimeByCourse(ctx.user.name)
	),
	getStudentMetric_LearningStreak: authProcedure.query(({ ctx }) =>
		getLearningStreak(ctx.user.name)
	),
	getStudentMetric_HourlyAverageQuizAnswers: authProcedure.query(({ ctx }) =>
		getHourlyQuizResults(ctx.user.name)
	),

	getAuthorMetric_AverageCourseCompletionRate: authProcedure.query(async ({ ctx }) =>
		getAuthorMetric_AverageCourseCompletionRate(ctx.user.id, await getCurrentLecturePeriod())
	),
	getAuthorCourseLessonActivity: authProcedure
		.input(
			z.object({
				courseId: z.string().min(1),
				startDate: z.iso.date(),
				endDate: z.iso.date()
			})
		)
		.query(({ ctx, input }) =>
			getAuthorCourseLessonActivity(
				ctx.user.id,
				input.courseId,
				input.startDate,
				input.endDate
			)
		),
	getSubjects: authProcedure.query(async ({ ctx }) => {
		return getSubjects(ctx.user.name);
	})
});
