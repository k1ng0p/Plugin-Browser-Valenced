import { FormSwitch, TableRowAssetIcon } from '@valenced/components'
import { ActionSheetActionCreators } from '@valenced/discord/actions'
import { Design } from '@valenced/discord/design'
import { React, ReactNative } from '@valenced/react'
import { lookupGeneratedIconComponent } from '@valenced/utils/discord'
import {
	catalog,
	dependentsOf,
	isLegacy,
	listings,
	missingDependencies,
} from '../data'
import { badgeFor } from '../duplicates'
import { openDuplicatesSheet, relatedOf } from '../duplicates-sheet'
import { scanOnePlugin } from '../scan-sheet'
import {
	asset,
	compatibilityWarning,
	copyToClipboard,
	fail,
	h,
	hostOf,
	ICON_INDENT,
	icon,
	iconSlot,
	isBuiltIn,
	reportError,
	slash,
	WHATS_NEW_SHEET,
} from '../shared'
import {
	addRepo,
	available,
	blocked,
	checkInstall,
	install,
	openPluginSettings,
	pendingReload,
	readState,
	setHeld,
	toggle,
	uninstall,
	updatePlugins,
} from '../valenced'
import {
	findListing,
	formatRepository,
	pluralize,
	retarget,
	versionOfChannel,
	WarningNote,
} from './common'
import { PluginByline } from './contributors'
import { openRefPicker, openRepoPicker } from './pickers'
import type { ListedPlugin, PluginRef, Repo, RepoListing } from '../shared'
import type { ValencedState } from '../valenced'

const PLUGIN_SHEET = 'plugin-browser-plugin-sheet'

type SheetProps = {
	repo: Repo
	plugin: ListedPlugin
	onChange: () => void
	onRepo?: (repo: Repo) => void
}

