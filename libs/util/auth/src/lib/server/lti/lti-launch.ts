import { randomBytes } from "crypto";
import { JWTPayload, jwtVerify, SignJWT } from "jose";
import { verifyPlatformJwt } from "./lti-jwt";
import { findLtiPlatform, LtiPlatform, normalizeUrl } from "./lti-platforms";
import { identityFromClaims, PlatformIdentity } from "./lti-identity";

const LTI = "https://purl.imsglobal.org/spec/lti/claim";
export const LTI_STATE_COOKIE_PREFIX = "lti-state-";
const STATE_TTL_SECONDS = 600;

/** A launch that cannot be completed; the message is safe to show to the user. */
export class LtiLaunchError extends Error {}

type Params = Record<string, unknown>;
const single = (value: unknown): string | undefined =>
	typeof value === "string" ? value : Array.isArray(value) ? single(value.at(0)) : undefined;

/** SelfLearn's own URL (incl. base path), derived from NEXTAUTH_URL. */
export function toolBaseUrl(env: Partial<NodeJS.ProcessEnv> = process.env): string {
	if (!env.NEXTAUTH_URL) throw new Error("NEXTAUTH_URL must be set for LTI launches");
	return normalizeUrl(env.NEXTAUTH_URL).replace(/\/api\/auth$/, "");
}

export const launchUrl = (toolBase: string) => `${toolBase}/api/lti/launch`;

const stateKey = (secret: string) => new TextEncoder().encode(secret);

type Context = { platforms: LtiPlatform[]; secret: string; toolBase: string };

/** Launches started by the SelfLearn Moodle plugin are answered by the plugin's own auth endpoint. */
export function isPluginLaunch(messageHint: string | undefined): boolean {
	if (!messageHint) return false;
	try {
		const hint: unknown = JSON.parse(messageHint);
		return (
			typeof hint === "object" &&
			hint !== null &&
			(hint as Record<string, unknown>)["source"] === "mod_selflearn"
		);
	} catch {
		return false;
	}
}

/**
 * Step 1 of the LTI 1.3 launch (third-party initiated login): the platform sends the
 * browser here; we answer with state + nonce and send it to the platform's auth URL.
 */
export async function startLtiLogin(params: Params, { platforms, secret, toolBase }: Context) {
	const issuer = single(params["iss"]);
	const loginHint = single(params["login_hint"]);
	const clientId = single(params["client_id"]);
	const messageHint = single(params["lti_message_hint"]);
	const target = single(params["target_link_uri"]);

	const platform = findLtiPlatform(platforms, issuer, clientId);
	if (!platform) throw new LtiLaunchError(`Unknown platform: ${issuer ?? "no issuer sent"}`);
	if (clientId && clientId !== platform.clientId) {
		throw new LtiLaunchError(`Unknown client ID for ${platform.url}`);
	}
	if (!loginHint) throw new LtiLaunchError("The platform sent no login_hint");

	const state = randomBytes(16).toString("hex");
	const nonce = randomBytes(16).toString("hex");
	const stateToken = await new SignJWT({
		nonce,
		iss: platform.url,
		cid: platform.clientId,
		target
	})
		.setProtectedHeader({ alg: "HS256" })
		.setSubject(state)
		.setIssuedAt()
		.setExpirationTime(`${STATE_TTL_SECONDS}s`)
		.sign(stateKey(secret));

	const auth = new URL(isPluginLaunch(messageHint) ? platform.pluginAuthUrl : platform.authUrl);
	const query: Record<string, string | undefined> = {
		scope: "openid",
		response_type: "id_token",
		response_mode: "form_post",
		prompt: "none",
		client_id: platform.clientId,
		redirect_uri: launchUrl(toolBase),
		login_hint: loginHint,
		lti_message_hint: messageHint,
		state,
		nonce
	};
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined) auth.searchParams.set(key, value);
	}

	return {
		redirectUrl: auth.toString(),
		stateCookie: {
			name: `${LTI_STATE_COOKIE_PREFIX}${state}`,
			value: stateToken,
			maxAge: STATE_TTL_SECONDS
		}
	};
}

// Each nonce may be used once; the state cookie expires after 10 minutes anyway.
const usedNonces = new Map<string, number>();
function useNonce(nonce: string) {
	const now = Date.now();
	for (const [key, expiry] of usedNonces) if (expiry < now) usedNonces.delete(key);
	if (usedNonces.has(nonce)) return false;
	usedNonces.set(nonce, now + STATE_TTL_SECONDS * 1000);
	return true;
}

