import { UserRole } from "@self-learning/database";
import {
	createToken,
	findPlatformUser,
	identityFromClaims,
	LtiPlatform,
	parseLtiPlatforms,
	platformOfToken,
	verifyPlatformJwt
} from "@self-learning/util/auth/server";
import type { Session } from "next-auth";

/** REST calls carry a token for a single request; reject anything issued earlier. */
const MAX_TOKEN_AGE = "5m";

/** Whether the token claims to be issued by one of the configured LTI platforms (not verified). */
export function isLtiPlatformToken(
	token: string,
	platforms: LtiPlatform[] = parseLtiPlatforms()
): boolean {
	return platformOfToken(token, platforms) !== undefined;
}

/**
 * Verifies a REST bearer token signed with the LTI key of a configured platform (see
 * LTI_PLATFORMS) and maps it to the platform user's SelfLearn account.
 * @returns the session user, or undefined if the token is not from a configured platform,
 * is invalid, or no matching SelfLearn user exists.
 */
export async function verifyLtiPlatformToken(
	token: string,
	platforms: LtiPlatform[] = parseLtiPlatforms()
): Promise<Session["user"] | undefined> {
	const platform = platformOfToken(token, platforms);
	if (!platform) return undefined;

	try {
		const claims = await verifyPlatformJwt(token, platform, { maxTokenAge: MAX_TOKEN_AGE });
		const user = await findPlatformUser(platform, identityFromClaims(claims));
		if (!user) {
			console.warn(
				`No SelfLearn user found for user ${claims.sub} of LTI platform ${platform.url}`
			);
			return undefined;
		}

		// Never grant ADMIN based on an external platform
		return await createToken(user.name, UserRole.USER);
	} catch (error) {
		console.error(`Rejected LTI platform token from ${platform.url}:`, error);
		return undefined;
	}
}
