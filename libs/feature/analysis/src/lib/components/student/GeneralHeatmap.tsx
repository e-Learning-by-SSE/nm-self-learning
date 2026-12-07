import { useMemo, useState } from "react";
import { trpc } from "@self-learning/api-client";
import { useTranslation } from "next-i18next";
import type { ActivityInterval } from "../../server-side-metrics/learning-activity";

export function calculateActivityTimeDistributions(intervals: { start: Date; end: Date }[]) {
	const periods = Array<number>(5).fill(0);
	const weekdays = Array<number>(7).fill(0);
	const months = Array<number>(12).fill(0);
	for (const interval of intervals) {
		let cursor = new Date(interval.start).getTime();
		const end = new Date(interval.end).getTime();
		if (!Number.isFinite(cursor) || !Number.isFinite(end) || end <= cursor) continue;

		while (cursor < end) {
			const date = new Date(cursor);
			const hour = date.getHours();
			const period =
				hour < 6 || hour >= 22 ? 0 : hour < 12 ? 1 : hour < 15 ? 2 : hour < 18 ? 3 : 4;
			const weekday = (date.getDay() + 6) % 7;
			const month = date.getMonth();
			const nextBoundaryHour =
				hour < 6
					? 6
					: hour < 12
						? 12
						: hour < 15
							? 15
							: hour < 18
								? 18
								: hour < 22
									? 22
									: 24;
			const nextBoundary = new Date(date);
			nextBoundary.setHours(nextBoundaryHour, 0, 0, 0);
			const segmentEnd = Math.min(end, nextBoundary.getTime());
			const seconds = (segmentEnd - cursor) / 1000;
			periods[period] += seconds;
			weekdays[weekday] += seconds;
			months[month] += seconds;
			cursor = segmentEnd;
		}
	}

	return { periods, weekdays, months };
}

