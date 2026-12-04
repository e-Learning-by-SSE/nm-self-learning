import { fireEvent, render, screen, within } from "@testing-library/react";
import LearningDiaryOverview from "../pages/learning-diary";

jest.mock("@self-learning/api", () => ({ withTranslations: () => jest.fn() }));
jest.mock("@self-learning/database/server", () => ({ database: {} }));
jest.mock("@self-learning/util/auth/server", () => ({ withAuth: () => jest.fn() }));
jest.mock("next/router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("next-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => `translated:${key}` })
}));
jest.mock("@self-learning/ui/layouts", () => ({ UniversalSearchBar: () => null }));
jest.mock("@self-learning/ui/common", () => {
	const { TableVisibilityDropdown } = jest.requireActual(
		"../../../libs/ui/common/src/lib/table/table-menu"
	);
	return {
		TableVisibilityDropdown,
		SortIndicator: () => null,
		TableDataColumn: ({ children }: { children: React.ReactNode }) => <td>{children}</td>,
		TableHeaderColumn: ({
			children,
			onClick
		}: {
			children: React.ReactNode;
			onClick: () => void;
		}) => <th onClick={onClick}>{children}</th>,
		SectionHeader: () => null,
		useTimeIntervalFormatter: () => () => ""
	};
});

test("the column menu displays translated labels and toggles visibility", () => {
	// Setup
	const { container } = render(<LearningDiaryOverview learningDiaryEntries={[]} />);
	const menuHeader = container.querySelector<HTMLElement>("thead tr th:last-child");
	if (!menuHeader) throw new Error("Column menu not found");

	// Exercise
	fireEvent.click(menuHeader);
	const menu = within(menuHeader);
	const checkboxes = menu.getAllByRole("checkbox");
	expect(menu.getByText("translated:Column_Course")).toBeTruthy();
	fireEvent.click(checkboxes[1]);

	// Verify
	expect(screen.queryByRole("columnheader", { name: "translated:Column_Course" })).toBeNull();
	expect(menu.getByText("translated:Column_Course")).toBeTruthy();
	fireEvent.click(checkboxes[1]);
	expect(screen.getByRole("columnheader", { name: "translated:Column_Course" })).toBeTruthy();
});
