import { database } from "@self-learning/database/server";
import { getCourseCompletionOfStudent } from "./course-completion";
import { getRecentCourseProgress } from "./recent-course-progress";

jest.mock("@self-learning/database/server", () => ({
	database: { enrollment: { findMany: jest.fn() } }
}));
jest.mock("./course-completion", () => ({ getCourseCompletionOfStudent: jest.fn() }));

const findMany = database.enrollment.findMany as jest.Mock;
const completion = getCourseCompletionOfStudent as jest.Mock;

describe("getRecentCourseProgress", () => {
	beforeEach(() => jest.clearAllMocks());

	it("queries the user's enrollments in stable recent order and returns current completion", async () => {
		findMany.mockResolvedValue([
			{ course: { courseId: "a", title: "A", slug: "a" } },
			{ course: { courseId: "b", title: "B", slug: "b" } }
		]);
		completion.mockResolvedValueOnce({
			courseCompletion: { lessonCount: 4, completedLessonCount: 2, completionPercentage: 50 }
		});
		completion.mockResolvedValueOnce({
			courseCompletion: { lessonCount: 0, completedLessonCount: 0, completionPercentage: NaN }
		});

		const result = await getRecentCourseProgress("alice");
		expect(findMany).toHaveBeenCalledWith({
			where: { username: "alice" },
			orderBy: [{ lastProgressUpdate: "desc" }, { courseId: "asc" }],
			select: { course: { select: { courseId: true, title: true, slug: true } } }
		});
		expect(completion).toHaveBeenCalledWith("a", "alice");
		expect(completion).toHaveBeenCalledWith("b", "alice");
		expect(result.map(({ progress, lessonCount }) => ({ progress, lessonCount }))).toEqual([
			{ progress: 50, lessonCount: 4 },
			{ progress: 0, lessonCount: 0 }
		]);
	});
});
