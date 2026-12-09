"use client";

import { useState } from "react";
import Link from "next/link";
import { trpc } from "@self-learning/api-client";
import { ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { useTranslation } from "next-i18next";

const PAGE_SIZE = 5;

export function TimeAllocation() {
	const { t } = useTranslation("student-analytics");
	const { data: courses, isLoading, isError } = trpc.metrics.getCourseLearningTimes.useQuery();
	const [page, setPage] = useState(0);
	const pageCount = Math.ceil((courses?.length ?? 0) / PAGE_SIZE);
	const currentPage = Math.min(page, Math.max(pageCount - 1, 0));
	const visibleCourses = courses?.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
	const maxSeconds = courses?.[0]?.seconds ?? 0;

	function formatDuration(seconds: number) {
		const minutes = Math.round(seconds / 60);
		if (minutes === 0) return t("Course_Time_Less_Than_Minute");
		const hours = Math.floor(minutes / 60);
		const remainingMinutes = minutes % 60;
		if (!hours) return t("Course_Time_Minutes", { minutes: remainingMinutes });
		if (!remainingMinutes) return t("Course_Time_Hours", { hours });
		return t("Course_Time_Hours_Minutes", { hours, minutes: remainingMinutes });
	}

	return (
		<section
			id="TimeAllocationChart"
			aria-labelledby="course-time-title"
			className="w-full min-h-[34rem] rounded-lg border border-light-border bg-white shadow-sm p-4 sm:p-6 flex flex-col"
		>
			<div className="flex items-center justify-between gap-3 mb-4">
				<h2 id="course-time-title" className="text-xl font-semibold text-gray-800">
					{t("timeAllocationTitle")}
				</h2>
				{pageCount > 1 && (
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => setPage((currentPage + pageCount - 1) % pageCount)}
							className="p-2 rounded-full hover:bg-gray-100"
							aria-label={t("Previous_Course_Group")}
						>
							<ChevronLeftIcon className="h-5 w-5 text-gray-600" />
						</button>
						<button
							type="button"
							onClick={() => setPage((currentPage + 1) % pageCount)}
							className="p-2 rounded-full hover:bg-gray-100"
							aria-label={t("Next_Course_Group")}
						>
							<ChevronRightIcon className="h-5 w-5 text-gray-600" />
						</button>
					</div>
				)}
			</div>
			<p className="-mt-2 mb-4 text-xs text-gray-500">{t("Course_Time_Estimate_Note")}</p>
			{isLoading ? (
				<p role="status" className="text-sm text-gray-500">
					{t("loading")}
				</p>
			) : isError ? (
				<p role="alert" className="text-sm text-gray-500">
					{t("Course_Time_Error")}
				</p>
			) : !courses?.length ? (
				<p className="text-sm text-gray-500">{t("noDataAvailable")}</p>
			) : (
				<>
					<ul className="space-y-4" aria-label={t("timeAllocationTitle")}>
						{visibleCourses?.map(course => (
							<li key={course.courseId}>
								<Link
									href={`/learning-analytics/${encodeURIComponent(course.courseId)}`}
									aria-label={t("Course_Analysis_Open", { title: course.title })}
									className="block rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-c-primary"
								>
									<span className="font-medium text-c-primary hover:underline break-words">
										{course.title}
									</span>
									<div
										aria-hidden="true"
										className="mt-2 h-3 overflow-hidden rounded-full bg-gray-200"
									>
										<div
											className="h-full rounded-full bg-c-primary"
											style={{
												width: `${maxSeconds > 0 ? (course.seconds / maxSeconds) * 100 : 0}%`
											}}
										/>
									</div>
								</Link>
								<p className="mt-1 text-xs text-gray-500">
									{formatDuration(course.seconds)}
								</p>
							</li>
						))}
					</ul>
					{pageCount > 0 && (
						<p
							className="mt-auto pt-4 text-center text-sm text-gray-500"
							aria-live="polite"
						>
							{t("Course_Group_Page", { page: currentPage + 1, total: pageCount })}
						</p>
					)}
				</>
			)}
		</section>
	);
}
