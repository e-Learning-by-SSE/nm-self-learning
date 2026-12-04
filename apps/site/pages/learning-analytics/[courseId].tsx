import Link from "next/link";
import { CheckCircleIcon, XCircleIcon } from "@heroicons/react/24/outline";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import { useTranslation } from "next-i18next";
import { withTranslations } from "@self-learning/api";
import { trpc } from "@self-learning/api-client";
import { GeneralHeatmap, LearningStatisticsNotice } from "@self-learning/analysis";

export const getServerSideProps = withTranslations(["common", "student-analytics"]);

export default function LearnerCourseAnalyticsPage() {
	const { t, i18n } = useTranslation("student-analytics");
	const router = useRouter();
	const { status } = useSession();
	const courseId = typeof router.query.courseId === "string" ? router.query.courseId : "";
	const enabled = status === "authenticated" && !!courseId;
	const progressQuery = trpc.metrics.getRecentCourseProgress.useQuery(undefined, { enabled });
	const timeQuery = trpc.metrics.getCourseLearningTimes.useQuery(undefined, { enabled });
	const dailyQuery = trpc.metrics.getStudentMetric_DailyLearningTimeByCourse.useQuery(undefined, {
		enabled
	});
	const quizQuery = trpc.metrics.getCourseQuizResults.useQuery({ courseId }, { enabled });
	const lessonsQuery = trpc.metrics.getCourseLessonAnalytics.useQuery(
		{ courseId },
		{ enabled, staleTime: 0, refetchOnMount: "always" }
	);
	const queries = [progressQuery, timeQuery, dailyQuery, quizQuery];
	const loading =
		status === "loading" ||
		!router.isReady ||
		(enabled && queries.some(query => query.isLoading));
	const error = status === "unauthenticated" || queries.some(query => query.isError);
	const progress = progressQuery.data?.find(course => course.courseId === courseId);
	const time = timeQuery.data?.find(course => course.courseId === courseId);
	const daily = (dailyQuery.data ?? [])
		.filter(row => row.courseId === courseId)
		.sort((a, b) => new Date(a.day).getTime() - new Date(b.day).getTime());

	const slug = progress?.slug ?? time?.slug;
	const courseLink = trpc.metrics.getLearnerCourseLink.useQuery(
		{ courseId },
		{ enabled: enabled && !slug }
	);
	const courseSlug = slug ?? courseLink.data?.slug;
	const title = progress?.title ?? time?.title ?? daily[0]?.courseTitle ?? courseLink.data?.title;
	const correct = quizQuery.data?.correctAnswers ?? 0;
	const wrong = quizQuery.data?.wrongAnswers ?? 0;
	const total = correct + wrong;
	const maxDaily = Math.max(0, ...daily.map(row => row.timeSeconds));
	const hasLessonEvents = lessonsQuery.data?.some(chapter =>
		chapter.lessons.some(lesson => lesson.hasEvents)
	);

	function formatDuration(seconds: number) {
		const minutes = Math.round(seconds / 60);
		if (minutes === 0) return t("Course_Time_Less_Than_Minute");
		const hours = Math.floor(minutes / 60);
		const remaining = minutes % 60;
		if (!hours) return t("Course_Time_Minutes", { minutes: remaining });
		if (!remaining) return t("Course_Time_Hours", { hours });
		return t("Course_Time_Hours_Minutes", { hours, minutes: remaining });
	}

	return (
		<main className="min-h-screen bg-gray-50 p-4 sm:p-6 lg:p-8">
			<div className="mx-auto max-w-(--breakpoint-xl)">
				<Link
					href="/learning-analytics?analyticsTab=student"
					className="text-c-primary hover:underline"
				>
					{t("Course_Analysis_Back")}
				</Link>
				{loading ? (
					<p role="status" className="mt-6">
						{t("loading")}
					</p>
				) : error ? (
					<p role="alert" className="mt-6">
						{t("Course_Analysis_Error")}
					</p>
				) : !title && courseLink.isLoading && enabled ? (
					<p role="status" className="mt-6">
						{t("loading")}
					</p>
				) : !title ? (
					<p className="mt-6">{t("Course_Not_Found")}</p>
				) : (
					<>
						<h1 className="mt-6 mb-8 text-2xl sm:text-3xl font-bold text-gray-900">
							{courseSlug ? (
								<Link
									href={`/courses/${encodeURIComponent(courseSlug)}`}
									className="text-c-primary hover:underline focus-visible:underline"
								>
									{t("Course_Analysis_Title", { title })}
								</Link>
							) : (
								t("Course_Analysis_Title", { title })
							)}
						</h1>
						<LearningStatisticsNotice />
						<div className="grid grid-cols-1 gap-6 md:grid-cols-2">
							<section
								className="rounded-lg border border-light-border bg-white p-6 shadow-sm"
								aria-labelledby="course-summary-title"
							>
								<h2 id="course-summary-title" className="text-xl font-semibold">
									{t("Course_Analysis_Summary")}
								</h2>
								<div className="mt-4 flex flex-col gap-6">
									<section
										className="min-w-0"
										aria-labelledby="course-progress-title"
									>
										<h3
											id="course-progress-title"
											className="text-lg font-semibold"
										>
											{t("Course_Analysis_Progress")}
										</h3>
										{progress ? (
											<>
												<p className="mt-4 text-3xl font-bold">
													{progress.progress}%
												</p>
												<p className="mt-2 text-gray-600">
													{t("Course_Lessons_Completed", {
														completed: progress.completedLessonCount,
														total: progress.lessonCount
													})}
												</p>
											</>
										) : (
											<p className="mt-4 text-gray-500">
												{t("Course_Analysis_Progress_Unavailable")}
											</p>
										)}
									</section>
									<section
										className="min-w-0"
										aria-labelledby="course-time-title"
									>
										<h3
											id="course-time-title"
											className="text-lg font-semibold"
										>
											{t("Course_Analysis_Time")}
										</h3>
										<p className="mt-4 text-2xl font-bold">
											{time
												? formatDuration(time.seconds)
												: t("Course_Analysis_Unavailable")}
										</p>
										<p className="mt-2 text-sm text-gray-500">
											{t("Course_Time_Estimate_Note")}
										</p>
									</section>
									<section
										className="min-w-0"
										aria-labelledby="course-quiz-title"
									>
										<h3
											id="course-quiz-title"
											className="text-lg font-semibold"
										>
											{t("Course_Analysis_Quiz")}
										</h3>
										<p className="mt-2 text-sm text-gray-500">
											{t("Course_Analysis_Quiz_Note")}
										</p>
										{total > 0 ? (
											<dl className="mt-4 space-y-2">
												<div className="flex justify-between gap-4">
													<dt>{t("Course_Analysis_Answers")}</dt>
													<dd>{total}</dd>
												</div>
												<div className="flex justify-between gap-4">
													<dt>{t("Course_Analysis_Correct")}</dt>
													<dd>{correct}</dd>
												</div>
												<div className="flex justify-between gap-4">
													<dt>{t("Course_Analysis_Accuracy")}</dt>
													<dd>{Math.round((correct / total) * 100)}%</dd>
												</div>
											</dl>
										) : (
											<p className="mt-4 text-gray-500">
												{t("Course_Analysis_Quiz_Empty")}
											</p>
										)}
									</section>
								</div>
							</section>
							<section
								className="rounded-lg border border-light-border bg-white p-6 shadow-sm"
								aria-labelledby="course-activity-title"
							>
								<h2 id="course-activity-title" className="text-xl font-semibold">
									{t("Course_Analysis_Activity")}
								</h2>
								<p className="mt-2 text-sm text-gray-500">
									{t("Course_Analysis_Activity_Note")}
								</p>
								{daily.length ? (
									<ul
										tabIndex={0}
										aria-labelledby="course-activity-title"
										className="mt-4 max-h-96 space-y-3 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-c-primary"
									>
										{daily.map(row => {
											const date = new Date(row.day);
											const label = new Intl.DateTimeFormat(i18n.language, {
												dateStyle: "medium",
												timeZone: "UTC"
											}).format(date);
											return (
												<li key={date.toISOString()}>
													<div className="flex justify-between gap-4 text-sm">
														<time
															dateTime={date
																.toISOString()
																.slice(0, 10)}
														>
															{label}
														</time>
														<span>
															{row.timeSeconds > 0
																? formatDuration(row.timeSeconds)
																: t("Course_Analysis_Zero_Time")}
														</span>
													</div>
													<div
														aria-hidden="true"
														className="mt-1 h-2 rounded-full bg-gray-200"
													>
														<div
															className="h-full rounded-full bg-c-primary"
															style={{
																width: `${maxDaily > 0 ? (row.timeSeconds / maxDaily) * 100 : 0}%`
															}}
														/>
													</div>
												</li>
											);
										})}
									</ul>
								) : (
									<p className="mt-4 text-gray-500">
										{t("Course_Analysis_Activity_Empty")}
									</p>
								)}
							</section>
						</div>
						<div className="mt-6">
							<GeneralHeatmap courseId={courseId} />
						</div>
						<section className="mt-6" aria-labelledby="course-lessons-title">
							<h2 id="course-lessons-title" className="mb-3 text-lg font-semibold">
								{t("Course_Analysis_Units")}
							</h2>
							{lessonsQuery.isLoading || lessonsQuery.isFetching ? (
								<p role="status" className="mt-4">
									{t("loading")}
								</p>
							) : lessonsQuery.isError ? (
								<p role="alert" className="mt-4">
									{t("Course_Analysis_Units_Error")}
								</p>
							) : !lessonsQuery.data?.length ? (
								<p className="mt-4 text-gray-500">
									{t("Course_Analysis_Units_Empty")}
								</p>
							) : !hasLessonEvents ? (
								<p className="mt-4 text-gray-500">
									{t("Course_Analysis_Units_No_Statistics")}
								</p>
							) : (
								<div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
									<table className="w-full text-left text-sm">
										<thead className="border-b border-neutral-200 bg-neutral-50">
											<tr>
												<th
													scope="col"
													className="whitespace-nowrap px-4 py-4 font-semibold"
												>
													{t("Course_Analysis_Unit")}
												</th>
												<th
													scope="col"
													className="whitespace-nowrap px-4 py-4 font-semibold"
												>
													{t("completed")}
												</th>
												<th
													scope="col"
													className="whitespace-nowrap px-4 py-4 font-semibold"
												>
													{t("Course_Analysis_Time")}
												</th>
												<th
													scope="col"
													className="whitespace-nowrap px-4 py-4 font-semibold"
												>
													{t("Course_Analysis_Attempts")}
												</th>
												<th
													scope="col"
													className="whitespace-nowrap px-5 py-4 font-semibold"
												>
													{t("Course_Analysis_Accuracy")}
												</th>
											</tr>
										</thead>
										{lessonsQuery.data.map((chapter, chapterIndex) => (
											<tbody key={chapterIndex}>
												<tr>
													<th
														scope="rowgroup"
														colSpan={5}
														className="px-5 py-3 text-center font-semibold bg-gray-200"
													>
														{chapter.title}
													</th>
												</tr>
												{chapter.lessons.map((lesson, lessonIndex) => {
													const attempts =
														lesson.correctAnswers + lesson.wrongAnswers;
													return (
														<tr
															key={`${lesson.lessonId}-${lessonIndex}`}
															className="border-b border-neutral-100 last:border-0"
														>
															<th
																scope="row"
																className="min-w-48 px-5 py-4 font-medium"
															>
																<Link
																	href={`/courses/${encodeURIComponent(lesson.courseSlug)}/${encodeURIComponent(lesson.slug)}`}
																	className="text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-c-primary"
																>
																	{lesson.title}
																</Link>
															</th>
															<td className="px-4 py-4">
																{lesson.completed === true ? (
																	<>
																		<span className="sr-only">
																			{t("completed")}
																		</span>
																		<CheckCircleIcon
																			aria-hidden="true"
																			className="h-6 w-6 text-green-600"
																		/>
																	</>
																) : lesson.completed === false ? (
																	<>
																		<span className="sr-only">
																			{t(
																				"Course_Analysis_Not_Completed"
																			)}
																		</span>
																		<XCircleIcon
																			aria-hidden="true"
																			className="h-6 w-6 text-red-600"
																		/>
																	</>
																) : (
																	t("Course_Analysis_Unavailable")
																)}
															</td>
															<td className="px-4 py-4">
																{lesson.seconds == null
																	? t(
																			"Course_Analysis_Unavailable"
																		)
																	: lesson.seconds === 0
																		? t(
																				"Course_Analysis_Zero_Time"
																			)
																		: formatDuration(
																				lesson.seconds
																			)}
															</td>
															<td className="px-4 py-4">
																{attempts}
															</td>
															<td className="px-5 py-4">
																{attempts
																	? `${Math.round((lesson.correctAnswers / attempts) * 100)}%`
																	: t(
																			"Course_Analysis_Unavailable"
																		)}
															</td>
														</tr>
													);
												})}
											</tbody>
										))}
									</table>
								</div>
							)}
							{hasLessonEvents &&
								!lessonsQuery.isFetching &&
								!lessonsQuery.isError && (
									<p className="mt-3 text-sm text-neutral-600">
										{t("Course_Analysis_Units_Note")}
									</p>
								)}
						</section>
					</>
				)}
			</div>
		</main>
	);
}
