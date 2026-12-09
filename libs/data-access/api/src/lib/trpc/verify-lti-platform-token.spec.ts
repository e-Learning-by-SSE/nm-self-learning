import { isLtiPlatformToken, verifyLtiPlatformToken } from "./verify-lti-platform-token";

const platform = { url: "https://learnweb.example.org", clientId: "abc", providerId: "oidc" };
const auth = {
	platformOfToken: jest.fn(),
	verifyPlatformJwt: jest.fn(),
	findPlatformUser: jest.fn(),
	createToken: jest.fn()
};
jest.mock("@self-learning/database", () => ({ UserRole: { USER: "USER", ADMIN: "ADMIN" } }));
jest.mock("@self-learning/util/auth/server", () => ({
	parseLtiPlatforms: () => [],
	identityFromClaims: (claims: { sub: string }) => ({ sub: claims.sub, username: "alice" }),
	platformOfToken: (...args: unknown[]) => auth.platformOfToken(...args),
	verifyPlatformJwt: (...args: unknown[]) => auth.verifyPlatformJwt(...args),
	findPlatformUser: (...args: unknown[]) => auth.findPlatformUser(...args),
	createToken: (...args: unknown[]) => auth.createToken(...args)
}));

describe("verifyLtiPlatformToken", () => {
	beforeEach(() => {
		auth.platformOfToken.mockReset().mockReturnValue(platform);
		auth.verifyPlatformJwt.mockReset().mockResolvedValue({ sub: "7" });
		auth.findPlatformUser.mockReset().mockResolvedValue({ id: "u1", name: "alice" });
		auth.createToken.mockReset().mockImplementation(async (name: string, role: string) => ({
			name,
			role
		}));
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
		jest.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("verifies the token with a short maximum age and maps the user", async () => {
		await expect(verifyLtiPlatformToken("token")).resolves.toEqual({
			name: "alice",
			role: "USER"
		});
		expect(auth.verifyPlatformJwt).toHaveBeenCalledWith("token", platform, {
			maxTokenAge: "5m"
		});
		expect(auth.findPlatformUser).toHaveBeenCalledWith(platform, {
			sub: "7",
			username: "alice"
		});
		expect(auth.createToken).toHaveBeenCalledWith("alice", "USER");
	});

	it("ignores tokens of unknown platforms", async () => {
		auth.platformOfToken.mockReturnValue(undefined);
		await expect(verifyLtiPlatformToken("token")).resolves.toBeUndefined();
		expect(auth.verifyPlatformJwt).not.toHaveBeenCalled();
	});

	it("rejects tokens that fail verification", async () => {
		auth.verifyPlatformJwt.mockRejectedValue(new Error("bad signature"));
		await expect(verifyLtiPlatformToken("token")).resolves.toBeUndefined();
		expect(console.error).toHaveBeenCalled();
	});

	it("returns undefined and logs when no SelfLearn user matches", async () => {
		auth.findPlatformUser.mockResolvedValue(null);
		await expect(verifyLtiPlatformToken("token")).resolves.toBeUndefined();
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(platform.url));
		expect(auth.createToken).not.toHaveBeenCalled();
	});

	it("detects platform tokens without verifying them", () => {
		expect(isLtiPlatformToken("token")).toBe(true);
		auth.platformOfToken.mockReturnValue(undefined);
		expect(isLtiPlatformToken("token")).toBe(false);
	});
});
