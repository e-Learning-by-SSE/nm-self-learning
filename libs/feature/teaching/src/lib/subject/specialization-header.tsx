import { PencilIcon } from "@heroicons/react/24/solid";
import { TopicHeader } from "@self-learning/ui/layouts";
import Link from "next/link";
import { useTranslation } from "next-i18next";
import { ReactNode } from "react";

type SpecializationHeaderProps = {
	specialization: {
		specializationId: string;
		subjectId: string;
		title: string;
		subtitle: string;
		imgUrlBanner: string | null;
		subject: { title: string };
	};
	parentLink: string;
	canEdit: boolean;
	deleteAction?: ReactNode;
};

export function SpecializationHeader({
	specialization,
	parentLink,
	canEdit,
	deleteAction
}: SpecializationHeaderProps) {
	const { t } = useTranslation("common");

	return (
		<TopicHeader
			imgUrlBanner={specialization.imgUrlBanner}
			parentLink={parentLink}
			parentTitle={specialization.subject.title}
			title={specialization.title}
			subtitle={specialization.subtitle}
		>
			{(canEdit || deleteAction) && (
				<div className="mt-4 flex flex-wrap justify-end gap-2 self-end sm:absolute sm:right-4 sm:top-8 sm:mt-0 xl:right-0">
					{deleteAction}
					{canEdit && (
						<Link
							href={`/teaching/subjects/${specialization.subjectId}/${specialization.specializationId}/edit`}
							className="btn-primary w-fit"
						>
							<PencilIcon className="icon h-5" />
							<span>{t("edit")}</span>
						</Link>
					)}
				</div>
			)}
		</TopicHeader>
	);
}
