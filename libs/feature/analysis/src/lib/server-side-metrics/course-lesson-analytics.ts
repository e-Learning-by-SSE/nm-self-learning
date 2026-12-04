import { database } from "@self-learning/database/server";
import { getCourseData } from "@self-learning/course";
import { courseContentSchema, extractLessonIds } from "@self-learning/types";
import { calculateCourseLearningTimes } from "./course-learning-time";
import { countQuizSubmissions } from "./course-quiz-results";

/** Learner-specific lesson data, restricted to courses with enrollment or recorded activity. */
export async function getCourseLessonAnalytics(username: string, courseId: string) {
	const where = { username, courseId };
	const [enrollment, activity, started] = await Promise.all([
		database.enrollment.findFirst({ where, select: { id: true } }),
		database.eventLog.findFirst({ where, select: { id: true } }),
		database.startedLesson.findFirst({ where, select: { startedLessonId: true } })
	]);
	if (!enrollment && !activity && !started) return [];
	const course = await database.course.findUnique({
		where: { courseId },
		select: { slug: true }
	});
	if (!course) return [];
	const data = await getCourseData(course.slug, username);
	const content = courseContentSchema.safeParse(data?.content);
	if (!content.success) return [];
	const lessonIds = [...new Set(extractLessonIds(content.data))];
	if (!lessonIds.length) return [];
	const [lessons, events, completions] = await Promise.all([
		database.lesson.findMany({
			where: { lessonId: { in: lessonIds } },
			select: { lessonId: true, title: true, slug: true }
		}),
		database.eventLog.findMany({
			where: {
				username,
				courseId,
				resourceId: { in: lessonIds },
				type: { startsWith: "LESSON_" }
			},
			select: { courseId: true, resourceId: true, type: true, createdAt: true, payload: true }
		}),
		database.completedLesson.findMany({
			where: { username, lessonId: { in: lessonIds } },
			select: { lessonId: true },
			distinct: ["lessonId"]
		})
	]);
	const completedIds = new Set(completions.map(completion => completion.lessonId));
	const byLesson = new Map(lessons.map(lesson => [lesson.lessonId, lesson]));
	const eventsByLesson = new Map<string, typeof events>();
	for (const event of events) {
		if (!event.resourceId) continue;
		const group = eventsByLesson.get(event.resourceId) ?? [];
		group.push(event);
		eventsByLesson.set(event.resourceId, group);
	}
	const lessonAnalytics = lessonIds.flatMap(lessonId => {
		const lesson = byLesson.get(lessonId);
		if (!lesson) return [];
		const lessonEvents = eventsByLesson.get(lessonId) ?? [];
		const estimatedSeconds = calculateCourseLearningTimes(lessonEvents).get(courseId);
		const hasMeasuredZero = lessonEvents.some(event => {
			const payload = event.payload;
			return (
				event.type === "LESSON_LEARNING_SUBMIT" &&
				payload !== null &&
				typeof payload === "object" &&
				!Array.isArray(payload) &&
				typeof payload["lessonAttemptId"] === "string" &&
				!!payload["lessonAttemptId"] &&
				payload["effectiveTimeLearned"] === 0
			);
		});
		const seconds =
			estimatedSeconds !== undefined && (estimatedSeconds > 0 || hasMeasuredZero)
				? estimatedSeconds
				: null;
		const quiz = countQuizSubmissions(
			lessonEvents.filter(event => event.type === "LESSON_QUIZ_SUBMISSION")
		);
		return [
			{
				...lesson,
				courseSlug: course.slug,
				completed: completedIds.has(lessonId),
				hasEvents: lessonEvents.length > 0,
				seconds,
				...quiz
			}
		];
	});
	const analyticsByLesson = new Map(lessonAnalytics.map(lesson => [lesson.lessonId, lesson]));
	return content.data.map(chapter => ({
		title: chapter.title,
		lessons: chapter.content.flatMap(({ lessonId }) => {
			const lesson = analyticsByLesson.get(lessonId);
			return lesson ? [lesson] : [];
		})
	}));
}