/** Only targets inside SelfLearn; anything else falls back to the start page. */
export function safeTarget(target: unknown, toolBase: string): string {
	const base = new URL(`${toolBase}/`);
	if (typeof target === "string") {
		try {
			const url = new URL(target, base);
			if (url.origin === base.origin && url.pathname.startsWith(base.pathname)) {
				return url.toString();
			}
		} catch {
			// invalid URL
		}
	}
	return base.toString();
}

/**
 * The page a teacher chose with the activity's custom parameters, e.g. "course=my-course"
 * (optionally "lesson=my-lesson"). Relative to SelfLearn's base URL.
 */
export function customTarget(claims: JWTPayload): string | undefined {
	const custom = claims[`${LTI}/custom`];
	if (!custom || typeof custom !== "object") return undefined;
	const { course, lesson } = custom as Record<string, unknown>;
	if (typeof course !== "string" || !course.trim()) return undefined;

	const path = `courses/${encodeURIComponent(course.trim())}`;
	return typeof lesson === "string" && lesson.trim()
		? `${path}/${encodeURIComponent(lesson.trim())}`
		: path;
}

export type LtiLaunch = {
	platform: LtiPlatform;
	claims: JWTPayload;
	identity: PlatformIdentity;
	target: string;
	stateCookieName: string;
};

/**
 * Step 2: the platform posts the signed id_token. Verifies state (bound to this browser
 * by a cookie), signature, issuer, audience, nonce, deployment and message type.
 */
export async function completeLtiLaunch(
	body: Params,
	cookies: Partial<Record<string, string>>,
	{ platforms, secret, toolBase }: Context
): Promise<LtiLaunch> {
	const platformError = single(body["error"]);
	if (platformError) {
		const description = single(body["error_description"]);
		throw new LtiLaunchError(
			`The platform refused the launch: ${platformError}${description ? ` (${description})` : ""}`
		);
	}
	const idToken = single(body["id_token"]);
	const state = single(body["state"]);
	if (!idToken || !state) throw new LtiLaunchError("The launch contains no id_token or state");

	const stateCookieName = `${LTI_STATE_COOKIE_PREFIX}${state}`;
	const stateToken = cookies[stateCookieName];
	if (!stateToken) {
		throw new LtiLaunchError(
			"The launch could not be matched to this browser (state cookie missing). SelfLearn must be reached via HTTPS (or localhost) and cookies must be allowed."
		);
	}

	let stored: JWTPayload;
	try {
		({ payload: stored } = await jwtVerify(stateToken, stateKey(secret), {
			algorithms: ["HS256"],
			subject: state
		}));
	} catch {
		throw new LtiLaunchError("The launch state is invalid or expired, please try again");
	}

	const platform = platforms.find(p => p.url === stored["iss"] && p.clientId === stored["cid"]);
	if (!platform) throw new LtiLaunchError("The platform of this launch is no longer configured");

	let claims: JWTPayload;
	try {
		claims = await verifyPlatformJwt(idToken, platform, { requiredClaims: ["nonce"] });
	} catch (error) {
		console.error(`[LTI]: Rejected launch from ${platform.url}:`, error);
		throw new LtiLaunchError("The launch could not be verified");
	}

	if (claims["nonce"] !== stored["nonce"] || !useNonce(String(claims["nonce"]))) {
		throw new LtiLaunchError("The launch was already used or does not belong to this login");
	}
	if (claims[`${LTI}/version`] !== "1.3.0") {
		throw new LtiLaunchError("Only LTI 1.3 launches are supported");
	}
	const messageType = claims[`${LTI}/message_type`];
	if (messageType !== "LtiResourceLinkRequest") {
		throw new LtiLaunchError(`Unsupported LTI message type: ${String(messageType)}`);
	}
	const deploymentId = claims[`${LTI}/deployment_id`];
	if (platform.deploymentId && deploymentId !== platform.deploymentId) {
		throw new LtiLaunchError(`Unknown deployment ${String(deploymentId)} of ${platform.url}`);
	}

	return {
		platform,
		claims,
		identity: identityFromClaims(claims),
		target: safeTarget(
			customTarget(claims) ?? claims[`${LTI}/target_link_uri`] ?? stored["target"],
			toolBase
		),
		stateCookieName
	};
}
