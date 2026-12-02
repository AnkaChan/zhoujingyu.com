import { getCollection, type CollectionEntry } from "astro:content";
import { formatDate } from "./date";

type PostData = CollectionEntry<"posts">["data"];

export const getSortedPosts = async () =>
    (await getCollection("posts")).sort(
        (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
    );

export function getPostDescription(data: PostData): string {
    if (data.description) return data.description;
    const date = formatDate(data.pubDate);
    if (data.category === "painting") {
        if (data.medium) {
            const medium = `${data.medium[0].toUpperCase()}${data.medium.slice(1)}`;
            return `${medium} painting created on ${date}.`;
        }
        return `Artwork created on ${date}.`;
    }
    return data.title;
}

export function getPostCoverAlt(data: PostData): string {
    if (data.coverAlt) return data.coverAlt;
    if (data.category === "painting") {
        return getPostDescription(data);
    }
    return "";
}
