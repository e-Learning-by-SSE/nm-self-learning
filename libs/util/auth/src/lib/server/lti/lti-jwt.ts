import { createRemoteJWKSet, decodeJwt, JWTPayload, jwtVerify } from "jose";
import { findLtiPlatform, LtiPlatform } from "./lti-platforms";

const CLOCK_TOLERANCE_SECONDS = 30;

const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function keySetFor(jwksUrl: string) {
	let keySet = keySets.get(jwksUrl);
	if (!keySet) {
		keySet = createRemoteJWKSet(new URL(jwksUrl));
		keySets.set(jwksUrl, keySet);
	}
	return keySet;
}

/** Reads issuer and audience without verifying the token. Undefined for non-JWTs. */
export function peekJwt(token: string): Pick<JWTPayload, "iss" | "aud"> | undefined {
	try {
		const { iss, aud } = decodeJwt(token);
		return { iss, aud };
	} catch {
		return undefined;
	}
}

/** The configured platform a token claims to come from (not verified). */
export function platformOfToken(token: string, platforms: LtiPlatform[]) {
	const claims = peekJwt(token);
	return claims ? findLtiPlatform(platforms, claims.iss, claims.aud) : undefined;
}

/**
 * Verifies a JWT signed with the platform's LTI key: signature (RS256), issuer,
 * audience (client ID), expiry and the given extra checks.
 */
export async function verifyPlatformJwt(
	token: string,
	platform: LtiPlatform,
	options: { maxTokenAge?: string; requiredClaims?: string[] } = {}
): Promise<JWTPayload> {
	const { payload } = await jwtVerify(token, keySetFor(platform.jwksUrl), {
		issuer: [platform.url, `${platform.url}/`],
		audience: platform.clientId,
		algorithms: ["RS256"],
		requiredClaims: ["exp", "iat", "sub", ...(options.requiredClaims ?? [])],
		maxTokenAge: options.maxTokenAge,
		clockTolerance: CLOCK_TOLERANCE_SECONDS
	});
	return payload;
}
