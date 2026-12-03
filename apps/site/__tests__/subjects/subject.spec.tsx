import { database } from "@self-learning/database/server";
import { testResourceGuard } from "@self-learning/ui/layouts";
import { getServerSession } from "next-auth";
import { getServerSideProps } from "../../pages/subjects/[subjectSlug]/index";
import { createMockContext } from "../context-utils";

jest.mock("@self-learning/database/server", () => ({
	database: { subject: { findUnique: jest.fn() } }
}));
jest.mock("next-auth", () => ({ getServerSession: jest.fn() }));
jest.mock("@self-learning/util/auth/server", () => ({ authOptions: {} }));
jest.mock("@self-learning/ui/layouts", () => ({ testResourceGuard: jest.fn() }));
jest.mock("@self-learning/teaching", () => ({ I18N_NAMESPACE: ["common"] }));
jest.mock("@self-learning/ui/common", () => ({}));
jest.mock("@self-learning/ui/static", () => ({}));
jest.mock("@self-learning/api", () => ({
	withTranslations: (_namespaces: string[], handler: unknown) => handler
}));

describe("public subject permissions", () => {
	const context = createMockContext({ params: { subjectSlug: "math" } });
	const subject = {
		subjectId: "math",
		slug: "math",
		title: "Math",
		subtitle: "",
		specializations: [],
		permissions: [{ groupId: 7, accessLevel: "EDIT" }]
	};
	beforeEach(() => {
		jest.resetAllMocks();
		(database.subject.findUnique as jest.Mock).mockResolvedValue(subject);
	});
	it.each(["EDIT", "FULL"])(
		"returns decisions for %s without exposing permissions",
		async level => {
			(getServerSession as jest.Mock).mockResolvedValue({
				user: { id: "user", role: "USER", memberships: [7] }
			});
			(testResourceGuard as jest.Mock).mockImplementation(
				(_user, required) => required === "EDIT" || level === "FULL"
			);
			const result = await getServerSideProps(context);
			expect(result).toMatchObject({ props: { canEdit: true, canDelete: level === "FULL" } });
			expect(JSON.stringify(result)).not.toContain('"permissions"');
		}
	);
	it("hides both actions for anonymous users", async () => {
		(getServerSession as jest.Mock).mockResolvedValue(null);
		expect(await getServerSideProps(context)).toMatchObject({
			props: { canEdit: false, canDelete: false }
		});
	});
});
