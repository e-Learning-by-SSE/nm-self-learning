import { PencilIcon, PlusIcon } from "@heroicons/react/24/solid";
import { trpc } from "@self-learning/api-client";
import {
	I18N_NAMESPACE as NS_UI_COMMON,
	ImageOrPlaceholder,
	LoadingBox,
	Paginator,
	Table,
	TableDataColumn,
	TableHeaderColumn,
	IconOnlyButton
} from "@self-learning/ui/common";
import { SearchField } from "@self-learning/ui/forms";
import { AdminGuard, CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import Link from "next/link";
import { useRouter } from "next/router";
import { withTranslations } from "@self-learning/api";
import { keepPreviousData } from "@tanstack/react-query";
import { CourseDeleteOption, I18N_NAMESPACE as NS_TEACHING } from "@self-learning/teaching";
import { useTranslation } from "next-i18next";

export default function CoursesPage() {
	const router = useRouter();
	const { t: t_common } = useTranslation("common");
	const { t: t_teaching } = useTranslation("feature-teaching");
	const { page = 1, title: titleRaw } = router.query;
	const title = typeof titleRaw === "string" ? titleRaw : "";
	const pageNumber = typeof page === "string" ? Number(page) : 1;
	const { data } = trpc.course.findMany.useQuery(
		{ title, page: pageNumber },
		{
			staleTime: 10_000,
			placeholderData: keepPreviousData,
			enabled: router.isReady
		}
	);

	const session = useRequiredSession();
	if (session.data?.user.role !== "ADMIN") {
		return <AdminGuard></AdminGuard>;
	}

	if (!router.isReady) {
		return <LoadingBox />;
	}

	return (
		<CenteredSection>
			<div className="mb-16 flex items-center justify-between gap-4">
				<h1 className="text-5xl">{t_common("Course_other")}</h1>

				<Link href="/teaching/courses/create" className="btn-primary flex w-fit">
					<PlusIcon className="h-5" />
					<span>{t_teaching("Create_Course")}</span>
				</Link>
			</div>

			<SearchField
				placeholder={t_common("Search_By_Title_Placeholder")}
				value={title}
				onChange={e => {
					router.push(
						{
							pathname: router.pathname,
							query: {
								...router.query,
								title: e.target.value,
								page: 1
							}
						},
						undefined,
						{ shallow: true }
					);
				}}
			/>

			<Table
				head={
					<>
						<TableHeaderColumn></TableHeaderColumn>
						<TableHeaderColumn>{t_common("Title")}</TableHeaderColumn>
						<TableHeaderColumn>{t_common("By")}</TableHeaderColumn>
						<TableHeaderColumn></TableHeaderColumn>
					</>
				}
			>
				{data?.result.map(course => (
					<tr key={course.courseId}>
						<TableDataColumn>
							<ImageOrPlaceholder
								src={course.imgUrl ?? undefined}
								className="h-16 w-24 rounded-lg object-cover"
							/>
						</TableDataColumn>

						<TableDataColumn>
							<Link
								className="text-sm font-medium hover:text-c-primary"
								href={`/courses/${course.slug}`}
							>
								{course.title}
							</Link>
						</TableDataColumn>

						<TableDataColumn>
							<span className="text-c-text-muted">
								{course.authors.map(a => a.displayName).join(", ")}
							</span>
						</TableDataColumn>

						<TableDataColumn>
							<Link href={`/teaching/courses/edit/${course.courseId}`}>
								<IconOnlyButton
									icon={<PencilIcon className="h-5 w-5" />}
									className="btn-stroked"
									title={t_teaching("Edit_Course")}
								/>
							</Link>
							<CourseDeleteOption
								id={course.courseId}
								slug={course.slug}
								title={course.title}
							/>
						</TableDataColumn>
					</tr>
				))}
			</Table>

			{data?.result && <Paginator pagination={data} url={`/admin/courses?title=${title}`} />}
		</CenteredSection>
	);
}

export const getServerSideProps = withTranslations(
	Array.from(new Set(["common", "pages-dashboard", ...NS_UI_COMMON, ...NS_TEACHING]))
);
