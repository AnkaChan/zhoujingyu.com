import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { SITE_DESCRIPTION, SITE_TITLE } from "../consts";
import { getPostDescription, getSortedPosts } from "../utils/posts";

export async function GET(context: APIContext) {
    const posts = await getSortedPosts();
    return rss({
        title: SITE_TITLE,
        description: SITE_DESCRIPTION,
        site: context.site!,
        items: posts.map((post) => ({
            title: post.data.title,
            pubDate: post.data.pubDate,
            description: getPostDescription(post.data),
            link: `/posts/${post.id}/`,
        })),
    });
}
