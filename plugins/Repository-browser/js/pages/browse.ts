import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import { Badge, NEW_KIND_TONES, NEW_REPO_TONE } from '../components'
import { catalog, dismiss, dismissAll, dismissRepo, listings } from '../data'
import { h, icon, KINDS, OWNER_REPO } from '../shared'
import { openPluginSheet } from '../sheets/plugin'
import { openWhatsNewSheet } from '../whats-new-sheet'
import { newThings } from './news'
import { emptyList, groupTitle, isFresh, kindInfoOf, repoRowMemo } from './rows'
import type { PluginKind, Repo } from '../shared'
import type { Feed } from './news'
import type { ListItem } from './rows'
import type { Ctx } from './use-browser'

export function MainPage(b: Ctx, tab: PluginKind, feed: Feed): ListItem[] {
	const { Text } = Design
	const { sort } = b

	const hasKind = (repo: Repo) => {
		const listing = listings.get(repo.url)
		return (
			!listing || !!listing.err || !!listing.stale || b.countOf(repo, tab) > 0
		)
	}
	const shown = catalog.filter(hasKind)
	const isNew = (repo: Repo) => (isFresh(b, repo) ? 1 : 0)
	const sorted =
		sort === 'default'
			? [...shown].sort((x, y) => isNew(y) - isNew(x))
			: shown.sort(
					(x, y) =>
						b.repoRank(y) - b.repoRank(x) ||
						b.repoName(x).localeCompare(b.repoName(y)),
				)
	const sections = [
		{
			key: 'author',
			title: 'From the author',
			list: sorted.filter(repo => repo.url === OWNER_REPO.url),
		},
		{
			key: 'pinned',
			title: 'Pinned',
			list: sorted.filter(
				repo => b.isPinned(repo) && repo.url !== OWNER_REPO.url,
			),
		},
		{
			key: 'others',
			title: 'Repositories',
			list: sorted.filter(
				repo =>
					repo.url !== OWNER_REPO.url && !repo.builtIn && !b.isPinned(repo),
			),
		},
		{
			key: 'builtin',
			title: 'Built in',
			list: sorted.filter(repo => repo.builtIn),
		},
	].filter(section => section.list.length)
	const repos = sections.flatMap(section => section.list)
	const items: ListItem[] = []
	const add = (key: string, element: unknown, gap = 16) => {
		if (element) items.push({ key, element, gap })
	}
	add('new', newRow(b, feed))
	add('sort', b.sortNote(repos.map(b.repoRank)))
	if (!catalog.length) add('empty', emptyList(b))
	if (catalog.length && !repos.length)
		add(
			'nokind',
			h(
				Text,
				{ variant: 'text-md/medium', color: 'text-muted' },
				`No ${kindInfoOf(tab).plural} in the listed repositories yet.`,
			),
		)
	for (const section of sections) {
		add(`title:${section.key}`, groupTitle(section.title))
		section.list.forEach((repo, index) =>
			add(
				repo.url,
				repoRowMemo(b, repo, tab, {
					start: index === 0,
					end: index === section.list.length - 1,
				}),
				index === 0 ? 8 : 0,
			),
		)
	}
	return items
}

export function newRow(b: Ctx, feed: Feed) {
	const { TableRow, TableRowGroup } = Design
	const { repos, items } = newThings(b, feed)
	if (!repos.length && !items.length) return null

	const badges = h(
		ReactNative.View,
		{ style: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 } },
		repos.length
			? h(Badge, {
					label: `${repos.length} new ${repos.length === 1 ? 'repo' : 'repos'}`,
					tone: NEW_REPO_TONE,
				})
			: null,
		...KINDS.map(kind => ({
			kind,
			count: items.filter(item => item.kind === kind.id).length,
		}))
			.filter(entry => entry.count)
			.map(({ kind, count }) =>
				h(Badge, {
					key: kind.id,
					label: `${count} new ${count === 1 ? kind.label.slice(0, -1).toLowerCase() : kind.label.toLowerCase()}`,
					tone: NEW_KIND_TONES[kind.id],
				}),
			),
	)
	const clear = () => {
		dismissAll('news')
		for (const { repo } of repos) dismissRepo(repo.url)
	}

	return h(
		TableRowGroup,
		{ key: 'new' },
		h(TableRow, {
			label: "What's new",
			subLabel: badges,
			icon: icon('StarIcon'),
			arrow: true,
			onPress: () =>
				openWhatsNewSheet({
					repos,
					items,
					onRepo: b.showRepo,
					onItem: item => {
						dismiss('news', item.repo.url, item.plugin.id)
						openPluginSheet(
							{
								repo: item.repo,
								plugin: item.plugin,
								onChange: b.syncState,
								onRepo: b.showRepo,
							},
							'stack',
						)
					},
					onClear: clear,
				}),
		}),
	)
}
