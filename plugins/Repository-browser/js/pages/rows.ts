import { Checkbox } from '@valenced/components'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { Badge, COPY_TONES, RepoAvatar, RepoBadges } from '../components'
import { catalog, listings, modeOf, parseAuthor } from '../data'
import { badgesVersion, duplicateBadge } from '../duplicates-sheet'
import { allVerdict, lastAllScan, VERDICTS } from '../scan'
import {
	ago,
	asset,
	DAY,
	friendlyError,
	h,
	icon,
	KINDS,
	native,
	tap,
} from '../shared'
import { WarningNote } from '../sheets/common'
import { openPluginSheet } from '../sheets/plugin'
import { forcedReload, reloadNames } from '../valenced'
import type { AlertMode, ListedPlugin, PluginKind, Repo } from '../shared'
import type { Ctx } from './use-browser'

export type Hit = { repo: Repo; plugin: ListedPlugin }

export const kindInfoOf = (tab: PluginKind) =>
	KINDS.find(item => item.id === tab)!

export const pluralKind = (tab: PluginKind, count: number) =>
	`${count} ${count === 1 ? kindInfoOf(tab).singular : kindInfoOf(tab).plural}`

export const listens = (mode: AlertMode, type: 'news' | 'updates') =>
	mode === 'all' || mode === (type === 'news' ? 'news' : 'updates')

export function scanAllRow(b: Ctx) {
	const { TableRow } = Design
	const busy = b.scan?.url === 'all'
	const previous = lastAllScan()
	return h(TableRow, {
		label: busy
			? `Scanning ${b.scan?.done}/${b.scan?.total} repositories, tap to cancel`
			: 'Scan all repositories',
		subLabel: previous
			? `${VERDICTS[allVerdict(previous)]} \u2022 ${ago(previous.at)}`
			: 'Checks every plugin in every listed repository. This takes time.',
		icon: icon('ShieldIcon'),
		arrow: !busy,
		onPress: busy ? b.cancelScan : b.scan ? undefined : b.openScanAll,
	})
}

export type ListItem = { key: string; element: unknown; gap: number }

const Row = React.memo(
	({ render }: { render: () => ReturnType<typeof h>; sig: string }) => render(),
	(previous, next) => previous.sig === next.sig,
)

export function pluginRow(
	b: Ctx,
	repo: Repo,
	plugin: ListedPlugin,
	edge: { start: boolean; end: boolean },
	bulk = false,
) {
	const { Pressable, View } = ReactNative
	const { TableRow, Text } = Design
	const installed = !!b.state?.installed.has(plugin.id)
	const pick = bulk ? b.selectionFor(repo, plugin) : undefined
	const open = () =>
		openPluginSheet({
			repo,
			plugin,
			onChange: b.syncState,
			onRepo: b.showRepo,
		})
	const sig = [
		repo.url,
		plugin.id,
		plugin.name,
		plugin.version,
		plugin.description,
		plugin.icon,
		installed,
		b.state?.installed.size,
		b.kind,
		edge.start,
		edge.end,
		badgesVersion(),
		pick?.selectable,
		pick?.selected,
		!!pick?.toggle,
	].join('|')
	return h(Row, {
		key: `${repo.url}#${plugin.id}`,
		sig,
		render: () => {
			const copies = duplicateBadge(repo, plugin)
			const warning = b.warningFor(repo, plugin)
			const line = `${b.repoName(repo)}${plugin.version ? ` \u2022 ${plugin.version}` : ''}${installed ? ' \u2022 Installed' : ''}${plugin.description ? `\n${plugin.description}` : ''}`
			return h(TableRow, {
				icon: icon(plugin.icon, 'PuzzlePieceIcon'),
				label: plugin.name,
				subLabel: h(
					View,
					null,
					h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-muted',
							numberOfLines: 2,
						},
						line,
					),
					copies
						? h(
								Pressable,
								{
									onPress: copies.onPress,
									style: { alignSelf: 'flex-start', marginTop: 4 },
								},
								h(Badge, {
									label: copies.label,
									tone: COPY_TONES[copies.kind],
								}),
							)
						: null,
					warning ? h(WarningNote, { text: warning }) : null,
				),
				arrow: !pick?.selectable,
				trailing: pick?.selectable
					? h(Checkbox, { checked: pick.selected, onToggle: pick.toggle })
					: undefined,
				onPress: pick?.selectable ? pick.toggle : open,
				onLongPress: pick?.toggle,
				...edge,
			})
		},
	})
}

