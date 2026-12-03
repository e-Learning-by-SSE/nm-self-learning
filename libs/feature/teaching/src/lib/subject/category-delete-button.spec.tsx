import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CategoryDeleteButton } from "./category-delete-button";

const mockSubjectQuery = jest.fn();
const mockSpecQuery = jest.fn();
const mockDeleteSubject = jest.fn();
const mockDeleteSpec = jest.fn();
const mockInvalidate = jest.fn();
jest.mock("@self-learning/api-client", () => ({
	trpc: {
		useUtils: () => ({
			subject: { getDeletionPreview: { invalidate: mockInvalidate } },
			specialization: { getDeletionPreview: { invalidate: mockInvalidate } }
		}),
		subject: {
			getDeletionPreview: { useQuery: () => mockSubjectQuery() },
			deleteSubject: { useMutation: () => ({ mutateAsync: mockDeleteSubject }) }
		},
		specialization: {
			getDeletionPreview: { useQuery: () => mockSpecQuery() },
			deleteSpecialization: { useMutation: () => ({ mutateAsync: mockDeleteSpec }) }
		}
	}
}));
jest.mock("next-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock("@self-learning/ui/common", () => ({
	Dialog: ({ children, title }: React.PropsWithChildren<{ title: string }>) => (
		<div role="dialog">
			{title}
			{children}
		</div>
	),
	DialogActions: ({ children, onClose }: React.PropsWithChildren<{ onClose: () => void }>) => (
		<div>
			<button onClick={onClose}>Cancel</button>
			{children}
		</div>
	),
	LoadingBox: () => <div>Loading</div>,
	showToast: jest.fn()
}));

describe("category deletion dialog", () => {
	beforeEach(() => {
		jest.resetAllMocks();
		mockSubjectQuery.mockReturnValue({
			data: {
				courses: [{ courseId: "c", title: "Course" }],
				specializations: [
					{
						specializationId: "sp",
						title: "Specialization",
						courses: [{ courseId: "c", title: "Course" }]
					}
				]
			},
			isFetching: false,
			isError: false
		});
		mockSpecQuery.mockReturnValue({ data: { courses: [] }, isFetching: false, isError: false });
		mockDeleteSubject.mockResolvedValue({});
		mockDeleteSpec.mockResolvedValue({});
	});
	function open(kind: "subject" | "specialization", onDeleted = jest.fn()) {
		render(
			<CategoryDeleteButton
				category={{ kind, id: "id", title: "Title" }}
				onDeleted={onDeleted}
			/>
		);
		fireEvent.click(screen.getByText("Category_Delete_Button"));
		return onDeleted;
	}
	it("lists specializations and deduplicated courses, then deletes on confirmation", async () => {
		const onDeleted = open("subject");
		expect(screen.getByText("Specialization")).toBeTruthy();
		expect(screen.getAllByText("Course")).toHaveLength(1);
		expect(screen.getByText("Category_Delete_Courses_Warning")).toBeTruthy();
		fireEvent.click(screen.getAllByText("Category_Delete_Button")[1]);
		await waitFor(() => expect(onDeleted).toHaveBeenCalled());
		expect(mockDeleteSubject).toHaveBeenCalledWith({ subjectId: "id" });
	});
	it("allows cancellation and deletion of an empty specialization", async () => {
		const onDeleted = open("specialization");
		expect(screen.queryByText("Category_Delete_Courses_Warning")).toBeNull();
		fireEvent.click(screen.getByText("Cancel"));
		expect(mockDeleteSpec).not.toHaveBeenCalled();
		fireEvent.click(screen.getByText("Category_Delete_Button"));
		fireEvent.click(screen.getAllByText("Category_Delete_Button")[1]);
		await waitFor(() => expect(onDeleted).toHaveBeenCalled());
		expect(mockDeleteSpec).toHaveBeenCalledWith({ specializationId: "id" });
	});
	it.each([
		{ isFetching: true, isError: false },
		{ isFetching: false, isError: true }
	])("prevents confirmation while loading or on error", state => {
		mockSubjectQuery.mockReturnValue({ ...state, data: undefined });
		open("subject");
		expect(
			(screen.getAllByText("Category_Delete_Button")[1] as HTMLButtonElement).disabled
		).toBe(true);
	});
	it("keeps the dialog open when deletion fails", async () => {
		mockDeleteSpec.mockRejectedValue(new Error("failed"));
		const onDeleted = open("specialization");
		fireEvent.click(screen.getAllByText("Category_Delete_Button")[1]);
		expect(await screen.findByText("Category_Delete_Error")).toBeTruthy();
		expect(onDeleted).not.toHaveBeenCalled();
	});
});
