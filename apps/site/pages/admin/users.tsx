import {
	I18N_NAMESPACE as NS_UI_COMMON,
	ImageOrPlaceholder,
	Paginator,
	Table,
	TableDataColumn,
	TableHeaderColumn
} from "@self-learning/ui/common";
import { SearchField } from "@self-learning/ui/forms";
import { AdminGuard, CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import { Fragment, useState } from "react";
import { useRouter } from "next/router";
import { trpc } from "@self-learning/api-client";
import { EditUserDialog } from "@self-learning/admin";
import { withTranslations } from "@self-learning/api";
import { keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "next-i18next";

export default function UsersPage() {
	const { t } = useTranslation("pages-admin");
	useRequiredSession();
	const router = useRouter();
	const { title = "", page = 1 } = router.query;
	const [openEditDialog, setOpenEditDialog] = useState<string | null>(null);

	const { data: users, isLoading } = trpc.admin.findUsers.useQuery(
		{
			page: Number(page),
			name: title as string
		},
		{
			staleTime: 10_000,
			placeholderData: keepPreviousData
		}
	);

	return (
		<AdminGuard>
			<CenteredSection>
				<div className="mb-16 flex items-center justify-between gap-4">
					<h1 className="text-5xl">{t("Users_Title")}</h1>
				</div>

				<SearchField
					placeholder={t("Users_Search_Placeholder")}
					onChange={e => {
						router.push(
							{
								query: {
									title: e.target.value,
									page: 1
								}
							},
							undefined,
							{ shallow: true }
						);
					}}
				/>

				<Table
					head={
						<>
							<TableHeaderColumn></TableHeaderColumn>
							<TableHeaderColumn>{t("Users_Column_Name")}</TableHeaderColumn>
							<TableHeaderColumn>{t("Users_Column_Role")}</TableHeaderColumn>
							<TableHeaderColumn></TableHeaderColumn>
						</>
					}
				>
					{!isLoading &&
						users &&
						users.result.map(({ name, role, image }) => (
							<Fragment key={name}>
								{name && (
									<tr key={name}>
										<TableDataColumn>
											<ImageOrPlaceholder
												src={image ?? undefined}
												className="m-0 h-10 w-10 rounded-lg object-cover"
											/>
										</TableDataColumn>
										<TableDataColumn>{name}</TableDataColumn>
										<TableDataColumn>
											<RoleLabel role={role} />
										</TableDataColumn>
										<TableDataColumn>
											<div className="flex flex-wrap justify-end gap-4">
												<button
													className="btn-stroked"
													onClick={() => setOpenEditDialog(name)}
												>
													{t("Edit_User_Button")}
												</button>
											</div>
										</TableDataColumn>
									</tr>
								)}
							</Fragment>
						))}
				</Table>
				{!isLoading && users && (
					<Paginator pagination={users} url={`${router.route}?title=${title}`} />
				)}
				{openEditDialog && (
					<EditUserDialog
						username={openEditDialog}
						onClose={() => setOpenEditDialog(null)}
					/>
				)}
			</CenteredSection>
		</AdminGuard>
	);
}

function RoleLabel({ role }: { role: string }) {
	const { t } = useTranslation("pages-admin");
	if (role === "USER") return null;

	let roleColor = "bg-c-primary";

	if (role === "ADMIN") {
		roleColor = "bg-c-danger";
	}

	return (
		<span className={`rounded-full ${roleColor} px-3 py-[2px] text-white`}>
			{role === "ADMIN" ? t("Role_Admin") : role}
		</span>
	);
}

export const getServerSideProps = withTranslations(
	Array.from(new Set(["common", "pages-admin", ...NS_UI_COMMON]))
);
