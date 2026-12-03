import { PencilIcon, Square3Stack3DIcon } from "@heroicons/react/24/solid";
import { AccessLevel } from "@self-learning/database";
import { database } from "@self-learning/database/server";
import { ResolvedValue } from "@self-learning/types";
import { ImageCard, ImageCardBadge } from "@self-learning/ui/common";
import { ItemCardGrid, testResourceGuard, TopicHeader } from "@self-learning/ui/layouts";
import { VoidSvg } from "@self-learning/ui/static";
import Link from "next/link";
import { withTranslations } from "@self-learning/api";
import { CategoryDeleteButton, I18N_NAMESPACE as NS_TEACHING } from "@self-learning/teaching";
import { getServerSession } from "next-auth";
import { authOptions } from "@self-learning/util/auth/server";
import { useRouter } from "next/router";
import { useTranslation } from "next-i18next";

type SubjectPageProps = {
	subject: Omit<ResolvedValue<typeof getSubject>, "permissions">;
	canEdit: boolean;
	canDelete: boolean;
};

const I18N_NAMESPACE = "pages-subjects";

export const getServerSideProps = withTranslations<SubjectPageProps>(
	[...NS_TEACHING, I18N_NAMESPACE],
	async ({ params, req, res }) => {
		const subjectSlug = params?.subjectSlug;

		if (typeof subjectSlug !== "string") {
			throw new Error("[subjectSlug] must be a string.");
		}

		const subject = await getSubject(subjectSlug);
		if (!subject) return { notFound: true };
		const session = await getServerSession(req, res, authOptions);
		const { permissions, ...publicSubject } = subject;

		return {
			props: {
				subject: publicSubject,
				canEdit:
					!!session?.user &&
					testResourceGuard(session.user, AccessLevel.EDIT, permissions),
				canDelete:
					!!session?.user &&
					testResourceGuard(session.user, AccessLevel.FULL, permissions)
			}
		};
	}
);

async function getSubject(subjectSlug: string) {
	return await database.subject.findUnique({
		where: { slug: subjectSlug },
		include: {
			permissions: { select: { groupId: true, accessLevel: true } },
			specializations: {
				select: {
					slug: true,
					title: true,
					subtitle: true,
					cardImgUrl: true,
					_count: {
						select: {
							courses: true
						}
					}
				},
				orderBy: {
					title: "asc"
				}
			}
		}
	});
}

export default function SubjectPage({ subject, canEdit, canDelete }: SubjectPageProps) {
	const { title, subtitle, specializations, imgUrlBanner } = subject;
	const router = useRouter();
	const { t } = useTranslation("common");
	const { t: t_page } = useTranslation(I18N_NAMESPACE);

	return (
		<div className="pb-32">
			<TopicHeader
				imgUrlBanner={imgUrlBanner}
				parentLink="/subjects"
				parentTitle={t("Topic")}
				title={title}
				subtitle={subtitle}
			>
				{(canEdit || canDelete) && (
					<div className="mt-4 flex flex-wrap justify-end gap-2 self-end sm:absolute sm:right-4 sm:top-8 sm:mt-0 xl:right-0">
						{canDelete && (
							<CategoryDeleteButton
								category={{ kind: "subject", id: subject.subjectId, title }}
								onDeleted={() => void router.push("/subjects")}
							/>
						)}
						{canEdit && (
							<Link
								href={`/teaching/subjects/${subject.subjectId}/edit`}
								className="btn-primary w-fit"
							>
								<PencilIcon className="icon h-5" />
								<span>{t("edit")}</span>
							</Link>
						)}
					</div>
				)}
			</TopicHeader>
			<div className="mx-auto flex max-w-(--breakpoint-xl) flex-col px-4 pt-8 xl:px-0">
				{specializations.length > 0 ? (
					<ItemCardGrid>
						{specializations.map(specialization => (
							<SpecializationCard
								key={specialization.slug}
								subjectSlug={subject.slug}
								specialization={specialization}
							/>
						))}
					</ItemCardGrid>
				) : (
					<div className="grid gap-16 pt-16">
						<span className="mx-auto font-semibold">{t_page("Empty_Content")}</span>
						<div className="mx-auto w-full max-w-md ">
							<VoidSvg />
						</div>
					</div>
				)}
			</div>
		</div>
	);
}

function SpecializationCard({
	subjectSlug,
	specialization
}: {
	subjectSlug: string;
	specialization: SubjectPageProps["subject"]["specializations"][0];
}) {
	const { t } = useTranslation("common");
	const { t: t_page } = useTranslation(I18N_NAMESPACE);
	return (
		<Link href={`/subjects/${subjectSlug}/${specialization.slug}`}>
			<ImageCard
				slug={specialization.slug}
				title={specialization.title}
				subtitle={specialization.subtitle}
				imgUrl={specialization.cardImgUrl}
				badge={<ImageCardBadge text={t("Focus")} className="bg-c-accent" />}
				footer={
					<span className="flex items-center gap-3 text-sm font-semibold text-c-primary">
						<Square3Stack3DIcon className="h-5" />
						<span>
							{t_page("Course_Count", { count: specialization._count.courses })}
						</span>
					</span>
				}
			/>
		</Link>
	);
}
