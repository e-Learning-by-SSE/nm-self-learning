import { database } from "@self-learning/database/server";
import { canDelete, canEdit } from "../../permissions/permission.service";
import { Context, UserFromSession } from "../context";
import { t } from "../trpc";
import { subjectRouter } from "./subject.router";
import { specializationRouter } from "./specialization.router";

jest.mock("@self-learning/database/server", () => {
	const tx = {
		course: { updateMany: jest.fn() },
		subject: { delete: jest.fn(), findUnique: jest.fn() },
		specialization: { delete: jest.fn(), findUnique: jest.fn() }
	};
	return { database: { ...tx, $transaction: jest.fn(async callback => callback(tx)) } };
});
jest.mock("../../permissions/permission.service", () => ({
	canDelete: jest.fn(),
	canEdit: jest.fn()
}));

const user = {
	id: "user",
	name: "user",
	role: "USER",
	isAuthor: false,
	avatarUrl: null,
	featureFlags: { learningDiary: false, learningStatistics: false, experimental: false },
	memberships: []
} as UserFromSession;
const context: Context = { user };
const subject = t.createCallerFactory(subjectRouter)(context);
const specialization = t.createCallerFactory(specializationRouter)(context);

describe("category deletion", () => {
	beforeEach(() => jest.clearAllMocks());
	it.each([false, true])(
		"enforces delete access for subject and specialization (allowed: %s)",
		async allowed => {
			(canDelete as jest.Mock).mockResolvedValue(allowed);
			if (allowed) {
				await subject.deleteSubject({ subjectId: "s" });
				await specialization.deleteSpecialization({ specializationId: "sp" });
				expect(database.subject.delete).toHaveBeenCalled();
				expect(database.specialization.delete).toHaveBeenCalled();
			} else {
				await expect(subject.deleteSubject({ subjectId: "s" })).rejects.toMatchObject({
					code: "FORBIDDEN"
				});
				await expect(
					specialization.deleteSpecialization({ specializationId: "sp" })
				).rejects.toMatchObject({ code: "FORBIDDEN" });
				expect(database.subject.delete).not.toHaveBeenCalled();
				expect(database.specialization.delete).not.toHaveBeenCalled();
			}
		}
	);
	it("detaches courses and deletes the subject in one transaction", async () => {
		(canDelete as jest.Mock).mockResolvedValue(true);
		await subject.deleteSubject({ subjectId: "s" });
		expect(database.$transaction).toHaveBeenCalledTimes(1);
		expect(database.course.updateMany).toHaveBeenCalledWith({
			where: { subjectId: "s" },
			data: { subjectId: null }
		});
		expect(database.subject.delete).toHaveBeenCalledWith(
			expect.objectContaining({ where: { subjectId: "s" } })
		);
	});
	it("protects the deletion previews", async () => {
		(canDelete as jest.Mock).mockResolvedValue(false);
		await expect(subject.getDeletionPreview({ subjectId: "s" })).rejects.toMatchObject({
			code: "FORBIDDEN"
		});
		await expect(
			specialization.getDeletionPreview({ specializationId: "sp" })
		).rejects.toMatchObject({ code: "FORBIDDEN" });
	});
	it("retains edit access and the original linked-entity response shape", async () => {
		(canEdit as jest.Mock).mockResolvedValue(true);
		(canDelete as jest.Mock).mockResolvedValue(false);
		await subject.findLinkedEntities({ subjectId: "s" });
		await specialization.findLinkedEntities({ specializationId: "sp" });
		expect(database.subject.findUnique).toHaveBeenCalledWith({
			where: { subjectId: "s" },
			include: {
				courses: {
					include: { permissions: { select: { accessLevel: true, groupId: true } } }
				},
				specializations: {
					include: { permissions: { select: { accessLevel: true, groupId: true } } }
				}
			}
		});
		expect(database.specialization.findUnique).toHaveBeenCalledWith({
			where: { specializationId: "sp" },
			include: {
				courses: {
					include: { permissions: { select: { accessLevel: true, groupId: true } } }
				}
			}
		});
	});
});