export function GeneralHeatmap({ courseId }: { courseId?: string }) {
	const { t, i18n } = useTranslation("student-analytics");
	const [metric, setMetric] = useState<"activity" | "quiz">("activity");
	const input = courseId ? { courseId } : undefined;
	const activity = trpc.metrics.getLearningActivity.useQuery(input, {
		enabled: metric === "activity"
	});
	const activityIntervals = activity.data as ActivityInterval[] | undefined;
	const quiz = trpc.metrics.getQuizActivity.useQuery(input, { enabled: metric === "quiz" });
	const { isLoading, isError } = metric === "activity" ? activity : quiz;
	const distributions = useMemo(() => {
		if (metric === "activity") {
			return {
				...calculateActivityTimeDistributions(activityIntervals ?? []),
				counts: {
					periods: Array<number>(5).fill(0),
					weekdays: Array<number>(7).fill(0),
					months: Array<number>(12).fill(0)
				}
			};
		}

		const periods = Array<number>(5).fill(0);
		const weekdays = Array<number>(7).fill(0);
		const months = Array<number>(12).fill(0);
		const counts = {
			periods: Array<number>(5).fill(0),
			weekdays: Array<number>(7).fill(0),
			months: Array<number>(12).fill(0)
		};
		for (const { createdAt, solved } of quiz.data ?? []) {
			const date = new Date(createdAt);
			if (Number.isNaN(date.getTime())) continue;
			const hour = date.getHours();
			const period =
				hour < 6 || hour >= 22 ? 0 : hour < 12 ? 1 : hour < 15 ? 2 : hour < 18 ? 3 : 4;
			const weekday = (date.getDay() + 6) % 7;
			const month = date.getMonth();
			counts.periods[period]++;
			counts.weekdays[weekday]++;
			counts.months[month]++;
			if (solved) {
				periods[period]++;
				weekdays[weekday]++;
				months[month]++;
			}
		}
		return { periods, weekdays, months, counts };
	}, [activityIntervals, quiz.data, metric]);

	const total = (metric === "quiz" ? distributions.counts.periods : distributions.periods).reduce(
		(sum, value) => sum + value,
		0
	);
	const locale = i18n.language;
	const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
	const monthFormat = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
	const percentageFormat = new Intl.NumberFormat(locale, {
		style: "percent",
		maximumFractionDigits: 1
	});

	const renderDistribution = (
		title: string,
		values: number[],
		counts: number[],
		labels: string[]
	) => (
		<section aria-label={title}>
			<h3 className="mb-3 text-base font-semibold text-gray-800">{title}</h3>
			<ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
				{values.map((value, index) => {
					const share = metric === "quiz" ? value / counts[index] : value / total;
					const intensity = metric === "quiz" ? share : value / Math.max(...values);
					const color = (metric === "quiz" ? counts[index] === 0 : value === 0)
						? "bg-gray-100 text-gray-800"
						: intensity <= 0.25
							? "bg-emerald-100 text-emerald-950"
							: intensity <= 0.5
								? "bg-emerald-200 text-emerald-950"
								: intensity <= 0.75
									? "bg-emerald-600 text-white"
									: "bg-emerald-800 text-white";
					return (
						<li key={index} className={`rounded-md px-3 py-2 text-sm ${color}`}>
							<span className="block">{labels[index]}</span>
							<span className="block font-semibold">
								{metric === "quiz" && counts[index] === 0
									? "—"
									: percentageFormat.format(share)}
							</span>
						</li>
					);
				})}
			</ul>
		</section>
	);

	return (
		<section
			id="StudyHeatmapsCard"
			aria-labelledby="learning-activity-title"
			className="w-full rounded-lg border border-light-border bg-white shadow-sm p-4 sm:p-6"
		>
			<h2 id="learning-activity-title" className="text-xl font-semibold text-gray-800 mb-2">
				{t(
					metric === "quiz"
						? courseId
							? "Course_Quiz_Distribution_Title"
							: "Quiz_Distribution_Title"
						: courseId
							? "Course_Activity_Distribution_Title"
							: "Activity_Distribution_Title"
				)}
			</h2>
			<p className="mb-5 text-sm text-gray-500">
				{t(
					metric === "quiz"
						? "Quiz_Distribution_Description"
						: courseId
							? "Course_Activity_Distribution_Description"
							: "Activity_Distribution_Description"
				)}
			</p>
			<label className="mb-5 block text-sm font-medium text-gray-800">
				{t("Activity_Metric_Label")}
				<select
					className="ml-2 rounded border border-gray-300"
					value={metric}
					onChange={event => setMetric(event.target.value as "activity" | "quiz")}
				>
					<option value="activity">{t("Activity_Metric_Activity")}</option>
					<option value="quiz">{t("Activity_Metric_Quiz")}</option>
				</select>
			</label>
			{isLoading ? (
				<p role="status" className="text-sm text-gray-500">
					{t("loading")}
				</p>
			) : isError ? (
				<p role="alert" className="text-sm text-gray-500">
					{t(
						metric === "quiz"
							? "Quiz_Distribution_Error"
							: "Activity_Distribution_Error"
					)}
				</p>
			) : total === 0 ? (
				<p className="text-sm text-gray-500">
					{t(
						metric === "quiz"
							? "Quiz_Distribution_Empty"
							: "Activity_Distribution_Empty"
					)}
				</p>
			) : (
				<div className="space-y-6">
					<p className="text-xs text-gray-500">
						{t(
							metric === "quiz"
								? "Quiz_Distribution_Color_Hint"
								: "Activity_Distribution_Color_Hint"
						)}
					</p>
					{renderDistribution(
						t("Activity_Distribution_Day"),
						distributions.periods,
						distributions.counts.periods,
						["Night", "Morning", "Midday", "Afternoon", "Evening"].map(period =>
							t(`Activity_Period_${period}`)
						)
					)}
					{renderDistribution(
						t("Activity_Distribution_Week"),
						distributions.weekdays,
						distributions.counts.weekdays,
						distributions.weekdays.map((_, day) =>
							weekdayFormat.format(new Date(Date.UTC(2024, 0, 1 + day)))
						)
					)}
					{renderDistribution(
						t("Activity_Distribution_Year"),
						distributions.months,
						distributions.counts.months,
						distributions.months.map((_, month) =>
							monthFormat.format(new Date(Date.UTC(2024, month, 1)))
						)
					)}
				</div>
			)}
		</section>
	);
}
