import { database, getAdministratedCourses } from "@self-learning/database/server";
import { authorSchema } from "@self-learning/types";
import { z } from "zod";
import { adminProcedure, authorProcedure, authProcedure, t } from "../trpc";
import { updateAuthorAsAdmin } from "@self-learning/admin/server";
import { editAuthorSchema } from "@self-learning/teaching";
import { paginate, Paginated, paginationSchema } from "@self-learning/util/common";
import { Prisma } from "@self-learning/database/server";
import { courseParticipation } from "@self-learning/analysis/server";

const participantsInputSchema = z.object({
	courseId: z.array(z.string()),
	start: z.date(),
	end: z.date()
});

export const authorRouter = t.router({
	getByUsername: authProcedure
		.input(z.object({ username: z.string() }))
		.query(async ({ input }) => {
			const author = await database.author.findUniqueOrThrow({
				where: { username: input.username },
				select: {
					username: true,
					slug: true,
					user: { select: { displayName: true } },
					imgUrl: true,
					id: true
				}
			});
			return flattenAuthor(author);
		}),
	getAll: authProcedure.query(async () => {
		const authors = await database.author.findMany({
			select: {
				slug: true,
				username: true,
				user: { select: { displayName: true } },
				imgUrl: true
			}
		});
		return authors.map(flattenAuthor);
	}),
	getAllWithGroups: adminProcedure.query(async () => {
		const users = await database.user.findMany({
			where: { NOT: { author: null } },
			orderBy: { displayName: "asc" },
			select: {
				name: true,
				role: true,
				displayName: true,
				author: { select: { slug: true, imgUrl: true } },
				memberships: {
					select: {
						role: true,
						expiresAt: true,
						group: { select: { id: true, name: true } }
					}
				},
				defaultGroupId: true
			}
		});
		return users.map(user => ({
			...user,
			author: user.author && { ...user.author, displayName: user.displayName }
		}));
	}),
	getAuthorForForm: adminProcedure
		.input(z.object({ username: z.string() }))
		.query(async ({ input }) => {
			const user = await database.user.findUniqueOrThrow({
				where: { name: input.username },
				select: {
					name: true,
					displayName: true,
					role: true,
					author: {
						select: { slug: true, imgUrl: true, username: true }
					},
					memberships: {
						select: {
							role: true,
							expiresAt: true,
							group: {
								select: {
									id: true,
									name: true,
									slug: true
								}
							}
						}
					},
					defaultGroupId: true
				}
			});
			return {
				...user,
				author: user.author && { ...user.author, displayName: user.displayName }
			};
		}),
	getAdministratedCourses: authorProcedure.query(async ({ ctx }) => {
		return getAdministratedCourses(ctx.user.name);
	}),
	courseParticipation: authorProcedure.input(participantsInputSchema).query(async ({ input }) => {
		return courseParticipation({
			courseIds: input.courseId,
			start: input.start,
			end: input.end,
			threshold: 10
		});
	}),
	findMany: authProcedure
		.input(
			paginationSchema.extend({
				username: z.string().optional(),
				displayName: z.string().optional()
			})
		)
		.query(async ({ input: { username, page, displayName } }) => {
			const pageSize = 15;
			const { authors, count } = await findAuthor({
				username,
				displayName,
				...paginate(pageSize, page)
			});
			return {
				result: authors,
				totalCount: count,
				page,
				pageSize
			} satisfies Paginated<unknown>;
		}),
	updateAsAdmin: adminProcedure
		.input(z.object({ username: z.string(), author: authorSchema }))
		.mutation(async ({ input }) => {
			// TODO where to update permissions?
			const updated = await updateAuthorAsAdmin(input);

			console.log("Author updated: ", {
				username: input.username,
				displayName: updated.displayName
			});

			return updated;
		}),
	updateSelf: authProcedure.input(editAuthorSchema).mutation(async ({ ctx, input }) => {
		const updated = await database.author.update({
			where: { username: ctx.user.name },
			data: { ...input },
			select: { user: { select: { displayName: true } }, imgUrl: true, slug: true }
		});

		console.log("[authorRouter.updateSelf]: Author updated", {
			username: ctx.user.name,
			...updated
		});
		return flattenAuthor(updated);
	})
});

export async function findAuthor({
	username,
	displayName,
	skip,
	take
}: {
	username?: string;
	displayName?: string;
	skip?: number;
	take?: number;
}) {
	const where: Prisma.AuthorWhereInput = {
		username:
			typeof username === "string" && username.length > 0
				? { contains: username, mode: "insensitive" }
				: undefined,
		user: displayName
			? { displayName: { contains: displayName, mode: "insensitive" } }
			: undefined
	};

	const [authors, count] = await database.$transaction([
		database.author.findMany({
			select: {
				username: true,
				user: { select: { displayName: true } },
				slug: true,
				imgUrl: true
			},
			where,
			take,
			skip
		}),
		database.author.count({ where })
	]);

	return { authors: authors.map(flattenAuthor), count };
}

function flattenAuthor<T extends { user: { displayName: string } }>({ user, ...author }: T) {
	return { ...author, displayName: user.displayName };
}
