/**
 * @jest-environment node
 */
import type { Account } from "next-auth";
import {
	linkPendingLtiAccount,
	pendingLtiAccountId,
	pendingLtiPlatformUrl
} from "./lti-account-link";
import { LtiPlatform } from "./lti-platforms";

const account = {
	findUnique: jest.fn(),
	findMany: jest.fn(),
	update: jest.fn()
};
jest.mock("@self-learning/database/server", () => ({
	database: {
		account: {
			findUnique: (args: unknown) => account.findUnique(args),
			findMany: (args: unknown) => account.findMany(args),
			update: (args: unknown) => account.update(args)
		}
	}
}));

const oidcLogin = {
	provider: "oidc",
	providerAccountId: "real-sub",
	type: "oauth",
	access_token: "at",
	id_token: "it"
} as Account;

const learnweb = "https://learnweb.example.org";
const platforms = (matchBy: LtiPlatform["matchBy"]): LtiPlatform[] => [
	{
		url: learnweb,
		clientId: "abc",
		providerId: "oidc",
		authUrl: `${learnweb}/mod/lti/auth.php`,
		jwksUrl: `${learnweb}/mod/lti/certs.php`,
		pluginAuthUrl: `${learnweb}/mod/selflearn/lti_auth.php`,
		matchBy
	}
];
const pending = (name: string, email: string | null) => ({
	id: "acc1",
	providerAccountId: `lti:${learnweb}#57`,
	user: { name, email }
});

describe("linkPendingLtiAccount", () => {
	beforeEach(() => {
		account.findUnique.mockReset().mockResolvedValue(null);
		account.findMany.mockReset().mockResolvedValue([pending("mueller", "mueller@uni.example")]);
		account.update.mockReset();
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("builds placeholder IDs from platform and platform user", () => {
		expect(pendingLtiAccountId("https://learnweb.example.org", "57")).toBe(
			"lti:https://learnweb.example.org#57"
		);
	});

	it("reads the platform from placeholder IDs", () => {
		expect(pendingLtiPlatformUrl(`lti:${learnweb}#57`)).toBe(learnweb);
		expect(pendingLtiPlatformUrl("real-sub")).toBeUndefined();
		expect(pendingLtiPlatformUrl("lti:no-sub")).toBeUndefined();
	});

	it("replaces the placeholder of a user created by an LTI launch", async () => {
		await expect(
			linkPendingLtiAccount({
				username: "mueller",
				email: "mueller@uni.example",
				account: oidcLogin,
				platforms: platforms(undefined)
			})
		).resolves.toBe(true);
		expect(account.findMany).toHaveBeenCalledWith({
			where: {
				provider: "oidc",
				providerAccountId: { startsWith: "lti:" },
				user: {
					OR: [
						{ name: "mueller" },
						{ email: { equals: "mueller@uni.example", mode: "insensitive" } }
					]
				}
			},
			select: {
				id: true,
				providerAccountId: true,
				user: { select: { name: true, email: true } }
			}
		});
		expect(account.update).toHaveBeenCalledWith({
			where: { id: "acc1" },
			data: expect.objectContaining({
				type: "oauth",
				providerAccountId: "real-sub",
				access_token: "at",
				id_token: "it"
			})
		});
	});

	it("does nothing when the OIDC account already exists", async () => {
		account.findUnique.mockResolvedValue({ id: "existing" });
		await expect(
			linkPendingLtiAccount({ username: "mueller", account: oidcLogin })
		).resolves.toBe(false);
		expect(account.update).not.toHaveBeenCalled();
	});

	it.each([
		["username", "mueller", "other@uni.example", true],
		["username", "other", "mueller@uni.example", false],
		["email", "other", "MUELLER@uni.example", true],
		["email", "mueller", "other@uni.example", false],
		["username_and_email", "mueller", "mueller@uni.example", true],
		["username_and_email", "mueller", "other@uni.example", false],
		["username_and_email", "other", "mueller@uni.example", false]
	] as const)("with MATCH_BY %s links %s / %s: %s", async (matchBy, username, email, linked) => {
		await expect(
			linkPendingLtiAccount({
				username,
				email,
				account: oidcLogin,
				platforms: platforms(matchBy)
			})
		).resolves.toBe(linked);
		expect(account.update).toHaveBeenCalledTimes(linked ? 1 : 0);
	});

	it("matches by username when the platform is no longer configured", async () => {
		await expect(
			linkPendingLtiAccount({
				username: "mueller",
				email: "other@uni.example",
				account: oidcLogin,
				platforms: []
			})
		).resolves.toBe(true);
	});

	it("does nothing without a placeholder account", async () => {
		account.findMany.mockResolvedValue([]);
		await expect(
			linkPendingLtiAccount({ username: "mueller", account: oidcLogin })
		).resolves.toBe(false);
		expect(account.update).not.toHaveBeenCalled();
	});

	it("ignores non-OIDC sign-ins", async () => {
		await expect(
			linkPendingLtiAccount({
				username: "mueller",
				account: { ...oidcLogin, type: "credentials" } as Account
			})
		).resolves.toBe(false);
		expect(account.findUnique).not.toHaveBeenCalled();
	});
});
