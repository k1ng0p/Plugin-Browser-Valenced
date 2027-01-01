import { Design } from '@valenced/discord/design'
import { ReactNativeSafeAreaContext } from '@valenced/externals/react-native-safe-area-context'
import { React, ReactNative } from '@valenced/react'
import { FloatingNav } from './components'
import { catalog, listings } from './data'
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

	const virtual = (list: ListItem[]) =>
		h(ReactNative.FlatList, {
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
		const kindNews = feed.news[id].length
		const near = index === active || warm
		if (near && tabbed && (index === active || !builtPages.current[id]))
			builtPages.current[id] = virtual(MainPage(b, id, feed))
		return {
			id,
			label: kindNews ? `${label} \u2022 ${kindNews}` : label,
			page: near ? (builtPages.current[id] ?? null) : null,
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

	const scroll = (content: unknown) =>
		h(
			ScrollView,
			{ style: { flex: 1 } },
			h(Stack, { spacing: 16, style: contentStyle }, content),
		)

	const searchable = browsing || b.section === 'installed'
	const body = {
		home: () => scroll(HomePage(b)),
		browse: () =>
			tabbed
				? null
				: b.current
					? scroll(RepoPage(b, b.current))
					: virtual(SearchPage(b)),
		settings: () => scroll(SettingsPage(b)),
	}[b.section as 'home' | 'browse' | 'settings']?.()

	const kept = React.useRef<Partial<Record<'installed' | 'updates', unknown>>>(
		{},
	)
	if (b.section === 'installed')
		kept.current.installed = virtual(InstalledPage(b))
	if (b.section === 'updates')
		kept.current.updates = scroll(UpdatesPage(b, feed))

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
					b.controls(!browsing),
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
		SelectionBar(b),
		b.selecting
			? null
			: h(FloatingNav, {
					section: b.section,
					badges: tabBadges,
					onSelect: b.setSection,
				}),
	)
}
