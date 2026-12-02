import { AccessLevel, CourseType } from "@self-learning/database";
import { database, Prisma } from "@self-learning/database/server";
import {
	courseFormSchema,
	mapCourseFormToInsert,
	mapCourseFormToUpdate
} from "@self-learning/teaching";
import { getFullCourseExport } from "@self-learning/teaching/server";
import {
	CourseChapter,
	CourseContent,
	courseContentSchema,
	CourseMeta,
	createCourseMeta,
	extractLessonIds,
	greaterAccessLevel,
	LessonMeta
} from "@self-learning/types";
import {
	getRandomId,
	getTopLevelSkillIds,
	paginate,
	Paginated,
	paginationSchema
} from "@self-learning/util/common";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { authProcedure, authorProcedure, t } from "../trpc";
import { getCourseResource } from "../../permissions/course.utils";
import {
	canCreate,
	canDelete,
	canEdit,
	canProvideSkills,
	preparePermissionsForCreate,
	prepareResourceUpdate
} from "../../permissions/permission.service";
import { mapCourseContent } from "@self-learning/course";
import { enqueueCourseGraphJob, enqueueCoursePath } from "../../learning-path/learning-path";
import { graphResponseSchema } from "@self-learning/worker-api";

export const courseRouter = t.router({
	listAvailableCourses: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/courses",
				tags: ["Courses"],
				protect: true,
				summary: "Search available courses"
			}
		})
		.input(
			paginationSchema.extend({
				title: z
					.string()
					.describe(
						"Title of the course to search for. Keep empty to list all; includes insensitive search and contains search."
					)
					.optional(),
				specializationId: z
					.string()
					.describe("Filter by assigned specializations")
					.optional(),
				authorId: z.string().describe("Filter by author username").optional(),
				pageSize: z.number().describe("Number of results per page").optional()
			})
		)
		.output(
			z.object({
				result: z.array(z.object({ title: z.string(), slug: z.string() })),
				pageSize: z.number(),
				page: z.number(),
				totalCount: z.number()
			})
		)
		.query(async ({ input }) => {
			const pageSize = input.pageSize ?? 20;

			const where: Prisma.CourseWhereInput = {
				title:
					input.title && input.title.length > 0
						? { contains: input.title, mode: "insensitive" }
						: undefined,
				specializations: input.specializationId
					? { some: { specializationId: input.specializationId } }
					: undefined,
				authors: input.authorId ? { some: { username: input.authorId } } : undefined
			};

			const result = await database.course.findMany({
				select: { slug: true, title: true },
				...paginate(pageSize, input.page),
				orderBy: { title: "asc" },
				where
			});

			return {
				result,
				pageSize: pageSize,
				page: input.page,
				totalCount: result.length
			} satisfies Paginated<{ title: string; slug: string }>;
		}),
	getCourseData: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/courses/{slug}",
				tags: ["Courses"],
				protect: true,
				summary: "Get course description by slug"
			}
		})
		.input(z.object({ slug: z.string().describe("Unique slug of the course to get") }))
		.output(
			z.object({
				title: z.string(),
				subtitle: z.string(),
				slug: z.string(),
				lessons: z.number(),
				description: z.string().nullable()
			})
		)
		.query(async ({ input }) => {
			const course = await database.course.findUnique({ where: { slug: input.slug } });

			if (!course) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Course not found for slug: ${input.slug}`
				});
			}

			return {
				title: course.title,
				subtitle: course.subtitle,
				slug: course.slug,
				lessons: (course.meta as CourseMeta).lessonCount,
				description: course.description
			};
		}),
	getMyCourses: authProcedure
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

			const where: Prisma.CourseWhereInput = {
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
				database.course.findMany({
					select: {
						slug: true,
						title: true,
						courseId: true,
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
				database.course.count({ where })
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
	findMany: t.procedure
		.input(
			paginationSchema.extend({
				title: z.string().optional(),
				specializationId: z.string().optional(),
				type: z.enum(CourseType).optional()
			})
		)
		.query(async ({ input }) => {
			const pageSize = 15;

			const where: Prisma.CourseWhereInput = {
				title:
					input.title && input.title.length > 0
						? { contains: input.title, mode: "insensitive" }
						: undefined,
				specializations: input.specializationId
					? { some: { specializationId: input.specializationId } }
					: undefined,
				type: input.type
			};

			const [resultCourse, count] = await database.$transaction([
				database.course.findMany({
					select: {
						courseId: true,
						slug: true,
						imgUrl: true,
						title: true,
						authors: { select: { user: { select: { displayName: true } } } },
						subject: { select: { subjectId: true, title: true } }
					},
					...paginate(pageSize, input.page),
					orderBy: { title: "asc" },
					where
				}),
				database.course.count({ where })
			]);

			const result = resultCourse
				.map(course => ({
					...course,
					authors: course.authors.map(({ user }) => ({ displayName: user.displayName }))
				}))
				.sort((a, b) => a.title.localeCompare(b.title));

			return {
				result,
				pageSize: pageSize,
				page: input.page,
				totalCount: count
			} satisfies Paginated<unknown>;
		}),
	getDefaultPathPreview: t.procedure
		.meta({
			description: "Returns the default path (preview during editing) of a dynamic course"
		})
		.input(z.object({ slug: z.string() }))
		.query(async ({ input }) => {
			const course = await database.course.findUniqueOrThrow({
				where: { slug: input.slug },
				select: {
					content: true
				}
			});

			return await extractCoursePathContent(course.content);
		}),
	getContent: authProcedure
		.meta({
			description: "Returns the content of a static/dynamic course"
		})
		.input(z.object({ slug: z.string() }))
		.query(async ({ input, ctx }) => {
			// Obtain course definition (static or dynamic)
			const course = await database.course.findUniqueOrThrow({
				where: { slug: input.slug },
				select: {
					content: true,
					type: true,
					slug: true
				}
			});

			// Check if its dynamic and generate content
			let raw: Prisma.JsonValue = course.content;
			if (course.type === CourseType.DYNAMIC && ctx.user?.name) {
				// Obtain individual learning path
				const dynCourse = await database.generatedLessonPath.findUnique({
					where: {
						slug_username: {
							slug: course.slug,
							username: ctx.user.name
						}
					},
					select: {
						content: true
					}
				});
				console.log("Use Dyn content");
				raw = dynCourse?.content ?? course.content;
			}

			return await extractCoursePathContent(raw);
		}),
	getCourse: authorProcedure
		.input(z.object({ slug: z.string() }))
		.output(courseFormSchema)
		.query(async ({ input }) => {
			const course = await database.course.findUniqueOrThrow({
				where: { slug: input.slug },
				include: {
					authors: true,
					provides: {
						include: {
							children: true,
							parents: true
						}
					},
					requires: {
						include: {
							children: true,
							parents: true
						}
					},
					specializations: true,
					permissions: {
						select: {
							groupId: true,
							group: true,
							accessLevel: true
						}
					}
				}
			});

			return {
				courseId: course.courseId,
				subjectId: course.subjectId ?? null,
				slug: course.slug,
				title: course.title,
				subtitle: course.subtitle ?? "",
				description: course.description ?? null,
				imgUrl: course.imgUrl ?? null,

				content: parseCourseContent(course.content),

				specializations: course.specializations ?? [],

				authors: course.authors,

				type: course.type,
				version: course.version,

				provides: course.provides.map(s => ({
					id: s.id,
					name: s.name,
					description: s.description ?? null,
					authorId: s.authorId,
					children: s.children.map(child => child.id),
					parents: s.parents.map(parent => parent.id)
				})),

				requires: course.requires.map(s => ({
					id: s.id,
					name: s.name,
					description: s.description ?? null,
					authorId: s.authorId,
					children: s.children.map(child => child.id),
					parents: s.parents.map(parent => parent.id)
				})),

				permissions: course.permissions.map(p => ({
					groupId: p.groupId,
					groupName: p.group.name,
					accessLevel: p.accessLevel
				}))
			};
		}),
	updateDefaultPath: authProcedure
		.input(
			z.object({
				slug: z.string()
			})
		)
		.mutation(async ({ input }) => {
			// TODO any permissions? I think VIEW is enough
			const course = await database.course.findUnique({
				where: { slug: input.slug },
				select: {
					courseId: true,
					title: true,
					type: true,
					authors: true,
					subtitle: true,
					slug: true,
					description: true,
					imgUrl: true,
					provides: {
						select: {
							id: true,
							name: true,
							description: true,
							authorId: true,
							children: { select: { id: true } }
						}
					},
					requires: {
						select: {
							id: true,
							name: true,
							description: true,
							authorId: true,
							children: { select: { id: true } }
						}
					}
				}
			});
			if (!course) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Failed to find requested course"
				});
			}
			if (course.type !== CourseType.DYNAMIC) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Requested course is not dynamic"
				});
			}

			// TODO SE: Risky, but needed to ensure that preview is re-computed and used in future
			// However, this will remove all linked content (ctx lessons)
			await database.course.update({
				where: { courseId: course.courseId },
				data: {
					content: [],
					meta: createCourseMeta({ content: [] })
				}
			});

			const jobId = enqueueCoursePath({
				course,
				onFinish: async result => {
					console.log("Course path generation result:", result);
					if (result) {
						const content: CourseContent = await mapCourseContent([
							{
								title: "generatedLessonPathTitle",
								description: "generatedLessonPathDescription",
								content: (result.lessonIds ?? []).map(lessonId => ({ lessonId }))
							} as CourseChapter
						]);

						await database.course.update({
							where: { courseId: course.courseId },
							data: {
								content: content,
								meta: createCourseMeta({ content: content })
							}
						});
					} else {
						// Store empty content (no chapter, no lesson) to indicate that the path generation failed
						await database.course.update({
							where: { courseId: course.courseId },
							data: {
								content: [],
								meta: createCourseMeta({ content: [] })
							}
						});
					}
				}
			});

			return jobId;
		}),
	createCourseGraphJob: authProcedure
		.input(
			z.object({
				courseId: z.string()
			})
		)
		.mutation(async ({ input }) => {
			return await enqueueCourseGraphJob({
				courseId: input.courseId,
				onFinish: () => {}
			});
		}),
	getGraphContent: authProcedure.input(graphResponseSchema).query(async ({ input }) => {
		const [skills, learningUnits] = await Promise.all([
			database.skill.findMany({
				select: {
					id: true,
					name: true,
					children: { select: { id: true } }
				}
			}),
			database.lesson.findMany({
				select: {
					lessonId: true,
					title: true,
					slug: true,
					requires: { select: { id: true } },
					provides: { select: { id: true } }
				},
				where: {
					lessonId: { in: input.learningUnits }
				}
			})
		]);
		const topLevelSkillIds = getTopLevelSkillIds(skills);
		const skillsById = new Map(skills.map(skill => [skill.id, skill]));
		const graphSkillIds = new Set(input.skills);
		return {
			skills: skills
				.filter(skill => graphSkillIds.has(skill.id))
				.map(skill => {
					const root = skillsById.get(topLevelSkillIds.get(skill.id) ?? "");
					return {
						...skill,
						topLevelParent: root ? { id: root.id, name: root.name } : null
					};
				}),
			learningUnits,
			edges: input.edges
		};
	}),
	createLessonPath: authProcedure
		.input(
			z.object({
				courseId: z.string()
			})
		)
		.mutation(async ({ input, ctx }) => {
			// TODO any permissions? I think VIEW is enough
			const course = await database.course.findUnique({
				where: { courseId: input.courseId },
				select: {
					courseId: true,
					version: true,
					type: true,
					slug: true,
					provides: {
						select: {
							id: true,
							children: {
								// Needed for nestedSkills
								select: { id: true }
							}
						}
					},
					requires: {
						select: {
							id: true,
							children: {
								// Needed for nestedSkills
								select: { id: true }
							}
						}
					}
				}
			});
			if (!course) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Failed to find requested course"
				});
			}
			if (course.type !== CourseType.DYNAMIC) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Requested course is not dynamic"
				});
			}

			const jobId = await enqueueCoursePath({
				course,
				onFinish: async result => {
					const courseChapter: CourseChapter = {
						title: "",
						description: "",
						content: (result.lessonIds ?? []).map(id => ({ lessonId: id }))
					};

					const pathData = {
						content: [courseChapter],
						courseVersion: course.version,
						meta: createCourseMeta({ content: [courseChapter] })
					};

					// One path per (course, student): regenerating replaces the previous path.
					await database.generatedLessonPath.upsert({
						where: { slug_username: { slug: course.slug, username: ctx.user.name } },
						create: {
							...pathData,
							slug: course.slug,
							courseId: input.courseId,
							username: ctx.user.name
						},
						update: pathData
					});
				},
				userId: ctx.user.id
			});

			return jobId;
		}),
	getSkillContext: authProcedure
		.input(
			z.object({
				courseId: z.string()
			})
		)
		.query(async ({ input }) => {
			return await getSkillContext(input.courseId);
		}),
	fullExport: t.procedure
		.input(z.object({ slug: z.string(), includeEmails: z.boolean().optional() }))
		.query(async ({ input, ctx }) => {
			const fullExport = await getFullCourseExport(input.slug);
			const isOERCompatible = fullExport.lessons.every(
				lesson => lesson.license?.oerCompatible !== false
			);
			const hasEditAccess =
				(!isOERCompatible || input.includeEmails) && ctx.user
					? await canEdit(ctx.user, fullExport.course)
					: false;

			if (!isOERCompatible && !hasEditAccess) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message:
						"Content is neither OER-compatible nor the user has edit permission. Export not allowed."
				});
			}

			if (input.includeEmails && hasEditAccess) {
				const course = await database.course.findUniqueOrThrow({
					where: { courseId: fullExport.course.courseId },
					select: {
						authors: {
							select: { user: { select: { displayName: true, email: true } } }
						}
					}
				});
				fullExport.course.authors = course.authors.map(({ user }) => ({
					displayName: user.displayName,
					email: user.email
				}));
			}

			return { ...fullExport, storageServerPublicUrl: process.env.STORAGE_SERVER_PUBLIC_URL };
		}),
	create: authProcedure.input(courseFormSchema).mutation(async ({ input, ctx }) => {
		// TODO do I need any course type dependent checks here?
		if (input.authors.length <= 0 && ctx.user.role !== "ADMIN") {
			throw new TRPCError({
				code: "FORBIDDEN",
				message:
					"Deleting the last author as is not allowed, except for Admin Users. Contact the side administrator for more information. "
			});
		}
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

		const courseForDb = mapCourseFormToInsert(input, getRandomId(), permissions);

		const created = await database.course.create({
			data: courseForDb,
			select: { title: true, slug: true, courseId: true, version: true }
		});

		console.log("[courseRouter.create]: Course created by", ctx.user.name, created);
		return created;
	}),
	edit: authProcedure
		.input(z.object({ courseId: z.string(), course: courseFormSchema }))
		.mutation(async ({ input, ctx }) => {
			const permissions = await prepareResourceUpdate(
				ctx.user,
				input,
				input.course.permissions
			);
			const courseForDb = mapCourseFormToUpdate(input.course, input.courseId, permissions);

			return database.$transaction(async tx => {
				const prevCourse = await tx.course.findUnique({
					where: { courseId: input.courseId },
					select: {
						version: true,
						type: true,
						content: true,
						context: true,
						requires: true,
						provides: true
					}
				});

				// check permissions to provide skills (TODO provides no detailed feedback)
				const providedSkillIds = input.course.provides.map(s => s.id);
				const prevProvidedSkillIds = (prevCourse?.provides ?? []).map(s => s.id);
				if (!(await canProvideSkills(ctx.user, providedSkillIds, prevProvidedSkillIds))) {
					throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
				}

				// If [skills | lessons] have changed => increment course version
				// Previous [skills | lessons]
				const lessonIds =
					prevCourse?.type === CourseType.DYNAMIC && Array.isArray(prevCourse.context)
						? prevCourse.context.filter(
								(lessonId): lessonId is string => typeof lessonId === "string"
							)
						: extractLessonIds(parseCourseContent(prevCourse?.content ?? []));
				const skillIds = [
					...(prevCourse?.requires ?? []),
					...(prevCourse?.provides ?? [])
				].flatMap(requirement => requirement.id);

				// Current [skills | lessons]
				const newLessonIds =
					input.course.type === CourseType.DYNAMIC
						? (input.course.context ?? [])
						: extractLessonIds(input.course.content);
				const newSkillIds = [...input.course.requires, ...input.course.provides].map(
					requirement => requirement.id
				);

				// Determine change
				const lessonsChanged =
					lessonIds.some(id => !newLessonIds.includes(id)) ||
					newLessonIds.some(id => !lessonIds.includes(id));
				const skillsChanged =
					skillIds.some(id => !newSkillIds.includes(id)) ||
					newSkillIds.some(id => !skillIds.includes(id));

				if (
					(lessonsChanged || skillsChanged) &&
					prevCourse?.version === courseForDb.version
				) {
					const prevVersion = input.course.version ?? prevCourse?.version ?? 1;
					courseForDb.version = prevVersion + 1;
				}

				return await tx.course.update({
					where: { courseId: input.courseId },
					data: courseForDb,
					select: { title: true, slug: true, courseId: true, version: true }
				});
			});
		}),
	deleteCourse: authProcedure
		.input(z.object({ slug: z.string() }))
		.mutation(async ({ input, ctx }) => {
			const resource = await getCourseResource(input.slug);
			if (!(await canDelete(ctx.user, resource))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}
			return database.course.delete({
				where: { slug: input.slug }
			});
		}),
	findLinkedEntities: authProcedure
		.input(z.object({ courseId: z.string() }))
		.query(async ({ input, ctx }) => {
			if (!(await canEdit(ctx.user, input))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}
			const course = await database.course.findUnique({
				where: input,
				include: {
					specializations: {
						include: {
							subject: true,
							permissions: {
								select: {
									accessLevel: true,
									groupId: true
								}
							}
						}
					},
					subject: {
						include: {
							permissions: {
								select: {
									accessLevel: true,
									groupId: true
								}
							}
						}
					}
				}
			});
			return course;
		}),

	getProgress: authProcedure
		.meta({
			openapi: {
				enabled: true,
				method: "GET",
				path: "/courses/{slug}/progress",
				tags: ["Courses"],
				protect: true,
				summary: "Get course progress for a list of students (teachers/admins only)"
			}
		})
		.input(
			z.object({
				slug: z.string().describe("Unique slug of the course"),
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
				z.object({ username: z.string(), progress: z.number().min(0).max(100).nullable() })
			)
		)
		.query(async ({ input, ctx }) => {
			const usernames = input.usernames
				? input.usernames
						.split(",")
						.map(u => u.trim())
						.filter(Boolean)
				: [];

			// check if course exists (404 if not)
			const course = await database.course.findUnique({
				where: { slug: input.slug },
				select: { courseId: true, content: true }
			});

			if (!course) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: `Course not found for slug: ${input.slug}`
				});
			}

			if (!(await canEdit(ctx.user, course))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}

			const content = (course.content ?? []) as CourseContent;
			const lessonIds = extractLessonIds(content);
			const totalLessons = lessonIds.length;

			if (totalLessons === 0) {
				return usernames.map(username => ({ username, progress: null }));
			}

			// Find enrolled students from input usernames in this course
			const enrollments = await database.enrollment.findMany({
				where: { courseId: course.courseId, username: { in: usernames } },
				select: { username: true }
			});

			if (enrollments.length === 0) {
				return [];
			}

			// Count completed lessons per student
			const completedLessons = await database.completedLesson.groupBy({
				by: ["username"],
				where: {
					courseId: course.courseId,
					lessonId: { in: lessonIds },
					username: { in: enrollments.map(e => e.username) }
				},
				_count: { lessonId: true }
			});

			return enrollments.map(enrollment => {
				const completedCount =
					completedLessons.find(c => c.username === enrollment.username)?._count
						.lessonId ?? 0;
				const progressPercent = Math.round((completedCount / totalLessons) * 100);
				return { username: enrollment.username, progress: progressPercent };
			});
		}),
	removeLesson: authProcedure
		.input(z.object({ courseId: z.string(), lessonId: z.string() }))
		.mutation(async ({ input, ctx }) => {
			if (!(await canEdit(ctx.user, { courseId: input.courseId }))) {
				throw new TRPCError({ code: "FORBIDDEN", message: "Insufficient permissions" });
			}
			const course = await database.course.findUniqueOrThrow({
				where: { courseId: input.courseId },
				select: { content: true }
			});
			const content = parseCourseContent(course.content);
			const newContent = content.map(chapter => ({
				...chapter,
				content: chapter.content.filter(lesson => lesson.lessonId !== input.lessonId)
			}));
			return database.course.update({
				where: { courseId: input.courseId },
				data: { content: newContent },
				select: { courseId: true }
			});
		})
});

async function extractCoursePathContent(raw: Prisma.JsonValue) {
	const content = parseCourseContent(raw);

	const lessonIds = extractLessonIds(content);

	const lessons = await database.lesson.findMany({
		where: { lessonId: { in: lessonIds } },
		select: {
			lessonId: true,
			slug: true,
			title: true,
			meta: true
		}
	});

	const lessonMap: {
		[lessonId: string]: {
			title: string;
			lessonId: string;
			slug: string;
			meta: LessonMeta;
		};
	} = {};

	for (const lesson of lessons) {
		lessonMap[lesson.lessonId] = lesson as (typeof lessons)[0] & { meta: LessonMeta };
	}

	return { content, lessonMap };
}

/**
 * Gathers required and provided skill ids of the course and its lessons (from default content)
 * @param courseId - id of course to get context for
 * @returns object with course requires and provides, as well as its lessons with requires and provides
 */
async function getSkillContext(courseId: string) {
	const course = await database.course.findUnique({
		where: { courseId },
		select: {
			type: true,
			courseId: true,
			context: true,
			requires: { select: { id: true } },
			provides: { select: { id: true } }
		}
	});
	if (!course) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: `Course not found for id: ${courseId}`
		});
	}

	const lessonIds = (course.context ?? []) as string[];
	const lessons = lessonIds.length
		? await database.lesson.findMany({
				where: { lessonId: { in: lessonIds } },
				select: {
					lessonId: true,
					requires: { select: { id: true } },
					provides: { select: { id: true } }
				}
			})
		: [];

	const flattenSkillId = (skill: { id: string }) => skill.id;

	return {
		type: course.type,
		courseId: course.courseId,
		requires: course.requires.map(flattenSkillId),
		provides: course.provides.map(flattenSkillId),
		lessons: lessons.map(lesson => ({
			lessonId: lesson.lessonId,
			requires: lesson.requires.map(flattenSkillId),
			provides: lesson.provides.map(flattenSkillId)
		}))
	};
}

function parseCourseContent(raw: Prisma.JsonValue): CourseContent {
	const result = courseContentSchema.safeParse(raw);

	return result.success ? result.data : [];
}
