import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import { Badge, NEW_ITEM_TONE, NEW_REPO_TONE } from './components'
import { ago, h, icon } from './shared'
import { RefPage } from './sheets'
import type { ListedPlugin, Repo } from './shared'

const WHATS_NEW_SHEET = 'plugin-browser-whats-new'

export type NewItem = { repo: Repo; plugin: ListedPlugin; repoName: string; kind: string; at: number }
type Props = { repos: { repo: Repo; name: string }[]; items: NewItem[]; onRepo: (repo: Repo) => void; onItem: (item: NewItem) => void; onClear: () => void }

function WhatsNewSheet({ repos, items, onRepo, onItem, onClear }: Props) {
	const { View } = ReactNative
	const { BottomSheet, BottomSheetTitleHeader, Button, Stack, TableRow, TableRowGroup, Text } = Design
	const close = () => ActionSheetActionCreators.hideActionSheet(WHATS_NEW_SHEET)
	const badged = (text: string, badge: unknown) =>
		h(View, null, h(Text, { variant: 'text-sm/medium', color: 'text-muted', numberOfLines: 2 }, text), h(View, { style: { flexDirection: 'row', marginTop: 4 } }, badge))

	return h(
		BottomSheet,
		{ scrollable: true, header: h(BottomSheetTitleHeader, { title: "What's new" }) },
		h(
			RefPage,
			{ empty: 'Nothing new right now.' },
			repos.length || items.length
				? h(
						Stack,
						{ spacing: 16 },
						repos.length
							? h(
									TableRowGroup,
									{ title: 'New repositories' },
									repos.map(({ repo, name }) =>
										h(TableRow, {
											key: repo.url,
											icon: icon('StarIcon'),
											label: name,
											subLabel: badged('Added to the repository list', h(Badge, { label: 'New repo', tone: NEW_REPO_TONE })),
											arrow: true,
											onPress: () => {
												close()
												onRepo(repo)
											},
										}),
									),
								)
							: null,
						items.length
							? h(
									TableRowGroup,
									{ title: 'New in your repositories' },
									items.map(item =>
										h(TableRow, {
											key: `${item.repo.url}#${item.plugin.id}`,
											icon: icon(item.plugin.icon, 'PuzzlePieceIcon'),
											label: item.plugin.name,
											subLabel: badged(`${item.repoName} \u2022 ${ago(item.at)}`, h(Badge, { label: `New ${item.kind}`, tone: NEW_ITEM_TONE })),
											arrow: true,
											onPress: () => {
												close()
												onItem(item)
											},
										}),
									),
								)
							: null,
						h(Button, {
							text: 'Clear all',
							variant: 'secondary',
							onPress: () => {
								close()
								onClear()
							},
						}),
					)
				: null,
		),
	)
}

export const openWhatsNewSheet = (props: Props) => ActionSheetActionCreators.openLazy(Promise.resolve({ default: WhatsNewSheet }), WHATS_NEW_SHEET, props)
