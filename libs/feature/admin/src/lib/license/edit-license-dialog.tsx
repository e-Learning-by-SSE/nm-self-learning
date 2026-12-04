"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { trpc } from "@self-learning/api-client";
import { License, licenseSchema } from "@self-learning/types";
import {
	Dialog,
	DialogActions,
	LicenseViewModal,
	LoadingBox,
	OnDialogCloseFn,
	QuestionMarkTooltip,
	showToast
} from "@self-learning/ui/common";
import { LabeledField } from "@self-learning/ui/forms";
import { OpenAsJsonButton } from "@self-learning/ui/forms";
import { useTranslation } from "next-i18next";
import { useState } from "react";
import { FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";

export function CreateLicenseDialog({ onClose }: { onClose: OnDialogCloseFn<License> }) {
	const { t } = useTranslation("feature-admin");
	const { mutateAsync: createLicense } = trpc.licenseRouter.createAsAdmin.useMutation();

	async function onSubmit(license: License) {
		try {
			console.log(license);
			const result = await createLicense({ license: license });
			showToast({
				type: "success",
				title: t("License_Created_Title"),
				subtitle: result.name
			});
			onClose(result);
		} catch {
			showToast({
				type: "error",
				title: t("License_Create_Failed_Title"),
				subtitle: t("License_Create_Failed_Message")
			});
		}
	}

	return (
		<LicenseFormModal
			license={{
				licenseId: 0,
				name: "",
				url: "",
				logoUrl: "",
				licenseText: "",
				selectable: true,
				oerCompatible: false,
				defaultSuggestion: false
			}}
			onSubmit={onSubmit}
			onClose={onClose}
		/>
	);
}

export function EditLicenseDialog({
	licenseId,
	onClose
}: {
	licenseId: number;
	onClose: OnDialogCloseFn<License>;
}) {
	const { t } = useTranslation("feature-admin");
	const { mutateAsync: updateLicense } = trpc.licenseRouter.updateAsAdmin.useMutation();
	const { data: license, isLoading } = trpc.licenseRouter.getOne.useQuery({
		licenseId
	});

	async function onSubmit(license: License) {
		try {
			const result = await updateLicense({ license, licenseId });
			showToast({
				type: "success",
				title: t("License_Saved_Title"),
				subtitle: result.name
			});
			onClose(result);
		} catch {
			showToast({
				type: "error",
				title: t("License_Save_Failed_Title"),
				subtitle: t("License_Save_Failed_Message")
			});
		}
	}

	if (isLoading) {
		return <LoadingBox />;
	} else if (license) {
		return <LicenseFormModal license={license} onSubmit={onSubmit} onClose={onClose} />;
	} else {
		showToast({
			type: "error",
			title: t("License_Not_Found_Title"),
			subtitle: t("License_Not_Found_Message")
		});
		return null;
	}
}

function LicenseFormModal({
	license,
	onSubmit,
	onClose
}: {
	license: License;
	onSubmit: (license: License) => void;
	onClose: OnDialogCloseFn<License>;
}) {
	const { t } = useTranslation("feature-admin");
	return (
		<Dialog
			style={{ height: "80vh", width: "60vw", overflow: "auto" }}
			onClose={() => onClose(undefined)}
			title={license.licenseId === 0 ? t("Create_License_Title") : license.name}
		>
			{license && (
				<LicenseForm onClose={onClose} initialLicense={license} onSubmit={onSubmit} />
			)}
		</Dialog>
	);
}

function LicenseForm({
	initialLicense,
	onSubmit,
	onClose
}: {
	initialLicense: License;
	onSubmit: (license: License) => void;
	onClose: OnDialogCloseFn<License>;
}) {
	const { t } = useTranslation("feature-admin");
	const form = useForm({
		resolver: zodResolver(licenseSchema),
		defaultValues: initialLicense
	});

	return (
		<FormProvider {...form}>
			<form
				className="m flex flex-col justify-between"
				onSubmit={form.handleSubmit(onSubmit)}
			>
				<div className="absolute top-8 right-8 flex">
					<LicensePreviewModal />
					<OpenAsJsonButton form={form} validationSchema={licenseSchema} />
				</div>

				<LicenseDataEditSection />

				<DialogActions abortLabel={t("common:Close")} onClose={onClose}>
					<button className="btn-primary" type="submit">
						{t("Save_License_Button")}
					</button>
				</DialogActions>
			</form>
		</FormProvider>
	);
}

function LicensePreviewModal() {
	const { t } = useTranslation("feature-admin");
	const [viewLicenseDialog, setViewLicenseDialog] = useState(false);
	const { watch } = useFormContext<License>();
	const formData = watch();

	return (
		<>
			<button
				type="button"
				className="btn-stroked rounded"
				onClick={() => setViewLicenseDialog(true)}
			>
				<span>{t("Preview_License_Button")}</span>
			</button>
			{viewLicenseDialog && (
				<LicenseViewModal
					description={formData.licenseText ?? ""}
					name={formData.name ?? ""}
					logoUrl={formData.logoUrl ?? ""}
					onClose={() => setViewLicenseDialog(false)}
				/>
			)}
		</>
	);
}

function LicenseDataEditSection() {
	const { t } = useTranslation("feature-admin");
	const { register, control, formState, setValue } = useFormContext<License>();
	const selectable = useWatch({ control: control, name: "selectable" });
	const oerCompatible = useWatch({ control: control, name: "oerCompatible" });
	const defaultSuggestion = useWatch({ control: control, name: "defaultSuggestion" });

	const errors = formState.errors;

	return (
		<section className="flex flex-col rounded-lg border border-c-border p-4">
			<h2 className="mb-4 text-2xl">{t("License_Data_Title")}</h2>
			<div className="flex flex-col gap-4">
				<LabeledField
					label={t("License_Name_Label")}
					error={errors.name ? t("License_Name_Min_Length_Error") : undefined}
				>
					<input className="textfield" type={"text"} {...register("name")} />
				</LabeledField>
				<LabeledField label={t("License_Url_Label")} error={errors.url?.message}>
					<input className="textfield" type={"text"} {...register("url")} />
				</LabeledField>
				<LabeledField label={t("License_Image_Url_Label")} error={errors.logoUrl?.message}>
					<input className="textfield" type={"text"} {...register("logoUrl")} />
				</LabeledField>
				<LabeledField label={t("License_Text_Label")} error={errors.licenseText?.message}>
					<textarea className="textfield" {...register("licenseText")} />
				</LabeledField>
				<LabeledField
					label={t("License_Options_Label")}
					error={errors.licenseText?.message}
				>
					<div className="flex flex-col">
						<span className="flex items-center gap-2">
							<input
								id={"selectable"}
								type={"checkbox"}
								className="checkbox"
								checked={selectable}
								onChange={() => {
									setValue("selectable", !selectable);
								}}
							/>
							<label htmlFor={"selectable"} className="text-sm font-semibold">
								{t("License_Selectable_Label")}
							</label>
							<QuestionMarkTooltip content={t("License_Selectable_Help")} />
						</span>
						<span className="flex items-center gap-2">
							<input
								id={"oerCompatible"}
								type={"checkbox"}
								className="checkbox"
								checked={oerCompatible}
								onChange={() => {
									setValue("oerCompatible", !oerCompatible);
								}}
							/>
							<label htmlFor={"oerCompatible"} className="text-sm font-semibold">
								{t("License_Export_Allowed_Label")}
							</label>
							<QuestionMarkTooltip content={t("License_Export_Allowed_Help")} />
						</span>
						<span className="flex items-center gap-2">
							<input
								id={"defaultSuggestion"}
								type={"checkbox"}
								className="checkbox"
								checked={defaultSuggestion}
								onChange={() => {
									setValue("defaultSuggestion", !defaultSuggestion);
								}}
							/>
							<label htmlFor={"defaultSuggestion"} className="text-sm font-semibold">
								{t("License_Default_Label")}
							</label>
							<QuestionMarkTooltip content={t("License_Default_Help")} />
						</span>
					</div>
				</LabeledField>
			</div>
		</section>
	);
}
