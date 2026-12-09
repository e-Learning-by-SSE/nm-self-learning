import { database } from "@self-learning/database/server";
import { createOidcProviders, mailToUsername, onCreateUser } from "../auth";
import { pendingLtiAccountId } from "./lti-account-link";
import { PlatformIdentity, sameEmail } from "./lti-identity";
import { LtiPlatform } from "./lti-platforms";

const warnedProviders = new Set<string>();

/**
 * The SelfLearn username the platform user would get when logging in with the platform's
 * OIDC provider, so both ways lead to the same SelfLearn user. Mirrors the OIDC profile
 * mapping: the first provider uses the username, all further providers the email address.
 */
export function selflearnUsername(
	platform: LtiPlatform,
	identity: PlatformIdentity,
	env: Partial<NodeJS.ProcessEnv> = process.env
): string | undefined {
	const index = createOidcProviders(env).findIndex(p => p.id === platform.providerId);
	if (index < 0 && !warnedProviders.has(platform.providerId)) {
		warnedProviders.add(platform.providerId);
		console.warn(
			`[LTI]: PROVIDER_ID "${platform.providerId}" of ${platform.url} is not configured in OIDC_CLIENTS`
		);
	}
	if (index > 0) return identity.email;
	return identity.username ?? (identity.email ? mailToUsername(identity.email) : undefined);
}

const userSelect = { id: true, name: true, email: true, image: true } as const;
export type PlatformUser = { id: string; name: string; email: string | null; image: string | null };

type Match = { user: PlatformUser } | { refused: string } | null;

const MISMATCH = "Your username and email address do not belong to the same SelfLearn user";

function emailOfProvider(platform: LtiPlatform, email: string) {
	return database.user.findFirst({
		where: {
			email: { equals: email, mode: "insensitive" },
			accounts: { some: { provider: platform.providerId } }
		},
		select: userSelect
	});
}

/** Matches a platform user to a SelfLearn user as configured by the platform's MATCH_BY. */
async function matchPlatformUser(
	platform: LtiPlatform,
	identity: PlatformIdentity
): Promise<Match> {
	const username = selflearnUsername(platform, identity);
	const refuse = (reason: string): Match => {
		console.warn("[LTI]: Refused to match platform user", {
			username,
			platform: platform.url,
			reason
		});
		return { refused: reason };
	};

	switch (platform.matchBy ?? "username") {
		case "email": {
			if (!identity.email) return refuse("The platform sent no email address for this user");
			const byEmail = await emailOfProvider(platform, identity.email);
			return byEmail ? { user: byEmail } : null;
		}
		case "username_and_email": {
			if (!username || !identity.email) {
				return refuse("The platform sent no username or no email address for this user");
			}
			const byName = await database.user.findUnique({
				where: { name: username },
				select: userSelect
			});
			if (byName) {
				return sameEmail(byName.email, identity.email)
					? { user: byName }
					: refuse(MISMATCH);
			}
			const byEmail = await database.user.findFirst({
				where: { email: { equals: identity.email, mode: "insensitive" } },
				select: { id: true }
			});
			return byEmail ? refuse(MISMATCH) : null;
		}
		case "username": {
			if (username) {
				const byName = await database.user.findUnique({
					where: { name: username },
					select: userSelect
				});
				if (byName) return { user: byName };
			}
			if (identity.email) {
				const byEmail = await database.user.findFirst({
					where: {
						email: { equals: identity.email, mode: "insensitive" },
						emailVerified: { not: null },
						accounts: { some: { provider: platform.providerId } }
					},
					select: userSelect
				});
				return byEmail ? { user: byEmail } : null;
			}
			return null;
		}
	}
}

/** Finds the SelfLearn user of a platform user, matched as configured by MATCH_BY (default: username). */
export async function findPlatformUser(
	platform: LtiPlatform,
	identity: PlatformIdentity
): Promise<PlatformUser | null> {
	const match = await matchPlatformUser(platform, identity);
	return match && "user" in match ? match.user : null;
}

export class LtiUserError extends Error {}

/**
 * Like findPlatformUser, but creates the user if it does not exist yet. The new user gets
 * an account of the platform's OIDC provider, which is completed on the first OIDC login.
 */
export async function findOrCreatePlatformUser(
	platform: LtiPlatform,
	identity: PlatformIdentity
): Promise<{ user: PlatformUser; isNewUser: boolean }> {
	const match = await matchPlatformUser(platform, identity);
	if (match && "user" in match) return { user: match.user, isNewUser: false };
	if (match) throw new LtiUserError(match.refused);

	const username = selflearnUsername(platform, identity);
	if (!username) {
		throw new LtiUserError(
			"The platform sent neither a username nor an email address for this user"
		);
	}

	const emailInUse =
		identity.email &&
		(await database.user.findFirst({
			where: { email: { equals: identity.email, mode: "insensitive" } },
			select: { id: true }
		}));
	if (platform.matchBy === "email") {
		if (emailInUse) {
			throw new LtiUserError(
				"Your email address belongs to a SelfLearn user of another login"
			);
		}
		const nameTaken = await database.user.findUnique({
			where: { name: username },
			select: { id: true }
		});
		if (nameTaken) {
			throw new LtiUserError("Your username is already used by another SelfLearn user");
		}
	}

	try {
		const user = await database.user.create({
			data: {
				name: username,
				displayName: identity.displayName ?? username,
				email: emailInUse ? undefined : identity.email,
				accounts: {
					create: {
						provider: platform.providerId,
						providerAccountId: pendingLtiAccountId(platform.url, identity.sub),
						type: "oauth"
					}
				},
				student: { create: { username } }
			},
			select: userSelect
		});
		await onCreateUser({ name: username, id: user.id });
		console.log("[LTI]: Created user from LTI launch", {
			username,
			platform: platform.url
		});
		return { user, isNewUser: true };
	} catch (error) {
		// A parallel launch of the same user may have created it in the meantime
		const retry = await matchPlatformUser(platform, identity);
		if (retry && "user" in retry) return { user: retry.user, isNewUser: false };
		if (retry) throw new LtiUserError(retry.refused);
		throw error;
	}
}
