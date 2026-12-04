import { zodResolver } from "@hookform/resolvers/zod";
import { trpc } from "@self-learning/api-client";
import {
	resourcePermissionSelect,
	Specialization,
	specializationSchema,
	toResourcePermissionsForm
} from "@self-learning/types";
import { ImageOrPlaceholder, SectionHeader, showToast, Trans } from "@self-learning/ui/common";
import {
	FieldHint,
	Form,
	InputWithButton,
	LabeledField,
	Upload,
	useSlugify
} from "@self-learning/ui/forms";
import { SidebarEditorLayout, testResourceGuard } from "@self-learning/ui/layouts";
import { TRPCClientError } from "@trpc/client";
import { OpenAsJsonButton } from "@self-learning/ui/forms";
import { useRouter } from "next/router";
import { useTranslation } from "next-i18next";
import { FormProvider, useForm } from "react-hook-form";
import { withTranslations } from "@self-learning/api";
import { GroupAccessEditor } from "@self-learning/teaching";
import { withAuth } from "@self-learning/util/auth/server";
import { database } from "@self-learning/database/server";
import { AccessLevel } from "@self-learning/database";
import { useWatch } from "react-hook-form";

type CreateSpecializationProps = {
	subjectId: string;
};

export default function SpecializationPage({ subjectId }: CreateSpecializationProps) {
	const { t } = useTranslation("pages-specialization-management");
	const router = useRouter();
	const { mutateAsync: createSpecialization } = trpc.specialization.create.useMutation();

	const onSubmit: Parameters<typeof SpecializationEditor>[0]["onSubmit"] = async specFromForm => {
		try {
			const spec = await createSpecialization({
				subjectId,
				data: specFromForm
			});

			showToast({ type: "success", title: t("Created"), subtitle: spec.title });
			router.push(`/teaching/subjects/${subjectId}/${spec.specializationId}/edit`);
		} catch (error) {
			console.error(error);

			if (error instanceof TRPCClientError) {
				showToast({ type: "error", title: t("common:Error"), subtitle: error.message });
			}
		}
	};

	return (
		<SpecializationEditor
			onSubmit={onSubmit}
			initialSpecialization={{
				permissions: [],
				specializationId: "",
				subjectId,
				title: "",
				slug: "",
				subtitle: "",
				cardImgUrl: null,
				imgUrlBanner: null
			}}
		/>
	);
}

export function SpecializationEditor({
	initialSpecialization,
	onSubmit
}: {
	initialSpecialization: Specialization;
	onSubmit: (specialization: Specialization) => void;
}) {
	const { t } = useTranslation("pages-specialization-management");
	const form = useForm<Specialization>({
		resolver: zodResolver(specializationSchema),
		defaultValues: initialSpecialization
	});

	const isNew = initialSpecialization.specializationId === "";
	const { slugifyField, slugifyIfEmpty } = useSlugify(form, "title", "slug");
	const cardImgUrl = useWatch({ name: "cardImgUrl", control: form.control });
	const imgUrlBanner = useWatch({ name: "imgUrlBanner", control: form.control });

	const {
		register,
		formState: { errors }
	} = form;

	return (
		<FormProvider {...form}>
			<form onSubmit={form.handleSubmit(onSubmit)}>
				<SidebarEditorLayout
					sidebar={
						<>
							<div>
								<span className="font-semibold text-c-primary">
									{t(isNew ? "Create_Title" : "Edit_Title")}
								</span>

								<h1 className="text-2xl">
									{isNew ? t("New_Title") : initialSpecialization.title}
								</h1>
							</div>

							<OpenAsJsonButton form={form} validationSchema={specializationSchema} />

							<button className="btn-primary w-full" type="submit">
								{isNew ? t("common:create") : t("common:save")}
							</button>

							<Form.SidebarSection>
								<Form.SidebarSectionTitle
									title={t("common:Information_other")}
									subtitle={t("Information_Description")}
								></Form.SidebarSectionTitle>
								<div className="flex flex-col gap-4">
									<LabeledField
										label={t("common:Title")}
										error={errors.title?.message}
									>
										<input
											className="textfield"
											type={"text"}
											{...form.register("title")}
											onBlur={slugifyIfEmpty}
										/>
									</LabeledField>

									<LabeledField
										label={t("common:Slug")}
										error={errors.slug?.message}
									>
										<InputWithButton
											input={
												<input
													className="textfield"
													type={"text"}
													{...form.register("slug")}
												/>
											}
											button={
												<button
													type="button"
													className="btn-stroked"
													onClick={slugifyField}
												>
													{t("common:Generate")}
												</button>
											}
										/>
										<FieldHint>
											<Trans namespace="common" i18nKey="Slug_Description" />
										</FieldHint>
									</LabeledField>

									<LabeledField
										label={t("common:Subtitle")}
										error={errors.subtitle?.message}
									>
										<textarea
											className="textfield"
											{...register("subtitle")}
											rows={16}
										/>
										<FieldHint>{t("Subtitle_Description")}</FieldHint>
									</LabeledField>
								</div>
								<GroupAccessEditor
									subtitle={t("Group_Access_Description")}
									isNew={isNew}
								/>
							</Form.SidebarSection>
						</>
					}
				>
					<section>
						<SectionHeader
							title={t("common:Banner Image")}
							subtitle={t("common:Banner Image Description")}
						/>

						<Upload
							mediaType="image"
							onUploadCompleted={url => form.setValue("imgUrlBanner", url)}
							preview={
								<ImageOrPlaceholder
									src={imgUrlBanner ?? undefined}
									className="h-64 rounded-lg object-cover"
								/>
							}
						/>
					</section>

					<section className="w-fit">
						<SectionHeader
							title={t("Card_Image_Title")}
							subtitle={t("Card_Image_Description")}
						/>

						<Upload
							mediaType="image"
							onUploadCompleted={url => form.setValue("cardImgUrl", url)}
							preview={
								<ImageOrPlaceholder
									src={cardImgUrl ?? undefined}
									className="h-64 rounded-lg object-cover"
								/>
							}
						/>
					</section>
				</SidebarEditorLayout>
			</form>
		</FormProvider>
	);
}

export const getServerSideProps = withTranslations(
	["common", "feature-teaching", "pages-specialization-management"],
	withAuth<CreateSpecializationProps>(async (ctx, user) => {
		const subjectId = ctx.params?.subjectId;

		if (typeof subjectId !== "string") {
			return { notFound: true };
		}

		const subject = await database.subject.findUnique({
			where: { subjectId },
			select: {
				permissions: {
					select: resourcePermissionSelect
				}
			}
		});

		if (!subject) {
			return { notFound: true };
		}

		const permissions = toResourcePermissionsForm(subject.permissions);
		if (!testResourceGuard(user, AccessLevel.EDIT, permissions)) {
			return { redirect: { destination: "/403", permanent: false } };
		}

		return { props: { subjectId } };
	})
);
