/**
 * @jest-environment node
 */
import { LtiPlatform } from "./lti-platforms";
import {
	findOrCreatePlatformUser,
	findPlatformUser,
	LtiUserError,
	selflearnUsername
} from "./lti-user";

const db = {
	findUnique: jest.fn(),
	findFirst: jest.fn(),
	create: jest.fn()
};
jest.mock("@self-learning/database/server", () => ({
	database: {
		user: {
			findUnique: (args: unknown) => db.findUnique(args),
			findFirst: (args: unknown) => db.findFirst(args),
			create: (args: unknown) => db.create(args)
		}
	}
}));
const onCreateUser = jest.fn();
jest.mock("../auth", () => ({
	createOidcProviders: () => [{ id: "oidc" }, { id: "oidc-marburg" }],
	mailToUsername: (mail: string) => mail.replace("@uni-hildesheim.de", ""),
	onCreateUser: (user: unknown) => onCreateUser(user)
}));

const platform = (providerId: string, matchBy?: LtiPlatform["matchBy"]): LtiPlatform => ({
	url: "https://learnweb.example.org",
	clientId: "abc",
	providerId,
	authUrl: "https://learnweb.example.org/mod/lti/auth.php",
	jwksUrl: "https://learnweb.example.org/mod/lti/certs.php",
	pluginAuthUrl: "https://learnweb.example.org/mod/selflearn/lti_auth.php",
	matchBy
});
const hildesheim = platform("oidc");
const marburg = platform("oidc-marburg");
const identity = {
	sub: "57",
	username: "mueller",
	email: "Mueller@Uni.example",
	displayName: "M. M."
};
const user = { id: "u1", name: "mueller", email: null, image: null };

describe("selflearnUsername", () => {
	beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	it("uses the username for the first OIDC provider", () => {
		expect(selflearnUsername(hildesheim, identity)).toBe("mueller");
	});

	it("falls back to the email without the university domain", () => {
		expect(selflearnUsername(hildesheim, { sub: "1", email: "ab12@uni-hildesheim.de" })).toBe(
			"ab12"
		);
	});

	it("uses the email address for further OIDC providers, like their login does", () => {
		expect(selflearnUsername(marburg, identity)).toBe("Mueller@Uni.example");
	});

	it("warns once about a PROVIDER_ID that is not configured", () => {
		expect(selflearnUsername(platform("unknown"), identity)).toBe("mueller");
		expect(selflearnUsername(platform("unknown"), identity)).toBe("mueller");
		expect(console.warn).toHaveBeenCalledTimes(1);
		expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('"unknown"'));
	});
});

describe("findPlatformUser", () => {
	beforeEach(() => {
		db.findUnique.mockReset().mockResolvedValue(null);
		db.findFirst.mockReset().mockResolvedValue(null);
	});

	it("finds the user by username first", async () => {
		db.findUnique.mockResolvedValue(user);
		await expect(findPlatformUser(hildesheim, identity)).resolves.toBe(user);
		expect(db.findUnique).toHaveBeenCalledWith(
			expect.objectContaining({ where: { name: "mueller" } })
		);
		expect(db.findFirst).not.toHaveBeenCalled();
	});

	it("falls back to a verified email of a user of the same OIDC provider", async () => {
		db.findFirst.mockResolvedValue(user);
		await expect(findPlatformUser(hildesheim, identity)).resolves.toBe(user);
		expect(db.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					email: { equals: "Mueller@Uni.example", mode: "insensitive" },
					emailVerified: { not: null },
					accounts: { some: { provider: "oidc" } }
				}
			})
		);
	});

	it("returns null when nothing matches", async () => {
		await expect(findPlatformUser(hildesheim, identity)).resolves.toBeNull();
	});
});

