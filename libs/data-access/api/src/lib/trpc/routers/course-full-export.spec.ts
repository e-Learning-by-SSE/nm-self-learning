import { database } from "@self-learning/database/server";
import { getFullCourseExport } from "@self-learning/teaching/server";
import { canEdit } from "../../permissions/permission.service";
import { courseRouter } from "./course.router";
import { t } from "../trpc";
import { UserFromSession } from "../context";

jest.mock("@self-learning/database/server", () => ({
	database: { course: { findUniqueOrThrow: jest.fn() } }
}));
jest.mock("@self-learning/teaching/server", () => ({ getFullCourseExport: jest.fn() }));
jest.mock("../../permissions/permission.service", () => ({ canEdit: jest.fn() }));
jest.mock("@self-learning/worker-api", () => ({
	graphResponseSchema: jest.requireActual("../../../../../worker/src/lib/types/job-definitions")
		.graphResponseSchema,
	workerServiceClient: { submitJob: { mutate: jest.fn() }, jobQueue: { subscribe: jest.fn() } },
	subscribeToJobEvents: jest.fn()
}));

const user: UserFromSession = {
	id: "user-id",
	name: "user",
	displayName: "User",
	role: "USER",
	isAuthor: true,
	memberships: [],
	featureFlags: { learningDiary: false, learningStatistics: false, experimental: false }
};

describe("course full export email access", () => {
	beforeEach(() => {
		jest.clearAllMocks();
		(getFullCourseExport as jest.Mock).mockResolvedValue({
			course: { courseId: "course", authors: [{ displayName: "Author" }] },
			lessons: [{ license: { oerCompatible: true } }]
		});
		(database.course.findUniqueOrThrow as jest.Mock).mockResolvedValue({
			authors: [{ user: { displayName: "Author", email: "author@example.com" } }]
		});
	});

	it.each([{}, { user }])("omits email for callers without edit rights: %o", async context => {
		(canEdit as jest.Mock).mockResolvedValue(false);
		const result = await t
			.createCallerFactory(courseRouter)(context)
			.fullExport({ slug: "course", includeEmails: true });
		expect(result.course.authors).toEqual([{ displayName: "Author" }]);
		expect(database.course.findUniqueOrThrow).not.toHaveBeenCalled();
	});

	it("includes email only when requested by a course editor", async () => {
		(canEdit as jest.Mock).mockResolvedValue(true);
		const caller = t.createCallerFactory(courseRouter)({ user });
		const result = await caller.fullExport({ slug: "course", includeEmails: true });
		expect(result.course.authors).toEqual([
			{ displayName: "Author", email: "author@example.com" }
		]);
		expect(canEdit).toHaveBeenCalledWith(user, expect.objectContaining({ courseId: "course" }));
	});

	it("does not fetch emails when an editor does not request them", async () => {
		(canEdit as jest.Mock).mockResolvedValue(true);
		const result = await t
			.createCallerFactory(courseRouter)({ user })
			.fullExport({ slug: "course" });
		expect(result.course.authors).toEqual([{ displayName: "Author" }]);
		expect(database.course.findUniqueOrThrow).not.toHaveBeenCalled();
	});

	it("continues to reject non-OER content without edit rights", async () => {
		(getFullCourseExport as jest.Mock).mockResolvedValue({
			course: { courseId: "course", authors: [] },
			lessons: [{ license: { oerCompatible: false } }]
		});
		(canEdit as jest.Mock).mockResolvedValue(false);
		await expect(
			t
				.createCallerFactory(courseRouter)({ user })
				.fullExport({ slug: "course", includeEmails: true })
		).rejects.toMatchObject({ code: "FORBIDDEN" });
		expect(database.course.findUniqueOrThrow).not.toHaveBeenCalled();
	});
});
