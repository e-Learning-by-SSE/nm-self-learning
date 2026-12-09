import type { User } from "next-auth";
import { encode, JWT } from "next-auth/jwt";
import { authOptions } from "../auth";
import { PlatformUser } from "./lti-user";

const DEFAULT_MAX_AGE = 30 * 24 * 60 * 60;

/**
 * Creates the same session cookie NextAuth creates after a normal login, using the
 * configured jwt callback, and runs the sign-in events (login log, streaks, ...).
 */
export async function createLtiSessionCookie(
	user: PlatformUser,
	isNewUser: boolean,
	env: Partial<NodeJS.ProcessEnv> = process.env
) {
	const secret = env.NEXTAUTH_SECRET;
	if (!secret) throw new Error("NEXTAUTH_SECRET must be set for LTI launches");

	const maxAge = authOptions.session?.maxAge ?? DEFAULT_MAX_AGE;
	const sessionUser = {
		id: user.id,
		name: user.name,
		email: user.email,
		image: user.image
	} as User;

	let token: JWT = { name: user.name, email: user.email, picture: user.image, sub: user.id };
	if (authOptions.callbacks?.jwt) {
		token = await authOptions.callbacks.jwt({
			token,
			user: sessionUser,
			account: null,
			trigger: "signIn",
			isNewUser
		});
	}

	try {
		await authOptions.events?.signIn?.({ user: sessionUser, account: null, isNewUser });
	} catch (error) {
		console.error("[LTI]: Sign-in events failed", error);
	}

	const secure = (env.NEXTAUTH_URL ?? "").startsWith("https://");
	return {
		name: `${secure ? "__Secure-" : ""}next-auth.session-token`,
		value: await encode({ token, secret, maxAge }),
		maxAge,
		secure
	};
}
