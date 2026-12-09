import type { JWTPayload } from "jose";

const EXT_CLAIM = "https://purl.imsglobal.org/spec/lti/claim/ext";

/** What a platform tells us about its user. */
export type PlatformIdentity = {
	sub: string;
	username?: string;
	email?: string;
	displayName?: string;
};

/** Emails are compared case-insensitively; a missing email never matches. */
export const sameEmail = (a: string | null | undefined, b: string | null | undefined) =>
	!!a && !!b && a.toLowerCase() === b.toLowerCase();

const text = (value: unknown) =>
	typeof value === "string" && value.trim() ? value.trim() : undefined;

export function identityFromClaims(claims: JWTPayload): PlatformIdentity {
	const ext = (claims[EXT_CLAIM] ?? {}) as Record<string, unknown>;
	const fullName = [text(claims["given_name"]), text(claims["family_name"])]
		.filter(Boolean)
		.join(" ");
	return {
		sub: String(claims.sub),
		username: text(claims["preferred_username"]) ?? text(ext["user_username"]),
		email: text(claims["email"]),
		displayName: text(claims["name"]) ?? (fullName || undefined)
	};
}
