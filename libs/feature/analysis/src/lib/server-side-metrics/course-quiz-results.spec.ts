import { database } from "@self-learning/database/server";
import { countQuizSubmissions, getCourseQuizResults } from "./course-quiz-results";

jest.mock("@self-learning/database/server", () => ({
	database: { eventLog: { findMany: jest.fn() } }
}));

test("counts each valid submission, including retries, and ignores malformed data", () => {
	expect(
		countQuizSubmissions([
			{ payload: { solved: false, attempts: 1 } },
			{ payload: { solved: true, attempts: 2 } },
			{ payload: { solved: true } },
			{ payload: null },
			{ payload: { solved: "true" } },
			{ payload: [] }
		])
	).toEqual({ correctAnswers: 2, wrongAnswers: 1 });
});

test("queries only submissions for the learner and selected course", async () => {
	const findMany = database.eventLog.findMany as jest.Mock;
	findMany.mockResolvedValue([{ payload: { solved: true } }]);
	expect(await getCourseQuizResults("alice", "course-a")).toEqual({
		correctAnswers: 1,
		wrongAnswers: 0
	});
	expect(findMany).toHaveBeenCalledWith({
		where: { username: "alice", courseId: "course-a", type: "LESSON_QUIZ_SUBMISSION" },
		select: { payload: true }
	});
});
