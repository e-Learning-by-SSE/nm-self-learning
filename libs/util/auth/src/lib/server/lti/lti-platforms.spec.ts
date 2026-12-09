/**
 * @jest-environment node
 */
import { findLtiPlatform, parseLtiPlatforms } from "./lti-platforms";

describe("parseLtiPlatforms", () => {
	it("parses entries and derives Moodle's endpoints from the platform URL", () => {
		const raw = JSON.stringify([
			{ PLATFORM_URL: "https://learnweb.example.org/", KEY: " abc ", PROVIDER_ID: "oidc" }
		]);
		expect(parseLtiPlatforms(raw)).toEqual([
			{
				url: "https://learnweb.example.org",
				clientId: "abc",
				providerId: "oidc",
				deploymentId: undefined,
				authUrl: "https://learnweb.example.org/mod/lti/auth.php",
				jwksUrl: "https://learnweb.example.org/mod/lti/certs.php",
				pluginAuthUrl: "https://learnweb.example.org/mod/selflearn/lti_auth.php",
				matchBy: "username"
			}
		]);
	});

	it("uses explicit endpoints and deployment, e.g. for ILIAS", () => {
		const raw = JSON.stringify([
			{
				PLATFORM_URL: "https://ilias.example.org",
				KEY: "k",
				PROVIDER_ID: "oidc-marburg",
				DEPLOYMENT_ID: "7",
				AUTH_URL: "https://ilias.example.org/lti/auth",
				JWKS_URL: "https://ilias.example.org/lti/keys",
				PLUGIN_AUTH_URL: "https://ilias.example.org/plugin/auth",
				MATCH_BY: "username_and_email"
			}
		]);
		expect(parseLtiPlatforms(raw)).toEqual([
			{
				url: "https://ilias.example.org",
				clientId: "k",
				providerId: "oidc-marburg",
				deploymentId: "7",
				authUrl: "https://ilias.example.org/lti/auth",
				jwksUrl: "https://ilias.example.org/lti/keys",
				pluginAuthUrl: "https://ilias.example.org/plugin/auth",
				matchBy: "username_and_email"
			}
		]);
	});

	it("returns an empty list when not configured", () => {
		expect(parseLtiPlatforms("")).toEqual([]);
		expect(parseLtiPlatforms(" ")).toEqual([]);
	});

	it.each([
		["not json", /valid JSON/],
		["{}", /JSON array/],
		['[{"KEY":"k","PROVIDER_ID":"oidc"}]', /PLATFORM_URL/],
		['[{"PLATFORM_URL":"https://x","PROVIDER_ID":"oidc"}]', /KEY/],
		['[{"PLATFORM_URL":"https://x","KEY":"k"}]', /PROVIDER_ID/],
		['[{"PLATFORM_URL":"https://x","KEY":"k","PROVIDER_ID":"oidc","AUTH_URL":""}]', /AUTH_URL/],
		[
			'[{"PLATFORM_URL":"https://x","KEY":"k","PROVIDER_ID":"oidc","MATCH_BY":"name"}]',
			/MATCH_BY must be one of username, username_and_email, email/
		],
		[
			'[{"PLATFORM_URL":"https://x","KEY":"k","PROVIDER_ID":"a"},{"PLATFORM_URL":"https://x/","KEY":"k","PROVIDER_ID":"b"}]',
			/twice/
		]
	])("rejects invalid configuration %s", (raw, message) => {
		expect(() => parseLtiPlatforms(raw)).toThrow(message);
	});
});

describe("findLtiPlatform", () => {
	const platforms = parseLtiPlatforms(
		JSON.stringify([
			{ PLATFORM_URL: "https://a.example.org", KEY: "one", PROVIDER_ID: "oidc" },
			{ PLATFORM_URL: "https://a.example.org", KEY: "two", PROVIDER_ID: "oidc" },
			{ PLATFORM_URL: "https://b.example.org", KEY: "three", PROVIDER_ID: "oidc-b" }
		])
	);

	it("finds a platform by issuer, ignoring a trailing slash", () => {
		expect(findLtiPlatform(platforms, "https://b.example.org/")?.clientId).toBe("three");
	});

	it("uses the client ID when an issuer is registered more than once", () => {
		expect(findLtiPlatform(platforms, "https://a.example.org", "two")?.clientId).toBe("two");
		expect(findLtiPlatform(platforms, "https://a.example.org", ["x", "one"])?.clientId).toBe(
			"one"
		);
	});

	it("returns undefined for unknown or missing issuers", () => {
		expect(findLtiPlatform(platforms, "https://c.example.org")).toBeUndefined();
		expect(findLtiPlatform(platforms, undefined)).toBeUndefined();
	});
});
