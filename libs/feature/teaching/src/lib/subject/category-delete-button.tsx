import { TrashIcon } from "@heroicons/react/24/outline";
import { trpc } from "@self-learning/api-client";
import { Dialog, DialogActions, LoadingBox, showToast } from "@self-learning/ui/common";
import { useTranslation } from "next-i18next";
import { useState } from "react";

type Category =
	| { kind: "subject"; id: string; title: string }
	| { kind: "specialization"; id: string; title: string };

export function CategoryDeleteButton({
	category,
	onDeleted
}: {
	category: Category;
	onDeleted: () => void;
}) {
	const [open, setOpen] = useState(false);
	const [error, setError] = useState(false);
	const { t } = useTranslation("feature-teaching");
	const utils = trpc.useUtils();
	const subject = trpc.subject.getDeletionPreview.useQuery(
		{ subjectId: category.id },
		{ enabled: open && category.kind === "subject", staleTime: 0, refetchOnMount: "always" }
	);
	const specialization = trpc.specialization.getDeletionPreview.useQuery(
		{ specializationId: category.id },
		{
			enabled: open && category.kind === "specialization",
			staleTime: 0,
			refetchOnMount: "always"
		}
	);
	const deleteSubject = trpc.subject.deleteSubject.useMutation();
	const deleteSpecialization = trpc.specialization.deleteSpecialization.useMutation();
	const query = category.kind === "subject" ? subject : specialization;
	const specs = category.kind === "subject" ? (subject.data?.specializations ?? []) : [];
	const courses =
		category.kind === "subject"
			? [...(subject.data?.courses ?? []), ...specs.flatMap(spec => spec.courses)]
			: (specialization.data?.courses ?? []);
	const uniqueCourses = Array.from(
		new Map(courses.map(course => [course.courseId, course])).values()
	);
	const busy = deleteSubject.isPending || deleteSpecialization.isPending;

	async function confirm() {
		setError(false);
		try {
			if (category.kind === "subject")
				await deleteSubject.mutateAsync({ subjectId: category.id });
			else await deleteSpecialization.mutateAsync({ specializationId: category.id });
		} catch {
			setError(true);
			return;
		}
		showToast({ type: "success", title: t("Category_Delete_Success"), subtitle: "" });
		setOpen(false);
		if (category.kind === "subject") {
			void utils.subject.getDeletionPreview.invalidate({ subjectId: category.id });
		} else {
			void utils.specialization.getDeletionPreview.invalidate({ specializationId: category.id });
		}
		onDeleted();
	}

	return (
		<>
			<button
				type="button"
				className="btn-danger w-fit"
				onClick={() => {
					setError(false);
					setOpen(true);
				}}
			>
				<TrashIcon className="icon h-5" /> {t("Category_Delete_Button")}
			</button>
			{open && (
				<Dialog
					title={t("Category_Delete_Title")}
					onClose={() => {
						if (!busy) setOpen(false);
					}}
					style={{ width: "min(90vw, 36rem)", maxHeight: "80vh" }}
				>
					<div className="overflow-y-auto">
						<p>
							{t(
								category.kind === "subject"
									? "Subject_Delete_Confirm"
									: "Specialization_Delete_Confirm",
								{ title: category.title }
							)}
						</p>
						{query.isFetching ? (
							<LoadingBox />
						) : query.isError || !query.data ? (
							<p role="alert">{t("Category_Delete_Load_Error")}</p>
						) : (
							<>
								{specs.length > 0 && (
									<div className="mt-4">
										<p className="font-semibold">
											{t("Subject_Delete_Specializations")}
										</p>
										<ul className="list-disc pl-6">
											{specs.map(spec => (
												<li key={spec.specializationId}>{spec.title}</li>
											))}
										</ul>
									</div>
								)}
								{uniqueCourses.length > 0 && (
									<div className="mt-4">
										<p className="font-semibold">
											{t("Category_Delete_Courses")}
										</p>
										<ul className="list-disc pl-6">
											{uniqueCourses.map(course => (
												<li key={course.courseId}>{course.title}</li>
											))}
										</ul>
										<p className="mt-2">
											{t("Category_Delete_Courses_Warning")}
										</p>
									</div>
								)}
							</>
						)}
						{error && (
							<p role="alert" className="mt-4">
								{t("Category_Delete_Error")}
							</p>
						)}
					</div>
					<DialogActions
						onClose={() => {
							if (!busy) setOpen(false);
						}}
					>
						<button
							type="button"
							className="btn-danger"
							disabled={busy || query.isFetching || query.isError || !query.data}
							onClick={confirm}
						>
							{t("Category_Delete_Button")}
						</button>
					</DialogActions>
				</Dialog>
			)}
		</>
	);
}
