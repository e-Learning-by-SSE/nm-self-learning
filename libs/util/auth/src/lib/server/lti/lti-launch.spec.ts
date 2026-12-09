/**
 * @jest-environment node
 */
import {
	completeLtiLaunch,
	isPluginLaunch,
	LtiLaunchError,
	safeTarget,
	startLtiLogin
} from "./lti-launch";
import { startTestPlatform } from "./lti-test-platform.test-helper";

const toolBase = "http://localhost:4200";
const secret = "test-secret";

describe("LTI 1.3 launch", () => {
	let test: Awaited<ReturnType<typeof startTestPlatform>>;
	let ctx: Parameters<typeof startLtiLogin>[1];

	beforeAll(async () => {
		test = await startTestPlatform();
		ctx = { platforms: [test.platform], secret, toolBase };
	});
	afterAll(() => test.close());
	beforeEach(() => jest.spyOn(console, "error").mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	/** Runs step 1 like the platform would and returns what step 2 needs. */
	async function login() {
		const { redirectUrl, stateCookie } = await startLtiLogin(
			{
				iss: test.platform.url,
				login_hint: "57",
				lti_message_hint: "hint",
				client_id: test.platform.clientId,
				target_link_uri: `${toolBase}/courses/advanced-magical-theory`
			},
			ctx
		);
		const params = new URL(redirectUrl).searchParams;
		return {
			redirectUrl,
			params,
			state: params.get("state") as string,
			nonce: params.get("nonce") as string,
			cookies: { [stateCookie.name]: stateCookie.value }
		};
	}

	it("sends the browser to the platform's auth URL with state and nonce", async () => {
		const { redirectUrl, params, state } = await login();
		expect(redirectUrl.startsWith(test.platform.authUrl)).toBe(true);
		expect(Object.fromEntries(params)).toEqual(
			expect.objectContaining({
				scope: "openid",
				response_type: "id_token",
				response_mode: "form_post",
				prompt: "none",
				client_id: "selflearn-client",
				redirect_uri: `${toolBase}/api/lti/launch`,
				login_hint: "57",
				lti_message_hint: "hint"
			})
		);
		expect(state).toMatch(/^[0-9a-f]{32}$/);
	});

	it("sends launches of the SelfLearn plugin to the plugin's auth URL", async () => {
		const messageHint = JSON.stringify({
			launchid: "selflearnlaunch_1",
			source: "mod_selflearn"
		});
		const { redirectUrl } = await startLtiLogin(
			{
				iss: test.platform.url,
				login_hint: "57",
				lti_message_hint: messageHint,
				client_id: test.platform.clientId
			},
			ctx
		);
		const url = new URL(redirectUrl);
		expect(`${url.origin}${url.pathname}`).toBe(test.platform.pluginAuthUrl);
		expect(url.searchParams.get("lti_message_hint")).toBe(messageHint);
		expect(url.searchParams.get("redirect_uri")).toBe(`${toolBase}/api/lti/launch`);
	});

	it("rejects logins of unknown platforms or clients", async () => {
		await expect(
			startLtiLogin({ iss: "https://evil.example.org", login_hint: "1" }, ctx)
		).rejects.toThrow(LtiLaunchError);
		await expect(
			startLtiLogin({ iss: test.platform.url, login_hint: "1", client_id: "x" }, ctx)
		).rejects.toThrow(/client ID/);
	});

	it("accepts a valid launch and returns the platform user and target", async () => {
		const { state, nonce, cookies } = await login();
		const launch = await completeLtiLaunch(
			{ id_token: test.launchToken(nonce), state },
			cookies,
			ctx
		);
		expect(launch.platform).toBe(test.platform);
		expect(launch.identity).toEqual({
			sub: "57",
			username: "mcgonagall",
			email: "mcgonagall@example.org",
			displayName: "Minerva McGonagall"
		});
		expect(launch.target).toBe(`${toolBase}/courses/advanced-magical-theory`);
		expect(launch.stateCookieName).toBe(`lti-state-${state}`);
	});

	it("opens the course a teacher set as custom parameter", async () => {
		const custom = "https://purl.imsglobal.org/spec/lti/claim/custom";
		const target = async (params: Record<string, string>) => {
			const { state, nonce, cookies } = await login();
			const token = test.launchToken(nonce, { [custom]: params });
			return (await completeLtiLaunch({ id_token: token, state }, cookies, ctx)).target;
		};

		await expect(target({ course: "advanced-magical-theory" })).resolves.toBe(
			`${toolBase}/courses/advanced-magical-theory`
		);
		await expect(target({ course: "magic", lesson: "spells" })).resolves.toBe(
			`${toolBase}/courses/magic/spells`
		);
		await expect(target({ course: "../../admin" })).resolves.toBe(
			`${toolBase}/courses/..%2F..%2Fadmin`
		);
		await expect(target({ other: "x" })).resolves.toBe(
			`${toolBase}/courses/advanced-magical-theory`
		);
	});

	it("rejects a replayed launch", async () => {
		const { state, nonce, cookies } = await login();
		const body = { id_token: test.launchToken(nonce), state };
		await completeLtiLaunch(body, cookies, ctx);
		await expect(completeLtiLaunch(body, cookies, ctx)).rejects.toThrow(/already used/);
	});

	it.each([
		["without the state cookie", {}, undefined, /state cookie missing/],
		[
			"with a nonce of another login",
			{ nonce: "other" },
			undefined,
			/already used|does not belong/
		],
		["signed by another key", {}, "otherKey", /could not be verified/],
		[
			"of another deployment",
			{ "https://purl.imsglobal.org/spec/lti/claim/deployment_id": "9" },
			undefined,
			/Unknown deployment/
		],
		[
			"of another message type",
			{ "https://purl.imsglobal.org/spec/lti/claim/message_type": "LtiDeepLinkingRequest" },
			undefined,
			/Unsupported LTI message type/
		],
		[
			"of another LTI version",
			{ "https://purl.imsglobal.org/spec/lti/claim/version": "1.1" },
			undefined,
			/Only LTI 1.3/
		]
	])("rejects a launch %s", async (_name, claims, key, message) => {
		const { state, nonce, cookies } = await login();
		const { nonce: claimNonce, ...rest } = claims as Record<string, string>;
		const token = test.launchToken(
			claimNonce ?? nonce,
			rest,
			key === "otherKey" ? test.otherKey : undefined
		);
		const jar = _name === "without the state cookie" ? {} : cookies;
		await expect(completeLtiLaunch({ id_token: token, state }, jar, ctx)).rejects.toThrow(
			message
		);
	});

	it("rejects a forged state cookie", async () => {
		const { state, nonce, cookies } = await login();
		const forged = Object.fromEntries(Object.keys(cookies).map(k => [k, "x.y.z"]));
		await expect(
			completeLtiLaunch({ id_token: test.launchToken(nonce), state }, forged, ctx)
		).rejects.toThrow(/invalid or expired/);
	});

	it("reports errors sent by the platform", async () => {
		await expect(
			completeLtiLaunch({ error: "login_required", error_description: "no session" }, {}, ctx)
		).rejects.toThrow(/login_required \(no session\)/);
	});
});

describe("isPluginLaunch", () => {
	it("recognizes the message hint of the SelfLearn plugin", () => {
		expect(isPluginLaunch('{"launchid":"x","source":"mod_selflearn"}')).toBe(true);
	});

	it.each([undefined, "", "hint", '{"launchid":"x","cmid":"3"}', '"mod_selflearn"', "null"])(
		"treats %s as a normal Moodle launch",
		hint => {
			expect(isPluginLaunch(hint)).toBe(false);
		}
	);
});

describe("safeTarget", () => {
	it("keeps targets inside SelfLearn", () => {
		expect(safeTarget("http://localhost:4200/courses/a", "http://localhost:4200")).toBe(
			"http://localhost:4200/courses/a"
		);
		expect(safeTarget("courses/a", "https://x.org/selflearn")).toBe(
			"https://x.org/selflearn/courses/a"
		);
	});

	it("falls back to the start page for anything else", () => {
		expect(safeTarget("https://evil.example.org/", "http://localhost:4200")).toBe(
			"http://localhost:4200/"
		);
		expect(safeTarget("https://x.org/other", "https://x.org/selflearn")).toBe(
			"https://x.org/selflearn/"
		);
		expect(safeTarget(undefined, "http://localhost:4200")).toBe("http://localhost:4200/");
	});
});
