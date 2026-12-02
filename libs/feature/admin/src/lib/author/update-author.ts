import { Author } from "@self-learning/types";
import { database } from "@self-learning/database/server";

export async function updateAuthorAsAdmin({
	author,
	username
}: {
	author: Author;
	username: string;
}) {
	return await database.$transaction(async tx => {
		const updatedAuthor = await tx.author.update({
			where: { username },
			data: { imgUrl: author.imgUrl, slug: author.slug },
			select: {
				id: true,
				username: true,
				slug: true,
				imgUrl: true,
				user: { select: { displayName: true } }
			}
		});
		await tx.user.update({
			where: { name: username },
			data: { defaultGroupId: author.defaultGroupId }
		});
		const { user, ...authorData } = updatedAuthor;
		return { ...authorData, displayName: user.displayName };
	});
}