export function repoRowMemo(
	b: Ctx,
	repo: Repo,
	tab: PluginKind | undefined,
	edge: { start: boolean; end: boolean },
) {
	const listing = listings.get(repo.url)
	const sig = [
		repo.url,
		tab,
		b.kind,
		b.epoch,
		edge.start,
		edge.end,
		b.retrying === repo.url,
		b.isPinned(repo),
		b.addedRepo(repo.url)?.enabled,
		isFresh(b, repo),
		modeOf(b.data, repo.url),
		b.alertDefault,
		(repo.badges ?? []).join(','),
		listing
			? `${listing.at}:${listing.plugins.length}:${listing.err ?? ''}:${listing.stale ?? ''}:${listing.saved ?? ''}:${listing.name}:${listing.description ?? ''}`
			: '-',
	].join('|')
	return h(Row, {
		key: repo.url,
		sig,
		render: () => repoRow(b, repo, tab, edge),
	})
}

export function groupTitle(title: string) {
	return h(
		Design.Text,
		{
			key: title,
			variant: 'text-sm/semibold',
			color: 'text-muted',
			style: { paddingHorizontal: 4 },
		},
		title,
	)
}

function repoRow(
	b: Ctx,
	repo: Repo,
	tab?: PluginKind,
	edge?: { start: boolean; end: boolean },
) {
	const { Image, Pressable, View } = ReactNative
	const { Button, TableRow, Text } = Design
	const listing = listings.get(repo.url)
	const failed = listing?.err || listing?.stale

	let subLabel = 'Loading...'
	if (listing?.err) subLabel = friendlyError(listing.err)
	else if (listing?.stale)
		subLabel = `Couldn't refresh (${friendlyError(listing.stale)}). Showing ${listing.saved ? `the copy saved ${ago(listing.saved)}` : 'earlier data'}`
	else if (listing) subLabel = listing.description ?? ''
	if (isFresh(b, repo))
		subLabel = subLabel ? `New repository\n${subLabel}` : 'New repository'

	const total = () =>
		tab
			? b.countOf(repo, tab)
			: KINDS.reduce((sum, item) => sum + b.countOf(repo, item.id), 0)
	const trailing = failed
		? h(Button, {
				text: listing?.tooLarge ? 'Load anyway' : 'Retry',
				size: 'sm',
				variant: 'secondary',
				loading: b.retrying === repo.url,
				onPress: () => b.loadAnyway(repo, !!listing?.tooLarge),
			})
		: listing
			? h(
					View,
					{ style: { alignItems: 'flex-end', flexShrink: 0 } },
					h(Text, { variant: 'text-md/semibold' }, String(total())),
					h(
						Text,
						{ variant: 'text-xs/medium', color: 'text-muted' },
						tab ? kindInfoOf(tab).label : 'listed',
					),
				)
			: undefined

	const lines = subLabel ? (isFresh(b, repo) ? 4 : 3) : 1
	const own = repo.badges ?? []
	const badges = [
		...own,
		...KINDS.filter(
			item =>
				item.id !== 'plugins' &&
				b.countOf(repo, item.id) > 0 &&
				!own.some(label => label.toLowerCase() === item.label.toLowerCase()),
		).map(item => item.label),
	]
	const details = badges.length
		? h(
				View,
				null,
				subLabel
					? h(
							Text,
							{
								variant: 'text-sm/medium',
								color: 'text-muted',
								numberOfLines: lines,
							},
							subLabel,
						)
					: null,
				h(
					View,
					{ style: { marginTop: subLabel ? 6 : 2 } },
					h(RepoBadges, { badges }),
				),
			)
		: subLabel || undefined

	const avatar = h(RepoAvatar, { repo, listing, epoch: b.epoch })
	const pin = b.isPinned(repo) ? asset('PinIcon') : undefined

	return h(
		Pressable,
		{
			key: repo.url,
			delayLongPress: 350,
			onPress: () => b.showRepo(repo),
			onLongPress: () => {
				tap()
				b.openRepoActions(repo)
			},
		},
		h(TableRow, {
			icon: pin
				? h(
						View,
						null,
						avatar,
						h(Image, {
							source: pin,
							style: {
								position: 'absolute',
								top: -4,
								left: -4,
								width: 14,
								height: 14,
							},
						}),
					)
				: avatar,
			label: b.addedRepo(repo.url)?.enabled
				? h(
						Text,
						{
							variant: 'text-md/semibold',
							numberOfLines: 1,
							style: { color: '#4ADE80' },
						},
						b.repoName(repo),
					)
				: b.repoName(repo),
			subLabel: details,
			labelLineClamp: 1,
			subLabelLineClamp: lines,
			trailing,
			arrow: true,
			...edge,
		}),
	)
}

