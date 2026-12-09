import { database } from "@self-learning/database/server";

/** Count each recorded evaluation once; repeated submissions are separate attempts. */
export function countQuizSubmissions(events: { payload: unknown }[]) {
	let correctAnswers = 0;
	let wrongAnswers = 0;
	for (const { payload } of events) {
		if (!payload || typeof payload !== "object" || Array.isArray(payload)) continue;
		const solved = (payload as Record<string, unknown>)["solved"];
		if (solved === true) correctAnswers++;
		else if (solved === false) wrongAnswers++;
	}
	return { correctAnswers, wrongAnswers };
}

export async function getCourseQuizResults(username: string, courseId: string) {
	const events = await database.eventLog.findMany({
		where: { username, courseId, type: "LESSON_QUIZ_SUBMISSION" },
		select: { payload: true }
	});
	return countQuizSubmissions(events);
}
