import { withTranslations } from "@self-learning/api";
import { useTranslation } from "next-i18next";
import { EnrollmentDetails, getEnrollmentDetails } from "@self-learning/enrollment/server";
import {
	ProgressBar,
	SortIndicator,
	Tab,
	Table,
	TableDataColumn,
	TableHeaderColumn,
	Tabs
} from "@self-learning/ui/common";
import { DashboardSidebarLayout, UniversalSearchBar } from "@self-learning/ui/layouts";
import { withAuth } from "@self-learning/util/auth/server";
import { formatDateDistanceToNow } from "@self-learning/util/common";
import { NextComponentType, NextPageContext } from "next";
import Image from "next/image";
import Link from "next/link";
import { useMemo, useState } from "react";

interface CourseOverviewProps {
	enrollments: EnrollmentDetails[] | null;
}

export const getServerSideProps = withTranslations(
	["common", "pages-profile-course-overview"],
	withAuth<CourseOverviewProps>(async (context, user) => {
		try {
			return {
				props: {
					enrollments: await getEnrollmentDetails(user.name)
				}
			};
		} catch (error) {
			console.error("Error fetching enrollments:", error);
			return {
				props: {
					enrollments: null
				}
			};
		}
	})
);

function CourseOverviewLayout(
	Component: NextComponentType<NextPageContext, unknown, CourseOverviewProps>,
	pageProps: CourseOverviewProps
) {
	return (
		<DashboardSidebarLayout>
			<Component {...pageProps} />
		</DashboardSidebarLayout>
	);
}
CourseOverview.getLayout = CourseOverviewLayout;

export default function CourseOverview({ enrollments }: CourseOverviewProps) {
	const [selectedTab, setSelectedTab] = useState(0);
	const [searchQuery, setSearchQuery] = useState("");

	const filterEnrollments = (
		enrollments: EnrollmentDetails[],
		searchQuery: string
	): EnrollmentDetails[] => {
		if (!searchQuery) return enrollments;

		const lowercasedQuery = searchQuery.toLowerCase();

		return enrollments.filter(enrollment => {
			const { title, slug, authors } = enrollment.course;
			const authorNames = authors.map(author => author.displayName.toLowerCase());

			return (
				title.toLowerCase().includes(lowercasedQuery) ||
				slug.toLowerCase().includes(lowercasedQuery) ||
				authorNames.some(name => name.includes(lowercasedQuery))
			);
		});
	};

	const filteredEnrollments = useMemo(() => {
		if (!enrollments) return [];

		return filterEnrollments(enrollments, searchQuery);
	}, [enrollments, searchQuery]);

	const inProgress = useMemo(() => {
		return filteredEnrollments.filter(
			e => e.completions.courseCompletion.completionPercentage < 100
		);
	}, [filteredEnrollments]);

	const complete = useMemo(() => {
		return filteredEnrollments.filter(
			e => e.completions.courseCompletion.completionPercentage >= 100
		);
	}, [filteredEnrollments]);

	return (
		<div className="flex h-screen justify-center overflow-hidden">
			<div className="h-full w-full p-2 lg:w-4/5 lg:p-8">
				{selectedTab === 0 && (
					<TabContent
						selectedTab={selectedTab}
						setSelectedTab={setSelectedTab}
						enrollments={inProgress}
						notFoundMessageKey={
							searchQuery === ""
								? "In_Progress_Empty_State"
								: "In_Progress_Search_Empty_State"
						}
						searchQuery={searchQuery}
						setSearchQuery={setSearchQuery}
					/>
				)}
				{selectedTab === 1 && (
					<TabContent
						selectedTab={selectedTab}
						setSelectedTab={setSelectedTab}
						enrollments={complete}
						notFoundMessageKey={
							searchQuery === ""
								? "Completed_Empty_State"
								: "Completed_Search_Empty_State"
						}
						searchQuery={searchQuery}
						setSearchQuery={setSearchQuery}
					/>
				)}
			</div>
		</div>
	);
}

function TabContent({
	selectedTab,
	setSelectedTab,
	enrollments,
	notFoundMessageKey,
	searchQuery,
	setSearchQuery
}: {
	selectedTab: number;
	setSelectedTab: (v: number) => void;
	enrollments: EnrollmentDetails[];
	notFoundMessageKey: string;
	searchQuery: string;
	setSearchQuery: (v: string) => void;
}) {
	const { t } = useTranslation("pages-profile-course-overview");
	return (
		<div className="flex h-full flex-col">
			<div className="flex items-center justify-between border-b border-c-border-strong pb-2">
				<div className="flex">
					<Tabs selectedIndex={selectedTab} onChange={setSelectedTab}>
						<Tab>{t("In_Progress_Tab")}</Tab>
						<Tab>{t("Completed_Tab")}</Tab>
					</Tabs>
				</div>
			</div>
			<div className="py-2">
				<UniversalSearchBar
					searchQuery={searchQuery}
					setSearchQuery={setSearchQuery}
					placeHolder={t("Courses_Search_Placeholder")}
				/>
			</div>

			<div className="flex-1 overflow-y-auto">
				{enrollments && enrollments.length > 0 ? (
					<SortedTable enrollments={enrollments} />
				) : (
					<p className="py-4 text-center">{t(notFoundMessageKey)}</p>
				)}
			</div>
		</div>
	);
}

