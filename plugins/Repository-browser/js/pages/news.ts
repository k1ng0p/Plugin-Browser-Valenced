import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import {
	catalog,
	dismiss,
	dismissMany,
	listings,
	modeOf,
	readStore,
} from '../data'
import { ago, DAY, h, icon, KINDS } from '../shared'
import { openPluginSheet } from '../sheets/plugin'
import { available, pendingReload } from '../valenced'
import { isFresh, listens } from './rows'
import type { PluginKind } from '../shared'
import type { FeedItem, UpdateItem } from '../sheets/common'
import type { NewItem } from '../whats-new-sheet'
import type { Ctx } from './use-browser'

function feedItems(
	b: Ctx,
	tab: PluginKind,
	type: 'news' | 'updates',
	anyMode = false,
): FeedItem[] {
	const store = readStore()
	const seen = store.seen
	return catalog
		.filter(repo => anyMode || listens(modeOf(store, repo.url), type))
		.flatMap(repo =>
			Object.entries<any>(seen[repo.url]?.[type] ?? {}).map(([id, value]) => ({
				repo,
				id,
				value,
				at: type === 'news' ? (value as number) : value.at,
			})),
		)
		.flatMap(item => {
			const plugin = listings
				.get(item.repo.url)
				?.plugins.find(listed => listed.id === item.id)
			if (!plugin || !b.inKind(item.repo, plugin, tab)) return []
			if (
				type === 'updates' &&
				(Date.now() - item.at >= DAY || seen[item.repo.url].news?.[item.id])
			)
				return []
			return [
				{
					repo: item.repo,
					plugin,
					at: item.at,
					from: item.value?.from,
					to: item.value?.to,
				},
			]
		})
		.sort((a, c) => c.at - a.at)
}

export function updateItems(b: Ctx, tab: PluginKind): UpdateItem[] {
	return [...available.values()].flatMap(info => {
		const repo = catalog.find(item => item.url === info.repo)
		const plugin =
			repo &&
			listings.get(repo.url)?.plugins.find(listed => listed.id === info.id)
		if (
			!repo ||
			!plugin ||
			!b.state?.installed.has(info.id) ||
			pendingReload.has(info.id) ||
			!b.inKind(repo, plugin, tab)
		)
			return []
		return [{ repo, plugin, from: info.installed, to: info.available }]
	})
}

export const freshRepos = (b: Ctx) => catalog.filter(repo => isFresh(b, repo))

export const newCount = (feed: Feed) =>
	KINDS.reduce((sum, item) => sum + feed.news[item.id].length, 0)

export type Feed = Record<
	'news' | 'updates' | 'recent',
	Record<PluginKind, FeedItem[]>
>

export const feedByKind = (b: Ctx) => {
	const of = (type: 'news' | 'updates', anyMode = false) =>
		Object.fromEntries(
			KINDS.map(item => [item.id, feedItems(b, item.id, type, anyMode)]),
		)
	return {
		news: of('news'),
		updates: of('updates'),
		recent: of('updates', true),
	} as Feed
}

export const updateCount = (b: Ctx) =>
	[...available.keys()].filter(
		id => b.state?.installed.has(id) && !pendingReload.has(id),
	).length

export function updatedGroups(b: Ctx, feed: Feed) {
	const { Button, TableRow, TableRowGroup, Text } = Design
	const list = KINDS.flatMap(item => feed.recent[item.id]).sort(
		(x, y) => y.at - x.at,
	)
	const mine = list.filter(entry => b.state?.installed.has(entry.plugin.id))
	const others = list.filter(entry => !b.state?.installed.has(entry.plugin.id))

	const section = (
		key: string,
		title: string,
		items: FeedItem[],
		clear?: () => void,
	) =>
		items.length
			? h(
					ReactNative.View,
					{ key, style: { gap: 8 } },
					h(
						ReactNative.View,
						{
							style: {
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'space-between',
							},
						},
						h(
							Text,
							{ variant: 'text-md/semibold', color: 'text-muted' },
							title,
						),
						clear
							? h(Button, {
									text: 'Clear all',
									size: 'sm',
									variant: 'tertiary',
									onPress: clear,
								})
							: null,
					),
					h(
						TableRowGroup,
						null,
						items.map(entry =>
							h(TableRow, {
								key: `${entry.repo.url}#${entry.plugin.id}`,
								icon: icon(entry.plugin.icon, 'PuzzlePieceIcon'),
								label: entry.plugin.name,
								subLabel: `Updated in ${b.repoName(entry.repo)}\n${entry.from} to ${entry.to} \u2022 ${ago(entry.at)}`,
								subLabelLineClamp: 3,
								arrow: true,
								onPress: () => {
									dismiss('updates', entry.repo.url, entry.plugin.id)
									openPluginSheet({
										repo: entry.repo,
										plugin: entry.plugin,
										onChange: b.syncState,
										onRepo: b.showRepo,
									})
								},
							}),
						),
					),
				)
			: null

	return [
		section('mine', 'Installed, updated recently', mine, () =>
			dismissMany(
				'updates',
				mine.map(entry => ({ url: entry.repo.url, id: entry.plugin.id })),
			),
		),
		section('others', 'Recently updated', others),
	]
}

export function newThings(b: Ctx, feed: Feed) {
	const items: NewItem[] = KINDS.flatMap(item =>
		feed.news[item.id].map(entry => ({
			repo: entry.repo,
			plugin: entry.plugin,
			repoName: b.repoName(entry.repo),
			kind: item.id,
			at: entry.at,
		})),
	).sort((x, y) => y.at - x.at)
	return {
		repos: freshRepos(b).map(repo => ({ repo, name: b.repoName(repo) })),
		items,
	}
}
