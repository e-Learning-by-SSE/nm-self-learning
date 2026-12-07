import type { GetServerSideProps } from "next";
import { createInstance } from "i18next";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import { Trans, getPrivacyNoticeTarget } from "@self-learning/ui/common";
import type { ReactNode } from "react";

export const getServerSideProps: GetServerSideProps = async ({ locale }) => {
	const language = locale ?? "de";
	const translations = await serverSideTranslations(language, ["common"]);
	if (!translations._nextI18Next) throw new Error("Privacy notice translations are unavailable");
	const { initialI18nStore, userConfig } = translations._nextI18Next;
	const i18n = createInstance();
	await i18n.init({
		resources: initialI18nStore,
		lng: language,
		fallbackLng: userConfig?.fallbackLng ?? userConfig?.i18n.defaultLocale ?? "de",
		defaultNS: "common",
		ns: ["common"]
	});
	const target = getPrivacyNoticeTarget(
		i18n.t("PRIVACY_NOTICE_URL", { defaultValue: "" }),
		i18n.t("PRIVACY_NOTICE_CONTENT", { defaultValue: "" })
	);
	if (!target || target.external) return { notFound: true };
	return { props: { ...translations, systemMessage: process.env.SITE_SYSTEM_MSG ?? "" } };
};

function TranslationLink({ href, children }: { href?: string; children?: ReactNode }) {
	const safeHref =
		typeof href === "string" && /^(https?:|mailto:|\/)/.test(href) ? href : undefined;
	return safeHref ? (
		<a href={safeHref} className="text-c-primary underline hover:text-c-primary-strong">
			{children}
		</a>
	) : (
		<>{children}</>
	);
}

export default function PrivacyNotice() {
	return (
		<article className="mx-auto w-full max-w-(--breakpoint-2xl) px-6 py-10 text-c-text">
			<Trans
				namespace="common"
				i18nKey="PRIVACY_NOTICE_CONTENT"
				normalizeLinkTags
				components={{
					h1: <h1 className="mb-6 text-3xl font-semibold" />,
					h2: <h2 className="mt-8 mb-4 text-2xl font-semibold" />,
					h3: <h3 className="mt-6 mb-3 text-l font-semibold" />,
					p: <p className="my-4" />,
					ol: <ol className="list-decimal list-inside space-y-2 ml-6" />,
					translationLink: <TranslationLink />
				}}
			/>
		</article>
	);
}
