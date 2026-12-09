import { database } from "@self-learning/database/server";
import { findAuthor } from "./author.router";

jest.mock("@self-learning/database/server", () => ({
	__esModule: true,
	database: {
		author: { findMany: jest.fn(), count: jest.fn() },
		$transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries))
	}
}));

describe("author search", () => {
	it("searches the user display name and returns the current name without changing the slug", async () => {
		const findMany = database.author.findMany as jest.Mock;
		findMany.mockResolvedValueOnce([
			{
				username: "author",
				slug: "original-slug",
				imgUrl: null,
				user: { displayName: "New Name" }
			}
		]);
		(database.author.count as jest.Mock).mockResolvedValueOnce(1);

		const result = await findAuthor({ displayName: "New", skip: 0, take: 15 });

		expect(findMany).toHaveBeenCalledWith(
			expect.objectContaining({
				where: expect.objectContaining({
					user: { displayName: { contains: "New", mode: "insensitive" } }
				})
			})
		);
		expect(result).toEqual({
			authors: [
				{ username: "author", slug: "original-slug", imgUrl: null, displayName: "New Name" }
			],
			count: 1
		});
	});
});
