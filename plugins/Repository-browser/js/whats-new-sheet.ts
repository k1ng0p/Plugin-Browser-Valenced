import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { ReactNative } from '@valenced/react'
import { Badge, NEW_KIND_TONES, NEW_REPO_TONE } from './components'
import { ago, h, icon, KINDS, WHATS_NEW_SHEET } from './shared'
import { RefPage } from './sheets/common'
import type { ListedPlugin, PluginKind, Repo } from './shared'

export type NewItem = {
	repo: Repo
	plugin: ListedPlugin
	repoName: string
	kind: PluginKind
	at: number
}
type Props = {
	repos: { repo: Repo; name: string }[]
	items: NewItem[]
	onRepo: (repo: Repo) => void
	onItem: (item: NewItem) => void
	onClear: () => void
}

function WhatsNewSheet({ repos, items, onRepo, onItem, onClear }: Props) {
	const { View } = ReactNative
	const {
		BottomSheet,
		BottomSheetTitleHeader,
		Button,
		Stack,
		TableRow,
		TableRowGroup,
		Text,
	} = Design
	const close = () => ActionSheetActionCreators.hideActionSheet(WHATS_NEW_SHEET)
	const byRepo = new Map<string, NewItem[]>()
	for (const item of items)
		byRepo.set(item.repo.url, [...(byRepo.get(item.repo.url) ?? []), item])
	const badged = (text: string, badge: unknown) =>
		h(
			View,
			null,
			h(
				Text,
				{ variant: 'text-sm/medium', color: 'text-muted', numberOfLines: 2 },
				text,
			),
			h(View, { style: { flexDirection: 'row', marginTop: 4 } }, badge),
		)

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(BottomSheetTitleHeader, { title: "What's new" }),
		},
		h(
			RefPage,
			{ empty: 'Nothing new right now.' },
			repos.length || items.length
				? h(
						Stack,
						{ spacing: 16 },
						h(Button, {
							text: 'Clear all',
							variant: 'secondary',
							onPress: () => {
								close()
								onClear()
							},
						}),
						repos.length
							? h(
									TableRowGroup,
									{ title: 'New repositories' },
									repos.map(({ repo, name }) =>
										h(TableRow, {
											key: repo.url,
											icon: icon('StarIcon'),
											label: name,
											subLabel: badged(
												'Added to the repository list',
												h(Badge, { label: 'New repo', tone: NEW_REPO_TONE }),
											),
											arrow: true,
											onPress: () => {
												close()
												onRepo(repo)
											},
										}),
									),
								)
							: null,
						...[...byRepo].map(([url, group]) =>
							h(
								TableRowGroup,
								{ key: url, title: `New in ${group[0].repoName}` },
								group.map(item =>
									h(TableRow, {
										key: item.plugin.id,
										icon: icon(item.plugin.icon, 'PuzzlePieceIcon'),
										label: item.plugin.name,
										subLabel: badged(
											ago(item.at),
											h(Badge, {
												label: `New ${KINDS.find(kind => kind.id === item.kind)
													?.label.slice(0, -1)
													.toLowerCase()}`,
												tone: NEW_KIND_TONES[item.kind],
											}),
										),
										arrow: true,
										onPress: () => {
											onItem(item)
										},
									}),
								),
							),
						),
					)
				: null,
		),
	)
}

export const openWhatsNewSheet = (props: Props) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: WhatsNewSheet }),
		WHATS_NEW_SHEET,
		props,
	)
