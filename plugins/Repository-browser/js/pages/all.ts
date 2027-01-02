import { Design } from '@valenced/discord/design'
import { catalog, listings } from '../data'
import { h, kindOf } from '../shared'
import { newRow } from './browse'
import { emptyList, groupTitle, kindInfoOf, pluginRow } from './rows'
import type { PluginKind } from '../shared'
import type { Feed } from './news'
import type { ListItem } from './rows'
import type { Ctx } from './use-browser'

const letterOf = (name: string) => {
	const first = name.trim().charAt(0).toUpperCase()
	return first >= 'A' && first <= 'Z' ? first : '#'
}

export function listed(b: Ctx, tab: PluginKind, newOnly: boolean) {
	return catalog.flatMap(repo =>
		(listings.get(repo.url)?.plugins ?? [])
			.filter(
				plugin =>
					kindOf(plugin, repo.kinds) === tab &&
					!(newOnly && b.state?.installed.has(plugin.id)),
			)
			.map(plugin => ({ repo, plugin })),
	)
}

export function AllPage(
	b: Ctx,
	tab: PluginKind,
	feed: Feed,
	newOnly: boolean,
): ListItem[] {
	const news = newRow(b, feed)
	const top: ListItem[] = news ? [{ key: 'new', element: news, gap: 16 }] : []
	const found = listed(b, tab, newOnly)
	if (!catalog.length)
		return [...top, { key: 'empty', element: emptyList(b), gap: 16 }]
	if (!found.length)
		return [
			...top,
			{
				key: 'nokind',
				element: h(
					Design.Text,
					{ variant: 'text-md/medium', color: 'text-muted' },
					newOnly
						? `No ${kindInfoOf(tab).plural} left to install.`
						: `No ${kindInfoOf(tab).plural} in the listed repositories yet.`,
				),
				gap: 16,
			},
		]

	const alphabetical = b.sort === 'default'
	const sorted = alphabetical
		? found.sort(
				(x, y) =>
					// "#" (digits, symbols) goes after Z
					Number(letterOf(x.plugin.name) === '#') -
						Number(letterOf(y.plugin.name) === '#') ||
					x.plugin.name.trim().localeCompare(y.plugin.name.trim()),
			)
		: b.sortPlugins(found)
	const letters = sorted.map(({ plugin }) =>
		alphabetical ? letterOf(plugin.name) : '',
	)

	const rows = sorted.flatMap(({ repo, plugin }, index) => {
		const start = index === 0 || letters[index] !== letters[index - 1]
		const end =
			index === sorted.length - 1 || letters[index] !== letters[index + 1]
		const row = {
			key: `${repo.url}#${plugin.id}`,
			element: pluginRow(b, repo, plugin, { start, end }, true),
			gap: start && alphabetical ? 8 : 0,
		}
		if (!start || !alphabetical) return [row]
		const letter = letters[index]
		return [
			{ key: `letter:${letter}`, element: groupTitle(letter), gap: 16 },
			row,
		]
	})

	return [...top, ...rows]
}
