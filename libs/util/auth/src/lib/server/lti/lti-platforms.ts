/**
 * LMS platforms (Moodle, ILIAS, ...) that may sign users into SelfLearn via LTI 1.3
 * and call the REST API with tokens signed by their LTI key.
 *
 * Configured via LTI_PLATFORMS, e.g.
 * [{"PLATFORM_URL":"https://learnweb.uni-hildesheim.de","KEY":"<client id>","PROVIDER_ID":"oidc"}]
 *
 * - PLATFORM_URL: the platform's issuer (Moodle: Platform ID, i.e. $CFG->wwwroot)
 * - KEY: the client ID the platform generated when SelfLearn was registered as LTI 1.3 tool
 * - PROVIDER_ID: the OIDC login (see OIDC_CLIENTS) the platform's users belong to
 * - DEPLOYMENT_ID (optional): only accept launches of this deployment
 * - AUTH_URL (optional): authentication request URL, defaults to <PLATFORM_URL>/mod/lti/auth.php (Moodle)
 * - JWKS_URL (optional): public keyset URL, defaults to <PLATFORM_URL>/mod/lti/certs.php (Moodle)
 * - PLUGIN_AUTH_URL (optional): authentication request URL for launches of the SelfLearn Moodle plugin,
 *   defaults to <PLATFORM_URL>/mod/selflearn/lti_auth.php
 * - MATCH_BY (optional): how platform users are matched to SelfLearn users, see LtiMatchBy
 */
/**
 * - username (default): by username, else by the email of a user of the same OIDC provider
 * - username_and_email: username and email must belong to the same user, otherwise the launch is refused
 * - email: by the email of a user of the same OIDC provider
 */
export const LTI_MATCH_BY = ["username", "username_and_email", "email"] as const;
export type LtiMatchBy = (typeof LTI_MATCH_BY)[number];

export type LtiPlatform = {
	url: string;
	clientId: string;
	providerId: string;
	deploymentId?: string;
	authUrl: string;
	jwksUrl: string;
	pluginAuthUrl: string;
	matchBy?: LtiMatchBy;
};

export const normalizeUrl = (url: string) => url.trim().replace(/\/+$/, "");

export function parseLtiPlatforms(raw = process.env.LTI_PLATFORMS): LtiPlatform[] {
	if (!raw?.trim()) return [];

	let entries: unknown;
	try {
		entries = JSON.parse(raw);
	} catch {
		throw new Error("LTI_PLATFORMS must be a valid JSON array");
	}
	if (!Array.isArray(entries)) throw new Error("LTI_PLATFORMS must be a JSON array");

	const platforms = entries.map((entry, index) => {
		const label = `LTI_PLATFORMS[${index}]`;
		if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
			throw new Error(`${label} must be an object`);
		}
		const config = entry as Record<string, unknown>;
		const required = (key: string) => {
			const value = config[key];
			if (typeof value !== "string" || !value.trim()) {
				throw new Error(`${label}.${key} must be a non-empty string`);
			}
			return value.trim();
		};
		const optional = (key: string) => {
			const value = config[key];
			if (value === undefined) return undefined;
			if (typeof value !== "string" || !value.trim()) {
				throw new Error(`${label}.${key} must be a non-empty string when provided`);
			}
			return value.trim();
		};

		const matchBy = optional("MATCH_BY") ?? "username";
		if (!(LTI_MATCH_BY as readonly string[]).includes(matchBy)) {
			throw new Error(`${label}.MATCH_BY must be one of ${LTI_MATCH_BY.join(", ")}`);
		}

		const url = normalizeUrl(required("PLATFORM_URL"));
		return {
			url,
			clientId: required("KEY"),
			providerId: required("PROVIDER_ID"),
			deploymentId: optional("DEPLOYMENT_ID"),
			authUrl: optional("AUTH_URL") ?? `${url}/mod/lti/auth.php`,
			jwksUrl: optional("JWKS_URL") ?? `${url}/mod/lti/certs.php`,
			pluginAuthUrl: optional("PLUGIN_AUTH_URL") ?? `${url}/mod/selflearn/lti_auth.php`,
			matchBy: matchBy as LtiMatchBy
		};
	});

	const seen = new Set<string>();
	for (const platform of platforms) {
		const key = `${platform.url} ${platform.clientId}`;
		if (seen.has(key)) {
			throw new Error(`LTI_PLATFORMS contains ${platform.url} with the same KEY twice`);
		}
		seen.add(key);
	}
	return platforms;
}

/** Finds the platform of an issuer; with several registrations per issuer, the client ID decides. */
export function findLtiPlatform(
	platforms: LtiPlatform[],
	issuer: unknown,
	clientIds?: unknown
): LtiPlatform | undefined {
	if (typeof issuer !== "string") return undefined;
	const candidates = platforms.filter(p => p.url === normalizeUrl(issuer));
	if (candidates.length <= 1 || clientIds === undefined) return candidates.at(0);

	const ids = Array.isArray(clientIds) ? clientIds : [clientIds];
	return candidates.find(p => ids.includes(p.clientId));
}
