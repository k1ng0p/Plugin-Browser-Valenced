import { FormSwitch, SearchInput } from '@valenced/components'
import { Design } from '@valenced/discord/design'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { React, ReactNative } from '@valenced/react'
import { PluginCard, RepoAvatar } from '../components'
import {
	allowLarge,
	catalog,
	checkUpdates,
	dependentsOf,
	discordUser,
	freshAvatarEpoch,
	isLegacy,
	listings,
	missingDependencies,
	modeOf,
	save,
	showFirstRunWarning,
	stampInstalled,
	useStore,
} from '../data'
import { duplicateBadge, onBadgesReady } from '../duplicates-sheet'
import {
	lastAllScan,
	lastScan,
	scanAllRepositories,
	scanRepository,
} from '../scan'
import { openAllScanSheet, openScanSheet } from '../scan-sheet'
import {
	asset,
	COMMUNITY_REPO,
	compatibilityWarning,
	confirm,
	fail,
	h,
	INSTALLED_SORTS,
	icon,
	inform,
	isBuiltIn,
	KINDS,
	kindOf,
	modal,
	OWNER_ID,
	OWNER_REPO,
	PAGE_SIZE,
	reportError,
	SELF_ID,
	SORTS,
	SOURCE_URL,
	setHaptics,
	slash,
	tap,
} from '../shared'
import { openAboutSheet } from '../sheets/about'
import { openBulkInstallSheet, openBulkUninstallSheet } from '../sheets/bulk'
import { openPluginSheet } from '../sheets/plugin'
import { openRepoActionsSheet, openRepoAlertsSheet } from '../sheets/repo'
import {
	addRepo,
	available,
	blocked,
	checkInstall,
	install,
	installMany,
	openPluginSettings,
	pendingReload,
	readState,
	THEME_SUPPORT,
	THEMES_SETTINGS,
	toggle,
	toggleMany,
	uninstall,
	uninstallMany,
	updatePlugins,
} from '../valenced'
import { kindInfoOf, listedName, searchText } from './rows'
import type { CardUpdate, Section } from '../components'
import type { SeenEntry } from '../data'
import type {
	AlertMode,
	AvailableUpdate,
	InstalledSortKey,
	ListedPlugin,
	PluginKind,
	Repo,
	SortKey,
} from '../shared'
import type { BulkItem, ValencedState } from '../valenced'
import type { Hit } from './rows'

type ScreenNavigation = {
	isFocused(): boolean
	addListener(
		type: 'beforeRemove',
		listener: (event: {
			data: { action: { type: string } }
			preventDefault(): void
		}) => void,
	): () => void
}

export type Ctx = ReturnType<typeof useBrowser>

const toggled = new Map<string, { value: boolean; before: boolean }>()

