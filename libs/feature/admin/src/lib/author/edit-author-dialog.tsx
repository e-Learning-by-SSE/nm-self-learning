import { zodResolver } from "@hookform/resolvers/zod";
import { trpc } from "@self-learning/api-client";
import { GroupPicker } from "@self-learning/teaching";
import { Author, authorSchema, GroupEntry } from "@self-learning/types";
import {
	Dialog,
	DialogActions,
	LoadingBox,
	OnDialogCloseFn,
	showToast
} from "@self-learning/ui/common";
import { LabeledField, Upload } from "@self-learning/ui/forms";
import { OpenAsJsonButton } from "@self-learning/ui/forms";
import { useMemo } from "react";
import { FormProvider, useForm, useFormContext, useWatch } from "react-hook-form";
import { useTranslation } from "next-i18next";
import { z } from "zod";

export function EditAuthorDialog({
	username,
	onClose
}: {
	username: string;
	onClose: OnDialogCloseFn<Author>;
}) {
	const { data: user, isLoading } = trpc.author.getAuthorForForm.useQuery({ username });

	return (
		<Dialog onClose={() => onClose(undefined)} title={user?.displayName ?? username}>
			{isLoading ? (
				<LoadingBox />
			) : (
				<>
					{user && user.author && (
						<AuthorForm
							username={username}
							onClose={onClose}
							initialAuthor={{
								imgUrl: user.author.imgUrl,
								slug: user.author.slug,
								memberships: user.memberships,
								defaultGroupId: user.defaultGroupId
							}}
						/>
					)}
				</>
			)}
		</Dialog>
	);
}

function AuthorForm({
	initialAuthor,
	username,
	// user,
	onClose
}: {
	/** Initial data to populate the form.  */
	initialAuthor: Author;
	username: string;
	onClose: OnDialogCloseFn<Author>;
}) {
	const { mutateAsync: updateAuthor } = trpc.author.updateAsAdmin.useMutation();
	const { t: t_admin } = useTranslation("pages-admin");
	const { t: t_common } = useTranslation("common");
	const localizedAuthorSchema = authorSchema.extend({
		slug: z.string().min(3, { message: t_admin("Author_Slug_Min_Error") }),
		imgUrl: z.url({ message: t_admin("Author_Image_Url_Error") }).nullable()
	});
	const form = useForm({
		resolver: zodResolver(localizedAuthorSchema),
		defaultValues: initialAuthor
	});
	function onSubmit(author: Author) {
		console.log("Saving author...", author);

		updateAuthor({ author, username })
			.then(res => {
				showToast({
					type: "success",
					title: t_admin("Author_Saved_Title"),
					subtitle: res.displayName
				});
				onClose(undefined);
			})
			.catch(err => {
				console.error(err);
				showToast({
					type: "error",
					title: t_common("Error"),
					subtitle: t_admin("Author_Save_Error")
				});
			});
	}

	return (
		<FormProvider {...form}>
			<form
				className="flex flex-col justify-between overflow-hidden"
				onSubmit={form.handleSubmit(onSubmit)}
			>
				<div className="absolute top-8 right-8">
					<OpenAsJsonButton form={form} validationSchema={localizedAuthorSchema} />
				</div>

				<div className="grid gap-8 overflow-y-auto xl:grid-cols-[400px_600px] xl:overflow-y-auto">
					<AuthorData />
					{/*TODO not in this PR <AuthorMemberships /> */}
				</div>

				<div className="absolute bottom-10 right-10 xl:right-14">
					<DialogActions onClose={onClose}>
						<button className="btn-primary" type="submit">
							{t_common("save")}
						</button>
					</DialogActions>
				</div>
			</form>
		</FormProvider>
	);
}

function AuthorData() {
	const { t: t_admin } = useTranslation("pages-admin");
	const { t: t_common } = useTranslation("common");
	const { register, control, setValue, formState } = useFormContext<Author>();
	const imgUrl = useWatch({ control, name: "imgUrl" });
	const memberships = useWatch({ control, name: "memberships" });
	const defaultGroupId = useWatch({ control, name: "defaultGroupId" });
	const errors = formState.errors;

	const defaultGroup = useMemo(() => {
		return (
			memberships?.find(membership => membership.group.id === defaultGroupId)?.group ?? null
		);
	}, [memberships, defaultGroupId]);

	function onDefaultGroupSelected(selectedGroup: GroupEntry | null | undefined) {
		// avoid form cancellation as null option
		if (selectedGroup === undefined) return;
		if (
			selectedGroup &&
			memberships.find(membership => membership.group.id === selectedGroup.id) === undefined
		) {
			showToast({
				type: "error",
				title: t_admin("Author_Invalid_Group_Title"),
				subtitle: t_admin("Author_Invalid_Group_Message")
			});
			return;
		}
		//
		setValue("defaultGroupId", selectedGroup?.id ?? null);
	}

	return (
		<section className="flex flex-col rounded-lg border border-c-border p-4">
			<h2 className="mb-4 text-2xl">{t_admin("Author_Data_Title")}</h2>
			<div className="flex flex-col gap-4">
				<LabeledField label={t_common("Slug")} error={errors.slug?.message}>
					<input className="textfield" type={"text"} {...register("slug")} />
				</LabeledField>
				<GroupPicker
					header={t_admin("Author_Default_Group")}
					description={t_admin("Author_Default_Group_Description")}
					value={defaultGroup}
					onChange={onDefaultGroupSelected}
					isAdmin={true}
				/>
				<LabeledField label={t_common("Image")} error={errors.imgUrl?.message}>
					<div className="flex w-full gap-4">
						<div className="flex w-full flex-col gap-2">
							<input
								className="textfield w-full"
								type={"text"}
								placeholder={"https://example.com/image.png"}
								{...register("imgUrl")}
							/>
							<Upload
								mediaType="image"
								onUploadCompleted={url => setValue("imgUrl", url)}
								preview={
									<>
										{imgUrl && imgUrl.length > 0 ? (
											<img
												src={imgUrl}
												alt={t_admin("Author_Image_Alt")}
												className="mx-auto h-32 w-32 shrink-0 rounded-lg object-cover"
											></img>
										) : (
											<div className="mx-auto h-32 w-32  shrink-0 rounded-lg bg-c-surface-3"></div>
										)}
									</>
								}
							/>
						</div>
					</div>
				</LabeledField>
			</div>
		</section>
	);
}
