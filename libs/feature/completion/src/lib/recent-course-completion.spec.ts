import { getCourseData } from "@self-learning/course";
import { database } from "@self-learning/database/server";
import { getCourseCompletionOfStudent } from "./course-completion";

jest.mock("@self-learning/course", () => ({ getCourseData: jest.fn() }));
jest.mock("@self-learning/database/server", () => ({
	database: { completedLesson: { findMany: jest.fn() } }
}));

const getCourse = getCourseData as jest.Mock;
const findCompleted = database.completedLesson.findMany as jest.Mock;

describe("course completion used by recent courses", () => {
	beforeEach(() => jest.clearAllMocks());

	it("uses the student's personal path and counts repeated lesson completions once", async () => {
		getCourse.mockResolvedValue({
			content: [
				{ title: "Personal path", content: [{ lessonId: "one" }, { lessonId: "two" }] }
			]
		});
		const lesson = {
			lessonId: "one",
			createdAt: new Date(),
			lesson: { title: "One", slug: "one" }
		};
		findCompleted.mockResolvedValue([lesson, lesson]);
		const result = await getCourseCompletionOfStudent("course", "alice");
		expect(getCourse).toHaveBeenCalledWith("course", "alice");
		expect(findCompleted).toHaveBeenCalledWith(
			expect.objectContaining({
				where: { AND: { username: "alice", lessonId: { in: ["one", "two"] } } },
				distinct: ["lessonId"]
			})
		);
		expect(result.courseCompletion).toEqual({
			lessonCount: 2,
			completedLessonCount: 1,
			completionPercentage: 50
		});
	});

	it("returns full progress when every lesson in the personal path is completed", async () => {
		getCourse.mockResolvedValue({
			content: [{ title: "Path", content: [{ lessonId: "one" }] }]
		});
		findCompleted.mockResolvedValue([
			{ lessonId: "one", createdAt: new Date(), lesson: { title: "One", slug: "one" } }
		]);
		const result = await getCourseCompletionOfStudent("course", "alice");
		expect(result.courseCompletion.completionPercentage).toBe(100);
	});
});
