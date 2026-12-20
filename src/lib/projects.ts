import { type CollectionEntry, getCollection } from 'astro:content';

export type Project = CollectionEntry<'projects'>;

/** All projects, ordered by `order`, then title. */
export async function getProjects(): Promise<Project[]> {
	const projects = await getCollection('projects');
	return projects.sort(
		(a, b) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title),
	);
}

/** Projects marked `featured`, for the home page. */
export async function getFeaturedProjects(limit = 3): Promise<Project[]> {
	return (await getProjects()).filter((project) => project.data.featured).slice(0, limit);
}
