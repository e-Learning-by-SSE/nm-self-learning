import { generateKeyPairSync, KeyObject } from "crypto";
import { createServer, Server } from "http";
import jwt from "jsonwebtoken";
import { AddressInfo } from "net";
import { LtiPlatform } from "./lti-platforms";

const LTI = "https://purl.imsglobal.org/spec/lti/claim";

/** A fake LTI 1.3 platform (like Moodle) for tests: its own key pair and keyset URL. */
export async function startTestPlatform() {
	const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
	const jwk = (keys.publicKey as KeyObject).export({ format: "jwk" });
	const server: Server = createServer((_req, res) => {
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify({ keys: [{ ...jwk, kid: "kid1", alg: "RS256", use: "sig" }] }));
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

	const platform: LtiPlatform = {
		url: "https://learnweb.example.org",
		clientId: "selflearn-client",
		providerId: "oidc",
		deploymentId: "1",
		authUrl: "https://learnweb.example.org/mod/lti/auth.php",
		jwksUrl: `${base}/mod/lti/certs.php`,
		pluginAuthUrl: "https://learnweb.example.org/mod/selflearn/lti_auth.php"
	};

	/** An id_token as Moodle's auth.php would post it to the launch URL. */
	const launchToken = (
		nonce: string,
		claims: Record<string, unknown> = {},
		key = keys.privateKey
	) =>
		jwt.sign(
			{
				nonce,
				email: "mcgonagall@example.org",
				given_name: "Minerva",
				family_name: "McGonagall",
				[`${LTI}/version`]: "1.3.0",
				[`${LTI}/message_type`]: "LtiResourceLinkRequest",
				[`${LTI}/deployment_id`]: "1",
				[`${LTI}/target_link_uri`]: "http://localhost:4200/courses/advanced-magical-theory",
				[`${LTI}/ext`]: { user_username: "mcgonagall", lms: "moodle-2" },
				...claims
			},
			key,
			{
				algorithm: "RS256",
				keyid: "kid1",
				issuer: platform.url,
				audience: platform.clientId,
				subject: "57",
				expiresIn: 60
			}
		);

	return {
		platform,
		launchToken,
		otherKey: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey,
		close: () => new Promise<void>(resolve => server.close(() => resolve()))
	};
}
