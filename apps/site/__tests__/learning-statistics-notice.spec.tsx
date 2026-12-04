import { render, screen } from "@testing-library/react";
import { LearningStatisticsNotice } from "../../../libs/feature/analysis/src/lib/components/student/LearningStatisticsNotice";

const query = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: { me: { learningStatistics: { useQuery: () => query() } } }
}));
jest.mock("next-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

it.each([
	[true, "text-gray-500"],
	[false, "text-red-700"],
	[undefined, "text-gray-500"]
])("shows the notice with the appropriate color for %s", (enabled, color) => {
	query.mockReturnValue({ data: enabled });
	render(<LearningStatisticsNotice />);
	expect(screen.getByText("Learning_Statistics_Accuracy_Notice").className).toContain(color);
});
