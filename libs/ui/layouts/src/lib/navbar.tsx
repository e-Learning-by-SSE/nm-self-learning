"use client";
import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react";
import {
	AcademicCapIcon,
	AdjustmentsHorizontalIcon,
	ArrowRightStartOnRectangleIcon,
	Bars4Icon,
	PencilSquareIcon,
	UserGroupIcon,
	UserIcon,
	WrenchIcon,
	XMarkIcon
} from "@heroicons/react/24/outline";
import { ChevronDownIcon, StarIcon } from "@heroicons/react/24/solid";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/router";
import { ParsedUrlQuery } from "querystring";
import { useCallback, useEffect, useState } from "react";
import { SearchBar } from "./search-bar";
import { useLoginRedirect } from "@self-learning/util/auth";
import { DropdownMenu } from "@self-learning/ui/common";
import { useTranslation } from "next-i18next";

export function Navbar() {
	const session = useSession();
	const { t } = useTranslation("common");
	const { loginRedirect, logoutRedirect } = useLoginRedirect();

	const user = session.data?.user;

	return (
		<Disclosure
			as="nav"
			id="site-navigation"
			className="sticky top-0 z-30 w-full border-b border-b-c-border bg-white"
		>
			{({ open }) => (
				<>
					<div className="mx-auto px-2 lg:px-6 xl:px-8">
						<div className="relative flex h-16 items-center">
							<div className="absolute inset-y-0 left-0 flex items-center lg:hidden">
								{/* Mobile dropdown-menu button*/}
								<DisclosureButton className="inline-flex items-center justify-center rounded-md p-2 py-2 text-c-text-muted hover:bg-c-neutral hover:text-c-text focus:outline-none focus:ring-2 focus:ring-inset focus:ring-white">
									<span className="sr-only">{t("Open_Menu")}</span>
									{open ? (
										<XMarkIcon className="block h-6 w-6" aria-hidden="true" />
									) : (
										<Bars4Icon className="block h-6 w-6" aria-hidden="true" />
									)}
								</DisclosureButton>
							</div>
							<div className="flex flex-1 items-center lg:items-stretch justify-start">
								<div className="flex shrink-0 items-center">
									<Link
										href="/"
										className="flex shrink-0 items-center gap-4"
										aria-label={t("Home_Link", { platform: t("Platform_Name") })}
									>
										<div className="rounded-full bg-c-primary p-1">
											<AcademicCapIcon className="h-8 w-8 text-white" />
										</div>
										<div className="hidden w-0 flex-col lg:flex lg:w-fit">
											<span className="whitespace-nowrap text-sm text-c-text-muted">
												{t("Operator_Name")}
											</span>
											<span className="whitespace-nowrap font-bold text-c-primary">
												{t("Platform_Name")}
											</span>
										</div>
									</Link>
								</div>
								<div className="flex h-full flex-row items-center gap-2 px-1 text-sm font-medium">
									{user && <NavbarNavigationLink />}
								</div>
							</div>
							<SearchBar />
							<div className="ml-auto flex items-center pr-2 lg:ml-6 lg:pr-0">
								{/* Profile dropdown */}
								{!user ? (
									<button
										className="text-w rounded-lg bg-c-primary px-8 py-2 font-semibold text-white"
										onClick={() => loginRedirect()}
									>
										{t("Login")}
									</button>
								) : (
									<div className="flex items-center gap-1 xl:gap-4">
										{user.role === "ADMIN" && (
											<span title={t("Admin")}>
												<StarIcon className="h-5 text-c-primary" />
											</span>
										)}
										<Link href="/dashboard">
											<span className="hidden lg:inline w-0 text-sm lg:w-fit">
												{user.displayName}
											</span>
										</Link>
										<NavbarDropdownMenu
											avatarUrl={user.avatarUrl}
											isAuthor={user.isAuthor}
											isAdmin={user.role === "ADMIN"}
											isMember={user.memberships.length > 0}
											signOut={() => logoutRedirect("/")}
										/>
									</div>
								)}
							</div>
						</div>
					</div>

					<DisclosurePanel className="lg:hidden">
						<div className="space-y-1 px-2 pb-3 pt-2">
							<DisclosureButton
								as="a"
								href="/subjects"
								className="block rounded-md px-3 py-2 text-base font-medium hover:text-c-text-muted"
							>
								{t("Topic_other")}
							</DisclosureButton>
						</div>
					</DisclosurePanel>
				</>
			)}
		</Disclosure>
	);
}