describe("findPlatformUser with MATCH_BY email", () => {
	const byEmail = platform("oidc", "email");

	beforeEach(() => {
		db.findUnique.mockReset().mockResolvedValue(null);
		db.findFirst.mockReset().mockResolvedValue(null);
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("finds the user by the email of a user of the same OIDC provider only", async () => {
		db.findFirst.mockResolvedValue(user);
		await expect(findPlatformUser(byEmail, identity)).resolves.toBe(user);
		expect(db.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({
				where: {
					email: { equals: "Mueller@Uni.example", mode: "insensitive" },
					accounts: { some: { provider: "oidc" } }
				}
			})
		);
		expect(db.findUnique).not.toHaveBeenCalled();
	});

	it("does not match without an email", async () => {
		await expect(
			findPlatformUser(byEmail, { sub: "57", username: "mueller" })
		).resolves.toBeNull();
		expect(db.findFirst).not.toHaveBeenCalled();
	});
});

describe("findPlatformUser with MATCH_BY username_and_email", () => {
	const strict = platform("oidc", "username_and_email");

	beforeEach(() => {
		db.findUnique.mockReset().mockResolvedValue(null);
		db.findFirst.mockReset().mockResolvedValue(null);
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("matches a user whose username and email (ignoring case) both fit", async () => {
		const sameUser = { ...user, email: "mueller@uni.example" };
		db.findUnique.mockResolvedValue(sameUser);
		await expect(findPlatformUser(strict, identity)).resolves.toBe(sameUser);
	});

	it.each([
		["another email", "other@uni.example"],
		["no email", null]
	])("refuses a user with the same username but %s", async (_, email) => {
		db.findUnique.mockResolvedValue({ ...user, email });
		await expect(findPlatformUser(strict, identity)).resolves.toBeNull();
		expect(console.warn).toHaveBeenCalledWith(
			"[LTI]: Refused to match platform user",
			expect.objectContaining({ username: "mueller" })
		);
	});

	it("refuses when the email belongs to a user with another username", async () => {
		db.findFirst.mockResolvedValue({ id: "other" });
		await expect(findPlatformUser(strict, identity)).resolves.toBeNull();
		expect(console.warn).toHaveBeenCalled();
	});

	it("returns null when neither username nor email are known", async () => {
		await expect(findPlatformUser(strict, identity)).resolves.toBeNull();
		expect(console.warn).not.toHaveBeenCalled();
	});
});

describe("findOrCreatePlatformUser", () => {
	beforeEach(() => {
		db.findUnique.mockReset().mockResolvedValue(null);
		db.findFirst.mockReset().mockResolvedValue(null);
		db.create.mockReset().mockResolvedValue(user);
		onCreateUser.mockReset();
		jest.spyOn(console, "log").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("returns an existing user without creating one", async () => {
		db.findUnique.mockResolvedValue(user);
		await expect(findOrCreatePlatformUser(hildesheim, identity)).resolves.toEqual({
			user,
			isNewUser: false
		});
		expect(db.create).not.toHaveBeenCalled();
	});

	it("creates the user with a pending account of the platform's OIDC provider", async () => {
		await expect(findOrCreatePlatformUser(hildesheim, identity)).resolves.toEqual({
			user,
			isNewUser: true
		});
		expect(db.create).toHaveBeenCalledWith(
			expect.objectContaining({
				data: {
					name: "mueller",
					displayName: "M. M.",
					email: "Mueller@Uni.example",
					accounts: {
						create: {
							provider: "oidc",
							providerAccountId: "lti:https://learnweb.example.org#57",
							type: "oauth"
						}
					},
					student: { create: { username: "mueller" } }
				}
			})
		);
		expect(onCreateUser).toHaveBeenCalledWith({ name: "mueller", id: "u1" });
	});

	it("does not store an email that another user already has", async () => {
		db.findFirst
			.mockResolvedValueOnce(null) // verified email lookup in findPlatformUser
			.mockResolvedValueOnce({ id: "other" }); // email in use
		await findOrCreatePlatformUser(hildesheim, identity);
		expect(db.create.mock.calls[0][0].data.email).toBeUndefined();
	});

	it("returns the user a parallel launch created in the meantime", async () => {
		db.create.mockRejectedValue(new Error("Unique constraint failed"));
		db.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(user);
		await expect(findOrCreatePlatformUser(hildesheim, identity)).resolves.toEqual({
			user,
			isNewUser: false
		});
	});

	it("refuses the launch when username and email belong to different users", async () => {
		jest.spyOn(console, "warn").mockImplementation(() => undefined);
		db.findUnique.mockResolvedValue({ ...user, email: "other@uni.example" });
		const launch = findOrCreatePlatformUser(platform("oidc", "username_and_email"), identity);
		await expect(launch).rejects.toThrow(LtiUserError);
		await expect(launch).rejects.toThrow(/do not belong to the same SelfLearn user/);
		expect(db.create).not.toHaveBeenCalled();
	});

	it("creates a user in strict mode when neither username nor email are known", async () => {
		await expect(
			findOrCreatePlatformUser(platform("oidc", "username_and_email"), identity)
		).resolves.toEqual({ user, isNewUser: true });
	});

	it("refuses to create a user for an email of another login in email mode", async () => {
		db.findFirst
			.mockResolvedValueOnce(null) // no user of the same OIDC provider
			.mockResolvedValueOnce({ id: "other" }); // email in use
		await expect(findOrCreatePlatformUser(platform("oidc", "email"), identity)).rejects.toThrow(
			/belongs to a SelfLearn user of another login/
		);
		expect(db.create).not.toHaveBeenCalled();
	});

	it("refuses to create a user whose username is taken by someone else in email mode", async () => {
		db.findUnique.mockResolvedValue({ id: "other" });
		await expect(findOrCreatePlatformUser(platform("oidc", "email"), identity)).rejects.toThrow(
			/username is already used/
		);
		expect(db.create).not.toHaveBeenCalled();
	});

	it("rejects a user without username and email", async () => {
		await expect(findOrCreatePlatformUser(hildesheim, { sub: "57" })).rejects.toThrow(
			/neither a username nor an email/
		);
	});
});
