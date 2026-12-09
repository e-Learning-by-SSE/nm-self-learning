/**
 * @jest-environment node
 */
import type { NextApiRequest, NextApiResponse } from "next";
import { handleLtiLaunch, handleLtiLogin } from "./lti-http";
import { startTestPlatform } from "./lti-test-platform.test-helper";

const findOrCreatePlatformUser = jest.fn();
jest.mock("./lti-user", () => ({
	...jest.requireActual("./lti-user"),
	findOrCreatePlatformUser: (...args: unknown[]) => findOrCreatePlatformUser(...args)
}));
jest.mock("./lti-session", () => ({
	createLtiSessionCookie: async () => ({
		name: "next-auth.session-token",
		value: "session",
		maxAge: 100,
		secure: false
	})
}));
jest.mock("../auth", () => ({}));

function response() {
	const res = {
		statusCode: 200,
		headers: {} as Record<string, unknown>,
		body: undefined as unknown,
		location: undefined as string | undefined,
		status(code: number) {
			this.statusCode = code;
			return this;
		},
		setHeader(name: string, value: unknown) {
			this.headers[name.toLowerCase()] = value;
			return this;
		},
		send(body: unknown) {
			this.body = body;
			return this;
		},
		end() {
			return this;
		},
		redirect(code: number, url: string) {
			this.statusCode = code;
			this.location = url;
			return this;
		}
	};
	return res;
}

const request = (method: string, data: Record<string, unknown>, cookies = {}) =>
	({
		method,
		query: method === "GET" ? data : {},
		body: method === "POST" ? data : undefined,
		cookies
	}) as unknown as NextApiRequest;

describe("LTI HTTP endpoints", () => {
	let test: Awaited<ReturnType<typeof startTestPlatform>>;

	const originalEnv = { ...process.env };

	beforeAll(async () => {
		test = await startTestPlatform();
		process.env.NEXTAUTH_URL = "http://localhost:4200/api/auth";
		process.env.NEXTAUTH_SECRET = "secret";
		process.env.LTI_PLATFORMS = JSON.stringify([
			{
				PLATFORM_URL: test.platform.url,
				KEY: test.platform.clientId,
				PROVIDER_ID: "oidc",
				DEPLOYMENT_ID: "1",
				JWKS_URL: test.platform.jwksUrl
			}
		]);
	});
	afterAll(async () => {
		process.env = originalEnv;
		await test.close();
	});
	beforeEach(() => {
		findOrCreatePlatformUser.mockReset().mockResolvedValue({
			user: { id: "u1", name: "mcgonagall", email: null, image: null },
			isNewUser: false
		});
		jest.spyOn(console, "log").mockImplementation(() => undefined);
		jest.spyOn(console, "error").mockImplementation(() => undefined);
	});
	afterEach(() => jest.restoreAllMocks());

	it("runs a whole launch: login, platform auth, launch, signed in, course opened", async () => {
		const loginRes = response();
		await handleLtiLogin(
			request("GET", { iss: test.platform.url, login_hint: "57", lti_message_hint: "h" }),
			loginRes as unknown as NextApiResponse
		);
		expect(loginRes.statusCode).toBe(302);
		const stateCookie = String(loginRes.headers["set-cookie"]);
		expect(stateCookie).toMatch(
			/^lti-state-[0-9a-f]+=.+; Path=\/; Max-Age=600; HttpOnly; SameSite=None; Secure$/
		);

		const params = new URL(loginRes.location as string).searchParams;
		const [cookieName, cookieValue] = stateCookie.split(";")[0].split("=");

		const launchRes = response();
		await handleLtiLaunch(
			request(
				"POST",
				{
					id_token: test.launchToken(params.get("nonce") as string),
					state: params.get("state")
				},
				{ [cookieName]: cookieValue }
			),
			launchRes as unknown as NextApiResponse
		);

		expect(launchRes.statusCode).toBe(303);
		expect(launchRes.location).toBe("http://localhost:4200/courses/advanced-magical-theory");
		expect(findOrCreatePlatformUser).toHaveBeenCalledWith(
			expect.objectContaining({ url: test.platform.url, providerId: "oidc" }),
			expect.objectContaining({ username: "mcgonagall", sub: "57" })
		);
		const cookies = launchRes.headers["set-cookie"] as string[];
		expect(cookies.at(0)).toBe(
			"next-auth.session-token=session; Path=/; Max-Age=100; HttpOnly; SameSite=Lax"
		);
		expect(cookies.at(1)).toBe(
			`${cookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=None; Secure`
		);
	});

	it("shows an error page for an invalid launch", async () => {
		const res = response();
		await handleLtiLaunch(
			request("POST", { id_token: "x", state: "abc" }),
			res as unknown as NextApiResponse
		);
		expect(res.statusCode).toBe(400);
		expect(String(res.body)).toContain("state cookie missing");
		expect(findOrCreatePlatformUser).not.toHaveBeenCalled();
	});

	it("only allows the right HTTP methods", async () => {
		const res = response();
		await handleLtiLaunch(request("GET", {}), res as unknown as NextApiResponse);
		expect(res.statusCode).toBe(405);
	});
});
