import { AccessLevel, CourseModel } from "@self-learning/database";
import { database, save_subtitle_for_lesson, Prisma } from "@self-learning/database/server";
import {
	createLessonMeta,
	EventTypeMap,
	greaterAccessLevel,
	lessonSchema,
	LessonContentType,
	subtitleSrcSchema,
	resourcePermissionSelect,
	ResourcePermissions
} from "@self-learning/types";
import { getRandomId, paginate, Paginated, paginationSchema } from "@self-learning/util/common";
import { differenceInHours } from "date-fns";
import { z } from "zod";
import { authorProcedure, authProcedure, t } from "../trpc";
import { TRPCError } from "@trpc/server";
import {
	canCreate,
	canDelete,
	canEdit,
	canProvideSkills,
	preparePermissionsForCreate,
	prepareResourceUpdate
} from "../../permissions/permission.service";
import {
	getRagVersionHash,
	prepareRagContent,
	deleteEmbedding
} from "@self-learning/rag-processing";
import { subscribeToJobEvents, workerServiceClient } from "@self-learning/worker-api";
import crypto from "crypto";

const saveSubtitleInputSchema = z.object({
	lessonId: z.string(),
	video_url: z.url(),
	transcription: subtitleSrcSchema
});

export function buildLinkedLessonQuery(lessonId: string) {
	const safeLessonId = lessonId.replace(/'/g, "''");

	return `
		SELECT
			c.*, 
			COALESCE(
				(
					SELECT json_agg(
						json_build_object(
							'accessLevel', p."accessLevel",
							'groupId', p."groupId"
						)
					)
					FROM "Permission" p
					WHERE p."courseId" = c."courseId"
				),
				'[]'::json
			) AS permissions
		FROM "Course" c
		WHERE jsonb_typeof(c."content") = 'array'
		  AND EXISTS (
			SELECT 1
			FROM jsonb_array_elements(c."content") AS chapter
			WHERE jsonb_typeof(chapter) = 'object'
			  AND jsonb_typeof(chapter->'content') = 'array'
			  AND EXISTS (
				SELECT 1
				FROM jsonb_array_elements(chapter->'content') AS lesson
				WHERE jsonb_typeof(lesson) = 'object'
				  AND lesson->>'lessonId' = '${safeLessonId}'
			  )
		  );
	`;
}

/**
 * RAG Embedding Flow (triggered on lesson create/edit when ragEnabled=true, {by default, RAG is enabled}):
 *
 * 1. prepareRagContent() downloads PDFs and extracts article text and video
 *    transcripts from the lesson content array. The lesson record in the DB
 *    is NOT modified — only ChromaDB is written to.
 *
 * 2. The prepared content (base64 PDF buffers + plain text strings) is
 *    submitted to the worker-service as a ragEmbed job via submitJob.mutate().
 *    RAG failures are logged without failing the already completed lesson save.
 *
 * 3. Once submitted, job progress is tracked asynchronously via subscribeToRagJobEvents
 *    (fire-and-forget — the lesson mutation has already returned to the client).
 *
 * 4. The worker splits content into overlapping text chunks, generates embeddings
 *    using the local Xenova/all-MiniLM-L6-v2 model, and stores them in ChromaDB
 *    in a per-lesson collection keyed by lessonId.
 *
 * 5. On update, the existing ChromaDB collection for the lessonId is deleted
 *    before re-embedding, ensuring no stale chunks remain. The ragVersionHash
 *    field in the DB tracks the content hash so unchanged lessons are not re-embedded.
 */

export const lessonRouter = t.router({
	findOneAllProps: authProcedure.input(z.object({ lessonId: z.string() })).query(({ input }) => {
		return database.lesson.findUniqueOrThrow({
			where: { lessonId: input.lessonId },
			include: {
				authors: { select: { username: true } },
				permissions: {
					select: resourcePermissionSelect
				},
				requires: {
					select: {
						id: true,
						name: true,
						description: true,
						children: true,
						authorId: true,
						parents: true
					}
				},
				provides: {
					select: {
						id: true,
						name: true,
						description: true,
						children: true,
						authorId: true,
						parents: true
					}
				}
			}
		});
	}),
	findOne: authProcedure.input(z.object({ lessonId: z.string() })).query(({ input }) => {
		return database.lesson.findUniqueOrThrow({
			where: { lessonId: input.lessonId },
			select: { lessonId: true, title: true, slug: true, meta: true }
		});
	}),
	findOneBySlug: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/lessons/{slug}",
				tags: ["Lessons"],
				protect: true,
				summary: "Get lesson description by slug"
			}
		})
		.input(
			z.object({
				slug: z.string().describe("Unique slug of the lesson to get")
			})
		)
		.output(
			z.object({
				title: z.string(),
				slug: z.string(),
				lessonId: z.string(),
				description: z.string().nullable()
			})
		)
		.query(async ({ input }) => {
			const lesson = await database.lesson.findUnique({
				where: {
					slug: input.slug
				},
				select: {
					lessonId: true,
					title: true,
					slug: true,
					description: true
				}
			});

			if (!lesson) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Lesson not found for slug: ${input.slug}`
				});
			}

			return {
				title: lesson.title,
				slug: lesson.slug,
				lessonId: lesson.lessonId,
				description: lesson.description
			};
		}),
	findMany: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/lessons",
				tags: ["Lessons"],
				protect: true,
				summary: "Search available lessons"
			}
		})
		.input(
			paginationSchema.extend({
				title: z.string().optional(),
				authorName: z.string().optional(),
				pageSize: z.number().optional()
			})
		)
		.output(
			z.object({
				result: z.array(
					z.object({
						lessonId: z.string(),
						title: z.string(),
						slug: z.string(),
						updatedAt: z.date(),
						authors: z.array(
							z.object({
								displayName: z.string(),
								slug: z.string(),
								imgUrl: z.string().nullable()
							})
						)
					})
				),
				pageSize: z.number(),
				page: z.number(),
				totalCount: z.number()
			})
		)
		.query(async ({ input: { title, page, authorName, pageSize } }) => {
			const actualPageSize = pageSize ?? 15;
			const { lessons, count } = await findLessons({
				title,
				authorName,
				...paginate(actualPageSize, page)
			});

			return {
				result: lessons,
				pageSize: actualPageSize,
				page: page,
				totalCount: count
			};
		}),
	getMyLessons: authProcedure
		.input(
			paginationSchema.extend({
				title: z.string().optional()
			})
		)
		.query(async ({ input, ctx }) => {
			const pageSize = 15;

			const memberships = await database.group.findMany({
				where: { members: { some: { userId: ctx.user.id } } },
				select: { id: true }
			});

			const where: Prisma.LessonWhereInput = {
				title:
					input.title && input.title.length > 0
						? { contains: input.title, mode: "insensitive" }
						: undefined,
				permissions: {
					some: {
						group: { id: { in: memberships.map(m => m.id) } }
					}
				}
			};

			const [result, count] = await database.$transaction([
				database.lesson.findMany({
					select: {
						slug: true,
						title: true,
						lessonId: true,
						imgUrl: true,
						permissions: {
							select: {
								accessLevel: true
							}
						}
					},
					...paginate(pageSize, input.page),
					orderBy: { title: "asc" },
					where
				}),
				database.lesson.count({ where })
			]);

			const res = result.map(r => ({
				...r,
				accessLevel: r.permissions.reduce<AccessLevel>(
					(max, p) => (greaterAccessLevel(p.accessLevel, max) ? p.accessLevel : max),
					r.permissions[0].accessLevel // always at least one permission due to query is present
				)
			}));

			return {
				result: res,
				pageSize: pageSize,
				page: input.page,
				totalCount: count
			} satisfies Paginated<unknown>;
		}),
	create: authProcedure.input(lessonSchema).mutation(async ({ input, ctx }) => {
		// check permissions to provide skills (TODO provides no detailed feedback)
		const providedSkillIds = input.provides.map(s => s.id);
		if (!(await canProvideSkills(ctx.user, providedSkillIds))) {
			throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
		}
		// check permissions
		if (!(await canCreate(ctx.user))) {
			throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions." });
		}
		// prepare permissions for create (can throw)
		const permissions = await preparePermissionsForCreate(input.permissions);

		const ragCheck = input.ragEnabled ?? true;
		let hash: string | null = null;
		if (ragCheck && input.content.length) {
			hash = getRagVersionHash(JSON.stringify(input.content));
		}
		const createdLesson = await database.lesson.create({
			data: {
				...input,
				quiz: input.quiz ? (input.quiz as Prisma.JsonObject) : Prisma.JsonNull,
				authors: { connect: input.authors.map(a => ({ username: a.username })) },
				licenseId: input.licenseId,
				requires: { connect: input.requires.map(r => ({ id: r.id })) },
				provides: { connect: input.provides.map(r => ({ id: r.id })) },
				content: input.content as Prisma.InputJsonArray,
				lessonId: getRandomId(),
				meta: createLessonMeta(input) as unknown as Prisma.JsonObject,
				ragVersionHash: hash,
				ragEnabled: input.ragEnabled ?? true,
				permissions
			},
			select: {
				lessonId: true,
				slug: true,
				title: true,
				ragEnabled: true,
				ragVersionHash: true
			}
		});

		// bump up dependent courses version
		await database.course.updateMany({
			where: {
				provides: {
					some: {
						id: { in: providedSkillIds }
					}
				}
			},
			data: {
				version: { increment: 1 }
			}
		});

		console.log("[lessonRouter.create]: Lesson created by", ctx.user.name, createdLesson);
		await callRagJob(null, {
			...createdLesson,
			content: input.content as LessonContentType[]
		});

		return createdLesson;
	}),
	edit: authProcedure
		.input(z.object({ lessonId: z.string(), lesson: lessonSchema }))
		.mutation(async ({ input, ctx }) => {
			const currentLesson = await database.lesson.findUnique({
				where: { lessonId: input.lessonId },
				select: { provides: { select: { id: true } } }
			});
			const providedSkillIds = input.lesson.provides.map(s => s.id);
			const currentSkillIds = (currentLesson?.provides ?? []).map(s => s.id);
			// check permissions to provide skills (TODO provides no detailed feedback)
			if (!(await canProvideSkills(ctx.user, providedSkillIds, currentSkillIds))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}
			const permissions = await prepareResourceUpdate(
				ctx.user,
				input,
				input.lesson.permissions
			);
			//
			const ragCheck = input.lesson.ragEnabled ?? true;
			const hash =
				ragCheck && input.lesson.content.length
					? getRagVersionHash(JSON.stringify(input.lesson.content))
					: null;

			// update
			/**
			 * Fetch existing state and apply update in a single transaction to avoid
			 * a race condition where a concurrent edit could change ragEnabled between
			 * the two operations, leading to a missed deletion or double-embed.
			 */
			const [existing, updatedLesson] = await database.$transaction([
				database.lesson.findUnique({
					where: { lessonId: input.lessonId },
					select: { ragVersionHash: true, ragEnabled: true }
				}),
				database.lesson.update({
					where: { lessonId: input.lessonId },
					data: {
						...input.lesson,
						quiz: input.lesson.quiz
							? (input.lesson.quiz as Prisma.JsonObject)
							: Prisma.JsonNull,
						lessonId: input.lessonId,
						authors: {
							set: input.lesson.authors.map(a => ({ username: a.username }))
						},
						licenseId: input.lesson.licenseId,
						requires: {
							set: input.lesson.requires.map(r => ({ id: r.id }))
						},
						provides: {
							set: input.lesson.provides.map(r => ({ id: r.id }))
						},
						meta: createLessonMeta(input.lesson) as unknown as Prisma.JsonObject,
						ragVersionHash: hash,
						ragEnabled: input.lesson.ragEnabled ?? true,
						permissions: permissions
					},
					select: {
						lessonId: true,
						slug: true,
						title: true,
						ragVersionHash: true,
						ragEnabled: true
					}
				})
			]);

			await callRagJob(existing, {
				...updatedLesson,
				content: input.lesson.content as LessonContentType[]
			});

			return updatedLesson;
		}),
	findLinkedLessonEntities: authProcedure
		.input(z.object({ lessonId: z.string() }))
		.query(async ({ ctx, input }) => {
			if (!(await canEdit(ctx.user, input))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}
			const courses = await database.$queryRawUnsafe(buildLinkedLessonQuery(input.lessonId));
			return courses as (CourseModel & { permissions: ResourcePermissions })[];
		}),
	deleteLesson: authProcedure
		.input(z.object({ lessonId: z.string() }))
		.mutation(async ({ input, ctx }) => {
			if (!(await canDelete(ctx.user, input))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions." });
			}
			await deleteEmbedding(input.lessonId);
			return await database.lesson.delete({ where: { lessonId: input.lessonId } });
		}),

	getProgress: authorProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/lessons/{slug}/progress",
				tags: ["Lessons"],
				protect: true,
				summary: "Get lesson progress for a list of students (teachers/admins only)"
			}
		})
		.input(
			z.object({
				slug: z.string().describe("Unique slug of the lesson"),
				usernames: z
					.string()
					.optional()
					.describe(
						"Comma separated list of student usernames to get progress for, e.g. 'user1,user2'"
					)
			})
		)
		.output(
			z.array(
				z.object({
					username: z.string(),
					progress: z.number().min(0).max(1)
				})
			)
		)
		.query(async ({ input, ctx }) => {
			const usernames = input.usernames
				? input.usernames
						.split(",")
						.map(u => u.trim())
						.filter(Boolean)
				: [];

			if (usernames.length === 0) {
				return [];
			}

			// Check if lesson exists (404 if not)
			const lesson = await database.lesson.findUnique({
				where: { slug: input.slug },
				select: { lessonId: true }
			});

			if (!lesson) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Lesson not found for slug: ${input.slug}`
				});
			}

			// Check if user is authorized (403 if not)
			const userIsAuthor = await database.lesson.findFirst({
				where: {
					slug: input.slug,
					authors: { some: { username: ctx.user.name } }
				},
				select: { lessonId: true }
			});

			if (!userIsAuthor) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message: "You are not an author of this lesson."
				});
			}

			// Find valid users
			const validUsers = await database.user.findMany({
				where: {
					name: { in: usernames }
				},
				select: {
					name: true
				}
			});

			if (validUsers.length === 0) {
				return [];
			}

			// Get valid usernames
			const validUsernames = validUsers.map(u => u.name);

			// Find completed lessons for valid users only
			const completedLessons = await database.completedLesson.findMany({
				where: {
					lessonId: lesson.lessonId,
					username: { in: validUsernames }
				},
				select: {
					username: true
				}
			});

			return validUsers.map(user => {
				const completedCount = completedLessons.find(cl => cl.username === user.name)
					? 1
					: 0;
				return {
					username: user.name,
					progress: completedCount
				};
			});
		}),

	validateAttempt: authProcedure
		.input(
			z.object({
				lessonId: z.string(),
				lessonAttemptId: z.string()
			})
		)
		.query(async ({ input, ctx }) => {
			const data = await database.eventLog.findFirst({
				where: {
					username: ctx.user.name,
					type: "LESSON_OPEN",
					resourceId: input.lessonId
				},
				orderBy: { createdAt: "desc" },
				select: { createdAt: true, payload: true }
			});

			if (!data) {
				return { isValid: false, reason: "NO_OPEN_EVENT" };
			}

			const latestOpenEvent = {
				...data,
				payload: data.payload as EventTypeMap["LESSON_OPEN"]
			};

			const eventAttemptId = latestOpenEvent.payload.lessonAttemptId;

			// Falls attemptId im Event gespeichert ist, vergleiche
			if (eventAttemptId && eventAttemptId !== input.lessonAttemptId) {
				return { isValid: false, reason: "STALE_ATTEMPT" };
			}

			// Falls das LESSON_OPEN Event älter als 2h ist, ungültig
			const hoursSinceOpen = differenceInHours(new Date(), latestOpenEvent.createdAt);
			if (hoursSinceOpen > 2) {
				return { isValid: false, reason: "EXPIRED" };
			}

			return { isValid: true };
		}),
	save_subtitle: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "POST",
				path: "/lessons/save_subtitle",
				tags: ["Lessons"],
				protect: true,
				summary: "Store externally generated subtitles for a lesson"
			}
		})
		.input(saveSubtitleInputSchema)
		.output(
			z.object({
				message: z.string()
			})
		)
		.mutation(async ({ input }) => {
			const { lessonId, video_url, transcription } = input;
			const subtitleSrc = subtitleSrcSchema.parse(transcription);
			try {
				const [lesson, updatedLesson] = await save_subtitle_for_lesson(
					lessonId,
					video_url,
					subtitleSrc
				);
				await callRagJob(lesson, {
					...updatedLesson,
					content: updatedLesson.content as LessonContentType[]
				});
				return { message: "Subtitle saved" };
			} catch (error) {
				if (error instanceof Error) {
					throw new TRPCError({
						code: "NOT_FOUND",
						message: error.message
					});
				} else {
					throw new TRPCError({
						code: "INTERNAL_SERVER_ERROR",
						message: "An unknown error occurred"
					});
				}
			}
		})
});

