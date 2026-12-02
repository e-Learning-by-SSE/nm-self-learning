import { database } from "@self-learning/database/server";
import { ResolvedValue } from "@self-learning/types";

const selectStatement = {
	lessonId: true,
	slug: true,
	title: true,
	subtitle: true,
	description: true,
	content: true,
	quiz: true,
	meta: true,
	license: {
		select: {
			name: true,
			url: true,
			logoUrl: true,
			licenseText: true,
			oerCompatible: true
		}
	},
	lessonType: true,
	selfRegulatedQuestion: true,
	authors: {
		select: {
			user: { select: { displayName: true } },
			slug: true,
			imgUrl: true
		}
	},
	permissions: {
		select: {
			accessLevel: true,
			groupId: true
		}
	},
	provides: {
		select: {
			id: true,
			description: true
		},
		orderBy: { name: "asc" as const }
	}
};

function flattenLesson<
	T extends { authors: { user: { displayName: string }; slug: string; imgUrl: string | null }[] }
>(lesson: T) {
	const { authors, ...rest } = lesson;
	return {
		...rest,
		authors: authors.map(({ user, ...author }) => ({
			...author,
			displayName: user.displayName
		}))
	};
}

export async function getLesson(slug: string) {
	const lesson = await database.lesson.findUnique({
		where: { slug },
		select: selectStatement
	});
	return lesson ? flattenLesson(lesson) : null;
}

export async function getLessons(lessonIds: string[]): Promise<LessonData[]> {
	const lessons = await database.lesson.findMany({
		where: { lessonId: { in: lessonIds } },
		select: selectStatement
	});
	return lessons.map(flattenLesson);
}

export function getCourse(slug: string) {
	return database.course.findUnique({
		where: { slug },
		select: {
			courseId: true,
			title: true,
			slug: true
		}
	});
}

export type LessonData = ResolvedValue<typeof getLesson>;
export type LessonCourseData = ResolvedValue<typeof getCourse>;
