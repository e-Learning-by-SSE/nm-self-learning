import { exportCourseMarkdown } from "./lia-exporter";
import type { FullCourseExport } from "@self-learning/teaching/server";

jest.mock("@liascript/markdownify", () => ({
	__esModule: true,
	default: (input: unknown) => Promise.resolve(JSON.stringify(input))
}));

const course = {
	courseId: "course",
	slug: "course",
	title: "Course",
	subtitle: "",
	description: null,
	imgUrl: null,
	version: 1,
	content: [],
	meta: null,
	subject: null,
	specializations: [],
	authors: [{ displayName: "Author", email: "author@example.com" }]
};

describe("LiaScript author email", () => {
	it("includes authorized email addresses and respects the export option", async () => {
		const data = { course, lessons: [] } as FullCourseExport;
		expect(await exportCourseMarkdown(data)).toContain("author@example.com");
		expect(await exportCourseMarkdown(data, { exportMailAddresses: false })).not.toContain(
			"author@example.com"
		);
	});

	it("omits email metadata when the export data has no addresses", async () => {
		const data = {
			course: { ...course, authors: [{ displayName: "Author" }] },
			lessons: []
		} as FullCourseExport;
		expect(await exportCourseMarkdown(data)).not.toContain("author@example.com");
	});
});
