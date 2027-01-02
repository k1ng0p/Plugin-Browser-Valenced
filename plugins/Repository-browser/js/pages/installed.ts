import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { ReactNative } from '@valenced/react'
import { catalog, listings } from '../data'
import { asset, h, icon } from '../shared'
import { available } from '../valenced'
import { groupTitle } from './rows'
import type { Hit, ListItem } from './rows'
import type { Ctx } from './use-browser'

export function SelectionBar(b: Ctx, allListed: boolean) {
	const { View } = ReactNative
	const { Button, Card, Stack, Text } = Design
	const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()
	if (!b.selecting) return null

	const count = Object.keys(b.selection).length
	return h(
		View,
		{ style: { paddingHorizontal: 12, paddingBottom: 12 + bottom } },
		h(
			Card,
			{ border: 'strong', style: { padding: 12 } },
			h(
				Stack,
				{ spacing: 8 },
				h(Text, { variant: 'text-md/semibold' }, `${count} selected`),
				b.selectionMode !== 'install'
					? [
							h(Button, {
								key: 'power',
								text:
									b.selectionMode === 'enabled' ? 'Disable all' : 'Enable all',
								variant: 'secondary',
								disabled: b.bulkBusy,
								onPress: () => b.toggleSelected(b.selectionMode === 'disabled'),
							}),
							h(Button, {
								key: 'remove',
								text: 'Uninstall all',
								variant: 'destructive',
								icon: asset('TrashIcon'),
								loading: b.bulkBusy,
								disabled: b.bulkBusy,
								onPress: b.uninstallSelected,
							}),
						]
					: h(Button, {
							text: 'Install all',
							variant: 'primary',
							icon: asset('DownloadIcon'),
							loading: b.bulkBusy,
							disabled: b.bulkBusy,
							onPress: b.installSelected,
						}),
				b.current
					? h(Button, {
							text: 'Select more from other repositories',
							variant: 'secondary',
							disabled: b.bulkBusy,
							onPress: b.showList,
						})
					: allListed
						? null
						: h(
								Text,
								{ variant: 'text-sm/medium', color: 'text-muted' },
								'Open another repository to add more plugins.',
							),
				h(Button, {
					text: 'Clear selection',
					variant: 'tertiary',
					disabled: b.bulkBusy,
					onPress: () => b.setSelection({}),
				}),
			),
		),
	)
}

export function InstalledPage(b: Ctx): ListItem[] {
	const { TableRow, Text } = Design
	const ids = [...(b.state?.installed.keys() ?? [])]
	const found: Hit[] = []
	const unlisted: string[] = []
	const firstListed = new Map<string, Hit>()
	for (const repo of catalog)
		for (const plugin of listings.get(repo.url)?.plugins ?? [])
			if (!firstListed.has(plugin.id))
				firstListed.set(plugin.id, { repo, plugin })
	for (const id of ids) {
		const preferred = catalog.find(repo => repo.url === available.get(id)?.repo)
		const plugin =
			preferred &&
			listings.get(preferred.url)?.plugins.find(listed => listed.id === id)
		const hit =
			preferred && plugin ? { repo: preferred, plugin } : firstListed.get(id)
		if (hit) found.push(hit)
		else unlisted.push(id)
	}
	const shown = found
		.filter(hit => b.pluginMatches(hit.plugin))
		.sort(
			(x, y) =>
				(b.installedSort === 'recent'
					? (b.installedAt[y.plugin.id] ?? 0) -
						(b.installedAt[x.plugin.id] ?? 0)
					: 0) || x.plugin.name.localeCompare(y.plugin.name),
		)
	const only = (key: string, element: unknown): ListItem[] => [
		{ key, element, gap: 0 },
	]
	if (!b.state)
		return only(
			'wait',
			h(
				Text,
				{ variant: 'text-md/medium', color: 'text-muted' },
				'Loading installed plugins...',
			),
		)
	if (!ids.length)
		return only(
			'none',
			h(
				Text,
				{ variant: 'text-md/medium', color: 'text-muted' },
				'Nothing is installed yet. Open Browse to find plugins.',
			),
		)
	if (b.needle && !shown.length) return only('nomatch', b.noMatches())

	const items: ListItem[] = [
		{
			key: 'count',
			element: h(
				Text,
				{ variant: 'text-md/semibold', color: 'text-muted' },
				`${shown.length} installed`,
			),
			gap: 0,
		},
	]
	for (const hit of shown)
		items.push({
			key: `${hit.repo.url}#${hit.plugin.id}`,
			element: b.pluginCard(hit.repo, hit.plugin),
			gap: 12,
		})
	if (!b.needle && unlisted.length) {
		items.push({
			key: 'title:unlisted',
			element: groupTitle('Not in a listed repository'),
			gap: 16,
		})
		unlisted.forEach((id, index) =>
			items.push({
				key: `unlisted:${id}`,
				element: h(TableRow, {
					label: id,
					subLabel: b.state?.installed.get(id)?.version,
					icon: icon('PuzzlePieceIcon'),
					start: index === 0,
					end: index === unlisted.length - 1,
				}),
				gap: index === 0 ? 8 : 0,
			}),
		)
	}
	return items
}
