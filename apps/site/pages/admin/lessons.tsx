import { PencilIcon, PlusIcon } from "@heroicons/react/24/solid";
import { trpc } from "@self-learning/api-client";
import {
	I18N_NAMESPACE as NS_UI_COMMON,
	LoadingBox,
	Paginator,
	Table,
	TableDataColumn,
	TableHeaderColumn,
	IconOnlyButton
} from "@self-learning/ui/common";
import { SearchField } from "@self-learning/ui/forms";
import { AdminGuard, CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import { formatDateDistanceToNow } from "@self-learning/util/common";
import Link from "next/link";
import { useRouter } from "next/router";
import { withTranslations } from "@self-learning/api";
import { I18N_NAMESPACE as NS_TEACHING, LessonDeleteOption } from "@self-learning/teaching";
import { keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "next-i18next";

export default function LessonManagementPage() {
	const router = useRouter();
	const { t: t_common } = useTranslation("common");
	const { t: t_admin } = useTranslation("pages-admin");
	const { t: t_teaching } = useTranslation("feature-teaching");
	const { page = 1, title: titleRaw } = router.query;
	const title = typeof titleRaw === "string" ? titleRaw : "";
	const pageNumber = typeof page === "string" ? Number(page) : 1;
	const { data } = trpc.lesson.findMany.useQuery(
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
			<div className="mb-16 flex items-center justify-between gap-4 ">
				<h1 className="text-5xl">{t_admin("Lessons_Title")}</h1>

				<Link href="/teaching/lessons/create" className="btn-primary flex w-fit">
					<PlusIcon className="icon h-5" />
					<span>{t_admin("Create_Lesson")}</span>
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
						<TableHeaderColumn>{t_common("Title")}</TableHeaderColumn>
						<TableHeaderColumn>{t_common("By")}</TableHeaderColumn>
						<TableHeaderColumn>{t_admin("Last_Changed")}</TableHeaderColumn>
						<TableHeaderColumn></TableHeaderColumn>
					</>
				}
			>
				{data?.result.map(lesson => (
					<tr key={lesson.lessonId}>
						<TableDataColumn>
							<Link
								className="text-sm font-medium hover:text-c-primary"
								href={`/lessons/${lesson.slug}`}
							>
								{lesson.title}
							</Link>
						</TableDataColumn>

						<TableDataColumn>
							<span className="text-c-text-muted">
								{lesson.authors.map(a => a.displayName).join(", ")}
							</span>
						</TableDataColumn>

						<TableDataColumn>
							{formatDateDistanceToNow(
								lesson.updatedAt,
								router.locale === "en" ? "en" : "de"
							)}
						</TableDataColumn>
						<TableDataColumn>
							<Link href={`/teaching/lessons/edit/${lesson.lessonId}`}>
								<IconOnlyButton
									icon={<PencilIcon className="h-5 w-5" />}
									className="btn-stroked"
									title={t_teaching("Edit_Lesson")}
								/>
							</Link>
							<LessonDeleteOption
								id={lesson.lessonId}
								slug={lesson.slug}
								title={lesson.title}
							/>
						</TableDataColumn>
					</tr>
				))}
			</Table>

			{data?.result && <Paginator pagination={data} url={`/admin/lessons?title=${title}`} />}
		</CenteredSection>
	);
}

export const getServerSideProps = withTranslations(
	Array.from(
		new Set(["common", "pages-dashboard", "pages-admin", ...NS_UI_COMMON, ...NS_TEACHING])
	)
);
