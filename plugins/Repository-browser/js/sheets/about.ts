import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { openUserProfile } from '../data'
import { copyToClipboard, h, icon, OWNER_ID, SOURCE_URL, tap } from '../shared'
import { RefPage } from './common'

const ABOUT_SHEET = 'plugin-browser-about'

type AboutProps = {
	name: string
	avatar: ReturnType<typeof h>
	overview: () => { stats: { label: string; value: number }[]; loading: number }
}

function AboutSheet({ name, avatar, overview }: AboutProps) {
	const { Linking, View } = ReactNative
	const {
		BottomSheet,
		BottomSheetTitleHeader,
		Button,
		Card,
		Stack,
		TableRow,
		TableRowGroup,
		Text,
	} = Design
	const [, redraw] = React.useReducer((count: number) => count + 1, 0)
	React.useEffect(() => {
		const timer = setInterval(redraw, 1000)
		return () => clearInterval(timer)
	}, [])
	const { stats, loading } = overview()

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(BottomSheetTitleHeader, { title: 'Plugin Browser' }),
		},
		h(
			RefPage,
			{ empty: '' },
			h(
				Stack,
				{ spacing: 16 },
				h(
					TableRowGroup,
					null,
					h(TableRow, {
						label: name,
						subLabel: 'Author',
						icon: avatar,
						arrow: true,
						onPress: () => openUserProfile(OWNER_ID),
					}),
					h(TableRow, {
						label: 'Source',
						subLabel: SOURCE_URL,
						subLabelLineClamp: 3,
						icon: icon('PaperIcon'),
						arrow: true,
						onPress: () => Linking.openURL(SOURCE_URL),
					}),
				),
				h(
					Card,
					{ border: 'strong', style: { padding: 16 } },
					h(
						Text,
						{ variant: 'heading-md/semibold', style: { marginBottom: 12 } },
						'Overview',
					),
					h(
						View,
						{ style: { gap: 16 } },
						[0, 3].map(start =>
							h(
								View,
								{ key: start, style: { flexDirection: 'row' } },
								[0, 1, 2].map(offset => {
									const item = stats[start + offset]
									return h(
										View,
										{ key: offset, style: { flex: 1, alignItems: 'center' } },
										item
											? h(
													Text,
													{ variant: 'heading-lg/semibold' },
													String(item.value),
												)
											: null,
										item
											? h(
													Text,
													{ variant: 'text-xs/medium', color: 'text-muted' },
													item.label,
												)
											: null,
									)
								}),
							),
						),
					),
					loading
						? h(
								Text,
								{
									variant: 'text-xs/medium',
									color: 'text-muted',
									style: { marginTop: 12, textAlign: 'center' },
								},
								`Loading ${loading} more...`,
							)
						: null,
				),
				h(
					Card,
					{ border: 'strong', style: { padding: 16 } },
					h(
						Text,
						{ variant: 'heading-md/semibold' },
						'Want your repo in the list?',
					),
					h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-muted',
							style: { marginTop: 2 },
						},
						"Send me the link on Discord and I'll add it.",
					),
					h(
						View,
						{ style: { flexDirection: 'row', gap: 8, marginTop: 12 } },
						h(
							View,
							{ style: { flex: 1 } },
							h(Button, {
								text: 'Message me',
								variant: 'primary',
								onPress: () => openUserProfile(OWNER_ID),
							}),
						),
						h(
							View,
							{ style: { flex: 1 } },
							h(Button, {
								text: 'Copy ID',
								variant: 'secondary',
								onPress: () => {
									copyToClipboard(OWNER_ID)
									tap()
								},
							}),
						),
					),
				),
			),
		),
	)
}

export const openAboutSheet = (props: AboutProps) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: AboutSheet }),
		ABOUT_SHEET,
		props,
	)
