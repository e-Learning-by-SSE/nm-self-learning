/**
 * @jest-environment node
 */
import { identityFromClaims } from "./lti-identity";

describe("identityFromClaims", () => {
	it("reads the username Moodle sends in the ext claim", () => {
		expect(
			identityFromClaims({
				sub: "57",
				given_name: "Minerva",
				family_name: "McGonagall",
				email: "mcgonagall@example.org",
				"https://purl.imsglobal.org/spec/lti/claim/ext": {
					user_username: "mcgonagall",
					lms: "moodle-2"
				}
			})
		).toEqual({
			sub: "57",
			username: "mcgonagall",
			email: "mcgonagall@example.org",
			displayName: "Minerva McGonagall"
		});
	});

	it("prefers preferred_username and name when present", () => {
		expect(
			identityFromClaims({ sub: "1", preferred_username: "alice", name: "Alice A." })
		).toEqual({ sub: "1", username: "alice", email: undefined, displayName: "Alice A." });
	});
});
