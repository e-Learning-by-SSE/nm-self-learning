import { CheckBadgeIcon, NoSymbolIcon, PlusIcon } from "@heroicons/react/24/solid";
import {
	CreateLicenseDialog,
	EditLicenseDialog,
	I18N_NAMESPACE as ADMIN_I18N_NAMESPACE
} from "@self-learning/admin";
import { trpc } from "@self-learning/api-client";
import {
	ImageOrPlaceholder,
	LicenseViewModal,
	LoadingBox,
	Table,
	TableDataColumn,
	TableHeaderColumn,
	Tooltip
} from "@self-learning/ui/common";
import { SearchField } from "@self-learning/ui/forms";
import { AdminGuard, CenteredSection, useRequiredSession } from "@self-learning/ui/layouts";
import { Fragment, useMemo, useState } from "react";
import { License } from "@self-learning/types";
import Link from "next/link";
import { ShareIcon } from "@heroicons/react/24/outline";
import { withTranslations } from "@self-learning/api";
import { useTranslation } from "next-i18next";

export default function LicensesPage() {
	const { t } = useTranslation("pages-admin");
	useRequiredSession();

	const [displayName, setDisplayName] = useState("");
	const { data: licenses, isLoading } = trpc.licenseRouter.getAll.useQuery();
	const [editTarget, setEditTarget] = useState<number | "new" | null>(null);

	const filteredLicenses = useMemo(() => {
		if (!licenses) return [];
		if (!displayName || displayName.length === 0) return licenses;

		const lowerCaseDisplayName = displayName.toLowerCase().trim();
		return licenses.filter(license =>
			license.name.toLowerCase().includes(lowerCaseDisplayName)
		);
	}, [displayName, licenses]);

	function onEditDialogClose(): void {
		setEditTarget(null);
	}

	const onLicenseDialogClose = () => {
		setEditTarget(null);
	};

	return (
		<AdminGuard>
			<CenteredSection>
				<div className="mb-16 flex items-center justify-between gap-4">
					<h1 className="text-5xl">{t("Licenses_Title")}</h1>
					<button className="btn-primary" onClick={() => setEditTarget("new")}>
						<PlusIcon className="icon h-5" />
						<span>{t("Create_License_Button")}</span>
					</button>
				</div>

				<SearchField
					placeholder={t("Licenses_Search_Placeholder")}
					onChange={e => setDisplayName(e.target.value)}
				/>

				{editTarget === "new" && <CreateLicenseDialog onClose={onLicenseDialogClose} />}
				{typeof editTarget === "number" && (
					<EditLicenseDialog onClose={onEditDialogClose} licenseId={editTarget} />
				)}
				{isLoading ? (
					<LoadingBox />
				) : (
					<LicenseTable licenses={filteredLicenses} changeEditTarget={setEditTarget} />
				)}
			</CenteredSection>
		</AdminGuard>
	);
}

function LicenseTable({
	licenses,
	changeEditTarget
}: {
	licenses: License[];
	changeEditTarget: (licenseId: number) => void;
}) {
	const { t } = useTranslation("pages-admin");
	return (
		<Table
			head={
				<>
					<TableHeaderColumn></TableHeaderColumn>
					<TableHeaderColumn>{t("Licenses_Column_Name")}</TableHeaderColumn>
					<TableHeaderColumn>{t("Licenses_Column_Features")}</TableHeaderColumn>
					<TableHeaderColumn></TableHeaderColumn>
				</>
			}
		>
			{licenses.map(
				({ licenseId, name, logoUrl, oerCompatible, defaultSuggestion, selectable }) => (
					<Fragment key={name}>
						{name && (
							<tr key={name}>
								<TableDataColumn>
									<ImageOrPlaceholder
										src={logoUrl ?? undefined}
										className="m-0 h-10 w-10 rounded-lg object-cover"
									/>
								</TableDataColumn>
								<TableDataColumn>
									<div className="flex flex-wrap gap-4">
										<div
											className={`text-sm font-medium ${
												selectable ? "" : "line-through"
											}`}
											style={{ cursor: "pointer" }}
										>
											{name}
										</div>
									</div>
								</TableDataColumn>
								<TableDataColumn>
									<div className="flex flex-wrap gap-1">
										<LicenseFeatureIcons
											oerCompatible={oerCompatible}
											selectable={selectable}
											defaultSuggestion={defaultSuggestion}
										/>
									</div>
								</TableDataColumn>
								<TableDataColumn>
									<div className="flex flex-wrap justify-end gap-4">
										<button
											className="btn-stroked"
											onClick={() => changeEditTarget(licenseId)}
										>
											{t("Edit_License_Button")}
										</button>
									</div>
								</TableDataColumn>
							</tr>
						)}
					</Fragment>
				)
			)}
		</Table>
	);
}

function LicenseFeatureIcons({
	oerCompatible,
	selectable,
	defaultSuggestion
}: {
	oerCompatible: boolean;
	selectable: boolean;
	defaultSuggestion: boolean;
}) {
	const { t } = useTranslation("pages-admin");
	return (
		<>
			{defaultSuggestion && (
				<Tooltip content={t("License_Default_Tooltip")}>
					<CheckBadgeIcon className="icon h-5" />
				</Tooltip>
			)}
			{oerCompatible && (
				<Tooltip content={t("License_Export_Tooltip")}>
					<ShareIcon className="icon h-5" />
				</Tooltip>
			)}
			{!selectable && (
				<Tooltip content={t("License_Not_Selectable_Tooltip")}>
					<NoSymbolIcon className="icon h-5" />
				</Tooltip>
			)}
		</>
	);
}

export function LicenseDetail({ license }: { license: License }) {
	const { t } = useTranslation("pages-admin");
	const [viewLicenseDialog, setViewLicenseDialog] = useState(false);

	function shortenLongText(url: string): string {
		if (url.length > 20) {
			return url.slice(0, 20) + "...";
		}
		return url;
	}

	return (
		<div className="grid grid-cols-2 gap-4">
			<div className="col-span-1">
				<div className="text-sm font-medium">{t("License_Url_Label")}</div>
				<div className="text-sm font-medium">{t("License_Description_Label")}</div>
				<div className="text-sm font-medium">{t("License_Selectable_Label")}</div>
				<div className="text-sm font-medium">{t("License_OER_Compatible_Label")}</div>
			</div>
			<div className="col-span-1">
				{license.url ? (
					<Link className="text-sm font-medium hover:text-c-primary" href={license.url}>
						{shortenLongText(license.url)}
					</Link>
				) : (
					<div className="text-sm font-medium">{t("Undefined_Value")}</div>
				)}
				{license.licenseText ? (
					<div
						className="text-sm font-medium hover:text-c-primary"
						style={{ cursor: "pointer" }}
						onClick={() => setViewLicenseDialog(true)}
					>
						{shortenLongText(license.licenseText)}
					</div>
				) : (
					<div className="text-sm font-medium">{t("Undefined_Value")}</div>
				)}
				<div className="text-sm font-medium">
					{license.selectable ? t("Yes_Value") : t("No_Value")}
				</div>
				<div className="text-sm font-medium">
					{license.oerCompatible ? t("Yes_Value") : t("No_Value")}
				</div>
			</div>
			{viewLicenseDialog && (
				<LicenseViewModal
					description={license.licenseText ?? ""}
					name={license.name}
					logoUrl={license.logoUrl ?? ""}
					onClose={() => setViewLicenseDialog(false)}
				/>
			)}
		</div>
	);
}

export const getServerSideProps = withTranslations(
	Array.from(new Set([...ADMIN_I18N_NAMESPACE, "pages-admin"]))
);