function PluginSheet({
	repo: initialRepo,
	plugin,
	onChange,
	onRepo,
}: SheetProps) {
	const { View } = ReactNative
	const {
		ActionSheet,
		Button,
		IconButton,
		Stack,
		TableRow,
		TableRowGroup,
		TableSwitchRow,
		Text,
	} = Design
	const { id, name } = plugin

	const [state, setState] = React.useState<ValencedState | null>(null)
	const [repo, setRepo] = React.useState(initialRepo)
	const [scanning, setScanning] = React.useState(false)
	const [ref, setRef] = React.useState<PluginRef>({
		type: 'channel',
		channel: 'latest',
	})
	const [listing, setListing] = React.useState<RepoListing | null>(null)
	const [enabledNow, setEnabledNow] = React.useState<boolean | null>(null)
	const [busy, setBusy] = React.useState(false)
	const [blockReason, setBlockReason] = React.useState<string | null>(null)

	const refresh = React.useCallback(
		() =>
			readState()
				.then(next => {
					setState(next)
					setEnabledNow(null)
				})
				.catch(error => reportError(error, 'read Valenced state')),
		[],
	)

	React.useEffect(() => {
		refresh()
	}, [])

	const installed = state?.installed.get(id)
	const source = installed?.source ?? null
	const entry =
		state?.repos.find(
			item => !item.internal && slash(item.url) === slash(repo.url),
		) ?? (isBuiltIn(repo.url) ? { url: repo.url, enabled: true } : undefined)
	const enabled = enabledNow ?? state?.enabled[id]?.enabled ?? false
	const reloadPending =
		pendingReload.has(id) || !!state?.enabled[id]?.pendingReload
	const update = available.get(id)
	const outdated =
		!!installed && update?.repo === source?.repo && !pendingReload.has(id)

	React.useEffect(() => {
		if (!state || installed) return
		findListing(repo.url, id)
			.then(found => setListing(found ?? null))
			.catch(error => reportError(error, 'find the plugin listing'))
	}, [state === null, repo.url])

	React.useEffect(() => {
		setBlockReason(null)
		if (!state || installed || !entry?.enabled || isLegacy(plugin)) return
		let cancelled = false
		checkInstall(repo.url, plugin, ref).then(reason => {
			if (!cancelled) setBlockReason(reason)
		})
		return () => {
			cancelled = true
		}
	}, [state === null, !!installed, entry?.enabled, repo.url, ref])

	const close = () => ActionSheetActionCreators.hideActionSheet(PLUGIN_SHEET)
	const changed = () => {
		refresh()
		onChange()
	}

	const installedRef: PluginRef = source?.held
		? { type: 'version', version: installed!.version }
		: { type: 'channel', channel: source?.channel ?? 'latest' }
	const currentRef = installed ? installedRef : ref
	const versionText = installed
		? installed.version
		: currentRef.type === 'version'
			? currentRef.version
			: ((listing && versionOfChannel(listing, currentRef.channel)) ??
				plugin.version ??
				'')

	const byline = h(PluginByline, {
		plugin,
		version: versionText ? `v${versionText}` : undefined,
	})
	const warning =
		[
			compatibilityWarning(plugin, state?.discord, blocked.get(id)?.text),
			...missingDependencies(plugin, state?.installed),
			blockReason && `Can't be installed: ${blockReason}`,
		]
			.filter(Boolean)
			.join('\n') || undefined

	const switchOrInstall = installed
		? h(FormSwitch, {
				value: enabled,
				disabled: reloadPending,
				onValueChange: (value: boolean) =>
					toggle(id, value, name).then(
						done => done && (setEnabledNow(value), changed()),
					),
			})
		: h(Button, {
				size: 'sm',
				text: entry?.enabled ? 'Install' : entry ? 'Enable repo' : 'Add repo',
				icon: asset('DownloadIcon'),
				loading: busy,
				disabled: !!blockReason || isLegacy(plugin),
				onPress: async () => {
					setBusy(true)
					try {
						if (entry?.enabled) {
							if (await install(repo.url, plugin, ref)) {
								close()
								onChange()
							}
						} else {
							const added = await addRepo(repo.url).catch(error => {
								fail(error, 'add repository', [`Repository: ${repo.url}`])
								return false
							})
							if (added) {
								await refresh()
								onChange()
							}
						}
					} finally {
						setBusy(false)
					}
				},
			})

	const info = h(
		Stack,
		{ spacing: 6 },
		h(
			Stack,
			{ direction: 'horizontal', style: { alignItems: 'center' } },
			h(
				View,
				{ style: { flexDirection: 'row', alignItems: 'center', flex: 1 } },
				iconSlot(icon(plugin.icon, 'PuzzlePieceIcon')),
				h(
					Text,
					{
						variant: 'heading-lg/semibold',
						color: 'text-strong',
						style: { flex: 1 },
					},
					name,
				),
			),
			switchOrInstall,
		),
		h(
			Stack,
			{ spacing: 4, style: { paddingLeft: ICON_INDENT } },
			byline,
			plugin.description
				? h(Text, { variant: 'text-md/medium' }, plugin.description)
				: null,
			warning ? h(WarningNote, { text: warning }) : null,
		),
	)

	const actions = installed
		? h(
				Stack,
				{
					direction: 'horizontal',
					justify: 'space-around',
					style: { paddingHorizontal: 8, paddingVertical: 16 },
				},
				installed.settings
					? h(IconButton, {
							variant: 'secondary',
							size: 'lg',
							icon: asset('SettingsIcon'),
							label: 'Settings',
							onPress: () => {
								openPluginSettings(id, name)
								close()
								ActionSheetActionCreators.hideActionSheet(WHATS_NEW_SHEET)
							},
						})
					: null,
				h(IconButton, {
					variant: 'destructive',
					size: 'lg',
					icon: asset('TrashIcon'),
					label: 'Uninstall',
					onPress: () =>
						uninstall(plugin, dependentsOf(id, state!.installed)).then(done => {
							if (done) {
								close()
								onChange()
							}
						}),
				}),
			)
		: null

	const repoUrl = installed ? source?.repo : repo.url
	const repoName = repoUrl ? listings.get(repoUrl)?.name : null
	const offers = catalog.filter(item =>
		listings.get(item.url)?.plugins.some(other => other.id === id),
	)
	const canPickRepo = !installed || !!source?.repo

	const repositoryRow = h(TableRow, {
		icon: h(TableRowAssetIcon, { name: 'GlobeEarthIcon' }),
		label: 'Repository',
		subLabel: repoUrl ? formatRepository(repoUrl, repoName) : 'Sideloaded',
		arrow: canPickRepo && offers.length > 1,
		onPress:
			canPickRepo && offers.length > 1
				? () =>
						openRepoPicker({
							id,
							name,
							repo: repoUrl ?? null,
							onSelect: async url => {
								if (!installed) {
									const next = catalog.find(item => item.url === url)
									if (!next) return false
									setRepo(next)
									setListing(null)
									const found = await findListing(url, id).catch(
										() => undefined,
									)
									if (found) setRef(previous => retarget(previous, found))
									return true
								}
								const found = await findListing(url, id).catch(() => undefined)
								const done = await install(
									url,
									plugin,
									found ? retarget(installedRef, found) : installedRef,
								)
								if (done) changed()
								return done
							},
						})
				: undefined,
	})

	const refRow = h(TableRow, {
		icon: h(TableRowAssetIcon, { name: 'LocationIcon' }),
		label: currentRef.type === 'channel' ? 'Channel' : 'Version',
		subLabel:
			currentRef.type === 'channel'
				? `${currentRef.channel} \u2022 v${versionText}`
				: `${source?.held ? 'Pinned \u2022 ' : ''}v${versionText}`,
		arrow: !!repoUrl,
		onPress: repoUrl
			? () =>
					openRefPicker({
						id,
						repo: repoUrl,
						pluginRef: currentRef,
						onSelect: async picked => {
							if (!installed) {
								setRef(picked)
								return true
							}
							const done = await install(repoUrl, plugin, picked)
							if (done) changed()
							return done
						},
					})
			: undefined,
	})

	const goToRepo = onRepo
		? h(
				TableRowGroup,
				{ hasIcons: true },
				h(TableRow, {
					icon: h(TableRowAssetIcon, { name: 'GlobeEarthIcon' }),
					label: 'Go to repository',
					subLabel: `Check ${listings.get(initialRepo.url)?.name ?? hostOf(initialRepo.url)} and its other plugins`,
					arrow: true,
					onPress: () => {
						close()
						ActionSheetActionCreators.hideActionSheet(WHATS_NEW_SHEET)
						onRepo(initialRepo)
					},
				}),
			)
		: null

	const updates = installed
		? h(
				TableRowGroup,
				{ title: 'Updates' },
				outdated
					? h(TableRow, {
							icon: h(TableRowAssetIcon, { name: 'DownloadIcon' }),
							label: 'Update available',
							subLabel: `v${update!.installed} to v${update!.available}`,
							arrow: true,
							onPress: () =>
								updatePlugins([
									{
										id,
										name,
										installed: update!.installed,
										available: update!.available,
										channel: update!.channel,
										repo: update!.repo,
									},
								]).then(done => done && changed()),
						})
					: null,
				h(TableSwitchRow, {
					icon: h(TableRowAssetIcon, {
						IconComponent: lookupGeneratedIconComponent('RefreshIcon'),
					}),
					label: 'Pin version',
					subLabel: source?.held
						? h(
								Text,
								{ color: 'text-feedback-critical', variant: 'text-xs/medium' },
								`Other plugins won't be able to update if they need a newer version of ${name}`,
							)
						: `Stay on v${versionText} and skip updates`,
					value: !!source?.held,
					disabled: !source,
					onValueChange: (value: boolean) => {
						setHeld(id, value)
							.then(changed)
							.catch(error =>
								fail(error, `${value ? 'pin' : 'unpin'} ${name}`, [
									`${name} (${id})`,
								]),
							)
					},
				}),
				repositoryRow,
				refRow,
			)
		: h(
				TableRowGroup,
				{ hasIcons: true, title: 'Source' },
				repositoryRow,
				refRow,
			)

	const requires = (plugin.requires ?? []).filter(
		entry => !entry.endsWith('(optional)'),
	)
	const dependents = installed && state ? dependentsOf(id, state.installed) : []

	const { same, similar } = relatedOf(initialRepo.url, plugin)
	const sameElsewhere =
		same.length || similar.length
			? h(
					TableRowGroup,
					{
						hasIcons: true,
						title: same.length ? 'Same plugin elsewhere' : 'Similar plugins',
					},
					h(TableRow, {
						icon: h(TableRowAssetIcon, { name: 'ListBulletsIcon' }),
						label: same.length
							? `Also on ${same.length} other ${same.length === 1 ? 'repository' : 'repositories'}`
							: `${similar.length} similar ${similar.length === 1 ? 'plugin' : 'plugins'}: ${similar[0].plugin.name}`,
						subLabel:
							same.length &&
							badgeFor(
								plugin,
								same,
								url => listings.get(url)?.name ?? hostOf(url),
							).kind === 'older'
								? 'A newer version exists, tap to see the differences'
								: 'Tap to see the differences and compare the code',
						arrow: true,
						onPress: () => openDuplicatesSheet({ repo: initialRepo, plugin }),
					}),
				)
			: null

	const security = h(
		TableRowGroup,
		{ hasIcons: true, title: 'Security' },
		h(TableRow, {
			icon: icon('ShieldIcon'),
			label: scanning ? 'Scanning...' : 'Scan for malware',
			subLabel: 'Checks the code of this plugin before you install it',
			arrow: !scanning,
			onPress: scanning
				? undefined
				: async () => {
						setScanning(true)
						try {
							await scanOnePlugin(initialRepo.url, plugin)
						} finally {
							setScanning(false)
						}
					},
		}),
	)

	const advanced = h(
		TableRowGroup,
		{ hasIcons: true, title: 'Advanced' },
		h(TableRow, {
			icon: h(TableRowAssetIcon, { name: 'IdIcon' }),
			label: 'ID',
			subLabel: id,
			onPress: () => copyToClipboard(id),
		}),
		requires.length
			? h(TableRow, {
					icon: h(TableRowAssetIcon, { name: 'ListBulletsIcon' }),
					label: 'Dependencies',
					subLabel: `${name} depends on ${pluralize(requires.length, 'other plugin')}\n${requires.join('\n')}`,
					subLabelLineClamp: 6,
				})
			: null,
		dependents.length
			? h(TableRow, {
					icon: h(TableRowAssetIcon, { name: 'ListBulletsIcon' }),
					label: 'Dependents',
					subLabel: `${pluralize(dependents.length, 'other plugin')} depend on ${name}\n${dependents.join('\n')}`,
					subLabelLineClamp: 6,
				})
			: null,
	)

	return h(
		ActionSheet,
		null,
		h(
			Stack,
			{ spacing: 24, style: { paddingTop: 8 } },
			info,
			actions,
			goToRepo,
			updates,
			sameElsewhere,
			security,
			advanced,
		),
	)
}

export function openPluginSheet(props: SheetProps, stacking?: 'stack') {
	ActionSheetActionCreators.openLazy(
		Promise.resolve({ default: PluginSheet }),
		PLUGIN_SHEET,
		props,
		stacking,
	)
}
