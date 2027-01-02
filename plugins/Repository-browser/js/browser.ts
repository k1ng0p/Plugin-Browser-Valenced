import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { React, ReactNative } from '@valenced/react'
import { FloatingNav } from './components'
import { catalog, listings, save } from './data'
import { AllPage, listed } from './pages/all'
import { MainPage } from './pages/browse'
import { HomePage } from './pages/home'
import { InstalledPage, SelectionBar } from './pages/installed'
import { feedByKind, freshRepos, newCount, updateCount } from './pages/news'
import { RepoPage } from './pages/repo'
import { reloadNeeded } from './pages/rows'
import { SearchPage } from './pages/search'
import { SettingsPage } from './pages/settings'
import { UpdatesPage } from './pages/updates'
import { useBrowser } from './pages/use-browser'
import { h, KINDS } from './shared'
import type { Section, TabBadge } from './components'
import type { ListItem } from './pages/rows'

export function Browser() {
	const { ScrollView, View } = ReactNative
	const {
		SegmentedControl,
		SegmentedControlPages,
		Stack,
		useSegmentedControlState,
	} = Design
	const b = useBrowser()
	const feed = React.useMemo(
		() => feedByKind(b),
		[listings.version, catalog.length, b.data],
	)
	const contentStyle = {
		padding: 16,
		paddingBottom: 96 + ReactNativeSafeAreaContext.useSafeAreaInsets().bottom,
	}

	const lists = React.useRef<Record<string, any>>({})
	const keep = (key: string) => (node: unknown) => {
		lists.current[key] = node
	}

	const virtual = (list: ListItem[], key: string) =>
		h(ReactNative.FlatList, {
			ref: keep(key),
			style: { flex: 1 },
			data: list,
			keyExtractor: (item: ListItem) => item.key,
			renderItem: ({ item, index }: { item: ListItem; index: number }) =>
				h(
					View,
					{ style: { marginTop: index === 0 ? 0 : item.gap } },
					item.element,
				),
			contentContainerStyle: contentStyle,
			initialNumToRender: 12,
			maxToRenderPerBatch: 8,
			windowSize: 7,
			removeClippedSubviews: true,
			keyboardShouldPersistTaps: 'handled',
		})
	const [pageSize, setPageSize] = React.useState({ width: 0, height: 0 })
	const active = Math.max(
		0,
		KINDS.findIndex(item => item.id === b.kind),
	)

	const [explore, setExplore] = React.useState(b.data?.exploreAll ? 1 : 0)
	const [newOnly, setNewOnly] = React.useState(false)
	const changeExplore = (index: number) => {
		setExplore(index)
		save({ exploreAll: index === 1 })
	}
	const exploreModes = useSegmentedControlState({
		items: [
			{ id: 'repos', label: 'Repositories', page: null },
			{ id: 'all', label: 'All A–Z', page: null },
		],
		pageWidth: pageSize.width,
		defaultIndex: explore,
		onSetActiveIndex: changeExplore,
		onPageChange: changeExplore,
	})

	const browsing = b.section === 'browse'
	const tabbed = browsing && !b.current && !b.needle

	const builtPages = React.useRef<Record<string, ReturnType<typeof h>>>({})

	const [warm, setWarm] = React.useState(false)
	React.useEffect(() => {
		if (!tabbed) {
			setWarm(false)
			return
		}
		const task = ReactNative.InteractionManager.runAfterInteractions(() =>
			setWarm(true),
		)
		return () => task.cancel()
	}, [tabbed])

	const items = KINDS.map(({ id, label }, index) => {
		const near = index === active || warm
		const count = listed(b, id, explore === 1 && newOnly).length
		const page = `${explore}:${newOnly}:${id}`
		if (near && tabbed && (index === active || !builtPages.current[page]))
			builtPages.current[page] = virtual(
				explore ? AllPage(b, id, feed, newOnly) : MainPage(b, id, feed),
				page,
			)
		return {
			id,
			label: count ? `${label} (${count})` : label,
			page: near ? (builtPages.current[page] ?? null) : null,
		}
	})

	const tabs = useSegmentedControlState({
		items,
		pageWidth: pageSize.width,
		defaultIndex: active,
		onSetActiveIndex: (index: number) => b.setKind(KINDS[index].id),
		onPageChange: (index: number) => b.setKind(KINDS[index].id),
	})

	const pagerStyle = tabbed
		? { flex: 1 }
		: {
				position: 'absolute',
				top: 0,
				left: 0,
				width: pageSize.width,
				height: pageSize.height,
				opacity: 0,
			}

	const scroll = (content: unknown, key: string) =>
		h(
			ScrollView,
			{
				ref: keep(key),
				style: { flex: 1 },
			},
			h(Stack, { spacing: 16, style: contentStyle }, content),
		)

	const searchable = browsing || b.section === 'installed'
	const body = {
		home: () => scroll(HomePage(b), 'home'),
		browse: () =>
			tabbed
				? null
				: b.current
					? scroll(RepoPage(b, b.current), 'browse')
					: virtual(SearchPage(b), 'browse'),
		settings: () => scroll(SettingsPage(b), 'settings'),
	}[b.section as 'home' | 'browse' | 'settings']?.()

	const kept = React.useRef<Partial<Record<'installed' | 'updates', unknown>>>(
		{},
	)
	if (b.section === 'installed')
		kept.current.installed = virtual(InstalledPage(b), 'installed')
	if (b.section === 'updates')
		kept.current.updates = scroll(UpdatesPage(b, feed), 'updates')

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

	const selectSection = (next: Section) => {
		if (next !== b.section) return b.setSection(next)
		const key = tabbed ? `${explore}:${newOnly}:${KINDS[active].id}` : next
		const list = lists.current[key]
		if (list?.scrollToOffset) list.scrollToOffset({ offset: 0 })
		else list?.scrollTo({ y: 0 })
	}

	const updates = updateCount(b)
	const fresh = newCount(feed) + freshRepos(b).length
	const updated =
		updates +
		KINDS.reduce(
			(sum, item) =>
				sum +
				feed.updates[item.id].filter(entry =>
					b.state?.installed.has(entry.plugin.id),
				).length,
			0,
		)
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
		searchable
			? h(
					View,
					{ style: { paddingHorizontal: 16, paddingTop: 16, gap: 12 } },
					b.controls(
						!browsing,
						tabbed && explore === 1
							? { on: newOnly, toggle: () => setNewOnly(!newOnly) }
							: undefined,
					),
					tabbed && h(SegmentedControl, { state: exploreModes }),
					tabbed && h(SegmentedControl, { state: tabs }),
				)
			: null,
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
					if (tabbed && width > 0 && height > 0)
						setPageSize(previous =>
							previous.width === width && previous.height === height
								? previous
								: { width, height },
						)
				},
			},
			h(SegmentedControlPages, { state: tabs }),
		),
		...(['installed', 'updates'] as const).map(id =>
			kept.current[id]
				? h(
						View,
						{
							key: id,
							style: b.section === id ? { flex: 1 } : { display: 'none' },
						},
						kept.current[id],
					)
				: null,
		),
		SelectionBar(b, tabbed && explore === 1),
		b.selecting
			? null
			: h(FloatingNav, {
					section: b.section,
					badges: tabBadges,
					onSelect: selectSection,
				}),
	)
}
