import { database } from "@self-learning/database/server";
import { getCourseCompletionOfStudent } from "./course-completion";

/** Returns the learner's enrolled courses in order of their last progress update. */
export async function getRecentCourseProgress(username: string) {
	const enrollments = await database.enrollment.findMany({
		where: { username },
		orderBy: [{ lastProgressUpdate: "desc" }, { courseId: "asc" }],
		select: { course: { select: { courseId: true, title: true, slug: true } } }
	});

	return Promise.all(
		enrollments.map(async ({ course }) => {
			const { courseCompletion } = await getCourseCompletionOfStudent(course.slug, username);
			const { lessonCount, completedLessonCount } = courseCompletion;
			return {
				...course,
				lessonCount,
				completedLessonCount,
				progress: lessonCount > 0 ? courseCompletion.completionPercentage : 0
			};
		})
	);
}