export function emptyList(b: Ctx) {
	const { Button, Stack, Text } = Design
	const waiting = b.booting || b.refreshing
	return h(
		Stack,
		{ key: 'empty', spacing: 12 },
		h(
			Text,
			{ variant: 'text-md/medium', color: 'text-muted' },
			waiting
				? 'Loading repositories...'
				: "Couldn't load the repository list. Check your connection and try again. If it keeps failing, the list itself may be broken.",
		),
		!waiting &&
			h(Button, {
				text: 'Try again',
				size: 'md',
				variant: 'secondary',
				onPress: b.refreshAll,
			}),
	)
}

export const listedName = (id: string) =>
	catalog
		.flatMap(repo => listings.get(repo.url)?.plugins ?? [])
		.find(plugin => plugin.id === id)?.name ?? id

const searchTexts = new WeakMap<ListedPlugin, string>()

export function searchText(plugin: ListedPlugin) {
	let text = searchTexts.get(plugin)
	if (text === undefined) {
		text = [
			plugin.name,
			plugin.id,
			plugin.description,
			parseAuthor(plugin.author).name,
		]
			.filter(Boolean)
			.join('\n')
			.toLowerCase()
		searchTexts.set(plugin, text)
	}
	return text
}

export const isFresh = (b: Ctx, repo: Repo) =>
	Date.now() - (b.newRepos[repo.url] ?? 0) < DAY

export function reloadNeeded(b: Ctx) {
	const installed = b.state?.installed
	const flagged = (id: string) => !!b.state?.enabled[id]?.pendingReload
	const remembered = [...reloadNames.keys()].filter(
		id => !installed?.has(id) || flagged(id) || forcedReload.has(id),
	)
	return [
		...new Set([
			...remembered,
			...Object.keys(b.state?.enabled ?? {}).filter(
				id => installed?.has(id) && flagged(id),
			),
		]),
	].map(id => reloadNames.get(id) ?? listedName(id))
}

export function reloadRow(b: Ctx) {
	const { TableRow, TableRowGroup } = Design
	const names = reloadNeeded(b)
	if (!names.length) return null

	return h(
		TableRowGroup,
		{ key: 'reload' },
		h(TableRow, {
			label: 'Reload required',
			subLabel:
				names.length > 3
					? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
					: names.join(', '),
			icon: icon('RetryIcon'),
			arrow: true,
			onPress: () => native('valenced.app.reload'),
		}),
	)
}

export const KIND_ICONS: Record<PluginKind, string[]> = {
	plugins: ['PuzzlePieceIcon'],
	themes: ['PaintPaletteIcon', 'PaletteIcon', 'ImageIcon'],
	icons: ['ImageIcon', 'PhotoIcon', 'StarIcon'],
	fonts: ['LettersIcon', 'FontIcon', 'TextIcon', 'PuzzlePieceIcon'],
}
