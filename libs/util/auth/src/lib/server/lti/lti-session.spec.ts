/**
 * @jest-environment node
 */
import { decode } from "next-auth/jwt";
import { createLtiSessionCookie } from "./lti-session";

const jwtCallback = jest.fn();
const signInEvent = jest.fn();
jest.mock("../auth", () => ({
	authOptions: {
		session: { strategy: "jwt" },
		callbacks: { jwt: (params: unknown) => jwtCallback(params) },
		events: { signIn: (params: unknown) => signInEvent(params) }
	}
}));

const user = { id: "u1", name: "mcgonagall", email: "m@example.org", image: null };
const env = { NEXTAUTH_SECRET: "secret", NEXTAUTH_URL: "http://localhost:4200/api/auth" };

describe("createLtiSessionCookie", () => {
	beforeEach(() => {
		jwtCallback.mockReset().mockImplementation(async ({ token }) => ({
			...token,
			id: "u1",
			role: "USER"
		}));
		signInEvent.mockReset();
	});

	it("creates the NextAuth session cookie through the jwt callback", async () => {
		const cookie = await createLtiSessionCookie(user, true, env);

		expect(cookie.name).toBe("next-auth.session-token");
		expect(cookie.secure).toBe(false);
		expect(cookie.maxAge).toBe(30 * 24 * 60 * 60);
		expect(jwtCallback).toHaveBeenCalledWith(
			expect.objectContaining({
				user: expect.objectContaining({ id: "u1", name: "mcgonagall" }),
				account: null,
				trigger: "signIn",
				isNewUser: true
			})
		);
		await expect(decode({ token: cookie.value, secret: "secret" })).resolves.toEqual(
			expect.objectContaining({ name: "mcgonagall", sub: "u1", id: "u1", role: "USER" })
		);
	});

	it("runs the normal sign-in events", async () => {
		await createLtiSessionCookie(user, false, env);
		expect(signInEvent).toHaveBeenCalledWith(
			expect.objectContaining({ account: null, isNewUser: false })
		);
	});

	it("uses the secure cookie name with HTTPS", async () => {
		const cookie = await createLtiSessionCookie(user, false, {
			...env,
			NEXTAUTH_URL: "https://selflearn.example.org/api/auth"
		});
		expect(cookie.name).toBe("__Secure-next-auth.session-token");
		expect(cookie.secure).toBe(true);
	});

	it("still signs in when a sign-in event fails", async () => {
		jest.spyOn(console, "error").mockImplementation(() => undefined);
		signInEvent.mockRejectedValue(new Error("streak failed"));
		await expect(createLtiSessionCookie(user, false, env)).resolves.toBeDefined();
		jest.restoreAllMocks();
	});
});
