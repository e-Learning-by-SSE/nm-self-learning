import { canCreate } from "@self-learning/api";
import { trpc } from "@self-learning/api-client";
import { CourseEditor, CourseFormModel } from "@self-learning/teaching";
import { LoadingBox, showToast } from "@self-learning/ui/common";
import { Unauthorized, useCanCreate, useRequiredSession } from "@self-learning/ui/layouts";
import { withAuth } from "@self-learning/util/auth/server";
import { useRouter } from "next/router";
import { withTranslations } from "@self-learning/api";
import { useTranslation } from "next-i18next";
import { CourseType } from "@self-learning/database";

export type CourseSaveResult = {
	courseId: string;
	slug: string;
	title: string;
	version: number;
};

export default function CreateCoursePage() {
	const { t } = useTranslation("pages-course-create");
	const { mutateAsync: createCourse } = trpc.course.create.useMutation();
	const { mutateAsync: addCourse } = trpc.specialization.addCourse.useMutation();
	const router = useRouter();
	const { subjectId, specializationId } = router.query;
	const session = useRequiredSession();
	const canCreateResource = useCanCreate();
	const author = session.data?.user.name;

	async function onSubmit(course: CourseFormModel): Promise<CourseSaveResult> {
		try {
			const created = await createCourse(course);
			if (subjectId && specializationId) {
				await addCourse({
					subjectId: subjectId as string,
					specializationId: specializationId as string,
					courseId: created.courseId
				});
			}
			showToast({ type: "success", title: t("Course_Created"), subtitle: created.title });
			await router.replace(`/teaching/courses/edit/${created.courseId}`);
			return created;
		} catch (error) {
			console.error(error);
			showToast({
				type: "error",
				title: t("common:Error"),
				subtitle: JSON.stringify(error, null, 2)
			});
			throw error;
		}
	}

	if (session.status === "loading") {
		return <LoadingBox />;
	}

	if (!canCreateResource) {
		return <Unauthorized>{t("Group_Membership_Required")}</Unauthorized>;
	}

	return (
		<>
			{router.isReady && (
				<CourseEditor
					onSubmit={onSubmit}
					course={{
						permissions: [],
						courseId: "",
						title: "",
						slug: "",
						description: "",
						subtitle: "",
						imgUrl: "",
						subjectId: null,
						content: [],
						authors: author ? [{ username: author }] : [],
						requires: [],
						provides: [],
						type: CourseType.STATIC,
						version: 1
					}}
				/>
			)}
		</>
	);
}

export const getServerSideProps = withTranslations(
	["feature-teaching", "common", "feature-question-types", "kee", "pages-course-create"],
	withAuth(async (_ctx, user) => {
		if (!(await canCreate(user))) {
			return { redirect: { destination: "/403", permanent: false } };
		}
		return { props: {} };
	})
);