export async function findLessons({
	title,
	authorName,
	skip,
	take
}: {
	title?: string;
	authorName?: string;
	skip?: number;
	take?: number;
}) {
	const where: Prisma.LessonWhereInput = {
		title:
			typeof title === "string" && title.length > 0
				? { contains: title, mode: "insensitive" }
				: undefined,
		authors: authorName ? { some: { username: authorName } } : undefined
	};

	const [lessons, count] = await database.$transaction([
		database.lesson.findMany({
			select: {
				lessonId: true,
				title: true,
				slug: true,
				updatedAt: true,
				authors: {
					select: { user: { select: { displayName: true } }, slug: true, imgUrl: true }
				}
			},
			orderBy: { updatedAt: "desc" },
			where,
			take,
			skip
		}),
		database.lesson.count({ where })
	]);

	return {
		lessons: lessons.map(lesson => ({
			...lesson,
			authors: lesson.authors.map(({ user, ...author }) => ({
				...author,
				displayName: user.displayName
			}))
		})),
		count
	};
}

async function callRagJob(
	oldLesson: {
		ragVersionHash: string | null;
		ragEnabled: boolean;
	} | null,
	newLesson: {
		lessonId: string;
		title: string;
		content: LessonContentType[];
		ragVersionHash: string | null;
		ragEnabled: boolean;
	}
): Promise<void> {
	try {
		if (newLesson.ragEnabled && newLesson.ragVersionHash) {
			const hashChanged = oldLesson?.ragVersionHash !== newLesson.ragVersionHash;
			if (hashChanged) {
				// Worker will handle deletion of old embeddings internally
				await enqueueRagEmbedJob(newLesson.lessonId, newLesson.title, newLesson.content);
			}
		} else if (!newLesson.ragEnabled && oldLesson?.ragEnabled) {
			// Only delete when transitioning enabled → disabled
			await deleteEmbedding(newLesson.lessonId);
		}
	} catch (error) {
		console.error("[LessonRouter] RAG processing failed after saving lesson", {
			lessonId: newLesson.lessonId,
			error
		});
	}
}

