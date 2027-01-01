import { Design } from '@valenced/discord/design'
import { catalog, listings } from '../data'
import { h } from '../shared'
import { groupTitle, pluginRow, repoRowMemo, searchText } from './rows'
import type { ListedPlugin, Repo } from '../shared'
import type { ListItem } from './rows'
import type { Ctx } from './use-browser'

type SearchEntry = { repo: Repo; plugin: ListedPlugin; text: string }

let searchIndex: { key: string; entries: SearchEntry[] } | undefined

let lastSearch: { key: string; needle: string; hits: SearchEntry[] } | undefined

const indexKey = () => `${listings.version}:${catalog.length}`

function searchEntries() {
	const key = indexKey()
	if (searchIndex?.key !== key)
		searchIndex = {
			key,
			entries: catalog.flatMap(repo =>
				(listings.get(repo.url)?.plugins ?? []).map(plugin => ({
					repo,
					plugin,
					text: searchText(plugin),
				})),
			),
		}
	return searchIndex.entries
}

function searchHits(needle: string) {
	const key = indexKey()
	const base =
		lastSearch?.key === key && needle.startsWith(lastSearch.needle)
			? lastSearch.hits
			: searchEntries()
	const hits = base.filter(entry => entry.text.includes(needle))
	lastSearch = { key, needle, hits }
	return hits
}

function byNameMatch(hits: SearchEntry[], needle: string) {
	const rank = (entry: SearchEntry) => {
		const name = entry.plugin.name.toLowerCase()
		return name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : 2
	}
	return [...hits].sort((x, y) => rank(x) - rank(y))
}

export function SearchPage(b: Ctx): ListItem[] {
	const { Text } = Design
	const found = searchHits(b.needle)
	const hits = b.sortPlugins(
		b.sort === 'default' ? byNameMatch(found, b.needle) : found,
	)
	const repos = catalog.filter(repo =>
		b.matches(b.repoName(repo), listings.get(repo.url)?.description, repo.url),
	)
	if (!hits.length && !repos.length)
		return [{ key: 'none', element: b.noMatches(), gap: 0 }]

	const items: ListItem[] = []
	const sortNote = b.sortNote(
		hits.map(hit => b.pluginRank(hit.repo, hit.plugin)),
	)
	if (sortNote) items.push({ key: 'sort', element: sortNote, gap: 0 })
	if (hits.length) {
		items.push({
			key: 'found',
			element: h(
				Text,
				{ variant: 'text-md/semibold', color: 'text-muted' },
				`${hits.length} found`,
			),
			gap: 16,
		})
		hits.forEach((hit, index) =>
			items.push({
				key: `${hit.repo.url}#${hit.plugin.id}`,
				element: pluginRow(b, hit.repo, hit.plugin, {
					start: index === 0,
					end: index === hits.length - 1,
				}),
				gap: index === 0 ? 8 : 0,
			}),
		)
	}
	if (repos.length) {
		items.push({
			key: 'title:repos',
			element: groupTitle('Repositories'),
			gap: 16,
		})
		repos.forEach((repo, index) =>
			items.push({
				key: `repo:${repo.url}`,
				element: repoRowMemo(b, repo, undefined, {
					start: index === 0,
					end: index === repos.length - 1,
				}),
				gap: index === 0 ? 8 : 0,
			}),
		)
	}
	return items
}
