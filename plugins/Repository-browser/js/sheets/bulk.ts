import { SheetHeader } from '@valenced/components'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { asset, formatBytes, h, icon } from '../shared'
import { pluralize, RefPage } from './common'
import type { BulkItem } from '../valenced'

const BULK_SHEET = 'plugin-browser-bulk-install'

type BulkProps = {
	items: BulkItem[]
	missing: string[]
	uninstall?: boolean
	warning?: string
	onResult: (confirmed: boolean) => void
}

function BulkInstallSheet({
	items,
	missing,
	uninstall,
	warning,
	onResult,
}: BulkProps) {
	const { View } = ReactNative
	const { BottomSheet, Button, TableRow, TableRowGroup, Text } = Design
	const settled = React.useRef(false)

	const finish = (confirmed: boolean) => {
		if (settled.current) return
		settled.current = true
		onResult(confirmed)
	}

	React.useEffect(() => () => finish(false), [])

	const groups = [...new Set(items.map(item => item.repoName))].sort((a, b) =>
		a.localeCompare(b),
	)
	const size = items.reduce((total, item) => total + (item.size ?? 0), 0)

	const header = h(
		View,
		{ style: { gap: 12, marginBottom: 8 } },
		h(SheetHeader, {
			title: `${uninstall ? 'Uninstall' : 'Install'} ${pluralize(items.length, 'plugin')}?`,
		}),
		h(
			View,
			{ style: { marginHorizontal: 16, gap: 8 } },
			h(Button, {
				text: uninstall ? 'Confirm uninstall all' : 'Confirm install all',
				variant: uninstall ? 'destructive' : 'primary',
				icon: asset(uninstall ? 'TrashIcon' : 'DownloadIcon'),
				onPress: () => {
					finish(true)
					ActionSheetActionCreators.hideActionSheet(BULK_SHEET)
				},
			}),
			size
				? h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-muted',
							style: { textAlign: 'center' },
						},
						`${formatBytes(size)} in total from ${pluralize(groups.length, 'repository').replace('repositorys', 'repositories')}`,
					)
				: null,
			missing.length
				? h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-feedback-warning',
							style: { textAlign: 'center' },
						},
						`Also adds to Valenced: ${missing.join(', ')}`,
					)
				: null,
			warning
				? h(
						Text,
						{
							variant: 'text-sm/medium',
							color: 'text-feedback-warning',
							style: { textAlign: 'center' },
						},
						warning,
					)
				: null,
		),
	)

	return h(
		BottomSheet,
		{ scrollable: true, header },
		h(
			RefPage,
			{ empty: 'Nothing selected.' },
			...groups.map(group =>
				h(
					View,
					{ key: group, style: { marginBottom: 16 } },
					h(
						TableRowGroup,
						{ hasIcons: true, title: group },
						items
							.filter(item => item.repoName === group)
							.map(item =>
								h(TableRow, {
									key: item.id,
									icon: icon(item.icon, 'PuzzlePieceIcon'),
									label: item.name,
									subLabel: [
										[
											item.version ? `v${item.version}` : null,
											item.size ? formatBytes(item.size) : null,
										]
											.filter(Boolean)
											.join(' \u2022 '),
										item.description,
									]
										.filter(Boolean)
										.join('\n'),
									subLabelLineClamp: 3,
								}),
							),
					),
				),
			),
		),
	)
}

export const openBulkUninstallSheet = (items: BulkItem[], warning?: string) =>
	new Promise<boolean>(done =>
		ActionSheetActionCreators.openLazy(
			Promise.resolve({ default: BulkInstallSheet }),
			BULK_SHEET,
			{ items, missing: [], uninstall: true, warning, onResult: done },
		),
	)

export const openBulkInstallSheet = (items: BulkItem[], missing: string[]) =>
	new Promise<boolean>(done =>
		ActionSheetActionCreators.openLazy(
			Promise.resolve({ default: BulkInstallSheet }),
			BULK_SHEET,
			{ items, missing, onResult: done },
		),
	)
