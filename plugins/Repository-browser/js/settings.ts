import { FormSwitch, SearchInput } from '@valenced/components'
import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { ReactNavigationNative } from '@valenced/externals/react-navigation'
import { React, ReactNative } from '@valenced/react'
import { openWhatsNewSheet } from './whats-new-sheet'
import type { NewItem } from './whats-new-sheet'
import { FloatingNav, Badge, COPY_TONES, NEW_KIND_TONES, NEW_REPO_TONE, NoteBanner, Notice, OverviewGrid, PluginCard, ProfileCard, RepoAvatar, RepoBadges, TipNote } from './components'
import type { Section, TabBadge } from './components'
import { allVerdict, lastAllScan, lastScan, scanAllRepositories, scanRepository, VERDICTS } from './scan'
import { badgesVersion, duplicateBadge, onBadgesReady } from './duplicates-sheet'
import { openOverlapSheet } from './overlaps'
import { openAllScanSheet, openScanSheet } from './scan-sheet'
import { openAlertDefaultSheet, openHiddenSheet, openRepoActionsSheet, openBulkInstallSheet, openAboutSheet, openRepoAlertsSheet, openBulkUninstallSheet, openPluginSheet, WarningNote } from './sheets'
import type { CardUpdate } from './components'
import {
	catalog,
	checkUpdates,
	dependentsOf,
	discordUser,
	dismiss,
	dismissAll,
	dismissMany,
	allowLarge,
	dismissRepo,
	freshAvatarEpoch,
	listings,
	isLegacy,
	missingDependencies,
	openUserProfile,
	parseAuthor,
	modeOf,
	readStore,
	repoOwner,
	save,
	showFirstRunWarning,
	useStore,
	stampInstalled,
} from './data'
import type { SeenEntry } from './data'
import type { FeedItem, UpdateItem } from './sheets'
import { THEMES_SETTINGS, THEME_SUPPORT, addRepo, available, blocked, checkInstall, install, installMany, openPluginSettings, forcedReload, pendingReload, reloadNames, putRepos, readState, toggle, toggleMany, uninstall, uninstallMany, updatePlugins } from './valenced'
import type { BulkItem } from './valenced'
import type { ValencedState } from './valenced'
import { ALERT_MODES, OWNER_GITHUB, OWNER_ID, OWNER_REPO, getSelfVersion, native, SELF_ID, SOURCE_URL, confirm, setHaptics, tap, COMMUNITY_REPO, DAY, INSTALLED_SORTS, KINDS, PAGE_SIZE, SORTS, ago, asset, compatibilityWarning, copyToClipboard, fail, friendlyError, h, hostOf, icon, inform, isBuiltIn, kindOf, modal, recentProblems, reportError, showProblems, slash } from './shared'
import type { AlertMode, AvailableUpdate, InstalledSortKey, ListedPlugin, PluginKind, Repo, SortKey } from './shared'

type Hit = { repo: Repo; plugin: ListedPlugin }

// the navigation types aren't shipped with Valenced's externals, only the part used here
type ScreenNavigation = {
	isFocused(): boolean
	addListener(type: 'beforeRemove', listener: (event: { data: { action: { type: string } }; preventDefault(): void }) => void): () => void
}
type Ctx = ReturnType<typeof useBrowser>

// a switch flip stays visible until Valenced reports the new state
const toggled = new Map<string, { value: boolean; before: boolean }>()

