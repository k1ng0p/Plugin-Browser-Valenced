import { SheetHeader } from '@valenced/components'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { catalog, listings } from '../data'
import { asset, fail, formatBytes, h } from '../shared'
import { findListing, RefPage } from './common'
import type { PluginRef, RepoListing } from '../shared'

const PICKER_SHEET = 'plugin-browser-ref-picker'

const REPO_SHEET = 'plugin-browser-repo-picker'

type RefPickerProps = {
	id: string
	repo: string
	pluginRef: PluginRef
	onSelect: (ref: PluginRef) => Promise<boolean> | boolean
}

function RefPickerSheet({ id, repo, pluginRef, onSelect }: RefPickerProps) {
	const { View } = ReactNative
	const {
		BottomSheet,
		Button,
		SegmentedControlPages,
		TableRadioGroup,
		TableRadioRow,
		Tabs,
		useSegmentedControlState,
	} = Design
	const [selected, setSelected] = React.useState(pluginRef)
	const [listing, setListing] = React.useState<RepoListing | null | undefined>()
	const [loading, setLoading] = React.useState(false)
	const [pageWidth, setPageWidth] = React.useState(0)
	const busy = React.useRef(false)

	const load = React.useCallback(
		async (refresh: boolean) => {
			setLoading(true)
			try {
				setListing((await findListing(repo, id, refresh)) ?? null)
			} catch (e) {
				fail(e, `load ${id}`, [`Plugin: ${id}`])
				if (!refresh) setListing(null)
			} finally {
				setLoading(false)
			}
		},
		[repo, id],
	)

	React.useEffect(() => {
		load(false)
	}, [load])

	const items = React.useMemo(() => {
		if (!listing) return []

		const select = (ref: PluginRef) => {
			if (busy.current) return
			busy.current = true
			Promise.resolve(onSelect(ref))
				.then(picked => {
					if (picked) setSelected(ref)
				})
				.finally(() => {
					busy.current = false
				})
		}

		const channels = Object.keys(listing.channels)
		const versions = listing.order

		return [
			{
				id: 'channels',
				label: 'Channels',
				count: channels.length,
				page: h(
					RefPage,
					{ empty: 'No channels in this repository.' },
					channels.length > 0 &&
						h(
							TableRadioGroup,
							{
								title: 'Follow a channel',
								description:
									'Updates install automatically as the channel moves.',
								value: selected.type === 'channel' ? selected.channel : null,
								onChange: (channel: string | null) => {
									if (
										channel &&
										!(
											selected.type === 'channel' &&
											selected.channel === channel
										)
									)
										select({ type: 'channel', channel })
								},
							},
							...Object.entries(listing.channels).map(([channel, version]) =>
								h(TableRadioRow, {
									key: channel,
									label: channel,
									subLabel: `v${version}`,
									value: channel,
								}),
							),
						),
				),
			},
			{
				id: 'versions',
				label: 'Versions',
				count: versions.length,
				page: h(
					RefPage,
					{ empty: 'No versions in this repository.' },
					versions.length > 0 &&
						h(
							TableRadioGroup,
							{
								title: 'Stay on a version',
								description: 'Pauses updates for this plugin.',
								value: selected.type === 'version' ? selected.version : null,
								onChange: (version: string | null) => {
									if (
										version &&
										!(
											selected.type === 'version' &&
											selected.version === version
										)
									)
										select({ type: 'version', version })
								},
							},
							...versions.map(version => {
								const channels = Object.entries(listing.channels)
									.filter(([, target]) => target === version)
									.map(([channel]) => channel)
								return h(TableRadioRow, {
									key: version,
									label: `v${version}`,
									subLabel: [
										...channels,
										formatBytes(listing.versions[version].size),
									].join(' \u2022 '),
									value: version,
								})
							}),
						),
				),
			},
		]
	}, [listing, selected, onSelect])

	const state = useSegmentedControlState({
		items,
		pageWidth,
		defaultIndex: selected.type === 'version' ? 1 : 0,
	})

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(SheetHeader, {
				title: 'Select a channel or version',
				action: h(Button, {
					size: 'sm',
					variant: 'secondary',
					icon: asset('RetryIcon'),
					text: 'Refresh',
					loading,
					disabled: loading,
					onPress: () => load(true),
				}),
			}),
		},
		items.length
			? h(
					View,
					{
						style: { flex: 1, gap: 20, paddingTop: 8 },
						onLayout: (e: any) => setPageWidth(e.nativeEvent.layout.width),
					},
					h(View, null, h(Tabs, { state })),
					h(SegmentedControlPages, { state }),
				)
			: listing === null &&
					h(RefPage, {
						empty: 'This repository no longer serves this plugin.',
					}),
	)
}

type RepoPickerProps = {
	id: string
	name: string
	repo: string | null
	onSelect: (url: string) => Promise<boolean> | boolean
}

function RepoPickerSheet({ id, name, repo, onSelect }: RepoPickerProps) {
	const { BottomSheet, TableRadioGroup, TableRadioRow } = Design
	const [selected, setSelected] = React.useState(repo)
	const offers = catalog.filter(item =>
		listings.get(item.url)?.plugins.some(plugin => plugin.id === id),
	)

	return h(
		BottomSheet,
		{
			scrollable: true,
			header: h(SheetHeader, { title: `Repositories offering ${name}` }),
		},
		h(
			RefPage,
			{ empty: 'No other repository offers this plugin.' },
			offers.length > 0 &&
				h(
					TableRadioGroup,
					{
						title: 'Repository',
						value: selected,
						onChange: (url: string | null) => {
							if (!url || url === selected) return
							Promise.resolve(onSelect(url)).then(picked => {
								if (picked) setSelected(url)
							})
						},
					},
					...offers.map(item =>
						h(TableRadioRow, {
							key: item.url,
							label: listings.get(item.url)?.name ?? item.url,
							subLabel: listings.get(item.url)?.name ? item.url : undefined,
							value: item.url,
						}),
					),
				),
		),
	)
}

export const openRefPicker = (props: RefPickerProps) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: RefPickerSheet }),
		PICKER_SHEET,
		props,
		'stack',
	)

export const openRepoPicker = (props: RepoPickerProps) =>
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: RepoPickerSheet }),
		REPO_SHEET,
		props,
		'stack',
	)