function NavbarNavigationLink() {
	const { t } = useTranslation("common");
	const [navigation, setNavigation] = useState([{ name: t("Topic_other"), href: "/subjects" }]);
	const router = useRouter();

	const setNavigationLink = useCallback(
		(query: ParsedUrlQuery) => {
			let newNavigation: { name: string; href: string }[] = [];
			newNavigation.push({ name: t("Topic_other"), href: "/subjects" });

			if (query["subjectSlug"]) {
				newNavigation.push({
					name: `${query["subjectSlug"]}`,
					href: `/subjects/${query["subjectSlug"]}`
				});
				if (query["specializationSlug"]) {
					newNavigation.push({
						name: `${query["specializationSlug"]}`,
						href: `/subjects/${query["subjectSlug"]}/${query["specializationSlug"]}`
					});
				}
				localStorage.setItem("navigation", JSON.stringify(newNavigation));
			} else if (typeof query["subjectId"] === "string") {
				newNavigation.push({
					name: query["subjectId"],
					href: `/teaching/subjects/${query["subjectId"]}`
				});
				if (typeof query["specializationId"] === "string") {
					newNavigation.push({
						name: query["specializationId"],
						href: `/teaching/subjects/${query["subjectId"]}/${query["specializationId"]}`
					});
				}
			} else if (query["courseSlug"]) {
				newNavigation = JSON.parse(localStorage.getItem("navigation") ?? "[]");
				if (newNavigation.length < 1) {
					newNavigation.push({ name: t("Topic_other"), href: "/subjects" });
					return;
				}
				newNavigation.push({
					name: `${query["courseSlug"]}`,
					href: `/courses/${query["courseSlug"]}`
				});
			}
			setNavigation(newNavigation);
		},
		[setNavigation, t]
	);

	useEffect(() => {
		const query = router.query;
		setNavigationLink(query);
	}, [router.query, setNavigationLink]);

	return (
		<div className="flex h-full items-center flex-row px-1 text-sm font-medium space-x-2">
			{navigation.map((item, index) => (
				<div key={item.name + index} className="flex items-center">
					<Link
						className={`hover:text-c-text-muted ${index === navigation.length - 1 ? "text-c-text font-semibold" : ""}`}
						key={item.name + index}
						href={item.href}
					>
						{item.name}
					</Link>
					{index < navigation.length - 1 && (
						<span className="mx-2 text-c-text-muted">/</span>
					)}
				</div>
			))}
		</div>
	);
}

export function NavbarDropdownMenu({
	signOut,
	isAuthor,
	isAdmin,
	isMember,
	avatarUrl
}: {
	avatarUrl?: string | null;
	isAuthor: boolean;
	isAdmin: boolean;
	isMember: boolean;
	signOut: () => void;
}) {
	const { t } = useTranslation("common");

	return (
		<DropdownMenu
			title={t("User Menu")}
			buttonAs="button"
			button={
				<div className="flex items-center gap-2 py-2">
					<span className="sr-only">{t("Open User Menu")}</span>
					{avatarUrl ? (
						<img
							className="h-[42px] w-[42px] rounded-full object-cover object-top"
							alt="Avatar"
							src={avatarUrl}
							width={42}
							height={42}
						/>
					) : (
						<div className="h-[42px] w-[42px] rounded-full bg-c-surface-3"></div>
					)}
					<ChevronDownIcon className="h-6 w-6 text-c-text-muted" />
				</div>
			}
			z_index={30}
		>
			<Link
				href="/dashboard"
				className={`flex w-full items-center gap-2 rounded-md px-3 py-3`}
			>
				<UserIcon className="h-5" />
				<span>{t("Profile")}</span>
			</Link>

			<Link
				href="/user-settings"
				className={` flex w-full items-center gap-2 rounded-md px-3 py-3`}
			>
				<AdjustmentsHorizontalIcon className="h-5" />
				<span>{t("Settings")}</span>
			</Link>

			{(isMember || isAdmin || isAuthor) && (
				<Link
					href="/groups"
					className={` flex w-full items-center gap-2 rounded-md px-3 py-3`}
				>
					<UserGroupIcon className="h-5" />
					<span>{t("Groups")}</span>
				</Link>
			)}

			<Link
				href="/learning-analytics"
				className={`flex w-full items-center gap-2 rounded-md px-3 py-3`}
			>
				<AcademicCapIcon className="h-5" />
				<span>{t("LearningAnalytics")}</span>
			</Link>

			{isAuthor && (
				<Link
					href="/dashboard/author"
					className={`flex w-full items-center gap-2 rounded-md px-3 py-3`}
				>
					<PencilSquareIcon className="h-5" />
					<span>{t("Author Dashboard")}</span>
				</Link>
			)}

			{isAdmin && (
				<Link
					href="/admin"
					className={`flex w-full items-center gap-2 rounded-md px-3 py-3`}
				>
					<WrenchIcon className="h-5" />
					<span>{t("Admin Dashboard")}</span>
				</Link>
			)}

			<button
				onClick={signOut}
				className={`flex w-full items-center gap-2 rounded-md px-3 py-3`}
			>
				<ArrowRightStartOnRectangleIcon className="h-5" />
				<span>{t("Logout")}</span>
			</button>
		</DropdownMenu>
	);
}