/**
 * Enqueue RAG embedding job
 *
 * Submit a RAG embedding job for the given lesson content.
 */
async function enqueueRagEmbedJob(
	lessonId: string,
	lessonTitle: string,
	lessonContent: LessonContentType[]
): Promise<string> {
	const preparedContent = await prepareRagContent(lessonContent, {
		lessonId,
		lessonTitle
	});
	const jobId = crypto.randomUUID();
	subscribeToJobEvents({
		jobId,
		jobType: "ragEmbed",
		onFinish: async () => {
			console.log("[LessonRouter] RAG job completed", {
				jobId,
				lessonId
			});
		},
		onAbort: async (cause: string) => {
			console.error(
				"[LessonRouter] RAG job aborted",
				{
					lessonId,
					error: new Error(cause)
				},
				{ jobId }
			);
		},
		onError: async (errorMsg: string) => {
			console.error(
				"[LessonRouter] RAG job error",
				{
					lessonId,
					error: errorMsg
				},
				{ jobId }
			);
		}
	});
	await workerServiceClient.submitJob.mutate({
		jobId,
		jobType: "ragEmbed",
		payload: {
			lessonId,
			lessonTitle,
			pdfBuffers: preparedContent.pdfBuffers,
			articleTexts: preparedContent.articleTexts,
			transcriptTexts: preparedContent.transcriptTexts,
			htmlPages: preparedContent.htmlPages,
			h5pSources: preparedContent.h5pSources
		}
	});
	return jobId;
}
