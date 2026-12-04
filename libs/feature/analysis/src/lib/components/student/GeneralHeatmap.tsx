import { useMemo } from "react";
import { trpc } from "@self-learning/api-client";
import { useTranslation } from "next-i18next";

export function GeneralHeatmap({ courseId }: { courseId?: string }) {
	const { t, i18n } = useTranslation("student-analytics");
	const { data, isLoading, isError } = trpc.metrics.getLearningActivity.useQuery(
		courseId ? { courseId } : undefined
	);
	const distributions = useMemo(() => {
		const periods = Array<number>(5).fill(0);
		const weekdays = Array<number>(7).fill(0);
		const months = Array<number>(12).fill(0);
		for (const timestamp of data ?? []) {
			const date = new Date(timestamp);
			if (Number.isNaN(date.getTime())) continue;
			const hour = date.getHours();
			const period =
				hour < 6 || hour >= 22 ? 0 : hour < 12 ? 1 : hour < 15 ? 2 : hour < 18 ? 3 : 4;
			periods[period]++;
			weekdays[(date.getDay() + 6) % 7]++;
			months[date.getMonth()]++;
		}
		return { periods, weekdays, months };
	}, [data]);

	const total = distributions.periods.reduce((sum, count) => sum + count, 0);
	const locale = i18n.language;
	const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
	const monthFormat = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
	const percentageFormat = new Intl.NumberFormat(locale, {
		style: "percent",
		maximumFractionDigits: 1
	});

	const renderDistribution = (title: string, values: number[], labels: string[]) => (
		<section aria-label={title}>
			<h3 className="mb-3 text-base font-semibold text-gray-800">{title}</h3>
			<ul className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
				{values.map((value, index) => {
					const share = value / total;
					const intensity = value / Math.max(...values);
					const color =
						value === 0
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
								{percentageFormat.format(share)}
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
				{t(courseId ? "Course_Activity_Distribution_Title" : "Activity_Distribution_Title")}
			</h2>
			<p className="mb-5 text-sm text-gray-500">
				{t(
					courseId
						? "Course_Activity_Distribution_Description"
						: "Activity_Distribution_Description"
				)}
			</p>
			{isLoading ? (
				<p role="status" className="text-sm text-gray-500">
					{t("loading")}
				</p>
			) : isError ? (
				<p role="alert" className="text-sm text-gray-500">
					{t("Activity_Distribution_Error")}
				</p>
			) : total === 0 ? (
				<p className="text-sm text-gray-500">{t("Activity_Distribution_Empty")}</p>
			) : (
				<div className="space-y-6">
					<p className="text-xs text-gray-500">{t("Activity_Distribution_Color_Hint")}</p>
					{renderDistribution(
						t("Activity_Distribution_Day"),
						distributions.periods,
						["Night", "Morning", "Midday", "Afternoon", "Evening"].map(period =>
							t(`Activity_Period_${period}`)
						)
					)}
					{renderDistribution(
						t("Activity_Distribution_Week"),
						distributions.weekdays,
						distributions.weekdays.map((_, day) =>
							weekdayFormat.format(new Date(Date.UTC(2024, 0, 1 + day)))
						)
					)}
					{renderDistribution(
						t("Activity_Distribution_Year"),
						distributions.months,
						distributions.months.map((_, month) =>
							monthFormat.format(new Date(Date.UTC(2024, month, 1)))
						)
					)}
				</div>
			)}
		</section>
	);
}
