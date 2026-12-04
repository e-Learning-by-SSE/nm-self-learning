import { authProcedure, t } from "../trpc";
import { z } from "zod";
import { database } from "@self-learning/database/server";
import { getCurrentLecturePeriod } from "./university-semester";
import { getRecentCourseProgress } from "@self-learning/completion/server";
import {
	getCourseLearningTimes,
	getCourseLessonAnalytics,
	getCourseQuizResults,
	getLearningActivity
} from "@self-learning/analysis/server";
import {
	getStudentMetric_LearningTime,
	getStudentMetric_DailyLearningTime,
	getStudentMetric_HourlyLearningTime,
	getStudentMetric_LearningTimeByCourse,
	getStudentMetric_DailyLearningTimeByCourse,
	getStudentMetric_CoursesCompletedBySubject,
	getStudentMetric_LearningStreak,
	getStudentMetric_AverageQuizAnswers,
	getStudentMetric_HourlyAverageQuizAnswers,
	getAuthorMetric_AverageCourseCompletionRate,
	getAuthorCourseLessonActivity,
	getSubjects
} from "@self-learning/database/server";

/**
 * Helper to create Metrics query endpoints that accept an optional userId
 */
function metricsQuery<T>(handler: (userId: string) => Promise<T>) {
	return authProcedure.query(async ({ ctx }) => {
		return handler(ctx.user.id);
	});
}

export const MetricsRouter = t.router({
	getLearningActivity: authProcedure
		.input(z.object({ courseId: z.string().min(1) }).optional())
		.query(({ ctx, input }) => getLearningActivity(ctx.user.name, input?.courseId)),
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
	getStudentMetric_LearningTime: metricsQuery(getStudentMetric_LearningTime),
	getStudentMetric_DailyLearningTime: metricsQuery(getStudentMetric_DailyLearningTime),
	getStudentMetric_HourlyLearningTime: metricsQuery(getStudentMetric_HourlyLearningTime),
	getStudentMetric_LearningTimeByCourse: metricsQuery(getStudentMetric_LearningTimeByCourse),
	getStudentMetric_DailyLearningTimeByCourse: metricsQuery(
		getStudentMetric_DailyLearningTimeByCourse
	),
	getStudentMetric_CoursesCompletedBySubject: metricsQuery(
		getStudentMetric_CoursesCompletedBySubject
	),
	getStudentMetric_LearningStreak: metricsQuery(getStudentMetric_LearningStreak),
	getStudentMetric_AverageQuizAnswers: metricsQuery(getStudentMetric_AverageQuizAnswers),
	getStudentMetric_HourlyAverageQuizAnswers: metricsQuery(
		getStudentMetric_HourlyAverageQuizAnswers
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
