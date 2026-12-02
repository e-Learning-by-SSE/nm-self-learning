import { database } from "@self-learning/database/server";
import { getLesson, getLessons } from "./lesson-data-access";

jest.mock("@self-learning/database/server", () => ({
	database: { lesson: { findUnique: jest.fn(), findMany: jest.fn() } }
}));

describe("lesson author credits", () => {
	it("reads the current user name for a lesson and its exported form", async () => {
		const author = { slug: "stable-slug", imgUrl: null, user: { displayName: "First Name" } };
		(database.lesson.findUnique as jest.Mock).mockResolvedValue({ authors: [author] });
		expect((await getLesson("lesson"))?.authors[0]).toEqual({
			slug: "stable-slug",
			imgUrl: null,
			displayName: "First Name"
		});
		(database.lesson.findMany as jest.Mock).mockResolvedValue([
			{ authors: [{ ...author, user: { displayName: "Deleted User" } }] }
		]);
		expect((await getLessons(["lesson"]))[0]?.authors[0]).toEqual({
			slug: "stable-slug",
			imgUrl: null,
			displayName: "Deleted User"
		});
	});
});