function useBrowser() {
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
	const [authorNames, setAuthorNames] = React.useState<Record<string, string>>({})
	const [state, setState] = React.useState<ValencedState | null>(null)
	const [installing, setInstalling] = React.useState('')
	const [query, setQuery] = React.useState('')
	const [sort, setSort] = React.useState<SortKey>('default')
	const [installedSort, setInstalledSort] = React.useState<InstalledSortKey>('recent')
	const [limit, setLimit] = React.useState(PAGE_SIZE)
	const [kind, setKind] = React.useState<PluginKind>('plugins')
	const [repoKind, setRepoKind] = React.useState<PluginKind>('plugins')
	const [refreshing, setRefreshing] = React.useState(false)
	const [retrying, setRetrying] = React.useState('')
	const [reloadingRepo, setReloadingRepo] = React.useState(false)
	const [booting, setBooting] = React.useState(true)
	const [scan, setScan] = React.useState<{ url: string; done: number; total: number } | null>(null)
	const stopScan = React.useRef<AbortController | null>(null)
	const [epoch, setEpoch] = React.useState(() => freshAvatarEpoch())
	const [, redraw] = React.useReducer((n: number) => n + 1, 0)
	const redrawTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
	// every repository that finishes loading asks for a redraw, so those asks are merged into one
	const rerender = () => {
		redrawTimer.current ??= setTimeout(() => {
			redrawTimer.current = undefined
			redraw()
		}, booting ? 400 : 100)
	}
	React.useEffect(() => {
		onBadgesReady(rerender)
		return () => onBadgesReady()
	}, [])

	const syncState = () =>
		readState()
			.then(next => {
				for (const [id, change] of toggled) if ((next.enabled[id]?.enabled ?? false) !== change.before) toggled.delete(id)
				setState(next)
				stampInstalled([...next.installed.keys()])
			})
			.catch(error => reportError(error, 'read Valenced state'))

	const addToValenced = (repo: Repo) =>
		addRepo(repo.url)
			.then(async added => {
				if (added) await syncState()
			})
			.catch(error => fail(error, 'add repository', [`Repository: ${repo.url}`]))

	const afterToggle = (id: string, value: boolean) => {
		toggled.set(id, { value, before: state?.enabled[id]?.enabled ?? false })
		syncState()
	}

	const check = (only?: string[]) => checkUpdates(only, rerender).catch(error => reportError(error, 'check for updates'))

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
		// open on the tab the person came from, or on the first kind the repository has anything in
		setRepoKind([kind, ...KINDS.map(item => item.id)].find(id => countOf(repo, id) > 0) ?? kind)
		setSectionRaw('browse')
		setCurrent(repo)
	}

	// a search or an open repository belongs to the section it was started in, so switching sections drops both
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
		showFirstRunWarning().catch(error => reportError(error, 'show the first-run warning'))
		// the first frame is drawn before the repositories are fetched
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
			if (user.name && !cancelled) setAuthorNames(names => ({ ...names, [id]: user.name! }))
		})
		return () => {
			cancelled = true
		}
	}, [current, epoch])

	const selecting = Object.keys(selection).length > 0
	const navigation = React.useContext(ReactNavigationNative.NavigationContext) as ScreenNavigation | undefined

	// back steps out of the open repository first, then out of any section to Home
	const goBack = () => {
		if (selecting) setSelection({})
		else if (current) setCurrent(null)
		else setSection('home')
	}
	const canGoBack = !!current || selecting || section !== 'home'

	React.useEffect(() => {
		if (!canGoBack) return
		const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
			// a plugin's own settings can sit on top while this screen stays mounted, back belongs to that screen then
			if (navigation && !navigation.isFocused()) return false
			goBack()
			return true
		})
		return () => subscription.remove()
	}, [navigation, canGoBack, current, selecting, section])

	// the back arrow and the system back can reach the screen before the handler above, so the same steps run here
	React.useEffect(() => {
		if (!canGoBack) return
		return navigation?.addListener('beforeRemove', event => {
			if (event.data.action.type !== 'GO_BACK' && event.data.action.type !== 'POP') return
			event.preventDefault()
			goBack()
		})
	}, [navigation, canGoBack, current, selecting, section])

	React.useEffect(() => setLimit(PAGE_SIZE), [query, current, sort, kind, repoKind, section])

	const inKind = (repo: Repo, plugin: ListedPlugin, tab: PluginKind) => kindOf(plugin, repo.kinds) === tab
	const countOf = (repo: Repo, tab: PluginKind) => (listings.get(repo.url)?.plugins ?? []).filter(plugin => inKind(repo, plugin, tab)).length

	// the counts only change when a repository's list does, so they aren't worked out again on every render
	const statsKey = catalog.map(repo => listings.get(repo.url)?.plugins.length ?? -1).join()
	const stats = React.useMemo(() => KINDS.map(kind => ({ label: kind.label, value: catalog.reduce((total, repo) => total + countOf(repo, kind.id), 0) })), [statsKey])

	const isEnabled = (id: string) => toggled.get(id)?.value ?? state?.enabled[id]?.enabled ?? false
	const addedRepo = (url: string) => state?.repos.find(repo => !repo.internal && slash(repo.url) === slash(url)) ?? (isBuiltIn(url) ? { url, enabled: true } : undefined)
	const repoName = (repo: Repo) => listings.get(repo.url)?.name ?? repo.url
	const alertDefault: AlertMode = data?.alertDefault ?? 'news'
	const isPinned = (repo: Repo) => repo.url !== OWNER_REPO.url && !repo.builtIn && !!data?.pinned?.includes(repo.url)

	const openAbout = () =>
		openAboutSheet({
			name: authorNames[OWNER_ID] || 'k1ng_op',
			avatar: h(RepoAvatar, { repo: { url: SOURCE_URL, discord: OWNER_ID }, epoch, person: true }),
			overview: () => ({
				stats: [
					{ label: 'Repositories', value: catalog.length },
					...KINDS.map(kind => ({ label: kind.label, value: catalog.reduce((total, repo) => total + countOf(repo, kind.id), 0) })),
					{ label: 'Installed', value: state?.installed.size ?? 0 },
					{ label: 'Updates', value: available.size },
				],
				loading: catalog.filter(repo => !listings.get(repo.url)).length,
			}),
		})

	const openRepoAlerts = (repo: Repo) =>
		openRepoAlertsSheet({ repo, name: repoName(repo), kinds: KINDS.filter(item => countOf(repo, item.id) > 0), mode: modeOf(data, repo.url), override: !!data?.alerts?.[repo.url], fallback: alertDefault, muted: data?.muted?.[repo.url] ?? [] })

	const runUpdate = async (ids: string[]) => {
		const list = ids.map(id => available.get(id)).filter((info): info is AvailableUpdate => !!info)
		if (!list.length || updatingIds.length) return
		setUpdatingIds(ids)
		try {
			await updatePlugins(list.map(info => ({ id: info.id, name: listedName(info.id), installed: info.installed, available: info.available, channel: info.channel, repo: info.repo })))
		} finally {
			setUpdatingIds([])
		}
	}

	const updateFor = (repo: Repo, plugin: ListedPlugin): CardUpdate | undefined => {
		const info = available.get(plugin.id)
		if (!info || info.repo !== repo.url || !state?.installed.has(plugin.id)) return undefined
		const busy = updatingIds.includes(plugin.id)
		return { from: info.installed, to: info.available, state: pendingReload.has(plugin.id) ? 'pending' : busy ? 'busy' : 'ready', onPress: () => runUpdate([plugin.id]) }
	}

	// the box shows every key at once, the lists catch up when the typing pauses
	const needle = React.useDeferredValue(query).trim().toLowerCase()
	const matches = (...fields: (string | undefined)[]) => !needle || fields.some(field => typeof field === 'string' && field.toLowerCase().includes(needle))
	const pluginMatches = (plugin: ListedPlugin) => !needle || searchText(plugin).includes(needle)

	const pluginRank = (repo: Repo, plugin: ListedPlugin) => {
		const meta = seen[repo.url]?.meta?.[plugin.id]
		if (sort === 'updated') return meta?.updated ?? 0
		if (sort === 'newest') return meta?.added ?? 0
		if (sort === 'installed') return state?.installed.has(plugin.id) ? 1 : 0
		return 0
	}

	const repoRank = (repo: Repo) => {
		const metas = Object.values(seen[repo.url]?.meta ?? {})
		if (sort === 'updated') return Math.max(0, ...metas.map(meta => Math.max(meta.updated ?? 0, meta.added ?? 0)))
		if (sort === 'newest') return Math.max(0, ...metas.map(meta => meta.added ?? 0))
		if (sort === 'installed') {
			const installedHere = (listings.get(repo.url)?.plugins ?? []).filter(plugin => state?.installed.has(plugin.id)).length
			return installedHere * 2 + (addedRepo(repo.url)?.enabled ? 1 : 0)
		}
		return 0
	}

	const sortPlugins = (hits: Hit[]) =>
		sort === 'default' ? hits : [...hits].sort((a, b) => pluginRank(b.repo, b.plugin) - pluginRank(a.repo, a.plugin) || a.plugin.name.localeCompare(b.plugin.name))

	// enables the ones that are off and installs the missing ones, together with the pack when it is being installed
	const setupThemeSupport = async (lacking: typeof THEME_SUPPORT, pack?: { repo: Repo; plugin: ListedPlugin }) => {
		const missing = lacking.filter(item => !state?.installed.has(item.id))
		for (const item of lacking.filter(item => state?.installed.has(item.id))) await toggle(item.id, true)

		const items: BulkItem[] = []
		for (const item of missing) {
			const source = catalog.map(entry => ({ entry, listed: listings.get(entry.url)?.plugins.find(listed => listed.id === item.id) })).find(found => found.listed)
			if (!source?.listed) {
				inform('Plugin Browser', `${item.name} isn't in any listed repository. Add Valenced Community Plugins (${COMMUNITY_REPO}) first.`)
				return false
			}
			items.push({ id: item.id, name: item.name, repo: source.entry.url, repoName: repoName(source.entry), version: source.listed.version })
		}
		if (pack) items.push({ id: pack.plugin.id, name: pack.plugin.name, repo: pack.repo.url, repoName: repoName(pack.repo), version: pack.plugin.version })
		return items.length ? !!(await installMany(items)) : true
	}

	// 'done' means the pack was installed together with what it needs
	const askThemeSupport = (plugin: ListedPlugin, repo?: Repo) => {
		const lacking = THEME_SUPPORT.filter(item => !state?.installed.has(item.id) || !isEnabled(item.id))
		if (!lacking.length) return Promise.resolve<'ready' | 'done' | 'cancel'>('ready')

		const names = lacking.map(item => item.name).join(' and ')
		return new Promise<'ready' | 'done' | 'cancel'>(resolve =>
			modal(
				'Required plugins',
				`${plugin.name} is applied from Settings > Themes, which needs ${names} installed and enabled.`,
				Button => [
					h(Button, { key: 'fix', text: 'Install required', variant: 'primary', onPress: () =>
							setupThemeSupport(lacking, repo && { repo, plugin })
								.then(ok => resolve(ok ? 'done' : 'cancel'))
								.catch(error => {
									fail(error, `set up Themes for ${plugin.name}`)
									resolve('cancel')
								}),
					}),
					...(repo ? [h(Button, { key: 'skip', text: 'Install anyway', variant: 'secondary', onPress: () => resolve('ready') })] : []),
					h(Button, { key: 'no', text: 'Cancel', variant: 'secondary', onPress: () => resolve('cancel') }),
				],
				() => resolve('cancel'),
			),
		)
	}

	const installPlugin = async (repo: Repo, plugin: ListedPlugin) => {
		setInstalling(plugin.id)
		try {
			const support = kindOf(plugin, repo.kinds) === 'plugins' ? 'ready' : await askThemeSupport(plugin, repo)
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
			if ((await askThemeSupport(plugin)) === 'ready') openPluginSettings(THEMES_SETTINGS)
		} catch (e) {
			fail(e, `apply ${plugin.name}`)
		}
	}

	const removePlugin = (plugin: ListedPlugin) =>
		uninstall(plugin, state ? dependentsOf(plugin.id, state.installed) : []).then(done => {
			if (done) syncState()
		})

	const pluginActions = (repo: Repo, plugin: ListedPlugin, fromSearch: boolean) => {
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
					h(IconButton, { key: 'settings', size: 'sm', variant: 'secondary', icon: asset('SettingsIcon'), onPress: () => openPluginSettings(plugin.id, plugin.name) }),
				kindOf(plugin, repo.kinds) !== 'plugins' && h(Button, { key: 'apply', text: 'Apply', size: 'sm', variant: 'primary', disabled: !applyReady, onPress: () => applyPack(plugin) }),
				h(FormSwitch, {
					key: 'enabled',
					value: on,
					onValueChange: (value: boolean) => toggle(plugin.id, value, plugin.name).then(done => done && afterToggle(plugin.id, value)),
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

	// the first plugin picked decides what the rest of the selection can do
	const firstPicked = selecting ? Object.keys(selection)[0] : undefined
	const selectionMode = selecting ? (state?.installed.has(firstPicked!) ? (state.enabled[firstPicked!]?.enabled ? 'enabled' : 'disabled') : 'install') : null

	const toggleSelected = async (on: boolean) => {
		if (bulkBusy || !state) return
		// this plugin stays on, it is the way back in
		const ids = Object.keys(selection).filter(id => state.installed.has(id) && (on || id !== SELF_ID))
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
				const ids = [...state.installed.keys()].filter(id => id !== SELF_ID && state.enabled[id]?.enabled)
				if (!ids.length) {
					inform('Nothing to disable', 'None of your downloaded plugins are enabled.')
					return
				}
				if (!(await confirm('Disable all plugins?', `${ids.length} downloaded plugin${ids.length === 1 ? '' : 's'} will be turned off until you switch this off again. Plugin Browser and Valenced's own plugins stay on.`, 'Disable all', 'destructive'))) return
				const done = await toggleMany(ids, false, listedName)
				if (done.length) save({ disabledAll: done })
			} else {
				const ids = (data?.disabledAll ?? []).filter(id => state.installed.has(id))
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
		const dependents = [...new Set(items.flatMap(item => dependentsOf(item.id, state.installed)))].filter(name => !removing.has(name.replace(' (optional)', '')))
		const warning = dependents.length ? `Required by: ${dependents.join(', ')}. Removing them may break these.` : undefined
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

		const missing = [...new Set(items.filter(item => !addedRepo(item.repo)?.enabled).map(item => item.repoName))]
		if (!(await openBulkInstallSheet(items, missing))) return

		await withBusy(async () => {
			if (await installMany(items)) setSelection({})
		})
	}

	const warningFor = (repo: Repo, plugin: ListedPlugin) => [compatibilityWarning(plugin, state?.discord, blocked.get(plugin.id)?.text), ...missingDependencies(plugin, state?.installed), installBlock(repo, plugin) && `Can't be installed: ${installBlock(repo, plugin)}`].filter(Boolean).join('\n') || undefined

	const pluginCard = (repo: Repo, plugin: ListedPlugin, fromSearch = false) => {
		const installed = state?.installed.has(plugin.id) ?? false
		const installedInfo = state?.installed.get(plugin.id)
		const version = installedInfo?.version ?? plugin.version
		const origin = fromSearch ? `${kindInfoOf(kindOf(plugin, repo.kinds)).label} from ${repoName(repo)}${addedRepo(repo.url)?.enabled ? '' : ' \u2022 repository not added'}` : undefined
		const matchesMode = selecting && (selectionMode === 'install' ? !installed : installed && (state?.enabled[plugin.id]?.enabled ? 'enabled' : 'disabled') === selectionMode)
		const installable = installed || !(isLegacy(plugin) || installBlock(repo, plugin))
		const selectable = matchesMode && installable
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
			selected: selection[plugin.id]?.repo.url === repo.url,
			onPress: selectable ? () => toggleSelect(repo, plugin) : () => openPluginSheet({ repo, plugin, onChange: syncState, onRepo: current?.url === repo.url ? undefined : showRepo }),
			onLongPress: selectable || (!selecting && installable) ? () => toggleSelect(repo, plugin) : undefined,
		})
	}

	const moreButton = (total: number) =>
		total > limit ? h(Button, { key: 'more', text: `Show more (${total - limit})`, variant: 'secondary', onPress: () => setLimit(count => count + PAGE_SIZE) }) : null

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

	const checkKey = (repo: Repo, plugin: ListedPlugin) => `${repo.url}#${plugin.id}@${plugin.version}`
	const installBlock = (repo: Repo, plugin: ListedPlugin) => checks[checkKey(repo, plugin)]
	const installedIds = state ? [...state.installed.keys()].join() : ''

	// Valenced plans each plugin of the open repository, so a card can say what can't be installed before anyone taps it
	React.useEffect(() => {
		if (!current || !state || !addedRepo(current.url)?.enabled) {
			setChecks(previous => (Object.keys(previous).length ? {} : previous))
			return
		}
		let cancelled = false
		const entry = addedRepo(current.url)
		const known: Record<string, string> = {}
		const queue: { plugin: ListedPlugin; key: string }[] = []
		for (const plugin of (listings.get(current.url)?.plugins ?? []).slice(0, limit)) {
			if (state.installed.has(plugin.id) || isLegacy(plugin)) continue
			// what is installed only matters to plugins that depend on something
			const key = plugin.requires?.length ? `${checkKey(current, plugin)}|${installedIds}` : checkKey(current, plugin)
			if (!installChecks.has(key)) queue.push({ plugin, key })
			else if (installChecks.get(key)) known[checkKey(current, plugin)] = installChecks.get(key) as string
		}
		setChecks(known)

		const worker = async () => {
			for (let next = queue.shift(); next; next = queue.shift()) {
				if (cancelled) return
				const reason = await checkInstall(current.url, next.plugin, undefined, entry)
				installChecks.set(next.key, reason)
				if (reason && !cancelled) setChecks(previous => ({ ...previous, [checkKey(current, next.plugin)]: reason }))
			}
		}
		for (let index = 0; index < 3; index++) worker()
		return () => {
			cancelled = true
		}
	}, [current?.url, installedIds, !!state, limit])

	const controls = (installedList = false) => {
		const options = installedList ? INSTALLED_SORTS : SORTS
		const chosen = installedList ? installedSort : sort
		const choose = (key: string) => (installedList ? setInstalledSort(key as InstalledSortKey) : setSort(key as SortKey))
		return h(
			View,
			{ key: 'controls', style: { flexDirection: 'row', alignItems: 'center', gap: 8 } },
			h(View, { style: { flex: 1 } }, h(SearchInput, { value: query, onChange: setQuery, isClearable: true, placeholder: current ? 'Search this repository' : 'Search plugins and repositories' })),
			h(
				ContextMenu,
				{
					title: 'Sort by',
					items: [
						Object.entries(options).map(([key, label]) => ({
							label,
							IconComponent: key === chosen ? () => icon('CheckmarkLargeIcon', 'CheckIcon') : undefined,
							action: () => choose(key),
						})),
					],
				},
				(props: any) => h(IconButton, { ...props, size: 'md', variant: chosen !== Object.keys(options)[0] ? 'primary' : 'secondary', icon: asset('FiltersHorizontalIcon') }),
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
		const noHistory = (sort === 'updated' || sort === 'newest') && !ranks.some(Boolean)
		return h(
			View,
			{ key: 'sorted', style: { flexDirection: 'row', alignItems: 'center' } },
			h(Text, { variant: 'text-sm/medium', color: 'text-muted', style: { flex: 1 } }, `Sorted by ${SORTS[sort]}${noHistory ? ' (no history yet, showing A-Z)' : ''}`),
			h(Button, { text: 'Reset', size: 'sm', variant: 'tertiary', onPress: () => setSort('default') }),
		)
	}

	const runScan = async (repo: Repo) => {
		if (scan) return
		const controller = new AbortController()
		stopScan.current = controller
		setScan({ url: repo.url, done: 0, total: 0 })
		try {
			const result = await scanRepository(repo, repoName(repo), controller.signal, (done, total) => setScan({ url: repo.url, done, total }))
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

	const noMatches = () => h(Text, { key: 'none', variant: 'text-md/medium' }, `Nothing matches "${query.trim()}".`)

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
			openRepoActionsSheet({ repo, name: repoName(repo), pinned: isPinned(repo), movable: !fixed, mode: modeOf(data, repo.url), override: !!data?.alerts?.[repo.url], fallback: alertDefault })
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
		warningFor,
		moreButton,
		controls,
		sortNote,
		noMatches,
	}
}

const kindInfoOf = (tab: PluginKind) => KINDS.find(item => item.id === tab)!
const pluralKind = (tab: PluginKind, count: number) => `${count} ${count === 1 ? kindInfoOf(tab).singular : kindInfoOf(tab).plural}`

// a repository only adds what its notification setting asks for
const listens = (mode: AlertMode, type: 'news' | 'updates') => mode === 'all' || mode === (type === 'news' ? 'news' : 'updates')

// anyMode lists everything that changed, for the screens that only inform and never raise a count
function feedItems(b: Ctx, tab: PluginKind, type: 'news' | 'updates', anyMode = false): FeedItem[] {
	const store = readStore()
	const seen = store.seen
	return catalog
		.filter(repo => anyMode || listens(modeOf(store, repo.url), type))
		.flatMap(repo => Object.entries<any>(seen[repo.url]?.[type] ?? {}).map(([id, value]) => ({ repo, id, value, at: type === 'news' ? (value as number) : value.at })))
		.flatMap(item => {
			const plugin = listings.get(item.repo.url)?.plugins.find(listed => listed.id === item.id)
			if (!plugin || !b.inKind(item.repo, plugin, tab)) return []
			if (type === 'updates' && (Date.now() - item.at >= DAY || seen[item.repo.url].news?.[item.id])) return []
			return [{ repo: item.repo, plugin, at: item.at, from: item.value?.from, to: item.value?.to }]
		})
		.sort((a, c) => c.at - a.at)
}

function updateItems(b: Ctx, tab: PluginKind): UpdateItem[] {
	return [...available.values()].flatMap(info => {
		const repo = catalog.find(item => item.url === info.repo)
		const plugin = repo && listings.get(repo.url)?.plugins.find(listed => listed.id === info.id)
		if (!repo || !plugin || !b.state?.installed.has(info.id) || pendingReload.has(info.id) || !b.inKind(repo, plugin, tab)) return []
		return [{ repo, plugin, from: info.installed, to: info.available }]
	})
}

function scanAllRow(b: Ctx) {
	const { TableRow } = Design
	const busy = b.scan?.url === 'all'
	const previous = lastAllScan()
	return h(TableRow, {
		label: busy ? `Scanning ${b.scan?.done}/${b.scan?.total} repositories, tap to cancel` : 'Scan all repositories',
		subLabel: previous ? `${VERDICTS[allVerdict(previous)]} \u2022 ${ago(previous.at)}` : 'Checks every plugin in every listed repository. This takes time.',
		icon: icon('ShieldIcon'),
		arrow: !busy,
		onPress: busy ? b.cancelScan : b.scan ? undefined : b.openScanAll,
	})
}

// what a long list draws, one entry for each block so the list can leave out the ones that are off screen
type ListItem = { key: string; element: unknown; gap: number }

// a row is drawn again only when what it shows has changed, the screen around it re-renders often while repositories load
const Row = React.memo(
	({ render }: { render: () => ReturnType<typeof h>; sig: string }) => render(),
	(previous, next) => previous.sig === next.sig,
)

type SearchEntry = { repo: Repo; plugin: ListedPlugin; text: string }
let searchIndex: { key: string; entries: SearchEntry[] } | undefined
let lastSearch: { key: string; needle: string; hits: SearchEntry[] } | undefined

const indexKey = () => `${listings.version}:${catalog.length}`

// every listed plugin with its lowercase text, built when a listing changes and not on every search
function searchEntries() {
	const key = indexKey()
	if (searchIndex?.key !== key) searchIndex = { key, entries: catalog.flatMap(repo => (listings.get(repo.url)?.plugins ?? []).map(plugin => ({ repo, plugin, text: searchText(plugin) }))) }
	return searchIndex.entries
}

// a longer search can only match what the shorter one matched, so it filters that list and not every plugin
function searchHits(needle: string) {
	const key = indexKey()
	const base = lastSearch?.key === key && needle.startsWith(lastSearch.needle) ? lastSearch.hits : searchEntries()
	const hits = base.filter(entry => entry.text.includes(needle))
	lastSearch = { key, needle, hits }
	return hits
}

// names that start with the search come first, then names that contain it, then the rest
function byNameMatch(hits: SearchEntry[], needle: string) {
	const rank = (entry: SearchEntry) => {
		const name = entry.plugin.name.toLowerCase()
		return name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : 2
	}
	return [...hits].sort((x, y) => rank(x) - rank(y))
}

// a search result is one light row with the same badges as the card, the full card is a tap away in the plugin sheet
function pluginRow(b: Ctx, repo: Repo, plugin: ListedPlugin, edge: { start: boolean; end: boolean }) {
	const { Pressable, View } = ReactNative
	const { TableRow, Text } = Design
	const installed = !!b.state?.installed.has(plugin.id)
	const sig = [repo.url, plugin.id, plugin.name, plugin.version, plugin.description, plugin.icon, installed, b.state?.installed.size, b.kind, edge.start, edge.end, badgesVersion()].join('|')
	return h(Row, {
		key: `${repo.url}#${plugin.id}`,
		sig,
		// the badges are looked up here, so only the rows that are drawn ask for them
		render: () => {
			const copies = duplicateBadge(repo, plugin)
			const warning = b.warningFor(repo, plugin)
			const line = `${b.repoName(repo)}${plugin.version ? ` \u2022 ${plugin.version}` : ''}${installed ? ' \u2022 Installed' : ''}${plugin.description ? `\n${plugin.description}` : ''}`
			return h(TableRow, {
				icon: icon(plugin.icon, 'PuzzlePieceIcon'),
				label: plugin.name,
				subLabel: h(
					View,
					null,
					h(Text, { variant: 'text-sm/medium', color: 'text-muted', numberOfLines: 2 }, line),
					copies ? h(Pressable, { onPress: copies.onPress, style: { alignSelf: 'flex-start', marginTop: 4 } }, h(Badge, { label: copies.label, tone: COPY_TONES[copies.kind] })) : null,
					warning ? h(WarningNote, { text: warning }) : null,
				),
				arrow: true,
				onPress: () => openPluginSheet({ repo, plugin, onChange: b.syncState, onRepo: b.showRepo }),
				...edge,
			})
		},
	})
}

// the repository row with the signature of everything it draws, so it can be skipped when none of that changed
function repoRowMemo(b: Ctx, repo: Repo, tab: PluginKind | undefined, edge: { start: boolean; end: boolean }) {
	const listing = listings.get(repo.url)
	const sig = [
		repo.url,
		tab,
		b.kind,
		b.epoch,
		edge.start,
		edge.end,
		b.retrying === repo.url,
		b.isPinned(repo),
		b.addedRepo(repo.url)?.enabled,
		isFresh(b, repo),
		modeOf(b.data, repo.url),
		b.alertDefault,
		(repo.badges ?? []).join(','),
		listing ? `${listing.at}:${listing.plugins.length}:${listing.err ?? ''}:${listing.stale ?? ''}:${listing.saved ?? ''}:${listing.name}:${listing.description ?? ''}` : '-',
	].join('|')
	return h(Row, { key: repo.url, sig, render: () => repoRow(b, repo, tab, edge) })
}

function groupTitle(title: string) {
	return h(Design.Text, { key: title, variant: 'text-sm/semibold', color: 'text-muted', style: { paddingHorizontal: 4 } }, title)
}

function repoRow(b: Ctx, repo: Repo, tab?: PluginKind, edge?: { start: boolean; end: boolean }) {
	const { Image, Pressable, View } = ReactNative
	const { Button, TableRow, Text } = Design
	const listing = listings.get(repo.url)
	const failed = listing?.err || listing?.stale

	let subLabel = 'Loading...'
	if (listing?.err) subLabel = friendlyError(listing.err)
	else if (listing?.stale) subLabel = `Couldn't refresh (${friendlyError(listing.stale)}). Showing ${listing.saved ? `the copy saved ${ago(listing.saved)}` : 'earlier data'}`
	else if (listing) subLabel = listing.description ?? ''
	if (isFresh(b, repo)) subLabel = subLabel ? `New repository\n${subLabel}` : 'New repository'

	const total = () => (tab ? b.countOf(repo, tab) : KINDS.reduce((sum, item) => sum + b.countOf(repo, item.id), 0))
	const trailing = failed
		? h(Button, { text: listing?.tooLarge ? 'Load anyway' : 'Retry', size: 'sm', variant: 'secondary', loading: b.retrying === repo.url, onPress: () => b.loadAnyway(repo, !!listing?.tooLarge) })
		: listing
			? h(
					View,
					{ style: { alignItems: 'flex-end', flexShrink: 0 } },
					h(Text, { variant: 'text-md/semibold' }, String(total())),
					h(Text, { variant: 'text-xs/medium', color: 'text-muted' }, tab ? kindInfoOf(tab).label : 'listed'),
				)
			: undefined

	const lines = subLabel ? (isFresh(b, repo) ? 4 : 3) : 1
	const own = repo.badges ?? []
	const badges = [...own, ...KINDS.filter(item => item.id !== 'plugins' && b.countOf(repo, item.id) > 0 && !own.some(label => label.toLowerCase() === item.label.toLowerCase())).map(item => item.label)]
	const details = badges.length
		? h(
				View,
				null,
				subLabel ? h(Text, { variant: 'text-sm/medium', color: 'text-muted', numberOfLines: lines }, subLabel) : null,
				h(View, { style: { marginTop: subLabel ? 6 : 2 } }, h(RepoBadges, { badges })),
			)
		: subLabel || undefined

	const avatar = h(RepoAvatar, { repo, listing, epoch: b.epoch })
	const pin = b.isPinned(repo) ? asset('PinIcon') : undefined

	// TableRow has no long press, so the row sits inside a pressable that handles both presses
	return h(
		Pressable,
		{
			key: repo.url,
			delayLongPress: 350,
			onPress: () => b.showRepo(repo),
			onLongPress: () => {
				tap()
				b.openRepoActions(repo)
			},
		},
		h(TableRow, {
			icon: pin ? h(View, null, avatar, h(Image, { source: pin, style: { position: 'absolute', top: -4, left: -4, width: 14, height: 14 } })) : avatar,
			label: b.addedRepo(repo.url)?.enabled ? h(Text, { variant: 'text-md/semibold', numberOfLines: 1, style: { color: '#4ADE80' } }, b.repoName(repo)) : b.repoName(repo),
			subLabel: details,
			labelLineClamp: 1,
			subLabelLineClamp: lines,
			trailing,
			arrow: true,
			...edge,
		}),
	)
}

function emptyList(b: Ctx) {
	const { Button, Stack, Text } = Design
	const waiting = b.booting || b.refreshing
	return h(
		Stack,
		{ key: 'empty', spacing: 12 },
		h(Text, { variant: 'text-md/medium', color: 'text-muted' }, waiting ? 'Loading repositories...' : "Couldn't load the repository list. Check your connection and try again. If it keeps failing, the list itself may be broken."),
		!waiting && h(Button, { text: 'Try again', size: 'md', variant: 'secondary', onPress: b.refreshAll }),
	)
}

const listedName = (id: string) =>
	catalog
		.flatMap(repo => listings.get(repo.url)?.plugins ?? [])
		.find(plugin => plugin.id === id)?.name ?? id

const searchTexts = new WeakMap<ListedPlugin, string>()

// what a search looks in, lowercased once for each plugin and not on every key
function searchText(plugin: ListedPlugin) {
	let text = searchTexts.get(plugin)
	if (text === undefined) {
		text = [plugin.name, plugin.id, plugin.description, parseAuthor(plugin.author).name].filter(Boolean).join('\n').toLowerCase()
		searchTexts.set(plugin, text)
	}
	return text
}

// a repository counts as new for a day after it joined the list
const isFresh = (b: Ctx, repo: Repo) => Date.now() - (b.newRepos[repo.url] ?? 0) < DAY
const freshRepos = (b: Ctx) => catalog.filter(repo => isFresh(b, repo))

// new or recently updated plugins that repositories announced and the user hasn't dismissed
const newCount = (feed: Feed) => KINDS.reduce((sum, item) => sum + feed.news[item.id].length, 0)

type Feed = Record<'news' | 'updates' | 'recent', Record<PluginKind, FeedItem[]>>

// every kind's new and updated items, worked out once per render and shared by the pages
const feedByKind = (b: Ctx) => {
	const of = (type: 'news' | 'updates', anyMode = false) => Object.fromEntries(KINDS.map(item => [item.id, feedItems(b, item.id, type, anyMode)]))
	return { news: of('news'), updates: of('updates'), recent: of('updates', true) } as Feed
}

// installed plugins with a newer version listed that aren't waiting on a reload
const updateCount = (b: Ctx) => [...available.keys()].filter(id => b.state?.installed.has(id) && !pendingReload.has(id)).length

// the plugins that only take effect after a reload
function reloadNeeded(b: Ctx) {
	const installed = b.state?.installed
	const flagged = (id: string) => !!b.state?.enabled[id]?.pendingReload
	// a plugin whose flag has cleared, because it was switched back, doesn't need a reload any more
	const remembered = [...reloadNames.keys()].filter(id => !installed?.has(id) || flagged(id) || forcedReload.has(id))
	return [...new Set([...remembered, ...Object.keys(b.state?.enabled ?? {}).filter(id => installed?.has(id) && flagged(id))])].map(id => reloadNames.get(id) ?? listedName(id))
}

// shown for as long as a plugin only takes effect after a reload, tapping it reloads Valenced
function reloadRow(b: Ctx) {
	const { TableRow, TableRowGroup } = Design
	const names = reloadNeeded(b)
	if (!names.length) return null

	return h(
		TableRowGroup,
		{ key: 'reload' },
		h(TableRow, {
			label: 'Reload required',
			subLabel: names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '),
			icon: icon('RetryIcon'),
			arrow: true,
			onPress: () => native('valenced.app.reload'),
		}),
	)
}

function MainPage(b: Ctx, tab: PluginKind, feed: Feed): ListItem[] {
	const { Text } = Design
	const { sort } = b

	// a repository stays visible while it loads or fails so it can be retried
	const hasKind = (repo: Repo) => {
		const listing = listings.get(repo.url)
		return !listing || !!listing.err || !!listing.stale || b.countOf(repo, tab) > 0
	}
	const shown = catalog.filter(hasKind)
	const isNew = (repo: Repo) => (isFresh(b, repo) ? 1 : 0)
	const sorted = sort === 'default' ? [...shown].sort((x, y) => isNew(y) - isNew(x)) : shown.sort((x, y) => b.repoRank(y) - b.repoRank(x) || b.repoName(x).localeCompare(b.repoName(y)))
	// the author's repository is first, pinned ones follow, the built in one stays at the end
	const sections = [
		{ key: 'author', title: 'From the author', list: sorted.filter(repo => repo.url === OWNER_REPO.url) },
		{ key: 'pinned', title: 'Pinned', list: sorted.filter(repo => b.isPinned(repo) && repo.url !== OWNER_REPO.url) },
		{ key: 'others', title: 'Repositories', list: sorted.filter(repo => repo.url !== OWNER_REPO.url && !repo.builtIn && !b.isPinned(repo)) },
		{ key: 'builtin', title: 'Built in', list: sorted.filter(repo => repo.builtIn) },
	].filter(section => section.list.length)
	const repos = sections.flatMap(section => section.list)
	const items: ListItem[] = []
	const add = (key: string, element: unknown, gap = 16) => {
		if (element) items.push({ key, element, gap })
	}
	add('new', newRow(b, feed))
	add('sort', b.sortNote(repos.map(b.repoRank)))
	if (!catalog.length) add('empty', emptyList(b))
	if (catalog.length && !repos.length) add('nokind', h(Text, { variant: 'text-md/medium', color: 'text-muted' }, `No ${kindInfoOf(tab).plural} in the listed repositories yet.`))
	for (const section of sections) {
		add(`title:${section.key}`, groupTitle(section.title))
		section.list.forEach((repo, index) => add(repo.url, repoRowMemo(b, repo, tab, { start: index === 0, end: index === section.list.length - 1 }), index === 0 ? 8 : 0))
	}
	return items
}

// search looks through every kind, so it replaces the tabs while there is a query
function SearchPage(b: Ctx): ListItem[] {
	const { Text } = Design
	const found = searchHits(b.needle)
	const hits = b.sortPlugins(b.sort === 'default' ? byNameMatch(found, b.needle) : found)
	const repos = catalog.filter(repo => b.matches(b.repoName(repo), listings.get(repo.url)?.description, repo.url))
	if (!hits.length && !repos.length) return [{ key: 'none', element: b.noMatches(), gap: 0 }]

	const items: ListItem[] = []
	const sortNote = b.sortNote(hits.map(hit => b.pluginRank(hit.repo, hit.plugin)))
	if (sortNote) items.push({ key: 'sort', element: sortNote, gap: 0 })
	if (hits.length) {
		items.push({ key: 'found', element: h(Text, { variant: 'text-md/semibold', color: 'text-muted' }, `${hits.length} found`), gap: 16 })
		hits.forEach((hit, index) => items.push({ key: `${hit.repo.url}#${hit.plugin.id}`, element: pluginRow(b, hit.repo, hit.plugin, { start: index === 0, end: index === hits.length - 1 }), gap: index === 0 ? 8 : 0 }))
	}
	if (repos.length) {
		items.push({ key: 'title:repos', element: groupTitle('Repositories'), gap: 16 })
		repos.forEach((repo, index) => items.push({ key: `repo:${repo.url}`, element: repoRowMemo(b, repo, undefined, { start: index === 0, end: index === repos.length - 1 }), gap: index === 0 ? 8 : 0 }))
	}
	return items
}

// the first icon name Discord knows is used
const KIND_ICONS: Record<PluginKind, string[]> = {
	plugins: ['PuzzlePieceIcon'],
	themes: ['PaintPaletteIcon', 'PaletteIcon', 'ImageIcon'],
	icons: ['ImageIcon', 'PhotoIcon', 'StarIcon'],
	fonts: ['LettersIcon', 'FontIcon', 'TextIcon', 'PuzzlePieceIcon'],
}

function RepoPage(b: Ctx, repo: Repo) {
	const { Button, Card, Stack, TableRowGroup, TableSwitchRow, Text } = Design
	const { View } = ReactNative
	const tab = b.repoKind
	const listing = listings.get(repo.url)
	const entry = b.addedRepo(repo.url)
	const visible = b.sortPlugins((listing?.plugins ?? []).filter(plugin => b.inKind(repo, plugin, tab) && b.pluginMatches(plugin)).map(plugin => ({ repo, plugin })))

	const busyScan = b.scan?.url === repo.url
	const previousScan = lastScan(repo.url)
	const badges = repo.badges ?? []
	const present = KINDS.filter(item => b.countOf(repo, item.id) > 0)
	const kindButtons = present.length > 1 ? present.map(item => h(Button, { key: item.id, text: `${item.label} ${b.countOf(repo, item.id)}`, size: 'sm', variant: item.id === tab ? 'primary' : 'secondary', icon: KIND_ICONS[item.id].map(asset).find(Boolean), onPress: () => b.setRepoKind(item.id) })) : []

	const quickRow = h(
		View,
		{ style: { gap: 6 } },
		h(
			View,
			{ style: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } },
			repo.discord ? h(Button, { text: 'Author', size: 'sm', variant: 'secondary', icon: asset('UserIcon') ?? asset('FriendsIcon'), onPress: () => openUserProfile(repo.discord!) }) : null,
			listing && !listing.err
				? h(Button, {
						text: busyScan ? `Cancel scan${b.scan?.total ? ` ${b.scan.done}/${b.scan.total}` : ''}` : 'Scan',
						size: 'sm',
						variant: 'secondary',
						icon: asset('ShieldIcon'),
						disabled: !!b.scan && !busyScan,
						onPress: busyScan ? b.cancelScan : () => b.openScan(repo),
					})
				: null,
			h(Button, { text: 'Source', size: 'sm', variant: 'secondary', icon: asset('LinkIcon'), onPress: () => ReactNative.Linking.openURL(repo.source ?? repo.url) }),
			h(Button, { text: 'Alerts', size: 'sm', variant: 'secondary', icon: asset('BellIcon'), onPress: () => b.openRepoAlerts(repo) }),
			...kindButtons,
		),
		previousScan ? h(Text, { variant: 'text-xs/medium', color: 'text-muted' }, `Last scan: ${VERDICTS[previousScan.verdict]} \u2022 ${ago(previousScan.at)}`) : null,
	)

	const header = [
		h(
			Card,
			{ key: 'hero', border: 'strong', style: { padding: 16, gap: 12 } },
			h(
				View,
				{ style: { flexDirection: 'row', alignItems: 'center', gap: 12 } },
				h(RepoAvatar, { repo, listing, epoch: b.epoch, size: 56 }),
				h(
					View,
					{ style: { flex: 1 } },
					h(Text, { variant: 'heading-lg/semibold', numberOfLines: 2 }, listing?.name ?? repo.url),
					h(Text, { variant: 'text-sm/medium', color: 'text-muted', numberOfLines: 1 }, `${hostOf(repo.url)} \u2022 ${(repo.discord && b.authorNames[repo.discord]) || repoOwner(repo)}`),
					listing?.at && !listing.err ? h(Text, { variant: 'text-xs/medium', color: 'text-muted' }, `${listing.stale ? 'Last updated' : 'Updated'} ${ago(listing.at)}`) : null,
				),
			),
			listing?.description ? h(Text, { variant: 'text-md/medium' }, listing.description) : null,
			badges.length ? h(RepoBadges, { badges }) : null,
			quickRow,
		),
		repo.builtIn
			? h(Text, { key: 'repo', variant: 'text-sm/medium', color: 'text-muted' }, "Built in. It's always on and can't be turned off or removed.")
			: entry
				? h(
						TableRowGroup,
						{ key: 'repo' },
						h(TableSwitchRow, {
							label: entry.enabled ? 'Repository enabled' : 'Repository disabled',
							subLabel: entry.enabled ? 'Added to Valenced' : 'Turn on to install its plugins',
							icon: icon(entry.enabled ? 'CircleCheckIcon' : 'CircleXIcon'),
							value: entry.enabled,
							onValueChange: (value: boolean) => putRepos(entry.url, value).then(b.syncState).catch(error => fail(error, `${value ? 'enable' : 'disable'} repository`, [`Repository: ${entry.url}`])),
						}),
					)
				: h(Button, { key: 'repo', text: 'Add to Valenced', variant: 'primary', icon: asset('DownloadIcon'), onPress: () => b.addToValenced(repo) }),
	]

	if (listing?.err) {
		const message = `Failed to load: ${friendlyError(listing.err)}. Use Refresh above to try again.`
		return [
			...header,
			h(Text, { key: 'err', variant: 'text-md/medium' }, message),
			listing.tooLarge ? h(Button, { key: 'large', text: 'Load anyway', variant: 'secondary', onPress: () => b.loadAnyway(repo, true) }) : null,
		]
	}

	return [
		...header,
		h(
			Stack,
			{ key: 'plugins', spacing: 12 },
			h(Text, { variant: 'text-md/semibold', color: 'text-muted' }, `This repository comes with ${pluralKind(tab, b.countOf(repo, tab))}`),
			!entry?.enabled && h(Text, { key: 'hint', variant: 'text-sm/medium', color: 'text-muted' }, 'Add this repository to Valenced to install its plugins.'),
			visible.length > 1 && !b.selecting && h(TipNote, { key: 'tip', text: 'Tap and hold any plugin to select it, then install or uninstall several plugins at once.' }),
			b.sortNote(visible.map(item => b.pluginRank(item.repo, item.plugin))),
			b.needle && !visible.length && b.noMatches(),
			...visible.slice(0, b.limit).map(item => b.pluginCard(item.repo, item.plugin)),
			b.moreButton(visible.length),
		),
	]
}

// what Valenced said about a plugin is remembered, an install plan only changes with the plugin or what is installed
const installChecks = new Map<string, string | null>()

function SelectionBar(b: Ctx) {
	const { View } = ReactNative
	const { Button, Card, Stack, Text } = Design
	const { bottom } = ReactNativeSafeAreaContext.useSafeAreaInsets()
	if (!b.selecting) return null

	const count = Object.keys(b.selection).length
	return h(
		View,
		{ style: { paddingHorizontal: 12, paddingBottom: 12 + bottom } },
		h(
			Card,
			{ border: 'strong', style: { padding: 12 } },
			h(
				Stack,
				{ spacing: 8 },
				h(Text, { variant: 'text-md/semibold' }, `${count} selected`),
				b.selectionMode !== 'install'
					? [
							h(Button, {
								key: 'power',
								text: b.selectionMode === 'enabled' ? 'Disable all' : 'Enable all',
								variant: 'secondary',
								disabled: b.bulkBusy,
								onPress: () => b.toggleSelected(b.selectionMode === 'disabled'),
							}),
							h(Button, { key: 'remove', text: 'Uninstall all', variant: 'destructive', icon: asset('TrashIcon'), loading: b.bulkBusy, disabled: b.bulkBusy, onPress: b.uninstallSelected }),
						]
					: h(Button, { text: 'Install all', variant: 'primary', icon: asset('DownloadIcon'), loading: b.bulkBusy, disabled: b.bulkBusy, onPress: b.installSelected }),
				b.current
					? h(Button, { text: 'Select more from other repositories', variant: 'secondary', disabled: b.bulkBusy, onPress: b.showList })
					: h(Text, { variant: 'text-sm/medium', color: 'text-muted' }, 'Open another repository to add more plugins.'),
				h(Button, { text: 'Clear selection', variant: 'tertiary', disabled: b.bulkBusy, onPress: () => b.setSelection({}) }),
			),
		),
	)
}

function SettingsPage(b: Ctx) {
	const { TableRow, TableRowGroup, TableSwitchRow } = Design
	return [
		h(
			TableRowGroup,
			{ key: 'appearance', hasIcons: true, title: 'Appearance' },
			h(TableSwitchRow, { icon: icon('ListBulletsIcon'), label: 'Compact plugin cards', subLabel: 'Hide the author, contributors and version on plugin cards', value: b.compact, onValueChange: b.changeCompact }),
		),
		h(
			TableRowGroup,
			{ key: 'notifications', hasIcons: true, title: 'Notifications' },
			h(TableRow, { label: 'Notifications', subLabel: `${ALERT_MODES[b.alertDefault]}. A repository can replace this with its Alerts button.`, icon: icon('BellIcon'), arrow: true, onPress: () => openAlertDefaultSheet(b.alertDefault) }),
		),
		h(
			TableRowGroup,
			{ key: 'security', hasIcons: true, title: 'Security' },
			scanAllRow(b),
			h(TableSwitchRow, { key: 'vet', icon: icon('ShieldIcon'), label: 'Scan before installing', subLabel: 'Checks a plugin from an unofficial repository when you install or update it and warns if it has serious red flags', value: b.scanBeforeInstall, onValueChange: b.changeScanBeforeInstall }),
		),
		h(
			TableRowGroup,
			{ key: 'duplicates', hasIcons: true, title: 'Duplicates' },
			h(TableRow, { key: 'find', label: 'Find duplicate plugins', subLabel: 'Checks your installed plugins, enabled or not, for ones that overlap', icon: icon('CopyIcon'), arrow: true, onPress: openOverlapSheet }),
			h(TableSwitchRow, { key: 'warn', icon: icon('WarningIcon'), label: 'Warn about duplicates when installing', subLabel: 'Shows what is already installed, enabled or not, before you install a plugin that is the same or does much the same', value: b.overlapWarning, onValueChange: b.changeOverlapWarning }),
		),
		b.hiddenCount
			? h(TableRowGroup, { key: 'hidden', hasIcons: true, title: 'Repositories' }, h(TableRow, { label: 'Hidden repositories', subLabel: `${b.hiddenCount} hidden`, icon: icon('EyeSlashIcon'), arrow: true, onPress: openHiddenSheet }))
			: null,
		h(
			TableRowGroup,
			{ key: 'feedback', hasIcons: true, title: 'Feedback' },
			h(TableSwitchRow, { icon: icon('MobilePhoneIcon'), label: 'Haptic feedback', subLabel: 'A short vibration when selecting, installing and updating (Android)', value: b.haptics, onValueChange: b.changeHaptics }),
		),
		h(
			TableRowGroup,
			{ key: 'plugins', hasIcons: true, title: 'Plugins' },
			h(TableSwitchRow, {
				icon: icon('PuzzlePieceIcon'),
				label: 'Disable/Enable all Plugins',
				subLabel: "Switch on to turn off every downloaded plugin at once, handy when something breaks. Switch off to bring back the ones that were running. Plugin Browser and Valenced's own plugins stay on.",
				value: b.disableAll,
				disabled: b.bulkBusy,
				onValueChange: b.changeDisableAll,
			}),
		),
	]
}

// one row that opens the What's new sheet, it is left out when nothing is new
function newRow(b: Ctx, feed: Feed) {
	const { TableRow, TableRowGroup } = Design
	const { repos, items } = newThings(b, feed)
	if (!repos.length && !items.length) return null

	const badges = h(
		ReactNative.View,
		{ style: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 } },
		repos.length ? h(Badge, { label: `${repos.length} new ${repos.length === 1 ? 'repo' : 'repos'}`, tone: NEW_REPO_TONE }) : null,
		...KINDS.map(kind => ({ kind, count: items.filter(item => item.kind === kind.id).length })).filter(entry => entry.count).map(({ kind, count }) => h(Badge, { key: kind.id, label: `${count} new ${count === 1 ? kind.label.slice(0, -1).toLowerCase() : kind.label.toLowerCase()}`, tone: NEW_KIND_TONES[kind.id] })),
	)
	const clear = () => {
		dismissAll('news')
		for (const { repo } of repos) dismissRepo(repo.url)
	}

	return h(
		TableRowGroup,
		{ key: 'new' },
		h(TableRow, {
			label: "What's new",
			subLabel: badges,
			icon: icon('StarIcon'),
			arrow: true,
			onPress: () =>
				openWhatsNewSheet({
					repos,
					items,
					onRepo: b.showRepo,
					onItem: item => {
						dismiss('news', item.repo.url, item.plugin.id)
						openPluginSheet({ repo: item.repo, plugin: item.plugin, onChange: b.syncState, onRepo: b.showRepo })
					},
					onClear: clear,
				}),
		}),
	)
}

function HomePage(b: Ctx) {
	const { TableRow, TableRowGroup } = Design
	const installed = b.state?.installed.size ?? 0
	const open = (section: Section, kind?: PluginKind) => {
		if (kind) b.setKind(kind)
		b.setSection(section)
	}
	const tile = (label: string, value: number, onPress: () => void, icon?: unknown) => ({ label, value, icon, onPress })
	const kindTiles = KINDS.map((item, index) =>
		tile(item.label, b.stats[index]?.value ?? 0, () => open('browse', item.id), KIND_ICONS[item.id].map(asset).find(Boolean)),
	)
	const problems = recentProblems().length

	return [
		h(ProfileCard, {
			key: 'profile',
			id: OWNER_ID,
			facts: [
				getSelfVersion() ? `Plugin Browser v${getSelfVersion()}` : '',
				KINDS.map(item => [b.countOf(OWNER_REPO, item.id), item.label.toLowerCase()] as const).filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`).join(' \u00b7 '),
			].filter(Boolean),
			avatar: h(RepoAvatar, { repo: { url: SOURCE_URL, discord: OWNER_ID }, epoch: b.epoch, person: true, size: 72 }),
			onGithub: () => ReactNative.Linking.openURL(OWNER_GITHUB),
			onProfile: () => openUserProfile(OWNER_ID),
			onCopyId: () => copyToClipboard(OWNER_ID),
		}),
		reloadRow(b),
		h(Notice, { key: 'notice' }),
		b.note ? h(NoteBanner, { key: 'note', note: b.note }) : null,
		h(OverviewGrid, {
			key: 'overview',
			installed: tile('Installed', installed, () => open('installed'), asset('CircleCheckIcon')),
			repos: tile(catalog.length === 1 ? 'Repository' : 'Repositories', catalog.length, () => open('browse'), ['GlobeEarthIcon', 'ic_browse_channel'].map(asset).find(Boolean)),
			kinds: kindTiles,
			loading: catalog.filter(repo => !listings.get(repo.url)).length,
		}),
		h(
			TableRowGroup,
			{ key: 'tools', title: 'Tools' },
			scanAllRow(b),
			h(TableRow, { key: 'about', label: 'About Plugin Browser', subLabel: 'Author, source and how to get your repository listed', icon: icon('InfoIcon', 'CircleInformationIcon'), arrow: true, onPress: b.openAbout }),
			h(TableRow, { key: 'settings', label: 'Settings', subLabel: 'Notifications, security and feedback', icon: icon('SettingsIcon'), arrow: true, onPress: () => open('settings') }),
		),
		problems
			? h(
					TableRowGroup,
					{ key: 'problems', title: 'Diagnostics' },
					h(TableRow, { label: `Recent problems (${problems})`, subLabel: 'See what went wrong and copy the log to share', arrow: true, onPress: showProblems }),
				)
			: null,
	]
}

function InstalledPage(b: Ctx): ListItem[] {
	const { TableRow, Text } = Design
	const ids = [...(b.state?.installed.keys() ?? [])]
	const found: Hit[] = []
	const unlisted: string[] = []
	// the first listed repository wins, unless the one an update comes from lists it too
	const firstListed = new Map<string, Hit>()
	for (const repo of catalog) for (const plugin of listings.get(repo.url)?.plugins ?? []) if (!firstListed.has(plugin.id)) firstListed.set(plugin.id, { repo, plugin })
	for (const id of ids) {
		const preferred = catalog.find(repo => repo.url === available.get(id)?.repo)
		const plugin = preferred && listings.get(preferred.url)?.plugins.find(listed => listed.id === id)
		const hit = preferred && plugin ? { repo: preferred, plugin } : firstListed.get(id)
		if (hit) found.push(hit)
		else unlisted.push(id)
	}
	const shown = found.filter(hit => b.pluginMatches(hit.plugin)).sort((x, y) => (b.installedSort === 'recent' ? (b.installedAt[y.plugin.id] ?? 0) - (b.installedAt[x.plugin.id] ?? 0) : 0) || x.plugin.name.localeCompare(y.plugin.name))
	const only = (key: string, element: unknown): ListItem[] => [{ key, element, gap: 0 }]
	if (!b.state) return only('wait', h(Text, { variant: 'text-md/medium', color: 'text-muted' }, 'Loading installed plugins...'))
	if (!ids.length) return only('none', h(Text, { variant: 'text-md/medium', color: 'text-muted' }, 'Nothing is installed yet. Open Browse to find plugins.'))
	if (b.needle && !shown.length) return only('nomatch', b.noMatches())

	const items: ListItem[] = [{ key: 'count', element: h(Text, { variant: 'text-md/semibold', color: 'text-muted' }, `${shown.length} installed`), gap: 0 }]
	for (const hit of shown) items.push({ key: `${hit.repo.url}#${hit.plugin.id}`, element: b.pluginCard(hit.repo, hit.plugin), gap: 12 })
	if (!b.needle && unlisted.length) {
		items.push({ key: 'title:unlisted', element: groupTitle('Not in a listed repository'), gap: 16 })
		unlisted.forEach((id, index) => items.push({ key: `unlisted:${id}`, element: h(TableRow, { label: id, subLabel: b.state?.installed.get(id)?.version, icon: icon('PuzzlePieceIcon'), start: index === 0, end: index === unlisted.length - 1 }), gap: index === 0 ? 8 : 0 }))
	}
	return items
}

// what changed in the last day, newest first: what you installed comes first and has its own Clear, the rest is only there to browse
function updatedGroups(b: Ctx, feed: Feed) {
	const { Button, TableRow, TableRowGroup, Text } = Design
	const list = KINDS.flatMap(item => feed.recent[item.id]).sort((x, y) => y.at - x.at)
	const mine = list.filter(entry => b.state?.installed.has(entry.plugin.id))
	const others = list.filter(entry => !b.state?.installed.has(entry.plugin.id))

	const section = (key: string, title: string, items: FeedItem[], clear?: () => void) =>
		items.length
			? h(
					ReactNative.View,
					{ key, style: { gap: 8 } },
					h(
						ReactNative.View,
						{ style: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } },
						h(Text, { variant: 'text-md/semibold', color: 'text-muted' }, title),
						clear ? h(Button, { text: 'Clear all', size: 'sm', variant: 'tertiary', onPress: clear }) : null,
					),
					h(
						TableRowGroup,
						null,
						items.map(entry =>
							h(TableRow, {
								key: `${entry.repo.url}#${entry.plugin.id}`,
								icon: icon(entry.plugin.icon, 'PuzzlePieceIcon'),
								label: entry.plugin.name,
								subLabel: `Updated in ${b.repoName(entry.repo)}\n${entry.from} to ${entry.to} \u2022 ${ago(entry.at)}`,
								subLabelLineClamp: 3,
								arrow: true,
								onPress: () => {
									dismiss('updates', entry.repo.url, entry.plugin.id)
									openPluginSheet({ repo: entry.repo, plugin: entry.plugin, onChange: b.syncState, onRepo: b.showRepo })
								},
							}),
						),
					),
				)
			: null

	return [
		section('mine', 'Installed, updated recently', mine, () => dismissMany('updates', mine.map(entry => ({ url: entry.repo.url, id: entry.plugin.id })))),
		section('others', 'Recently updated', others),
	]
}

// what the What's new sheet lists, new repositories are kept for a day like recently added ones
function newThings(b: Ctx, feed: Feed) {
	const items: NewItem[] = KINDS.flatMap(item =>
		feed.news[item.id].map(entry => ({ repo: entry.repo, plugin: entry.plugin, repoName: b.repoName(entry.repo), kind: item.id, at: entry.at })),
	).sort((x, y) => y.at - x.at)
	return { repos: freshRepos(b).map(repo => ({ repo, name: b.repoName(repo) })), items }
}

function UpdatesPage(b: Ctx, feed: Feed) {
	const { Button, Stack, Text } = Design
	const items = KINDS.flatMap(item => updateItems(b, item.id))

	return [
		items.length
			? h(
					Stack,
					{ key: 'updates', spacing: 12 },
					h(Text, { variant: 'text-md/semibold', color: 'text-muted' }, `${items.length} ${items.length === 1 ? 'update' : 'updates'} available`),
					h(Button, { text: `Update all (${items.length})`, variant: 'primary', icon: asset('DownloadIcon'), onPress: () => b.runUpdate(items.map(entry => entry.plugin.id)) }),
					...items.map(entry => b.pluginCard(entry.repo, entry.plugin)),
				)
			: h(
					Stack,
					{ key: 'current', spacing: 12 },
					h(Text, { variant: 'text-md/medium', color: 'text-muted' }, 'Everything you installed is up to date.'),
					h(Button, { text: 'Check again', variant: 'secondary', icon: asset('RetryIcon'), loading: b.refreshing, disabled: b.refreshing, onPress: b.refreshAll }),
				),
		...updatedGroups(b, feed),
	]
}

export function Browser() {
	const { ScrollView, View } = ReactNative
	const { SegmentedControl, SegmentedControlPages, Stack, useSegmentedControlState } = Design
	const b = useBrowser()
	// worked out again only when a listing or the saved settings change
	const feed = React.useMemo(() => feedByKind(b), [listings.version, catalog.length, b.data])
	// the last rows have to scroll clear of the floating nav
	const contentStyle = { padding: 16, paddingBottom: 96 + ReactNativeSafeAreaContext.useSafeAreaInsets().bottom }

	// long lists draw only what is on screen and a little around it
	const virtual = (list: ListItem[]) =>
		h(ReactNative.FlatList, {
			style: { flex: 1 },
			data: list,
			keyExtractor: (item: ListItem) => item.key,
			renderItem: ({ item, index }: { item: ListItem; index: number }) => h(View, { style: { marginTop: index === 0 ? 0 : item.gap } }, item.element),
			contentContainerStyle: contentStyle,
			initialNumToRender: 12,
			maxToRenderPerBatch: 8,
			windowSize: 7,
			removeClippedSubviews: true,
			keyboardShouldPersistTaps: 'handled',
		})
	const [pageSize, setPageSize] = React.useState({ width: 0, height: 0 })
	const active = Math.max(0, KINDS.findIndex(item => item.id === b.kind))

	const browsing = b.section === 'browse'
	const tabbed = browsing && !b.current && !b.needle

	// the tab pager stays mounted under the other sections so each list keeps its scroll position, and while it is hidden the last built pages are reused
	const builtPages = React.useRef<Record<string, ReturnType<typeof h>>>({})

	// only the open tab is built when the tabs come into view, the others follow once that has finished and then stay, so swapping tabs doesn't build them again
	const [warm, setWarm] = React.useState(false)
	React.useEffect(() => {
		if (!tabbed) {
			setWarm(false)
			return
		}
		const task = ReactNative.InteractionManager.runAfterInteractions(() => setWarm(true))
		return () => task.cancel()
	}, [tabbed])

	const items = KINDS.map(({ id, label }, index) => {
		const kindNews = feed.news[id].length
		const near = index === active || warm
		// only the open tab is rebuilt on every render, the others keep what they were built with until they are opened
		if (near && tabbed && (index === active || !builtPages.current[id])) builtPages.current[id] = virtual(MainPage(b, id, feed))
		return { id, label: kindNews ? `${label} \u2022 ${kindNews}` : label, page: near ? (builtPages.current[id] ?? null) : null }
	})

	const tabs = useSegmentedControlState({
		items,
		pageWidth: pageSize.width,
		defaultIndex: active,
		onSetActiveIndex: (index: number) => b.setKind(KINDS[index].id),
		onPageChange: (index: number) => b.setKind(KINDS[index].id),
	})

	// out of sight the pages keep the size they had, just invisible and untouchable
	const pagerStyle = tabbed ? { flex: 1 } : { position: 'absolute', top: 0, left: 0, width: pageSize.width, height: pageSize.height, opacity: 0 }

	const scroll = (content: unknown) => h(ScrollView, { style: { flex: 1 } }, h(Stack, { spacing: 16, style: contentStyle }, content))

	const searchable = browsing || b.section === 'installed'
	const body = {
		home: () => scroll(HomePage(b)),
		browse: () => (tabbed ? null : b.current ? scroll(RepoPage(b, b.current)) : virtual(SearchPage(b))),
		settings: () => scroll(SettingsPage(b)),
	}[b.section as 'home' | 'browse' | 'settings']?.()

	// the long lists are built once, then only hidden, so coming back to them is a switch and not a rebuild
	const kept = React.useRef<Partial<Record<'installed' | 'updates', unknown>>>({})
	if (b.section === 'installed') kept.current.installed = virtual(InstalledPage(b))
	if (b.section === 'updates') kept.current.updates = scroll(UpdatesPage(b, feed))

	// a long list that has been out of sight for a minute is let go and built again when it is opened
	const [, release] = React.useReducer((n: number) => n + 1, 0)
	React.useEffect(() => {
		const timer = setTimeout(() => {
			let dropped = false
			for (const id of ['installed', 'updates'] as const) {
				if (id === b.section || !kept.current[id]) continue
				kept.current[id] = undefined
				dropped = true
			}
			if (dropped) release()
		}, 60000)
		return () => clearTimeout(timer)
	}, [b.section])

	// each tab flags what needs a look
	const updates = updateCount(b)
	const fresh = newCount(feed) + freshRepos(b).length
	const updated = updates + KINDS.reduce((sum, item) => sum + feed.updates[item.id].filter(entry => b.state?.installed.has(entry.plugin.id)).length, 0)
	const reloads = reloadNeeded(b).length
	const tabBadges: Partial<Record<Section, TabBadge>> = {
		browse: fresh ? { count: fresh, tone: 'info' } : undefined,
		installed: reloads ? { count: reloads, tone: 'warn' } : undefined,
		updates: updated ? { count: updated, tone: 'alert' } : undefined,
		settings: b.disableAll ? { count: '!', tone: 'warn' } : undefined,
	}

	return h(
		View,
		{ style: { flex: 1 } },
		searchable ? h(View, { style: { paddingHorizontal: 16, paddingTop: 16, gap: 12 } }, b.controls(!browsing), tabbed && h(SegmentedControl, { state: tabs })) : null,
		body,
		h(
			View,
			{
				style: pagerStyle,
				pointerEvents: tabbed ? 'auto' : 'none',
				importantForAccessibility: tabbed ? 'auto' : 'no-hide-descendants',
				accessibilityElementsHidden: !tabbed,
				onLayout: (e: any) => {
					const { width, height } = e.nativeEvent.layout
					if (tabbed && width > 0 && height > 0) setPageSize(previous => (previous.width === width && previous.height === height ? previous : { width, height }))
				},
			},
			h(SegmentedControlPages, { state: tabs }),
		),
		...(['installed', 'updates'] as const).map(id => (kept.current[id] ? h(View, { key: id, style: b.section === id ? { flex: 1 } : { display: 'none' } }, kept.current[id]) : null)),
		SelectionBar(b),
		b.selecting ? null : h(FloatingNav, { section: b.section, badges: tabBadges, onSelect: b.setSection }),
	)
}
