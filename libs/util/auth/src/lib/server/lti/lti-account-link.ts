import { database } from "@self-learning/database/server";
import type { Account } from "next-auth";
import { sameEmail } from "./lti-identity";
import { LtiPlatform, parseLtiPlatforms } from "./lti-platforms";

/**
 * Users created by an LTI launch get an account of their platform's OIDC provider
 * (PROVIDER_ID) with a placeholder ID, because their real OIDC ID is not known yet.
 */
const PENDING_PREFIX = "lti:";

export function pendingLtiAccountId(platformUrl: string, sub: string) {
	return `${PENDING_PREFIX}${platformUrl}#${sub}`;
}

export function pendingLtiPlatformUrl(providerAccountId: string): string | undefined {
	if (!providerAccountId.startsWith(PENDING_PREFIX)) return undefined;
	const end = providerAccountId.indexOf("#", PENDING_PREFIX.length);
	return end < 0 ? undefined : providerAccountId.slice(PENDING_PREFIX.length, end);
}

function configuredPlatforms(): LtiPlatform[] {
	try {
		return parseLtiPlatforms();
	} catch (error) {
		console.error("[LTI]: Invalid LTI_PLATFORMS, linking by username only", error);
		return [];
	}
}

/**
 * Called on an OIDC sign-in: if the user was created by an LTI launch before, the
 * placeholder account is replaced by the real OIDC account, so the person keeps a
 * single SelfLearn user. The user is matched like on the LTI launch (MATCH_BY of the platform).
 * @returns true if a placeholder account was linked
 */
export async function linkPendingLtiAccount({
	username,
	email,
	account,
	platforms = configuredPlatforms()
}: {
	username: string | null | undefined;
	email?: string | null;
	account: Account | null | undefined;
	platforms?: LtiPlatform[];
}): Promise<boolean> {
	if ((!username && !email) || account?.type !== "oauth") return false;

	const current = await database.account.findUnique({
		where: {
			provider_providerAccountId: {
				provider: account.provider,
				providerAccountId: account.providerAccountId
			}
		},
		select: { id: true }
	});
	if (current) return false;

	const candidates = await database.account.findMany({
		where: {
			provider: account.provider,
			providerAccountId: { startsWith: PENDING_PREFIX },
			user: {
				OR: [
					...(username ? [{ name: username }] : []),
					...(email ? [{ email: { equals: email, mode: "insensitive" as const } }] : [])
				]
			}
		},
		select: { id: true, providerAccountId: true, user: { select: { name: true, email: true } } }
	});
	const pending = candidates.find(candidate => {
		const platformUrl = pendingLtiPlatformUrl(candidate.providerAccountId);
		const platform = platforms.find(
			p => p.url === platformUrl && p.providerId === account.provider
		);
		const byName = !!username && candidate.user.name === username;
		const byEmail = sameEmail(candidate.user.email, email);
		switch (platform?.matchBy ?? "username") {
			case "email":
				return byEmail;
			case "username_and_email":
				return byName && byEmail;
			case "username":
				return byName;
		}
	});
	if (!pending) return false;

	await database.account.update({
		where: { id: pending.id },
		data: {
			type: account.type,
			providerAccountId: account.providerAccountId,
			access_token: account.access_token,
			refresh_token: account.refresh_token,
			expires_at: account.expires_at,
			token_type: account.token_type,
			scope: account.scope,
			id_token: account.id_token,
			session_state: account.session_state
		}
	});
	console.log("[LTI]: Linked OIDC account to user created by LTI launch", {
		username,
		provider: account.provider
	});
	return true;
}
