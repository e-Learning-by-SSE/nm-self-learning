import { PuzzlePieceIcon } from "@heroicons/react/24/solid";
import { AccessLevel } from "@self-learning/database";
import { database } from "@self-learning/database/server";
import { CourseContent, CourseMeta, extractLessonIds, ResolvedValue } from "@self-learning/types";
import {
	CategoryDeleteButton,
	I18N_NAMESPACE as NS_TEACHING,
	SpecializationHeader
} from "@self-learning/teaching";
import { ImageCard, ImageCardBadge, Tooltip } from "@self-learning/ui/common";
import { ItemCardGrid, testResourceGuard } from "@self-learning/ui/layouts";
import { VoidSvg } from "@self-learning/ui/static";
import Link from "next/link";
import { useTranslation } from "next-i18next";
import { getServerSession } from "next-auth";
import { authOptions } from "@self-learning/util/auth/server";
import { withTranslations } from "@self-learning/api";
import { CourseType } from "@self-learning/database";
import { useRouter } from "next/router";

type SpecializationPageProps = {
	specialization: Omit<ResolvedValue<typeof getSpecialization>, "permissions">;
	canEdit: boolean;
	canDelete: boolean;
};

const I18N_NAMESPACE = "pages-subjects";

function hasLearningContent(course: { type: CourseType; content: unknown }): boolean {
	if (course.type !== CourseType.DYNAMIC) return true;
	const content = Array.isArray(course.content) ? (course.content as CourseContent) : [];
	return extractLessonIds(content).length > 0;
}

export const getServerSideProps = withTranslations<SpecializationPageProps>(
	[...NS_TEACHING, I18N_NAMESPACE],
	async ctx => {
		const { req, res, params } = ctx;

		const session = await getServerSession(req, res, authOptions);

		const specializationSlug = params?.specializationSlug;

		if (typeof specializationSlug !== "string") {
			throw new Error("[specializationSlug] must be a string.");
		}

		const specialization = await getSpecialization(specializationSlug);
		if (!specialization) {
			return { notFound: true };
		}

		const { permissions, courses, ...publicSpecialization } = specialization;
		const filteredSpecialization = {
			...publicSpecialization,
			courses: courses.filter(hasLearningContent)
		};
		const canEdit =
			!!session?.user && testResourceGuard(session.user, AccessLevel.EDIT, permissions);
		const canDelete =
			!!session?.user && testResourceGuard(session.user, AccessLevel.FULL, permissions);

		return {
			props: {
				specialization: filteredSpecialization,
				canEdit,
				canDelete
			}
		};
	}
);

async function getSpecialization(specializationSlug: string) {
	return await database.specialization.findUnique({
		where: { slug: specializationSlug },
		select: {
			specializationId: true,
			subjectId: true,
			permissions: { select: { groupId: true, accessLevel: true } },
			imgUrlBanner: true,
			slug: true,
			title: true,
			subtitle: true,
			courses: {
				orderBy: { title: "asc" },
				select: {
					version: true,
					type: true,
					slug: true,
					imgUrl: true,
					title: true,
					subtitle: true,
					meta: true,
					content: true // to determine if a dynamic course has a default lesson path
				}
			},
			subject: {
				select: {
					slug: true,
					title: true
				}
			}
		}
	});
}

export default function SpecializationPage({
	specialization,
	canEdit,
	canDelete
}: SpecializationPageProps) {
	const { subject, courses } = specialization;
	const router = useRouter();
	const { t } = useTranslation(I18N_NAMESPACE);

	return (
		<div className="pb-32">
			<SpecializationHeader
				specialization={specialization}
				parentLink={`/subjects/${subject.slug}`}
				canEdit={canEdit}
				deleteAction={
					canDelete ? (
						<CategoryDeleteButton
							category={{
								kind: "specialization",
								id: specialization.specializationId,
								title: specialization.title
							}}
							onDeleted={() => void router.push(`/subjects/${subject.slug}`)}
						/>
					) : undefined
				}
			/>
			<div className="mx-auto flex max-w-(--breakpoint-xl) flex-col px-4 pt-8 xl:px-0">
				{courses.length > 0 ? (
					<ItemCardGrid>
						{[...courses].map(course => (
							<CourseCard key={course.slug} course={course} />
						))}
					</ItemCardGrid>
				) : (
					<div className="grid gap-16 pt-16">
						<span className="mx-auto font-semibold">{t("Empty_Content")}</span>
						<div className="mx-auto w-full max-w-md ">
							<VoidSvg />
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

function CourseCard({
	course
}: {
	course: SpecializationPageProps["specialization"]["courses"][0];
}) {
	const { t } = useTranslation("feature-teaching");
	const { t: t_page } = useTranslation(I18N_NAMESPACE);
	const meta = course.meta as CourseMeta;
	const isStatic = course.type === CourseType.STATIC;
	const type = t_page(isStatic ? "Course_Type_Static" : "Course_Type_Dynamic");

	return (
		<Link href={`/courses/${course.slug}`} className="flex">
			<ImageCard
				slug={course.slug}
				imgUrl={course.imgUrl}
				title={course.title}
				subtitle={course.subtitle}
				badge={
					// Same static/dynamic explanation as on the author dashboard.
					<Tooltip
						content={
							isStatic
								? t("Course_Type_Static_Tooltip")
								: t("Course_Type_Dynamic_Tooltip")
						}
					>
						<ImageCardBadge text={type} className="bg-c-primary" />
					</Tooltip>
				}
				footer={
					<span className="flex items-center gap-3 text-sm font-semibold text-c-primary">
						<PuzzlePieceIcon className="h-5" />
						<span>{t_page("Lesson_Count", { count: meta.lessonCount })}</span>
					</span>
				}
			/>
		</Link>
	);
}