export function useBrowser() {
	const { View, BackHandler } = ReactNative
	const { Button, ContextMenu, IconButton, Text } = Design

	const data = useStore()
	const seen: Record<string, SeenEntry> = data?.seen ?? {}
	const newRepos: Record<string, number> = data?.newRepos ?? {}
	const [current, setCurrent] = React.useState<Repo | null>(null)
	const [selection, setSelection] = React.useState<Record<string, Hit>>({})
	const [bulkBusy, setBulkBusy] = React.useState(false)
	const [section, setSectionRaw] = React.useState<Section>('home')
	const [checks, setChecks] = React.useState<Record<string, string>>({})
	const [updatingIds, setUpdatingIds] = React.useState<string[]>([])
	const [authorNames, setAuthorNames] = React.useState<Record<string, string>>(
		{},
	)
	const [state, setState] = React.useState<ValencedState | null>(null)
	const [installing, setInstalling] = React.useState('')
	const [query, setQuery] = React.useState('')
	const [sort, setSort] = React.useState<SortKey>('default')
	const [installedSort, setInstalledSort] =
		React.useState<InstalledSortKey>('recent')
	const [limit, setLimit] = React.useState(PAGE_SIZE)
	const [kind, setKind] = React.useState<PluginKind>('plugins')
	const [repoKind, setRepoKind] = React.useState<PluginKind>('plugins')
	const [refreshing, setRefreshing] = React.useState(false)
	const [retrying, setRetrying] = React.useState('')
	const [reloadingRepo, setReloadingRepo] = React.useState(false)
	const [booting, setBooting] = React.useState(true)
	const [scan, setScan] = React.useState<{
		url: string
		done: number
		total: number
	} | null>(null)
	const stopScan = React.useRef<AbortController | null>(null)
	const [epoch, setEpoch] = React.useState(() => freshAvatarEpoch())
	const [, redraw] = React.useReducer((n: number) => n + 1, 0)
	const redrawTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
		undefined,
	)
	const rerender = () => {
		redrawTimer.current ??= setTimeout(
			() => {
				redrawTimer.current = undefined
				redraw()
			},
			booting ? 400 : 100,
		)
	}
	React.useEffect(() => {
		onBadgesReady(rerender)
		return () => onBadgesReady()
	}, [])

	const syncState = () =>
		readState()
			.then(next => {
				for (const [id, change] of toggled)
					if ((next.enabled[id]?.enabled ?? false) !== change.before)
						toggled.delete(id)
				setState(next)
				stampInstalled([...next.installed.keys()])
			})
			.catch(error => reportError(error, 'read Valenced state'))

	const addToValenced = (repo: Repo) =>
		addRepo(repo.url)
			.then(async added => {
				if (added) await syncState()
			})
			.catch(error =>
				fail(error, 'add repository', [`Repository: ${repo.url}`]),
			)

	const afterToggle = (id: string, value: boolean) => {
		toggled.set(id, { value, before: state?.enabled[id]?.enabled ?? false })
		syncState()
	}

	const check = (only?: string[]) =>
		checkUpdates(only, rerender).catch(error =>
			reportError(error, 'check for updates'),
		)

	const refreshAll = async () => {
		if (refreshing) return
		setRefreshing(true)
		setEpoch(freshAvatarEpoch(true))
		try {
			await check()
			await syncState()
			await save({ ack: Date.now() })
		} finally {
			setRefreshing(false)
		}
	}

	const refreshCurrent = async () => {
		if (!current || reloadingRepo) return
		setReloadingRepo(true)
		setEpoch(freshAvatarEpoch(true))
		try {
			await check([current.url])
			await syncState()
		} finally {
			setReloadingRepo(false)
		}
	}

	const loadAnyway = (repo: Repo, large: boolean) => {
		if (large) allowLarge(repo.url)
		return retry(repo)
	}

	const retry = async (repo: Repo) => {
		setRetrying(repo.url)
		try {
			await check([repo.url])
		} finally {
			setRetrying('')
		}
	}

	const showRepo = (repo: Repo) => {
		setQuery('')
		setRepoKind(
			[kind, ...KINDS.map(item => item.id)].find(id => countOf(repo, id) > 0) ??
				kind,
		)
		setSectionRaw('browse')
		setCurrent(repo)
	}

	const setSection = (next: Section) => {
		setQuery('')
		setCurrent(null)
		setSectionRaw(next)
	}

	const showList = () => setSection('browse')

	React.useEffect(() => {
		let mounted = true
		save({ ack: Date.now() })
		syncState()
		showFirstRunWarning().catch(error =>
			reportError(error, 'show the first-run warning'),
		)
		const task = ReactNative.InteractionManager.runAfterInteractions(() => {
			checkUpdates(undefined, () => mounted && rerender())
				.catch(error => reportError(error, 'check for updates'))
				.then(() => {
					if (!mounted) return
					save({ ack: Date.now() })
					setBooting(false)
				})
		})
		return () => {
			mounted = false
			task.cancel()
			clearTimeout(redrawTimer.current)
		}
	}, [])

	React.useEffect(() => {
		const id = current?.discord
		if (!id) return
		let cancelled = false
		discordUser(id).then(user => {
			if (user.name && !cancelled)
				setAuthorNames(names => ({ ...names, [id]: user.name! }))
		})
		return () => {
			cancelled = true
		}
	}, [current, epoch])

	const selecting = Object.keys(selection).length > 0
	const navigation = React.useContext(
		ReactNavigationNative.NavigationContext,
	) as ScreenNavigation | undefined

	const goBack = () => {
		if (selecting) setSelection({})
		else if (current) setCurrent(null)
		else setSection('home')
	}
	const canGoBack = !!current || selecting || section !== 'home'

	React.useEffect(() => {
		if (!canGoBack) return
		const subscription = BackHandler.addEventListener(
			'hardwareBackPress',
			() => {
				if (navigation && !navigation.isFocused()) return false
				goBack()
				return true
			},
		)
		return () => subscription.remove()
	}, [navigation, canGoBack, current, selecting, section])

	React.useEffect(() => {
		if (!canGoBack) return
		return navigation?.addListener('beforeRemove', event => {
			if (
				event.data.action.type !== 'GO_BACK' &&
				event.data.action.type !== 'POP'
			)
				return
			event.preventDefault()
			goBack()
		})
	}, [navigation, canGoBack, current, selecting, section])

	React.useEffect(
		() => setLimit(PAGE_SIZE),
		[query, current, sort, kind, repoKind, section],
	)

	const inKind = (repo: Repo, plugin: ListedPlugin, tab: PluginKind) =>
		kindOf(plugin, repo.kinds) === tab
	const countOf = (repo: Repo, tab: PluginKind) =>
		(listings.get(repo.url)?.plugins ?? []).filter(plugin =>
			inKind(repo, plugin, tab),
		).length

	const statsKey = catalog
		.map(repo => listings.get(repo.url)?.plugins.length ?? -1)
		.join()
	const stats = React.useMemo(
		() =>
			KINDS.map(kind => ({
				label: kind.label,
				value: catalog.reduce(
					(total, repo) => total + countOf(repo, kind.id),
					0,
				),
			})),
		[statsKey],
	)

	const isEnabled = (id: string) =>
		toggled.get(id)?.value ?? state?.enabled[id]?.enabled ?? false
	const addedRepo = (url: string) =>
		state?.repos.find(
			repo => !repo.internal && slash(repo.url) === slash(url),
		) ?? (isBuiltIn(url) ? { url, enabled: true } : undefined)
	const repoName = (repo: Repo) => listings.get(repo.url)?.name ?? repo.url
	const alertDefault: AlertMode = data?.alertDefault ?? 'news'
	const isPinned = (repo: Repo) =>
		repo.url !== OWNER_REPO.url &&
		!repo.builtIn &&
		!!data?.pinned?.includes(repo.url)

	const openAbout = () =>
		openAboutSheet({
			name: authorNames[OWNER_ID] || 'k1ng_op',
			avatar: h(RepoAvatar, {
				repo: { url: SOURCE_URL, discord: OWNER_ID },
				epoch,
				person: true,
			}),
			overview: () => ({
				stats: [
					{ label: 'Repositories', value: catalog.length },
					...KINDS.map(kind => ({
						label: kind.label,
						value: catalog.reduce(
							(total, repo) => total + countOf(repo, kind.id),
							0,
						),
					})),
					{ label: 'Installed', value: state?.installed.size ?? 0 },
					{ label: 'Updates', value: available.size },
				],
				loading: catalog.filter(repo => !listings.get(repo.url)).length,
			}),
		})

	const openRepoAlerts = (repo: Repo) =>
		openRepoAlertsSheet({
			repo,
			name: repoName(repo),
			kinds: KINDS.filter(item => countOf(repo, item.id) > 0),
			mode: modeOf(data, repo.url),
			override: !!data?.alerts?.[repo.url],
			fallback: alertDefault,
			muted: data?.muted?.[repo.url] ?? [],
		})

	const runUpdate = async (ids: string[]) => {
		const list = ids
			.map(id => available.get(id))
			.filter((info): info is AvailableUpdate => !!info)
		if (!list.length || updatingIds.length) return
		setUpdatingIds(ids)
		try {
			await updatePlugins(
				list.map(info => ({
					id: info.id,
					name: listedName(info.id),
					installed: info.installed,
					available: info.available,
					channel: info.channel,
					repo: info.repo,
				})),
			)
		} finally {
			setUpdatingIds([])
		}
	}

	const updateFor = (
		repo: Repo,
		plugin: ListedPlugin,
	): CardUpdate | undefined => {
		const info = available.get(plugin.id)
		if (!info || info.repo !== repo.url || !state?.installed.has(plugin.id))
			return undefined
		const busy = updatingIds.includes(plugin.id)
		return {
			from: info.installed,
			to: info.available,
			state: pendingReload.has(plugin.id) ? 'pending' : busy ? 'busy' : 'ready',
			onPress: () => runUpdate([plugin.id]),
		}
	}

	const needle = React.useDeferredValue(query).trim().toLowerCase()
	const matches = (...fields: (string | undefined)[]) =>
		!needle ||
		fields.some(
			field =>
				typeof field === 'string' && field.toLowerCase().includes(needle),
		)
	const pluginMatches = (plugin: ListedPlugin) =>
		!needle || searchText(plugin).includes(needle)

	const pluginRank = (repo: Repo, plugin: ListedPlugin) => {
		const meta = seen[repo.url]?.meta?.[plugin.id]
		if (sort === 'updated') return meta?.updated ?? 0
		if (sort === 'newest') return meta?.added ?? 0
		if (sort === 'installed') return state?.installed.has(plugin.id) ? 1 : 0
		return 0
	}

	const repoRank = (repo: Repo) => {
		const metas = Object.values(seen[repo.url]?.meta ?? {})
		if (sort === 'updated')
			return Math.max(
				0,
				...metas.map(meta => Math.max(meta.updated ?? 0, meta.added ?? 0)),
			)
		if (sort === 'newest')
			return Math.max(0, ...metas.map(meta => meta.added ?? 0))
		if (sort === 'installed') {
			const installedHere = (listings.get(repo.url)?.plugins ?? []).filter(
				plugin => state?.installed.has(plugin.id),
			).length
			return installedHere * 2 + (addedRepo(repo.url)?.enabled ? 1 : 0)
		}
		return 0
	}

	const sortPlugins = (hits: Hit[]) =>
		sort === 'default'
			? hits
			: [...hits].sort(
					(a, b) =>
						pluginRank(b.repo, b.plugin) - pluginRank(a.repo, a.plugin) ||
						a.plugin.name.localeCompare(b.plugin.name),
				)

	const setupThemeSupport = async (
		lacking: typeof THEME_SUPPORT,
		pack?: { repo: Repo; plugin: ListedPlugin },
	) => {
		const missing = lacking.filter(item => !state?.installed.has(item.id))
		for (const item of lacking.filter(item => state?.installed.has(item.id)))
			await toggle(item.id, true)

		const items: BulkItem[] = []
		for (const item of missing) {
			const source = catalog
				.map(entry => ({
					entry,
					listed: listings
						.get(entry.url)
						?.plugins.find(listed => listed.id === item.id),
				}))
				.find(found => found.listed)
			if (!source?.listed) {
				inform(
					'Plugin Browser',
					`${item.name} isn't in any listed repository. Add Valenced Community Plugins (${COMMUNITY_REPO}) first.`,
				)
				return false
			}
			items.push({
				id: item.id,
				name: item.name,
				repo: source.entry.url,
				repoName: repoName(source.entry),
				version: source.listed.version,
			})
		}
		if (pack)
			items.push({
				id: pack.plugin.id,
				name: pack.plugin.name,
				repo: pack.repo.url,
				repoName: repoName(pack.repo),
				version: pack.plugin.version,
			})
		return items.length ? !!(await installMany(items)) : true
	}

	const askThemeSupport = (plugin: ListedPlugin, repo?: Repo) => {
		const lacking = THEME_SUPPORT.filter(
			item => !state?.installed.has(item.id) || !isEnabled(item.id),
		)
		if (!lacking.length)
			return Promise.resolve<'ready' | 'done' | 'cancel'>('ready')

		const names = lacking.map(item => item.name).join(' and ')
		return new Promise<'ready' | 'done' | 'cancel'>(resolve =>
			modal(
				'Required plugins',
				`${plugin.name} is applied from Settings > Themes, which needs ${names} installed and enabled.`,
				Button => [
					h(Button, {
						key: 'fix',
						text: 'Install required',
						variant: 'primary',
						onPress: () =>
							setupThemeSupport(lacking, repo && { repo, plugin })
								.then(ok => resolve(ok ? 'done' : 'cancel'))
								.catch(error => {
									fail(error, `set up Themes for ${plugin.name}`)
									resolve('cancel')
								}),
					}),
					...(repo
						? [
								h(Button, {
									key: 'skip',
									text: 'Install anyway',
									variant: 'secondary',
									onPress: () => resolve('ready'),
								}),
							]
						: []),
					h(Button, {
						key: 'no',
						text: 'Cancel',
						variant: 'secondary',
						onPress: () => resolve('cancel'),
					}),
				],
				() => resolve('cancel'),
			),
		)
	}

	const installPlugin = async (repo: Repo, plugin: ListedPlugin) => {
		setInstalling(plugin.id)
		try {
			const support =
				kindOf(plugin, repo.kinds) === 'plugins'
					? 'ready'
					: await askThemeSupport(plugin, repo)
			if (support === 'ready') await install(repo.url, plugin)
		} catch (e) {
			fail(e, `install ${plugin.name}`)
		} finally {
			setInstalling('')
			syncState()
		}
	}

	const applyPack = async (plugin: ListedPlugin) => {
		try {
			if ((await askThemeSupport(plugin)) === 'ready')
				openPluginSettings(THEMES_SETTINGS)
		} catch (e) {
			fail(e, `apply ${plugin.name}`)
		}
	}

	const removePlugin = (plugin: ListedPlugin) =>
		uninstall(
			plugin,
			state ? dependentsOf(plugin.id, state.installed) : [],
		).then(done => {
			if (done) syncState()
		})

	const pluginActions = (
		repo: Repo,
		plugin: ListedPlugin,
		fromSearch: boolean,
	) => {
		if (!state) return []
		const installed = state.installed.get(plugin.id)
		const repoEntry = addedRepo(repo.url)

		if (installed) {
			const on = isEnabled(plugin.id)
			const applyReady = on && !toggled.has(plugin.id)
			return [
				h(IconButton, {
					key: 'remove',
					size: 'sm',
					variant: 'secondary',
					icon: asset('TrashIcon'),
					onPress: () => removePlugin(plugin),
				}),
				installed.settings &&
					h(IconButton, {
						key: 'settings',
						size: 'sm',
						variant: 'secondary',
						icon: asset('SettingsIcon'),
						onPress: () => openPluginSettings(plugin.id, plugin.name),
					}),
				kindOf(plugin, repo.kinds) !== 'plugins' &&
					h(Button, {
						key: 'apply',
						text: 'Apply',
						size: 'sm',
						variant: 'primary',
						disabled: !applyReady,
						onPress: () => applyPack(plugin),
					}),
				h(FormSwitch, {
					key: 'enabled',
					value: on,
					onValueChange: (value: boolean) =>
						toggle(plugin.id, value, plugin.name).then(
							done => done && afterToggle(plugin.id, value),
						),
				}),
			]
		}

		if (repoEntry?.enabled) {
			return [
				h(Button, {
					key: 'install',
					text: 'Install',
					size: 'sm',
					icon: asset('DownloadIcon'),
					loading: installing === plugin.id,
					disabled: isLegacy(plugin) || !!installBlock(repo, plugin),
					onPress: () => installPlugin(repo, plugin),
				}),
			]
		}

		return [
			h(Button, {
				key: 'repo',
				text: fromSearch ? 'Open repo' : repoEntry ? 'Enable repo' : 'Add repo',
				size: 'sm',
				variant: 'secondary',
				onPress: () => (fromSearch ? showRepo(repo) : addToValenced(repo)),
			}),
		]
	}

	const toggleSelect = (repo: Repo, plugin: ListedPlugin) => {
		tap()
		setSelection(current => {
			const next = { ...current }
			if (next[plugin.id]?.repo.url === repo.url) delete next[plugin.id]
			else next[plugin.id] = { repo, plugin }
			return next
		})
	}

	const withBusy = async (run: () => Promise<unknown>) => {
		setBulkBusy(true)
		try {
			await run()
			await syncState()
		} finally {
			setBulkBusy(false)
		}
	}

	const selectedItems = (installed: boolean): BulkItem[] =>
		(Object.values(selection) as Hit[])
			.filter(({ plugin }) => !!state?.installed.has(plugin.id) === installed)
			.map(({ repo, plugin }) => ({
				id: plugin.id,
				name: plugin.name,
				repo: repo.url,
				repoName: repoName(repo),
				version: state?.installed.get(plugin.id)?.version ?? plugin.version,
				size: plugin.size,
				description: plugin.description,
				icon: plugin.icon,
			}))

	const firstPicked = selecting ? Object.keys(selection)[0] : undefined
	const selectionMode = selecting
		? state?.installed.has(firstPicked!)
			? state.enabled[firstPicked!]?.enabled
				? 'enabled'
				: 'disabled'
			: 'install'
		: null

	const toggleSelected = async (on: boolean) => {
		if (bulkBusy || !state) return
		const ids = Object.keys(selection).filter(
			id => state.installed.has(id) && (on || id !== SELF_ID),
		)
		if (!ids.length) {
			setSelection({})
			return
		}

		await withBusy(async () => {
			if ((await toggleMany(ids, on, listedName)).length) setSelection({})
		})
	}

	const changeDisableAll = async (value: boolean) => {
		if (bulkBusy || !state) return
		await withBusy(async () => {
			if (value) {
				const ids = [...state.installed.keys()].filter(
					id => id !== SELF_ID && state.enabled[id]?.enabled,
				)
				if (!ids.length) {
					inform(
						'Nothing to disable',
						'None of your downloaded plugins are enabled.',
					)
					return
				}
				if (
					!(await confirm(
						'Disable all plugins?',
						`${ids.length} downloaded plugin${ids.length === 1 ? '' : 's'} will be turned off until you switch this off again. Plugin Browser and Valenced's own plugins stay on.`,
						'Disable all',
						'destructive',
					))
				)
					return
				const done = await toggleMany(ids, false, listedName)
				if (done.length) save({ disabledAll: done })
			} else {
				const ids = (data?.disabledAll ?? []).filter(id =>
					state.installed.has(id),
				)
				const done = ids.length ? await toggleMany(ids, true, listedName) : []
				const rest = ids.filter(id => !done.includes(id))
				save({ disabledAll: rest.length ? rest : undefined })
			}
		})
	}

	const uninstallSelected = async () => {
		if (bulkBusy || !state) return
		const items = selectedItems(true)
		if (!items.length) {
			setSelection({})
			return
		}

		const removing = new Set(items.map(item => item.name))
		const dependents = [
			...new Set(items.flatMap(item => dependentsOf(item.id, state.installed))),
		].filter(name => !removing.has(name.replace(' (optional)', '')))
		const warning = dependents.length
			? `Required by: ${dependents.join(', ')}. Removing them may break these.`
			: undefined
		if (!(await openBulkUninstallSheet(items, warning))) return

		await withBusy(async () => {
			if (await uninstallMany(items)) setSelection({})
		})
	}

	const installSelected = async () => {
		if (bulkBusy) return
		const items = selectedItems(false)
		if (!items.length) {
			setSelection({})
			return
		}

		const missing = [
			...new Set(
				items
					.filter(item => !addedRepo(item.repo)?.enabled)
					.map(item => item.repoName),
			),
		]
		if (!(await openBulkInstallSheet(items, missing))) return

		await withBusy(async () => {
			if (await installMany(items)) setSelection({})
		})
	}

	const warningFor = (repo: Repo, plugin: ListedPlugin) =>
		[
			compatibilityWarning(
				plugin,
				state?.discord,
				blocked.get(plugin.id)?.text,
			),
			...missingDependencies(plugin, state?.installed),
			installBlock(repo, plugin) &&
				`Can't be installed: ${installBlock(repo, plugin)}`,
		]
			.filter(Boolean)
			.join('\n') || undefined

	const selectionFor = (repo: Repo, plugin: ListedPlugin) => {
		const installed = state?.installed.has(plugin.id) ?? false
		const matchesMode =
			selecting &&
			(selectionMode === 'install'
				? !installed
				: installed &&
					(state?.enabled[plugin.id]?.enabled ? 'enabled' : 'disabled') ===
						selectionMode)
		const installable =
			installed || !(isLegacy(plugin) || installBlock(repo, plugin))
		const selectable = matchesMode && installable
		return {
			selectable,
			selected: selection[plugin.id]?.repo.url === repo.url,
			toggle:
				selectable || (!selecting && installable)
					? () => toggleSelect(repo, plugin)
					: undefined,
		}
	}

	const pluginCard = (repo: Repo, plugin: ListedPlugin, fromSearch = false) => {
		const installedInfo = state?.installed.get(plugin.id)
		const version = installedInfo?.version ?? plugin.version
		const origin = fromSearch
			? `${kindInfoOf(kindOf(plugin, repo.kinds)).label} from ${repoName(repo)}${addedRepo(repo.url)?.enabled ? '' : ' \u2022 repository not added'}`
			: undefined
		const { selectable, selected, toggle } = selectionFor(repo, plugin)
		return h(PluginCard, {
			key: `${repo.url}#${plugin.id}`,
			plugin,
			version,
			pinned: !!installedInfo?.source?.held,
			compact,
			origin,
			actions: pluginActions(repo, plugin, fromSearch),
			copies: duplicateBadge(repo, plugin),
			update: updateFor(repo, plugin),
			warning: warningFor(repo, plugin),
			selectable,
			selected,
			onPress: selectable
				? toggle!
				: () =>
						openPluginSheet({
							repo,
							plugin,
							onChange: syncState,
							onRepo: current?.url === repo.url ? undefined : showRepo,
						}),
			onLongPress: toggle,
		})
	}

	const moreButton = (total: number) =>
		total > limit
			? h(Button, {
					key: 'more',
					text: `Show more (${total - limit})`,
					variant: 'secondary',
					onPress: () => setLimit(count => count + PAGE_SIZE),
				})
			: null

	const haptics = data?.haptics !== false
	const changeHaptics = (value: boolean) => {
		setHaptics(value)
		save({ haptics: value })
		tap()
	}

	const overlapWarning = data?.overlapWarning !== false
	const changeOverlapWarning = (value: boolean) => {
		save({ overlapWarning: value })
		tap()
	}
	const scanBeforeInstall = data?.scanBeforeInstall === true
	const changeScanBeforeInstall = (value: boolean) => {
		save({ scanBeforeInstall: value })
		tap()
	}

	const compact = data?.compact === true
	const changeCompact = (value: boolean) => {
		save({ compact: value })
		tap()
	}

	const checkKey = (repo: Repo, plugin: ListedPlugin) =>
		`${repo.url}#${plugin.id}@${plugin.version}`
	const installBlock = (repo: Repo, plugin: ListedPlugin) =>
		checks[checkKey(repo, plugin)]
	const installedIds = state ? [...state.installed.keys()].join() : ''

	React.useEffect(() => {
		if (!current || !state || !addedRepo(current.url)?.enabled) {
			setChecks(previous => (Object.keys(previous).length ? {} : previous))
			return
		}
		let cancelled = false
		const entry = addedRepo(current.url)
		const known: Record<string, string> = {}
		const queue: { plugin: ListedPlugin; key: string }[] = []
		for (const plugin of (listings.get(current.url)?.plugins ?? []).slice(
			0,
			limit,
		)) {
			if (state.installed.has(plugin.id) || isLegacy(plugin)) continue
			const key = plugin.requires?.length
				? `${checkKey(current, plugin)}|${installedIds}`
				: checkKey(current, plugin)
			if (!installChecks.has(key)) queue.push({ plugin, key })
			else if (installChecks.get(key))
				known[checkKey(current, plugin)] = installChecks.get(key) as string
		}
		setChecks(known)

		const worker = async () => {
			for (let next = queue.shift(); next; next = queue.shift()) {
				if (cancelled) return
				const reason = await checkInstall(
					current.url,
					next.plugin,
					undefined,
					entry,
				)
				installChecks.set(next.key, reason)
				if (reason && !cancelled)
					setChecks(previous => ({
						...previous,
						[checkKey(current, next.plugin)]: reason,
					}))
			}
		}
		for (let index = 0; index < 3; index++) worker()
		return () => {
			cancelled = true
		}
	}, [current?.url, installedIds, !!state, limit])

	const checkMark = (checked: boolean) => () =>
		h(
			View,
			{ style: { opacity: checked ? 1 : 0 } },
			icon('CheckmarkLargeIcon', 'CheckIcon'),
		)

	const controls = (
		installedList = false,
		filter?: { on: boolean; toggle: () => void },
	) => {
		const options = installedList ? INSTALLED_SORTS : SORTS
		const chosen = installedList ? installedSort : sort
		const choose = (key: string) =>
			installedList
				? setInstalledSort(key as InstalledSortKey)
				: setSort(key as SortKey)
		return h(
			View,
			{
				key: 'controls',
				style: { flexDirection: 'row', alignItems: 'center', gap: 8 },
			},
			h(
				View,
				{ style: { flex: 1 } },
				h(SearchInput, {
					value: query,
					onChange: setQuery,
					isClearable: true,
					placeholder: current
						? 'Search this repository'
						: 'Search plugins and repositories',
				}),
			),
			h(
				ContextMenu,
				{
					title: filter ? 'Sort and filter' : 'Sort by',
					items: [
						Object.entries(options).map(([key, label]) => ({
							label,
							IconComponent: checkMark(key === chosen),
							action: () => choose(key),
						})),
						...(filter
							? [
									[
										{
											label: 'Not installed only',
											IconComponent: checkMark(filter.on),
											action: filter.toggle,
										},
									],
								]
							: []),
					],
				},
				(props: any) =>
					h(IconButton, {
						...props,
						size: 'md',
						variant:
							filter?.on || chosen !== Object.keys(options)[0]
								? 'primary'
								: 'secondary',
						icon: asset('FiltersHorizontalIcon'),
					}),
			),
			installedList
				? null
				: h(IconButton, {
						size: 'md',
						variant: 'secondary',
						icon: asset('RetryIcon'),
						loading: current ? reloadingRepo : refreshing,
						disabled: current ? reloadingRepo : refreshing,
						onPress: current ? refreshCurrent : refreshAll,
					}),
		)
	}

	const sortNote = (ranks: number[]) => {
		if (sort === 'default') return null
		const noHistory =
			(sort === 'updated' || sort === 'newest') && !ranks.some(Boolean)
		return h(
			View,
			{ key: 'sorted', style: { flexDirection: 'row', alignItems: 'center' } },
			h(
				Text,
				{ variant: 'text-sm/medium', color: 'text-muted', style: { flex: 1 } },
				`Sorted by ${SORTS[sort]}${noHistory ? ' (no history yet, showing A-Z)' : ''}`,
			),
			h(Button, {
				text: 'Reset',
				size: 'sm',
				variant: 'tertiary',
				onPress: () => setSort('default'),
			}),
		)
	}

	const runScan = async (repo: Repo) => {
		if (scan) return
		const controller = new AbortController()
		stopScan.current = controller
		setScan({ url: repo.url, done: 0, total: 0 })
		try {
			const result = await scanRepository(
				repo,
				repoName(repo),
				controller.signal,
				(done, total) => setScan({ url: repo.url, done, total }),
			)
			if (result) openScanSheet(result, () => runScan(repo))
		} finally {
			setScan(null)
		}
	}

	const runScanAll = async () => {
		if (scan) return
		const controller = new AbortController()
		stopScan.current = controller
		setScan({ url: 'all', done: 0, total: catalog.length })
		try {
			const result = await scanAllRepositories(
				catalog.map(repo => ({ repo, name: repoName(repo) })),
				controller.signal,
				(done, total) => setScan({ url: 'all', done, total }),
			)
			if (result) openAllScanSheet(result, runScanAll)
		} finally {
			setScan(null)
		}
	}

	const openScanAll = () => {
		const previous = lastAllScan()
		if (previous) openAllScanSheet(previous, runScanAll)
		else runScanAll()
	}

	const openScan = (repo: Repo) => {
		const previous = lastScan(repo.url)
		if (previous) openScanSheet(previous, () => runScan(repo))
		else runScan(repo)
	}

	const noMatches = () =>
		h(
			Text,
			{ key: 'none', variant: 'text-md/medium' },
			`Nothing matches "${query.trim()}".`,
		)

	return {
		scan,
		openScan,
		cancelScan: () => stopScan.current?.abort(),
		openScanAll,
		alertDefault,
		isPinned,
		hiddenCount: data?.hidden?.length ?? 0,
		openRepoActions: (repo: Repo) => {
			const fixed = repo.url === OWNER_REPO.url || !!repo.builtIn
			openRepoActionsSheet({
				repo,
				name: repoName(repo),
				pinned: isPinned(repo),
				movable: !fixed,
				mode: modeOf(data, repo.url),
				override: !!data?.alerts?.[repo.url],
				fallback: alertDefault,
			})
		},
		seen,
		newRepos,
		current,
		kind,
		setKind,
		repoKind,
		setRepoKind,
		inKind,
		countOf,
		selection,
		selecting,
		bulkBusy,
		selectionMode,
		uninstallSelected,
		toggleSelected,
		disableAll: !!data?.disabledAll?.length,
		changeDisableAll,
		stats,
		note: data?.remote?.note ?? null,
		section,
		setSection,
		data,
		installedSort,
		installedAt: data?.installedAt ?? {},
		openAbout,
		addToValenced,
		openRepoAlerts,
		haptics,
		scanBeforeInstall,
		changeScanBeforeInstall,
		overlapWarning,
		changeOverlapWarning,
		changeHaptics,
		compact,
		changeCompact,
		setSelection,
		installSelected,
		authorNames,
		state,
		sort,
		limit,
		refreshing,
		retrying,
		booting,
		epoch,
		needle,
		syncState,
		refreshAll,
		loadAnyway,
		showRepo,
		showList,
		addedRepo,
		repoName,
		runUpdate,
		matches,
		pluginMatches,
		pluginRank,
		repoRank,
		sortPlugins,
		pluginCard,
		selectionFor,
		warningFor,
		moreButton,
		controls,
		sortNote,
		noMatches,
	}
}

const installChecks = new Map<string, string | null>()
