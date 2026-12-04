import { trpc } from "@self-learning/api-client";
import { useTranslation } from "next-i18next";

export function LearningStatisticsNotice() {
	const { t } = useTranslation("student-analytics");
	const { data } = trpc.me.learningStatistics.useQuery(undefined, {
		staleTime: 0,
		refetchOnMount: "always"
	});

	return (
		<p className={`mb-6 text-sm ${data === false ? "text-red-700" : "text-gray-500"}`}>
			{t("Learning_Statistics_Accuracy_Notice")}
		</p>
	);
}
