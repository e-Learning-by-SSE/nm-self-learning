import { PlusIcon } from "@heroicons/react/24/solid";
import { EditAuthorDialog } from "@self-learning/admin";
import { trpc } from "@self-learning/api-client";
import {
	ImageOrPlaceholder,
	LoadingBox,
	showToast,
	Table,
	TableDataColumn,
	TableHeaderColumn
} from "@self-learning/ui/common";
import { SearchField } from "@self-learning/ui/forms";
import { AdminGuard, CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import { TRPCClientError } from "@trpc/client";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { withTranslations } from "@self-learning/api";
import { useTranslation } from "next-i18next";
import {
	AddAuthorDialog,
	GroupChipList,
	I18N_NAMESPACE as NS_TEACHING,
	GroupMembershipChip,
	PromoteRequest
} from "@self-learning/teaching";

export default function AuthorsPage() {
	useRequiredSession();
	const { t: t_common } = useTranslation("common");
	const { t } = useTranslation("pages-admin");

	const [displayName, setDisplayName] = useState("");
	const { data: users, isLoading } = trpc.author.getAllWithGroups.useQuery();
	const [editTarget, setEditTarget] = useState<string | null>(null);
	const [createAuthorDialog, setCreateAuthorDialog] = useState(false);
	const { mutateAsync: promoteToAuthor } = trpc.admin.promoteToAuthor.useMutation();
	const filteredAuthors = useMemo(() => {
		if (!users) return [];
		if (!displayName || displayName.length === 0) return users;

		const lowerCaseDisplayName = displayName.toLowerCase().trim();
		return users.filter(user => user.displayName.toLowerCase().includes(lowerCaseDisplayName));
	}, [displayName, users]);

	function onEdit(username: string): void {
		setEditTarget(username);
	}

	function onEditDialogClose(): void {
		setEditTarget(null);
	}

	async function onCreateAuthor(data?: PromoteRequest): Promise<void> {
		setCreateAuthorDialog(false);

		if (data) {
			try {
				await promoteToAuthor({
					username: data.user.name,
					membership: data.membership
				});
				showToast({
					type: "success",
					title: t("Author_Added_Title"),
					subtitle: data.user.displayName
				});
			} catch (error) {
				if (error instanceof TRPCClientError) {
					showToast({
						type: "error",
						title: t_common("Error"),
						subtitle: t("Author_Add_Error")
					});
				}
			}
		}
	}

	return (
		<AdminGuard>
			<CenteredSection>
				<div className="mb-16 flex items-center justify-between gap-4">
					<h1 className="text-5xl">{t_common("Author_other")}</h1>
					<button className="btn-primary" onClick={() => setCreateAuthorDialog(true)}>
						<PlusIcon className="icon h-5" />
						<span>{t("Add_Author")}</span>
					</button>
					{createAuthorDialog && (
						<AddAuthorDialog isOpen={createAuthorDialog} onClose={onCreateAuthor} />
					)}
				</div>

				<SearchField
					placeholder={t("Search_Author_Placeholder")}
					onChange={e => setDisplayName(e.target.value)}
				/>

				{editTarget && (
					<EditAuthorDialog onClose={onEditDialogClose} username={editTarget} />
				)}

				{isLoading ? (
					<LoadingBox />
				) : (
					<Table
						head={
							<>
								<TableHeaderColumn></TableHeaderColumn>
								<TableHeaderColumn>{t_common("Name")}</TableHeaderColumn>
								<TableHeaderColumn>{t("Memberships")}</TableHeaderColumn>
								<TableHeaderColumn></TableHeaderColumn>
							</>
						}
					>
						{filteredAuthors.map(user => (
							<Fragment key={user.name}>
								{user.author && (
									<tr key={user.name}>
										<TableDataColumn>
											<ImageOrPlaceholder
												src={user.author?.imgUrl ?? undefined}
												className="m-0 h-10 w-10 rounded-lg object-cover"
											/>
										</TableDataColumn>
										<TableDataColumn>
											<div className="flex gap-4 min-w-16">
												<Link
													className="text-sm font-medium hover:text-c-primary"
													href={`/authors/${user.author.slug}`}
												>
													{user.displayName}
												</Link>
											</div>
										</TableDataColumn>
										<TableDataColumn>
											<GroupChipList>
												{user.memberships.map(
													({ role, expiresAt, group }) => (
														<GroupMembershipChip
															key={group.id}
															group={group}
															role={role}
															expiresAt={expiresAt}
														/>
													)
												)}
											</GroupChipList>
										</TableDataColumn>
										<TableDataColumn>
											<div className="flex flex-wrap justify-end gap-4">
												<button
													className="btn-stroked"
													onClick={() => onEdit(user.name)}
												>
													{t_common("edit")}
												</button>
											</div>
										</TableDataColumn>
									</tr>
								)}
							</Fragment>
						))}
					</Table>
				)}
			</CenteredSection>
		</AdminGuard>
	);
}

export const getServerSideProps = withTranslations(
	Array.from(new Set(["common", "pages-admin", ...NS_TEACHING]))
);
