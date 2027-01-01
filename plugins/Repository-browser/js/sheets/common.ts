import { Tokens } from '@valenced/discord/common/tokens'
import { Design } from '@valenced/discord/design'
import { BottomSheet as Gorhom } from '@valenced/externals/gorhom'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { React, ReactNative } from '@valenced/react'
import { clearAlertMode, setAlertMode } from '../data'
import { ALERT_DETAILS, ALERT_MODES, asset, h, icon, native } from '../shared'
import type {
	AlertMode,
	ListedPlugin,
	PluginRef,
	Repo,
	RepoListing,
} from '../shared'

export const MAX_GROWING_TABS = 3

export const pluralize = (count: number, noun: string) =>
	`${count} ${noun}${count === 1 ? '' : 's'}`

export const formatRepository = (url: string, name?: string | null) =>
	name ? `${name} (${url})` : url

export const formatLink = (link: string) =>
	link.replace(/^(?:https?:\/\/|mailto:)/i, '').replace(/\/$/, '')

const pickChannel = (listing: RepoListing, preferred?: string) => {
	const names = Object.keys(listing.channels)
	if (preferred && preferred in listing.channels) return preferred
	if ('latest' in listing.channels) return 'latest'
	return names.sort((a, b) => a.localeCompare(b))[0] ?? 'latest'
}

export const versionOfChannel = (listing: RepoListing, channel: string) =>
	listing.channels[channel] ?? listing.order[0]

export function retarget(ref: PluginRef, listing: RepoListing): PluginRef {
	if (ref.type === 'channel')
		return { type: 'channel', channel: pickChannel(listing, ref.channel) }
	if (ref.version in listing.versions) return ref
	const version = versionOfChannel(listing, pickChannel(listing))
	return version
		? { type: 'version', version }
		: { type: 'channel', channel: pickChannel(listing) }
}

export async function findListing(
	repo: string,
	id: string,
	refresh = false,
): Promise<RepoListing | undefined> {
	if (!refresh) {
		try {
			const cached: RepoListing[] = await native(
				'valenced.plugins.repos.listPlugins',
				[repo],
			)
			return cached.find(listing => listing.id === id)
		} catch {}
	}
	await native('valenced.plugins.repos.refresh', [repo])
	const fresh: RepoListing[] = await native(
		'valenced.plugins.repos.listPlugins',
		[repo],
	)
	return fresh.find(listing => listing.id === id)
}

export function WarningNote({ text }: { text: string }) {
	const { Image, View } = ReactNative
	const { Text } = Design
	return h(
		View,
		{ style: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6 } },
		h(Image, {
			source: asset('WarningIcon'),
			style: {
				width: 16,
				height: 16,
				marginTop: 1,
				marginRight: 4,
				tintColor: Tokens.default.colors.TEXT_FEEDBACK_WARNING,
			},
		}),
		h(
			Text,
			{
				variant: 'text-sm/semibold',
				color: 'text-feedback-warning',
				style: { flex: 1 },
			},
			text,
		),
	)
}

export function RefPage({
	children,
	empty,
}: {
	children?: any
	empty: string
}) {
	const { Text } = Design
	const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()

	return h(
		Gorhom.BottomSheetScrollView,
		{
			style: { flex: 1 },
			contentContainerStyle: {
				marginHorizontal: 16,
				paddingBottom: 16 + bottom,
			},
		},
		children ||
			h(Text, { variant: 'text-md/medium', color: 'text-muted' }, empty),
	)
}

export const alertRow = (value: AlertMode | 'default', label: string) =>
	h(Design.TableRadioRow, {
		key: value,
		label,
		value,
		icon: icon(ALERT_DETAILS[value].icon),
		subLabel: ALERT_DETAILS[value].description,
	})

export type AlertProps = {
	repo: Repo
	mode: AlertMode
	override: boolean
	fallback: AlertMode
}

export function AlertRadios({ repo, mode, override, fallback }: AlertProps) {
	const { TableRadioGroup } = Design
	const [selected, setSelected] = React.useState<AlertMode | 'default'>(
		override ? mode : 'default',
	)

	return h(
		TableRadioGroup,
		{
			title: 'Notifications',
			description:
				'Choose what this repository adds to the red count. This replaces the default from the settings.',
			value: selected,
			onChange: (value: AlertMode | 'default') => {
				setSelected(value)
				if (value === 'default') clearAlertMode(repo.url)
				else setAlertMode(repo.url, value)
			},
		},
		alertRow('default', `Use default (${ALERT_MODES[fallback]})`),
		...(Object.entries(ALERT_MODES) as [AlertMode, string][]).map(
			([value, label]) => alertRow(value, label),
		),
	)
}

export type FeedItem = {
	repo: Repo
	plugin: ListedPlugin
	at: number
	from?: string
	to?: string
}

export type UpdateItem = {
	repo: Repo
	plugin: ListedPlugin
	from: string
	to: string
}
