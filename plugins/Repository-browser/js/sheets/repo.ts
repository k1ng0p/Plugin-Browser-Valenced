import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { React } from '@valenced/react'
import {
	listings,
	setAlertDefault,
	setKindMuted,
	toggleHidden,
	togglePinned,
	useStore,
} from '../data'
import {
	ALERT_MODES,
	copyToClipboard,
	fail,
	h,
	hostOf,
	icon,
	tap,
} from '../shared'
import { AlertRadios, alertRow, RefPage } from './common'
import type { AlertMode, PluginKind, Repo } from '../shared'
import type { AlertProps } from './common'

const REPO_ALERTS_SHEET = 'plugin-browser-repo-alerts'

const ALERT_DEFAULT_SHEET = 'plugin-browser-alert-default'

const REPO_ACTIONS_SHEET = 'plugin-browser-repo-actions'

const HIDDEN_SHEET = 'plugin-browser-hidden-repos'

type RepoAlertsProps = {
	repo: Repo
	name: string
	kinds: { id: PluginKind; label: string }[]
	mode: AlertMode
	override: boolean
	fallback: AlertMode
	muted: PluginKind[]
}

function RepoAlertsSheet({
	repo,
	name,
	kinds,
	mode,
	override,
	fallback,
	muted,
}: RepoAlertsProps) {
	const {
		BottomSheet,
		BottomSheetTitleHeader,
		Stack,
		TableRowGroup,
		TableSwitchRow,
	} = Design
	const [off, setOff] = React.useState(muted)

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(BottomSheetTitleHeader, { title: `${name} notifications` }),
		},
		h(
			RefPage,
			{ empty: '' },
			h(
				Stack,
				{ spacing: 16 },
				h(AlertRadios, { repo, mode, override, fallback }),
				kinds.length > 1
					? h(
							TableRowGroup,
							{ title: 'Notify about' },
							kinds.map(kind =>
								h(TableSwitchRow, {
									key: kind.id,
									label: kind.label,
									value: !off.includes(kind.id),
									onValueChange: (value: boolean) => {
										setOff(
											value
												? off.filter(item => item !== kind.id)
												: [...off, kind.id],
										)
										setKindMuted(repo.url, kind.id, !value)
									},
								}),
							),
						)
					: null,
			),
		),
	)
}

function AlertDefaultSheet({ mode }: { mode: AlertMode }) {
	const { BottomSheet, BottomSheetTitleHeader, Stack, TableRadioGroup } = Design
	const [selected, setSelected] = React.useState(mode)

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(BottomSheetTitleHeader, { title: 'Notifications' }),
		},
		h(
			RefPage,
			{ empty: '' },
			h(
				Stack,
				{ spacing: 16 },
				h(
					TableRadioGroup,
					{
						description:
							'Choose what shows in the red count and on the tabs. A repository can replace this with its Alerts button.',
						value: selected,
						onChange: (value: AlertMode) => {
							setSelected(value)
							setAlertDefault(value)
						},
					},
					...(Object.entries(ALERT_MODES) as [AlertMode, string][]).map(
						([value, label]) => alertRow(value, label),
					),
				),
			),
		),
	)
}

type RepoActionsProps = AlertProps & {
	name: string
	pinned: boolean
	movable: boolean
}

function RepoActionsSheet({
	repo,
	name,
	pinned,
	movable,
	mode,
	override,
	fallback,
}: RepoActionsProps) {
	const {
		BottomSheet,
		BottomSheetTitleHeader,
		Stack,
		TableRow,
		TableRowGroup,
	} = Design
	const run = (change: (url: string) => Promise<unknown>, action: string) => {
		tap()
		ActionSheetActionCreators.hideActionSheet(REPO_ACTIONS_SHEET)
		change(repo.url).catch(error =>
			fail(error, action, [`Repository: ${repo.url}`]),
		)
	}
	const copy = (text: string) => {
		copyToClipboard(text)
		tap()
	}

	return h(
		BottomSheet,
		{ scrollable: true, header: h(BottomSheetTitleHeader, { title: name }) },
		h(
			RefPage,
			{ empty: '' },
			h(
				Stack,
				{ spacing: 16 },
				h(
					TableRowGroup,
					null,
					movable
						? h(TableRow, {
								label: pinned ? 'Unpin this repo' : 'Pin this repo',
								subLabel: pinned
									? 'Back to its place in the list'
									: 'Keep it near the top of the list',
								icon: icon('PinIcon'),
								onPress: () =>
									run(togglePinned, `${pinned ? 'unpin' : 'pin'} repository`),
							})
						: null,
					movable
						? h(TableRow, {
								label: 'Hide this repo',
								subLabel:
									'Bring it back from Hidden repositories in the settings',
								icon: icon('EyeSlashIcon'),
								onPress: () => run(toggleHidden, 'hide repository'),
							})
						: null,
					h(TableRow, {
						label: 'Copy repo link',
						subLabel: repo.url,
						icon: icon('LinkIcon'),
						onPress: () => copy(repo.url),
					}),
					repo.source
						? h(TableRow, {
								label: 'Copy source link',
								subLabel: repo.source,
								icon: icon('LinkIcon'),
								onPress: () => copy(repo.source as string),
							})
						: null,
				),
				h(AlertRadios, { repo, mode, override, fallback }),
			),
		),
	)
}

function HiddenSheet() {
	const {
		BottomSheet,
		BottomSheetTitleHeader,
		Stack,
		TableRow,
		TableRowGroup,
		Text,
	} = Design
	const hidden = useStore()?.hidden ?? []

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(BottomSheetTitleHeader, { title: 'Hidden repositories' }),
		},
		h(
			RefPage,
			{ empty: '' },
			h(
				Stack,
				{ spacing: 16 },
				hidden.length
					? h(
							TableRowGroup,
							null,
							hidden.map(url =>
								h(TableRow, {
									key: url,
									label: listings.get(url)?.name ?? hostOf(url),
									subLabel: url,
									trailing: h(
										Text,
										{ variant: 'text-sm/semibold', color: 'text-link' },
										'Unhide',
									),
									onPress: () =>
										toggleHidden(url).catch(error =>
											fail(error, 'unhide repository', [`Repository: ${url}`]),
										),
								}),
							),
						)
					: h(
							Text,
							{ variant: 'text-md/medium', color: 'text-muted' },
							'No hidden repositories.',
						),
			),
		),
	)
}

export const openAlertDefaultSheet = (mode: AlertMode) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: AlertDefaultSheet }),
		ALERT_DEFAULT_SHEET,
		{ mode },
	)

export const openRepoActionsSheet = (props: RepoActionsProps) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: RepoActionsSheet }),
		REPO_ACTIONS_SHEET,
		props,
	)

export const openHiddenSheet = () =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: HiddenSheet }),
		HIDDEN_SHEET,
		{},
	)

export const openRepoAlertsSheet = (props: RepoAlertsProps) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: RepoAlertsSheet }),
		REPO_ALERTS_SHEET,
		props,
	)
