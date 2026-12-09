import type { NextApiRequest, NextApiResponse } from "next";
import { completeLtiLaunch, LtiLaunchError, startLtiLogin, toolBaseUrl } from "./lti-launch";
import { parseLtiPlatforms } from "./lti-platforms";
import { createLtiSessionCookie } from "./lti-session";
import { findOrCreatePlatformUser, LtiUserError } from "./lti-user";

type Cookie = { name: string; value: string; maxAge: number };

function serialize(
	{ name, value, maxAge }: Cookie,
	options: { sameSite: "Lax" | "None"; secure: boolean }
) {
	return [
		`${name}=${value}`,
		"Path=/",
		`Max-Age=${maxAge}`,
		"HttpOnly",
		`SameSite=${options.sameSite}`,
		options.secure ? "Secure" : undefined
	]
		.filter(Boolean)
		.join("; ");
}

function context() {
	const secret = process.env.NEXTAUTH_SECRET;
	if (!secret) throw new Error("NEXTAUTH_SECRET must be set for LTI launches");
	return { platforms: parseLtiPlatforms(), secret, toolBase: toolBaseUrl() };
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

function sendError(res: NextApiResponse, error: unknown) {
	const known = error instanceof LtiLaunchError || error instanceof LtiUserError;
	if (!known) console.error("[LTI]: Launch failed", error);
	const reason = known ? (error as Error).message : "Internal error";
	res.status(known ? 400 : 500)
		.setHeader("Content-Type", "text/html; charset=utf-8")
		.send(
			`<!doctype html><html><head><meta charset="utf-8"><title>SelfLearn</title></head><body style="font-family:sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem"><h1>Login via learning platform failed</h1><p>SelfLearn could not sign you in from your learning platform. Please open SelfLearn directly and log in there.</p><p style="color:#666">Reason: ${escapeHtml(reason)}</p></body></html>`
		);
}

/** GET/POST /api/lti/login: OIDC login initiation by the platform. */
export async function handleLtiLogin(req: NextApiRequest, res: NextApiResponse) {
	if (req.method !== "GET" && req.method !== "POST") {
		res.setHeader("Allow", "GET, POST");
		res.status(405).end();
		return;
	}
	try {
		const params = (req.method === "POST" ? req.body : req.query) ?? {};
		const { redirectUrl, stateCookie } = await startLtiLogin(params, context());
		// SameSite=None: the platform posts the launch back from another site
		res.setHeader("Set-Cookie", serialize(stateCookie, { sameSite: "None", secure: true }));
		res.redirect(302, redirectUrl);
	} catch (error) {
		sendError(res, error);
	}
}

/** POST /api/lti/launch: receives the signed launch, signs the user in, opens the target. */
export async function handleLtiLaunch(req: NextApiRequest, res: NextApiResponse) {
	if (req.method !== "POST") {
		res.setHeader("Allow", "POST");
		res.status(405).end();
		return;
	}
	try {
		const launch = await completeLtiLaunch(req.body ?? {}, req.cookies, context());
		const { user, isNewUser } = await findOrCreatePlatformUser(
			launch.platform,
			launch.identity
		);
		const session = await createLtiSessionCookie(user, isNewUser);

		res.setHeader("Set-Cookie", [
			serialize(session, { sameSite: "Lax", secure: session.secure }),
			serialize(
				{ name: launch.stateCookieName, value: "", maxAge: 0 },
				{ sameSite: "None", secure: true }
			)
		]);
		console.log("[LTI]: Signed in via LTI launch", {
			username: user.name,
			platform: launch.platform.url
		});
		res.redirect(303, launch.target);
	} catch (error) {
		sendError(res, error);
	}
}
