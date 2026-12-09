import { database } from "../../prisma";
import { getSubjects } from "./student-metrics";

jest.mock("../../prisma", () => ({ database: { subject: { findMany: jest.fn() } } }));

describe("getSubjects", () => {
	it("getSubjects returns only subjects and courses in which the student is enrolled", async () => {
		const username = "student-test";
		const mockResult = [
			{
				subjectId: "mathematics",
				courses: [
					{ courseId: "geometry", enrollments: [{ status: "COMPLETED", progress: 100 }] }
				]
			}
		];
		(database.subject.findMany as jest.Mock).mockResolvedValue(mockResult);

		const result = await getSubjects(username);

		expect(database.subject.findMany).toHaveBeenCalledWith({
			where: {
				courses: {
					some: { enrollments: { some: { username } } }
				}
			},
			orderBy: { title: "asc" },
			include: {
				courses: {
					where: { enrollments: { some: { username } } },
					orderBy: { title: "asc" },
					select: {
						courseId: true,
						title: true,
						enrollments: {
							where: { username },
							select: { status: true, progress: true }
						}
					}
				}
			}
		});
		expect(result).toEqual(mockResult);
	});
});
