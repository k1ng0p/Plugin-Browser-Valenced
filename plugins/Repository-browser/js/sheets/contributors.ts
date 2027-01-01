import { TableRowAssetIcon } from '@valenced/components'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { parsePluginContributor } from '@valenced/plugins/utils'
import { React, ReactNative } from '@valenced/react'
import { openUserProfile, parseAuthor } from '../data'
import { h } from '../shared'
import { formatLink, MAX_GROWING_TABS, pluralize } from './common'
import type { ListedPlugin } from '../shared'

const CONTRIBUTORS_SHEET = 'plugin-browser-contributors'

const MAX_SHOWN_ENTRIES = 5

const NAME_BREAK_LENGTH = 24

const NAME_MAX_LENGTH = 36

function ContributorEntries({
	contributor,
}: {
	contributor: {
		name: string
		ids: string[]
		links: { url: string; label?: string }[]
	}
}) {
	const { View, Linking } = ReactNative
	const { TableRow, TableRowGroup, Text } = Design
	const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()

	const ids = [...new Set(contributor.ids)].slice(0, MAX_SHOWN_ENTRIES)
	const links = [
		...new Map(
			contributor.links
				.filter(link => /^(https:|mailto:)/i.test(link.url))
				.map(link => [link.url, link]),
		).values(),
	].slice(0, MAX_SHOWN_ENTRIES)

	return h(
		View,
		{ style: { flex: 1, marginHorizontal: 16, paddingBottom: 16 + bottom } },
		ids.length || links.length
			? h(
					TableRowGroup,
					{ hasIcons: true, title: `Contacts for ${contributor.name}` },
					[
						...ids.map(id =>
							h(TableRow, {
								key: id,
								icon: h(TableRowAssetIcon, { name: 'ClydeIcon' }),
								label: 'Discord',
								subLabel: id,
								arrow: true,
								onPress: () => openUserProfile(id),
							}),
						),
						...links.map(({ url, label }) =>
							h(TableRow, {
								key: url,
								icon: h(TableRowAssetIcon, { name: 'LinkIcon' }),
								label: label ?? formatLink(url),
								subLabel: label ? formatLink(url) : undefined,
								arrow: true,
								onPress: () => Linking.openURL(url),
							}),
						),
					],
				)
			: h(
					Text,
					{ variant: 'text-md/medium', color: 'text-muted' },
					'No contact information.',
				),
	)
}

function ContactsSheet({ title, people }: { title: string; people: string[] }) {
	const { View } = ReactNative
	const {
		BottomSheet,
		SegmentedControlPages,
		Tabs,
		Text,
		useSegmentedControlState,
	} = Design
	const [pageWidth, setPageWidth] = React.useState(0)

	const items = React.useMemo(
		() =>
			people.map((raw, index) => {
				const contributor = parsePluginContributor(raw) ?? {
					name: parseAuthor(raw).name,
					ids: [],
					links: [],
				}
				return {
					id: String(index),
					label: contributor.name,
					page: h(ContributorEntries, { contributor }),
				}
			}),
		[people],
	)
	const state = useSegmentedControlState({ items, pageWidth })

	const header = h(
		View,
		{
			style: {
				flexDirection: 'row',
				marginHorizontal: 16,
				justifyContent: 'center',
			},
		},
		h(
			Text,
			{
				variant: 'redesign/heading-18/bold',
				color: 'mobile-text-heading-primary',
				accessibilityRole: 'header',
			},
			title,
		),
	)

	if (items.length === 1)
		return h(
			BottomSheet,
			{ scrollable: true, header },
			h(View, { style: { flex: 1, gap: 20, paddingTop: 8 } }, items[0].page),
		)

	return h(
		BottomSheet,
		{ scrollable: true, header },
		h(
			View,
			{
				style: { flex: 1, gap: 20, paddingTop: 8 },
				onLayout: (e: any) => setPageWidth(e.nativeEvent.layout.width),
			},
			h(View, null, h(Tabs, { state, grow: items.length <= MAX_GROWING_TABS })),
			h(SegmentedControlPages, { state }),
		),
	)
}

const openContacts = (title: string, people: string[]) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: ContactsSheet }),
		CONTRIBUTORS_SHEET,
		{ title, people },
		'stack',
	)

function PluginAuthor({
	pluginName,
	author,
}: {
	pluginName: string
	author: string
}) {
	const { Pressable } = ReactNative
	const { Text } = Design
	const parsed = parsePluginContributor(author)

	if (!parsed || !(parsed.ids.length || parsed.links.length)) {
		return h(
			Text,
			{
				color: 'text-subtle',
				style: { flexShrink: 1 },
				variant: 'heading-md/medium',
			},
			parsed?.name ?? parseAuthor(author).name,
		)
	}

	return h(
		Pressable,
		{
			accessibilityRole: 'button',
			accessibilityHint: 'Shows contacts of the author',
			android_ripple: { borderless: false },
			style: { flexShrink: 1 },
			onPress: () => openContacts(`Author of ${pluginName}`, [author]),
		},
		h(
			Text,
			{
				variant: 'heading-md/medium',
				style: { color: Tokens.default.colors.TEXT_BRAND, fontWeight: 'bold' },
			},
			parsed.name,
		),
	)
}

function PluginContributors({
	pluginName,
	contributors,
}: {
	pluginName: string
	contributors: string[]
}) {
	const { Pressable } = ReactNative
	const { Text } = Design

	const people = contributors.map(
		raw => parsePluginContributor(raw)?.name ?? parseAuthor(raw).name,
	)
	let names = ''
	let shown = 0
	while (shown < people.length) {
		const next = shown === 0 ? people[shown] : `${names}, ${people[shown]}`
		if (next.length <= NAME_BREAK_LENGTH) {
			names = next
			shown++
		} else {
			if (shown === people.length - 1 && next.length <= NAME_MAX_LENGTH) {
				names = next
				shown++
			}
			break
		}
	}
	const left = people.length - shown
	const text = names
		? `with ${names}${left ? `, ${pluralize(left, 'contributor')}` : ''}`
		: `with ${pluralize(people.length, 'contributor')}`

	return h(
		Pressable,
		{
			accessibilityRole: 'button',
			accessibilityHint: 'Shows contacts of the contributors',
			android_ripple: { borderless: false },
			style: { flexShrink: 1 },
			onPress: () =>
				openContacts(`Contributors of ${pluginName}`, contributors),
		},
		h(
			Text,
			{
				variant: 'text-sm/medium',
				style: { color: Tokens.default.colors.TEXT_BRAND },
			},
			text,
		),
	)
}

export function PluginByline({
	plugin,
	version,
}: {
	plugin: ListedPlugin
	version?: string
}) {
	const { Stack, Text } = Design
	return h(
		Stack,
		{ spacing: 2 },
		h(
			Stack,
			{
				direction: 'horizontal',
				spacing: 0,
				align: 'baseline',
				style: { flexWrap: 'wrap' },
			},
			h(Text, { color: 'text-subtle', variant: 'heading-md/medium' }, 'by '),
			h(PluginAuthor, { pluginName: plugin.name, author: plugin.author ?? '' }),
			version
				? h(
						Text,
						{ color: 'text-subtle', variant: 'heading-md/medium' },
						` \u2022 ${version}`,
					)
				: null,
		),
		plugin.contributors?.length
			? h(PluginContributors, {
					pluginName: plugin.name,
					contributors: plugin.contributors,
				})
			: null,
	)
}
