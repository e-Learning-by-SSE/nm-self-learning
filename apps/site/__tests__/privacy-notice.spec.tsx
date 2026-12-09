import { render, screen, cleanup } from "@testing-library/react";
import { createInstance, type Resource } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { Footer } from "@self-learning/ui/layouts";
import PrivacyNotice, { getServerSideProps } from "../pages/privacy-notice";
import { serverSideTranslations } from "next-i18next/serverSideTranslations";
import type { GetServerSidePropsContext } from "next";

jest.unmock("react-i18next");
jest.mock("next/router", () => ({
	useRouter: () => ({ pathname: "/", asPath: "/", push: jest.fn() })
}));
jest.mock("next-i18next/serverSideTranslations", () => ({ serverSideTranslations: jest.fn() }));

const resources = {
	de: {
		common: {
			PRIVACY_NOTICE_URL: "https://example.com/de",
			PRIVACY_NOTICE_Label: "Datenschutz"
		}
	},
	en: {
		common: {
			PRIVACY_NOTICE_URL: "",
			PRIVACY_NOTICE_Label: "Privacy",
			PRIVACY_NOTICE_CONTENT:
				'<h1>Privacy</h1><p><strong>Important</strong> <link href="https://example.com">Website</link> <link href="mailto:privacy@example.com">Email us</link></p><h2>Details</h2><h3>More details</h3><ul><li>First</li></ul><ol><li>Second</li></ol>'
		}
	}
};

async function translations(locale: string, store: Resource = resources) {
	const i18n = createInstance();
	await i18n.use(initReactI18next).init({
		resources: store,
		lng: locale,
		fallbackLng: "de",
		ns: ["common"],
		defaultNS: "common",
		interpolation: { escapeValue: false }
	});
	return i18n;
}

function mockServer(store: Resource = resources) {
	jest.mocked(serverSideTranslations).mockResolvedValue({
		_nextI18Next: {
			initialI18nStore: store,
			initialLocale: "en",
			ns: ["common"],
			userConfig: { i18n: { defaultLocale: "de", locales: ["de", "en"] } }
		}
	} as Awaited<ReturnType<typeof serverSideTranslations>>);
}

async function request(locale: string) {
	return getServerSideProps({ locale } as GetServerSidePropsContext);
}

afterEach(() => {
	cleanup();
	jest.clearAllMocks();
});

it("uses the existing external URL and opens it in a new tab", async () => {
	const i18n = await translations("de");
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
		</I18nextProvider>
	);
	const link = screen.getByRole("link", { name: "Datenschutz" });
	expect(link.getAttribute("href")).toBe("https://example.com/de");
	expect(link.getAttribute("target")).toBe("_blank");
	mockServer();
	expect(await request("de")).toEqual({ notFound: true });
});

it("renders local content including links and lists for the selected locale", async () => {
	const i18n = await translations("en");
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
			<PrivacyNotice />
		</I18nextProvider>
	);
	const footerLink = screen.getByRole("link", { name: "Privacy" });
	expect(footerLink.getAttribute("href")).toBe("/privacy-notice");
	expect(footerLink.getAttribute("target")).not.toBe("_blank");
	expect(screen.getByRole("heading", { level: 1, name: "Privacy" })).toBeTruthy();
	expect(screen.getByRole("heading", { level: 2, name: "Details" })).toBeTruthy();
	expect(screen.getByRole("heading", { level: 3, name: "More details" })).toBeTruthy();
	expect(screen.getByText("Important").tagName).toBe("STRONG");
	expect(screen.getByRole("link", { name: "Website" }).getAttribute("href")).toBe(
		"https://example.com"
	);
	expect(screen.getByRole("link", { name: "Email us" }).getAttribute("href")).toBe(
		"mailto:privacy@example.com"
	);
	expect(screen.getByText("First").parentElement?.tagName).toBe("UL");
	expect(screen.getByText("Second").parentElement?.tagName).toBe("OL");
	mockServer();
	expect(await request("en")).toHaveProperty("props");
});

it("hides the notice and returns 404 when neither option is configured", async () => {
	const store = {
		de: { common: { PRIVACY_NOTICE_URL: "", PRIVACY_NOTICE_Label: "Datenschutz" } },
		en: {
			common: {
				PRIVACY_NOTICE_URL: "",
				PRIVACY_NOTICE_Label: "Privacy",
				PRIVACY_NOTICE_CONTENT: ""
			}
		}
	};
	const i18n = await translations("en", store);
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
		</I18nextProvider>
	);
	expect(screen.queryByRole("link", { name: "Privacy" })).toBeNull();
	mockServer(store);
	expect(await request("en")).toEqual({ notFound: true });
});

it("also hides the notice when both keys are absent in all locales", async () => {
	const store = {
		de: { common: { PRIVACY_NOTICE_Label: "Datenschutz" } },
		en: { common: { PRIVACY_NOTICE_Label: "Privacy" } }
	};
	const i18n = await translations("en", store);
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
		</I18nextProvider>
	);
	expect(screen.queryByRole("link", { name: "Privacy" })).toBeNull();
	mockServer(store);
	expect(await request("en")).toEqual({ notFound: true });
});

it("gives the external URL precedence when both options are present", async () => {
	const store = {
		...resources,
		en: { common: { ...resources.en.common, PRIVACY_NOTICE_URL: "https://example.com/en" } }
	};
	const i18n = await translations("en", store);
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
		</I18nextProvider>
	);
	expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe(
		"https://example.com/en"
	);
	mockServer(store);
	expect(await request("en")).toEqual({ notFound: true });
});

it("uses the fallback URL when the current locale omits it", async () => {
	const store = {
		...resources,
		en: {
			common: {
				PRIVACY_NOTICE_Label: "Privacy",
				PRIVACY_NOTICE_CONTENT: resources.en.common.PRIVACY_NOTICE_CONTENT
			}
		}
	};
	const i18n = await translations("en", store);
	render(
		<I18nextProvider i18n={i18n}>
			<Footer />
		</I18nextProvider>
	);
	expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe(
		"https://example.com/de"
	);
	mockServer(store);
	expect(await request("en")).toEqual({ notFound: true });
});