function SortedTable({ enrollments }: { enrollments: EnrollmentDetails[] }) {
	const { t } = useTranslation("pages-profile-course-overview");
	const [sortConfig, setSortConfig] = useState<{
		key: string;
		direction: "ascending" | "descending";
	}>({ key: "title", direction: "ascending" });

	type Column = {
		key: string;
		label: string;
		sortingFunction: (a: EnrollmentDetails, b: EnrollmentDetails) => number;
	};
	const columns: Column[] = [
		{
			key: "title",
			label: t("Column_Title"),
			sortingFunction: (a: EnrollmentDetails, b: EnrollmentDetails) =>
				a.course.title.localeCompare(b.course.title)
		},
		{
			key: "author",
			label: t("Column_Author"),
			sortingFunction: (a: EnrollmentDetails, b: EnrollmentDetails) =>
				a.course.authors[0].displayName.localeCompare(b.course.authors[0].displayName)
		},
		{
			key: "progress",
			label: t("Column_Progress"),
			sortingFunction: (a: EnrollmentDetails, b: EnrollmentDetails) =>
				b.completions.courseCompletion.completionPercentage -
				a.completions.courseCompletion.completionPercentage
		},
		{
			key: "update",
			label: t("Column_Last_Updated"),
			sortingFunction: (a: EnrollmentDetails, b: EnrollmentDetails) =>
				new Date(b.lastProgressUpdate).getTime() - new Date(a.lastProgressUpdate).getTime()
		}
	];

	function getSortingFunction(): Column["sortingFunction"] {
		let sortingFunction = columns.find(
			column => column.key === sortConfig.key
		)?.sortingFunction;

		if (!sortingFunction) {
			return (sortingFunction = (_: EnrollmentDetails, __: EnrollmentDetails) => 0);
		}

		if (sortConfig.direction === "descending") {
			return (a: EnrollmentDetails, b: EnrollmentDetails) => -sortingFunction(a, b);
		} else {
			return sortingFunction;
		}
	}

	const setSortOrder = (key: string) => {
		setSortConfig({
			key,
			direction:
				sortConfig.key === key && sortConfig.direction === "ascending"
					? "descending"
					: "ascending"
		});
	};

	return (
		<Table
			head={
				<>
					{columns.map(column => (
						<TableHeaderColumn
							onClick={() => setSortOrder(column.key)}
							key={column.key}
						>
							{column.label}{" "}
							<SortIndicator columnId={column.key} sortConfig={sortConfig} />
						</TableHeaderColumn>
					))}
				</>
			}
		>
			{enrollments
				.slice()
				.sort(getSortingFunction())
				.map(enrollment => (
					<tr key={enrollment.course.slug}>
						<TableDataColumn key={"title"}>
							<Link href={`/courses/${enrollment.course.slug}/`} className="block">
								<div className="flex items-center space-x-4 p-2 hover:bg-c-neutral-muted">
									{enrollment.course.imgUrl ? (
										<Image
											src={enrollment.course.imgUrl}
											alt={enrollment.course.title}
											className="h-12 w-12 rounded-lg object-cover"
											width={48}
											height={48}
										/>
									) : (
										<div className="flex h-12 w-12 items-center justify-center rounded-lg bg-c-surface-2">
											<span className="text-c-text-muted">
												{t("No_Course_Image")}
											</span>
										</div>
									)}
									<div>
										<span className="flex items-center justify-center text-c-text-strong hover:text-c-primary">
											<span className="truncate">
												{enrollment.course.title}
											</span>
										</span>
									</div>
								</div>
							</Link>
						</TableDataColumn>
						<TableDataColumn key={"author"}>
							<span className="text-sm text-gray-600">
								{enrollment.course.authors[0].displayName}
							</span>
						</TableDataColumn>
						<TableDataColumn key={"progress"}>
							<ProgressBar
								text={`${enrollment.completions.courseCompletion.completionPercentage}%`}
								progressPercentage={
									enrollment.completions.courseCompletion.completionPercentage
								}
							/>
						</TableDataColumn>
						<TableDataColumn>
							{formatDateDistanceToNow(enrollment.lastProgressUpdate)}
						</TableDataColumn>
					</tr>
				))}
		</Table>
	);
}
