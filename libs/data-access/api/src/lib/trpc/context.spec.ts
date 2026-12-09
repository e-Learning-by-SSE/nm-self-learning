import { generateKeyPairSync } from "crypto";
import jwt from "jsonwebtoken";
import { createTrpcContext } from "./context";

jest.mock("next-auth", () => ({ getServerSession: jest.fn(async () => null) }));
jest.mock("next-auth/jwt", () => ({ getToken: jest.fn(async () => null) }));
jest.mock("@self-learning/util/auth/server", () => ({
	authOptions: { providers: [] },
	createToken: jest.fn(),
	incomingToLocalRole: jest.fn()
}));
const introspectToken = jest.fn();
jest.mock("./introspect-oidc-token", () => ({
	introspectToken: (token: string) => introspectToken(token)
}));
const isLtiPlatformToken = jest.fn();
const verifyLtiPlatformToken = jest.fn();
jest.mock("./verify-lti-platform-token", () => ({
	isLtiPlatformToken: (token: string) => isLtiPlatformToken(token),
	verifyLtiPlatformToken: (token: string) => verifyLtiPlatformToken(token)
}));

function contextFor(bearer: string) {
	const req = { headers: { authorization: `Bearer ${bearer}` } };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return createTrpcContext({ req, res: {} } as any);
}

describe("createTrpcContext with external bearer tokens", () => {
	const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

	beforeEach(() => {
		introspectToken.mockReset().mockRejectedValue(new Error("not an OIDC token"));
		isLtiPlatformToken.mockReset().mockReturnValue(false);
		verifyLtiPlatformToken.mockReset().mockResolvedValue(undefined);
		jest.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("does not crash on an RS256 token signed by a foreign key (e.g. an IdP or Moodle)", async () => {
		const foreignToken = jwt.sign({ sub: "42" }, privateKey, { algorithm: "RS256" });

		await expect(contextFor(foreignToken)).resolves.toEqual({});
		expect(isLtiPlatformToken).toHaveBeenCalledWith(foreignToken);
		expect(introspectToken).toHaveBeenCalledWith(foreignToken);
	});

	it("does not crash on an opaque (non-JWT) access token", async () => {
		await expect(contextFor("opaque-access-token")).resolves.toEqual({});
	});

	it("uses the user resolved from a valid LTI platform token", async () => {
		const user = { id: "u1", name: "alice" };
		isLtiPlatformToken.mockReturnValue(true);
		verifyLtiPlatformToken.mockResolvedValue(user);
		const token = jwt.sign({ sub: "42" }, privateKey, { algorithm: "RS256" });

		await expect(contextFor(token)).resolves.toEqual({ user });
		expect(introspectToken).not.toHaveBeenCalled();
	});

	it("does not fall back to OIDC introspection for LTI platform tokens", async () => {
		isLtiPlatformToken.mockReturnValue(true);
		const token = jwt.sign({ sub: "42" }, privateKey, { algorithm: "RS256" });

		await expect(contextFor(token)).resolves.toEqual({});
		expect(verifyLtiPlatformToken).toHaveBeenCalledWith(token);
		expect(introspectToken).not.toHaveBeenCalled();
	});
});
